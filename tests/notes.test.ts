// Run: npx tsx tests/notes.test.ts   (uses Node's own SQLite, the same SQL the phone runs)
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { webAddress } from '../src/notes/editor/protocol';
import {
  contrastOnWhite,
  hexToHsv,
  hsvToHex,
  readableTint,
  SWATCHES,
  wheelPick,
  wheelSpot,
} from '../src/notes/colors';
import {
  displayTitle,
  depthOf,
  favouriteFolders,
  folderAndInside,
  folderPath,
  folderTree,
  headerDate,
  previewOf,
  rowDate,
  sectionsOf,
} from '../src/notes/model';
import {
  createFolder,
  createNote,
  daysLeft,
  deleteFolder,
  exportAll,
  folderCounts,
  getNote,
  importAll,
  INBOX_ID,
  isEmptyDraft,
  listDeleted,
  listFolders,
  listNotes,
  listPinnedHome,
  migrate,
  moveNotes,
  purgeExpired,
  recoverNotes,
  saveNote,
  listTagged,
  listTags,
  addAttachment,
  attachmentIdsIn,
  purgeNotes,
  exportAll,
  extraOf,
  getAttachment,
  getLinkPreview,
  getWebHighlight,
  listWebHighlights,
  putWebHighlight,
  removeWebHighlight,
  setWebHighlightColor,
  setWebHighlightNote,
  ensureTemplates,
  listTemplates,
  backlinksOf,
  noteLinkInfo,
  setSectionId,
  recentNotes,
  TEMPLATES_ID,
  trashNotes,
  notesWithLink,
  putLinkPreview,
  HIT_END,
  importAll,
  isEmptyDraft,
  listAttachments,
  removeAttachments,
  updateAttachment,
  HIT_START,
  moveNotes,
  pinNotes,
  saveNote,
  searchAll,
  searchNotes,
  setFavourite,
  tagsOf,
  trashNotes,
  undoDeleteFolder,
  updateFolder,
  type NoteItem,
  type SqlDb,
  type SqlParam,
} from '../src/notes/sql';

function nodeDb(): SqlDb {
  const db = new DatabaseSync(':memory:');
  return {
    exec: async (sql) => {
      db.exec(sql);
    },
    run: async (sql, params: SqlParam[] = []) => {
      db.prepare(sql).run(...params);
    },
    all: async <T>(sql: string, params: SqlParam[] = []) => db.prepare(sql).all(...params) as T[],
    get: async <T>(sql: string, params: SqlParam[] = []) => (db.prepare(sql).get(...params) as T | undefined) ?? null,
    tx: async (fn) => {
      db.exec('BEGIN');
      try {
        const out = await fn();
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
}

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 8, 13, 20).getTime(); // Tue 8 Dec 2026, 1:20 PM
const draft = (title: string, text = '', extra: Partial<{ html: string; checks: number; checked: number }> = {}) => ({
  title,
  text,
  html: extra.html ?? `<p>${text}</p>`,
  checks: extra.checks ?? 0,
  checked: extra.checked ?? 0,
});

async function main() {
  await test('a new database has Inbox, and migrating twice is harmless', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await migrate(db, NOW);
    const folders = await listFolders(db);
    assert.equal(folders.length, 1);
    assert.equal(folders[0].id, INBOX_ID);
    assert.equal(folders[0].kind, 'inbox');
    assert.equal(folders[0].favourite, true);
  });

  await test('notes save, list newest edit first, and only change their edit time when text changed', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createNote(db, { id: 'a', folderId: INBOX_ID, font: 'sans', ...draft('First', 'one') }, NOW - 3000);
    await createNote(db, { id: 'b', folderId: INBOX_ID, font: 'serif', ...draft('Second', 'two') }, NOW - 2000);
    assert.deepEqual(
      (await listNotes(db, [INBOX_ID])).map((n) => n.id),
      ['b', 'a']
    );
    assert.equal(await saveNote(db, 'a', draft('First', 'one'), NOW), false, 'same text: no change');
    assert.equal(await saveNote(db, 'a', draft('First', 'one more'), NOW), true);
    assert.deepEqual(
      (await listNotes(db, [INBOX_ID])).map((n) => n.id),
      ['a', 'b']
    );
    const a = await getNote(db, 'a');
    assert.equal(a?.text, 'one more');
    assert.equal(a?.updatedAt, NOW);
    // Folding a heading is kept but is not an edit.
    await saveNote(db, 'b', { ...draft('Second', 'two'), html: '<h2>H</h2><p>two</p>' }, NOW + 5);
    const folded = '<h2 data-collapsed="true">H</h2><p>two</p>';
    assert.equal(await saveNote(db, 'b', { ...draft('Second', 'two'), html: folded }, NOW + 9), false);
    const b = await getNote(db, 'b');
    assert.equal(b?.html, folded);
    assert.equal(b?.updatedAt, NOW + 5);
    assert.equal((await getNote(db, 'b'))?.font, 'serif');
    // Neither is the empty line added after a photo at the end, nor showing a photo as a card.
    await saveNote(db, 'b', { ...draft('Second', 'two'), html: '<p>two</p><div data-att="p1" data-kind="photo"></div>' }, NOW + 20);
    const lined = '<p>two</p><div data-att="p1" data-kind="photo" data-display="card"></div><p></p>';
    assert.equal(await saveNote(db, 'b', { ...draft('Second', 'two'), html: lined }, NOW + 30), false);
    assert.equal((await getNote(db, 'b'))?.html, lined);
    assert.equal((await getNote(db, 'b'))?.updatedAt, NOW + 20);
  });

  await test('tags are the #words with a letter in them', () => {
    assert.equal(tagsOf('Read #Habits and #habits, not #1 or a#b'), 'habits');
    assert.equal(tagsOf('#gita-notes #law_2026\n#ध्यान'), 'gita-notes law_2026 ध्यान');
    assert.equal(tagsOf('no tags here'), '');
  });

  await test('the search index follows edits (words, word starts, tags)', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createNote(db, { id: 'h', folderId: INBOX_ID, font: 'sans', ...draft('Discipline', 'Mostly a habit #philosophy') }, NOW);
    const find = (q: string) =>
      db.all<{ id: string }>('SELECT n.id FROM notes_fts f JOIN notes n ON n.seq = f.rowid WHERE notes_fts MATCH ?', [q]);
    assert.deepEqual((await find('hab*')).map((r) => r.id), ['h']);
    assert.deepEqual((await find('tags:philosophy')).map((r) => r.id), ['h']);
    await saveNote(db, 'h', draft('Discipline', 'All about routines'), NOW + 1);
    assert.deepEqual(await find('hab*'), []);
    assert.deepEqual((await find('routine*')).map((r) => r.id), ['h']);
  });

  await test('folders: counts, moving notes, pins on home', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    const work = await createFolder(db, '  Work  ', null, 'f1', { now: NOW });
    assert.equal(work.name, 'Work');
    await createNote(db, { id: 'n1', folderId: INBOX_ID, font: 'sans', ...draft('One') }, NOW);
    await createNote(db, { id: 'n2', folderId: INBOX_ID, font: 'sans', ...draft('Two') }, NOW);
    await moveNotes(db, ['n2'], 'f1');
    assert.deepEqual(await folderCounts(db), { [INBOX_ID]: 1, f1: 1 });
    await pinNotes(db, ['n2'], 'home', true);
    assert.deepEqual((await listPinnedHome(db)).map((n) => n.id), ['n2']);
  });

  await test('organise: pins in a folder and on Notes home, several at once', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    for (const id of ['a', 'b', 'c']) await createNote(db, { id, folderId: INBOX_ID, font: 'sans', ...draft(id) }, NOW);
    await pinNotes(db, ['a', 'b'], INBOX_ID, true);
    await pinNotes(db, ['b'], 'home', true);
    const notes = await listNotes(db, [INBOX_ID]);
    const pinned = (id: string) => notes.find((n) => n.id === id)!.pinnedIn.includes(INBOX_ID);
    assert.deepEqual([pinned('a'), pinned('b'), pinned('c')], [true, true, false]);
    assert.deepEqual((await listPinnedHome(db)).map((n) => n.id), ['b']);
    await pinNotes(db, ['a', 'b'], INBOX_ID, false);
    assert.ok((await listNotes(db, [INBOX_ID])).every((n) => n.pinnedIn.length === 0));
    await pinNotes(db, [], 'home', false);
    assert.deepEqual((await listPinnedHome(db)).map((n) => n.id), ['b']);
  });

  await test('organise: a note in a subfolder pins in its folder and the ones above; moving drops pins that no longer apply', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createFolder(db, 'Philosophy', null, 'phil', { now: NOW });
    await createFolder(db, 'Stoicism', 'phil', 'stoic', { now: NOW });
    await createFolder(db, 'Mill', null, 'mill', { now: NOW });
    await createNote(db, { id: 'm', folderId: 'stoic', font: 'sans', ...draft('m') }, NOW);
    await pinNotes(db, ['m'], 'phil', true);
    await pinNotes(db, ['m'], 'stoic', true);
    await pinNotes(db, ['m'], 'mill', true); // not where it lives: ignored
    const pins = async () => (await listNotes(db, ['phil', 'stoic', 'mill']))[0]?.pinnedIn.sort() ?? [];
    assert.deepEqual(await pins(), ['phil', 'stoic']);
    await pinNotes(db, ['m'], 'stoic', false);
    assert.deepEqual(await pins(), ['phil']);
    await pinNotes(db, ['m'], 'stoic', true);
    await moveNotes(db, ['m'], 'phil');
    assert.deepEqual(await pins(), ['phil']);
    await moveNotes(db, ['m'], 'mill');
    assert.deepEqual(await pins(), []);
  });

  await test('organise: pins made before Update 22 carry over', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createNote(db, { id: 'old', folderId: INBOX_ID, font: 'sans', ...draft('old') }, NOW);
    await db.exec('DROP TABLE note_pins');
    await db.run('UPDATE notes SET pin_folder = 1');
    await db.exec('PRAGMA user_version = 1');
    await migrate(db, NOW);
    assert.deepEqual((await listNotes(db, [INBOX_ID]))[0].pinnedIn, [INBOX_ID]);
  });

  await test('search: word starts in notes, folder and tag names; deleted notes left out', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createFolder(db, 'Habit lab', null, 'hl', { now: NOW });
    const note = (id: string, title: string, text: string) =>
      createNote(db, { id, folderId: INBOX_ID, font: 'sans', title, html: '', text, checks: 0, checked: 0 }, NOW);
    await note('n1', 'Morning plan', 'Walk at six #habits');
    await note('n2', 'Broker call', 'Paddy rates for the mill');
    await note('n3', 'Old', 'habitual stuff');
    await trashNotes(db, ['n3'], NOW);
    const found = await searchAll(db, 'hab');
    assert.deepEqual(found.notes.map((n) => n.id), ['n1']);
    assert.deepEqual(found.folders.map((f) => f.id), ['hl']);
    assert.deepEqual(found.tags, ['habits']);
    assert.deepEqual((await searchAll(db, 'paddy MILL')).notes.map((n) => n.id), ['n2']);
    assert.deepEqual((await searchAll(db, '   ')).notes, []);
  });

  await test('search: notes on highlights are found; filters narrow; best match first', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createFolder(db, 'Philosophy', null, 'phil', { now: NOW });
    await createFolder(db, 'Stoicism', 'phil', 'stoic', { now: NOW });
    const note = (id: string, folderId: string, title: string, html: string, text: string, at: number) =>
      createNote(db, { id, folderId, font: 'sans', title, html, text, checks: 0, checked: 0 }, at);
    await note('a', 'stoic', 'Mornings', '<p>Get up <mark class="hl" data-hl="h1" data-color="green" data-note="Ask Ravi &amp; Meera">early</mark></p>', 'Get up early', NOW - 3 * DAY);
    await note('b', 'phil', 'Discipline', '<p>habit <a href="https://x.com">x</a></p>', 'habit x #habits', NOW - DAY);
    await note('c', INBOX_ID, 'Groceries', '<p>rice</p>', 'rice, dal', NOW);
    await db.run("UPDATE notes SET checks = 2 WHERE id = 'c'");
    const ids = async (o: Parameters<typeof searchNotes>[1]) => (await searchNotes(db, o)).map((h) => h.id);
    assert.deepEqual(await ids({ query: 'meera' }), ['a']);
    assert.deepEqual(await ids({ query: '', folderIds: ['phil', 'stoic'] }), ['b', 'a']);
    assert.deepEqual(await ids({ query: '', editedFrom: NOW - 2 * DAY }), ['c', 'b']);
    assert.deepEqual(await ids({ query: '', has: ['highlight'] }), ['a']);
    assert.deepEqual(await ids({ query: '', has: ['link'] }), ['b']);
    assert.deepEqual(await ids({ query: '', has: ['checklist'] }), ['c']);
    assert.deepEqual(await ids({ query: '', has: ['linked'], linkedIds: ['c'] }), ['c']);
    assert.deepEqual(await ids({ query: '', has: ['linked'] }), []);
    assert.deepEqual(await ids({ query: '', tags: ['#habits'] }), ['b']);
    assert.deepEqual(await ids({ query: '', sort: 'oldest' }), ['a', 'b', 'c']);
    // The matched words are marked in the snippet.
    const [hit] = await searchNotes(db, { query: 'dal' });
    assert.equal(hit.id, 'c');
    assert.ok(hit.snippet?.includes(`${HIT_START}dal${HIT_END}`), hit.snippet ?? 'no snippet');
    // A title match ranks above a match deep in the text.
    await note('d', INBOX_ID, 'Rice prices', '<p>x</p>', 'x', NOW - 5 * DAY);
    assert.equal((await ids({ query: 'rice' }))[0], 'd');
    // Recolouring a highlight is not an edit; writing a note on it is.
    const html = '<p>Get up <mark class="hl" data-hl="h1" data-color="pink" data-note="Ask Ravi &amp; Meera">early</mark></p>';
    assert.equal(await saveNote(db, 'a', { title: 'Mornings', html, text: 'Get up early', checks: 0, checked: 0 }, NOW + DAY), false);
    const noted = html.replace('Ask Ravi &amp; Meera', 'call Sunil');
    assert.equal(await saveNote(db, 'a', { title: 'Mornings', html: noted, text: 'Get up early', checks: 0, checked: 0 }, NOW + DAY), true);
    assert.deepEqual(await ids({ query: 'sunil' }), ['a']);
    assert.deepEqual(await ids({ query: 'meera' }), []);
  });

  await test('search: a database from before notes on highlights gets the new index', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createNote(db, { id: 'old', folderId: INBOX_ID, font: 'sans', title: 'T', html: '<p>a <mark data-hl="x" data-note="saffron">b</mark></p>', text: 'a b', checks: 0, checked: 0 }, NOW);
    // Back to how version 2 looked: no extra column in the index, none filled.
    for (const t of ['notes_fts_insert', 'notes_fts_delete', 'notes_fts_update']) await db.exec(`DROP TRIGGER IF EXISTS ${t}`);
    await db.exec('DROP TABLE notes_fts');
    await db.exec("UPDATE notes SET extra = ''");
    await db.exec('PRAGMA user_version = 2');
    await migrate(db, NOW);
    assert.deepEqual((await searchNotes(db, { query: 'saffron' })).map((h) => h.id), ['old']);
    assert.equal(extraOf('<mark data-note="a &quot;b&quot;"></mark><mark data-note="c"></mark>'), 'a "b"\nc');
  });

  await test('attachments: kept with notes, found by name and read words, filtered by kind', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    const html = '<p>Bill</p><div data-att="p1" data-kind="pdf"></div><div data-att="v1" data-kind="voice"></div>';
    await createNote(db, { id: 'n', folderId: INBOX_ID, font: 'sans', title: 'Power', html, text: 'Bill', checks: 0, checked: 0 }, NOW);
    await createNote(db, { id: 'm', folderId: INBOX_ID, font: 'sans', title: 'Other', html: '<p>x</p>', text: 'x', checks: 0, checked: 0 }, NOW);
    const base = { mime: '', size: 10, text: '', readState: '' as const, createdAt: NOW };
    await addAttachment(db, { ...base, id: 'p1', noteId: 'n', kind: 'pdf', name: 'MSEB bill.pdf', ext: 'pdf', mime: 'application/pdf', pages: 2, readState: 'waiting' });
    await addAttachment(db, { ...base, id: 'v1', noteId: 'n', kind: 'voice', name: 'Voice note', ext: 'm4a', duration: 42000 });
    // A photo row that the note no longer shows (deleted from the note) doesn't count.
    await addAttachment(db, { ...base, id: 'g1', noteId: 'm', kind: 'photo', name: 'IMG_1.jpg', ext: 'jpg' });
    const ids = async (o: Parameters<typeof searchNotes>[1]) => (await searchNotes(db, o)).map((h) => h.id);
    assert.deepEqual(await ids({ query: 'mseb' }), ['n']);
    await updateAttachment(db, 'p1', { text: 'Maharashtra State Electricity units 342', readState: 'done' });
    assert.deepEqual(await ids({ query: 'electricity' }), ['n']);
    assert.deepEqual(await ids({ query: '', has: ['pdf'] }), ['n']);
    assert.deepEqual(await ids({ query: '', has: ['voice'] }), ['n']);
    assert.deepEqual(await ids({ query: '', has: ['photo'] }), []);
    assert.deepEqual(attachmentIdsIn(html), ['p1', 'v1']);
    assert.equal((await getAttachment(db, 'v1'))?.duration, 42000);
    assert.deepEqual((await listAttachments(db, 'n')).map((a) => a.id), ['p1', 'v1']);
    // Saving the note again keeps the attachment words in its search words.
    await saveNote(db, 'n', { title: 'Power', html: html.replace('Bill', 'Bill paid'), text: 'Bill paid', checks: 0, checked: 0 }, NOW + DAY);
    assert.deepEqual(await ids({ query: 'electricity' }), ['n']);
    // Backups carry them.
    const backup = await exportAll(db);
    assert.equal(backup.attachments?.length, 3);
    const db2 = nodeDb();
    await migrate(db2, NOW);
    await importAll(db2, backup);
    assert.deepEqual((await searchNotes(db2, { query: 'electricity' })).map((h) => h.id), ['n']);
    await removeAttachments(db, ['p1']);
    assert.deepEqual(await ids({ query: 'electricity' }), []);
    // A note with only a photo isn't empty.
    assert.equal(isEmptyDraft({ title: '', text: '', checks: 0, html: '<div data-att="x"></div>' }), false);
    assert.equal(isEmptyDraft({ title: '', text: '', checks: 0, html: '<p></p>' }), true);
    // Erasing a note for good takes its attachments with it.
    await purgeNotes(db, ['m'], NOW + DAY);
    assert.equal(await getAttachment(db, 'g1'), null);
    assert.deepEqual((await listAttachments(db, 'n')).map((a) => a.id), ['v1']);
  });

  await test('PDF highlights: searched, counted for Has highlight, kept in backups; scan words size kept', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    const html = '<p>Reading</p><div data-att="b1" data-kind="pdf"></div>';
    await createNote(db, { id: 'r', folderId: INBOX_ID, font: 'sans', title: 'Book', html, text: 'Reading', checks: 0, checked: 0 }, NOW);
    await createNote(db, { id: 'q', folderId: INBOX_ID, font: 'sans', title: 'Other', html: '<p>y</p>', text: 'y', checks: 0, checked: 0 }, NOW);
    const base = { mime: 'application/pdf', size: 10, text: '', readState: '' as const, createdAt: NOW, ext: 'pdf', kind: 'pdf' as const };
    await addAttachment(db, { ...base, id: 'b1', noteId: 'r', name: 'Seneca.pdf', pages: 3 });
    // A PDF the note no longer shows doesn't make it a note with highlights.
    await addAttachment(db, { ...base, id: 'b2', noteId: 'q', name: 'Old.pdf', marks: [{ page: 1, text: 'gone', note: '', color: 'yellow' }] });
    const ids = async (o: Parameters<typeof searchNotes>[1]) => (await searchNotes(db, o)).map((h) => h.id);
    assert.deepEqual(await ids({ query: '', has: ['highlight'] }), []);
    await updateAttachment(db, 'b1', { marks: [{ page: 2, text: 'discipline be learned', note: 'Stoic habit', color: 'green' }] });
    assert.deepEqual(await ids({ query: 'stoic' }), ['r']);
    assert.deepEqual(await ids({ query: 'discipline' }), ['r']);
    assert.deepEqual(await ids({ query: '', has: ['highlight'] }), ['r']);
    assert.equal((await getAttachment(db, 'b1'))?.marks?.[0]?.color, 'green');
    assert.equal((await getAttachment(db, 'b1'))?.wordsAdded, null);
    await updateAttachment(db, 'b1', { wordsAdded: 5120 });
    assert.equal((await getAttachment(db, 'b1'))?.wordsAdded, 5120);
    const backup = await exportAll(db);
    const db2 = nodeDb();
    await migrate(db2, NOW);
    await importAll(db2, backup);
    assert.deepEqual((await searchNotes(db2, { query: 'stoic' })).map((h) => h.id), ['r']);
    assert.equal((await getAttachment(db2, 'b1'))?.wordsAdded, 5120);
    // Removing the last highlight: no longer a note with highlights.
    await updateAttachment(db, 'b1', { marks: [] });
    assert.deepEqual(await ids({ query: '', has: ['highlight'] }), []);
    assert.deepEqual(await ids({ query: 'stoic' }), []);
  });

  await test('a note row shows its first photo, else a PDF, voice note or file it still shows', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    const base = { mime: '', size: 1, text: '', readState: '' as const, createdAt: NOW };
    const html = '<p>x</p><div data-att="f1"></div><div data-att="ph1"></div>';
    await createNote(db, { id: 't', folderId: INBOX_ID, font: 'sans', title: 'T', html, text: 'x', checks: 0, checked: 0 }, NOW);
    await addAttachment(db, { ...base, id: 'f1', noteId: 't', kind: 'pdf', name: 'a.pdf', ext: 'pdf' });
    await addAttachment(db, { ...base, id: 'ph1', noteId: 't', kind: 'photo', name: 'p', ext: 'jpg', createdAt: NOW + 1 });
    const row = async () => (await listNotes(db, [INBOX_ID])).find((n) => n.id === 't')?.thumb;
    assert.deepEqual(await row(), { id: 'ph1', kind: 'photo', ext: 'jpg' });
    // The photo taken out of the note: the PDF shows.
    await saveNote(db, 't', { title: 'T', html: '<p>x</p><div data-att="f1"></div>', text: 'x y', checks: 0, checked: 0 }, NOW + 5);
    assert.deepEqual(await row(), { id: 'f1', kind: 'pdf', ext: 'pdf' });
    await saveNote(db, 't', { title: 'T', html: '<p>x</p>', text: 'x y z', checks: 0, checked: 0 }, NOW + 6);
    assert.equal(await row(), null);
    // Search rows get it too.
    await saveNote(db, 't', { title: 'T', html, text: 'findme', checks: 0, checked: 0 }, NOW + 7);
    const hit = (await searchNotes(db, { query: 'findme' }))[0];
    assert.equal(hit?.thumb?.id, 'ph1');
  });

  await test('database version 4 → 5 adds the PDF columns and keeps attachments', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createNote(db, { id: 'n', folderId: INBOX_ID, font: 'sans', title: 'T', html: '<div data-att="a1"></div>', text: '', checks: 0, checked: 0 }, NOW);
    await db.exec("INSERT INTO attachments (id, note_id, kind, name, created_at) VALUES ('a1', 'n', 'pdf', 'Scan.pdf', 1)");
    await db.exec('ALTER TABLE attachments DROP COLUMN marks');
    await db.exec('ALTER TABLE attachments DROP COLUMN words_added');
    await db.exec('PRAGMA user_version = 4');
    await migrate(db, NOW);
    const a = await getAttachment(db, 'a1');
    assert.equal(a?.name, 'Scan.pdf');
    assert.deepEqual(a?.marks, []);
    assert.equal(a?.wordsAdded, null);
  });

  await test('organise: favourite folders keep the order they were added in; Inbox is never one', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    for (const id of ['x', 'y', 'z']) await createFolder(db, id.toUpperCase(), null, id, { now: NOW });
    await setFavourite(db, 'y', true, NOW);
    await setFavourite(db, 'x', true, NOW);
    await setFavourite(db, 'y', true, NOW);
    await setFavourite(db, INBOX_ID, true, NOW);
    const favs = favouriteFolders(await listFolders(db));
    assert.deepEqual(favs.map((f) => f.id), ['y', 'x']);
    await setFavourite(db, 'y', false, NOW);
    await setFavourite(db, 'z', true, NOW);
    assert.deepEqual(favouriteFolders(await listFolders(db)).map((f) => f.id), ['x', 'z']);
  });

  await test('organise: tags list and notes with a tag (whole tags only, deleted notes left out)', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    const note = (id: string, text: string) =>
      createNote(db, { id, folderId: INBOX_ID, font: 'sans', title: '', html: '', text, checks: 0, checked: 0 }, NOW);
    await note('n1', 'Read #Habits today #work');
    await note('n2', 'More #habits and #habit_loop');
    await note('n3', 'Nothing here');
    await note('n4', 'Old #archive');
    await trashNotes(db, ['n4'], NOW);
    assert.deepEqual(await listTags(db), ['habit_loop', 'habits', 'work']);
    assert.deepEqual((await listTagged(db, '#habits')).map((n) => n.id).sort(), ['n1', 'n2']);
    assert.deepEqual((await listTagged(db, 'habit')).map((n) => n.id), []);
    assert.deepEqual((await listTagged(db, 'habit_loop')).map((n) => n.id), ['n2']);
    assert.deepEqual(await listTagged(db, 'archive'), []);
  });

  await test('Recently deleted: trash, recover (to Inbox if the folder is gone), erase after 30 days', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createFolder(db, 'Lists', null, 'lists', { now: NOW });
    await createNote(db, { id: 'x', folderId: 'lists', font: 'sans', ...draft('Groceries') }, NOW);
    await createNote(db, { id: 'y', folderId: INBOX_ID, font: 'sans', ...draft('Old') }, NOW);
    await trashNotes(db, ['x'], NOW);
    await trashNotes(db, ['y'], NOW - 31 * DAY);
    assert.deepEqual((await listNotes(db, ['lists'])).map((n) => n.id), []);
    assert.deepEqual((await listDeleted(db)).map((n) => n.id), ['x', 'y']);
    assert.equal(await purgeExpired(db, NOW), 1);
    assert.deepEqual((await listDeleted(db)).map((n) => n.id), ['x']);
    const tomb = await db.get<{ id: string }>('SELECT id FROM tombstones WHERE id = ?', ['y']);
    assert.equal(tomb?.id, 'y');
    await db.run('UPDATE folders SET deleted_at = ? WHERE id = ?', [NOW, 'lists']);
    assert.deepEqual(await recoverNotes(db, ['x']), { x: INBOX_ID });
    assert.deepEqual((await listNotes(db, [INBOX_ID])).map((n) => n.id), ['x']);
    assert.equal(daysLeft(NOW, NOW), 30);
    assert.equal(daysLeft(NOW - 27.5 * DAY, NOW), 3);
    assert.equal(daysLeft(NOW - 40 * DAY, NOW), 1);
  });

  await test('backups: import keeps newer notes here and adds the rest', async () => {
    const a = nodeDb();
    await migrate(a, NOW);
    await createFolder(a, 'Work', null, 'w', { now: NOW });
    await createNote(a, { id: 'k', folderId: 'w', font: 'mono', ...draft('Keep', 'from backup') }, NOW - 5000);
    await createNote(a, { id: 'z', folderId: 'w', font: 'sans', ...draft('Only in backup') }, NOW - 5000);
    const backup = await exportAll(a);
    assert.equal(backup.notes.length, 2);

    const b = nodeDb();
    await migrate(b, NOW);
    await createNote(b, { id: 'k', folderId: INBOX_ID, font: 'sans', ...draft('Keep', 'edited here later') }, NOW);
    assert.equal(await importAll(b, backup), 1);
    assert.equal((await getNote(b, 'k'))?.text, 'edited here later');
    const z = await getNote(b, 'z');
    assert.equal(z?.folderId, 'w');
    assert.equal((await listFolders(b)).length, 2);
  });

  await test('deleting a folder takes its subfolders and sends their notes to Recently deleted; undo brings all back', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createFolder(db, 'Philosophy', null, 'p', { now: NOW });
    await createFolder(db, 'Stoicism', 'p', 's', { now: NOW });
    await createFolder(db, 'Work', null, 'w', { now: NOW });
    await createNote(db, { id: 'n1', folderId: 'p', font: 'sans', ...draft('A') }, NOW);
    await createNote(db, { id: 'n2', folderId: 's', font: 'sans', ...draft('B') }, NOW);
    await createNote(db, { id: 'n3', folderId: 'w', font: 'sans', ...draft('C') }, NOW);
    await createNote(db, { id: 'old', folderId: 's', font: 'sans', ...draft('D') }, NOW);
    await trashNotes(db, ['old'], NOW - DAY);
    const done = await deleteFolder(db, 'p', NOW);
    assert.deepEqual(done.folders.sort(), ['p', 's']);
    assert.deepEqual(done.notes.sort(), ['n1', 'n2']);
    assert.deepEqual((await listFolders(db)).map((f) => f.id).sort(), [INBOX_ID, 'w']);
    assert.deepEqual((await listDeleted(db)).map((n) => n.id).sort(), ['n1', 'n2', 'old']);
    assert.equal((await deleteFolder(db, INBOX_ID, NOW)).folders.length, 0, 'Inbox stays');
    await undoDeleteFolder(db, done);
    assert.deepEqual((await listFolders(db)).map((f) => f.id).sort(), [INBOX_ID, 'p', 's', 'w']);
    assert.deepEqual((await listDeleted(db)).map((n) => n.id), ['old'], 'a note deleted before stays deleted');
  });

  await test('empty notes are recognised (they are never kept)', () => {
    assert.equal(isEmptyDraft({ title: '  ', text: '\n', checks: 0 }), true);
    assert.equal(isEmptyDraft({ title: '', text: '', checks: 1 }), false);
    assert.equal(isEmptyDraft({ title: 'x', text: '', checks: 0 }), false);
  });

  await test('titles and previews fall back to the first lines of text', () => {
    assert.equal(displayTitle({ title: 'Plan', text: 'a\nb' }), 'Plan');
    assert.equal(displayTitle({ title: '', text: '\n  Call bank \nthen shop' }), 'Call bank');
    assert.equal(previewOf({ title: '', text: 'Call bank\nthen shop\nand gym' }), 'then shop and gym');
    assert.equal(previewOf({ title: 'Plan', text: 'Call bank' }), 'Call bank');
    assert.equal(displayTitle({ title: '', text: '' }), 'New note');
  });

  await test('dates in rows, at the top of a note, and as section names', () => {
    const now = new Date(NOW);
    assert.equal(rowDate(new Date(2026, 11, 8, 9, 5).getTime(), now), '9:05 AM');
    assert.equal(rowDate(new Date(2026, 11, 7, 23, 0).getTime(), now), 'Yesterday');
    assert.equal(rowDate(new Date(2026, 11, 3, 10, 0).getTime(), now), 'Thursday');
    assert.equal(rowDate(new Date(2026, 10, 30, 10, 0).getTime(), now), '30 Nov');
    assert.equal(rowDate(new Date(2025, 10, 30, 10, 0).getTime(), now), '30 Nov 2025');
    assert.equal(headerDate(new Date(2026, 11, 4, 17, 53).getTime()), '4 December 2026 at 5:53 PM');

    const n = (id: string, at: Date, pin = false): NoteItem => ({
      id,
      folderId: INBOX_ID,
      title: id,
      text: '',
      font: 'sans',
      tags: '',
      checks: 0,
      checked: 0,
      pinnedIn: pin ? [INBOX_ID] : [],
      pinHome: false,
      createdAt: at.getTime(),
      updatedAt: at.getTime(),
      deletedAt: null,
    });
    const notes = [
      n('today', new Date(2026, 11, 8, 9)),
      n('pinned', new Date(2026, 11, 8, 8), true),
      n('yday', new Date(2026, 11, 7, 9)),
      n('thu', new Date(2026, 11, 3, 9)),
      n('nov20', new Date(2026, 10, 20, 9)),
      n('oct', new Date(2026, 9, 2, 9)),
      n('old', new Date(2025, 4, 2, 9)),
    ];
    const folder = sectionsOf(notes, { now, pinned: (x) => x.pinnedIn.length > 0 });
    assert.deepEqual(
      folder.map((s) => `${s.title}:${s.notes.map((x) => x.id).join(',')}`),
      ['Pinned:pinned', 'Today:today', 'Yesterday:yday', 'Previous 7 days:thu', 'Previous 30 days:nov20', 'October:oct', '2025:old']
    );
    const inbox = sectionsOf(notes, { now, byDay: true });
    assert.deepEqual(
      inbox.map((s) => s.title),
      ['Today', 'Yesterday', 'Thursday', 'Previous 30 days', 'October', '2025']
    );
  });

  await test('folder tree: Inbox first, then A–Z with subfolders under their parents', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await createFolder(db, 'philosophy', null, 'p', { now: NOW });
    await createFolder(db, 'Stoicism', 'p', 's', { now: NOW });
    await createFolder(db, 'Indian philosophy', 'p', 'i', { now: NOW });
    await createFolder(db, 'Learning', null, 'l', { now: NOW });
    await createFolder(db, 'Letters', 's', 'deep', { now: NOW });
    const folders = await listFolders(db);
    assert.deepEqual(
      folderTree(folders).map((l) => `${'-'.repeat(l.depth)}${l.folder.name}`),
      ['Inbox', 'Learning', 'philosophy', '-Indian philosophy', '-Stoicism', '--Letters']
    );
    assert.equal(folderPath(folders, 'deep'), 'philosophy › Stoicism › Letters');
    assert.equal(depthOf(folders, 'deep'), 3);
    assert.deepEqual(folderAndInside(folders, 'p').sort(), ['deep', 'i', 'p', 's']);
  });

  await test('folder colours: picked or in turn, changed later; Inbox keeps its own', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    const picked = await createFolder(db, 'Work', null, 'w', { now: NOW, color: '#12ab9c' });
    assert.equal(picked.color, '#12AB9C');
    const auto = await createFolder(db, 'Home', null, 'h', { now: NOW, color: 'not a colour' });
    assert.match(auto.color, /^#[0-9A-F]{6}$/);
    await updateFolder(db, 'w', { color: '#3f80ff' }, NOW + 1);
    await updateFolder(db, 'h', { name: '  Family  ' }, NOW + 1);
    await updateFolder(db, INBOX_ID, { name: 'Mine', color: '#000000' }, NOW + 1);
    const byId = Object.fromEntries((await listFolders(db)).map((f) => [f.id, f]));
    assert.equal(byId.w.color, '#3F80FF');
    assert.equal(byId.w.name, 'Work');
    assert.equal(byId.h.name, 'Family');
    assert.equal(byId.h.color, auto.color);
    assert.equal(byId[INBOX_ID].name, 'Inbox');
    assert.equal(byId[INBOX_ID].color, '#FFC93D');
  });

  await test('colour wheel maths: there and back, and pale picks still show on white', async () => {
    for (const hex of [...SWATCHES, '#FFFFFF', '#000000', '#7F3FBF']) {
      assert.equal(hsvToHex(hexToHsv(hex)), hex.toUpperCase());
    }
    assert.equal(hsvToHex({ h: 0, s: 1, v: 1 }), '#FF0000');
    assert.equal(hsvToHex({ h: 120, s: 1, v: 1 }), '#00FF00');
    assert.equal(hsvToHex({ h: 240, s: 1, v: 0.5 }), '#000080');
    // Red on the right, going round counter-clockwise; white in the middle.
    const r = 100;
    assert.deepEqual(wheelPick(200, 100, r), { h: 0, s: 1 });
    assert.equal(Math.round(wheelPick(100, 0, r).h), 90);
    assert.equal(wheelPick(100, 100, r).s, 0);
    assert.equal(wheelPick(400, 100, r).s, 1);
    const spot = wheelSpot(215, 0.6, r);
    const back = wheelPick(spot.x, spot.y, r);
    assert.ok(Math.abs(back.h - 215) < 1e-9 && Math.abs(back.s - 0.6) < 1e-9);
    assert.equal(readableTint('#3F80FF'), '#3F80FF');
    for (const pale of ['#FFFFFF', '#FFF7C2', '#E8F7FF']) assert.ok(contrastOnWhite(readableTint(pale)) >= 2);
  });

  await test('link boxes: their pages’ titles are found by search; the note isn’t edited when a preview comes', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    const box = '<div class="lb" data-link-box="" data-url="https://www.amazon.in/dp/B0C1?tag=a&amp;ref=b"></div>';
    await createNote(db, { id: 'L', folderId: INBOX_ID, font: 'sans', title: 'Rice for the shop', html: `<p>Compare:</p>${box}`, text: 'Compare:\namazon.in', checks: 0, checked: 0 }, NOW - 5000);
    await createNote(db, { id: 'M', folderId: INBOX_ID, font: 'sans', ...draft('Other', 'nothing here') }, NOW - 4000);
    assert.deepEqual(await notesWithLink(db, 'https://www.amazon.in/dp/B0C1?tag=a&ref=b'), ['L']);
    assert.equal(await getLinkPreview(db, 'https://www.amazon.in/dp/B0C1?tag=a&ref=b'), null);
    const ids = await putLinkPreview(db, {
      url: 'https://www.amazon.in/dp/B0C1?tag=a&ref=b',
      title: 'Aishwarya Premium Sona Masoori Rice',
      description: 'Aged raw rice, 10 kg',
      site: 'amazon.in',
      image: 'abc.jpg',
      ok: true,
      fetchedAt: NOW,
    });
    assert.deepEqual(ids, ['L']);
    assert.deepEqual((await searchNotes(db, { query: 'sona masoori' })).map((h) => h.id), ['L']);
    const n = await getNote(db, 'L');
    assert.equal(n?.updatedAt, NOW - 5000);
    const p = await getLinkPreview(db, 'https://www.amazon.in/dp/B0C1?tag=a&ref=b');
    assert.equal(p?.title, 'Aishwarya Premium Sona Masoori Rice');
    assert.equal(p?.ok, true);
  });

  await test('web highlights: kept by page (not its #part), recoloured, removed, and in backups', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    const h = { id: 'w1', url: 'https://agrowon.com/news/paddy#top', title: 'Paddy prices rise', quote: 'Common paddy touched ₹2,450', prefix: 'week. ', suffix: ' a quintal', color: 'yellow', note: '', createdAt: NOW };
    await putWebHighlight(db, h);
    await putWebHighlight(db, { ...h, id: 'w2', quote: 'Traders expect prices to hold', createdAt: NOW + 1 });
    const list = await listWebHighlights(db, 'https://agrowon.com/news/paddy');
    assert.deepEqual(list.map((x) => x.id), ['w1', 'w2']);
    assert.equal(list[0].url, 'https://agrowon.com/news/paddy');
    await setWebHighlightColor(db, 'w1', 'green');
    assert.equal((await getWebHighlight(db, 'w1'))?.color, 'green');
    await removeWebHighlight(db, 'w2');
    const backup = await exportAll(db);
    assert.deepEqual(backup.webHighlights?.map((x) => x.id), ['w1']);
    const other = nodeDb();
    await migrate(other, NOW);
    await importAll(other, backup);
    assert.equal((await getWebHighlight(other, 'w1'))?.quote, 'Common paddy touched ₹2,450');
  });

  await test('web highlights have notes (v8), in backups too', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await migrate(db, NOW);
    await putWebHighlight(db, {
      id: 'w1',
      url: 'https://agrowon.com/a#top',
      title: 'A',
      quote: 'Arrivals fell',
      prefix: '',
      suffix: '',
      color: 'blue',
      note: '',
      createdAt: NOW,
    });
    assert.equal((await getWebHighlight(db, 'w1'))?.note, '');
    await setWebHighlightNote(db, 'w1', '  ask Ramesh about Vidarbha  ');
    assert.equal((await getWebHighlight(db, 'w1'))?.note, 'ask Ramesh about Vidarbha');
    const backup = await exportAll(db);
    const other = nodeDb();
    await migrate(other, NOW);
    await importAll(other, backup);
    assert.equal((await getWebHighlight(other, 'w1'))?.note, 'ask Ramesh about Vidarbha');
  });

  await test('templates: a folder made once with four starters, at the bottom, kept out of search, tags and recent notes', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    assert.equal(await ensureTemplates(db, NOW), true);
    assert.equal(await ensureTemplates(db, NOW), false);
    assert.deepEqual(
      (await listTemplates(db)).map((t) => t.id),
      ['tpl-book', 'tpl-call', 'tpl-daily', 'tpl-meeting']
    );
    // In its folder, the newest first: Meeting on top.
    assert.deepEqual(
      (await listNotes(db, [TEMPLATES_ID])).map((n) => n.id),
      ['tpl-meeting', 'tpl-call', 'tpl-daily', 'tpl-book']
    );
    await createFolder(db, 'Zeta', null, 'fz', { now: NOW });
    await createFolder(db, 'Alpha', null, 'fa', { now: NOW });
    const tree = folderTree(await listFolders(db));
    assert.deepEqual(tree.map((l) => l.folder.id), [INBOX_ID, 'fa', 'fz', TEMPLATES_ID]);
    assert.equal(tree[3].folder.kind, 'templates');
    // A starter you delete doesn't come back.
    await trashNotes(db, ['tpl-book'], NOW);
    assert.equal(await ensureTemplates(db, NOW), false);
    assert.deepEqual((await listTemplates(db)).map((t) => t.id), ['tpl-call', 'tpl-daily', 'tpl-meeting']);
    // Notes find notes; templates are found in their folder.
    await createNote(db, { id: 'n1', folderId: INBOX_ID, font: 'sans', ...draft('Meeting with brokers', 'With: Ramesh #rates') }, NOW + 1);
    await createNote(db, { id: 't5', folderId: TEMPLATES_ID, font: 'sans', ...draft('Meeting plan', 'Agenda #weekly') }, NOW + 2);
    assert.deepEqual((await searchAll(db, 'meeting')).notes.map((n) => n.id), ['n1']);
    assert.deepEqual((await searchNotes(db, { query: 'meeting' })).map((h) => h.id), ['n1']);
    assert.deepEqual(
      (await searchNotes(db, { query: 'meeting', folderIds: [TEMPLATES_ID] })).map((h) => h.id).sort(),
      ['t5', 'tpl-meeting']
    );
    assert.deepEqual(await listTags(db), ['rates']);
    assert.deepEqual((await listTagged(db, 'weekly')).map((n) => n.id), []);
    assert.deepEqual((await recentNotes(db, 8)).map((n) => n.id), ['n1']);
    // A backup's Templates folder lands on the one already there.
    const backup = await exportAll(db);
    const other = nodeDb();
    await migrate(other, NOW);
    await ensureTemplates(other, NOW);
    await importAll(other, backup);
    assert.equal((await listFolders(other)).filter((f) => f.id === TEMPLATES_ID).length, 1);
    assert.ok((await listTemplates(other)).some((t) => t.id === 't5'));
  });

  await test('links between notes: names, parts, deleted notes, Linked from, part ids', async () => {
    const db = nodeDb();
    await migrate(db, NOW);
    await ensureTemplates(db, NOW);
    const chip = (id: string, words: string, sec?: string) =>
      `<span class="nl" data-note-link="${id}"${sec ? ` data-section="${sec}"` : ''}>${words}</span>`;
    const note = (id: string, folderId: string, title: string, html: string, text: string, at: number) =>
      createNote(db, { id, folderId, font: 'sans', title, html, text, checks: 0, checked: 0 }, at);
    await note('r', INBOX_ID, 'Rates', '<h2 data-sid="sD">Diesel</h2><p>92</p><h2>Rice</h2><p>40</p>', 'Diesel\n92\nRice\n40', NOW);
    await note('m', INBOX_ID, 'Meeting', `<p>Ramesh sends ${chip('r', 'Rates › Diesel', 'sD')} by Friday</p>`, 'Ramesh sends Rates › Diesel by Friday', NOW + 1);
    await note('o', INBOX_ID, '', `<p>see ${chip('r', 'Rates')}</p>`, 'see Rates', NOW + 2);
    await note('t', TEMPLATES_ID, 'Order', `<p>Check ${chip('r', 'Rates')}</p>`, 'Check Rates', NOW + 3);
    // What the chips show: the name now, the parts with link ids, and whether the note is there.
    assert.deepEqual(await noteLinkInfo(db, ['r', 'gone']), [
      { id: 'r', title: 'Rates', sections: { sD: 'Diesel' }, state: 'ok' },
      { id: 'gone', title: '', sections: {}, state: 'gone' },
    ]);
    assert.deepEqual(await noteLinkInfo(db, []), []);
    // Linked from: latest edited first, templates left out, each with the line its link is in.
    assert.deepEqual(await backlinksOf(db, 'r'), [
      { id: 'o', title: 'see Rates', line: 'see Rates' },
      { id: 'm', title: 'Meeting', line: 'Ramesh sends Rates › Diesel by Friday' },
    ]);
    assert.deepEqual(await backlinksOf(db, 'm'), []);
    await trashNotes(db, ['o'], NOW + 10);
    assert.deepEqual((await backlinksOf(db, 'r')).map((b) => b.id), ['m']);
    assert.equal((await noteLinkInfo(db, ['o']))[0].state, 'deleted');
    // A part linked for the first time gets a link id in its heading, not counted as an edit.
    const before = await getNote(db, 'r');
    assert.equal(await setSectionId(db, 'r', 1, 'sR'), 'sR');
    assert.equal(await setSectionId(db, 'r', 1, 'sX'), 'sR', 'kept');
    assert.equal(await setSectionId(db, 'r', 0, 'sY'), 'sD', 'had one');
    const after = await getNote(db, 'r');
    assert.equal(after?.html, '<h2 data-sid="sD">Diesel</h2><p>92</p><h2 data-sid="sR">Rice</h2><p>40</p>');
    assert.equal(after?.updatedAt, before?.updatedAt);
    // The page giving headings their ids on opening is saved, quietly (no move to the top).
    await note('h', INBOX_ID, 'H', '<h2>One</h2><p>x</p>', 'One\nx', NOW + 4);
    const withIds = { title: 'H', html: '<h2 data-sid="s1">One</h2><p>x</p>', text: 'One\nx', checks: 0, checked: 0 };
    assert.equal(await saveNote(db, 'h', withIds, NOW + 50), false);
    const h = await getNote(db, 'h');
    assert.equal(h?.html, withIds.html);
    assert.equal(h?.updatedAt, NOW + 4);
  });

  await test('links: typed web addresses become usable, other words are refused', async () => {
    assert.equal(webAddress('example.com'), 'https://example.com');
    assert.equal(webAddress(' www.youtube.com/watch?v=1 '), 'https://www.youtube.com/watch?v=1');
    assert.equal(webAddress('http://localhost:8080/x'), 'http://localhost:8080/x');
    assert.equal(webAddress('mailto:me@example.com'), 'mailto:me@example.com');
    assert.equal(webAddress('not a link'), null);
    assert.equal(webAddress('hello'), null);
    assert.equal(webAddress(''), null);
  });

  console.log(`notes: ${passed} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
