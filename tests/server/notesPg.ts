// Run (needs a Postgres; not part of CI): PG_URL=postgres://postgres@127.0.0.1:54329/postgres npx tsx tests/server/notesPg.ts
// The server's notes tables and queries (supabase/functions/celestial/notes.ts) against a real Postgres.
import assert from 'node:assert/strict';
import postgres from 'postgres';

import { applySync, ensureSchema, makeNoteStore, prefixQuery, type Sql } from '../../supabase/functions/celestial/notes';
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
  ok(() => assert.deepEqual(r, { ok: true, saved: 4, removed: 0, notes: 4 }));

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
  ok(() => assert.deepEqual(r2, { ok: true, saved: 1, removed: 1, notes: 3 }));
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
