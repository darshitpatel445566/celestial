/**
 * Reads the words of PDFs from elsewhere (bills, rate lists, agreements) for search and for Claude.
 * The viewer page (PDF.js) runs out of sight and gives each page's own words; a page with none of
 * its own (a scanned page) comes back as a picture, which files.ts then reads like a scan's page.
 * One PDF at a time; the page stays a few seconds after the last one, so a row of PDFs shares it.
 */
import { AppState, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { create } from 'zustand';

import { fileOf, pageOf, setPdfReader, type PdfWords } from '../files';
import type { Attachment } from '../sql';
import { pdfPieces, Pieces, writeOver } from './pdfFiles';
import { pdfViewerHtml } from './pdfViewerHtml';
import type { PdfCommand, PdfMessage } from './protocol';

/** Pages with fewer letters of their own are read from a picture: at most this many, this long side. */
const MIN_CHARS = 20;
const MAX_PICTURES = 100;
const SIDE = 2000;
/** Each sign of work from the page gives it this long again; past it, the page starts afresh. */
const QUIET = 90_000;

/** How many are waiting for the page: it shows while this is above 0. `key` starts it afresh. */
const useReader = create<{ wanted: number; key: number }>(() => ({ wanted: 0, key: 0 }));
const want = (d: 1 | -1) => useReader.setState((s) => ({ wanted: Math.max(0, s.wanted + d) }));
const restart = () => useReader.setState((s) => ({ key: s.key + 1 }));

let inject: ((js: string) => void) | null = null;
let ready = false;
let readyWaiters: (() => void)[] = [];
let jobSeq = 0;

type Job = {
  id: string;
  pic: Pieces;
  /** Pictures being written, in order: the answer waits for them. */
  writes: Promise<unknown>;
  resolve: (r: PdfWords) => void;
  timer: ReturnType<typeof setTimeout> | null;
};
const jobs = new Map<number, Job>();

const send = (c: PdfCommand) => inject?.(`window.celPdf(${JSON.stringify(c)});true;`);

function finish(job: number, r: PdfWords) {
  const j = jobs.get(job);
  if (!j) return;
  if (j.timer) clearTimeout(j.timer);
  jobs.delete(job);
  // Pictures still being written land first (so a clean-up after a failure finds them).
  void j.writes.catch(() => {}).then(() => j.resolve(r));
}

function quietFor(job: number, ms = QUIET) {
  const j = jobs.get(job);
  if (!j) return;
  if (j.timer) clearTimeout(j.timer);
  j.timer = setTimeout(() => {
    finish(job, { failed: 'Reading it took too long' });
    restart();
  }, ms);
}

/** `later`: not the PDF's doing, so it is tried again another time. */
function failAll(message: string, later: boolean) {
  for (const job of [...jobs.keys()]) finish(job, { failed: message, later });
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

let chain: Promise<unknown> = Promise.resolve();

/** One PDF's words, page by page; pages with none of their own come back as pictures at pageOf(). */
function readPdfWords(a: Attachment): Promise<PdfWords> {
  const run = async (): Promise<PdfWords> => {
    want(1);
    try {
      if (!(await pageReady())) return { failed: 'The PDF reader didn’t start', later: true };
      const parts = await pdfPieces(fileOf(a));
      const job = ++jobSeq;
      const out = new Promise<PdfWords>((resolve) => {
        jobs.set(job, { id: a.id, pic: new Pieces(), writes: Promise.resolve(), resolve, timer: null });
      });
      // A minute to start, plus more for a big file; then each sign of work restarts the wait.
      quietFor(job, 60_000 + parts.length * 20_000);
      parts.forEach((b64, i) =>
        send({ cmd: 'words', job, i, n: parts.length, b64, minChars: MIN_CHARS, maxPictures: MAX_PICTURES, side: SIDE })
      );
      return await out;
    } finally {
      // Kept a moment for the next PDF in a row.
      setTimeout(() => want(-1), 5000);
    }
  };
  const next = chain.then(run, run);
  chain = next.catch(() => {});
  return next;
}

function onMessage(e: WebViewMessageEvent) {
  let m: PdfMessage;
  try {
    m = JSON.parse(e.nativeEvent.data) as PdfMessage;
  } catch {
    return;
  }
  if (m.type === 'pdf-ready') {
    ready = true;
    const waiting = readyWaiters;
    readyWaiters = [];
    waiting.forEach((w) => w());
    return;
  }
  if (m.type !== 'pdf-words-pic' && m.type !== 'pdf-words-busy' && m.type !== 'pdf-words' && m.type !== 'pdf-words-failed') return;
  const j = jobs.get(m.job);
  if (!j) return;
  if (m.type === 'pdf-words-pic') {
    quietFor(m.job);
    if (j.pic.add(m.i, m.n, m.b64)) {
      const parts = j.pic.take();
      const target = pageOf(j.id, m.page);
      j.writes = j.writes.then(() => writeOver(target, parts));
    }
  } else if (m.type === 'pdf-words-busy') quietFor(m.job);
  else if (m.type === 'pdf-words') {
    const { pages, pictures } = m;
    const job = m.job;
    if (j.timer) clearTimeout(j.timer);
    j.timer = null;
    j.writes.then(
      () => finish(job, { pages, pictures }),
      (err: unknown) => finish(job, { failed: `Keeping a page’s picture: ${String((err as Error)?.message ?? err)}` })
    );
  } else finish(m.job, { failed: m.message, password: m.password });
}

/** In the root layout: the hidden reader, only while PDFs are waiting for it. */
export function PdfReaderHost() {
  const { wanted, key } = useReader();
  if (!wanted) return null;
  return (
    <View style={s.hidden} pointerEvents="none">
      <WebView
        key={key}
        ref={(w) => {
          inject = w ? (js) => w.injectJavaScript(js) : null;
          // A new page is ready once it says so.
          ready = false;
          if (!w) failAll('The PDF reader closed', true);
        }}
        source={{ html: pdfViewerHtml, baseUrl: 'https://celestial.local/' }}
        originWhitelist={['*']}
        onMessage={onMessage}
        onShouldStartLoadWithRequest={(r) => r.url.startsWith('https://celestial.local') || r.url.startsWith('about:')}
        onRenderProcessGone={() => {
          // With the app open, the PDF was too much for it; in the background, the phone needed the memory.
          failAll('The PDF reader stopped (too big a PDF?)', AppState.currentState !== 'active');
          restart();
        }}
        javaScriptEnabled
        style={s.web}
      />
    </View>
  );
}

setPdfReader(readPdfWords);

const s = StyleSheet.create({
  hidden: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0, overflow: 'hidden' },
  web: { width: 1, height: 1, backgroundColor: 'transparent' },
});
