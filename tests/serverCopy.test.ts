// Run: npx tsx tests/serverCopy.test.ts  (the phone's copy of a note, as the server takes it)
import assert from 'node:assert/strict';

import { parseSync } from '../supabase/functions/celestial/sync';
import { startRevise, type Plan } from '../src/notes/revision';
import { fileStamp, hash, MAX_SERVER_WORDS, stampOf, toFile, toFolder, toNote, toPlan, webLinks } from '../src/sync/copyRows';
import type { Attachment } from '../src/notes/sql';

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
ok(() => assert.deepEqual(Object.keys(note.info).sort(), ['checked', 'checks', 'font', 'in_tasks', 'pin_folder', 'pin_home'], 'the rest of the row, without seq or its files’ words'));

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

// Revision goes with the note (in words too), not into info; plans go as a list
const plan: Plan = { id: 'pl1', name: 'Principles', gaps: [10], after: 'every', every: 10, isDefault: true, createdAt: 1, updatedAt: 2 };
const revising = toNote({ ...row, revise: JSON.stringify(startRevise('2026-12-19', { plan: 'pl1' })), revise_next: '2026-12-29' }, new Map([['pl1', plan]]));
ok(() => assert.deepEqual(revising.revise, { plan: 'pl1', step: 0, from: '2026-12-19', done: 0, skipped: 0, start: '2026-12-19', plan_name: 'Principles', text: 'Every 10 days', next_label: '1st revision' }));
ok(() => assert.equal(revising.revise_next, '2026-12-29'));
ok(() => assert.ok(!('revise' in revising.info) && !('revise_next' in revising.info)));
ok(() => assert.equal(toNote({ ...row, revise: null, revise_next: null }).revise, null));
ok(() => assert.deepEqual(toPlan(plan), { id: 'pl1', name: 'Principles', plan: { gaps: [10], after: 'every', every: 10, is_default: true, text: 'Every 10 days', created_at: 1, updated_at: 2 } }));
const parsedRev = parseSync({ notes: [revising], plans: [toPlan(plan)] });
ok(() => assert.ok(parsedRev.ok && parsedRev.value.notes[0].revise_next === '2026-12-29' && parsedRev.value.plans?.length === 1));
// A note not under revision keeps its old stamp; starting one changes it
ok(() => assert.equal(stampOf({ ...s, revise: null }), stampOf(s)));
ok(() => assert.notEqual(stampOf({ ...s, revise: '{"step":0}' }), stampOf(s)));

// Files go as rows with their words; a change in reading or highlights sends one again
const scan: Attachment = {
  id: 'f1', noteId: 'n1', kind: 'pdf', name: 'Rates.pdf', mime: 'application/pdf', ext: 'pdf', size: 52000, pages: 3,
  text: 'Nagpur rice rates', readState: 'done', createdAt: 5, marks: [{ page: 2, text: 'Gondia', note: 'higher', color: 'yellow' }],
};
const asFile = toFile(scan);
ok(() => assert.deepEqual(asFile.info, { ext: 'pdf', width: null, height: null, duration: null, pages: 3, highlights: [{ page: 2, text: 'Gondia', note: 'higher' }] }));
ok(() => assert.deepEqual([asFile.note_id, asFile.read_state, asFile.text], ['n1', 'done', 'Nagpur rice rates']));
const fparsed = parseSync({ files: [asFile], files_removed: ['old1', 'bad id!'] });
ok(() => assert.ok(fparsed.ok && fparsed.value.files?.[0].info.pages === 3 && fparsed.value.files_removed?.join() === 'old1'));
ok(() => assert.notEqual(fileStamp({ ...scan, readState: 'waiting', text: '' }), fileStamp(scan)));
ok(() => assert.notEqual(fileStamp({ ...scan, marks: [] }), fileStamp(scan)));
ok(() => assert.equal(fileStamp({ ...scan }), fileStamp(scan)));
// A book-length PDF's words: the server keeps what it can index
const book = toFile({ ...scan, text: 'x'.repeat(MAX_SERVER_WORDS + 50) });
ok(() => assert.equal(book.text.length, MAX_SERVER_WORDS));
const bigNote = toNote({ ...row, text: 'y'.repeat(MAX_SERVER_WORDS + 1) });
ok(() => assert.equal((bigNote.text as string).length, MAX_SERVER_WORDS));
// The server drops NULs (its database can't keep them) and cuts a file's words to what it indexes
const nul = parseSync({ files: [{ ...asFile, text: 'Inv\u0000oice ' + 'z'.repeat(MAX_SERVER_WORDS) }] });
ok(() => assert.ok(nul.ok && nul.value.files?.[0].text.startsWith('Invoice ') && nul.value.files?.[0].text.length === MAX_SERVER_WORDS));

console.log(`serverCopy: ${n} passed`);
