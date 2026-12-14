/**
 * Writes the words read on a scan's pages into the PDF as invisible text over the pictures, so
 * the words can be selected, highlighted and searched (in Celestial and in other apps), and takes
 * them out again (the Settings switch).
 *
 * Text is written without Indic shaping: each letter keeps its own glyph in typing order, so the
 * text that comes back out of the PDF is exactly what was read (shaping would reorder Hindi vowel
 * signs, and nobody sees the text anyway). One font covers Hindi and English: Noto Sans Devanagari.
 *
 * Where each page's picture is drawn is worked out from the page's drawing commands, so the words
 * land on the picture even when the page has margins; failing that, the picture fills the page.
 */
import fontkit from '@pdf-lib/fontkit';
import {
  beginText,
  decodePDFRawStream,
  endText,
  PDFArray,
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFOperator,
  PDFPage,
  PDFRawStream,
  PDFRef,
  PDFStream,
  popGraphicsState,
  pushGraphicsState,
  concatTransformationMatrix,
  setFontAndSize,
  setTextMatrix,
  setTextRenderingMode,
  showText,
  TextRenderingMode,
} from 'pdf-lib';

import type { Box, PageWords, ScanLine } from '../../src/notes/pdf/protocol';

/** On each page given words: which content streams and font key are ours. */
const MARK = PDFName.of('CelestialWords');

type Matrix = [number, number, number, number, number, number];

type Fontkit = typeof fontkit;
type KitFont = { layout: (...a: unknown[]) => unknown; hasGlyphForCodePoint(cp: number): boolean };

/** fontkit, with every layout done as plain Latin script: no reordering of Hindi letters. */
const plainKit = {
  create(buf: Uint8Array, name?: string) {
    const f = fontkit.create(buf as never, name) as unknown as KitFont;
    const layout = f.layout.bind(f);
    f.layout = (text: unknown, features: unknown) => layout(text, features, 'latn');
    return f;
  },
} as unknown as Fontkit;

const hasDevanagari = (s: string) => /[ऀ-ॿ]/.test(s);

/** How much two boxes overlap, as a share of the smaller one. */
function overlap(a: Box, b: Box): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const area = (x: Box) => Math.max(1e-9, (x[2] - x[0]) * (x[3] - x[1]));
  return (w * h) / Math.min(area(a), area(b));
}

/**
 * The runs to write on a page: words when known, else whole lines. Where the Hindi reader found a
 * line, the English reader's guess at the same place (letters it misread) is dropped.
 */
export function runsOf(page: PageWords): { t: string; b: Box }[] {
  if (!page) return [];
  const hindi = page.lines.filter((l) => hasDevanagari(l.t));
  const kept: ScanLine[] = [
    ...page.lines.filter((l) => !hasDevanagari(l.t) && !hindi.some((h) => overlap(h.b, l.b) > 0.5)),
    ...hindi,
  ];
  const runs: { t: string; b: Box }[] = [];
  for (const l of kept) {
    if (l.w?.length) runs.push(...l.w.filter((w) => w.t.trim()));
    else if (l.t.trim()) runs.push({ t: l.t, b: l.b });
  }
  return runs.filter((r) => r.b[2] > r.b[0] && r.b[3] > r.b[1]);
}

// ── Where the picture is ──────────────────────────────────────────────────────

const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

function contentRefs(context: PDFContext, page: PDFPage): (PDFRef | PDFStream)[] {
  const raw = page.node.get(PDFName.of('Contents'));
  const c = raw instanceof PDFRef ? context.lookup(raw) : raw;
  if (c instanceof PDFArray) return c.asArray().filter((x): x is PDFRef => x instanceof PDFRef);
  if (raw instanceof PDFRef) return [raw];
  return c instanceof PDFStream ? [c] : [];
}

function contentText(context: PDFContext, page: PDFPage): string {
  let out = '';
  for (const r of contentRefs(context, page)) {
    const s = r instanceof PDFRef ? context.lookup(r) : r;
    try {
      const bytes =
        s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s instanceof PDFStream ? s.getContents() : null;
      if (!bytes) continue;
      for (let i = 0; i < bytes.length; i += 0x8000) {
        out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      out += '\n';
    } catch {
      // A stream we can't read: its pictures are not found, the page box is used instead.
    }
  }
  return out;
}

/** Image names in the page's resources. */
function imageNames(context: PDFContext, page: PDFPage): Set<string> {
  const names = new Set<string>();
  const res = page.node.Resources();
  const xo = res?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  if (!xo) return names;
  for (const [k, v] of xo.entries()) {
    const o = v instanceof PDFRef ? context.lookup(v) : v;
    const dict = o instanceof PDFStream ? o.dict : null;
    if (dict?.get(PDFName.of('Subtype'))?.toString() === '/Image') names.add(k.decodeText());
  }
  return names;
}

/** How the page's picture is drawn: the matrix that takes the unit square onto it. */
export function pictureMatrix(context: PDFContext, page: PDFPage): Matrix {
  const crop = page.getCropBox();
  const whole: Matrix = [crop.width, 0, 0, crop.height, crop.x, crop.y];
  const images = imageNames(context, page);
  if (!images.size) return whole;
  const tokens = contentText(context, page).match(/\/[^\s/<>[\]()%{}]+|[-+]?(?:\d+\.?\d*|\.\d+)|[A-Za-z'"*]+|\S/g) ?? [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  let args: string[] = [];
  const drawn: Matrix[] = [];
  for (const t of tokens) {
    if (/^[-+]?(\d|\.\d)/.test(t) || t.startsWith('/')) {
      args.push(t);
      continue;
    }
    if (t === 'q') stack.push(ctm);
    else if (t === 'Q') ctm = stack.pop() ?? ctm;
    else if (t === 'cm' && args.length >= 6) {
      const m = args.slice(-6).map(Number) as Matrix;
      if (m.every(Number.isFinite)) ctm = mul(m, ctm);
    } else if (t === 'Do' && args.length) {
      const name = args[args.length - 1].slice(1);
      if (images.has(name)) drawn.push(ctm);
    }
    args = [];
  }
  if (drawn.length === 1) return drawn[0];
  if (!drawn.length) return whole;
  // Several pictures (a page drawn in strips): their outline together.
  const xs: number[] = [];
  const ys: number[] = [];
  for (const m of drawn) {
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      xs.push(m[0] * u + m[2] * v + m[4]);
      ys.push(m[1] * u + m[3] * v + m[5]);
    }
  }
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return [Math.max(...xs) - x0, 0, 0, Math.max(...ys) - y0, x0, y0];
}

// ── Adding and taking out ─────────────────────────────────────────────────────

const round = (n: number) => Number(n.toFixed(6));

function fontKey(page: PDFPage): string {
  const fonts = page.node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict);
  let key = 'CelW';
  for (let i = 1; fonts?.has(PDFName.of(key)); i++) key = `CelW${i}`;
  return key;
}

/** The page's own resources (a copy when they were shared with other pages), with a font dict. */
function ownFonts(context: PDFContext, page: PDFPage): PDFDict {
  let res = page.node.get(PDFName.of('Resources'));
  let dict = res instanceof PDFRef ? context.lookup(res, PDFDict) : res instanceof PDFDict ? res : undefined;
  if (!dict) {
    const inherited = page.node.Resources();
    dict = inherited ? inherited.clone(context) : context.obj({});
    page.node.set(PDFName.of('Resources'), dict);
  }
  res = dict.get(PDFName.of('Font'));
  let fonts = res instanceof PDFRef ? context.lookup(res, PDFDict) : res instanceof PDFDict ? res : undefined;
  if (!fonts) {
    fonts = context.obj({});
    dict.set(PDFName.of('Font'), fonts);
  }
  return fonts;
}

export function hasWords(doc: PDFDocument): boolean {
  return doc.getPages().some((p) => p.node.has(MARK));
}

export async function addWords(
  bytes: Uint8Array,
  pages: PageWords[],
  fontBytes: Uint8Array
): Promise<{ bytes: Uint8Array; added: number }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (hasWords(doc)) return { bytes, added: 0 };
  const { context } = doc;
  doc.registerFontkit(plainKit);
  const font = await doc.embedFont(fontBytes, {
    subset: true,
    features: { liga: false, clig: false, calt: false, kern: false },
  });
  const kit = plainKit.create(fontBytes) as unknown as KitFont;
  const clean = (t: string) =>
    Array.from(t.replace(/\s+/g, ' ').trim())
      .filter((ch) => ch === ' ' || kit.hasGlyphForCodePoint(ch.codePointAt(0) ?? 0))
      .join('')
      .trim();

  let added = 0;
  const docPages = doc.getPages();
  pages.forEach((words, i) => {
    const page = docPages[i];
    const runs = runsOf(words);
    if (!page || !runs.length) return;
    const key = fontKey(page);
    const ops: PDFOperator[] = [
      pushGraphicsState(),
      concatTransformationMatrix(...pictureMatrix(context, page)),
      beginText(),
      setTextRenderingMode(TextRenderingMode.Invisible),
      setFontAndSize(key, 1),
    ];
    let n = 0;
    for (const r of runs) {
      const text = clean(r.t);
      if (!text) continue;
      const [l, t, rt, b] = r.b;
      // In the picture's own square (0–1, bottom-left origin): the run fills its box.
      const natural = font.widthOfTextAtSize(text, 1) || 1;
      const sx = (rt - l) / natural;
      const sy = (b - t) * 0.86;
      ops.push(setTextMatrix(round(sx), 0, 0, round(sy), round(l), round(1 - b + (b - t) * 0.2)), showText(font.encodeText(text)));
      n += 1;
    }
    if (!n) return;
    ops.push(endText(), popGraphicsState());
    // The page's own drawing is wrapped so whatever it leaves set doesn't move the words.
    const start = context.register(context.contentStream([pushGraphicsState()]));
    const end = context.register(context.contentStream([popGraphicsState()]));
    const mine = context.register(context.contentStream(ops));
    page.node.set(PDFName.of('Contents'), context.obj([start, ...contentRefs(context, page), end, mine]));
    ownFonts(context, page).set(PDFName.of(key), font.ref);
    page.node.set(MARK, context.obj({ Streams: [start, end, mine], Font: PDFName.of(key) }));
    added += n;
  });
  if (!added) return { bytes, added: 0 };
  return { bytes: await doc.save({ useObjectStreams: true, updateFieldAppearances: false }), added };
}

/** Every object reachable from a reference (a font and the objects it uses). */
function reachable(context: PDFContext, ref: PDFRef, into: Set<PDFRef>) {
  if (into.has(ref)) return;
  into.add(ref);
  const walk = (o: unknown) => {
    if (o instanceof PDFRef) reachable(context, o, into);
    else if (o instanceof PDFDict) for (const [, v] of o.entries()) walk(v);
    else if (o instanceof PDFArray) for (const v of o.asArray()) walk(v);
    else if (o instanceof PDFStream) walk(o.dict);
  };
  walk(context.lookup(ref));
}

export async function removeWords(bytes: Uint8Array): Promise<{ bytes: Uint8Array; removed: boolean }> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (!hasWords(doc)) return { bytes, removed: false };
  const { context } = doc;
  const gone = new Set<PDFRef>();
  for (const page of doc.getPages()) {
    const mark = page.node.lookupMaybe(MARK, PDFDict);
    if (!mark) continue;
    const streams = (mark.lookupMaybe(PDFName.of('Streams'), PDFArray)?.asArray() ?? []).filter(
      (x): x is PDFRef => x instanceof PDFRef
    );
    const ours = new Set(streams.map((r) => r.toString()));
    const left = contentRefs(context, page).filter((r) => !ours.has(r.toString()));
    page.node.set(PDFName.of('Contents'), context.obj(left));
    for (const r of streams) gone.add(r);
    const key = mark.get(PDFName.of('Font'));
    if (key instanceof PDFName) {
      const fonts = page.node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict);
      const fontRef = fonts?.get(key);
      if (fontRef instanceof PDFRef) reachable(context, fontRef, gone);
      fonts?.delete(key);
    }
    page.node.delete(MARK);
  }
  for (const r of gone) context.delete(r);
  return { bytes: await doc.save({ useObjectStreams: true, updateFieldAppearances: false }), removed: true };
}
