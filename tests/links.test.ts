// Run: npx tsx tests/links.test.ts
import assert from 'node:assert/strict';

import { cardRefs, linkContext, linkedNoteIds, newSectionId, noteName, sectionsOf, stripItemCards, withSectionId } from '../src/notes/links';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  void name;
}

const chip = (id: string, words: string, section?: string) =>
  `<span class="nl" data-note-link="${id}"${section ? ` data-section="${section}"` : ''}>${words}</span>`;

test("a note's parts are its top-level headings, with their link ids", () => {
  const html =
    '<p>Intro</p><h2 data-sid="sA">Agenda</h2><p>x</p><h3>Detail &amp; more</h3>' +
    '<blockquote><h2>Quoted, not a part</h2></blockquote><h2 data-of="v1">Text from voice note</h2>' +
    '<h2></h2><h1 data-sid="sB" data-collapsed="true">Big</h1>';
  assert.deepEqual(sectionsOf(html), [
    { index: 0, title: 'Agenda', level: 2, sid: 'sA' },
    { index: 1, title: 'Detail & more', level: 3, sid: null },
    // index 2 (voice text) and 3 (empty) are skipped but counted
    { index: 4, title: 'Big', level: 1, sid: 'sB' },
  ]);
  assert.deepEqual(sectionsOf(''), []);
});

test('a part gets a link id in its heading; one it has already stays', () => {
  const html = '<p>a</p><h2>One</h2><p>b</p><h3 class="x">Two</h3>';
  const once = withSectionId(html, 1, 's123');
  assert.equal(once, '<p>a</p><h2>One</h2><p>b</p><h3 data-sid="s123" class="x">Two</h3>');
  assert.equal(sectionsOf(once)[1].sid, 's123');
  // Asked again (or for a heading that has one): unchanged.
  assert.equal(withSectionId(once, 1, 's999'), once);
  // No such heading: unchanged.
  assert.equal(withSectionId(html, 7, 's1'), html);
  assert.match(newSectionId(), /^s[0-9a-z]{3,8}$/);
});

test('the notes a note links to, each once', () => {
  const html = `<p>See ${chip('n2', 'Rates')} and ${chip('n3', 'Plan › Steps', 's9')}</p><p>${chip('n2', 'Rates')}</p>`;
  assert.deepEqual(linkedNoteIds(html), ['n2', 'n3']);
  assert.deepEqual(linkedNoteIds('<p>none</p>'), []);
});

test('"Linked from" shows the line the link is in', () => {
  const html = `<h2>Call</h2><p>Ramesh will send ${chip('n2', 'Rates › Diesel', 's1')} by Friday</p><ul><li><p>other ${chip('n4', 'X')}</p></li></ul>`;
  assert.equal(linkContext(html, 'n2'), 'Ramesh will send Rates › Diesel by Friday');
  assert.equal(linkContext(html, 'n4'), 'other X');
  assert.equal(linkContext(html, 'nope'), '');
  // A long line: the stretch around the link, cut with …
  const long = `<p>${'word '.repeat(40)}${chip('n5', 'Target')} ${'tail '.repeat(40)}</p>`;
  const line = linkContext(long, 'n5');
  assert.ok(line.includes('Target'), line);
  assert.ok(line.startsWith('…') && line.endsWith('…'), line);
  assert.ok(line.length <= 92, String(line.length));
});

test("a note's name: its title, else its first line", () => {
  assert.equal(noteName({ title: ' Rates ', text: 'x' }), 'Rates');
  assert.equal(noteName({ title: '', text: '\n  First line\nSecond' }), 'First line');
  assert.equal(noteName({ title: '', text: '' }), 'Untitled note');
});

const card = (kind: string, id: string, label = 'X') =>
  kind === 'note'
    ? `<div data-link-card="note" data-note-link="${id}" data-label="${label}"></div>`
    : `<div data-link-card="${kind}" data-item-link="${id}" data-label="${label}"></div>`;

test("a note's cards: the notes and the alarms they show, once each", () => {
  const html = `<p>a</p>${card('note', 'n2')}${card('alarm', 'a1')}<p>${chip('n9', 'Chip')}</p>${card('reminder', 'r1')}${card('note', 'n2')}`;
  assert.deepEqual(cardRefs(html), { notes: ['n2'], items: ['a1', 'r1'], tasks: [] });
  assert.deepEqual(cardRefs('<p>none</p>'), { notes: [], items: [], tasks: [] });
  // A note card is a link to that note too (Linked from, the links' names).
  assert.deepEqual(linkedNoteIds(html), ['n2', 'n9']);
});

test("unlinking from an alarm's editor takes only its cards out", () => {
  const html = `<p>a</p>${card('alarm', 'a1')}${card('reminder', 'a12')}${card('note', 'a1')}<p>b</p>${card('alarm', 'a1', 'Gym')}`;
  assert.equal(stripItemCards(html, 'a1'), `<p>a</p>${card('reminder', 'a12')}${card('note', 'a1')}<p>b</p>`);
  assert.equal(stripItemCards(html, 'zz'), html);
});

test('"Linked from" takes its line from a link chip, not from a card', () => {
  const html = `<p>Before words</p>${card('note', 'n2')}<p>See ${chip('n2', 'Rates')} today</p>`;
  assert.equal(linkContext(html, 'n2'), 'See Rates today');
  assert.equal(linkContext(`<p>Before words</p>${card('note', 'n2')}`, 'n2'), '');
});

test("a note's tasks: task cards and paragraphs made tasks, once each", () => {
  const html =
    `<p data-task="t1">Call</p>${card('note', 'n2')}<div data-link-card="task" data-task-link="t5" data-label="Bags"></div>` +
    `<h2 data-task="t2">Head</h2><p data-indent="1" data-task="t1">Again</p><p>plain</p>`;
  assert.deepEqual(cardRefs(html), { notes: ['n2'], items: [], tasks: ['t5', 't1', 't2'] });
});

console.log(`links: ${passed} passed`);
