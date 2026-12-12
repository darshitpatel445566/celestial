/**
 * Folding under headings, gold #tags, and the menu that pops up for selected words.
 */
import type { Editor } from '@tiptap/core';
import Heading from '@tiptap/extension-heading';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';

import type { CelMessage } from '../../src/notes/editor/protocol';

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
 * bigger. `end` is where that range stops.
 */
function sections(doc: PMNode): Section[] {
  const tops: { pos: number; node: PMNode }[] = [];
  doc.forEach((node, offset) => tops.push({ pos: offset, node }));
  const out: Section[] = [];
  tops.forEach((t, i) => {
    if (t.node.type.name !== 'heading') return;
    const level = t.node.attrs.level as number;
    let j = i + 1;
    while (j < tops.length) {
      const n = tops[j].node;
      if (n.type.name === 'heading' && (n.attrs.level as number) <= level) break;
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

// ── The menu for selected words ─────────────────────────────────────────────

type MenuItem = { key: string; label: string; icon: string; wide?: boolean };

const ICON = (path: string, extra = '') =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${path}</svg>`;

const ITEMS: MenuItem[] = [
  { key: 'bold', label: 'Bold', icon: '<b class="glyph">B</b>' },
  { key: 'italic', label: 'Italic', icon: '<i class="glyph serif">I</i>' },
  { key: 'underline', label: 'Underline', icon: '<u class="glyph">U</u>' },
  { key: 'strike', label: 'Strikethrough', icon: '<s class="glyph">S</s>' },
  { key: 'quote', label: 'Quote', icon: ICON('<path d="M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6"/>') },
  {
    key: 'copy',
    label: 'Copy',
    icon: ICON('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>'),
  },
  {
    key: 'pastePlain',
    label: 'Paste without formatting',
    icon: ICON('<path d="M9 4h6v3H9z"/><path d="M15 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2"/><path d="M9 13h6M12 13v5"/>'),
  },
  {
    key: 'search',
    label: 'Search the web',
    icon: ICON('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'),
  },
];

/**
 * When words are selected while typing, a small bar of buttons pops up under them (Android puts
 * its own Copy / Paste bar above): bold, italic, underline, strikethrough, quote, copy, paste
 * without formatting, and search the web. Near the bottom of the screen it sits at the bottom
 * instead. On a narrow screen the buttons wrap onto a second row.
 */
export function selectionMenuPlugin(editor: () => Editor, post: (m: CelMessage) => void) {
  return new Plugin({
    key: new PluginKey('celSelectionMenu'),
    view(view) {
      const menu = document.createElement('div');
      menu.className = 'sel-menu';
      menu.setAttribute('role', 'toolbar');
      menu.setAttribute('aria-label', 'Format the selected words');
      const buttons = new Map<string, HTMLButtonElement>();
      ITEMS.forEach((item, i) => {
        if (i === 5) {
          const sep = document.createElement('span');
          sep.className = 'sel-sep';
          menu.append(sep);
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sel-btn';
        b.setAttribute('aria-label', item.label);
        b.innerHTML = item.icon;
        const act = (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
          run(item.key);
        };
        b.addEventListener('touchend', act);
        b.addEventListener('click', act);
        buttons.set(item.key, b);
        menu.append(b);
      });
      menu.addEventListener('mousedown', (e) => e.preventDefault());
      const host = (view.dom.closest('.page') as HTMLElement | null) ?? document.body;
      host.append(menu);

      let timer: ReturnType<typeof setTimeout> | null = null;
      let touching = false;
      const hide = () => menu.classList.remove('shown');

      const run = (key: string) => {
        const ed = editor();
        const { from, to } = view.state.selection;
        const inTitle = view.state.selection.$from.parent.type.name === 'noteTitle';
        switch (key) {
          case 'bold':
          case 'italic':
          case 'underline':
          case 'strike':
            if (!inTitle) ed.chain().toggleMark(key).run();
            break;
          case 'quote':
            if (!inTitle) ed.chain().toggleBlockquote().run();
            break;
          case 'copy': {
            let copied = false;
            try {
              copied = document.execCommand('copy');
            } catch {
              copied = false;
            }
            post({ type: 'cel-copy', payload: { text: view.state.doc.textBetween(from, to, '\n', '\n'), copied } });
            hide();
            return;
          }
          case 'pastePlain':
            post({ type: 'cel-paste' });
            hide();
            return;
          case 'search': {
            const words = view.state.doc.textBetween(from, to, ' ', ' ').replace(/\s+/g, ' ').trim();
            if (words) post({ type: 'cel-search', payload: words.slice(0, 300) });
            hide();
            return;
          }
        }
        refresh();
      };

      const refresh = () => {
        const ed = editor();
        const sel = view.state.selection;
        if (touching || sel.empty || !view.hasFocus() || !ed.isEditable) {
          hide();
          return;
        }
        const inTitle = sel.$from.parent.type.name === 'noteTitle';
        for (const k of ['bold', 'italic', 'underline', 'strike', 'quote']) {
          const b = buttons.get(k)!;
          b.classList.toggle('on', !inTitle && ed.isActive(k === 'quote' ? 'blockquote' : k));
          b.disabled = inTitle;
        }
        // Where: under the selection when there is room, else at the bottom of the screen.
        const end = view.coordsAtPos(sel.to);
        const start = view.coordsAtPos(sel.from);
        const box = host.getBoundingClientRect();
        menu.classList.add('shown');
        const w = menu.offsetWidth;
        const h = menu.offsetHeight;
        const below = end.bottom + 34;
        const viewBottom = Math.min(window.innerHeight, box.bottom);
        const center = (Math.min(start.left, end.left) + Math.max(start.right, end.right)) / 2;
        const left = Math.max(8, Math.min(window.innerWidth - w - 8, center - w / 2));
        if (below + h < viewBottom - 8) {
          menu.classList.remove('docked');
          menu.style.top = `${below - box.top + host.scrollTop}px`;
          menu.style.left = `${left - box.left}px`;
        } else {
          menu.classList.add('docked');
          menu.style.top = '';
          menu.style.left = `${left}px`;
        }
      };

      const schedule = () => {
        if (timer) clearTimeout(timer);
        hide();
        timer = setTimeout(refresh, 220);
      };
      const onTouchStart = () => {
        touching = true;
        hide();
      };
      const onTouchEnd = () => {
        touching = false;
        schedule();
      };
      document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
      document.addEventListener('touchend', onTouchEnd, { passive: true, capture: true });
      host.addEventListener('scroll', schedule, { passive: true });
      // The menu's buttons cancel mousedown, so they keep focus; any other blur means leaving.
      view.dom.addEventListener('blur', hide);
      return {
        update(v, prev) {
          if (prev && prev.selection.eq(v.state.selection) && prev.doc.eq(v.state.doc)) return;
          schedule();
        },
        destroy() {
          if (timer) clearTimeout(timer);
          document.removeEventListener('touchstart', onTouchStart, { capture: true });
          document.removeEventListener('touchend', onTouchEnd, { capture: true });
          host.removeEventListener('scroll', schedule);
          view.dom.removeEventListener('blur', hide);
          menu.remove();
        },
      };
    },
  });
}
