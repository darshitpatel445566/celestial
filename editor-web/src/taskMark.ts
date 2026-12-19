/**
 * A paragraph made a task stays normal text, with a small Task mark at its end (✓ Done once the task
 * is done; a tap opens its menu in the app). Saved as `data-task="<task id>"` on the paragraph or
 * heading; what the mark says comes from the app with the cards' news (`cardData` tasks).
 */
import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import type { CelMessage } from '../../src/notes/editor/protocol';
import { onCardData, taskInfo } from './linkCard';

const MARKED = ['paragraph', 'heading'];
const BOX =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5"/></svg>';
const TICK =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/** The `data-task` attribute on paragraphs and headings (a new line split off doesn't take it). */
export const TaskMarkAttr = Extension.create({
  name: 'celTaskMark',
  addGlobalAttributes() {
    return [
      {
        types: MARKED,
        attributes: {
          task: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-task') || null,
            renderHTML: (attrs: Record<string, unknown>) => (attrs.task ? { 'data-task': String(attrs.task) } : {}),
          },
        },
      },
    ];
  },
});

const markKey = new PluginKey<number>('celTaskMark');

function markDom(id: string, pos: number, post: (m: CelMessage) => void): HTMLElement {
  const t = taskInfo(id);
  const done = !!t?.done;
  const el = document.createElement('span');
  el.className = `tk${done ? ' tk-done' : ''}`;
  el.contentEditable = 'false';
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', done ? 'Task done. Its menu' : 'Task. Its menu');
  el.innerHTML = `${done ? TICK : BOX}<span>${done ? 'Done' : 'Task'}</span>`;
  // Its own tap (no caret, no keyboard): the app shows what can be done with it.
  let start: { x: number; y: number } | null = null;
  el.addEventListener(
    'touchstart',
    (e) => {
      const p = e.touches[0];
      start = p ? { x: p.clientX, y: p.clientY } : null;
    },
    { passive: true }
  );
  el.addEventListener('touchend', (e) => {
    const p = e.changedTouches[0];
    const s = start;
    start = null;
    e.preventDefault();
    if (s && p && Math.hypot(p.clientX - s.x, p.clientY - s.y) > 10) return;
    post({ type: 'cel-task-mark', payload: { id, pos } });
  });
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('click', (e) => {
    e.preventDefault();
    if ((e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities?.firesTouchEvents) return;
    post({ type: 'cel-task-mark', payload: { id, pos } });
  });
  return el;
}

function marks(state: EditorState, post: (m: CelMessage) => void): DecorationSet {
  const decos: Decoration[] = [];
  state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const id = node.attrs.task as string | null | undefined;
    if (id && MARKED.includes(node.type.name)) {
      const t = taskInfo(id);
      // A deleted task shows no mark (the paragraph keeps its id, in case it comes back).
      if (t?.state !== 'gone') {
        decos.push(
          Decoration.widget(pos + node.nodeSize - 1, () => markDom(id, pos, post), {
            side: 1,
            key: `tk:${id}:${pos}:${t?.done ? 1 : 0}`,
            ignoreSelection: true,
            stopEvent: () => true,
          })
        );
      }
    }
    return false;
  });
  return DecorationSet.create(state.doc, decos);
}

export function taskMarkPlugin(post: (m: CelMessage) => void) {
  return new Plugin<number>({
    key: markKey,
    state: {
      init: () => 0,
      apply: (tr, v) => (tr.getMeta(markKey) ? v + 1 : v),
    },
    props: {
      decorations: (state) => marks(state, post),
    },
    view(view) {
      // News from the app (done, deleted): the marks redraw.
      const off = onCardData(() => {
        if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(markKey, true).setMeta('addToHistory', false));
      });
      return { destroy: () => void off() };
    },
  });
}

/** Tasks that live at a place in this note (a marked paragraph, a task card): their ids. */
export function tasksHere(doc: PMNode): Set<string> {
  const ids = new Set<string>();
  doc.descendants((node) => {
    if (node.type.name === 'linkCard' && node.attrs.kind === 'task' && node.attrs.ref) ids.add(String(node.attrs.ref));
    else if (node.isTextblock && node.attrs.task) ids.add(String(node.attrs.task));
    return !node.isTextblock;
  });
  return ids;
}

/** The selected words, else the caret's paragraph: words to make a task of, and that paragraph's place. */
export function taskFrom(editor: Editor): { text: string; pos: number } {
  const { doc, selection } = editor.state;
  const { $from, from, to } = selection;
  const block = $from.parent;
  const inText = block.isTextblock && MARKED.includes(block.type.name) && $from.depth >= 1;
  const pos = inText ? $from.before() : -1;
  const words = selection.empty ? (inText ? block.textContent : '') : doc.textBetween(from, to, ' ', ' ');
  return { text: words.replace(/\s+/g, ' ').trim().slice(0, 500), pos };
}

/** The paragraph at `pos` gets the task's mark (or the paragraph around it, if the place moved inside it). */
export function markTask(editor: Editor, id: string, pos: number) {
  const { doc } = editor.state;
  if (pos < 0 || pos > doc.content.size) return;
  let at = -1;
  const there = doc.nodeAt(pos);
  if (there?.isTextblock && MARKED.includes(there.type.name)) at = pos;
  else {
    const $p = doc.resolve(pos);
    for (let d = $p.depth; d >= 1; d--) {
      const n = $p.node(d);
      if (n.isTextblock && MARKED.includes(n.type.name)) {
        at = $p.before(d);
        break;
      }
    }
  }
  if (at < 0) return;
  const node = doc.nodeAt(at);
  if (!node) return;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, task: id }));
}

/** This task's marks come off (its paragraphs stay as they are). */
export function unmarkTask(editor: Editor, id: string) {
  const tr = editor.state.tr;
  editor.state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.attrs.task === id) tr.setNodeMarkup(pos, undefined, { ...node.attrs, task: null });
    return !node.isTextblock;
  });
  if (tr.docChanged) editor.view.dispatch(tr);
}
