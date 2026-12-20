/**
 * The PDF viewer page: PDF.js shows the pages (text you can select, links, find), and its own
 * highlight editor makes highlights that are saved inside the PDF. Our menus replace Android's
 * text bar and PDF.js's own toolbars, so highlighting works the same as in notes: pick words,
 * pick a colour; tap a highlight to change its colour, write a note, or remove it.
 */
import { pdfjsLib } from './pdfjs';
import 'pdfjs-dist/legacy/web/pdf_viewer.css';
import { EventBus, PDFFindController, PDFLinkService, PDFViewer } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs';

import { edgeScroller, endRect } from '../../editor-web/src/edgeScroll';
import type { PdfCommand, PdfHighlight, PdfMessage, PdfSummary } from '../../src/notes/pdf/protocol';
import { Assembler, pieces, post as postAny } from './bridge';
import './viewer.css';

type Doc = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;
// PDF.js's editor manager is internal; these are the parts used here.
type Editor = {
  id: string;
  pageIndex: number;
  div: HTMLElement | null;
  color: string;
  comment: { text: string } | null;
  annotationElementId: string | null;
  isEmpty(): boolean;
  remove(): void;
  updateParams(type: number, value: unknown): void;
};
type UiManager = {
  highlightSelection(method?: string): void;
  getEditor(id: string): Editor | undefined;
  getEditors(pageIndex: number): Iterable<Editor>;
  setSelected(editor: Editor): void;
  unselectAll(): void;
  firstSelectedEditor: Editor | null;
  updateParams(type: number, value: unknown): void;
  getMode(): number;
};

const post = (m: PdfMessage) => postAny(m);
const { AnnotationEditorType: EditorType, AnnotationEditorParamsType: Params } = pdfjsLib;

/** The five highlight colours, as in notes. */
export const COLORS: Record<string, string> = {
  yellow: '#ffe45c',
  green: '#a2e494',
  blue: '#9fcbff',
  pink: '#ffabcd',
  purple: '#cfb4ff',
};
const COLOR_NAMES = Object.keys(COLORS);

function nearestColor(rgb: ArrayLike<number> | null | undefined): string {
  if (!rgb || rgb.length < 3) return 'yellow';
  let best = 'yellow';
  let bestD = Infinity;
  for (const [name, hex] of Object.entries(COLORS)) {
    const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const d = (v[0] - rgb[0]) ** 2 + (v[1] - rgb[1]) ** 2 + (v[2] - rgb[2]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = name;
    }
  }
  return best;
}

function colorOfHex(hex: string): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return 'yellow';
  return nearestColor([0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)));
}

// ── The viewer ──────────────────────────────────────────────────────────────

const container = document.getElementById('viewerContainer') as HTMLDivElement;
const viewerDiv = document.getElementById('viewer') as HTMLDivElement;
const grid = document.getElementById('grid') as HTMLDivElement;

const eventBus = new EventBus();
const linkService = new PDFLinkService({ eventBus });
const findController = new PDFFindController({ eventBus, linkService });
const viewer = new PDFViewer({
  container,
  viewer: viewerDiv,
  eventBus,
  linkService,
  findController,
  removePageBorders: true,
  annotationEditorMode: EditorType.NONE,
  annotationEditorHighlightColors: COLOR_NAMES.map((n) => `${n}=${COLORS[n]}`).join(','),
  // Phones: smaller canvases (PDF.js shows zoomed pages sharp with CSS anyway).
  maxCanvasPixels: 8_388_608,
});
linkService.setViewer(viewer);

let doc: Doc | null = null;
let ui: UiManager | null = null;
eventBus.on('annotationeditoruimanager', ({ uiManager }: { uiManager: UiManager }) => {
  ui = uiManager;
  // Tests look at the editor manager.
  (window as unknown as { __ui?: UiManager }).__ui = uiManager;
});

// PDF.js asks its app to switch tools (a highlight made from the selection switches to the
// highlight tool first); here the viewer is that app.
eventBus.on('showannotationeditorui', ({ mode }: { mode: number }) => {
  viewer.annotationEditorMode = { mode };
});

eventBus.on('pagesinit', () => {
  viewer.currentScaleValue = 'page-width';
});
eventBus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => {
  post({ type: 'pdf-page', page: pageNumber, pages: doc?.numPages ?? 0 });
});
eventBus.on('updatefindmatchescount', ({ matchesCount }: { matchesCount: { current: number; total: number } }) => {
  post({ type: 'pdf-find', index: matchesCount.current, count: matchesCount.total });
});
eventBus.on(
  'updatefindcontrolstate',
  ({ matchesCount, state }: { state: number; matchesCount: { current: number; total: number } }) => {
    // state 1 = not found
    post({ type: 'pdf-find', index: state === 1 ? 0 : matchesCount.current, count: state === 1 ? 0 : matchesCount.total });
  }
);

async function open(data: Uint8Array) {
  try {
    doc = await pdfjsLib.getDocument({ data, useSystemFonts: true, enableXfa: false }).promise;
    viewer.setDocument(doc);
    linkService.setDocument(doc, null);
    // PDF.js also reports opening a saved highlight for a change; saving checks there is a real one.
    (doc.annotationStorage as unknown as { onSetModified: () => void }).onSetModified = () => scheduleSave();
    const hasText = await anyText(doc);
    post({ type: 'pdf-loaded', pages: doc.numPages, hasText });
    post({ type: 'pdf-page', page: 1, pages: doc.numPages });
  } catch (e) {
    const message = (e as Error)?.name === 'PasswordException' ? 'This PDF has a password.' : String((e as Error)?.message ?? e);
    post({ type: 'pdf-error', message });
  }
}

/** Whether the first pages have any text (a scan without words has none). */
async function anyText(d: Doc): Promise<boolean> {
  for (let i = 1; i <= Math.min(d.numPages, 3); i++) {
    const tc = await (await d.getPage(i)).getTextContent();
    if (tc.items.some((it) => 'str' in it && it.str.trim())) return true;
  }
  return false;
}

// ── Saving highlights into the PDF ──────────────────────────────────────────

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> | null = null;
let dirty = false;
/** Saved since opening: the file then differs from what was opened, even with no changes left. */
let savedOnce = false;

/**
 * Our own changes always save: PDF.js only reports some (removing a highlight that came from the
 * file, once saved, changes nothing it watches).
 */
function changed() {
  post({ type: 'pdf-changed' });
  scheduleSave();
}

function scheduleSave() {
  dirty = true;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void save(0), 1500);
}

/** Saves if anything changed; `id` answers a save the app asked for (0: our own). */
async function save(id: number) {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (saving) await saving;
  if (!doc || !dirty) {
    if (id) post({ type: 'pdf-unchanged', id });
    return;
  }
  const d = doc;
  const { map } = (d.annotationStorage as unknown as { serializable: { map: Map<string, unknown> | null } }).serializable;
  if ((!map || map.size === 0) && !savedOnce) {
    dirty = false;
    if (id) post({ type: 'pdf-unchanged', id });
    return;
  }
  saving = (async () => {
    try {
      dirty = false;
      const bytes = await d.saveDocument();
      // The saved file must open, with every page, before it replaces the old one.
      const task = pdfjsLib.getDocument({ data: bytes.slice(), useSystemFonts: true });
      const check = await task.promise;
      if (check.numPages !== d.numPages) throw new Error('The saved PDF lost pages');
      const summary = await summarize(check);
      await task.destroy();
      d.annotationStorage.resetModified();
      savedOnce = true;
      const parts = pieces(bytes);
      parts.forEach((b64, i) => post({ type: 'pdf-save-part', id, i, n: parts.length, b64 }));
      post({ type: 'pdf-saved', id, summary });
    } catch (e) {
      dirty = true;
      post({ type: 'pdf-save-failed', id, message: String((e as Error)?.message ?? e) });
    }
  })();
  await saving;
  saving = null;
}

type TItem = { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean };

/**
 * The words under a highlight: the part of each piece of text its boxes cover (widened to whole
 * words; letters are taken as equally wide). `quads`: 8 numbers a box (PDF points); else `rect`.
 */
function wordsUnder(items: TItem[], quads: ArrayLike<number> | null | undefined, rect: number[] | null | undefined): string {
  const boxes: [number, number, number, number][] = [];
  if (quads && quads.length >= 8) {
    for (let i = 0; i + 7 < quads.length; i += 8) {
      const xs = [quads[i], quads[i + 2], quads[i + 4], quads[i + 6]];
      const ys = [quads[i + 1], quads[i + 3], quads[i + 5], quads[i + 7]];
      boxes.push([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
    }
  } else if (rect && rect.length >= 4) boxes.push([rect[0], rect[1], rect[2], rect[3]]);
  const parts: string[] = [];
  for (const it of items) {
    const x0 = it.transform[4];
    const x1 = x0 + it.width;
    const y0 = it.transform[5];
    const y1 = y0 + (it.height || 10);
    for (const [bx0, by0, bx1, by1] of boxes) {
      const vertical = Math.min(y1, by1) - Math.max(y0, by0);
      const from = Math.max(x0, bx0);
      const to = Math.min(x1, bx1);
      if (vertical < (y1 - y0) * 0.4 || to - from < 1 || !it.str) continue;
      const n = it.str.length;
      let a = Math.floor(((from - x0) / (x1 - x0 || 1)) * n);
      let z = Math.ceil(((to - x0) / (x1 - x0 || 1)) * n);
      while (a > 0 && !/\s/.test(it.str[a - 1])) a--;
      while (z < n && !/\s/.test(it.str[z])) z++;
      parts.push(it.str.slice(a, z));
      break;
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/** Every highlight in a PDF, with the words under it (for search) and its note. */
async function summarize(d: Doc): Promise<PdfSummary> {
  const highlights: PdfHighlight[] = [];
  for (let p = 1; p <= d.numPages; p++) {
    const page = await d.getPage(p);
    const annots = (await page.getAnnotations()).filter((a: { subtype: string }) => a.subtype === 'Highlight');
    if (!annots.length) continue;
    const items = (await page.getTextContent()).items.filter((it) => 'str' in it) as unknown as TItem[];
    for (const a of annots as { quadPoints?: ArrayLike<number>; rect: number[]; color?: ArrayLike<number>; contentsObj?: { str: string } }[]) {
      const words = wordsUnder(items, a.quadPoints, a.rect);
      highlights.push({ page: p, text: words, note: a.contentsObj?.str ?? '', color: nearestColor(a.color) });
    }
  }
  return { pages: d.numPages, highlights };
}

// ── Our menus ───────────────────────────────────────────────────────────────

const ICON = {
  note: '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 2v14h9v-5a1 1 0 0 1 1-1h4V5H5Zm11 10v3.6l3.6-3.6H16ZM7 8h10v2H7V8Zm0 4h6v2H7v-2Z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M8 3h11a2 2 0 0 1 2 2v12h-2V5H8V3ZM5 7h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm0 2v10h10V9H5Z"/></svg>',
  read: '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M3 9h4l5-4v14l-5-4H3V9Zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4ZM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6Z"/></svg>',
  quote:
    '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M5 3h10l4 4v6h-2V8h-3V5H5v14h7v2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm1 6h6v2H6V9Zm0 4h6v2H6v-2Zm12 2h2v3h3v2h-3v3h-2v-3h-3v-2h3v-3Z"/></svg>',
  remove: '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 12H7L6 9Zm3 2v8h2v-8H9Zm4 0v8h2v-8h-2Z"/></svg>',
  look: '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M10 3a7 7 0 0 1 5.6 11.2l5.1 5.1-1.4 1.4-5.1-5.1A7 7 0 1 1 10 3Zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z"/></svg>',
  share:
    '<svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M18 3a3 3 0 1 1-2.2 5l-7 4a3 3 0 0 1 0 1.9l7 4A3 3 0 1 1 15 20l-7-4a3 3 0 1 1 0-4.1l7-4A3 3 0 0 1 18 3Z"/></svg>',
};

function dots(current: string | null) {
  return COLOR_NAMES.map(
    (c) =>
      `<button type="button" class="dot${c === current ? ' on' : ''}" data-color="${c}" style="background:${COLORS[c]}" aria-label="${c[0].toUpperCase() + c.slice(1)}"></button>`
  ).join('');
}

/** A menu button: its icon and word. */
const button = (act: string, icon: string, label: string, cls = '') =>
  `<button type="button" data-act="${act}"${cls ? ` class="${cls}"` : ''}>${icon}<span>${label}</span></button>`;

// The same menus as in Celestial's browser: colours / Note, Copy, Look up / Add to note, Share
// (and here Read aloud). A highlight's: colours / Note, Remove / Add to note.
const selMenu = document.createElement('div');
selMenu.className = 'menu';
selMenu.setAttribute('role', 'menu');
selMenu.innerHTML =
  `<div class="row">${dots(null)}</div>` +
  `<div class="row">${button('note', ICON.note, 'Note')}${button('copy', ICON.copy, 'Copy')}${button('look', ICON.look, 'Look up')}</div>` +
  `<div class="row">${button('quote', ICON.quote, 'Add to note', 'quote-btn')}${button('share', ICON.share, 'Share')}${button('read', ICON.read, 'Read aloud')}</div>`;
document.body.appendChild(selMenu);

/** The PDF belongs to a note: Add to note is offered (the app says so once the PDF is open). */
let canQuote = false;

const hlMenu = document.createElement('div');
hlMenu.className = 'menu';
hlMenu.setAttribute('role', 'menu');
document.body.appendChild(hlMenu);

function hideMenus() {
  selMenu.classList.remove('shown');
  hlMenu.classList.remove('shown');
}

/** Above the box when there's room, else below it (leaving room for selection handles), always on screen. */
function placeMenu(menu: HTMLElement, box: DOMRect) {
  menu.classList.add('shown');
  // Measured with the whole width free (where it was last time could squeeze its words onto two lines).
  menu.style.left = '0px';
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, box.left + box.width / 2 - w / 2));
  const above = box.top - h - 12;
  const below = box.bottom + 34;
  const top = above > 8 ? above : Math.min(below, window.innerHeight - h - 8);
  menu.style.left = `${left}px`;
  menu.style.top = `${Math.max(8, top)}px`;
}

function selectionInText(): { sel: Selection; box: DOMRect } | null {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const node = sel.anchorNode;
  const el = node && (node.nodeType === 1 ? (node as Element) : node.parentElement);
  if (!el?.closest('.textLayer')) return null;
  const box = sel.getRangeAt(0).getBoundingClientRect();
  if (!box.width && !box.height) return null;
  return { sel, box };
}

let touching = 0;
let selTimer: ReturnType<typeof setTimeout> | null = null;
/** When the last finger left the page: words changing long after that are a handle being dragged. */
let lastTouchEnd = 0;
let lastSelChangeAt = 0;
/** A selection handle is being dragged (Android keeps its touches to itself): the menu waits until it settles. */
let handleDrag = false;
/** Our own changes to the selection (putting it back) aren't a handle being dragged. */
let quietSelUntil = 0;
const SETTLE_MS = 600;
/** Where the selection's ends were, to see which one a handle moved. */
let prevSel: { sc: Node; so: number; ec: Node; eo: number } | null = null;
/** A handle dragged to an edge scrolls the pages (sideways too when zoomed in). */
const edge = edgeScroller(() => container);

function refreshSelMenu(delay = 150) {
  if (selTimer) clearTimeout(selTimer);
  selTimer = setTimeout(() => {
    selTimer = null;
    if (touching) return;
    const quiet = Date.now() - lastSelChangeAt;
    if (handleDrag && quiet < SETTLE_MS) {
      refreshSelMenu(SETTLE_MS - quiet);
      return;
    }
    handleDrag = false;
    const at = selectionInText();
    if (!at) {
      selMenu.classList.remove('shown');
      return;
    }
    hlMenu.classList.remove('shown');
    placeMenu(selMenu, at.box);
  }, delay);
}

function onSelectionChange() {
  const now = Date.now();
  lastSelChangeAt = now;
  const sel = document.getSelection();
  const range = sel && sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
  const dragged = !!range && !touching && now - lastTouchEnd > 350 && now > quietSelUntil;
  if (dragged && range && sel) {
    handleDrag = true;
    selMenu.classList.remove('shown');
    // The end that moved is where the finger is: near an edge, the pages scroll.
    const p = prevSel;
    const startMoved = !!p && (p.sc !== range.startContainer || p.so !== range.startOffset);
    const endMoved = !!p && (p.ec !== range.endContainer || p.eo !== range.endOffset);
    const focusAtStart = sel.focusNode === range.startContainer && sel.focusOffset === range.startOffset;
    const which = startMoved && !endMoved ? 'start' : endMoved && !startMoved ? 'end' : focusAtStart ? 'start' : 'end';
    const r = endRect(range, which);
    if (r) edge.follow(r);
  }
  prevSel = range ? { sc: range.startContainer, so: range.startOffset, ec: range.endContainer, eo: range.endOffset } : null;
  refreshSelMenu(dragged ? SETTLE_MS : 150);
}

document.addEventListener('selectionchange', onSelectionChange);
document.addEventListener(
  'touchstart',
  (e) => {
    touching = e.touches.length;
    edge.stop();
    if (e.touches.length === 1) {
      // A new touch: whatever a zoom was keeping selected is the finger's business now.
      keepSel = null;
      firstTouchSel = saveSel();
    }
  },
  { passive: true, capture: true }
);
const touchDone = (e: TouchEvent) => {
  touching = e.touches.length;
  lastTouchEnd = Date.now();
  refreshSelMenu();
};
document.addEventListener('touchend', touchDone, { passive: true, capture: true });
document.addEventListener('touchcancel', touchDone, { passive: true, capture: true });
container.addEventListener('scroll', () => {
  if (selMenu.classList.contains('shown') || hlMenu.classList.contains('shown')) hideMenus();
  if (!touching) refreshSelMenu();
});
// Android asks to show its text bar (hidden by the app): ours shows instead.
(window as unknown as { celNativeMenu?: (shown: boolean) => void }).celNativeMenu = (shown) => {
  if (shown) refreshSelMenu();
};

// ── Keeping the selection through a pinch ───────────────────────────────────

/** A selection by page and place in its words, so it can be found again after the pages are redrawn. */
type SavedSel = { a: { page: number; off: number }; b: { page: number; off: number } };

const layerOf = (node: Node) => ((node.nodeType === 1 ? (node as Element) : node.parentElement)?.closest('.textLayer') as HTMLElement | null) ?? null;
const pageOf = (layer: HTMLElement) => Number((layer.closest('.page') as HTMLElement | null)?.dataset.pageNumber ?? 0);

function offsetIn(layer: HTMLElement, node: Node, offset: number): number {
  const r = document.createRange();
  r.setStart(layer, 0);
  r.setEnd(node, offset);
  return r.toString().length;
}

function saveSel(): SavedSel | null {
  const s = document.getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const r = s.getRangeAt(0);
  const la = layerOf(r.startContainer);
  const lb = layerOf(r.endContainer);
  if (!la || !lb) return null;
  try {
    return { a: { page: pageOf(la), off: offsetIn(la, r.startContainer, r.startOffset) }, b: { page: pageOf(lb), off: offsetIn(lb, r.endContainer, r.endOffset) } };
  } catch {
    return null;
  }
}

/** The place `off` characters into a page's words. Between two pieces of text, a start goes to the next one, an end stays on the last. */
function pointIn(page: number, off: number, isStart: boolean): [Node, number] | null {
  const layer = viewerDiv.querySelector(`.page[data-page-number="${page}"] .textLayer`);
  if (!layer) return null;
  const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  let left = off;
  let last: Text | null = null;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const len = (n as Text).length;
    if (left < len || (left === len && !isStart)) return [n, left];
    left -= len;
    last = n as Text;
  }
  return last ? [last, last.length] : null;
}

function rangeOfSaved(saved: SavedSel): Range | null {
  const a = pointIn(saved.a.page, saved.a.off, true);
  const b = pointIn(saved.b.page, saved.b.off, false);
  if (!a || !b) return null;
  const r = document.createRange();
  try {
    r.setStart(a[0], a[1]);
    r.setEnd(b[0], b[1]);
  } catch {
    return null;
  }
  return r.collapsed ? null : r;
}

/** The selection when the first finger went down (a pinch's second finger comes a moment later). */
let firstTouchSel: SavedSel | null = null;
/** What a zoom keeps selected, until a moment after the pages are redrawn. */
let keepSel: SavedSel | null = null;
let keepUntil = 0;

/** Puts the kept selection back (if the zoom took it away) and shows its menu. */
function putSelectionBack() {
  if (!keepSel) return;
  if (Date.now() > keepUntil) {
    keepSel = null;
    return;
  }
  if (touching) return;
  const r = rangeOfSaved(keepSel);
  const s = document.getSelection();
  if (!r || !s) return;
  const cur = s.rangeCount && !s.isCollapsed ? s.getRangeAt(0) : null;
  const same =
    !!cur && cur.compareBoundaryPoints(Range.START_TO_START, r) === 0 && cur.compareBoundaryPoints(Range.END_TO_END, r) === 0;
  if (!same) {
    quietSelUntil = Date.now() + 400;
    s.removeAllRanges();
    s.addRange(r);
  }
  const box = r.getBoundingClientRect();
  if (box.bottom > 0 && box.top < window.innerHeight) {
    hlMenu.classList.remove('shown');
    placeMenu(selMenu, box);
  }
}

eventBus.on('textlayerrendered', ({ pageNumber }: { pageNumber: number }) => {
  if (keepSel && (pageNumber === keepSel.a.page || pageNumber === keepSel.b.page)) putSelectionBack();
});

/** The highlight PDF.js made last (the newest editor on that page). */
function newestEditor(pageIndex: number): Editor | null {
  if (!ui) return null;
  let last: Editor | null = null;
  for (const e of ui.getEditors(pageIndex)) last = e;
  return last;
}

async function backToReading() {
  if ((viewer.annotationEditorMode as unknown as number) !== EditorType.NONE) {
    ui?.unselectAll();
    viewer.annotationEditorMode = { mode: EditorType.NONE };
    await new Promise((r) => setTimeout(r, 0));
  }
}

/** Highlights the selected words in a colour; then maybe opens the note for it, or adds them to the PDF's note. */
function highlightSelection(color: string, then: 'none' | 'note' | 'quote') {
  const at = selectionInText();
  if (!at || !ui) return;
  const quote = at.sel.toString().replace(/\s+/g, ' ').trim();
  const pageEl = (at.sel.anchorNode as Node).parentElement?.closest('.page') as HTMLElement | null;
  const pageIndex = pageEl ? Number(pageEl.dataset.pageNumber) - 1 : 0;
  ui.updateParams(Params.HIGHLIGHT_COLOR, COLORS[color]);
  ui.highlightSelection('celestial');
  hideMenus();
  // PDF.js switches to its highlight mode and makes the highlight a moment later.
  const done = (tries: number) => {
    const ed = newestEditor(pageIndex);
    if (!ed && tries > 0) {
      setTimeout(() => done(tries - 1), 50);
      return;
    }
    void backToReading().then(() => {
      if (ed) changed();
      if (ed && then === 'note') post({ type: 'pdf-hl-note', key: ed.id, note: '', quote, color });
      if (then === 'quote' && quote) post({ type: 'pdf-quote', items: [{ text: quote, page: pageIndex + 1, note: '' }] });
    });
  };
  setTimeout(() => done(20), 30);
}

selMenu.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button');
  if (!b) return;
  e.preventDefault();
  const color = b.getAttribute('data-color');
  if (color) {
    highlightSelection(color, 'none');
    return;
  }
  const act = b.getAttribute('data-act');
  const at = selectionInText();
  if (act === 'note') highlightSelection('yellow', 'note');
  else if (act === 'quote') highlightSelection('yellow', 'quote');
  else if (act === 'copy' && at) {
    post({ type: 'pdf-copy', text: at.sel.toString() });
    at.sel.removeAllRanges();
    hideMenus();
  } else if ((act === 'look' || act === 'share') && at) {
    const text = at.sel.toString().replace(/\s+/g, ' ').trim();
    const pageEl = (at.sel.anchorNode as Node).parentElement?.closest('.page') as HTMLElement | null;
    hideMenus();
    if (!text) return;
    if (act === 'look') post({ type: 'pdf-lookup', text: text.slice(0, 300) });
    else post({ type: 'pdf-share', text, page: pageEl ? Number(pageEl.dataset.pageNumber) : viewer.currentPageNumber });
  } else if (act === 'read') {
    hideMenus();
    readFrom('selection');
  }
});
// Keep the selection when a menu button is pressed.
for (const m of [selMenu, hlMenu]) {
  m.addEventListener('mousedown', (e) => e.preventDefault());
  m.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
}

// ── Tapping a highlight ─────────────────────────────────────────────────────

let tapped: { key: string; editor: Editor | null; annotationId: string | null; quote: string } | null = null;

/** Highlights on the page under a point: ones made here, and ones saved in the file. */
function highlightAt(x: number, y: number): { editor: Editor | null; annotationId: string | null; box: DOMRect } | null {
  const inside = (r: DOMRect) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  if (ui) {
    const pages = viewerDiv.querySelectorAll<HTMLElement>('.page');
    for (const pageEl of pages) {
      const r = pageEl.getBoundingClientRect();
      if (!inside(r)) continue;
      const pageIndex = Number(pageEl.dataset.pageNumber) - 1;
      for (const ed of ui.getEditors(pageIndex)) {
        if (ed.isEmpty() || !ed.div) continue;
        const box = ed.div.getBoundingClientRect();
        if (inside(box)) return { editor: ed, annotationId: null, box };
      }
      for (const sec of pageEl.querySelectorAll<HTMLElement>('.annotationLayer .highlightAnnotation')) {
        const box = sec.getBoundingClientRect();
        if (inside(box)) return { editor: null, annotationId: sec.dataset.annotationId ?? null, box };
      }
    }
  }
  return null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const currentMode = () => viewer.annotationEditorMode as unknown as number;

/** PDF.js's highlight tool (where highlights can be changed); `editId` picks one saved in the file. */
async function editMode(editId: string | null) {
  if (currentMode() === EditorType.HIGHLIGHT && !editId) return;
  const changed = new Promise<void>((r) => eventBus.on('annotationeditormodechanged', () => r(), { once: true }));
  viewer.annotationEditorMode = { mode: EditorType.HIGHLIGHT, editId };
  await Promise.race([changed, sleep(1500)]);
}

/** The highlight as an editor, selected in the highlight tool, ready for a colour, a note or removal. */
async function editorFor(hit: { editor: Editor | null; annotationId: string | null }): Promise<Editor | null> {
  if (!ui) return null;
  const fileId = hit.annotationId ?? hit.editor?.annotationElementId ?? null;
  if (!fileId && hit.editor) {
    // Made here: the same editor, selected in the highlight tool.
    const id = hit.editor.id;
    await editMode(null);
    const ed = ui.getEditor(id) ?? hit.editor;
    ui.setSelected(ed);
    return ed;
  }
  if (!fileId) return null;
  // Saved in the file: PDF.js makes it an editor when its highlight tool opens on it.
  if (currentMode() !== EditorType.HIGHLIGHT) await editMode(fileId);
  for (let i = 0; i < 30; i++) {
    for (const pageEl of viewerDiv.querySelectorAll<HTMLElement>('.page')) {
      for (const ed of ui.getEditors(Number(pageEl.dataset.pageNumber) - 1)) {
        if (ed.annotationElementId === fileId && !ed.isEmpty()) {
          ui.setSelected(ed);
          return ed;
        }
      }
    }
    await sleep(50);
  }
  return null;
}

function showHighlightMenu(ed: Editor, box: DOMRect) {
  const color = colorOfHex(ed.color);
  const hasNote = !!ed.comment?.text;
  hlMenu.innerHTML =
    `<div class="row">${dots(color)}</div>` +
    `<div class="row"><button type="button" data-act="note">${ICON.note}<span>${hasNote ? 'Read note' : 'Note'}</span></button>` +
    `<button type="button" data-act="remove">${ICON.remove}<span>Remove</span></button></div>` +
    (canQuote ? `<div class="row"><button type="button" data-act="quote">${ICON.quote}<span>Add to note</span></button></div>` : '');
  selMenu.classList.remove('shown');
  placeMenu(hlMenu, box);
}

/** Whether a point is on the words of a range (with a little room for a finger). */
function onRange(r: Range, x: number, y: number): boolean {
  return Array.from(r.getClientRects()).some(
    (q) => (q.width >= 1 || q.height >= 1) && x >= q.left - 8 && x <= q.right + 8 && y >= q.top - 6 && y <= q.bottom + 6
  );
}

/** A finger (or the mouse) that may be a tap, and the words selected when it went down. */
let downAt: { x: number; y: number; t: number; id: number; sel: Range | null } | null = null;
container.addEventListener(
  'pointerdown',
  (e) => {
    // A second finger: a pinch, not a tap.
    if (!e.isPrimary) {
      downAt = null;
      return;
    }
    const at = selectionInText();
    downAt = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId, sel: at ? at.sel.getRangeAt(0).cloneRange() : null };
  },
  { capture: true }
);
container.addEventListener(
  'pointerup',
  (e) => {
    const d = downAt;
    downAt = null;
    if (!d || e.pointerId !== d.id || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || Date.now() - d.t > 500) return;
    if (d.sel) {
      const kept = d.sel;
      if (onRange(kept, e.clientX, e.clientY)) {
        // On the selected words: they stay selected (put back if the tap took them away) and their menu shows.
        setTimeout(() => {
          const s = document.getSelection();
          if (s && (s.isCollapsed || !s.rangeCount)) {
            quietSelUntil = Date.now() + 400;
            s.removeAllRanges();
            s.addRange(kept);
          }
          hlMenu.classList.remove('shown');
          placeMenu(selMenu, kept.getBoundingClientRect());
        }, 40);
        return;
      }
      // Away from them: done with them (a tap on a highlight then opens its menu).
      document.getSelection()?.removeAllRanges();
      selMenu.classList.remove('shown');
    }
    const hit = highlightAt(e.clientX, e.clientY);
    if (!hit) {
      // A tap anywhere else closes the menu and leaves the highlight tool.
      hlMenu.classList.remove('shown');
      tapped = null;
      void backToReading();
      return;
    }
    e.preventDefault();
    const onMark = !!(e.target as Element).closest?.('.note-mark');
    void (async () => {
      const ed = await editorFor(hit);
      if (!ed) return;
      tapped = { key: ed.id, editor: ed, annotationId: hit.annotationId, quote: '' };
      if (onMark && ed.comment?.text) {
        post({ type: 'pdf-hl-note', key: ed.id, note: ed.comment.text, quote: '', color: colorOfHex(ed.color) });
        return;
      }
      showHighlightMenu(ed, ed.div?.getBoundingClientRect() ?? hit.box);
    })();
  },
  { capture: true }
);

hlMenu.addEventListener('click', (e) => {
  const b = (e.target as Element).closest('button');
  if (!b || !tapped?.editor || !ui) return;
  e.preventDefault();
  const ed = tapped.editor;
  const color = b.getAttribute('data-color');
  if (color) {
    // On the selected highlight (PDF.js keeps the change to save it).
    ui.setSelected(ed);
    ui.updateParams(Params.HIGHLIGHT_COLOR, COLORS[color]);
    hlMenu.classList.remove('shown');
    tapped = null;
    void backToReading();
    changed();
    return;
  }
  const act = b.getAttribute('data-act');
  if (act === 'remove') {
    ui.setSelected(ed);
    (ui as unknown as { delete(): void }).delete();
    hlMenu.classList.remove('shown');
    tapped = null;
    void backToReading();
    changed();
  } else if (act === 'note') {
    hlMenu.classList.remove('shown');
    post({ type: 'pdf-hl-note', key: ed.id, note: ed.comment?.text ?? '', quote: '', color: colorOfHex(ed.color) });
  } else if (act === 'quote') {
    const fileId = tapped.annotationId;
    hlMenu.classList.remove('shown');
    tapped = null;
    void (async () => {
      const text = await wordsOfHighlight(ed, fileId);
      void backToReading();
      // No words (a picture, or a scan before its words are in): the app says so.
      post({ type: 'pdf-quote', items: text ? [{ text, page: ed.pageIndex + 1, note: ed.comment?.text ?? '' }] : [] });
    })();
  }
});

/** The words under a highlight: one saved in the file (by its id), or one made here. */
async function wordsOfHighlight(ed: Editor, fileId: string | null): Promise<string> {
  if (!doc) return '';
  const page = await doc.getPage(ed.pageIndex + 1);
  let quads: ArrayLike<number> | null | undefined;
  let rect: number[] | null | undefined;
  const id = fileId ?? ed.annotationElementId ?? null;
  if (id) {
    const a = (await page.getAnnotations()).find((x: { id?: string }) => x.id === id) as
      | { quadPoints?: ArrayLike<number>; rect?: number[] }
      | undefined;
    quads = a?.quadPoints;
    rect = a?.rect;
  }
  if (!quads && !rect) {
    const made = (ed as unknown as { serialize?: () => { quadPoints?: ArrayLike<number>; rect?: number[] } | null }).serialize?.();
    quads = made?.quadPoints;
    rect = made?.rect;
  }
  if (!quads && !rect) return '';
  const items = (await page.getTextContent()).items.filter((it) => 'str' in it) as unknown as TItem[];
  return wordsUnder(items, quads, rect);
}

function setNote(key: string, text: string) {
  const ed = ui?.getEditor(key);
  if (!ed) return;
  ed.comment = (text.trim() ? text : null) as unknown as { text: string };
  tapped = null;
  void backToReading().then(() => refreshNoteMarks(ed.pageIndex + 1));
  changed();
}

// ── A small mark on highlights that have a note (tap it to read the note) ────

const MARK_COLORS: Record<string, string> = {
  yellow: '#f5d86a',
  green: '#9fdc90',
  blue: '#a9cbff',
  pink: '#ffadc9',
  purple: '#cbb3ff',
};
type Annot = { id: string; subtype: string; contentsObj?: { str: string }; color?: ArrayLike<number> };
const annotsOf = new Map<number, Promise<Annot[]>>();

function addMark(host: HTMLElement, color: string) {
  const mark = document.createElement('span');
  mark.className = 'note-mark';
  mark.style.background = MARK_COLORS[color] ?? MARK_COLORS.yellow;
  mark.setAttribute('aria-label', 'Has a note');
  host.appendChild(mark);
}

const markRound = new Map<number, number>();

async function refreshNoteMarks(pageNumber: number) {
  const pageEl = viewerDiv.querySelector<HTMLElement>(`.page[data-page-number="${pageNumber}"]`);
  if (!pageEl || !doc) return;
  // Only the latest refresh of a page draws (they can overlap).
  const round = (markRound.get(pageNumber) ?? 0) + 1;
  markRound.set(pageNumber, round);
  if (!annotsOf.has(pageNumber)) annotsOf.set(pageNumber, doc.getPage(pageNumber).then((pg) => pg.getAnnotations()));
  const annots = await (annotsOf.get(pageNumber) as Promise<Annot[]>);
  if (markRound.get(pageNumber) !== round) return;
  pageEl.querySelectorAll('.note-mark').forEach((m) => m.remove());
  const madeHere = new Set<string>();
  if (ui) {
    for (const ed of ui.getEditors(pageNumber - 1)) {
      if (ed.annotationElementId) madeHere.add(ed.annotationElementId);
      if (ed.div && !ed.isEmpty() && ed.comment?.text) addMark(ed.div, colorOfHex(ed.color));
    }
  }
  for (const a of annots) {
    if (a.subtype !== 'Highlight' || !a.contentsObj?.str || madeHere.has(a.id)) continue;
    const sec = pageEl.querySelector<HTMLElement>(`.annotationLayer [data-annotation-id="${a.id}"]`);
    if (sec) addMark(sec, nearestColor(a.color));
  }
}

eventBus.on('annotationlayerrendered', ({ pageNumber }: { pageNumber: number }) => void refreshNoteMarks(pageNumber));
eventBus.on('annotationeditormodechanged', () => {
  for (const pageEl of viewerDiv.querySelectorAll<HTMLElement>('.page')) void refreshNoteMarks(Number(pageEl.dataset.pageNumber));
});

// Links in the PDF open in the browser (through the app).
container.addEventListener(
  'click',
  (e) => {
    const a = (e.target as Element).closest('a[href]') as HTMLAnchorElement | null;
    if (!a) return;
    const href = a.href;
    if (/^(https?|mailto|tel):/i.test(href)) {
      e.preventDefault();
      e.stopPropagation();
      post({ type: 'pdf-link', url: href });
    }
  },
  { capture: true }
);

// ── Pinch to zoom ───────────────────────────────────────────────────────────

let pinch: { d0: number; s0: number; fx: number; fy: number; left: number; top: number } | null = null;
const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

container.addEventListener(
  'touchstart',
  (e) => {
    if (e.touches.length !== 2 || !doc) return;
    const box = container.getBoundingClientRect();
    // The selected words stay selected through the zoom.
    keepSel = firstTouchSel ?? saveSel();
    pinch = {
      d0: dist(e.touches),
      s0: viewer.currentScale,
      fx: (e.touches[0].clientX + e.touches[1].clientX) / 2 - box.left,
      fy: (e.touches[0].clientY + e.touches[1].clientY) / 2 - box.top,
      left: container.scrollLeft,
      top: container.scrollTop,
    };
    hideMenus();
  },
  { passive: true }
);
container.addEventListener(
  'touchmove',
  (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const k = dist(e.touches) / pinch.d0;
    viewerDiv.style.transformOrigin = `${pinch.left + pinch.fx}px ${pinch.top + pinch.fy}px`;
    viewerDiv.style.transform = `scale(${k})`;
  },
  { passive: false }
);
container.addEventListener('touchend', (e) => {
  if (!pinch || e.touches.length >= 2) return;
  const p = pinch;
  pinch = null;
  const m = /scale\(([\d.]+)\)/.exec(viewerDiv.style.transform);
  const k = m ? Number(m[1]) : 1;
  viewerDiv.style.transform = '';
  const next = Math.min(5, Math.max(0.4, p.s0 * k));
  const ratio = next / p.s0;
  viewer.currentScale = next;
  // The point between the fingers stays where it was.
  container.scrollLeft = (p.left + p.fx) * ratio - p.fx;
  container.scrollTop = (p.top + p.fy) * ratio - p.fy;
  // The words that were selected are selected again once the pages are redrawn.
  if (keepSel) {
    keepUntil = Date.now() + 1500;
    for (const ms of [120, 450, 1000]) setTimeout(putSelectionBack, ms);
  }
});

// ── Pages (jump to a page) ──────────────────────────────────────────────────

let gridBuilt = false;
const thumbs = new IntersectionObserver(
  (seen) => {
    for (const s of seen) {
      if (!s.isIntersecting || !doc) continue;
      const cell = s.target as HTMLElement;
      thumbs.unobserve(cell);
      const n = Number(cell.dataset.page);
      void doc.getPage(n).then((page) => {
        const vp = page.getViewport({ scale: 1 });
        const scale = (cell.clientWidth * (window.devicePixelRatio || 1)) / vp.width;
        const view = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(view.width);
        canvas.height = Math.floor(view.height);
        cell.querySelector('.thumb')?.appendChild(canvas);
        return page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: view }).promise;
      });
    }
  },
  { root: grid, rootMargin: '400px 0px' }
);

function openGrid(open: boolean) {
  if (grid.hidden === !open) return;
  grid.hidden = !open;
  hideMenus();
  post({ type: 'pdf-grid', open });
  if (!open || !doc || gridBuilt) return;
  gridBuilt = true;
  const frag = document.createDocumentFragment();
  for (let n = 1; n <= doc.numPages; n++) {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = 'cell';
    cell.dataset.page = String(n);
    cell.innerHTML = `<div class="thumb"></div><span>${n}</span>`;
    cell.setAttribute('aria-label', `Page ${n}`);
    frag.appendChild(cell);
    thumbs.observe(cell);
  }
  grid.appendChild(frag);
}

grid.addEventListener('click', (e) => {
  const cell = (e.target as Element).closest('.cell') as HTMLElement | null;
  if (!cell) return;
  viewer.currentPageNumber = Number(cell.dataset.page);
  openGrid(false);
  post({ type: 'pdf-page', page: viewer.currentPageNumber, pages: doc?.numPages ?? 0 });
});

// ── Read aloud ──────────────────────────────────────────────────────────────

const pageTexts = new Map<number, string>();

/** A page's own words, line by line. */
async function wordsOn(page: Awaited<ReturnType<Doc['getPage']>>): Promise<string> {
  const tc = await page.getTextContent();
  return (tc.items as unknown as TItem[])
    .map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : '') : ''))
    .join('')
    .replace(/[ \t]+\n/g, '\n');
}

async function pageText(n: number): Promise<string> {
  const known = pageTexts.get(n);
  if (known !== undefined) return known;
  if (!doc) return '';
  const text = await wordsOn(await doc.getPage(n));
  pageTexts.set(n, text);
  return text;
}

async function readFrom(from: 'page' | 'selection') {
  if (!doc) return;
  let first = viewer.currentPageNumber;
  let start = 0;
  if (from === 'selection') {
    const at = selectionInText();
    const pageEl = at?.sel.anchorNode?.parentElement?.closest('.page') as HTMLElement | null;
    if (at && pageEl) {
      first = Number(pageEl.dataset.pageNumber);
      const text = await pageText(first);
      const words = at.sel.toString().replace(/\s+/g, ' ').trim().slice(0, 40);
      const i = text.replace(/\s/g, ' ').indexOf(words);
      start = Math.max(0, i);
      at.sel.removeAllRanges();
    }
  }
  const blocks: string[] = [];
  for (let n = first; n <= doc.numPages; n++) blocks.push(await pageText(n));
  if (!blocks.some((b) => b.trim())) {
    post({ type: 'pdf-read-none' });
    return;
  }
  post({ type: 'pdf-read', page: first, blocks, start });
}

let readMarks: HTMLElement[] = [];

function clearMarks() {
  for (const el of readMarks) el.classList.remove('reading');
  readMarks = [];
}

/** Marks the text layer's pieces covering [start, end) of a page's text. */
function markRead(page: number, start: number, end: number, scroll: boolean) {
  clearMarks();
  const pageEl = viewerDiv.querySelector<HTMLElement>(`.page[data-page-number="${page}"]`);
  const layer = pageEl?.querySelector('.textLayer');
  if (!pageEl || !layer || !layer.children.length) {
    viewer.scrollPageIntoView({ pageNumber: page });
    pending = { page, start, end };
    return;
  }
  let at = 0;
  for (const child of Array.from(layer.childNodes)) {
    const el = child as HTMLElement;
    if (el.nodeName === 'BR') {
      at += 1;
      continue;
    }
    const len = (el.textContent ?? '').length;
    if (at < end && at + len > start && el.nodeType === 1) {
      el.classList.add('reading');
      readMarks.push(el);
    }
    at += len;
  }
  if (scroll && readMarks[0]) readMarks[0].scrollIntoView({ block: 'center', behavior: 'smooth' });
}

let pending: { page: number; start: number; end: number } | null = null;
let lastMark: { page: number; start: number; end: number } | null = null;
let userScrolledAt = 0;
container.addEventListener('touchmove', () => {
  userScrolledAt = Date.now();
}, { passive: true });

eventBus.on('textlayerrendered', ({ pageNumber }: { pageNumber: number }) => {
  if (pending && pending.page === pageNumber) {
    const p = pending;
    pending = null;
    markRead(p.page, p.start, p.end, true);
  }
});

// ── The hidden reader: a PDF's words for search ─────────────────────────────
// The app runs this page out of sight to read PDFs from elsewhere (scans made in the app are read
// from their page pictures). Nothing is drawn on screen; one PDF at a time.

const reading = new Assembler();
/** Enough words for a phone's search and Claude; a longer PDF's later pages are left out. */
const MAX_WORDS = 1_000_000;
/** A page with fewer letters than this is never a scan (a scanned page's stamp or header can have this many). */
const FEW_LETTERS = 400;
/** Pixels in a picture big enough to be a scanned page (a logo or a signature is smaller). */
const SCAN_PIXELS = 300_000;

/**
 * Whether a page is mostly a picture: almost no letters of its own, or a big picture with not
 * many (a scanned page with a stamp, a "digitally signed" line or a header printed on it).
 */
async function wantsPicture(page: Awaited<ReturnType<Doc['getPage']>>, letters: number, minChars: number): Promise<boolean> {
  if (letters < minChars) return true;
  if (letters >= FEW_LETTERS) return false;
  const ops = await page.getOperatorList();
  const O = pdfjsLib.OPS;
  for (let k = 0; k < ops.fnArray.length; k++) {
    const fn = ops.fnArray[k];
    const args = ops.argsArray[k] as unknown as [unknown, number?, number?] | null;
    let px = 0;
    if (fn === O.paintImageXObject || fn === O.paintImageXObjectRepeat) px = (args?.[1] ?? 0) * (args?.[2] ?? 0);
    else if (fn === O.paintInlineImageXObject || fn === O.paintImageMaskXObject) {
      const img = args?.[0] as { width?: number; height?: number } | undefined;
      px = (img?.width ?? 0) * (img?.height ?? 0);
    }
    if (px >= SCAN_PIXELS) return true;
  }
  return false;
}

async function readWords(job: number, data: Uint8Array, minChars: number, maxPictures: number, side: number) {
  const task = pdfjsLib.getDocument({ data, useSystemFonts: true, enableXfa: false });
  try {
    const d = await task.promise;
    const pages: string[] = [];
    const pictures: number[] = [];
    let total = 0;
    for (let n = 1; n <= d.numPages && total < MAX_WORDS; n++) {
      const page = await d.getPage(n);
      const text = (await wordsOn(page)).trim();
      pages.push(text);
      total += text.length;
      if (pictures.length < maxPictures && (await wantsPicture(page, text.replace(/\s/g, '').length, minChars))) {
        // A scanned page: a picture of it for the phone's reader.
        const vp = page.getViewport({ scale: 1 });
        const view = page.getViewport({ scale: Math.min(4, side / Math.max(vp.width, vp.height)) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(view.width);
        canvas.height = Math.floor(view.height);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: view }).promise;
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
        canvas.width = 0;
        canvas.height = 0;
        if (blob) {
          const parts = pieces(new Uint8Array(await blob.arrayBuffer()));
          parts.forEach((b64, i) => post({ type: 'pdf-words-pic', job, page: n, i, n: parts.length, b64 }));
          pictures.push(n);
        }
      } else if (n % 20 === 0) post({ type: 'pdf-words-busy', job, page: n });
      page.cleanup();
    }
    post({ type: 'pdf-words', job, pages, pictures });
  } catch (e) {
    const password = (e as Error)?.name === 'PasswordException';
    post({ type: 'pdf-words-failed', job, message: password ? 'This PDF has a password.' : String((e as Error)?.message ?? e), password });
  } finally {
    void task.destroy();
  }
}

// ── Commands from the app ───────────────────────────────────────────────────

const incoming = new Assembler();

function handle(c: PdfCommand) {
  switch (c.cmd) {
    case 'part': {
      const all = incoming.add(c.i, c.n, c.b64);
      if (all) void open(all);
      return;
    }
    case 'find':
      eventBus.dispatch('find', {
        source: null,
        type: c.again ? 'again' : '',
        query: c.q,
        caseSensitive: false,
        entireWord: false,
        highlightAll: true,
        findPrevious: !!c.back,
        matchDiacritics: false,
      });
      return;
    case 'findEnd':
      eventBus.dispatch('findbarclose', { source: null });
      return;
    case 'grid':
      openGrid(c.open);
      return;
    case 'goto':
      viewer.currentPageNumber = c.page;
      return;
    case 'save':
      void save(c.id);
      return;
    case 'note':
      setNote(c.key, c.text);
      return;
    case 'noteClosed':
      tapped = null;
      void backToReading();
      return;
    case 'read':
      void readFrom(c.from);
      return;
    case 'readMark': {
      lastMark = { page: c.page, start: c.start, end: c.end };
      // The words being said stay in view, unless the reader scrolled in the last few seconds.
      markRead(c.page, c.start, c.end, Date.now() - userScrolledAt > 4000);
      return;
    }
    case 'readFollow':
      userScrolledAt = 0;
      if (lastMark) markRead(lastMark.page, lastMark.start, lastMark.end, true);
      return;
    case 'readEnd':
      lastMark = null;
      pending = null;
      clearMarks();
      return;
    case 'canQuote':
      canQuote = c.on;
      document.body.classList.toggle('can-quote', c.on);
      return;
    case 'words': {
      const all = reading.add(c.i, c.n, c.b64);
      if (all) void readWords(c.job, all, c.minChars ?? 20, c.maxPictures ?? 100, c.side ?? 2000);
      return;
    }
  }
}

(window as unknown as { celPdf: (c: PdfCommand) => void }).celPdf = (c) => {
  try {
    handle(c);
  } catch (e) {
    post({ type: 'pdf-error', message: String((e as Error)?.message ?? e) });
  }
};

post({ type: 'pdf-ready' });
