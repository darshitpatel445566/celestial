/**
 * Revision in the notes database: saved plans (revision_plans) and each note's place on its
 * schedule (notes.revise, JSON; notes.revise_next, the day it is next due, for lists and reminders).
 * Changing revision doesn't count as editing the note (updated_at stays).
 */
import { today } from '../lib/dates';
import { displayTitle, previewOf } from './model';
import {
  advance,
  dueOf,
  parseRevise,
  scheduleOf,
  validSchedule,
  type DueNote,
  type Plan,
  type Revise,
  type Schedule,
} from './revision';
import type { SqlDb } from './sql';

type PlanRow = {
  id: string;
  name: string;
  gaps: string;
  after: string;
  every: number;
  is_default: number;
  created_at: number;
  updated_at: number;
};

function toPlan(r: PlanRow): Plan {
  let gaps: number[] = [];
  try {
    gaps = (JSON.parse(r.gaps) as unknown[]).filter((g): g is number => typeof g === 'number');
  } catch {
    gaps = [];
  }
  const after = r.after === 'double' || r.after === 'every' ? r.after : 'stop';
  return { id: r.id, name: r.name, gaps, after, every: r.every, isDefault: r.is_default === 1, createdAt: r.created_at, updatedAt: r.updated_at };
}

export async function listPlans(db: SqlDb): Promise<Plan[]> {
  const rows = await db.all<PlanRow>('SELECT * FROM revision_plans ORDER BY is_default DESC, name COLLATE NOCASE, created_at');
  return rows.map(toPlan);
}

async function planMap(db: SqlDb): Promise<Map<string, Schedule>> {
  return new Map((await listPlans(db)).map((p) => [p.id, p]));
}

type RevRow = { id: string; revise: string | null };

async function writeRevise(db: SqlDb, id: string, r: Revise | null, plans: ReadonlyMap<string, Schedule>): Promise<void> {
  const s = r ? scheduleOf(r, plans) : null;
  await db.run('UPDATE notes SET revise = ?, revise_next = ? WHERE id = ?', [r ? JSON.stringify(r) : null, r && s ? dueOf(s, r) : null, id]);
}

/** Adds or changes a plan (its notes move with it); a default plan takes over from the old one. */
export async function savePlan(db: SqlDb, p: Plan): Promise<void> {
  if (!validSchedule(p) || !p.name.trim()) throw new Error('A plan needs a name and proper gaps');
  await db.tx(async () => {
    await db.run(
      `INSERT INTO revision_plans (id, name, gaps, after, every, is_default, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, gaps = excluded.gaps, after = excluded.after,
         every = excluded.every, is_default = excluded.is_default, updated_at = excluded.updated_at`,
      [p.id, p.name.trim(), JSON.stringify(p.gaps), p.after, p.after === 'every' ? p.every : 0, p.isDefault ? 1 : 0, p.createdAt, p.updatedAt]
    );
    if (p.isDefault) await db.run('UPDATE revision_plans SET is_default = 0 WHERE id <> ?', [p.id]);
    const plans = await planMap(db);
    for (const n of await db.all<RevRow>('SELECT id, revise FROM notes WHERE revise IS NOT NULL')) {
      const r = parseRevise(n.revise);
      if (r?.plan === p.id) await writeRevise(db, n.id, r, plans);
    }
  });
}

/** Deletes a plan; the notes on it keep its schedule as their own. Returns how many. */
export async function deletePlan(db: SqlDb, id: string): Promise<number> {
  return db.tx(async () => {
    const plans = await planMap(db);
    const plan = plans.get(id);
    let kept = 0;
    for (const n of await db.all<RevRow>('SELECT id, revise FROM notes WHERE revise IS NOT NULL')) {
      const r = parseRevise(n.revise);
      if (r?.plan !== id) continue;
      const { plan: _gone, ...rest } = r;
      const own = plan ? { gaps: plan.gaps, after: plan.after, every: plan.every } : r.own;
      await writeRevise(db, n.id, own ? { ...rest, own } : null, plans);
      kept++;
    }
    await db.run('DELETE FROM revision_plans WHERE id = ?', [id]);
    return kept;
  });
}

/** How many notes (not deleted) are on each plan. */
export async function planUse(db: SqlDb): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const n of await db.all<RevRow>('SELECT id, revise FROM notes WHERE revise IS NOT NULL AND deleted_at IS NULL')) {
    const p = parseRevise(n.revise)?.plan;
    if (p) out[p] = (out[p] ?? 0) + 1;
  }
  return out;
}

export async function getRevise(db: SqlDb, noteId: string): Promise<Revise | null> {
  const row = await db.get<RevRow>('SELECT id, revise FROM notes WHERE id = ?', [noteId]);
  return parseRevise(row?.revise);
}

/** Starts, changes or (null) stops a note's revision. */
export async function setRevise(db: SqlDb, noteId: string, r: Revise | null): Promise<void> {
  await writeRevise(db, noteId, r, await planMap(db));
}

/** Done or Skip today: the note moves one step on. False if it isn't under revision. */
export async function markRevision(db: SqlDb, noteId: string, how: 'done' | 'skip', day = today()): Promise<boolean> {
  const r = await getRevise(db, noteId);
  if (!r) return false;
  const plans = await planMap(db);
  const s = scheduleOf(r, plans);
  await writeRevise(db, noteId, advance(r, day, how, (s && dueOf(s, r)) ?? undefined), plans);
  return true;
}

export type RevisingNote = {
  id: string;
  title: string;
  preview: string;
  folder: string;
  revise: Revise;
  /** Next due day, or null when its schedule has ended */
  due: string | null;
  /** What it follows, in words ("Every 10 days"), and the plan's name if it is on one */
  schedule: Schedule | null;
  planName: string;
};

type RevisingRow = { id: string; title: string; text: string; folder: string | null; revise: string; revise_next: string | null };

/** Every note under revision (not in Recently deleted), soonest due first, ended ones last. */
export async function listRevising(db: SqlDb): Promise<RevisingNote[]> {
  const plans = await listPlans(db);
  const byId = new Map(plans.map((p) => [p.id, p]));
  const rows = await db.all<RevisingRow>(
    `SELECT n.id, n.title, n.text, f.name AS folder, n.revise, n.revise_next
     FROM notes n LEFT JOIN folders f ON f.id = n.folder_id
     WHERE n.revise IS NOT NULL AND n.deleted_at IS NULL
     ORDER BY n.revise_next IS NULL, n.revise_next, n.updated_at DESC`
  );
  const out: RevisingNote[] = [];
  for (const row of rows) {
    const r = parseRevise(row.revise);
    if (!r) continue;
    const plan = r.plan ? byId.get(r.plan) : undefined;
    out.push({
      id: row.id,
      title: displayTitle(row),
      preview: previewOf(row),
      folder: row.folder ?? '',
      revise: r,
      due: row.revise_next,
      schedule: scheduleOf(r, byId),
      planName: plan?.name ?? '',
    });
  }
  return out;
}

/** A note's name and folder, for the top of its revision sheet. */
export async function noteHead(db: SqlDb, noteId: string): Promise<{ title: string; folder: string } | null> {
  const row = await db.get<{ title: string; text: string; folder: string | null }>(
    'SELECT n.title, n.text, f.name AS folder FROM notes n LEFT JOIN folders f ON f.id = n.folder_id WHERE n.id = ?',
    [noteId]
  );
  return row ? { title: displayTitle(row), folder: row.folder ?? '' } : null;
}

/** For Notes home: notes under revision, and how many are due now (late or today). */
export async function revisionCounts(db: SqlDb, day = today()): Promise<{ total: number; due: number }> {
  const row = await db.get<{ total: number; due: number | null }>(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN revise_next IS NOT NULL AND revise_next <= ? THEN 1 ELSE 0 END) AS due
     FROM notes WHERE revise IS NOT NULL AND deleted_at IS NULL`,
    [day]
  );
  return { total: row?.total ?? 0, due: row?.due ?? 0 };
}

/** What the reminders need: notes due on some day (not deleted, not ended). */
export async function dueNotes(db: SqlDb): Promise<DueNote[]> {
  const rows = await db.all<{ id: string; title: string; text: string; revise_next: string }>(
    'SELECT id, title, text, revise_next FROM notes WHERE revise_next IS NOT NULL AND deleted_at IS NULL'
  );
  return rows.map((r) => ({ id: r.id, title: displayTitle(r), due: r.revise_next }));
}
