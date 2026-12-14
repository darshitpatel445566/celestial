/**
 * Puts the words read on a scan's pages into its PDF (invisible text under the picture), so they
 * can be selected, highlighted and searched there and in other apps; and takes them out again when
 * Settings → "Put read words into scanned PDFs" is turned off (to save the space).
 *
 * The work is done by the tools page (pdf-web/src/tools.ts) in a hidden web view that exists only
 * while there is work. One scan at a time; scans open in the viewer wait until it closes (except
 * the one being opened, which gets its words first, so they can be selected straight away).
 */
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { create } from 'zustand';

import { logProblem } from '../../lib/problems';
import { appStorage } from '../../lib/storage';
import { fileOf, onScanRead, wordsOf } from '../files';
import { getAttachment, listAttachments, updateAttachment, type Attachment } from '../sql';
import { changeNotes, notesDb } from '../store';
import { pdfPieces, Pieces, writeOver } from './pdfFiles';
import { pdfToolsHtml } from './pdfToolsHtml';
import type { PageWords, ToolsCommand, ToolsMessage } from './protocol';

const KEY = 'scanWords.on';

/** On unless turned off in Settings. */
export function scanWordsOn(): boolean {
  return appStorage.getItem(KEY) !== '0';
}

export function setScanWordsOn(on: boolean): void {
  appStorage.setItem(KEY, on ? '1' : '0');
  scanWordsSoon();
}

/** The space the words take in scans now: bytes, and in how many scans. */
export async function scanWordsSpace(): Promise<{ bytes: number; scans: number }> {
  const all = await listAttachments(await notesDb());
  const withWords = all.filter((a) => (a.wordsAdded ?? 0) > 0);
  return { bytes: withWords.reduce((n, a) => n + (a.wordsAdded ?? 0), 0), scans: withWords.length };
}

// ── The hidden tools page ─────────────────────────────────────────────────────

type Result =
  | { kind: 'done'; pieces: string[] }
  | { kind: 'same' }
  /** `page`: the page itself said no (a broken PDF); otherwise the page didn't answer. */
  | { kind: 'failed'; message: string; page?: boolean };

/** How many are waiting for the page: it shows while this is above 0. `key` starts it afresh. */
const useTools = create<{ wanted: number; key: number }>(() => ({ wanted: 0, key: 0 }));
const want = (d: 1 | -1) => useTools.setState((s) => ({ wanted: Math.max(0, s.wanted + d) }));
const restart = () => useTools.setState((s) => ({ key: s.key + 1 }));

/** Runs script in the page (null while there is no page). */
let inject: ((js: string) => void) | null = null;
let ready = false;
let readyWaiters: (() => void)[] = [];
let jobSeq = 0;
const jobs = new Map<number, { pieces: Pieces; resolve: (r: Result) => void; timer: ReturnType<typeof setTimeout> }>();

const send = (c: ToolsCommand) => inject?.(`window.celTools(${JSON.stringify(c)});true;`);

function finish(job: number, r: Result) {
  const j = jobs.get(job);
  if (!j) return;
  clearTimeout(j.timer);
  jobs.delete(job);
  j.resolve(r);
}

function failAll(message: string) {
  for (const job of [...jobs.keys()]) finish(job, { kind: 'failed', message });
}

function pageReady(): Promise<boolean> {
  if (inject && ready) return Promise.resolve(true);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 20_000);
    readyWaiters.push(() => {
      clearTimeout(t);
      resolve(true);
    });
  });
}

/** One job on the page; jobs run one after another (the page takes one PDF at a time). */
let chain: Promise<unknown> = Promise.resolve();
function onPage(op: 'add' | 'remove', pieces: string[], words?: (PageWords | null)[]): Promise<Result> {
  const run = async (): Promise<Result> => {
    if (!(await pageReady())) return { kind: 'failed', message: 'The PDF tools didn’t start' };
    const job = ++jobSeq;
    const out = new Promise<Result>((resolve) => {
      // A minute, plus more for big files: then the page is started again.
      const timer = setTimeout(() => {
        finish(job, { kind: 'failed', message: 'Took too long' });
        restart();
      }, 60_000 + pieces.length * 20_000);
      jobs.set(job, { pieces: new Pieces(), resolve, timer });
    });
    pieces.forEach((b64, i) => send({ cmd: 'part', job, i, n: pieces.length, b64, ...(i === 0 ? { op, words } : {}) }));
    return out;
  };
  const next = chain.then(run, run);
  chain = next.catch(() => {});
  return next;
}

function onMessage(e: WebViewMessageEvent) {
  let m: ToolsMessage;
  try {
    m = JSON.parse(e.nativeEvent.data) as ToolsMessage;
  } catch {
    return;
  }
  if (m.type === 'tools-ready') {
    ready = true;
    const waiting = readyWaiters;
    readyWaiters = [];
    waiting.forEach((w) => w());
  } else if (m.type === 'tools-part') {
    const j = jobs.get(m.job);
    if (j && j.pieces.add(m.i, m.n, m.b64)) finish(m.job, { kind: 'done', pieces: j.pieces.take() });
  } else if (m.type === 'tools-same') finish(m.job, { kind: 'same' });
  else if (m.type === 'tools-failed') finish(m.job, { kind: 'failed', message: m.message, page: true });
}

/** In the root layout: the hidden page, only while scans are waiting for it. */
export function ScanWordsHost() {
  const { wanted, key } = useTools();
  if (!wanted) return null;
  return (
    <View style={s.hidden} pointerEvents="none">
      <WebView
        key={key}
        ref={(w) => {
          inject = w ? (js) => w.injectJavaScript(js) : null;
          // A new page is ready once it says so.
          ready = false;
          if (!w) failAll('The PDF tools closed');
        }}
        source={{ html: pdfToolsHtml, baseUrl: 'https://celestial.local/' }}
        originWhitelist={['*']}
        onMessage={onMessage}
        onShouldStartLoadWithRequest={(r) => r.url.startsWith('https://celestial.local') || r.url.startsWith('about:')}
        onRenderProcessGone={() => {
          failAll('The PDF tools stopped');
          restart();
        }}
        javaScriptEnabled
        style={s.web}
      />
    </View>
  );
}

// ── The queue ─────────────────────────────────────────────────────────────────

/** Scans open in the viewer: left alone until it closes. */
const viewing = new Set<string>();
const inFlight = new Map<string, Promise<void>>();

const needsWords = (a: Attachment) => a.kind === 'pdf' && a.readState === 'done' && wordsOf(a.id).exists;

async function pageWords(a: Attachment): Promise<(PageWords | null)[]> {
  const saved = JSON.parse(await wordsOf(a.id).text()) as { pages?: (PageWords | null)[] };
  return saved.pages ?? [];
}

/** Adds or takes out one scan's words. `opening`: for the viewer, even though it is "open". */
function processScan(a: Attachment, op: 'add' | 'remove', opening = false): Promise<void> {
  const work = (async () => {
    const file = fileOf(a);
    if (!file.exists) return;
    const before = file.size ?? 0;
    const words = op === 'add' ? await pageWords(a) : undefined;
    const r = await onPage(op, await pdfPieces(file), words);
    if (r.kind === 'failed') {
      logProblem(op === 'add' ? 'Putting read words into a scan' : 'Taking read words out of a scan', new Error(`${a.name}: ${r.message}`));
      // A PDF the tools can't change isn't tried again; anything else is, next time.
      if (op === 'add' && r.page) await changeNotes((db) => updateAttachment(db, a.id, { wordsAdded: -1 }));
      return;
    }
    if (r.kind === 'same') {
      await changeNotes((db) => updateAttachment(db, a.id, { wordsAdded: op === 'add' ? 0 : null }));
      return;
    }
    // Opened in the viewer meanwhile: its copy wins; this is done again after it closes.
    if (viewing.has(a.id) && !opening) return;
    const size = await writeOver(file, r.pieces);
    await changeNotes((db) =>
      updateAttachment(db, a.id, { size, wordsAdded: op === 'add' ? Math.max(1, size - before) : null })
    );
  })();
  const tracked = work.finally(() => inFlight.delete(a.id));
  inFlight.set(a.id, tracked);
  return tracked;
}

let running: Promise<void> | null = null;
let again = false;

async function runQueue() {
  const all = await listAttachments(await notesDb());
  const on = scanWordsOn();
  const todo = all.filter(
    (a) => needsWords(a) && !viewing.has(a.id) && (on ? a.wordsAdded == null : (a.wordsAdded ?? 0) > 0)
  );
  if (!todo.length) return;
  want(1);
  try {
    for (const a of todo) {
      if (viewing.has(a.id) || scanWordsOn() !== on) continue;
      try {
        await processScan(a, on ? 'add' : 'remove');
      } catch (e) {
        logProblem('Read words and scanned PDFs', e);
      }
    }
  } finally {
    want(-1);
  }
}

/** Looks for scans whose words should go in (or come out), and does them in the background. */
export function scanWordsSoon(): void {
  if (running) {
    again = true;
    return;
  }
  running = runQueue()
    .catch((e) => logProblem('Read words and scanned PDFs', e))
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        scanWordsSoon();
      }
    });
}

onScanRead(scanWordsSoon);

/**
 * The viewer is opening a PDF: background work leaves it alone, and a scan whose words are ready
 * but not yet in the file gets them first (a moment), so they can be selected right away.
 */
export async function openingPdf(id: string): Promise<void> {
  viewing.add(id);
  const busy = inFlight.get(id);
  if (busy) await busy.catch(() => {});
  try {
    const a = await getAttachment(await notesDb(), id);
    if (!a || !needsWords(a) || !scanWordsOn() || a.wordsAdded != null) return;
    want(1);
    try {
      await processScan(a, 'add', true);
    } finally {
      want(-1);
    }
  } catch (e) {
    logProblem('Putting read words into a scan', e);
  }
}

export function closedPdf(id: string): void {
  viewing.delete(id);
  scanWordsSoon();
}

const s = StyleSheet.create({
  hidden: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0, overflow: 'hidden' },
  web: { width: 1, height: 1, backgroundColor: 'transparent' },
});
