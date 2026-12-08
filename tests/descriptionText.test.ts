// Run: npx tsx tests/descriptionText.test.ts
import assert from 'node:assert/strict';

import {
  applyEdit,
  caretOutOfMarker,
  pressEnter,
  decode,
  encode,
  markerOf,
  setLevel,
  toggleLine,
} from '../src/editor/descriptionText';
import type { Line } from '../src/lib/types';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
}

const P = markerOf(0, false); // point
const D = markerOf(0, true); // ticked point
const S = markerOf(1, false); // subpoint
const show = (t: string) =>
  t.replaceAll(S, '[sub]').replaceAll(markerOf(1, true), '[sub x]').replaceAll(P, '[ ]').replaceAll(D, '[x]');

/** The keyboard typing `s` at `caret` (or replacing a selection), then the editor tidying up. */
function type(text: string, caret: number, s: string, selEnd = caret) {
  const raw = text.slice(0, caret) + s + text.slice(selEnd);
  // Android reports where the cursor is after the change.
  return { raw, ...applyEdit(text, raw, { after: caret + s.length }) };
}
/** The keyboard's Backspace: deletes the character in front of the cursor. */
function backspace(text: string, caret: number) {
  const raw = text.slice(0, caret - 1) + text.slice(caret);
  return { raw, rawCaret: caret - 1, ...applyEdit(text, raw, { after: caret - 1 }) };
}
/** Where Android leaves the cursor when the app replaces the whole text (it scales it). */
const androidCaret = (rawCaret: number, rawLen: number, newLen: number) =>
  rawLen === newLen || rawLen === 0 ? rawCaret : Math.floor((rawCaret * newLen) / rawLen);

test('typing plain text and Enter in plain text change nothing else', () => {
  let r = type('Hello', 5, '\n');
  assert.equal(r.text, 'Hello\n');
  assert.equal(r.caret, 6);
  r = type(r.text, r.caret, 'World');
  assert.equal(r.text, 'Hello\nWorld');
  assert.equal(r.caret, 11);
});

test('"- " makes a point, "-- " a subpoint under a point (a point otherwise)', () => {
  let r = type('Hi\n-', 4, ' ');
  assert.equal(show(r.text), 'Hi\n[ ]');
  assert.equal(r.caret, r.text.length);
  assert.equal(r.text.length, r.raw.length, 'same length, so the cursor never moves');
  r = type(r.text + 'milk\n--', r.text.length + 7, ' ');
  assert.equal(show(r.text), 'Hi\n[ ]milk\n[sub]');
  r = type('Hi\n--', 5, ' ');
  assert.equal(show(r.text), 'Hi\n[ ]', 'no point above: a normal point');
  r = type('Buy milk', 0, '- ');
  assert.equal(show(r.text), '[ ]Buy milk');
  assert.equal(r.caret, P.length, 'cursor stays in front of the text');
});

test('Enter at the end of a point makes the next point', () => {
  const text = `Note\n${P}milk`;
  const r = type(text, text.length, '\n');
  assert.equal(show(r.text), 'Note\n[ ]milk\n[ ]');
  assert.equal(r.caret, r.text.length);
  assert.equal(androidCaret(r.raw.length, r.raw.length, r.text.length), r.caret, 'at the end: no jump');
});

test('Enter at the end of a point with an empty point under it adds a point in between', () => {
  const text = `${P}milk\n${P}`;
  const at = P.length + 4;
  const raw = text.slice(0, at) + '\n' + text.slice(at);
  // With the cursor Android reports after the change, and with where it was before (web).
  for (const cursor of [{ after: at + 1 }, { before: at }]) {
    const r = applyEdit(text, raw, cursor);
    assert.equal(show(r.text), '[ ]milk\n[ ]\n[ ]');
    assert.equal(r.caret, at + 1 + P.length);
  }
  // Without knowing the cursor it is ambiguous (Enter on the empty point would end the list).
  assert.equal(show(applyEdit(text, raw).text), '[ ]milk\n');
});

test('the Enter key handled by the editor: next point, end of list, plain new line', () => {
  let text = `Shop\n${P}milk`;
  let r = pressEnter(text, text.length);
  assert.equal(show(r.text), 'Shop\n[ ]milk\n[ ]');
  assert.equal(r.caret, r.text.length);
  r = pressEnter(r.text, r.caret);
  assert.equal(show(r.text), 'Shop\n[ ]milk\n', 'Enter on the empty point ends the list');
  assert.equal(r.caret, r.text.length);
  r = pressEnter('Shop', 2);
  assert.equal(r.text, 'Sh\nop');
  assert.equal(r.caret, 3);
  text = `${P}milk and eggs`;
  r = pressEnter(text, P.length + 4, P.length + 8); // " and" selected
  assert.equal(show(r.text), '[ ]milk\n[ ]eggs');
  assert.equal(r.caret, P.length + 4 + 1 + P.length);
  r = pressEnter(`${P}milk\n${P}eggs`, P.length + 4);
  assert.equal(show(r.text), '[ ]milk\n[ ]\n[ ]eggs', 'a point between two points');
  assert.equal(r.caret, P.length + 4 + 1 + P.length);
});

test('Enter in the middle of a point splits it; the new point starts with the next word', () => {
  const text = `${P}milk and eggs`;
  const r = type(text, P.length + 4, '\n');
  assert.equal(show(r.text), '[ ]milk\n[ ]and eggs');
  assert.equal(r.caret, P.length + 4 + 1 + P.length);
});

test('Enter at the start of a point puts an empty point above it', () => {
  const text = `${D}milk`;
  const r = type(text, D.length, '\n');
  assert.equal(show(r.text), '[ ]\n[x]milk', 'the ticked point keeps its tick');
  assert.equal(r.caret, P.length + 1 + D.length);
});

test('Enter on an empty point ends the list; on an empty subpoint it steps out', () => {
  let text = `${P}milk\n${P}`;
  let r = type(text, text.length, '\n');
  assert.equal(show(r.text), '[ ]milk\n');
  assert.equal(r.caret, r.text.length);
  text = `${P}milk\n${S}`;
  r = type(text, text.length, '\n');
  assert.equal(show(r.text), '[ ]milk\n[ ]');
  assert.equal(r.caret, r.text.length);
});

test('Backspace at the start of a point takes the tick, then the indent; nothing else changes', () => {
  const text = `Note\n${P}milk`;
  let r = backspace(text, 5 + P.length);
  assert.equal(r.text, r.raw, 'the editor changes nothing');
  assert.equal(r.caret, 5 + P.length - 1);
  assert.equal(decode(r.text, [], () => 'x')[1].type, 'text', 'no tick any more');
  r = backspace(r.text, r.caret);
  assert.equal(r.text, 'Note\nmilk');
  assert.equal(r.caret, 5);
});

test('holding Backspace runs through text and points to the very start, untouched', () => {
  const lines: Line[] = [
    { id: '1', type: 'text', level: 0, done: false, text: 'Leave by 8' },
    { id: '2', type: 'task', level: 0, done: false, text: 'Stretch' },
    { id: '3', type: 'task', level: 1, done: true, text: 'Neck' },
    { id: '4', type: 'task', level: 0, done: false, text: '' },
    { id: '5', type: 'text', level: 0, done: false, text: 'Then a paragraph' },
    { id: '6', type: 'text', level: 0, done: false, text: '' },
  ];
  let text = encode(lines);
  let caret = text.length;
  let presses = 0;
  while (text.length > 0) {
    const r = backspace(text, caret);
    presses++;
    // The editor never changes the text while you delete, so the keyboard is never disturbed.
    assert.equal(r.text, r.raw, `press ${presses}`);
    assert.equal(r.caret, r.rawCaret, `press ${presses}`);
    text = r.text;
    caret = r.caret;
  }
  assert.equal(caret, 0);
  assert.equal(presses, encode(lines).length);
});

test('deleting the line break under a point joins the text into the point', () => {
  const text = `${P}milk\nand eggs`;
  const r = backspace(text, P.length + 5);
  assert.equal(show(r.text), '[ ]milkand eggs');
});

test('pasted "- " lines become points; pieces of markers inside a line are removed', () => {
  let r = type('Shop:\n', 6, '- milk\n- eggs\n-- organic');
  assert.equal(show(r.text), 'Shop:\n[ ]milk\n[ ]eggs\n[sub]organic');
  assert.equal(r.caret, r.text.length);
  const text = `ab\n${P}cd`;
  r = type(text, 1, '', 3); // select "b\n" and delete: the point joins the text line
  assert.equal(r.text, 'acd');
  assert.equal(r.caret, 1);
});

test('ticking keeps the length; subpoints only under a point', () => {
  const text = `Note\n${P}a\n${P}b`;
  const ticked = toggleLine(text, 1);
  assert.equal(show(ticked), 'Note\n[x]a\n[ ]b');
  assert.equal(ticked.length, text.length);
  assert.equal(toggleLine(text, 0), text, 'text lines have no tick');
  assert.deepEqual(setLevel(text, 1, 1), { text, shift: 0 }, 'not under a text line');
  const sub = setLevel(text, 2, 1);
  assert.equal(show(sub.text), 'Note\n[ ]a\n[sub]b');
  assert.equal(sub.shift, 2);
  assert.equal(show(setLevel(sub.text, 2, 0).text), 'Note\n[ ]a\n[ ]b');
});

test('the cursor never sits in front of a tick', () => {
  const text = `Note\n${S}milk`;
  assert.equal(caretOutOfMarker(text, 5), 5 + S.length);
  assert.equal(caretOutOfMarker(text, 6), 5 + S.length);
  assert.equal(caretOutOfMarker(text, 2), 2);
  assert.equal(caretOutOfMarker(text, text.length), text.length);
  // Sliding the cursor left from the point's text steps over the marker to the line above.
  assert.equal(caretOutOfMarker(text, 5 + S.length - 1, 5 + S.length), 4);
  // Sliding right from the line above lands at the start of the point's text.
  assert.equal(caretOutOfMarker(text, 5, 4), 5 + S.length);
  // The first line has no line above: the start of its text.
  assert.equal(caretOutOfMarker(`${P}a`, 1, 2), P.length);
});

test('decode keeps ids of unchanged lines and reads ticks and levels', () => {
  const old: Line[] = [
    { id: 'a', type: 'text', level: 0, done: false, text: 'Note' },
    { id: 'b', type: 'task', level: 0, done: true, text: 'milk' },
    { id: 'c', type: 'task', level: 1, done: false, text: 'eggs' },
  ];
  assert.deepEqual(
    decode(encode(old), old, () => 'new'),
    old,
  );
  let n = 0;
  const next = decode(`Note!\n${D}milk\n${P}bread\n${S}eggs`, old, () => `n${++n}`);
  assert.deepEqual(
    next.map((l) => [l.id, l.type, l.level, l.done, l.text]),
    [
      ['a', 'text', 0, false, 'Note!'],
      ['b', 'task', 0, true, 'milk'],
      ['n1', 'task', 0, false, 'bread'],
      ['c', 'task', 1, false, 'eggs'],
    ],
  );
});

console.log(`descriptionText: ${passed} passed`);
