/**
 * Cards in a note's text: another note, live (its name, its first open tasks to tick, "+ N more"),
 * or an alarm or reminder (its time, its name and when it rings). A tap opens it; ⋯ offers Show as
 * link (a note) and Remove. What a card shows comes from the app (`cardData`, asked for with
 * `cel-card-need`); the name saved with the card shows until then, or once what it shows is gone.
 *
 * Saved as an empty block: `<div data-link-card="note" data-note-link="…">` (so "Linked from" and
 * the links' names find it as they find link chips) or `<div data-link-card="alarm" data-item-link="…">`.
 */
import { mergeAttributes, Node } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';

import type { CardItem, CardNote, CardTask, CelMessage, LinkCardAttrs } from '../../src/notes/editor/protocol';
import { everFocused } from './attachments';

const SVG = (path: string, size = 20) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
/** A page with its corner turned: a note (as on link chips). */
const NOTE_ICON = SVG('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>', 18);
const MORE = SVG('<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>');
const ALARM = SVG('<circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.5 1.5M4.5 5.5 7 3.5M19.5 5.5 17 3.5"/>');
const BELL = SVG('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>');

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

// ── What the cards know ─────────────────────────────────────────────────────

let postOut: (m: CelMessage) => void = () => {};
const notes = new Map<string, CardNote>();
const items = new Map<string, CardItem>();
const tasks = new Map<string, CardTask>();
const asked = new Set<string>();
const shown = new Set<{ render: () => void }>();
/** Others drawing from the same news (a paragraph's Task mark) */
const listeners = new Set<() => void>();
export const onCardData = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
/** A task as the app last said it is (undefined: not asked yet — asks now) */
export function taskInfo(id: string): CardTask | undefined {
  const t = tasks.get(id);
  if (!t) ask('task', id);
  return t;
}
/** Where each card's block starts (for its ⋯), by its element */
const posOf = new WeakMap<HTMLElement, () => number | undefined>();
let askTimer: ReturnType<typeof setTimeout> | null = null;
const wanted = { notes: new Set<string>(), items: new Set<string>(), tasks: new Set<string>() };

/** One ask for every card (and Task mark) drawn in this moment that has nothing to show yet. */
function ask(kind: LinkCardAttrs['kind'], ref: string) {
  const key = `${kind === 'note' ? 'n' : kind === 'task' ? 't' : 'i'}:${ref}`;
  if (asked.has(key)) return;
  asked.add(key);
  (kind === 'note' ? wanted.notes : kind === 'task' ? wanted.tasks : wanted.items).add(ref);
  if (askTimer) return;
  askTimer = setTimeout(() => {
    askTimer = null;
    const payload = { notes: [...wanted.notes], items: [...wanted.items], tasks: [...wanted.tasks] };
    wanted.notes.clear();
    wanted.items.clear();
    wanted.tasks.clear();
    postOut({ type: 'cel-card-need', payload });
  }, 0);
}

/** The app's answer (or fresh news when the note comes back into view): the cards redraw. */
export function setCardData(n: CardNote[], i: CardItem[], t: CardTask[] = []) {
  for (const x of n) {
    notes.set(x.id, x);
    asked.delete(`n:${x.id}`);
  }
  for (const x of i) {
    items.set(x.id, x);
    asked.delete(`i:${x.id}`);
  }
  for (const x of t) {
    tasks.set(x.id, x);
    asked.delete(`t:${x.id}`);
  }
  for (const c of shown) c.render();
  for (const fn of listeners) fn();
}

/** The name a card goes by now: the note's or the alarm's name, else the one saved with it. */
export function cardName(a: LinkCardAttrs): string {
  if (a.kind === 'task') {
    const t = tasks.get(a.ref);
    return t && t.state === 'ok' ? t.text || 'Task' : a.label || 'Task';
  }
  if (a.kind === 'note') {
    const n = notes.get(a.ref);
    return n && n.state !== 'gone' ? n.title || 'Untitled note' : a.label || 'Note';
  }
  return a.label || (a.kind === 'alarm' ? 'Alarm' : 'Reminder');
}

function draw(dom: HTMLElement, a: LinkCardAttrs) {
  dom.contentEditable = 'false';
  dom.dataset.kind = a.kind;
  dom.dataset.ref = a.ref;
  const more = `<button type="button" class="lc-more" aria-label="More for this card">${MORE}</button>`;
  if (a.kind === 'note') {
    const n = notes.get(a.ref);
    if (!n) ask('note', a.ref);
    const ok = n?.state === 'ok';
    dom.className = `lc lc-note${n && !ok ? ' lc-off' : ''}`;
    dom.style.background = ok ? n.bg : '';
    dom.style.borderColor = ok ? n.border : '';
    let body = '';
    if (n?.state === 'gone') body = '<small class="lc-sub">Deleted</small>';
    else if (n?.state === 'deleted') body = '<small class="lc-sub">In Recently deleted</small>';
    else if (n) {
      body = n.tasks
        .map(
          (t) =>
            `<div class="lc-task" data-i="${t.index}"><span class="lc-check" role="checkbox" aria-checked="false" aria-label="Tick ${esc(t.text || 'this task')}"></span><span class="lc-words">${esc(t.text) || '&nbsp;'}</span></div>`
        )
        .join('');
      if (n.open > n.tasks.length) body += `<small class="lc-sub">+ ${n.open - n.tasks.length} more</small>`;
      if (!n.total && n.preview) body += `<small class="lc-preview">${esc(n.preview)}</small>`;
      else if (n.total && !n.open) body += '<small class="lc-sub">All done</small>';
    }
    dom.innerHTML = `<div class="lc-head"><span class="lc-icon">${NOTE_ICON}</span><b>${esc(cardName(a))}</b>${more}</div>${body}`;
    return;
  }
  if (a.kind === 'task') {
    // A task: its box to tick, its words, its day (and time).
    const t = tasks.get(a.ref);
    if (!t) ask('task', a.ref);
    const gone = t?.state === 'gone';
    const done = !!t?.done;
    dom.className = `lc lc-taskcard${gone ? ' lc-off' : ''}${done ? ' lc-tdone' : ''}`;
    dom.style.background = '';
    dom.style.borderColor = '';
    const sub = gone ? 'Deleted task' : done ? 'Done' : (t?.when ?? '');
    dom.innerHTML =
      `<div class="lc-head">${gone ? '' : `<span class="lc-check lc-tcheck" role="checkbox" aria-checked="${done}" aria-label="${done ? 'Not done' : 'Done'}"></span>`}` +
      `<span class="lc-text"><span class="lc-tw">${esc(cardName(a))}</span>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${more}</div>`;
    return;
  }
  const it = items.get(a.ref);
  if (!it) ask(a.kind, a.ref);
  const kind = it && it.state !== 'gone' ? it.kind : a.kind;
  dom.className = `lc lc-item lc-${kind}${it && it.state !== 'ok' ? ' lc-off' : ''}`;
  dom.style.background = '';
  dom.style.borderColor = '';
  const word = kind === 'alarm' ? 'Alarm' : 'Reminder';
  const time = it && it.state !== 'gone' ? `<b>${esc(it.time)}</b>` : '';
  const line = it ? (it.state === 'gone' ? `${a.label || word} · deleted` : it.line) : a.label || word;
  dom.innerHTML =
    `<div class="lc-head"><span class="lc-badge">${kind === 'alarm' ? ALARM : BELL}</span>` +
    `<span class="lc-text">${time}<small>${esc(line)}</small></span>${more}</div>`;
}

const attrsOf = (node: PMNode): LinkCardAttrs => ({
  kind: node.attrs.kind as LinkCardAttrs['kind'],
  ref: String(node.attrs.ref ?? ''),
  label: String(node.attrs.label ?? ''),
});

export function linkCardNode(post: (m: CelMessage) => void) {
  postOut = post;
  return Node.create({
    name: 'linkCard',
    group: 'block',
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes() {
      return {
        kind: {
          default: 'note',
          parseHTML: (el: HTMLElement) => {
            const k = el.getAttribute('data-link-card');
            return k === 'alarm' || k === 'reminder' || k === 'task' ? k : 'note';
          },
          renderHTML: () => ({}),
        },
        ref: {
          default: '',
          parseHTML: (el: HTMLElement) =>
            el.getAttribute('data-note-link') ?? el.getAttribute('data-item-link') ?? el.getAttribute('data-task-link') ?? '',
          renderHTML: () => ({}),
        },
        label: {
          default: '',
          parseHTML: (el: HTMLElement) => el.getAttribute('data-label') ?? '',
          renderHTML: () => ({}),
        },
      };
    },
    parseHTML() {
      return [{ tag: 'div[data-link-card]' }];
    },
    renderHTML({ node }) {
      const a = attrsOf(node);
      const ref = a.kind === 'note' ? { 'data-note-link': a.ref } : a.kind === 'task' ? { 'data-task-link': a.ref } : { 'data-item-link': a.ref };
      return ['div', mergeAttributes({ 'data-link-card': a.kind }, ref, { 'data-label': a.label })];
    },
    addNodeView() {
      return ({ node, getPos }) => {
        const dom = document.createElement('div');
        let a = attrsOf(node);
        const view = { render: () => draw(dom, a) };
        posOf.set(dom, () => (typeof getPos === 'function' ? getPos() : undefined));
        shown.add(view);
        view.render();
        return {
          dom,
          update(next) {
            if (next.type.name !== 'linkCard') return false;
            const b = attrsOf(next);
            if (b.kind !== a.kind || b.ref !== a.ref || b.label !== a.label) {
              a = b;
              view.render();
            }
            return true;
          },
          ignoreMutation: () => true,
          // Taps on it are its own (open, tick, ⋯), not the editor's.
          stopEvent: (e) => /^(touch|mouse|click|pointer)/.test(e.type),
          destroy() {
            shown.delete(view);
          },
        };
      };
    },
  });
}

/** Taps on cards: tick a task, ⋯, or open it — without raising the keyboard. */
export function linkCardTapPlugin() {
  return new Plugin({
    key: new PluginKey('celLinkCardTap'),
    view(view) {
      let start: { x: number; y: number; at: number } | null = null;
      const act = (target: HTMLElement | null) => {
        const card = target?.closest?.('.lc') as HTMLElement | null;
        const ref = card?.dataset.ref;
        const kind = card?.dataset.kind as LinkCardAttrs['kind'] | undefined;
        if (!card || !ref || !kind) return false;
        const box = target?.closest('.lc-tcheck') as HTMLElement | null;
        if (box && kind === 'task') {
          // Ticked (or unticked) at once; the app's news then confirms it.
          const done = !card.classList.contains('lc-tdone');
          card.classList.toggle('lc-tdone', done);
          box.setAttribute('aria-checked', String(done));
          postOut({ type: 'cel-task-tick', payload: { id: ref, done } });
          return true;
        }
        const check = target?.closest('.lc-task') as HTMLElement | null;
        if (check && kind === 'note') {
          if (check.classList.contains('lc-done')) return true;
          // Ticked at once; the app's fresh list then leaves it out.
          check.classList.add('lc-done');
          check.querySelector('.lc-check')?.setAttribute('aria-checked', 'true');
          postOut({ type: 'cel-card-tick', payload: { note: ref, index: Number(check.dataset.i) } });
          return true;
        }
        if (target?.closest('.lc-more')) {
          const node = (() => {
            const p = posOf.get(card)?.();
            return p === undefined ? null : view.state.doc.nodeAt(p);
          })();
          const label = node?.type.name === 'linkCard' ? cardName(attrsOf(node)) : '';
          postOut({ type: 'cel-card-more', payload: { kind, ref, label, pos: posOf.get(card)?.() ?? -1 } });
          return true;
        }
        postOut({ type: 'cel-card-open', payload: { kind, ref } });
        return true;
      };
      const onStart = (e: TouchEvent) => {
        const t = e.touches[0];
        start = t ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
      };
      const onEnd = (e: TouchEvent) => {
        const s = start;
        start = null;
        const t = e.changedTouches[0];
        if (!s || !t || Math.abs(t.clientX - s.x) > 10 || Math.abs(t.clientY - s.y) > 10 || Date.now() - s.at > 600) return;
        if (act(e.target as HTMLElement | null)) e.preventDefault();
      };
      const onClick = (e: MouseEvent) => {
        // Mouse (the page tests); touch already acted on touchend.
        if ((e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities?.firesTouchEvents) return;
        if (act(e.target as HTMLElement | null)) e.preventDefault();
      };
      view.dom.addEventListener('touchstart', onStart, { passive: true });
      view.dom.addEventListener('touchend', onEnd);
      view.dom.addEventListener('click', onClick);
      return {
        destroy() {
          view.dom.removeEventListener('touchstart', onStart);
          view.dom.removeEventListener('touchend', onEnd);
          view.dom.removeEventListener('click', onClick);
        },
      };
    },
  });
}

/**
 * A card where the caret is: in place of an empty line (with a fresh line after it), else after the
 * caret's line, list or quote. Into a note only being read: at the end.
 */
export function insertCard(editor: Editor, card: LinkCardAttrs) {
  const { state, view } = editor;
  const { schema, doc } = state;
  const node = schema.nodes.linkCard.create({ kind: card.kind, ref: card.ref, label: card.label });
  const first = doc.firstChild;
  const titleEnd = first?.type.name === 'noteTitle' ? first.nodeSize : 0;
  const reading = !everFocused() && !view.hasFocus();
  const { $from } = state.selection;
  const tr = state.tr;
  if (reading || state.selection.from < titleEnd || $from.depth < 1) {
    const last = doc.lastChild;
    if (last && last.type.name === 'paragraph' && last.content.size === 0 && doc.childCount > 1) {
      tr.replaceWith(doc.content.size - last.nodeSize, doc.content.size, node);
    } else tr.insert(doc.content.size, node);
  } else if ($from.depth === 1 && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0) {
    const start = $from.before();
    tr.replaceWith(start, $from.after(), [node, schema.nodes.paragraph.create()]);
    tr.setSelection(TextSelection.create(tr.doc, start + node.nodeSize + 1));
  } else {
    tr.insert($from.after(1), node);
  }
  view.dispatch(tr.scrollIntoView());
}

/** The card for `ref` (at `pos` when it is still there, else the first one). */
function cardAt(editor: Editor, ref: string, pos: number): { pos: number; node: PMNode } | null {
  const { doc } = editor.state;
  const there = pos >= 0 && pos < doc.content.size ? doc.nodeAt(pos) : null;
  if (there?.type.name === 'linkCard' && there.attrs.ref === ref) return { pos, node: there };
  let found: { pos: number; node: PMNode } | null = null;
  doc.descendants((node, p) => {
    if (found) return false;
    if (node.type.name === 'linkCard' && node.attrs.ref === ref) found = { pos: p, node };
    return node.isBlock && node.type.name !== 'linkCard';
  });
  return found;
}

export function removeCard(editor: Editor, ref: string, pos: number) {
  const at = cardAt(editor, ref, pos);
  if (at) editor.view.dispatch(editor.state.tr.delete(at.pos, at.pos + at.node.nodeSize));
}

/** A note card back to a link, on a line of its own where the card was. */
export function cardToLink(editor: Editor, ref: string, pos: number) {
  const at = cardAt(editor, ref, pos);
  if (!at || at.node.attrs.kind !== 'note') return;
  const { schema } = editor.state;
  const chip = schema.nodes.noteLink.create({ note: ref, section: null, label: cardName(attrsOf(at.node)) });
  const line = schema.nodes.paragraph.create(null, [chip, schema.text(' ')]);
  editor.view.dispatch(editor.state.tr.replaceWith(at.pos, at.pos + at.node.nodeSize, line).scrollIntoView());
}

/** A link chip (to a whole note) as a card: in place of its line when it is all the line holds, else after it. */
export function chipToCard(editor: Editor, chipPos: number) {
  const { state } = editor;
  const chip = state.doc.nodeAt(chipPos);
  if (!chip || chip.type.name !== 'noteLink' || chip.attrs.section) return;
  const card = state.schema.nodes.linkCard.create({ kind: 'note', ref: chip.attrs.note, label: chip.attrs.label });
  const $at = state.doc.resolve(chipPos);
  if ($at.depth < 1) return;
  const top = $at.before(1);
  const block = state.doc.nodeAt(top);
  if (!block) return;
  const alone = $at.depth === 1 && block.type.name === 'paragraph' && block.textContent.trim() === '' && block.childCount <= 2;
  const tr = state.tr;
  if (alone) tr.replaceWith(top, top + block.nodeSize, card);
  else {
    // The chip goes (and a space after it); the card follows its line.
    let to = chipPos + chip.nodeSize;
    const next = state.doc.resolve(to).nodeAfter;
    if (next?.isText && next.text?.startsWith(' ')) to += 1;
    tr.delete(chipPos, to);
    tr.insert(tr.mapping.map(top + block.nodeSize), card);
  }
  editor.view.dispatch(tr.scrollIntoView());
}
