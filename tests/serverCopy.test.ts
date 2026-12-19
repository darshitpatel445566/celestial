// Run: npx tsx tests/serverCopy.test.ts  (the phone's copy of a note, as the server takes it)
import assert from 'node:assert/strict';

import { parseSync } from '../supabase/functions/celestial/sync';
import { hash, stampOf, toFolder, toNote, webLinks } from '../src/sync/copyRows';

let n = 0;
const ok = (c: () => void) => (c(), n++);

const html =
  '<h2>Grading</h2><p>Drier paddy <mark>fetches more</mark>; see <span data-note-link="n2">Mill rates</span> and ' +
  '<a href="https://agmarknet.gov.in/rates?a=1&amp;b=2">today&#39;s rates</a>.</p>' +
  '<div data-link-card="note" data-note-link="n3" data-label="Week plan"></div>' +
  '<div data-link-card="reminder" data-item-link="a1" data-label="Pay GST"></div>' +
  '<p data-task="t1">Ask the grader</p>' +
  '<div class="lb" data-link-box="" data-url="https://youtu.be/x"></div>' +
  '<div data-link-card="note" data-note-link="n1" data-label="(itself)"></div>';
const row = {
  seq: 7, id: 'n1', folder_id: 'f1', title: 'How paddy is graded', html, text: 'Grading\nDrier paddy fetches more', font: 'sans',
  tags: '#paddy', checks: 0, checked: 0, pin_folder: 1, pin_home: 0, in_tasks: 0, extra: '', created_at: 1000, updated_at: 2000, deleted_at: null,
};
const note = toNote(row);

ok(() => assert.deepEqual(note.links.notes, ['n2', 'n3'], 'note links and cards, not itself'));
ok(() => assert.deepEqual(note.links.items, ['a1']));
ok(() => assert.deepEqual(note.links.tasks, ['t1']));
ok(() => assert.deepEqual(note.links.web, [{ url: 'https://youtu.be/x', title: '' }, { url: 'https://agmarknet.gov.in/rates?a=1&b=2', title: "today's rates" }]));
ok(() => assert.match(note.markdown, /^## Grading\n\nDrier paddy ==fetches more==; see \[\[Mill rates\]\] and \[today's rates\]\(https:\/\/agmarknet\.gov\.in\/rates\?a=1&b=2\)\./));
ok(() => assert.match(note.markdown, /→ Note: Week plan\n\n→ Reminder: Pay GST\n\nAsk the grader\n\n<https:\/\/youtu\.be\/x>/));
ok(() => assert.deepEqual(Object.keys(note.info).sort(), ['checked', 'checks', 'extra', 'font', 'in_tasks', 'pin_folder', 'pin_home'], 'the rest of the row, without seq'));

const parsed = parseSync({ notes: [note], removed: [], folders: [toFolder({ id: 'f1', parent_id: null, name: 'Mill', kind: 'folder', color: '#E8A800', favourite: 1, fav_order: 0, created_at: 1, updated_at: 2, deleted_at: null })] });
ok(() => assert.ok(parsed.ok, parsed.ok ? '' : parsed.error));
if (parsed.ok) {
  ok(() => assert.deepEqual(parsed.value.notes[0].links, note.links));
  ok(() => assert.equal(parsed.value.notes[0].updated_at, 2000));
  ok(() => assert.deepEqual(parsed.value.folders?.[0].info, { color: '#E8A800', favourite: 1, fav_order: 0 }));
}

// A note changed in any of these ways is sent again.
const s = { id: 'n1', folder_id: 'f1', updated_at: 2000, deleted_at: null, pin_folder: 0, pin_home: 0, tags: '', len: 10 };
for (const change of [{ updated_at: 2001 }, { deleted_at: 5 }, { folder_id: 'f2' }, { pin_home: 1 }, { tags: '#x' }, { len: 11 }])
  ok(() => assert.notEqual(stampOf({ ...s, ...change }), stampOf(s), JSON.stringify(change)));
ok(() => assert.equal(hash('abc'), hash('abc')));
ok(() => assert.notEqual(hash('abc'), hash('abd')));
ok(() => assert.deepEqual(webLinks('<a href="/local">x</a><a href="mailto:a@b.c">m</a>'), []));

console.log(`serverCopy: ${n} passed`);
