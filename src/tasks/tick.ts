import { tick } from '../lib/haptics';
import { currentOccurrence } from '../lib/schedule';
import { useStore, useUi } from '../lib/store';

/**
 * A single-line task ticked (or unticked) outside the Tasks page — on its card or mark in a note,
 * in an alarm's editor: done, and its own time's ring that day with it; Undo puts both back.
 */
export function tickTask(id: string, done: boolean, after?: () => void) {
  const st = useStore.getState();
  const task = st.tasks.find((t) => t.id === id);
  if (!task || task.done === done) {
    after?.();
    return;
  }
  tick();
  const item = st.items.find((i) => i.taskId === id) ?? null;
  const day = item ? currentOccurrence(item) : null;
  // Its time repeats: done for that day only (it comes back for the next ring).
  const forGood = !item || item.repeat === 'once';
  const set = (on: boolean) => {
    const now = useStore.getState();
    if (forGood) now.setQuickTaskDone(id, on);
    if (item && day) now.setDone(item.id, day, on);
    after?.();
  };
  set(done);
  useUi.getState().showToast(`${done ? 'Done' : 'Not done'} · ${task.text || 'Task'}`, () => set(!done), done ? 'check' : 'undo');
}
