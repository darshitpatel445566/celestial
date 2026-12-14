/**
 * The tools page: work on PDFs that needs a browser's libraries, without showing anything. For now
 * it writes the words read on a scan's pages into the scan, and takes them out (scanWords.ts).
 */
import fontUrl from '@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf?url';

import type { PageWords, ToolsCommand, ToolsMessage } from '../../src/notes/pdf/protocol';
import { Assembler, pieces, post as postAny } from './bridge';
import { addWords, removeWords } from './scanWords';

const post = (m: ToolsMessage) => postAny(m);

let font: Promise<Uint8Array> | null = null;
const fontBytes = () => (font ??= fetch(fontUrl).then(async (r) => new Uint8Array(await r.arrayBuffer())));

const incoming = new Assembler();
let op: 'add' | 'remove' = 'add';
let words: PageWords[] = [];
const cancelled = new Set<number>();

async function run(job: number, bytes: Uint8Array, what: 'add' | 'remove', pageWords: PageWords[]) {
  try {
    const out =
      what === 'add'
        ? await addWords(bytes, pageWords, await fontBytes()).then((r) => (r.added ? r.bytes : null))
        : await removeWords(bytes).then((r) => (r.removed ? r.bytes : null));
    if (cancelled.has(job)) return;
    if (!out) {
      post({ type: 'tools-same', job });
      return;
    }
    const parts = pieces(out);
    parts.forEach((b64, i) => post({ type: 'tools-part', job, i, n: parts.length, b64 }));
  } catch (e) {
    post({ type: 'tools-failed', job, message: String((e as Error)?.message ?? e) });
  }
}

(window as unknown as { celTools: (c: ToolsCommand) => void }).celTools = (c) => {
  if (c.cmd === 'cancel') {
    cancelled.add(c.job);
    return;
  }
  if (c.i === 0) {
    op = c.op ?? 'add';
    words = c.words ?? [];
  }
  const all = incoming.add(c.i, c.n, c.b64);
  if (all) void run(c.job, all, op, words);
};

post({ type: 'tools-ready' });
