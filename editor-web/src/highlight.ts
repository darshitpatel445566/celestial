/**
 * Highlights: words marked in one of five colours, each with an optional note. Select words and
 * tap the highlighter in the text menu (yellow); tap a highlight to switch its colour, write a note
 * or remove it. A highlight with a note shows a small note mark after its last word; tapping the
 * mark opens the note (the app shows it in a sheet). A highlight across several lines is one
 * highlight: its parts share an id.
 */
import { Mark, mergeAttributes } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import type { Mark as PMMark, Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';

import type { CelMessage } from '../../src/notes/editor/protocol';
import { place } from './menuPlace';
import { isTyping } from './typing';

export const HL_COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'] as const;
export type HlColor = (typeof HL_COLORS)[number];
const COLOR_NAMES: Record<HlColor, string> = {
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  pink: 'Pink',
  purple: 'Purple',
};

const newId = () => `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const Highlight = Mark.create({
  name: 'highlight',
  // Typing right after a highlight doesn't extend it.
  inclusive: false,
  addAttributes() {
    return {
      color: {
        default: 'yellow',
        parseHTML: (el) => {
          const c = el.getAttribute('data-color');
          return (HL_COLORS as readonly string[]).includes(c ?? '') ? c : 'yellow';
        },
        renderHTML: (a) => ({ 'data-color': a.color }),
      },
      id: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-hl') || newId(),
        renderHTML: (a) => ({ 'data-hl': a.id }),
      },
      note: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-note') ?? '',
        renderHTML: (a) => (a.note ? { 'data-note': a.note } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'mark' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes({ class: 'hl' }, HTMLAttributes), 0];
  },
});

type Found = { color: HlColor; note: string; ranges: { from: number; to: number }[]; text: string };

/** Every highlight in the note, by id, with where its parts are. */
export function highlightsIn(doc: PMNode): Map<string, Found> {
  const out = new Map<string, Found>();
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    const mark = node.marks.find((m) => m.type.name === 'highlight');
    if (!mark) return false;
    const id = String(mark.attrs.id);
    const found = out.get(id) ?? { color: mark.attrs.color as HlColor, note: String(mark.attrs.note ?? ''), ranges: [], text: '' };
    const last = found.ranges[found.ranges.length - 1];
    if (last && last.to === pos) last.to = pos + node.nodeSize;
    else {
      if (found.text) found.text += '\n';
      found.ranges.push({ from: pos, to: pos + node.nodeSize });
    }
    found.text += node.text ?? '';
    out.set(id, found);
    return false;
  });
  return out;
}

/** Highlights the selected words in yellow; the new highlight's id (null when nothing could be). */
export function addHighlight(editor: Editor): string | null {
  const { from, to, empty } = editor.state.selection;
  if (empty) return null;
  const id = newId();
  const type = editor.schema.marks.highlight;
  const tr = editor.state.tr.addMark(from, to, type.create({ color: 'yellow', id, note: '' }));
  // The words are marked now, not selected: the caret goes after them (so the text menu steps aside).
  tr.setSelection(TextSelection.create(tr.doc, to));
  editor.view.dispatch(tr);
  return highlightsIn(editor.state.doc).has(id) ? id : null;
}

/** Changes a highlight's colour or note, on all of its parts. */
export function changeHighlight(editor: Editor, id: string, attrs: { color?: HlColor; note?: string }) {
  const found = highlightsIn(editor.state.doc).get(id);
  if (!found) return;
  const type = editor.schema.marks.highlight;
  const mark = type.create({ color: attrs.color ?? found.color, id, note: attrs.note ?? found.note });
  const tr = editor.state.tr;
  for (const r of found.ranges) tr.addMark(r.from, r.to, mark);
  editor.view.dispatch(tr);
}

export function removeHighlight(editor: Editor, id: string) {
  const found = highlightsIn(editor.state.doc).get(id);
  if (!found) return;
  const type = editor.schema.marks.highlight;
  const tr = editor.state.tr;
  for (const r of found.ranges) tr.removeMark(r.from, r.to, type);
  editor.view.dispatch(tr);
}

/** Pasted highlights get new ids, so they are their own highlights (with the same colour and note). */
function freshIds(slice: Slice, schemaMark: (attrs: Record<string, unknown>) => PMMark): Slice {
  const renamed = new Map<string, string>();
  const walk = (fragment: Fragment): Fragment => {
    const nodes: PMNode[] = [];
    fragment.forEach((node) => {
      if (node.isText) {
        const marks = node.marks.map((m) => {
          if (m.type.name !== 'highlight') return m;
          const old = String(m.attrs.id);
          if (!renamed.has(old)) renamed.set(old, newId());
          return schemaMark({ ...m.attrs, id: renamed.get(old) });
        });
        nodes.push(node.mark(marks));
      } else nodes.push(node.copy(walk(node.content)));
    });
    return Fragment.from(nodes);
  };
  return new Slice(walk(slice.content), slice.openStart, slice.openEnd);
}

const hlKey = new PluginKey('celHighlight');

/** Lets the text menu open a highlight's menu right after making it. */
let showMenuFor: ((id: string) => void) | null = null;
export function openHighlightMenu(id: string) {
  showMenuFor?.(id);
}

const NOTE_ICON =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>';
const ICON = (path: string) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

export function highlightPlugin(editor: () => Editor, post: (m: CelMessage) => void) {
  const openNote = (id: string) => {
    const ed = editor();
    const found = highlightsIn(ed.state.doc).get(id);
    if (!found) return;
    post({
      type: 'cel-hl-note',
      payload: { id, text: found.text.slice(0, 600), note: found.note, color: found.color, editable: ed.isEditable },
    });
  };

  return new Plugin({
    key: hlKey,
    props: {
      // A small note mark after a highlight that has a note.
      decorations(state) {
        const decos: Decoration[] = [];
        for (const [id, h] of highlightsIn(state.doc)) {
          if (!h.note) continue;
          const end = h.ranges[h.ranges.length - 1].to;
          decos.push(
            Decoration.widget(
              end,
              () => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = `hl-note c-${h.color}`;
                b.dataset.hl = id;
                b.contentEditable = 'false';
                b.setAttribute('aria-label', 'Open the note on this highlight');
                b.innerHTML = NOTE_ICON;
                return b;
              },
              { side: -1, key: `hl-${id}-${h.color}`, ignoreSelection: true },
            ),
          );
        }
        return decos.length ? DecorationSet.create(state.doc, decos) : null;
      },
      transformPasted(slice, view) {
        const type = view.state.schema.marks.highlight;
        return type ? freshIds(slice, (attrs) => type.create(attrs)) : slice;
      },
    },
    view(view: EditorView) {
      const host = (view.dom.closest('.page') as HTMLElement | null) ?? document.body;
      const menu = document.createElement('div');
      menu.className = 'sel-menu hl-menu';
      menu.setAttribute('role', 'toolbar');
      menu.setAttribute('aria-label', 'Highlight');
      const row = document.createElement('div');
      row.className = 'sel-row';
      menu.append(row);
      host.append(menu);
      let current: string | null = null;

      const dots = new Map<HlColor, HTMLButtonElement>();
      const press = (el: HTMLElement, fn: () => void) => {
        let sx = 0;
        let sy = 0;
        el.addEventListener('touchstart', (e) => {
          sx = e.touches[0]?.clientX ?? 0;
          sy = e.touches[0]?.clientY ?? 0;
        }, { passive: true });
        el.addEventListener('touchend', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const t = e.changedTouches[0];
          if (t && Math.hypot(t.clientX - sx, t.clientY - sy) > 12) return;
          fn();
        });
        el.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          fn();
        });
      };
      for (const c of HL_COLORS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `sel-btn hl-dot c-${c}`;
        b.setAttribute('aria-label', COLOR_NAMES[c]);
        press(b, () => {
          if (!current) return;
          post({ type: 'cel-haptic' });
          changeHighlight(editor(), current, { color: c });
          mark(c);
        });
        dots.set(c, b);
        row.append(b);
      }
      const sep = document.createElement('span');
      sep.className = 'sel-sep';
      row.append(sep);
      const noteBtn = document.createElement('button');
      noteBtn.type = 'button';
      noteBtn.className = 'sel-btn';
      noteBtn.setAttribute('aria-label', 'Write a note');
      noteBtn.innerHTML = ICON('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>');
      press(noteBtn, () => {
        const id = current;
        hide();
        if (id) openNote(id);
      });
      row.append(noteBtn);
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'sel-btn';
      removeBtn.setAttribute('aria-label', 'Remove highlight');
      removeBtn.innerHTML = ICON('<path d="M15 4l5 5-9 9H6v-5z"/><path d="M4 20h16"/><path d="M3 3l18 18"/>');
      press(removeBtn, () => {
        const id = current;
        hide();
        if (id) {
          post({ type: 'cel-haptic' });
          removeHighlight(editor(), id);
        }
      });
      row.append(removeBtn);
      menu.addEventListener('mousedown', (e) => e.preventDefault());

      function mark(color: HlColor) {
        for (const [c, b] of dots) b.classList.toggle('on', c === color);
      }
      function hide() {
        current = null;
        menu.classList.remove('shown', 'docked');
      }
      function show(id: string) {
        const ed = editor();
        const found = highlightsIn(ed.state.doc).get(id);
        if (!found || !ed.isEditable) {
          hide();
          return;
        }
        current = id;
        mark(found.color);
        const hasNote = !!found.note;
        noteBtn.setAttribute('aria-label', hasNote ? 'Read or edit the note' : 'Write a note');
        noteBtn.classList.toggle('on', hasNote);
        // Not at the same time as the text menu: that one goes when this one shows.
        document.querySelectorAll('.sel-menu.shown:not(.hl-menu)').forEach((m) => m.classList.remove('shown'));
        const first = found.ranges[0];
        const last = found.ranges[found.ranges.length - 1];
        place(menu, host, view, first.from, last.to);
      }
      showMenuFor = show;

      /** The highlight under a point in the page, if any. */
      const idAt = (target: EventTarget | null) =>
        ((target as HTMLElement | null)?.closest?.('mark[data-hl]') as HTMLElement | null)?.dataset.hl ?? null;

      let start: { x: number; y: number; at: number } | null = null;
      const onTouchStart = (e: TouchEvent) => {
        const t = e.touches[0];
        start = t ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
        if (!menu.contains(e.target as Node)) hide();
      };
      const onTouchEnd = (e: TouchEvent) => {
        const s = start;
        start = null;
        const t = e.changedTouches[0];
        if (!s || !t || Math.abs(t.clientX - s.x) > 10 || Math.abs(t.clientY - s.y) > 10 || Date.now() - s.at > 500) return;
        const target = e.target as HTMLElement | null;
        const noteMark = target?.closest?.('.hl-note') as HTMLElement | null;
        if (noteMark?.dataset.hl) {
          e.preventDefault();
          openNote(noteMark.dataset.hl);
          return;
        }
        const id = idAt(target);
        // Words selected: the tap is about them (their menu, or done with them).
        if (!id || (!view.state.selection.empty && view.hasFocus())) return;
        if (!isTyping(view)) {
          // Reading, not typing: the tap opens the highlight's menu, not the keyboard.
          e.preventDefault();
          show(id);
        } else {
          // Typing: the caret goes there, then the menu shows.
          setTimeout(() => show(id), 80);
        }
      };
      const onClick = (e: MouseEvent) => {
        const noteMark = (e.target as HTMLElement | null)?.closest?.('.hl-note') as HTMLElement | null;
        if (!noteMark?.dataset.hl) return;
        e.preventDefault();
        openNote(noteMark.dataset.hl);
      };
      document.addEventListener('touchstart', onTouchStart, { passive: true, capture: true });
      view.dom.addEventListener('touchend', onTouchEnd);
      view.dom.addEventListener('click', onClick);
      host.addEventListener('scroll', hide, { passive: true });
      return {
        update(v, prev) {
          if (!current) return;
          if (!prev.doc.eq(v.state.doc)) {
            // Still there (e.g. its colour changed): it stays where it is.
            if (!highlightsIn(v.state.doc).has(current)) hide();
          }
        },
        destroy() {
          if (showMenuFor === show) showMenuFor = null;
          document.removeEventListener('touchstart', onTouchStart, { capture: true });
          view.dom.removeEventListener('touchend', onTouchEnd);
          view.dom.removeEventListener('click', onClick);
          host.removeEventListener('scroll', hide);
          menu.remove();
        },
      };
    },
  });
}
