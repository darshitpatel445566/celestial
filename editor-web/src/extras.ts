/**
 * Folding under headings, gold #tags, and the menu that pops up for selected words.
 */
import type { Editor } from '@tiptap/core';
import Heading from '@tiptap/extension-heading';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, Selection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';

import type { CelMessage } from '../../src/notes/editor/protocol';
import { edgeScroller } from './edgeScroll';
import { addHighlight, openHighlightMenu } from './highlight';
import { taskFrom } from './taskMark';
import { place } from './menuPlace';
import { markLookup } from './quotes';
import { startReading } from './read';

// ── Folding under headings ──────────────────────────────────────────────────

/** Headings remember whether what is under them is folded away (saved with the note). */
export const FoldHeading = Heading.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      collapsed: {
        default: false,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-collapsed') === 'true',
        renderHTML: (attrs: { collapsed?: boolean }) => (attrs.collapsed ? { 'data-collapsed': 'true' } : {}),
      },
    };
  },
});

type Section = { pos: number; node: PMNode; level: number; end: number; hasBody: boolean };

/**
 * Every top-level heading with the range it owns: down to the next heading of the same size or
 * bigger (a voice note's text heading: down to the end of that text). `end` is where it stops.
 */
function sections(doc: PMNode): Section[] {
  const tops: { pos: number; node: PMNode }[] = [];
  doc.forEach((node, offset) => tops.push({ pos: offset, node }));
  const out: Section[] = [];
  tops.forEach((t, i) => {
    if (t.node.type.name !== 'heading') return;
    const level = t.node.attrs.level as number;
    // A voice note's text heading owns just its own text (up to the next text of that voice note);
    // it never ends another heading's part.
    const of = t.node.attrs.of as string | null;
    let j = i + 1;
    while (j < tops.length) {
      const n = tops[j].node;
      if (of ? n.attrs.of !== of || n.type.name === 'heading' : n.type.name === 'heading' && !n.attrs.of && (n.attrs.level as number) <= level)
        break;
      j++;
    }
    const end = j < tops.length ? tops[j].pos : doc.content.size;
    out.push({ pos: t.pos, node: t.node, level, end, hasBody: j > i + 1 });
  });
  return out;
}

/** The ranges hidden right now (a folded heading inside a folded one is already hidden). */
function hiddenRanges(doc: PMNode): { heading: number; from: number; to: number }[] {
  const out: { heading: number; from: number; to: number }[] = [];
  for (const s of sections(doc)) {
    if (!s.node.attrs.collapsed || !s.hasBody) continue;
    const from = s.pos + s.node.nodeSize;
    if (out.some((r) => from >= r.from && from < r.to)) continue;
    out.push({ heading: s.pos, from, to: s.end });
  }
  return out;
}

const FOLD_DOWN =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const FOLD_RIGHT =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

const foldKey = new PluginKey('celFold');

function setCollapsed(view: EditorView, pos: number, collapsed: boolean) {
  const node = view.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'heading') return;
  const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, collapsed });
  // Folding is not an edit to undo.
  tr.setMeta('addToHistory', false).setMeta(foldKey, true);
  view.dispatch(tr);
}

/**
 * Unfolds what hides the spot at `pos` (the headings it sits under that are folded), and the
 * heading at `pos` itself when `self`: a link opening a part shows it with what is under it.
 */
export function unfoldAround(view: EditorView, pos: number, self: boolean) {
  const tr = view.state.tr;
  let changed = false;
  for (const s of sections(view.state.doc)) {
    if (!s.node.attrs.collapsed) continue;
    const inside = pos > s.pos && pos < s.end;
    if (inside || (self && s.pos === pos)) {
      tr.setNodeMarkup(s.pos, undefined, { ...s.node.attrs, collapsed: false });
      changed = true;
    }
  }
  if (changed) view.dispatch(tr.setMeta('addToHistory', false).setMeta(foldKey, true));
}

function foldButton(view: EditorView, pos: number, collapsed: boolean): HTMLElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `fold${collapsed ? ' folded-head' : ''}`;
  b.contentEditable = 'false';
  b.setAttribute('aria-label', collapsed ? 'Show what is under this heading' : 'Fold what is under this heading');
  b.setAttribute('aria-expanded', String(!collapsed));
  b.innerHTML = collapsed ? FOLD_RIGHT : FOLD_DOWN;
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('touchend', (e) => {
    e.preventDefault();
    setCollapsed(view, pos, !collapsed);
  });
  b.addEventListener('click', (e) => {
    e.preventDefault();
    setCollapsed(view, pos, !collapsed);
  });
  return b;
}

/**
 * A ▾ at the right end of every heading with something under it. Tap it and the part under the
 * heading folds away (▸ brings it back). Moving the caret into a folded part unfolds it.
 */
export function foldPlugin() {
  return new Plugin({
    key: foldKey,
    props: {
      decorations(state) {
        const decos: Decoration[] = [];
        for (const s of sections(state.doc)) {
          if (!s.hasBody) continue;
          const collapsed = !!s.node.attrs.collapsed;
          const at = s.pos + s.node.nodeSize - 1;
          decos.push(
            Decoration.widget(at, (view) => foldButton(view, s.pos, collapsed), {
              side: 1,
              key: `fold:${s.pos}:${collapsed}`,
              ignoreSelection: true,
              stopEvent: () => true,
            })
          );
          if (collapsed) decos.push(Decoration.node(s.pos, s.pos + s.node.nodeSize, { class: 'is-folded' }));
        }
        for (const r of hiddenRanges(state.doc)) {
          state.doc.nodesBetween(r.from, r.to, (node, pos) => {
            if (pos >= r.from && pos + node.nodeSize <= r.to) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'fold-hidden' }));
            return false;
          });
        }
        return DecorationSet.create(state.doc, decos);
      },
    },
    appendTransaction(trs, _old, state) {
      if (!trs.some((t) => t.selectionSet || t.docChanged)) return null;
      const head = state.selection.head;
      const hit = hiddenRanges(state.doc).find((r) => head > r.from && head < r.to);
      if (!hit) return null;
      const node = state.doc.nodeAt(hit.heading);
      if (!node) return null;
      return state.tr
        .setNodeMarkup(hit.heading, undefined, { ...node.attrs, collapsed: false })
        .setMeta('addToHistory', false)
        .setMeta(foldKey, true);
    },
  });
}

// ── #tags ───────────────────────────────────────────────────────────────────

/** Same rule as the app's tag list: # then a word with at least one letter. */
const TAG = /(^|[^\p{L}\p{M}\p{N}_&])(#[\p{L}\p{M}\p{N}_-]*\p{L}[\p{L}\p{M}\p{N}_-]*)/gu;

/** The note's tags, lowercased, in order of first use. */
export function tagsIn(doc: PMNode): string[] {
  const seen = new Set<string>();
  doc.descendants((node) => {
    if (!node.isText || !node.text) return true;
    for (const m of node.text.matchAll(TAG)) seen.add(m[2].slice(1).toLowerCase());
    return true;
  });
  return [...seen];
}

/** #words show in gold as they are typed. */
export function tagPlugin() {
  return new Plugin({
    key: new PluginKey('celTags'),
    props: {
      decorations(state: EditorState) {
        const decos: Decoration[] = [];
        state.doc.descendants((node, pos) => {
          if (!node.isText || !node.text) return true;
          if (node.marks.some((m) => m.type.name === 'link')) return true;
          for (const m of node.text.matchAll(TAG)) {
            const from = pos + (m.index ?? 0) + m[1].length;
            decos.push(Decoration.inline(from, from + m[2].length, { class: 'tag' }));
          }
          return true;
        });
        return DecorationSet.create(state.doc, decos);
      },
    },
  });
}

// ── The menus for selected words and for the caret ──────────────────────────

/** A menu button: an icon, or a word when `text` is set. */
type MenuItem = { label: string; icon?: string; text?: string };

const ICON = (path: string) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

// Cut, Copy, Paste and Select all use the usual signs: scissors, two sheets, a clipboard (with a T
// for words only, no formatting) and a dashed box.
const CLIPBOARD = '<path d="M9 4.5H7.5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-12a2 2 0 0 0-2-2H15"/><rect x="9" y="3" width="6" height="3.2" rx="1"/>';
const ITEMS: Record<string, MenuItem> = {
  cut: {
    label: 'Cut',
    icon: ICON('<circle cx="6" cy="6.5" r="2.6"/><circle cx="6" cy="17.5" r="2.6"/><path d="M8.3 8.1L20 18.5M8.3 15.9L20 5.5"/>'),
  },
  copy: {
    label: 'Copy',
    icon: ICON(
      '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
    ),
  },
  paste: { label: 'Paste', icon: ICON(CLIPBOARD) },
  pastePlain: { label: 'Paste without formatting', icon: ICON(`${CLIPBOARD}<path d="M9.5 10.5h5M12 10.5V17"/>`) },
  task: {
    label: 'Add to Tasks',
    icon: ICON('<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>'),
  },
  highlight: {
    label: 'Highlight',
    icon: ICON('<path d="M15 4l5 5-8.5 8.5H7v-4.5z"/><path d="M13.5 5.5l5 5"/><path d="M4 20h9"/>'),
  },
  selectAll: {
    label: 'Select all',
    icon: ICON('<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2.4"/><rect x="9" y="9" width="6" height="6" rx="1"/>'),
  },
  bold: { label: 'Bold', icon: '<b class="glyph">B</b>' },
  italic: { label: 'Italic', icon: '<i class="glyph serif">I</i>' },
  underline: { label: 'Underline', icon: '<u class="glyph">U</u>' },
  strike: { label: 'Strikethrough', icon: '<s class="glyph">S</s>' },
  quote: { label: 'Quote', icon: ICON('<path d="M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6"/>') },
  search: { label: 'Search the web', icon: ICON('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>') },
  read: {
    label: 'Read aloud from here',
    icon: ICON('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  },
  ask: {
    label: 'Ask an AI app',
    icon: ICON(
      '<path d="M10 3.5l1.6 4.4 4.4 1.6-4.4 1.6L10 15.5l-1.6-4.4L4 9.5l4.4-1.6z"/><path d="M17.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    ),
  },
};

const FORMAT_KEYS = ['bold', 'italic', 'underline', 'strike', 'quote'] as const;

/** The menu for selected words, row by row; '|' is a divider. */
const SELECTION_ROWS = [
  ['highlight', 'task', '|', 'cut', 'copy', 'paste', 'pastePlain', 'selectAll'],
  ['bold', 'italic', 'underline', 'strike', 'quote', '|', 'search', 'read', 'ask'],
];

/** The menu for a caret, shown where Android would have shown its Paste bar. */
const CARET_ROWS = [['paste', 'pastePlain', 'selectAll', '|', 'read']];

function buildMenu(rows: string[][], label: string, onPress: (key: string) => void) {
  const menu = document.createElement('div');
  menu.className = 'sel-menu';
  menu.setAttribute('role', 'toolbar');
  menu.setAttribute('aria-label', label);
  const buttons = new Map<string, HTMLButtonElement>();
  for (const row of rows) {
    const line = document.createElement('div');
    line.className = 'sel-row';
    for (const [at, key] of row.entries()) {
      if (key === '|') {
        const sep = document.createElement('span');
        sep.className = 'sel-sep';
        // A divider that only stands beside an item the quick card leaves out goes with it.
        if ((row[at + 1] === 'read' && at + 2 === row.length) || (row[at - 1] === 'highlight' && at === 1)) {
          sep.dataset.notInQuick = '';
        }
        line.append(sep);
        continue;
      }
      const item = ITEMS[key];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = item.text ? 'sel-btn text' : 'sel-btn';
      b.setAttribute('aria-label', item.label);
      // The quick card is for jotting: Read aloud and Highlight live in the note's own page.
      if (key === 'read' || key === 'highlight' || key === 'task') b.dataset.notInQuick = '';
      if (item.text) b.textContent = item.text;
      else b.innerHTML = item.icon ?? '';
      // A finger that slid away (scrolling) doesn't press the button.
      let startX = 0;
      let startY = 0;
      b.addEventListener(
        'touchstart',
        (e) => {
          startX = e.touches[0]?.clientX ?? 0;
          startY = e.touches[0]?.clientY ?? 0;
        },
        { passive: true },
      );
      b.addEventListener('touchend', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const t = e.changedTouches[0];
        if (t && Math.hypot(t.clientX - startX, t.clientY - startY) > 12) return;
        onPress(key);
      });
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onPress(key);
      });
      buttons.set(key, b);
      line.append(b);
    }
    menu.append(line);
  }
  // The buttons never take focus, so the words stay selected and the keyboard stays up.
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  return { menu, buttons };
}

type NativeMenuWindow = { celNativeMenu?: (shown: boolean) => void };

/**
 * Our own menus replace Android's text bar (the app hides it). Selected words get two rows: Cut,
 * Copy, Paste, Paste plain and Select all; then bold, italic, underline, strikethrough and quote,
 * Search the web, Read aloud and Ask AI. With only a caret, when Android would have offered Paste
 * (a long press, or a tap on the caret's handle), we offer Paste, Paste plain, Select all and Read
 * aloud. In the title the formatting buttons are greyed out.
 */
export function selectionMenuPlugin(editor: () => Editor, post: (m: CelMessage) => void) {
  return new Plugin({
    key: new PluginKey('celSelectionMenu'),
    view(view) {
      const host = (view.dom.closest('.page') as HTMLElement | null) ?? document.body;
      const sel = buildMenu(SELECTION_ROWS, 'Selected words', (key) => run(key));
      const caret = buildMenu(CARET_ROWS, 'Paste or select', (key) => run(key));
      caret.menu.classList.add('caret');
      host.append(sel.menu, caret.menu);

      let timer: ReturnType<typeof setTimeout> | null = null;
      let touching = false;
      /** Android asked for its Paste bar with only a caret; ours shows once the finger is up. */
      let caretWanted = false;
      /** When the last finger left the page (a selection changing long after is a handle being dragged). */
      let lastTouchEnd = 0;
      /** A finger that may be a tap: where and when it went down, and whether words were selected then. */
      let tapStart: { x: number; y: number; at: number; hadWords: boolean } | null = null;
      /** No Paste bar for a moment after a tap on or off selected words. */
      let quietCaretUntil = 0;
      /** A selection handle dragged to the top or bottom scrolls the note. */
      const edge = edgeScroller(() => host);

      const hideSel = () => sel.menu.classList.remove('shown');
      const hideCaretNow = () => caret.menu.classList.remove('shown');
      const dropCaret = () => {
        caretWanted = false;
        hideCaretNow();
      };
      const hideAll = () => {
        hideSel();
        dropCaret();
      };

      const run = (key: string) => {
        const ed = editor();
        const { from, to, empty } = view.state.selection;
        const doc = view.state.doc;
        const inTitle = view.state.selection.$from.parent.type.name === 'noteTitle';
        switch (key) {
          case 'bold':
          case 'italic':
          case 'underline':
          case 'strike':
            if (!inTitle) ed.chain().toggleMark(key).run();
            refresh();
            return;
          case 'quote':
            if (!inTitle) ed.chain().toggleBlockquote().run();
            refresh();
            return;
          case 'cut':
          case 'copy': {
            if (empty) return;
            const { dom, text } = view.serializeForClipboard(view.state.selection.content());
            let copied = false;
            try {
              copied = document.execCommand(key);
            } catch {
              copied = false;
            }
            if (!copied && key === 'cut') ed.chain().deleteSelection().run();
            post({ type: 'cel-copy', payload: { text, html: dom.innerHTML, copied, cut: key === 'cut' } });
            hideAll();
            return;
          }
          case 'paste':
          case 'pastePlain':
            post({ type: 'cel-paste', payload: { plain: key === 'pastePlain' } });
            hideAll();
            return;
          case 'selectAll':
            dropCaret();
            ed.commands.selectAll();
            return;
          case 'highlight': {
            // Yellow at first; its own menu opens to switch colour, write a note or remove it.
            const id = addHighlight(ed);
            hideAll();
            if (id) {
              post({ type: 'cel-haptic' });
              setTimeout(() => openHighlightMenu(id), 30);
            }
            return;
          }
          case 'task': {
            // The selected words as a task: the app opens the task box with them.
            const t = taskFrom(ed);
            hideAll();
            if (t.text) post({ type: 'cel-task-from', payload: { ...t, direct: true } });
            return;
          }
          case 'search': {
            const words = doc.textBetween(from, to, ' ', ' ').replace(/\s+/g, ' ').trim();
            // Quotes added from the Look up sheet go under this line.
            if (words) {
              markLookup(view, from);
              post({ type: 'cel-search', payload: words.slice(0, 300) });
            }
            hideAll();
            return;
          }
          case 'read':
            // From the selection (or caret) to the end of the note.
            hideAll();
            startReading(ed, false, post);
            return;
          case 'ask': {
            const text = doc.textBetween(from, to, '\n', '\n').trim();
            if (text) post({ type: 'cel-ask', payload: text.slice(0, 20000) });
            hideAll();
            return;
          }
        }
      };

      const refresh = () => {
        const ed = editor();
        const s = view.state.selection;
        // A link chip on its own has its own bar (Open · Remove).
        const chipOnly = s instanceof NodeSelection && s.node.type.name === 'noteLink';
        if (touching || s.empty || chipOnly || !view.hasFocus() || !ed.isEditable) {
          hideSel();
          return;
        }
        dropCaret();
        const inTitle = s.$from.parent.type.name === 'noteTitle';
        for (const k of FORMAT_KEYS) {
          const b = sel.buttons.get(k)!;
          b.classList.toggle('on', !inTitle && ed.isActive(k === 'quote' ? 'blockquote' : k));
          b.disabled = inTitle;
        }
        // The title can't be highlighted.
        sel.buttons.get('highlight')!.disabled = inTitle;
        place(sel.menu, host, view, s.from, s.to);
      };

      const showCaret = () => {
        const s = view.state.selection;
        if (!caretWanted || touching) return;
        if (!s.empty || !view.hasFocus() || !editor().isEditable) {
          dropCaret();
          return;
        }
        place(caret.menu, host, view, s.from, s.from);
        // The link bar (caret in a link) gives way to Paste or select.
        document.querySelector('.link-bar')?.classList.remove('shown');
      };

      /** Words changing with no finger on the page: a selection handle is being dragged (Android keeps those touches to itself). */
      const handleDragged = () => !touching && Date.now() - lastTouchEnd > 350;

      const schedule = () => {
        if (timer) clearTimeout(timer);
        hideSel();
        hideCaretNow();
        // While a handle is dragged, the menu waits until it settles, so it doesn't pop up under it.
        const dragging = handleDragged();
        timer = setTimeout(
          () => {
            timer = null;
            refresh();
            showCaret();
          },
          dragging ? 600 : 220
        );
      };

      /** The end of the selected words that a dragged handle moved: near the top or bottom, the note scrolls. */
      const followHandle = (v: EditorView, before: Selection) => {
        const s = v.state.selection;
        if (s.empty || !handleDragged() || !v.hasFocus()) return;
        const moved =
          s.from !== before.from && s.to === before.to ? s.from : s.to !== before.to && s.from === before.from ? s.to : s.head;
        try {
          const c = v.coordsAtPos(moved);
          edge.follow({ left: c.left, right: c.right, top: c.top, bottom: c.bottom });
        } catch {
          // A position the view can't place on screen.
        }
      };

      /** Whether a point is on the selected words (with a little room for a finger). */
      const onSelectedWords = (x: number, y: number) => {
        const sel = document.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
        return Array.from(sel.getRangeAt(0).getClientRects()).some(
          (r) => (r.width >= 1 || r.height >= 1) && x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 6 && y <= r.bottom + 6
        );
      };

      /**
       * A tap away from the selected words means "done with them": the caret goes where the finger
       * was. (A tap on them shows their menu instead, see onTouchEnd.)
       */
      const clearAfterTap = (x: number, y: number) => {
        setTimeout(() => {
          const { state } = view;
          if (state.selection.empty) return; // Android already moved the caret
          const at = view.posAtCoords({ left: x, top: y });
          const $pos = state.doc.resolve(at ? at.pos : state.selection.to);
          const caretSel = Selection.findFrom($pos, 1, true) ?? Selection.findFrom($pos, -1, true);
          if (!caretSel) return;
          dropCaret();
          view.dispatch(state.tr.setSelection(caretSel));
        }, 40);
      };

      // Called by the app's web view whenever Android would show (true) or close (false) its bar.
      (window as unknown as NativeMenuWindow).celNativeMenu = (shown: boolean) => {
        if (!shown) {
          dropCaret();
          return;
        }
        // The tap that just cleared selected words isn't asking for Paste.
        if (Date.now() < quietCaretUntil) return;
        // The caret settles a moment after Android asks; selected words have their own menu.
        setTimeout(() => {
          if (!view.state.selection.empty || Date.now() < quietCaretUntil) return;
          caretWanted = true;
          showCaret();
        }, 60);
      };

      const onTouchStart = (e: TouchEvent) => {
        touching = true;
        edge.stop();
        const t = e.touches[0];
        const onMenu = e.target instanceof Element && !!e.target.closest('.sel-menu');
        tapStart =
          t && e.touches.length === 1 && !onMenu
            ? { x: t.clientX, y: t.clientY, at: Date.now(), hadWords: !view.state.selection.empty && view.hasFocus() }
            : null;
        hideSel();
        dropCaret();
      };
      const onTouchMove = (e: TouchEvent) => {
        const t = e.touches[0];
        if (tapStart && t && Math.hypot(t.clientX - tapStart.x, t.clientY - tapStart.y) > 10) tapStart = null;
      };
      const onTouchEnd = (e: TouchEvent) => {
        if (!touching) return;
        touching = false;
        lastTouchEnd = Date.now();
        const tap = tapStart;
        tapStart = null;
        if (tap?.hadWords && e.type === 'touchend' && Date.now() - tap.at < 450) {
          // Android may ask for its Paste bar for this tap: not wanted.
          quietCaretUntil = Date.now() + 800;
          if (onSelectedWords(tap.x, tap.y)) {
            // On the selected words: they stay selected (no caret, no keyboard) and their menu shows.
            if (e.cancelable) e.preventDefault();
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
              timer = null;
              refresh();
            }, 60);
            return;
          }
          clearAfterTap(tap.x, tap.y);
        }
        schedule();
      };
      document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
      document.addEventListener('touchmove', onTouchMove, { passive: true, capture: true });
      // Not passive: a tap on the selected words is kept from moving the caret.
      document.addEventListener('touchend', onTouchEnd, { passive: false, capture: true });
      document.addEventListener('touchcancel', onTouchEnd, { passive: true, capture: true });
      host.addEventListener('scroll', schedule, { passive: true });
      // The menus' buttons cancel mousedown, so they keep focus; any other blur means leaving.
      view.dom.addEventListener('blur', hideAll);
      return {
        update(v, prev) {
          if (prev && prev.selection.eq(v.state.selection) && prev.doc.eq(v.state.doc)) return;
          if (prev && !prev.doc.eq(v.state.doc)) dropCaret();
          else if (prev) followHandle(v, prev.selection);
          schedule();
        },
        destroy() {
          if (timer) clearTimeout(timer);
          edge.stop();
          const w = window as unknown as NativeMenuWindow;
          if (w.celNativeMenu) delete w.celNativeMenu;
          document.removeEventListener('touchstart', onTouchStart, { capture: true });
          document.removeEventListener('touchmove', onTouchMove, { capture: true });
          document.removeEventListener('touchend', onTouchEnd, { capture: true });
          document.removeEventListener('touchcancel', onTouchEnd, { capture: true });
          host.removeEventListener('scroll', schedule);
          view.dom.removeEventListener('blur', hideAll);
          sel.menu.remove();
          caret.menu.remove();
        },
      };
    },
  });
}
