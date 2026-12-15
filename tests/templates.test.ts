// Run: npx tsx tests/templates.test.ts
import assert from 'node:assert/strict';

import { fillPart, fillTemplate, fillWords, forNewNote, STARTERS, templateName, templateParts, topBlocks } from '../src/notes/templates';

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

console.log(`templates: ${passed} passed`);
