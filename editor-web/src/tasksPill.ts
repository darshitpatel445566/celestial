import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

import type { CelMessage } from '../../src/notes/editor/protocol';

/** Whether to show the pills (a note the app can put on Tasks), and whether this note is on the Tasks page. */
type Flag = { show: boolean; on: boolean };

const key = new PluginKey<Flag>('tasksPill');

export function setTasksFlag(view: EditorView, flag: Flag) {
  view.dispatch(view.state.tr.setMeta(key, flag).setMeta('addToHistory', false));
}

function pill(on: boolean, post: (m: CelMessage) => void): HTMLElement {
  const row = document.createElement('div');
  row.className = 'tl-pill-row';
  row.contentEditable = 'false';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = on ? 'tl-pill tl-pill-on' : 'tl-pill';
  b.textContent = on ? '✓ In Tasks' : 'Show in Tasks';
  b.setAttribute('aria-label', on ? 'On the Tasks page: tap to take it off' : 'Show this note on the Tasks page');
  let last = 0;
  const fire = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    const now = Date.now();
    if (now - last < 500) return;
    last = now;
    post({ type: 'cel-tasks-toggle' });
  };
  // Our own tap (a touch that ends on it), and a click; the caret and keyboard stay as they are.
  b.addEventListener('touchend', fire);
  b.addEventListener('click', fire);
  b.addEventListener('mousedown', (e) => e.preventDefault());
  row.appendChild(b);
  return row;
}

/**
 * A small "Show in Tasks" tap above each checklist: one tap puts the whole note on the Tasks page
 * (the app keeps that; it says so back with `tasksFlag`). Once it's on Tasks, one "✓ In Tasks" under
 * the title instead, whatever the note holds. Hidden until the app says to show it.
 */
export function tasksPillPlugin(post: (m: CelMessage) => void) {
  return new Plugin<Flag>({
    key,
    state: {
      init: () => ({ show: false, on: false }),
      apply: (tr, value) => (tr.getMeta(key) as Flag | undefined) ?? value,
    },
    props: {
      decorations(state) {
        const flag = key.getState(state);
        if (!flag?.show) return null;
        const marks: Decoration[] = [];
        const at = (pos: number) =>
          marks.push(Decoration.widget(pos, () => pill(flag.on, post), { side: -1, key: `tl-pill-${flag.on}`, ignoreSelection: true, stopEvent: () => true }));
        if (flag.on) {
          // On the Tasks page: said once, under the title, whatever the note holds.
          const first = state.doc.firstChild;
          at(first && first.type.name === 'noteTitle' ? first.nodeSize : 0);
        } else {
          state.doc.descendants((node, pos) => {
            if (node.type.name !== 'taskList') return true;
            at(pos);
            return false;
          });
        }
        return DecorationSet.create(state.doc, marks);
      },
    },
  });
}
