// Run: npx tsx tests/revisionDb.test.ts  (revision plans and schedules in the notes database)
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

import { previewOf } from '../src/notes/model';
import { advance, startRevise, type Plan } from '../src/notes/revision';
import { deletePlan, dueNotes, getRevise, listPlans, listRevising, markRevision, planUse, savePlan, setRevise } from '../src/notes/revisionDb';
import { INBOX_ID, migrate, type SqlDb, type SqlParam } from '../src/notes/sql';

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

let n = 0;
const ok = async (c: () => void | Promise<void>) => {
  await c();
  n++;
};

async function main() {
  const db = nodeDb();
  await migrate(db, 1000);
  await migrate(db, 1000); // twice is harmless
  const v = await db.get<{ user_version: number }>('PRAGMA user_version');
  await ok(() => assert.equal(v?.user_version, 11));

  const note = (id: string, title: string) =>
    db.run('INSERT INTO notes (id, folder_id, title, html, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [id, INBOX_ID, title, `<p>${title}</p>`, `${title}\nsecond line`, 1, 2]);
  await note('a', 'Life principles');
  await note('b', 'Paddy grading');
  await note('c', '');

  const plan = (id: string, name: string, s: Pick<Plan, 'gaps' | 'after' | 'every'>, isDefault = false): Plan => ({ id, name, ...s, isDefault, createdAt: 1, updatedAt: 1 });
  await savePlan(db, plan('p1', 'Principles', { gaps: [10], after: 'every', every: 10 }, true));
  await savePlan(db, plan('p2', 'Learning', { gaps: [7, 14, 18], after: 'double', every: 99 }, true));
  const plans = await listPlans(db);
  await ok(() => assert.deepEqual(plans.map((p) => [p.id, p.isDefault]), [['p2', true], ['p1', false]], 'one default, first'));
  await ok(() => assert.equal(plans[0].every, 0, 'every is kept only for "every"'));
  await assert.rejects(savePlan(db, plan('p3', ' ', { gaps: [7], after: 'stop', every: 0 })));
  await assert.rejects(savePlan(db, plan('p3', 'Bad', { gaps: [], after: 'stop', every: 0 })));

  await setRevise(db, 'a', startRevise('2026-12-19', { plan: 'p1' }));
  await setRevise(db, 'b', startRevise('2026-12-19', { own: { gaps: [3, 3], after: 'stop', every: 0 } }));
  const due = async (id: string) => (await db.get<{ revise_next: string | null }>('SELECT revise_next FROM notes WHERE id = ?', [id]))?.revise_next;
  await ok(async () => assert.equal(await due('a'), '2026-12-29'));
  await ok(async () => assert.equal(await due('b'), '2026-12-22'));
  const updated = await db.get<{ updated_at: number }>('SELECT updated_at FROM notes WHERE id = ?', ['a']);
  await ok(() => assert.equal(updated?.updated_at, 2, 'revision is not an edit'));

  await ok(async () => assert.equal(await markRevision(db, 'a', 'done', '2026-12-30'), true));
  await ok(async () => assert.equal(await markRevision(db, 'c', 'done', '2026-12-30'), false, 'not under revision'));
  const ra = await getRevise(db, 'a');
  await ok(() => assert.deepEqual([ra?.step, ra?.from, ra?.done], [1, '2026-12-30', 1]));
  await ok(async () => assert.equal(await due('a'), '2027-01-09'));

  // Editing the plan moves its notes
  await savePlan(db, plan('p1', 'Principles', { gaps: [5], after: 'every', every: 5 }));
  await ok(async () => assert.equal(await due('a'), '2027-01-04'));
  await ok(async () => assert.deepEqual(await planUse(db), { p1: 1 }));

  // Its schedule ends: no next day, still listed (last), not in reminders
  await setRevise(db, 'b', advance(advance((await getRevise(db, 'b'))!, '2026-12-22', 'done'), '2026-12-25', 'skip'));
  await ok(async () => assert.equal(await due('b'), null));
  const list = await listRevising(db);
  await ok(() => assert.deepEqual(list.map((x) => [x.id, x.due, x.folder, x.planName]), [['a', '2027-01-04', 'Inbox', 'Principles'], ['b', null, 'Inbox', '']]));
  await ok(() => assert.equal(list[0].preview, previewOf({ title: 'Life principles', text: 'Life principles\nsecond line' })));
  await ok(async () => assert.deepEqual((await dueNotes(db)).map((x) => [x.id, x.title, x.due]), [['a', 'Life principles', '2027-01-04']]));

  // Untitled notes are named by their first line; deleted notes leave the lists
  await setRevise(db, 'c', startRevise('2026-12-19', { plan: 'p2' }));
  await ok(async () => assert.deepEqual((await dueNotes(db)).find((x) => x.id === 'c')?.title, 'second line'));
  await db.run('UPDATE notes SET deleted_at = 5 WHERE id = ?', ['c']);
  await ok(async () => assert.ok(!(await listRevising(db)).some((x) => x.id === 'c')));
  await ok(async () => assert.ok(!(await dueNotes(db)).some((x) => x.id === 'c')));

  // Deleting a plan: its notes keep the schedule as their own, and their dates
  await ok(async () => assert.equal(await deletePlan(db, 'p1'), 1));
  const kept = await getRevise(db, 'a');
  await ok(() => assert.deepEqual([kept?.plan, kept?.own], [undefined, { gaps: [5], after: 'every', every: 5 }]));
  await ok(async () => assert.equal(await due('a'), '2027-01-04'));
  await ok(async () => assert.deepEqual((await listPlans(db)).map((p) => p.id), ['p2']));

  // Stopping
  await setRevise(db, 'a', null);
  await ok(async () => assert.deepEqual({ ...(await db.get<object>('SELECT revise, revise_next FROM notes WHERE id = ?', ['a'])) }, { revise: null, revise_next: null }));

  console.log(`revisionDb: ${n} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
