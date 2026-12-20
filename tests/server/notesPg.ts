// Run (needs a Postgres; not part of CI): PG_URL=postgres://postgres@127.0.0.1:54329/postgres npx tsx tests/server/notesPg.ts
// The server's notes tables and queries (supabase/functions/celestial/notes.ts) against a real Postgres.
import assert from 'node:assert/strict';
import postgres from 'postgres';

import { applySync, ensureSchema, fileForUpload, makeNoteStore, markUploaded, missingFiles, prefixQuery, usage, type Sql } from '../../supabase/functions/celestial/notes';
import { parseSync } from '../../supabase/functions/celestial/sync';
import { toNote, toPlan } from '../../src/sync/copyRows';
import { startRevise, advance, type Plan } from '../../src/notes/revision';

const pg = postgres(process.env.PG_URL ?? '', { prepare: false, onnotice: () => {} }) as unknown as Sql & { end(): Promise<void> };
let passed = 0;
const ok = (c: () => void) => (c(), passed++);
const sync = async (body: unknown) => {
  const p = parseSync(body);
  if (!p.ok) throw new Error(p.error);
  return applySync(pg, p.value);
};
const parsed = (body: unknown) => {
  const p = parseSync(body);
  if (!p.ok) throw new Error(p.error);
  return p.value;
};

async function main() {
  await pg.unsafe('drop schema if exists celestial cascade');
  await ensureSchema(pg);
  await ensureSchema(pg); // again: nothing breaks
  const store = makeNoteStore(async () => pg);
  const t0 = Date.UTC(2026, 11, 1);
  const r = await sync({
    folders: [
      { id: 'f1', name: 'Mill', created_at: t0, updated_at: t0 },
      { id: 'f2', name: 'Rates', parent_id: 'f1', created_at: t0, updated_at: t0 },
      { id: 'inbox', name: 'Inbox', kind: 'inbox', created_at: t0, updated_at: t0 },
    ],
    notes: [
      {
        id: 'n1', folder_id: 'f1', title: 'How paddy is graded', html: '<h2>Grading</h2><p>Moisture and broken grains</p>',
        text: 'Grading\nMoisture and broken grains', markdown: '## Grading\n\nMoisture and broken grains', tags: '#paddy',
        links: { notes: ['n2', 'gone'], items: ['a1'], tasks: [], web: [{ url: 'https://agmarknet.gov.in/', title: 'Agmarknet' }] },
        created_at: t0, updated_at: t0 + 5_000, deleted_at: null,
      },
      { id: 'n2', folder_id: 'f2', title: 'Mill rates', text: 'Paddy 2,300 a quintal', markdown: 'Paddy 2,300 a quintal', created_at: t0, updated_at: t0 + 9_000 },
      { id: 'n3', folder_id: 'inbox', title: 'Week plan', text: 'See the grading note', links: { notes: ['n1'] }, created_at: t0, updated_at: t0 + 1_000 },
      { id: 'n4', folder_id: 'f1', title: 'धान की ग्रेडिंग', text: 'धान नमी', created_at: t0, updated_at: t0 + 2_000, deleted_at: t0 + 3_000 },
    ],
    items: [
      { id: 'a1', kind: 'reminder', title: 'Revise grading', label: 'every 10 days', note_ids: [] },
      { id: 'a2', kind: 'alarm', title: 'Mill round', label: '7:00 daily', note_ids: ['n1'] },
    ],
    tasks: [{ id: 't1', text: 'Ask the grader', label: 'today', note_id: 'n1' }],
  });
  ok(() => assert.deepEqual(r, { ok: true, saved: 4, removed: 0, notes: 4, files: 0 }));

  const folders = await store.folders();
  ok(() => assert.deepEqual(folders.map((f) => [f.name, f.parentId, f.notes]), [['Inbox', null, 1], ['Mill', null, 1], ['Rates', 'f1', 1]]));

  const grad = await store.find({ words: ['grad'], folderId: null, limit: 10, deleted: false });
  ok(() => assert.deepEqual(grad.map((f) => f.id), ['n1', 'n3']));
  ok(() => assert.match(grad[0].snippet, /\*\*Grading\*\*/));
  ok(() => assert.equal(grad[0].folder, 'Mill'));
  const hindi = await store.find({ words: ['धान'], folderId: null, limit: 10, deleted: true });
  ok(() => assert.deepEqual(hindi.map((f) => [f.id, f.deleted]), [['n4', true]]));
  const hindiLive = await store.find({ words: ['धान'], folderId: null, limit: 10, deleted: false });
  ok(() => assert.equal(hindiLive.length, 0));
  const latest = await store.find({ words: [], folderId: null, limit: 2, deleted: false });
  ok(() => assert.deepEqual(latest.map((f) => f.id), ['n2', 'n1']));
  const inRates = await store.find({ words: [], folderId: 'f2', limit: 10, deleted: false });
  ok(() => assert.deepEqual(inRates.map((f) => f.id), ['n2']));

  const [n1] = await store.read(['n1']);
  ok(() => assert.equal(n1.markdown, '## Grading\n\nMoisture and broken grains'));
  ok(() => assert.equal(n1.folder, 'Mill'));
  ok(() => assert.deepEqual(n1.linksTo, [{ id: 'n2', title: 'Mill rates', folder: 'Rates', deleted: false }, { id: 'gone', title: '', folder: '', deleted: true }]));
  ok(() => assert.deepEqual(n1.linkedFrom, [{ id: 'n3', title: 'Week plan', folder: 'Inbox' }]));
  ok(() => assert.deepEqual(n1.items.map((i) => i.id).sort(), ['a1', 'a2']));
  ok(() => assert.deepEqual(n1.tasks.map((t) => t.text), ['Ask the grader']));
  ok(() => assert.deepEqual(n1.web, [{ url: 'https://agmarknet.gov.in/', title: 'Agmarknet' }]));
  ok(() => assert.equal(n1.createdAt, t0));
  const several = await store.read(['n3', 'nope', 'n2']);
  ok(() => assert.deepEqual(several.map((n) => n.id), ['n3', 'n2']));

  // Changed and erased on the phone; alarms list now empty, tasks not sent (kept).
  const r2 = await sync({ notes: [{ id: 'n2', folder_id: 'f2', title: 'Mill rates (Dec)', text: 'Paddy 2,350', updated_at: t0 + 20_000 }], removed: ['n4'], items: [] });
  ok(() => assert.deepEqual(r2, { ok: true, saved: 1, removed: 1, notes: 3, files: 0 }));
  const [n2] = await store.read(['n2']);
  ok(() => assert.equal(n2.title, 'Mill rates (Dec)'));
  ok(() => assert.equal(n2.markdown, 'Paddy 2,350', 'no Markdown sent: the words'));
  const erased = await store.read(['n4']);
  ok(() => assert.equal(erased.length, 0));
  const [again] = await store.read(['n1']);
  ok(() => assert.deepEqual(again.items, []));
  ok(() => assert.equal(again.tasks.length, 1));

  // A note copied the way the phone copies it, read the way Claude reads it.
  const phone = toNote({
    seq: 1, id: 'p1', folder_id: 'f1', title: 'Paddy grading', created_at: t0, updated_at: t0 + 30_000, deleted_at: null, tags: '', font: 'sans',
    html: '<p>Ask <span data-note-link="n2">Mill rates</span>; <mark>moisture first</mark></p><div data-link-card="reminder" data-item-link="a9" data-label="Revise"></div>',
    text: 'Ask Mill rates; moisture first',
  });
  await sync({ notes: [phone], items: [{ id: 'a9', kind: 'reminder', title: 'Revise', label: '9:00 AM · Every 10 days', note_ids: [] }] });
  const [p1] = await store.read(['p1']);
  ok(() => assert.equal(p1.markdown, 'Ask [[Mill rates]]; ==moisture first==\n\n→ Reminder: Revise'));
  ok(() => assert.deepEqual(p1.linksTo.map((l) => l.title), ['Mill rates (Dec)']));
  ok(() => assert.deepEqual(p1.items.map((i) => i.label), ['9:00 AM · Every 10 days']));
  const [n2back] = await store.read(['n2']);
  ok(() => assert.deepEqual(n2back.linkedFrom.map((l) => l.id).sort(), ['n1', 'p1']));

  // Revision: the phone's plans, each note's place on its schedule, his day in his time zone.
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const plan: Plan = { id: 'pl1', name: 'Principles', gaps: [10], after: 'every', every: 10, isDefault: true, createdAt: t0, updatedAt: t0 };
  const plans = new Map([[plan.id, plan]]);
  const onPlan = (id: string, title: string, due: string, r = startRevise(shift(due, -10), { plan: 'pl1' })) =>
    toNote({ id, folder_id: 'f1', title, html: `<p>${title}</p>`, text: title, created_at: t0, updated_at: t0, deleted_at: null, revise: JSON.stringify(r), revise_next: due }, plans);
  const own = advance(startRevise(shift(day, -9), { own: { gaps: [7, 14], after: 'stop', every: 0 } }), shift(day, -2), 'done');
  await sync({
    notes: [
      onPlan('r1', 'Life principles', day),
      onPlan('r2', 'Paddy moisture', shift(day, -2)),
      onPlan('r3', 'GST rules', shift(day, 3)),
      onPlan('r4', 'Far off', shift(day, 30)),
      toNote({ id: 'r5', folder_id: 'f1', title: 'Own one', html: '', text: '', created_at: t0, updated_at: t0, deleted_at: null, revise: JSON.stringify(own), revise_next: shift(day, 12) }, plans),
    ],
    plans: [toPlan(plan)],
    tz: 'Asia/Kolkata',
  });
  const due = await store.revisions(7);
  ok(() => assert.equal(due.today, day));
  ok(() => assert.equal(due.total, 5));
  ok(() => assert.deepEqual(due.notes.map((x) => [x.id, x.due]), [['r2', shift(day, -2)], ['r1', day], ['r3', shift(day, 3)]]));
  ok(() => assert.deepEqual([due.notes[1].plan, due.notes[1].text, due.notes[1].nextLabel], ['Principles', 'Every 10 days', '1st revision']));
  const todayOnly = await store.revisions(0);
  ok(() => assert.equal(todayOnly.notes.length, 2));
  const [r5] = await store.read(['r5']);
  ok(() => assert.deepEqual(r5.revision, { text: 'After 7, 14 days, then stop', plan: '', due: shift(day, 12), nextLabel: '2nd revision', done: 1, skipped: 0 }));
  // Renaming the plan reaches its notes without sending them again
  await sync({ notes: [], plans: [toPlan({ ...plan, name: 'Life rules' })] });
  const renamed = await store.revisions(0);
  ok(() => assert.equal(renamed.notes.find((x) => x.id === 'r1')?.plan, 'Life rules'));
  ok(() => assert.equal(r5.title, 'Own one'));
  // A bad time zone from somewhere falls back to UTC rather than failing
  await pg.unsafe("update celestial.meta set value = 'Mars/Olympus' where key = 'tz'");
  const mars = await store.revisions(1);
  ok(() => assert.match(mars.today, /^\d{4}-\d{2}-\d{2}$/));

  // Files: the words read from photos and PDFs, found and read with their notes; uploads; erasing.
  const file = (id: string, noteId: string, kind: string, name: string, text: string, size = 1000) => ({
    id, note_id: noteId, kind, name, mime: kind === 'pdf' ? 'application/pdf' : 'image/jpeg', size, text, read_state: text ? 'done' : 'waiting',
    info: { ext: kind === 'pdf' ? 'pdf' : 'jpg', pages: kind === 'pdf' ? 3 : null }, created_at: t0,
  });
  await sync({ notes: [], files: [file('fa', 'n1', 'photo', 'bill.jpg', 'Invoice 4471 sortex spare belt'), file('fb', 'n1', 'pdf', 'rates.pdf', 'मंडी भाव धान'), file('fc', 'n2', 'photo', 'blank.jpg', '')] });
  const byBill = await store.find({ words: ['sortex'], folderId: null, limit: 10, deleted: false });
  ok(() => assert.deepEqual(byBill.map((x) => x.id), ['n1'], 'a note is found by its photo’s words'));
  ok(() => assert.match(byBill[0].snippet, /\*\*sortex\*\*/i));
  const byHindi = await store.find({ words: ['धान'], folderId: null, limit: 10, deleted: false });
  ok(() => assert.deepEqual(byHindi.map((x) => x.id), ['n1']));
  const [withFiles] = await store.read(['n1']);
  ok(() => assert.deepEqual(withFiles.files?.map((f) => [f.id, f.kind, f.pages, f.stored]), [['fa', 'photo', null, false], ['fb', 'pdf', 3, false]]));
  const up = await fileForUpload(pg, 'fb');
  ok(() => assert.deepEqual(up, { path: 'files/n1/fb.pdf', size: 1000, mime: 'application/pdf' }));
  const none = await fileForUpload(pg, 'nope');
  ok(() => assert.equal(none, null));
  const before = await missingFiles(pg);
  ok(() => assert.deepEqual(before.sort(), ['fa', 'fb', 'fc']));
  await markUploaded(pg, 'fb', 'files/n1/fb.pdf');
  const after = await missingFiles(pg);
  ok(() => assert.deepEqual(after.sort(), ['fa', 'fc']));
  const [afterUp] = await store.read(['n1']);
  ok(() => assert.equal(afterUp.files?.find((f) => f.id === 'fb')?.stored, true));
  // The same file sent again keeps its upload; a changed size means it must go up again
  await sync({ notes: [], files: [file('fb', 'n1', 'pdf', 'rates.pdf', 'मंडी भाव धान चावल')] });
  const [same] = await store.read(['n1']);
  ok(() => assert.equal(same.files?.find((f) => f.id === 'fb')?.stored, true));
  ok(() => assert.match(same.files?.find((f) => f.id === 'fb')?.words ?? '', /चावल/));
  await sync({ notes: [], files: [file('fb', 'n1', 'pdf', 'rates.pdf', 'मंडी भाव', 2000)] });
  const [resized] = await pg`select uploaded_at, path from celestial.files where id = 'fb'`;
  ok(() => assert.equal(resized.uploaded_at, null));
  const gone: string[] = [];
  await applySync(pg, parsed({ notes: [], files_removed: ['fb', 'fc'] }), gone);
  // Kept 15 days (a backup from those days can bring it back): nothing leaves storage yet
  ok(() => assert.deepEqual(gone, []));
  const [kept] = await pg`select count(*)::int as c from celestial.erased_files`;
  ok(() => assert.equal(kept.c, 1));
  const [left] = await pg`select count(*)::int as c from celestial.files`;
  ok(() => assert.equal(left.c, 1));
  // Erasing a note for good takes its files (and their stored copies) with it
  await markUploaded(pg, 'fa', 'files/n1/fa.jpg');
  const withNote: string[] = [];
  await applySync(pg, parsed({ notes: [], removed: ['n1'] }), withNote);
  ok(() => assert.deepEqual(withNote, []));
  // 16 days later the next sync takes them out of storage
  await pg`update celestial.erased_files set erased_at = now() - interval '16 days'`;
  const purged: string[] = [];
  await applySync(pg, parsed({ notes: [] }), purged);
  ok(() => assert.deepEqual(purged.sort(), ['files/n1/fa.jpg', 'files/n1/fb.pdf']));
  const [left2] = await pg`select count(*)::int as c from celestial.erased_files`;
  ok(() => assert.equal(left2.c, 0));
  const [none2] = await pg`select count(*)::int as c from celestial.files`;
  ok(() => assert.equal(none2.c, 0));
  // How full: storage.objects is Supabase's; a stand-in here
  await pg.unsafe('drop table if exists storage.objects; create schema if not exists storage; create table storage.objects (bucket_id text, name text, metadata jsonb)');
  // A daily backup takes space but isn't one of the notes' files.
  await pg.unsafe(
    "insert into storage.objects values ('celestial-files', 'files/n1/a.jpg', '{\"size\": 3000}'), ('celestial-files', 'backups/2026.json', '{\"size\": 200}'), ('claude-pages', 'p.html', '{\"size\": 500}')"
  );
  const u = await usage(pg, 'celestial-files');
  ok(() => assert.deepEqual(u.files, { bytes: 3700, count: 1 }, 'all space counted; only notes’ files in the count'));
  ok(() => assert.deepEqual(u.backups, { bytes: 200, count: 1 }));
  ok(() => assert.equal(typeof u.notes.live, 'number'));
  ok(() => assert.ok(u.db.bytes > 1_000_000));

  ok(() => assert.equal(prefixQuery(["it's", 'GST-3B', '  ']), "'its':* & 'gst3b':*"));
  ok(() => assert.equal(prefixQuery(['!!', '']), null));
  // A quote in a word can't break out of the query.
  const odd = await store.find({ words: ["x' | 'y"], folderId: null, limit: 5, deleted: false });
  ok(() => assert.ok(Array.isArray(odd)));

  await pg.end();
  console.log(`server notes (Postgres): ${passed} passed`);
}

main().catch(async (e) => {
  console.error(e);
  await pg.end();
  process.exit(1);
});
