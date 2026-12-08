// Run: npx tsx tests/skip.test.ts
import assert from 'node:assert/strict';

import { addDays, wallClock } from '../src/lib/dates';
import { newItem } from '../src/lib/defaults';
import { buildTriggers, itemTriggers, listEntries, nextRing, overdueOccurrence } from '../src/lib/schedule';
import {
  skipMenu,
  skippedAhead,
  skippingLabel,
  skipToast,
  skipWhen,
  upcomingSkipsUndone,
  withSkips,
} from '../src/lib/skip';
import type { Item } from '../src/lib/types';

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
}

const NOW = new Date(2026, 11, 7, 22, 0, 0); // Mon 7 Dec 2026, 10:00 PM

function item(over: Partial<Item>): Item {
  return { ...newItem('alarm', NOW), ...over };
}

const walls = (it: Item, now = NOW) => itemTriggers(it, now).map((p) => `${wallClock(p.at)} ${p.kind}`);
const skip = (it: Item, keys: string[]) => withSkips(it, keys);

// Every day at 7:00 with pre-alarms at 6:30 and 6:45.
const daily = item({ id: 'd', date: '2026-12-01', time: 7 * 60, repeat: 'daily', lead: 30, gap: 15 });

test('skip next alarm leaves out that alarm and its pre-alarms only', () => {
  const m = skipMenu(daily, NOW);
  assert.ok(m.next);
  assert.deepEqual(m.next.keys, ['2026-12-08', '2026-12-08 -30m', '2026-12-08 -15m']);
  assert.equal(m.next.count, 2);
  assert.equal(m.next.started, false);
  const s = skip(daily, m.next.keys);
  const w = walls(s);
  assert.equal(w[0], '2026-12-09 06:30 pre');
  assert.ok(!w.some((x) => x.startsWith('2026-12-08')));
  assert.equal(wallClock(nextRing(s, NOW)!.at), '2026-12-09 07:00');
  assert.equal(skippingLabel(s, NOW), 'Skipping Tue 7:00 AM');
  assert.equal(skipToast(daily, 'next', m.next, NOW), 'Skipping Tue 7:00 AM and its 2 pre-alarms');
  // The phone gets the same: nothing on Tuesday.
  assert.ok(!buildTriggers([s], NOW).some((t) => t.wall.startsWith('2026-12-08')));
  // Home moves it from Tomorrow to Later and counts down to Wednesday.
  assert.equal(listEntries([daily], NOW)[0].group, 'tomorrow');
  assert.equal(listEntries([s], NOW)[0].group, 'later');
});

test('skip next pre-alarm, and skip all pre-alarms of the next ring', () => {
  const m = skipMenu(daily, NOW);
  assert.deepEqual(m.nextPre?.keys, ['2026-12-08 -30m']);
  assert.deepEqual(m.allPre?.keys, ['2026-12-08 -30m', '2026-12-08 -15m']);
  assert.equal(skipToast(daily, 'allPre', m.allPre!, NOW), 'Skipping 2 pre-alarms before Tue 7:00 AM');
  const one = skip(daily, m.nextPre!.keys);
  assert.equal(walls(one)[0], '2026-12-08 06:45 pre');
  assert.equal(skippingLabel(one, NOW), 'Skipping pre-alarm Tue 6:30 AM');
  // With one pre-alarm left, "all" would be the same as "next", so only "next" is offered.
  assert.equal(skipMenu(one, NOW).allPre, null);
  const all = skip(daily, m.allPre!.keys);
  assert.equal(walls(all)[0], '2026-12-08 07:00 main');
  assert.equal(skippingLabel(all, NOW), 'Skipping 2 pre-alarms');
  // The alarm itself still rings: Home still says Tomorrow.
  assert.equal(listEntries([all], NOW)[0].group, 'tomorrow');
});

test('between pre-alarms: skipping the alarm also stops the ones still to come (and a snoozed one)', () => {
  const at = new Date(2026, 11, 8, 6, 35); // after the 6:30 pre-alarm
  const m = skipMenu(daily, at);
  assert.deepEqual(m.next?.keys, ['2026-12-08', '2026-12-08 -15m']);
  assert.equal(m.next?.started, true);
  assert.equal(m.allPre, null);
  assert.deepEqual(m.nextPre?.keys, ['2026-12-08 -15m']);
});

test('one-time items: no "skip next alarm" (it would just switch it off), pre-alarms can still be skipped', () => {
  const once = item({ id: 'o', date: '2026-12-08', time: 7 * 60, lead: 30, gap: 15 });
  const m = skipMenu(once, NOW);
  assert.equal(m.next, null);
  assert.deepEqual(m.nextPre?.keys, ['2026-12-08 -30m']);
  assert.equal(m.allPre?.count, 2);
});

test('"Remind every day" reminders skip only the next day', () => {
  const r = item({
    id: 'r',
    kind: 'reminder',
    date: '2026-12-11',
    time: 9 * 60,
    from: { kind: 'before', n: 3, unit: 'day' },
  });
  const m = skipMenu(r, NOW);
  assert.deepEqual(m.next?.keys, ['2026-12-11 -3d']);
  assert.equal(m.next?.count, 0);
  const s = skip(r, m.next!.keys);
  assert.deepEqual(walls(s), ['2026-12-09 09:00 window', '2026-12-10 09:00 window', '2026-12-11 09:00 main']);
  assert.equal(skippingLabel(s, NOW), 'Skipping Tue 9:00 AM');
  assert.equal(skipToast(r, 'next', m.next!, NOW), 'Skipping Tue 9:00 AM');
  // One-time, but more days follow, so "skip next reminder" is offered.
  assert.ok(skipMenu(s, NOW).next);
});

test('undo brings back what is still to come', () => {
  const s = skip(daily, skipMenu(daily, NOW).next!.keys);
  const kept = upcomingSkipsUndone({ ...s, skip: [...s.skip!, '2026-12-05'] }, NOW);
  assert.deepEqual(kept, ['2026-12-05']);
  assert.equal(skippingLabel({ ...daily, skip: kept }, NOW), null);
  assert.equal(skippedAhead({ ...s, enabled: false }, NOW).length, 0);
});

test('moving the time keeps the skip; skips that no longer fit are ignored', () => {
  const s = skip(daily, skipMenu(daily, NOW).next!.keys);
  const later = { ...s, time: 7 * 60 + 30 };
  assert.equal(wallClock(nextRing(later, NOW)!.at), '2026-12-09 07:30');
  assert.equal(skippingLabel(later, NOW), 'Skipping Tue 7:30 AM');
  // Weekends only from now on: Tuesday is no longer an event day, so the skip no longer applies.
  assert.equal(skippingLabel({ ...s, repeat: 'weekends' }, NOW), null);
  assert.deepEqual(skippedAhead({ ...s, done: ['2026-12-08'] }, NOW), []);
});

test('a skipped daily reminder never shows up as not done', () => {
  const r = item({ id: 'v', kind: 'reminder', date: '2026-12-01', time: 9 * 60, repeat: 'daily' });
  const s = skip(r, ['2026-12-08']);
  const after = new Date(2026, 11, 8, 10, 0);
  assert.equal(overdueOccurrence(r, after), '2026-12-08');
  assert.equal(overdueOccurrence(s, after), null);
  // A skipped day of "Remind every day" still counts: the other days remind until it is done.
  const w = {
    ...r,
    repeat: 'once' as const,
    date: '2026-12-08',
    from: { kind: 'before' as const, n: 2, unit: 'day' as const },
  };
  assert.equal(overdueOccurrence(skip(w, ['2026-12-08']), after), '2026-12-08');
});

test('yearly: skipping this year moves it to next year and keeps it armed', () => {
  const y = item({ id: 'y', kind: 'reminder', date: '2026-12-25', time: 8 * 60, repeat: 'yearly' });
  const m = skipMenu(y, NOW);
  assert.deepEqual(m.next?.keys, ['2026-12-25']);
  const s = skip(y, m.next!.keys);
  assert.equal(wallClock(nextRing(s, NOW)!.at), '2027-12-25 08:00');
  assert.deepEqual(walls(s), ['2027-12-25 08:00 main']);
  assert.equal(skippingLabel(s, NOW), 'Skipping Fri 25 Dec 8:00 AM');
});

test('skip list stays tidy', () => {
  let s = daily;
  for (let d = 0; d < 50; d++) s = skip(s, [addDays('2027-01-01', d)]);
  s = skip(s, ['2027-02-15']);
  assert.equal(new Set(s.skip).size, s.skip!.length);
  assert.equal(s.skip!.length, 40);
  // The newest are kept.
  assert.equal(s.skip![39], addDays('2027-01-01', 49));
  assert.equal(skipWhen(new Date(2026, 11, 8, 7, 0), NOW), 'Tue 7:00 AM');
  assert.equal(skipWhen(new Date(2026, 11, 14, 7, 0), NOW), 'Mon 14 Dec 7:00 AM');
});

console.log(`skip tests: ${passed} passed`);
