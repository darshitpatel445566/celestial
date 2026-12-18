// Run: npx tsx tests/templates.test.ts
import assert from 'node:assert/strict';

import {
  fillPart,
  fillTemplate,
  fillWords,
  forNewNote,
  matchTemplates,
  mostUsedParts,
  partKey,
  STARTERS,
  templateName,
  templateParts,
  topBlocks,
  topBlockSpans,
} from '../src/notes/templates';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  void name;
}

// Tuesday 15 December 2026, 10:07 PM
const WHEN = new Date(2026, 11, 15, 22, 7);

test('placeholders are filled in when a template is used', () => {
  assert.equal(fillWords('Meeting – {date}', WHEN), 'Meeting – 15 December 2026');
  assert.equal(fillWords('Call – {date}, {time}', WHEN), 'Call – 15 December 2026, 10:07 PM');
  assert.equal(fillWords('{Day}: {DAY} {day}', WHEN), 'Tuesday: Tuesday Tuesday');
  assert.equal(fillWords('{dates} {when} no braces', WHEN), '{dates} {when} no braces');
  assert.equal(fillWords('Morning {time}', new Date(2026, 0, 1, 0, 5)), 'Morning 12:05 AM');
});

test('a template is named by its title without the placeholders', () => {
  const names = STARTERS.map(templateName);
  assert.deepEqual(names, ['Meeting', 'Call', 'Daily review', 'Book']);
  assert.equal(templateName({ title: '{day}, {date}', text: 'Done today\nWhat went well' }), 'Done today');
  assert.equal(templateName({ title: '', text: '' }), 'Untitled template');
});

test('a note splits into its top-level blocks, nested lists and > in attributes included', () => {
  const html =
    '<p>With: </p><h2>Agenda</h2><ul><li><p>one</p><ul><li><p>two</p></li></ul></li></ul>' +
    '<p data-x="a > b">x<br>y</p><!-- c --><hr><h3>Sub</h3><p></p>';
  assert.deepEqual(topBlocks(html), [
    '<p>With: </p>',
    '<h2>Agenda</h2>',
    '<ul><li><p>one</p><ul><li><p>two</p></li></ul></li></ul>',
    '<p data-x="a > b">x<br>y</p>',
    '<hr>',
    '<h3>Sub</h3>',
    '<p></p>',
  ]);
});

test('a template’s parts: each heading with what is under it, down to the next heading as big', () => {
  const html =
    '<p>With: </p><h2>Agenda</h2><ul><li><p></p></li></ul><h3>Detail</h3><p>d</p>' +
    '<h2>Actions</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>';
  const parts = templateParts(html);
  assert.deepEqual(
    parts.map((p) => [p.title, p.level]),
    [
      ['Agenda', 2],
      ['Detail', 3],
      ['Actions', 2],
    ]
  );
  assert.equal(parts[0].html, '<h2>Agenda</h2><ul><li><p></p></li></ul><h3>Detail</h3><p>d</p>');
  assert.equal(parts[1].html, '<h3>Detail</h3><p>d</p>');
  assert.ok(parts[2].html.startsWith('<h2>Actions</h2><ul data-type="taskList">'));
  assert.deepEqual(
    templateParts(STARTERS[0].html).map((p) => p.title),
    ['Agenda', 'Notes', 'Decisions', 'Actions']
  );
  // Headings with no words aren't parts; entities are read.
  assert.deepEqual(templateParts('<h2></h2><p>x</p><h2>Q &amp; A</h2>').map((p) => p.title), ['Q & A']);
});

test('used, a template leaves its files behind, unticks its boxes and gets new highlight ids', () => {
  const html =
    '<p>Rates</p><div class="att" data-att="a1" data-kind="photo"></div>' +
    '<h3 data-of="a1">Text from voice note</h3><p data-of="a1">said</p>' +
    '<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>call</p></li></ul>' +
    '<p><mark data-hl="h1" data-color="yellow">a</mark> and <mark data-hl="h1" data-color="yellow">b</mark></p>';
  const out = forNewNote(html);
  assert.ok(!out.includes('data-att'));
  assert.ok(!out.includes('data-of'));
  assert.ok(out.includes('data-checked="false"') && !out.includes('data-checked="true"'));
  const ids = [...out.matchAll(/data-hl="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
  assert.notEqual(ids[0], 'h1');
});

test('a template filled for a new note, and a part filled for the cursor', () => {
  const daily = STARTERS.find((t) => t.id === 'tpl-daily');
  assert.ok(daily);
  const filled = fillTemplate(daily, WHEN);
  assert.equal(filled.title, 'Daily review – Tuesday, 15 December 2026');
  assert.ok(filled.html.startsWith('<h2>Done today</h2>'));
  const book = STARTERS.find((t) => t.id === 'tpl-book');
  assert.ok(book);
  assert.equal(fillPart(book.html, -1, WHEN).includes('Started: 15 December 2026'), true);
  assert.equal(fillPart(book.html, 1, WHEN), '<h2>Quotes</h2><p></p>');
  assert.equal(fillPart(book.html, 9, WHEN), '');
});

test('block spans point at each top-level block in the HTML', () => {
  const html = '<p>a</p><h2 data-sid="s1">B</h2><hr><ul><li><p>c</p></li></ul>';
  const spans = topBlockSpans(html);
  assert.deepEqual(
    spans.map(({ start, end }) => html.slice(start, end)),
    ['<p>a</p>', '<h2 data-sid="s1">B</h2>', '<hr>', '<ul><li><p>c</p></li></ul>']
  );
});

test("a new note from a template doesn't keep the template's part link ids", () => {
  const html = forNewNote('<h2 data-sid="sAbc">Agenda</h2><p>x</p><h3 data-sid="sDef" data-collapsed="true">Sub</h3>');
  assert.ok(!html.includes('data-sid'), html);
  assert.ok(html.includes('<h2>Agenda</h2>'), html);
});

const T1 = { id: 'tm', title: 'Meeting – {date}', text: '', html: '<h2>Agenda</h2><p></p><h2>Decisions</h2><p></p><h3>Owners</h3><p></p>' };
const T2 = { id: 'tc', title: 'Call – {date}', text: '', html: '<p>With: </p><h2>Rates and quantities</h2><p></p><h2>Decisions</h2><p></p>' };

test('searching templates: by template name (all parts) or by part name (just those)', () => {
  const all = matchTemplates([T1, T2], '');
  assert.deepEqual(
    all.map((m) => [m.t.id, m.parts.map((p) => p.index)]),
    [
      ['tm', [0, 1, 2]],
      ['tc', [0, 1]],
    ]
  );
  assert.deepEqual(
    matchTemplates([T1, T2], 'call').map((m) => [m.t.id, m.parts.length]),
    [['tc', 2]]
  );
  assert.deepEqual(
    matchTemplates([T1, T2], ' DECI ').map((m) => [m.t.id, m.parts.map((p) => [p.index, p.part.title])]),
    [
      ['tm', [[1, 'Decisions']]],
      ['tc', [[1, 'Decisions']]],
    ]
  );
  assert.deepEqual(matchTemplates([T1, T2], 'rates').map((m) => m.parts.map((p) => p.part.title)), [['Rates and quantities']]);
  assert.deepEqual(matchTemplates([T1, T2], 'zzz'), []);
});

test('most used parts: by count, then the one used last; whole templates too; gone parts left out', () => {
  const use = {
    [partKey('tm', 'Decisions')]: { n: 3, at: 10 },
    [partKey('tc', 'Rates and quantities')]: { n: 3, at: 20 },
    [partKey('tm', '')]: { n: 1, at: 30 },
    [partKey('tc', 'Old part')]: { n: 9, at: 40 },
    [partKey('tm', 'Owners')]: { n: 1, at: 5 },
    [partKey('zz', 'Agenda')]: { n: 9, at: 50 },
  };
  assert.deepEqual(
    mostUsedParts([T1, T2], use).map((u) => [u.t.id, u.index, u.title]),
    [
      ['tc', 0, 'Rates and quantities'],
      ['tm', 1, 'Decisions'],
      ['tm', -1, ''],
      ['tm', 2, 'Owners'],
    ]
  );
  assert.equal(mostUsedParts([T1, T2], use, 2).length, 2);
  assert.deepEqual(mostUsedParts([T1, T2], {}), []);
});

console.log(`templates: ${passed} passed`);
