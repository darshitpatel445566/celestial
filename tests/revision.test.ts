// Run: npx tsx tests/revision.test.ts  (plans, steps, labels and reminder times for revision)
import assert from 'node:assert/strict';

import {
  advance,
  dayStrip,
  describe,
  gapsParts,
  previewDates,
  revisionDates,
  rowDates,
  stepLabel,
  dueLabel,
  dueOf,
  gapAt,
  nextLabel,
  parseGaps,
  previewText,
  reminderSlots,
  scheduleOf,
  standingOf,
  startRevise,
  validSchedule,
  type Schedule,
} from '../src/notes/revision';

let n = 0;
const ok = (c: () => void) => (c(), n++);

const every10: Schedule = { gaps: [10], after: 'every', every: 10 };
const thrice: Schedule = { gaps: [10, 10, 10], after: 'stop', every: 0 };
const custom: Schedule = { gaps: [7, 14, 18], after: 'double', every: 0 };
const thenEvery: Schedule = { gaps: [7, 14, 18], after: 'every', every: 30 };

// Gaps and due days
ok(() => assert.deepEqual([0, 1, 2, 5].map((s) => gapAt(every10, s)), [10, 10, 10, 10]));
ok(() => assert.deepEqual([0, 1, 2, 3].map((s) => gapAt(thrice, s)), [10, 10, 10, null]));
ok(() => assert.deepEqual([0, 1, 2, 3, 4, 5].map((s) => gapAt(custom, s)), [7, 14, 18, 36, 72, 144]));
ok(() => assert.deepEqual([2, 3, 4].map((s) => gapAt(thenEvery, s)), [18, 30, 30]));
ok(() => assert.equal(gapAt({ gaps: [3000], after: 'double', every: 0 }, 1), 3650, 'doubling stops at ten years'));
ok(() => assert.equal(dueOf(custom, { step: 0, from: '2026-12-19' }), '2026-12-26', 'the first counts from the start'));
ok(() => assert.equal(dueOf(custom, { step: 1, from: '2026-12-28' }), '2027-01-11'));
ok(() => assert.equal(dueOf(thrice, { step: 3, from: '2027-01-01' }), null, 'ended'));

// Done and Skip both count the next gap from the day they are pressed
const r0 = startRevise('2026-12-19', { plan: 'p1' });
ok(() => assert.deepEqual(r0, { plan: 'p1', step: 0, from: '2026-12-19', done: 0, skipped: 0, start: '2026-12-19' }));
const r1 = advance(r0, '2026-12-28', 'done');
ok(() => assert.deepEqual([r1.step, r1.from, r1.done, r1.skipped, r1.last?.how], [1, '2026-12-28', 1, 0, 'done']));
const r2 = advance(r1, '2027-01-02', 'skip');
ok(() => assert.deepEqual([r2.step, r2.from, r2.done, r2.skipped, r2.last?.how], [2, '2027-01-02', 1, 1, 'skip']));
ok(() => assert.equal(nextLabel(r2), '3rd revision'));

// A plan's own schedule, a note's own, a deleted plan's copy
const plans = new Map([['p1', every10]]);
ok(() => assert.equal(scheduleOf(r0, plans), every10));
ok(() => assert.equal(scheduleOf({ ...r0, plan: undefined, own: custom }, plans), custom));
ok(() => assert.equal(scheduleOf({ ...r0, plan: 'gone', own: thrice }, plans), thrice));
ok(() => assert.equal(scheduleOf({ ...r0, plan: 'gone' }, plans), null));

// Words
ok(() => assert.equal(describe(every10), 'Every 10 days'));
ok(() => assert.equal(describe(thrice), 'Every 10 days, 3 times'));
ok(() => assert.equal(describe({ gaps: [1], after: 'stop', every: 0 }), 'Once, after 1 day'));
ok(() => assert.equal(describe(custom), 'After 7, 14, 18 days, then doubling'));
ok(() => assert.equal(describe(thenEvery), 'After 7, 14, 18 days, then every 30 days'));
ok(() => assert.equal(describe({ gaps: [7, 14], after: 'stop', every: 0 }), 'After 7, 14 days, then stop'));
ok(() => assert.equal(previewText(custom), 'On day 7, 21, 39, 75, 147, 291, …'));
ok(() => assert.equal(previewText(thrice), 'On day 10, 20, 30, then it stops'));

// Typing gaps
ok(() => assert.deepEqual(parseGaps(' 7, 14 18;30 '), { gaps: [7, 14, 18, 30] }));
ok(() => assert.ok('error' in parseGaps('')));
ok(() => assert.ok('error' in parseGaps('7, two')));
ok(() => assert.ok('error' in parseGaps('0')));
ok(() => assert.ok('error' in parseGaps('5000')));
ok(() => assert.ok(validSchedule(custom) && validSchedule(every10)));
ok(() => assert.ok(!validSchedule({ gaps: [7], after: 'every', every: 0 })));
ok(() => assert.ok(!validSchedule({ gaps: [], after: 'stop', every: 0 })));

// Late, today, later
const now = new Date(2026, 11, 19, 9, 30);
ok(() => assert.deepEqual(['2026-12-17', '2026-12-19', '2026-12-20', null].map((d) => standingOf(d, '2026-12-19')), ['late', 'today', 'later', 'finished']));
ok(() => assert.deepEqual(['2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20', '2026-12-24'].map((d) => dueLabel(d, now)), ['2 days late', '1 day late', 'Today', 'Tomorrow', 'Thu 24 Dec']));

// Reminder times: only the ones still ahead, notes due by then, late ones first, the next time for Snooze
const notes = [
  { id: 'a', title: 'Life principles', due: '2026-12-19' },
  { id: 'b', title: 'Paddy grading', due: '2026-12-17' },
  { id: 'c', title: 'GST rules', due: '2026-12-21' },
];
const slots = reminderSlots(notes, [1200, 420, 600, 780, 960, 600], now, 3);
ok(() => assert.deepEqual(slots.slice(0, 4).map((s) => s.at.getHours()), [10, 13, 16, 20], 'today: 7 AM is past'));
ok(() => assert.deepEqual(slots[0].notes.map((x) => [x.id, x.late]), [['b', 2], ['a', 0]]));
ok(() => assert.equal(slots.length, 4 + 5 + 5));
ok(() => assert.deepEqual(slots[3].next, new Date(2026, 11, 20, 7, 0), 'after 8 PM, the next is 7 AM tomorrow'));
ok(() => assert.deepEqual(slots[4].notes.map((x) => [x.id, x.late]), [['b', 3], ['a', 1]], 'not done: late the next day'));
ok(() => assert.deepEqual(slots[9].notes.map((x) => x.id), ['b', 'a', 'c'], 'the 21st adds GST rules'));
ok(() => assert.deepEqual(reminderSlots([], [420], now), []));
ok(() => assert.deepEqual(reminderSlots([{ id: 'x', title: 'X', due: '2027-02-01' }], [420], now, 7), [], 'nothing due within the days ahead'));
// Far ahead: a due day's own reminders; late ones carried only for the first days
const far = reminderSlots([{ id: 'late', title: 'L', due: '2026-12-18' }, { id: 'x', title: 'X', due: '2027-01-30' }], [420, 1200], now, 60, 7);
ok(() => assert.equal(far.filter((sl) => sl.day < '2026-12-26').length, 1 + 2 * 6, 'late: today 8 PM, then 6 more days'));
ok(() => assert.deepEqual(far.filter((sl) => sl.day >= '2026-12-26').map((sl) => [sl.day, sl.notes.map((x) => x.id).join()]), [['2027-01-30', 'x'], ['2027-01-30', 'x']]));

// Dates first: a note's days, behind it, now and coming
const learning: Schedule = { gaps: [7, 12, 18], after: 'double', every: 0 };
const paddy = advance(startRevise('2026-11-28', { plan: 'p' }), '2026-12-05', 'done', '2026-12-05');
const dates = revisionDates(paddy, learning, now, 3);
ok(() =>
  assert.deepEqual(
    dates.map((e) => [e.kind, e.day, e.short, e.gapAfter]),
    [
      ['start', '2026-11-28', '', '+7 days'],
      ['done', '2026-12-05', 'done', '+12 days'],
      ['late', '2026-12-17', '2 days late', '+18 days, from the day you mark it'],
      ['future', '2027-01-06', '', '+36 days (doubling)'],
      ['future', '2027-02-11', '', '+72 days (doubling)'],
      ['future', '2027-04-24', '', ''],
    ]
  )
);
ok(() => assert.deepEqual([dates[1].long, dates[2].long, dates[3].long], ['Done on its day', '2 days late · reminding you each day', 'if you mark the 2nd today']));
ok(() => assert.deepEqual(rowDates(dates).map((e) => e.day), ['2026-12-05', '2026-12-17', '2027-01-06', '2027-02-11']));
const lateDone = advance(paddy, '2026-12-19', 'done', '2026-12-17');
ok(() => assert.equal(revisionDates(lateDone, learning, now)[2].long, 'Done, 2 days late'));
ok(() => assert.equal(revisionDates(lateDone, learning, now)[3].kind, 'next'));
// Ends: the last one is marked, and a finished note shows what is behind it
const twice: Schedule = { gaps: [3, 4], after: 'stop', every: 0 };
const t1 = startRevise('2026-12-12', { own: twice });
ok(() => assert.deepEqual(revisionDates(t1, twice, now).map((e) => [e.kind, e.short]), [['start', ''], ['late', '4 days late'], ['future', 'last']]));
const t3 = advance(advance(t1, '2026-12-15', 'done', '2026-12-15'), '2026-12-19', 'skip', '2026-12-19');
ok(() => assert.deepEqual(rowDates(revisionDates(t3, twice, now)).map((e) => e.kind), ['done', 'skip']));
ok(() => assert.equal(stepLabel(t3, twice, null), 'all 2 done'));
ok(() => assert.equal(stepLabel(paddy, learning, '2026-12-17'), '2nd revision'));
ok(() => assert.equal(stepLabel(t1, twice, '2026-12-15'), '1st of 2'));
// Older revisions (before dates were kept) still show their last Done / Skip
const older: Revise = { plan: 'p', step: 2, from: '2026-12-09', done: 1, skipped: 1, last: { day: '2026-12-09', how: 'skip' } };
ok(() => assert.deepEqual(revisionDates(older, every10, now).slice(0, 2).map((e) => [e.kind, e.name]), [['skip', '2nd revision'], ['today', '3rd revision']]));
// The gaps as numbers
ok(() => assert.deepEqual(gapsParts(learning), { numbers: '7 · 12 · 18', rest: 'days, then doubling' }));
ok(() => assert.deepEqual(gapsParts(every10), { numbers: 'Every 10', rest: 'days' }));
ok(() => assert.deepEqual(gapsParts(thrice), { numbers: 'Every 10', rest: 'days, 3 times' }));
ok(() => assert.deepEqual(gapsParts(thenEvery), { numbers: '7 · 14 · 18', rest: 'days, then every 30 days' }));
ok(() => assert.deepEqual(gapsParts({ gaps: [7], after: 'stop', every: 0 }), { numbers: '7', rest: 'days, then stop' }));
// A plan's days from today, and the next two weeks
ok(() => assert.equal(previewDates(learning, '2026-12-19', now, 4), 'Sat 26 Dec, Thu 7 Jan 2027, Mon 25 Jan 2027, Tue 2 Mar 2027, …'));
ok(() => assert.equal(previewDates(twice, '2026-12-19', now), 'Tue 22 Dec, Sat 26 Dec, then it stops'));
const strip = dayStrip(['2026-12-17', '2026-12-19', '2026-12-19', '2026-12-21', null], now, 14);
ok(() => assert.deepEqual([strip.length, strip[0], strip[2]], [14, { day: '2026-12-19', due: 2, late: 1 }, { day: '2026-12-21', due: 1, late: 0 }]));

console.log(`revision: ${n} passed`);
