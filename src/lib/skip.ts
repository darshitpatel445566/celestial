import { atTime, diffDays, minutesOf, today as todayYmd, ymd } from './dates';
import { fmtDate, fmtTime, WEEKDAYS_SHORT } from './format';
import { isOccurrence } from './repeat';
import { isSkipped, itemTriggers, nextRing, plannedFor, type Planned } from './schedule';
import type { Item } from './types';

/**
 * "Skip next…" from the ⋯ menu on Home. Skipped rings are listed in `item.skip` by ring key
 * (see Planned.key), so moving the alarm's time keeps the skip.
 */

/** Ring keys an item keeps. Past ones stay too, so a skipped day never shows up as not done. */
const KEEP = 40;

/** One "Skip…" choice and the rings it leaves out. */
export type SkipChoice = {
  keys: string[];
  /** The alarm or reminder it names (for pre-alarms: the first one left out, or the alarm they lead to) */
  at: Date;
  /** Pre-alarms left out */
  count: number;
  /** A pre-alarm of this ring has rung already and may be snoozed: that snooze is cancelled too */
  started: boolean;
};

export type SkipMenu = {
  /** Skip next alarm / reminder, with its pre-alarms. None when nothing would ring after it (one-time items). */
  next: SkipChoice | null;
  /** Skip next pre-alarm */
  nextPre: SkipChoice | null;
  /** Skip all pre-alarms of the next ring that has them; only offered when there are two or more */
  allPre: SkipChoice | null;
  /** Rings already skipped that are still to come, soonest first */
  skipped: Planned[];
};

export const ringWord = (item: Pick<Item, 'kind'>) => (item.kind === 'alarm' ? 'alarm' : 'reminder');
export const preWord = (item: Pick<Item, 'kind'>) => (item.kind === 'alarm' ? 'pre-alarm' : 'pre-reminder');

/** The skipped rings still to come, soonest first; skips that no longer match how the item is set are ignored. */
export function skippedAhead(item: Item, now: Date = new Date()): Planned[] {
  if (!item.enabled || !item.skip?.length) return [];
  const nowMs = now.getTime();
  const rings = new Map<string, Planned[]>();
  const out: Planned[] = [];
  for (const key of new Set(item.skip)) {
    const occ = key.slice(0, 10);
    if (item.done.includes(occ) || !isOccurrence(item, occ)) continue;
    let list = rings.get(occ);
    if (!list) {
      list = plannedFor(item, occ);
      rings.set(occ, list);
    }
    const p = list.find((r) => r.key === key);
    if (p && p.at.getTime() > nowMs) out.push(p);
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** The same item with these rings skipped as well (no repeats; only the newest few are kept). */
export function withSkips(item: Item, keys: string[]): Item {
  const all = [...new Set([...(item.skip ?? []), ...keys])].sort();
  return { ...item, skip: all.slice(-KEEP) };
}

/** Upcoming skips undone. Past ones stay, so a skipped day keeps counting as skipped. */
export function upcomingSkipsUndone(item: Item, now: Date = new Date()): string[] {
  const ahead = new Set(skippedAhead(item, now).map((p) => p.key));
  return (item.skip ?? []).filter((k) => !ahead.has(k));
}

/** What the ⋯ menu offers right now. */
export function skipMenu(item: Item, now: Date = new Date()): SkipMenu {
  const nowMs = now.getTime();
  const skipped = skippedAhead(item, now);
  const preRang = (occ: string) => plannedFor(item, occ).some((p) => p.kind === 'pre' && p.at.getTime() <= nowMs);

  let next: SkipChoice | null = null;
  const ring = nextRing(item, now);
  if (ring) {
    // Skipping the alarm leaves out its pre-alarms too: no alarm, no pre-alarms.
    const pres =
      ring.kind === 'main'
        ? plannedFor(item, ring.occurrence).filter(
            (p) => p.kind === 'pre' && p.at.getTime() > nowMs && !isSkipped(item, p),
          )
        : [];
    const keys = [ring.key, ...pres.map((p) => p.key)];
    // Skipping the last ring there is would be the same as switching it off, so it isn't offered.
    if (nextRing(withSkips(item, keys), now)) {
      next = { keys, at: ring.at, count: pres.length, started: ring.kind === 'main' && preRang(ring.occurrence) };
    }
  }

  const pres = itemTriggers(item, now).filter((p) => p.kind === 'pre');
  const first = pres[0];
  const nextPre: SkipChoice | null = first ? { keys: [first.key], at: first.at, count: 1, started: false } : null;
  const group = first ? pres.filter((p) => p.occurrence === first.occurrence) : [];
  const allPre: SkipChoice | null =
    first && group.length >= 2
      ? {
          keys: group.map((p) => p.key),
          at: atTime(first.occurrence, item.time),
          count: group.length,
          started: preRang(first.occurrence),
        }
      : null;

  return { next, nextPre, allPre, skipped };
}

/** "Tue 7:00 AM"; a week or more away: "Tue 15 Dec 7:00 AM". */
export function skipWhen(at: Date, now: Date = new Date()): string {
  const day = ymd(at);
  const days = diffDays(todayYmd(now), day);
  const date = days >= 0 && days < 7 ? WEEKDAYS_SHORT[at.getDay()] : fmtDate(day, now);
  return `${date} ${fmtTime(minutesOf(at))}`;
}

/** The Home row line: "Skipping Tue 7:00 AM", "Skipping pre-alarm Tue 6:45 AM", "Skipping 3 pre-alarms". */
export function skippingLabel(item: Item, now: Date = new Date()): string | null {
  const ahead = skippedAhead(item, now);
  if (!ahead.length) return null;
  const rings = ahead.filter((p) => p.kind !== 'pre');
  if (rings.length) {
    return `Skipping ${skipWhen(rings[0].at, now)}${rings.length > 1 ? ` +${rings.length - 1}` : ''}`;
  }
  return ahead.length === 1
    ? `Skipping ${preWord(item)} ${skipWhen(ahead[0].at, now)}`
    : `Skipping ${ahead.length} ${preWord(item)}s`;
}

/** The toast after a skip: "Skipping Tue 7:00 AM and its 2 pre-alarms". */
export function skipToast(item: Item, which: 'next' | 'nextPre' | 'allPre', c: SkipChoice, now: Date = new Date()) {
  const when = skipWhen(c.at, now);
  const pre = preWord(item);
  if (which === 'nextPre') return `Skipping ${pre} ${when}`;
  if (which === 'allPre') return `Skipping ${c.count} ${pre}s before ${when}`;
  return c.count ? `Skipping ${when} and its ${c.count === 1 ? pre : `${c.count} ${pre}s`}` : `Skipping ${when}`;
}
