/**
 * Spaced revision of whole notes. A plan is the gaps (in days) between revisions, and what happens
 * after the last gap: stop, keep doubling, or every N days. A note under revision is on a saved plan
 * (editing the plan moves every note on it) or has its own schedule. Done and Skip both move a note
 * one step on, counting the next gap from that day. Pure (no React Native): tests/revision.test.ts.
 */
import { addDays, atTime, diffDays, parseYmd, today } from '../lib/dates';
import { fmtDay, MONTHS_SHORT, ordinal, WEEKDAYS_SHORT } from '../lib/format';

export type After = 'stop' | 'double' | 'every';
export type Schedule = { gaps: number[]; after: After; every: number };
export type Plan = Schedule & { id: string; name: string; isDefault: boolean; createdAt: number; updatedAt: number };

/** A note's revision, kept with the note (notes.revise, JSON). */
export type Revise = {
  /** A saved plan's id … */
  plan?: string;
  /** … or this note's own schedule (also what a note keeps when its plan is deleted) */
  own?: Schedule;
  /** Revisions behind it, done or skipped */
  step: number;
  /** The day the next gap counts from: the start, or the last Done / Skip */
  from: string;
  done: number;
  skipped: number;
  last?: { day: string; how: 'done' | 'skip' };
  /** The day it was put under revision */
  start?: string;
  /** Each Done / Skip: the day, and the day it was due */
  history?: Past[];
};

export type Past = { day: string; how: 'done' | 'skip'; due?: string };
const MAX_HISTORY = 100;

export function parseRevise(raw: unknown): Revise | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const r = JSON.parse(raw) as Revise;
    return typeof r.step === 'number' && typeof r.from === 'string' ? r : null;
  } catch {
    return null;
  }
}

export const MAX_GAP = 3650;
export const MAX_GAPS = 30;
/** Reminder times on a due day, in minutes after midnight: 7 AM, 10 AM, 1 PM, 4 PM, 8 PM. */
export const DEFAULT_TIMES = [420, 600, 780, 960, 1200];

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** The gap before revision `step` (0 = the first), or null when the schedule has ended. */
export function gapAt(s: Schedule, step: number): number | null {
  if (step < 0 || !s.gaps.length) return null;
  if (step < s.gaps.length) return s.gaps[step];
  if (s.after === 'every') return s.every > 0 ? s.every : null;
  if (s.after === 'double') return Math.min(MAX_GAP, s.gaps[s.gaps.length - 1] * 2 ** (step - s.gaps.length + 1));
  return null;
}

/** When the next revision is due ("yyyy-mm-dd"), or null when the schedule has ended. */
export function dueOf(s: Schedule, r: Pick<Revise, 'step' | 'from'>): string | null {
  const g = gapAt(s, r.step);
  return g === null ? null : addDays(r.from, g);
}

/** The schedule a note follows: its plan's, its own, or none (a plan that no longer exists). */
export function scheduleOf(r: Revise, plans: ReadonlyMap<string, Schedule>): Schedule | null {
  if (r.plan) return plans.get(r.plan) ?? r.own ?? null;
  return r.own ?? null;
}

export function startRevise(day: string, on: { plan: string } | { own: Schedule }): Revise {
  return { ...on, step: 0, from: day, done: 0, skipped: 0, start: day };
}

/** Done or Skip on `day` (it was due on `due`): one step on, the next gap counted from that day. */
export function advance(r: Revise, day: string, how: 'done' | 'skip', due?: string): Revise {
  const past: Past = due ? { day, how, due } : { day, how };
  return {
    ...r,
    step: r.step + 1,
    from: day,
    done: r.done + (how === 'done' ? 1 : 0),
    skipped: r.skipped + (how === 'skip' ? 1 : 0),
    last: { day, how },
    history: [...(r.history ?? []), past].slice(-MAX_HISTORY),
  };
}

/** "Every 10 days" · "Every 10 days, 3 times" · "After 7, 14, 18 days, then doubling" */
export function describe(s: Schedule): string {
  const g = s.gaps;
  if (!g.length) return 'No gaps yet';
  const same = g.every((x) => x === g[0]);
  if (same && s.after === 'every' && s.every === g[0]) return `Every ${days(g[0])}`;
  if (same && s.after === 'stop') return g.length === 1 ? `Once, after ${days(g[0])}` : `Every ${days(g[0])}, ${g.length} times`;
  const list = `After ${g.join(', ')} ${g.length === 1 && g[0] === 1 ? 'day' : 'days'}`;
  if (s.after === 'stop') return `${list}, then stop`;
  if (s.after === 'double') return `${list}, then doubling`;
  return `${list}, then every ${days(s.every)}`;
}

/** Which days revisions fall on, counted from the start, if each is done on its day. */
export function previewText(s: Schedule, count = 6): string {
  const out: number[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    const g = gapAt(s, i);
    if (g === null) break;
    total += g;
    out.push(total);
  }
  if (!out.length) return '';
  const ends = gapAt(s, out.length) === null;
  return `On day ${out.join(', ')}${ends ? ', then it stops' : ', …'}`;
}

/** "7, 14 18" → [7, 14, 18], or why not. */
export function parseGaps(text: string): { gaps: number[] } | { error: string } {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return { error: 'Write at least one gap, in days' };
  if (parts.length > MAX_GAPS) return { error: `At most ${MAX_GAPS} gaps` };
  const gaps: number[] = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return { error: `“${p}” isn’t a number of days` };
    const n = Number(p);
    if (n < 1 || n > MAX_GAP) return { error: `Gaps are 1 to ${MAX_GAP} days` };
    gaps.push(n);
  }
  return { gaps };
}

export function validSchedule(s: Schedule): boolean {
  return (
    s.gaps.length > 0 &&
    s.gaps.length <= MAX_GAPS &&
    s.gaps.every((g) => Number.isInteger(g) && g >= 1 && g <= MAX_GAP) &&
    (s.after === 'stop' || s.after === 'double' || (s.after === 'every' && Number.isInteger(s.every) && s.every >= 1 && s.every <= MAX_GAP))
  );
}

export type Standing = 'late' | 'today' | 'later' | 'finished';

export function standingOf(due: string | null, day: string): Standing {
  if (!due) return 'finished';
  return due < day ? 'late' : due === day ? 'today' : 'later';
}

/** "Today" · "2 days late" · "Tomorrow" · "Tue 24 Dec" · "Finished" */
export function dueLabel(due: string | null, now: Date): string {
  if (!due) return 'Finished';
  const day = today(now);
  if (due < day) return `${days(diffDays(due, day))} late`;
  return fmtDay(due, now);
}

/** "3rd revision" (the one that is next). */
export function nextLabel(r: Revise): string {
  return `${ordinal(r.step + 1)} revision`;
}

/** "7 · 12 · 18" + "days, then doubling"; "Every 10" + "days" (the numbers stand out in the app). */
export function gapsParts(s: Schedule): { numbers: string; rest: string } {
  const g = s.gaps;
  const word = (n: number) => (n === 1 ? 'day' : 'days');
  if (!g.length) return { numbers: '', rest: 'No gaps yet' };
  const same = g.every((x) => x === g[0]);
  if (same && s.after === 'every' && s.every === g[0]) return { numbers: `Every ${g[0]}`, rest: word(g[0]) };
  if (same && s.after === 'stop' && g.length > 1) return { numbers: `Every ${g[0]}`, rest: `${word(g[0])}, ${g.length} times` };
  const rest =
    s.after === 'stop' ? 'then stop' : s.after === 'double' ? 'then doubling' : `then every ${s.every} ${word(s.every)}`;
  return { numbers: g.join(' · '), rest: `${g.length === 1 ? word(g[0]) : 'days'}, ${rest}` };
}

/** "2nd revision" · "2nd of 3" (a plan that stops) · "all 3 done" when it has ended. */
export function stepLabel(r: Revise, s: Schedule | null, due: string | null): string {
  const total = s && s.after === 'stop' ? s.gaps.length : null;
  if (!due) return total ? `all ${total} done` : `${r.done} done`;
  return total ? `${ordinal(r.step + 1)} of ${total}` : `${ordinal(r.step + 1)} revision`;
}

/** "5 Dec", "Today", "5 Jan 2028" (another year). */
export function shortDay(day: string, now: Date): string {
  if (day === today(now)) return 'Today';
  const d = parseYmd(day);
  const base = `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export type DateKind = 'start' | 'done' | 'skip' | 'late' | 'today' | 'next' | 'future';
export type DateEntry = {
  kind: DateKind;
  day: string;
  /** "Started" · "3rd revision" */
  name: string;
  /** "done" · "2 days late" · "in 2 days" · "last" … (short, under a date) */
  short: string;
  /** The longer line in the one-note view */
  long: string;
  /** The gap to the next entry: "+12 days" · "+18 days, from the day you mark it" · "" */
  gapAfter: string;
};

const inDays = (n: number) => (n === 1 ? 'tomorrow' : `in ${n} days`);
const daysWord = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/**
 * A note's revision days in order: when it started, each Done / Skip, the one that is next (late,
 * today or coming) and the ones after it as they would fall if each is done on its day (a late one
 * counted from today). `ahead` = how many of those later ones.
 */
export function revisionDates(r: Revise, s: Schedule | null, now: Date, ahead = 3): DateEntry[] {
  const day = today(now);
  const out: (DateEntry & { step: number | null })[] = [];
  if (r.start) out.push({ kind: 'start', day: r.start, name: 'Started', short: '', long: '', gapAfter: '', step: null });
  const past: Past[] = r.history?.length ? r.history : r.last ? [r.last] : [];
  const first = Math.max(0, r.step - past.length);
  past.forEach((h, i) => {
    const late = h.due && h.day > h.due ? diffDays(h.due, h.day) : 0;
    out.push({
      kind: h.how,
      day: h.day,
      name: `${ordinal(first + i + 1)} revision`,
      short: h.how === 'done' ? 'done' : 'skipped',
      long: h.how === 'skip' ? 'Skipped' : late ? `Done, ${daysWord(late)} late` : h.due ? 'Done on its day' : 'Done',
      gapAfter: '',
      step: first + i,
    });
  });
  const due = s ? dueOf(s, r) : null;
  if (s && due) {
    const kind: DateKind = due < day ? 'late' : due === day ? 'today' : 'next';
    const late = kind === 'late' ? diffDays(due, day) : 0;
    const wait = kind === 'next' ? diffDays(day, due) : 0;
    out.push({
      kind,
      day: due,
      name: `${ordinal(r.step + 1)} revision`,
      short: kind === 'late' ? `${daysWord(late)} late` : kind === 'next' ? inDays(wait) : '',
      long: kind === 'late' ? `${daysWord(late)} late · reminding you each day` : kind === 'today' ? 'Due today' : inDays(wait).replace(/^t/, 'T').replace(/^i/, 'I'),
      gapAfter: '',
      step: r.step,
    });
    let d = due < day ? day : due;
    for (let k = 1; k <= ahead; k++) {
      const g = gapAt(s, r.step + k);
      if (g === null) break;
      d = addDays(d, g);
      const ends = gapAt(s, r.step + k + 1) === null;
      out.push({
        kind: 'future',
        day: d,
        name: `${ordinal(r.step + k + 1)} revision`,
        short: ends ? 'last' : '',
        long: k === 1 && kind !== 'next' ? `if you mark the ${ordinal(r.step + 1)} today` : ends ? 'The last one' : '',
        gapAfter: '',
        step: r.step + k,
      });
    }
  }
  // The gap leading to each next entry, from the schedule (the one after "now" counts from the day you mark it).
  for (let i = 0; i < out.length - 1; i++) {
    const next = out[i + 1];
    const g = s && next.step !== null ? gapAt(s, next.step) : null;
    if (g === null) continue;
    const doubling = s && s.after === 'double' && next.step !== null && next.step >= s.gaps.length ? ' (doubling)' : '';
    const current = out[i].kind === 'late' || out[i].kind === 'today' || out[i].kind === 'next';
    out[i].gapAfter = `+${daysWord(g)}${current ? ', from the day you mark it' : doubling}`;
  }
  return out.map(({ step: _s, ...e }) => e);
}

/** The few dates a list row shows: the last ones behind it, the next, and one or two after. */
export function rowDates(all: DateEntry[], max = 5): DateEntry[] {
  const list = all.filter((e) => e.kind !== 'start');
  const now = list.findIndex((e) => e.kind === 'late' || e.kind === 'today' || e.kind === 'next');
  if (now < 0) return list.slice(-max);
  const after = Math.min(2, list.length - now - 1);
  const before = Math.min(now, max - 1 - after);
  return list.slice(now - before, now + 1 + after);
}

/** "On Sat 26 Dec, Thu 7 Jan, Mon 25 Jan, … (if each is done on its day)" — a plan's days from `start`. */
export function previewDates(s: Schedule, start: string, now: Date, count = 5): string {
  const out: string[] = [];
  let d = start;
  for (let i = 0; i < count; i++) {
    const g = gapAt(s, i);
    if (g === null) break;
    d = addDays(d, g);
    const x = parseYmd(d);
    out.push(`${WEEKDAYS_SHORT[x.getDay()]} ${shortDay(d, now)}`);
  }
  if (!out.length) return '';
  return `${out.join(', ')}${gapAt(s, out.length) === null ? ', then it stops' : ', …'}`;
}

export type StripDay = { day: string; due: number; late: number };

/** The next `count` days, each with how many notes are due (today also counts the late ones). */
export function dayStrip(dues: (string | null)[], now: Date, count = 14): StripDay[] {
  const first = today(now);
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(first, i);
    return { day, due: dues.filter((d) => d === day).length, late: i === 0 ? dues.filter((d) => d !== null && d < first).length : 0 };
  });
}

export type DueNote = { id: string; title: string; due: string };
export type Slot = { at: Date; day: string; notes: (DueNote & { late: number })[]; next: Date };

/**
 * The reminders for the coming days: at each reminder time on each day, the notes due by then.
 * Late ones keep coming for the first `carry` days (the app sets them again whenever it opens);
 * further ahead, a day has only the notes due that very day. `next` is the reminder time after it,
 * even when no notes would be due then (the notification's Snooze waits until then).
 */
export function reminderSlots(notes: DueNote[], times: number[], now: Date, ahead = 7, carry = ahead): Slot[] {
  const t = [...new Set(times)].filter((m) => m >= 0 && m < 1440).sort((a, b) => a - b);
  if (!t.length || !notes.length) return [];
  const first = today(now);
  const out: Slot[] = [];
  for (let d = 0; d < ahead; d++) {
    const day = addDays(first, d);
    const due = notes
      .filter((n) => (d < carry ? n.due <= day : n.due === day))
      .map((n) => ({ ...n, late: diffDays(n.due, day) }))
      .sort((a, b) => b.late - a.late || a.title.localeCompare(b.title));
    if (!due.length) continue;
    t.forEach((m, i) => {
      const at = atTime(day, m);
      if (at.getTime() <= now.getTime()) return;
      const next = i + 1 < t.length ? atTime(day, t[i + 1]) : atTime(addDays(day, 1), t[0]);
      out.push({ at, day, notes: due, next });
    });
  }
  return out;
}
