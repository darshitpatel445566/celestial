import type { EditorView } from '@tiptap/pm/view';

/** Above the words when there's room (like Android's own bar), else below them, else at the bottom. */
export function place(menu: HTMLElement, host: HTMLElement, view: EditorView, from: number, to: number) {
  const start = view.coordsAtPos(from);
  const end = view.coordsAtPos(to);
  const box = host.getBoundingClientRect();
  menu.classList.remove('docked');
  menu.classList.add('shown');
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  const viewTop = Math.max(0, box.top);
  const viewBottom = Math.min(window.innerHeight, box.bottom);
  const center = (Math.min(start.left, end.left) + Math.max(start.right, end.right)) / 2;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, center - w / 2));
  const above = start.top - h - 10;
  // Below leaves room for the selection handles under the words.
  const below = end.bottom + 34;
  const top = above > viewTop + 8 ? above : below + h < viewBottom - 8 ? below : null;
  if (top === null) {
    menu.classList.add('docked');
    menu.style.top = '';
    menu.style.left = `${left}px`;
    return;
  }
  menu.style.top = `${top - box.top + host.scrollTop}px`;
  menu.style.left = `${left - box.left}px`;
}
