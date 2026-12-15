import type { EditorView } from '@tiptap/pm/view';

/** Room Android's selection handles take under a line (they hang below the words). */
const HANDLE = 38;

/**
 * Places a menu for words from `from` to `to` without covering them or their handles: above the
 * words when there's room (like Android's own bar), else below them under the handle; for a long
 * selection, at the top or the bottom of the screen, whichever is away from the handles, else in
 * the gap between them.
 */
export function place(menu: HTMLElement, host: HTMLElement, view: EditorView, from: number, to: number) {
  const start = view.coordsAtPos(from);
  const end = view.coordsAtPos(to);
  const box = host.getBoundingClientRect();
  menu.classList.remove('docked');
  menu.classList.add('shown');
  // Measured with the whole width free (where it was last time could squeeze it).
  menu.style.left = '0px';
  const w = menu.offsetWidth;
  const h = menu.offsetHeight;
  const viewTop = Math.max(0, box.top) + 8;
  const viewBottom = Math.min(window.innerHeight, box.bottom) - 8;
  const center = (Math.min(start.left, end.left) + Math.max(start.right, end.right)) / 2;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, center - w / 2));

  // What the menu mustn't cover: the first and last line of the words and the handles under them.
  const bands: [number, number][] = [];
  for (const r of from === to ? [start] : [start, end]) {
    if (r.bottom + HANDLE > viewTop && r.top < viewBottom) bands.push([r.top - 4, r.bottom + HANDLE]);
  }
  const clear = (top: number) =>
    top >= viewTop && top + h <= viewBottom && bands.every(([a, b]) => top + h <= a || top >= b);

  let top = [start.top - h - 10, end.bottom + HANDLE, viewTop, viewBottom - h].find(clear);
  if (top === undefined) {
    // Both handles on screen with no room above or below them: the first gap tall enough.
    const edges = [...bands].sort((a, b) => a[0] - b[0]);
    let at = viewTop;
    for (const [a, b] of edges) {
      if (a - at >= h) break;
      at = Math.max(at, b);
    }
    top = at + h <= viewBottom ? at : viewBottom - h;
  }
  menu.style.top = `${top - box.top + host.scrollTop}px`;
  menu.style.left = `${left - box.left}px`;
}
