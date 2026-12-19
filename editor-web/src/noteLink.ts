/**
 * Links to other notes: a chip in the line ("📄 Rates", "📄 Rates › Diesel") that opens that note,
 * or one part of it. The chip shows the note's name as it is now (the app sends it); the words
 * saved with the chip are only what shows until then, or once the note is gone.
 *
 * Taps follow the same rule as web links: with the keyboard down a tap opens it; while typing, a
 * tap puts the caret just after the chip, and a small bar offers Open and Remove.
 */
import { mergeAttributes, Node } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView, NodeView } from '@tiptap/pm/view';

import type { CelMessage, NoteLinkAttrs, NoteLinkInfo } from '../../src/notes/editor/protocol';
import { everFocused } from './attachments';
import { unfoldAround } from './extras';
import { OPEN } from './linkbox';
import { chipToCard } from './linkCard';
import { place } from './menuPlace';
import { isTyping } from './typing';

const SVG = (path: string, size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
/** A page with its corner turned: a note. */
export const NOTE_ICON = SVG('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>', 16);
const CARD = SVG('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 10h10M7 14h6"/>', 20);
const REMOVE = SVG('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>', 20);

// ── What the chips know about their notes ───────────────────────────────────

const known = new Map<string, NoteLinkInfo>();
const asked = new Set<string>();
const chips = new Set<ChipView>();

/** The app's answer to `cel-nl-need` (or fresh news when the note comes back into view): the chips redraw. */
export function setNoteLinkData(items: NoteLinkInfo[]) {
  for (const i of items) {
    known.set(i.id, i);
    asked.delete(i.id);
  }
  for (const c of chips) c.render();
}

/** "Rates › Diesel": the note's name now (and the part's), else the words saved with the chip. */
export function chipText(attrs: NoteLinkAttrs, info: NoteLinkInfo | undefined): string {
  if (!info || info.state === 'gone') return attrs.label || 'Note';
  const title = info.title.trim() || 'Untitled note';
  const part = attrs.section ? info.sections[attrs.section] : undefined;
  return part ? `${title} › ${part}` : title;
}

class ChipView implements NodeView {
  dom: HTMLElement;
  private text: HTMLElement;

  constructor(
    public node: PMNode,
    readonly getPos: () => number | undefined
  ) {
    this.dom = document.createElement('span');
    this.dom.className = 'nl';
    this.dom.contentEditable = 'false';
    this.dom.setAttribute('role', 'link');
    this.dom.innerHTML = NOTE_ICON;
    this.text = document.createElement('span');
    this.text.className = 'nl-t';
    this.dom.append(this.text);
    chips.add(this);
    this.render();
  }

  render() {
    const attrs = this.node.attrs as NoteLinkAttrs;
    const info = known.get(attrs.note);
    const words = chipText(attrs, info);
    this.text.textContent = words;
    this.dom.setAttribute('data-note-link', attrs.note);
    const gone = info?.state === 'gone' || info?.state === 'deleted';
    this.dom.classList.toggle('nl-gone', gone);
    this.dom.setAttribute(
      'aria-label',
      info?.state === 'gone' ? `${words}, deleted note` : info?.state === 'deleted' ? `${words}, in Recently deleted` : `Open the note ${words}`
    );
  }

  update(node: PMNode) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.render();
    return true;
  }

  selectNode() {
    this.dom.classList.add('nl-picked');
  }

  deselectNode() {
    this.dom.classList.remove('nl-picked');
  }

  ignoreMutation() {
    return true;
  }

  destroy() {
    chips.delete(this);
  }
}

/** The chip under a DOM element, with where it is in the note. */
function chipAtDom(el: Element | null): { pos: number; node: PMNode } | null {
  const dom = el?.closest?.('.nl');
  if (!dom) return null;
  for (const c of chips) {
    if (c.dom !== dom) continue;
    const pos = c.getPos();
    return pos === undefined ? null : { pos, node: c.node };
  }
  return null;
}

export const NoteLink = Node.create({
  name: 'noteLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      note: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-note-link') ?? '',
        renderHTML: (a: { note: string }) => ({ 'data-note-link': a.note }),
      },
      section: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-section'),
        renderHTML: (a: { section: string | null }) => (a.section ? { 'data-section': a.section } : {}),
      },
      label: {
        default: '',
        parseHTML: (el: HTMLElement) => (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
        renderHTML: () => ({}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-note-link]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    return ['span', mergeAttributes({ class: 'nl' }, HTMLAttributes), (node.attrs as NoteLinkAttrs).label || 'Note'];
  },

  renderText({ node }) {
    return (node.attrs as NoteLinkAttrs).label || 'Note';
  },

  addNodeView() {
    return ({ node, getPos }) => new ChipView(node, getPos as () => number | undefined);
  },
});

/** The note ids of the chips in the note. */
export function linkedNotes(doc: PMNode): string[] {
  const ids = new Set<string>();
  doc.descendants((node) => {
    if (node.type.name === 'noteLink' && node.attrs.note) ids.add(node.attrs.note as string);
    return true;
  });
  return [...ids];
}

/**
 * A link at the caret (after the selected words, if any): a space before it when it would stick to
 * a word, one after it, the caret after that. In the title, or when the note was only being read,
 * it goes on the empty last line, else a new line at the end.
 */
export function insertNoteLink(editor: Editor, link: NoteLinkAttrs) {
  const { state, view } = editor;
  const { schema, doc } = state;
  const chip = schema.nodes.noteLink.create({ note: link.note, section: link.section, label: link.label });
  const space = schema.text(' ');
  const sel = state.selection;
  const first = doc.firstChild;
  const titleEnd = first?.type.name === 'noteTitle' ? first.nodeSize : 0;
  const reading = !everFocused() && !view.hasFocus();
  const $to = sel.$to;
  const inLine = !reading && sel.from >= titleEnd && $to.parent.inlineContent && $to.parent.type.name !== 'noteTitle';
  const tr = state.tr;
  if (inLine) {
    // A space before it when it would stick to a word (or another chip); none at a line's start.
    const before = $to.nodeBefore;
    const sticks = before ? (before.isText ? !/\s$/.test(before.text ?? '') : before.type.name === 'noteLink') : false;
    const glue = sticks ? [schema.text(' ')] : [];
    const parts = Fragment.from([...glue, chip, space]);
    tr.insert(sel.to, parts);
    tr.setSelection(TextSelection.create(tr.doc, sel.to + parts.size));
  } else {
    const line = schema.nodes.paragraph.create(null, [chip, space]);
    const last = doc.lastChild;
    let at: number;
    if (last && last.type.name === 'paragraph' && last.content.size === 0 && doc.childCount > 1) {
      at = doc.content.size - last.nodeSize;
      tr.replaceWith(at, doc.content.size, line);
    } else {
      at = doc.content.size;
      tr.insert(at, line);
    }
    tr.setSelection(TextSelection.create(tr.doc, at + 1 + line.content.size));
  }
  view.dispatch(tr.scrollIntoView());
}

// ── Taps on a chip ──────────────────────────────────────────────────────────

/**
 * Keyboard down: a tap opens the chip's note (no caret, no keyboard). Typing: the caret goes just
 * after the chip (its bar then shows). Our own listeners: ProseMirror's touch ones are passive.
 */
export function noteLinkTapPlugin(post: (m: CelMessage) => void) {
  return new Plugin({
    key: new PluginKey('celNoteLinkTap'),
    view(view) {
      let start: { x: number; y: number; at: number } | null = null;
      let handledAt = 0;
      const act = (el: Element | null) => {
        const hit = chipAtDom(el);
        if (!hit) return;
        handledAt = Date.now();
        if (isTyping(view)) {
          const after = hit.pos + hit.node.nodeSize;
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, after)));
          return;
        }
        const a = hit.node.attrs as NoteLinkAttrs;
        post({ type: 'cel-nl-open', payload: { note: a.note, section: a.section ?? null } });
      };
      const onStart = (event: TouchEvent) => {
        const t = event.touches[0];
        const on = (event.target as Element | null)?.closest?.('.nl');
        start = on && t && event.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
      };
      const onEnd = (event: TouchEvent) => {
        const s = start;
        start = null;
        const el = event.target as Element | null;
        if (!s || !el?.closest?.('.nl')) return;
        const t = event.changedTouches[0];
        if (!t || Math.abs(t.clientX - s.x) > 10 || Math.abs(t.clientY - s.y) > 10 || Date.now() - s.at > 500) return;
        if (event.cancelable) event.preventDefault();
        act(el);
      };
      const onClick = (event: MouseEvent) => {
        const el = event.target as Element | null;
        if (!el?.closest?.('.nl')) return;
        event.preventDefault();
        event.stopPropagation();
        // The tap's own click, if Android still sends one: done already.
        if (Date.now() - handledAt < 800) return;
        act(el);
      };
      // A mouse press on a chip mustn't select it (a tap is handled above).
      const onDown = (event: MouseEvent) => {
        if ((event.target as Element | null)?.closest?.('.nl')) event.preventDefault();
      };
      const dom = view.dom as HTMLElement;
      dom.addEventListener('touchstart', onStart, { passive: true });
      dom.addEventListener('touchend', onEnd, { passive: false, capture: true });
      dom.addEventListener('click', onClick, true);
      dom.addEventListener('mousedown', onDown, true);
      return {
        destroy() {
          dom.removeEventListener('touchstart', onStart);
          dom.removeEventListener('touchend', onEnd, { capture: true });
          dom.removeEventListener('click', onClick, true);
          dom.removeEventListener('mousedown', onDown, true);
        },
      };
    },
  });
}

// ── The bar while typing: Open · Remove ─────────────────────────────────────

/** The chip the caret is just after (or the chip selected on its own). */
export function chipAtCaret(state: EditorState): { pos: number; node: PMNode } | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection) return sel.node.type.name === 'noteLink' ? { pos: sel.from, node: sel.node } : null;
  if (!sel.empty) return null;
  const before = sel.$from.nodeBefore;
  return before?.type.name === 'noteLink' ? { pos: sel.from - before.nodeSize, node: before } : null;
}

export function noteLinkBarPlugin(editor: () => Editor, post: (m: CelMessage) => void) {
  return new Plugin({
    key: new PluginKey('celNoteLinkBar'),
    view(view) {
      const host = (view.dom.closest('.page') as HTMLElement | null) ?? document.body;
      const bar = document.createElement('div');
      bar.className = 'sel-menu link-bar nl-bar';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Note link');
      bar.innerHTML =
        `<div class="sel-row"><button type="button" class="sel-btn text" data-act="open">${OPEN}<span>Open</span></button>` +
        `<button type="button" class="sel-btn text" data-act="card">${CARD}<span>Card</span></button>` +
        `<button type="button" class="sel-btn text" data-act="remove">${REMOVE}<span>Remove</span></button></div>`;
      host.append(bar);
      let current: { pos: number; node: PMNode } | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const hide = () => bar.classList.remove('shown');
      const check = () => {
        timer = null;
        const caretMenu = document.querySelector('.sel-menu.caret.shown');
        current = view.hasFocus() && editor().isEditable && !caretMenu ? chipAtCaret(view.state) : null;
        if (!current) {
          hide();
          return;
        }
        // A part of a note stays a link; a whole note can show as a card.
        const card = bar.querySelector('[data-act="card"]') as HTMLElement | null;
        if (card) card.hidden = !!(current.node.attrs as NoteLinkAttrs).section;
        place(bar, host, view, current.pos, current.pos + current.node.nodeSize);
      };
      // Buttons keep the caret where it is.
      bar.addEventListener('mousedown', (e) => e.preventDefault());
      bar.addEventListener('click', (e) => {
        const b = (e.target as Element).closest('button');
        const chip = current;
        if (!b || !chip) return;
        e.preventDefault();
        hide();
        if (b.getAttribute('data-act') === 'open') {
          const a = chip.node.attrs as NoteLinkAttrs;
          post({ type: 'cel-nl-open', payload: { note: a.note, section: a.section ?? null } });
          return;
        }
        if (b.getAttribute('data-act') === 'card') {
          chipToCard(editor(), chip.pos);
          return;
        }
        // Remove: the chip goes (a space after it too, so no double space is left).
        const { state } = view;
        const node = state.doc.nodeAt(chip.pos);
        if (!node || node.type.name !== 'noteLink') return;
        let to = chip.pos + node.nodeSize;
        const next = state.doc.resolve(to).nodeAfter;
        if (next?.isText && next.text?.startsWith(' ')) to += 1;
        view.dispatch(state.tr.delete(chip.pos, to).scrollIntoView());
      });
      const onBlur = () => hide();
      view.dom.addEventListener('blur', onBlur);
      return {
        update(v, prev) {
          if (prev && prev.selection.eq(v.state.selection) && prev.doc.eq(v.state.doc)) return;
          hide();
          if (timer) clearTimeout(timer);
          timer = setTimeout(check, 350);
        },
        destroy() {
          if (timer) clearTimeout(timer);
          view.dom.removeEventListener('blur', onBlur);
          bar.remove();
        },
      };
    },
  });
}

// ── Asking the app about the chips' notes ───────────────────────────────────

/** Whenever chips appear whose notes the page doesn't know, it asks the app (in one go). */
export function noteLinkNeedPlugin(post: (m: CelMessage) => void) {
  return new Plugin({
    key: new PluginKey('celNoteLinkNeed'),
    view(view) {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const ask = () => {
        timer = null;
        const ids = linkedNotes(view.state.doc).filter((id) => !known.has(id) && !asked.has(id));
        if (!ids.length) return;
        ids.forEach((id) => asked.add(id));
        post({ type: 'cel-nl-need', payload: ids });
      };
      const later = () => {
        if (!timer) timer = setTimeout(ask, 120);
      };
      later();
      return {
        update(v, prev) {
          if (!prev.doc.eq(v.state.doc)) later();
        },
        destroy() {
          if (timer) clearTimeout(timer);
        },
      };
    },
  });
}

// ── Going to a part, or to a link ───────────────────────────────────────────

const flashKey = new PluginKey<DecorationSet>('celGoToFlash');

/** A short flash on the part or link that was opened. */
export function goToFlashPlugin() {
  return new Plugin<DecorationSet>({
    key: flashKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        const meta = tr.getMeta(flashKey) as { from: number; to: number } | null | undefined;
        if (meta === null) return DecorationSet.empty;
        if (meta) return DecorationSet.create(tr.doc, [Decoration.node(meta.from, meta.to, { class: 'goto-flash' })]);
        return set.map(tr.mapping, tr.doc);
      },
    },
    props: {
      decorations: (state) => flashKey.getState(state),
    },
  });
}

/**
 * Shows a part (`section`: a heading's link id) or the first link to a note (`link`): unfolds what
 * hides it, scrolls to it and flashes it. Nothing there: the app is told (it says so).
 */
export function goTo(
  view: EditorView,
  target: { section?: string | null; link?: string | null; tasks?: boolean; task?: string | null },
  post: (m: CelMessage) => void
) {
  let pos = -1;
  if (target.section) {
    view.state.doc.forEach((node, offset) => {
      if (pos < 0 && node.type.name === 'heading' && node.attrs.sid === target.section) pos = offset;
    });
  } else if (target.tasks) {
    view.state.doc.descendants((node, p) => {
      if (pos >= 0) return false;
      if (node.type.name === 'taskList') {
        pos = p;
        return false;
      }
      return true;
    });
  } else if (target.task) {
    // A task made from a paragraph (its mark), or shown here as a card.
    view.state.doc.descendants((node, p) => {
      if (pos >= 0) return false;
      if ((node.isTextblock && node.attrs.task === target.task) || (node.type.name === 'linkCard' && node.attrs.kind === 'task' && node.attrs.ref === target.task)) {
        pos = p;
        return false;
      }
      return !node.isTextblock;
    });
  } else if (target.link) {
    view.state.doc.descendants((node, p) => {
      if (pos >= 0) return false;
      if ((node.type.name === 'noteLink' && node.attrs.note === target.link) || (node.type.name === 'linkCard' && node.attrs.kind === 'note' && node.attrs.ref === target.link)) {
        pos = p;
        return false;
      }
      return true;
    });
  }
  if (pos < 0) {
    post({ type: 'cel-goto-missing', payload: target.section ? 'section' : target.tasks ? 'tasks' : target.task ? 'task' : 'link' });
    return;
  }
  unfoldAround(view, pos, !!target.section);
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  view.dispatch(view.state.tr.setMeta(flashKey, { from: pos, to: pos + node.nodeSize }).setMeta('addToHistory', false));
  // Once the unfolded lines are drawn: a part near the top, a link a third of the way down.
  setTimeout(() => {
    const host = view.dom.closest('.page') as HTMLElement | null;
    const dom = view.nodeDOM(pos) as HTMLElement | null;
    if (!host || !dom?.getBoundingClientRect) return;
    const box = host.getBoundingClientRect();
    const y = dom.getBoundingClientRect().top - box.top;
    const want = target.section ? 12 : target.tasks ? 64 : box.height * 0.3;
    host.scrollTo({ top: Math.max(0, host.scrollTop + y - want), behavior: 'smooth' });
  }, 60);
  setTimeout(() => {
    if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(flashKey, null).setMeta('addToHistory', false));
  }, 1800);
}
