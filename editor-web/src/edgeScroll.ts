/**
 * Scrolling while a selection handle is dragged to an edge. Android keeps the handle's touches to
 * itself, so a page only sees the selected words change; the end that moved shows where the finger
 * is. Near an edge of the scrolling area (in its last ZONE pixels) the area scrolls that way, faster
 * the closer to the edge. Each change keeps it going a moment (a finger never stays perfectly still,
 * so the changes keep coming while it is held there); it stops when they stop, when the finger lifts
 * or at the end of the page. Shared by the note page and the PDF viewer.
 */
const ZONE = 56;
const KEEP_MS = 450;

type Rect = { left: number; right: number; top: number; bottom: number };

/** Pixels a frame: slow at the zone's inner side, fast at the edge. */
const speed = (into: number) => Math.round(3 + 15 * Math.min(1, Math.max(0, into / ZONE)) ** 2);

function boxOf(el: HTMLElement): Rect {
  if (el === document.scrollingElement || el === document.documentElement || el === document.body) {
    return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  }
  return el.getBoundingClientRect();
}

export function edgeScroller(scroller: () => HTMLElement | null) {
  let raf = 0;
  let dx = 0;
  let dy = 0;
  let until = 0;

  const stop = () => {
    dx = 0;
    dy = 0;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  const step = () => {
    raf = 0;
    const el = scroller();
    if (!el || Date.now() > until || (!dx && !dy)) return;
    const top = el.scrollTop;
    const left = el.scrollLeft;
    if (dy) el.scrollTop = top + dy;
    if (dx) el.scrollLeft = left + dx;
    // At the end of the page there is nowhere to go.
    if (el.scrollTop === top && el.scrollLeft === left) return;
    raf = requestAnimationFrame(step);
  };

  return {
    /** The end of the selection that moved is here (on screen). */
    follow(r: Rect) {
      const el = scroller();
      if (!el) return stop();
      const box = boxOf(el);
      const cx = (r.left + r.right) / 2;
      const cy = (r.top + r.bottom) / 2;
      // A finger is on screen: an end out of sight (Select all's) isn't one being dragged.
      if (cy < box.top || cy > box.bottom || cx < box.left - 2 || cx > box.right + 2) return stop();
      const down = r.bottom - (box.bottom - ZONE);
      const up = box.top + ZONE - r.top;
      dy = down > 0 ? speed(down) : up > 0 ? -speed(up) : 0;
      const wide = el.scrollWidth > el.clientWidth + 2;
      const right = r.right - (box.right - ZONE);
      const left = box.left + ZONE - r.left;
      dx = !wide ? 0 : right > 0 ? speed(right) : left > 0 ? -speed(left) : 0;
      until = Date.now() + KEEP_MS;
      if ((dx || dy) && !raf) raf = requestAnimationFrame(step);
      if (!dx && !dy) stop();
    },
    stop,
    /** Whether it is scrolling now (tests). */
    get active() {
      return raf !== 0;
    },
  };
}

/** Where one end of a DOM range is on screen: the start's or the end's caret box. */
export function endRect(range: Range, end: 'start' | 'end'): Rect | null {
  const r = document.createRange();
  try {
    if (end === 'start') r.setStart(range.startContainer, range.startOffset);
    else r.setStart(range.endContainer, range.endOffset);
    r.collapse(true);
  } catch {
    return null;
  }
  const own = Array.from(r.getClientRects()).find((q) => q.height > 0);
  if (own) return own;
  // At an element's edge a collapsed range has no box: the words' first or last line instead.
  const lines = Array.from(range.getClientRects()).filter((q) => q.width > 0 && q.height > 0);
  return (end === 'start' ? lines[0] : lines[lines.length - 1]) ?? null;
}
