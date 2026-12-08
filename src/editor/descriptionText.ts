// The whole description lives in ONE text box, so typing, Enter and a held Backspace run through
// plain text and checklist points alike (no jumping between boxes, the keyboard never closes).
//
// A point is a line that starts with an invisible marker made of two wide spaces (the tick
// circle is drawn over them). Their order says whether the point is ticked, and two figure spaces
// in front make it a subpoint, so the text alone describes the whole checklist:
//
//   point      Q E text        ticked point      E Q text       (Q = em quad, E = em space)
//   subpoint   F F Q E text    ticked subpoint   F F E Q text   (F = figure space)
//
// Both orders are equally wide, so ticking never moves the text. Deleting never needs the editor
// to change anything: Backspace at the start of a point takes one space of the marker, which
// leaves an indented text line (like taking away a bullet), and the next Backspace takes the
// indent. So a held Backspace runs on without the editor touching the text under the keyboard.
// They are ordinary space characters: copied out of the app, a point reads as an indented line.

import type { Line } from '../lib/types';

const Q = '\u2001';
const E = '\u2003';
/** A subpoint's indent. */
const INDENT = '\u2007\u2007';
/** Widths in the app's font (Inter), as a share of the font size. */
export const MARKER_EM = 1.0908203125 + 1;
export const INDENT_EM = 0.6484375 * 2;

export type LineKind = { task: false } | { task: true; level: 0 | 1; done: boolean };

const MARKED = /^((?:\u2007\u2007)?)(\u2001\u2003|\u2003\u2001)/;
/** Whole markers left in the middle of a line (lines joined by deleting a selection). */
const STRAY = /(?:\u2007\u2007)?(?:\u2001\u2003|\u2003\u2001)/g;
/** What is left of a marker at the start of a text line (an indent). */
const LEFTOVER = /^[\u2001\u2003\u2007]+/;

/** A text line without the indent a removed tick leaves behind (for saving). */
export function withoutIndent(text: string): string {
  return text.replace(LEFTOVER, '');
}

export function markerOf(level: 0 | 1, done: boolean): string {
  return (level === 1 ? INDENT : '') + (done ? E + Q : Q + E);
}

/** What a line of the text is, and where its own text starts. */
export function readLine(line: string): { kind: LineKind; start: number } {
  const m = MARKED.exec(line);
  if (!m) return { kind: { task: false }, start: 0 };
  return { kind: { task: true, level: m[1] ? 1 : 0, done: m[2][0] === E }, start: m[0].length };
}

/** The description as one text. */
export function encode(lines: Line[]): string {
  return lines.map((l) => (l.type === 'task' ? markerOf(l.level, l.done) : '') + l.text).join('\n');
}

/** Where each line starts in the text. */
export function lineStarts(text: string): number[] {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') out.push(i + 1);
  return out;
}

/** Which line an offset is on. */
export function lineAt(text: string, offset: number): number {
  const starts = lineStarts(text);
  let i = 0;
  while (i + 1 < starts.length && starts[i + 1] <= offset) i++;
  return i;
}

/** One line of the text: where it starts and ends, what it is, and where its own text starts. */
function lineInfo(text: string, index: number) {
  const starts = lineStarts(text);
  const from = starts[index];
  if (from === undefined) return null;
  const end = index + 1 < starts.length ? starts[index + 1] - 1 : text.length;
  const { kind, start } = readLine(text.slice(from, end));
  return { from, end, kind, textStart: from + start };
}

/** The part of the text an edit changed: same start, and where it ends before and after. */
function changed(before: string, after: string) {
  const max = Math.min(before.length, after.length);
  let p = 0;
  while (p < max && before[p] === after[p]) p++;
  let q = 0;
  while (q < max - p && before[before.length - 1 - q] === after[after.length - 1 - q]) q++;
  return { start: p, endBefore: before.length - q, endAfter: after.length - q };
}

/** Tidies one line: a marker typed as "- ", and whole markers left in the middle. */
function tidyLine(raw: string, col: number | null, pointAbove: boolean) {
  let marker = '';
  let cut = 0;
  const m = MARKED.exec(raw);
  if (m) {
    marker = m[0];
    cut = m[0].length;
  } else if (raw.startsWith('-- ') || raw.startsWith('- ')) {
    // "- " at the start of a line makes a point, "-- " a subpoint (under a point).
    const sub = raw.startsWith('-- ');
    cut = sub ? 3 : 2;
    marker = markerOf(sub && pointAbove ? 1 : 0, false);
  }
  const rest = raw.slice(cut);
  let c = col === null ? null : col <= cut ? marker.length : col - cut + marker.length;
  // Where the cursor is in `rest`, to know which removed pieces were in front of it.
  const inRest = c === null ? 0 : c - marker.length;
  let kept = '';
  let last = 0;
  let removedBefore = 0;
  for (const s of rest.matchAll(STRAY)) {
    const at = s.index ?? 0;
    kept += rest.slice(last, at);
    if (inRest > at) removedBefore += Math.min(s[0].length, inRest - at);
    last = at + s[0].length;
  }
  kept += rest.slice(last);
  if (c !== null) c -= removedBefore;
  return { out: marker + kept, col: c };
}

/** Tidies every line, keeping track of the cursor. */
function tidy(text: string, caret: number): { text: string; caret: number } {
  const out: string[] = [];
  let at = 0;
  let outAt = 0;
  let newCaret = caret;
  let pointAbove = false;
  for (const raw of text.split('\n')) {
    const col = caret >= at && caret <= at + raw.length ? caret - at : null;
    const t = tidyLine(raw, col, pointAbove);
    if (t.col !== null) newCaret = outAt + t.col;
    out.push(t.out);
    pointAbove = readLine(t.out).kind.task;
    at += raw.length + 1;
    outAt += t.out.length + 1;
  }
  return { text: out.join('\n'), caret: newCaret };
}

/**
 * What the description becomes after the keyboard changed `before` into `after`, and where the
 * cursor goes. Enter in a point makes the next point; Enter on an empty point ends the list (a
 * subpoint steps out first). `cursor` says where the keyboard worked: where the cursor is after
 * the change (Android reports it) or, failing that, where it was before.
 */
export function applyEdit(
  before: string,
  after: string,
  cursor: { after?: number; before?: number } = {},
): { text: string; caret: number; typedEnd: number } {
  let d = changed(before, after);
  // Repeated characters make the plain comparison ambiguous (Enter at the end of a point that has
  // an empty point under it looks like Enter at the start of the empty one), so where the
  // keyboard worked decides, when it explains the change.
  const n = after.length - before.length;
  const at =
    cursor.after !== undefined
      ? cursor.after - Math.max(n, 0)
      : cursor.before !== undefined && n < 0
        ? cursor.before + n
        : cursor.before;
  if (at !== undefined && at >= 0 && n !== 0) {
    if (n > 0 && at <= before.length && before.slice(0, at) + after.slice(at, at + n) + before.slice(at) === after)
      d = { start: at, endBefore: at, endAfter: at + n };
    else if (n < 0 && at - n <= before.length && before.slice(0, at) + before.slice(at - n) === after)
      d = { start: at, endBefore: at - n, endAfter: at };
  }
  const typed = after.slice(d.start, d.endAfter);
  const removed = before.slice(d.start, d.endBefore);
  if (typed === '\n' && removed === '') {
    const enter = enterAt(before, d.start);
    if (enter) return { ...tidy(enter.text, enter.caret), typedEnd: d.endAfter };
  }
  return { ...tidy(after, d.endAfter), typedEnd: d.endAfter };
}

/**
 * The Enter key, handled by the editor itself (the keyboard reports the key and adds nothing):
 * replaces any selected text, then makes a new line, or the next point when in a point.
 */
export function pressEnter(text: string, start: number, end = start): { text: string; caret: number } {
  const from = Math.max(0, Math.min(start, end, text.length));
  const to = Math.max(0, Math.min(Math.max(start, end), text.length));
  const base = text.slice(0, from) + text.slice(to);
  const enter = enterAt(base, from);
  if (enter) return tidy(enter.text, enter.caret);
  return tidy(base.slice(0, from) + '\n' + base.slice(from), from + 1);
}

function enterAt(text: string, at: number): { text: string; caret: number } | null {
  const l = lineInfo(text, lineAt(text, at));
  if (!l || !l.kind.task) return null;
  const marker = markerOf(l.kind.level, false);
  if (l.end === l.textStart) {
    // Enter on an empty point.
    const keep = l.kind.level === 1 ? markerOf(0, false) : '';
    return { text: text.slice(0, l.from) + keep + text.slice(l.end), caret: l.from + keep.length };
  }
  const cursor = Math.max(at, l.textStart);
  if (cursor === l.textStart) {
    // At the start of a point: a new empty point above it; the cursor stays with the text.
    return {
      text: text.slice(0, l.from) + marker + '\n' + text.slice(l.from),
      caret: l.textStart + marker.length + 1,
    };
  }
  // In a point: the rest moves to a new point below (starting with its next word).
  let from = cursor;
  while (from < l.end && text[from] === ' ') from++;
  const cut = text.slice(0, cursor).replace(/ +$/, '');
  return { text: cut + '\n' + marker + text.slice(from), caret: cut.length + 1 + marker.length };
}

/**
 * The cursor never sits inside a marker (in front of a tick). Arriving from the point's text by a
 * step to the left (the keyboard's cursor slider) it goes on to the end of the line above, so the
 * marker is stepped over; otherwise it goes to the start of the point's text.
 */
export function caretOutOfMarker(text: string, caret: number, previous?: number): number {
  const l = lineInfo(text, lineAt(text, caret));
  if (!l || !l.kind.task || caret >= l.textStart) return caret;
  const steppedLeft = previous !== undefined && previous >= l.textStart && previous - caret <= 4;
  return steppedLeft && l.from > 0 ? l.from - 1 : l.textStart;
}

/** Ticks or unticks the point on a line (same length, so the cursor stays put). */
export function toggleLine(text: string, index: number): string {
  const l = lineInfo(text, index);
  if (!l || !l.kind.task) return text;
  return text.slice(0, l.from) + markerOf(l.kind.level, !l.kind.done) + text.slice(l.textStart);
}

/** Makes a point a subpoint (only under another point) or a point again. */
export function setLevel(text: string, index: number, level: 0 | 1): { text: string; shift: number } {
  const l = lineInfo(text, index);
  if (!l || !l.kind.task || l.kind.level === level) return { text, shift: 0 };
  if (level === 1) {
    const above = index > 0 ? lineInfo(text, index - 1) : null;
    if (!above || !above.kind.task) return { text, shift: 0 };
  }
  const marker = markerOf(level, l.kind.done);
  return {
    text: text.slice(0, l.from) + marker + text.slice(l.textStart),
    shift: marker.length - (l.textStart - l.from),
  };
}

/**
 * The text as lines for saving. Lines that didn't change keep their ids (matched from the top
 * and the bottom); the rest reuse the old ids in order.
 */
export function decode(text: string, old: Line[], newId: () => string): Line[] {
  const rows = text.split('\n');
  const oldRows = old.map((l) => (l.type === 'task' ? markerOf(l.level, l.done) : '') + l.text);
  let top = 0;
  while (top < rows.length && top < oldRows.length && rows[top] === oldRows[top]) top++;
  let bottom = 0;
  while (
    bottom < rows.length - top &&
    bottom < oldRows.length - top &&
    rows[rows.length - 1 - bottom] === oldRows[oldRows.length - 1 - bottom]
  )
    bottom++;
  return rows.map((row, i): Line => {
    let id: string;
    if (i < top) id = old[i].id;
    else if (i >= rows.length - bottom) id = old[old.length - (rows.length - i)].id;
    else id = i < old.length - bottom ? old[i].id : newId();
    const { kind, start } = readLine(row);
    return kind.task
      ? { id, type: 'task', level: kind.level, done: kind.done, text: row.slice(start) }
      : { id, type: 'text', level: 0, done: false, text: row };
  });
}
