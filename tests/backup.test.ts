// Run: npx tsx tests/backup.test.ts
import assert from 'node:assert/strict';

import { countsLine, makeBackup, normalizeItem, parseBackup, type BackupData } from '../src/lib/backup';
import { newItem } from '../src/lib/defaults';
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

const NOW = new Date(2026, 11, 5, 18, 55, 0);

function sample(): BackupData {
  const wake: Item = {
    ...newItem('alarm', NOW),
    id: 'i1',
    name: 'Wake up “early”',
    date: '2026-12-06',
    time: 390,
    lead: 45,
    gap: 15,
    pins: [90],
    repeat: 'weekdays',
    tagId: 'mill',
    lines: [
      { id: 'l1', text: 'Shoes by the door', type: 'task', level: 0, done: false },
      { id: 'l2', text: 'Socks', type: 'task', level: 1, done: true },
    ],
    done: ['2026-12-04'],
    tasksFor: '2026-12-04',
  };
  const bill: Item = {
    ...newItem('reminder', NOW),
    id: 'i2',
    name: 'Pay electricity bill',
    date: '2026-12-10',
    time: 600,
    from: { kind: 'before', n: 3, unit: 'day' },
    until: { kind: 'after', n: 1, unit: 'day' },
    ringLikeAlarm: true,
    taskId: 't1',
  };
  return {
    items: [wake, bill],
    tags: [{ id: 'mill', name: 'Mill', color: '#4C7DF0' }],
    sliderHint: { alarm: true, pre: false },
    tasks: [{ id: 't1', text: 'Call the broker', day: '2026-12-19', done: false, doneAt: null, createdAt: 5, order: 1 }],
  };
}

test('round trip keeps every field', () => {
  const data = sample();
  const parsed = parseBackup(makeBackup(data, NOW));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.data, data);
  assert.equal(parsed.skipped, 0);
  assert.equal(parsed.madeAt?.getTime(), NOW.getTime());
});

test('words around the backup are ignored', () => {
  const text = `Celestial backup:\n${makeBackup(sample(), NOW)}\nsent from my phone`;
  const parsed = parseBackup(text);
  assert.equal(parsed.ok, true);
});

test('curly quotes from a notes app are repaired', () => {
  const json = makeBackup({ ...sample(), items: [{ ...sample().items[1], name: 'Bill' }] }, NOW);
  const curly = json.replace(/"/g, (_m, i: number) => (i % 2 ? '”' : '“'));
  const parsed = parseBackup(curly);
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.data.items[0].name, 'Bill');
});

test('curly quotes inside names survive when the JSON is intact', () => {
  const parsed = parseBackup(makeBackup(sample(), NOW));
  assert.equal(parsed.ok && parsed.data.items[0].name, 'Wake up “early”');
});

test('empty, junk and other apps are refused with a reason', () => {
  const empty = parseBackup('   ');
  assert.equal(empty.ok, false);
  assert.match(!empty.ok ? empty.reason : '', /empty/);
  const junk = parseBackup('hello there');
  assert.equal(junk.ok, false);
  const other = parseBackup('{"app":"notes","kind":"backup","data":{}}');
  assert.equal(other.ok, false);
});

test('a backup from a newer app version is refused', () => {
  const parsed = parseBackup('{"app":"celestial","kind":"backup","version":99,"data":{"items":[],"tags":[]}}');
  assert.equal(parsed.ok, false);
  assert.match(!parsed.ok ? parsed.reason : '', /newer/);
});

test('broken items are left out and counted, good ones kept', () => {
  const good = sample().items[0];
  const text = JSON.stringify({
    app: 'celestial',
    kind: 'backup',
    version: 1,
    madeAt: NOW.toISOString(),
    data: {
      items: [good, { id: 'x', kind: 'alarm', date: 'tomorrow', time: 400 }, { kind: 'alarm' }, 'nonsense'],
      tags: [],
      sliderHint: { alarm: true, pre: true },
    },
  });
  const parsed = parseBackup(text);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.data.items.length, 1);
  assert.equal(parsed.skipped, 3);
  // its tag is not in the backup, so it loses the tag instead of pointing nowhere
  assert.equal(parsed.data.items[0].tagId, null);
});

test('missing fields get the app defaults', () => {
  const item = normalizeItem({ id: 'old', kind: 'reminder', date: '2026-12-08', time: 545 });
  assert.ok(item);
  if (!item) return;
  const base = newItem('reminder');
  assert.equal(item.time, 545);
  assert.deepEqual(item.snooze, base.snooze);
  assert.deepEqual(item.sound, base.sound);
  assert.deepEqual(item.mission, base.mission);
  assert.equal(item.repeat, 'once');
  assert.deepEqual(item.lines, []);
  assert.equal(item.enabled, true);
});

test('bad values inside a good item are replaced, not trusted', () => {
  const item = normalizeItem({
    id: 'a',
    kind: 'alarm',
    date: '2026-12-08',
    time: 400.4,
    lead: -10,
    gap: 0,
    repeat: 'sometimes',
    energy: 7,
    custom: { freq: 'hourly', every: 0, weekdays: [1, 9, 'x'], monthDays: [0, 31], months: [12, 3] },
    from: { kind: 'before', n: -1, unit: 'day' },
    until: { kind: 'date', date: '8 Dec' },
    mission: { type: 'dance', level: 9, rounds: 0, sentences: ['ok', 3] },
    snooze: { minutes: 0, times: -2 },
    sound: { main: '', pre: 'raw:chime', rising: 'yes', vibrate: false },
    lines: [{ id: 'l', text: 'ok', type: 'weird', level: 5, done: 'no' }, { text: 'no id' }],
  });
  assert.ok(item);
  if (!item) return;
  const base = newItem('alarm');
  assert.equal(item.time, 400);
  assert.equal(item.lead, base.lead);
  assert.equal(item.gap, base.gap);
  assert.equal(item.repeat, 'once');
  assert.equal(item.energy, null);
  assert.deepEqual(item.custom, { freq: 'weekly', every: 1, weekdays: [1], monthDays: [31], months: [3] });
  assert.deepEqual(item.from, { kind: 'none' });
  assert.deepEqual(item.until, { kind: 'event' });
  assert.deepEqual(item.mission, { type: 'none', level: 3, rounds: 3, sentences: ['ok'] });
  assert.deepEqual(item.snooze, { minutes: base.snooze.minutes, times: base.snooze.times });
  assert.deepEqual(item.sound, { main: base.sound.main, pre: 'raw:chime', rising: base.sound.rising, vibrate: false });
  assert.deepEqual(item.lines, [{ id: 'l', text: 'ok', type: 'text', level: 0, done: false }]);
});

test('duplicate ids keep the last copy', () => {
  const a = { ...sample().items[1], name: 'first' };
  const b = { ...sample().items[1], name: 'second' };
  const parsed = parseBackup(makeBackup({ ...sample(), items: [a, b] }, NOW));
  assert.equal(parsed.ok && parsed.data.items.length, 1);
  assert.equal(parsed.ok && parsed.data.items[0].name, 'second');
});

test('counts line reads naturally', () => {
  assert.equal(countsLine(sample()), '1 alarm · 1 reminder · 1 tag');
  assert.equal(countsLine({ items: [], tags: [], sliderHint: { alarm: true, pre: true } }), '0 alarms · 0 reminders · 0 tags');
});

test('notes and folders travel in the backup; broken ones are left out; old backups have none', () => {
  const data: BackupData = {
    ...sample(),
    notes: {
      folders: [
        { id: 'inbox', parentId: null, name: 'Inbox', kind: 'inbox', color: '#FFC93D', favourite: true, favOrder: 0, createdAt: 1, updatedAt: 1 },
        { id: 'p', parentId: null, name: 'Philosophy', kind: 'folder', color: '#3F80FF', favourite: false, favOrder: 0, createdAt: 2, updatedAt: 2 },
        { id: 'templates', parentId: null, name: 'Templates', kind: 'templates', color: '#8E6BD8', favourite: false, favOrder: 0, createdAt: 3, updatedAt: 3 },
      ],
      notes: [
        {
          id: 'n1',
          folderId: 'p',
          title: 'Is discipline a skill?',
          html: '<p>Mostly a habit</p>',
          text: 'Mostly a habit',
          font: 'serif',
          tags: '',
          checks: 0,
          checked: 0,
          pinnedIn: ['p'],
          pinHome: false,
          inTasks: false,
          taskColor: '',
          createdAt: 5,
          updatedAt: 6,
          deletedAt: null,
        },
      ],
    },
  };
  const text = makeBackup(data, NOW);
  const broken = text.replace('"notes":[{', '"notes":[{"id":""},{');
  const parsed = parseBackup(broken);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.data.notes, data.notes);
  assert.equal(parsed.skipped, 1);
  // Inbox and Templates aren't counted as folders.
  assert.equal(countsLine(parsed.data), '1 alarm · 1 reminder · 1 tag · 1 note · 1 folder');
  // Backups from before Update 22 marked a note pinned in its own folder.
  const legacy = text.replace('"pinnedIn":["p"]', '"pinFolder":true');
  const fromLegacy = parseBackup(legacy);
  assert.ok(fromLegacy.ok && fromLegacy.data.notes?.notes[0].pinnedIn[0] === 'p');
  const old = JSON.parse(makeBackup(sample(), NOW));
  old.version = 1;
  const parsedOld = parseBackup(JSON.stringify(old));
  assert.equal(parsedOld.ok && parsedOld.data.notes, undefined);
});

test('web highlights keep their notes in a backup (older backups have none)', () => {
  const h = { id: 'w1', url: 'https://agrowon.com/a', title: 'A', quote: 'Arrivals fell', prefix: '', suffix: '', color: 'green', note: 'ask Ramesh', createdAt: 3 };
  const data: BackupData = { ...sample(), notes: { folders: [], notes: [], webHighlights: [h] } };
  const parsed = parseBackup(makeBackup(data, NOW));
  assert.ok(parsed.ok && parsed.data.notes?.webHighlights?.[0].note === 'ask Ramesh');
  const old = makeBackup(data, NOW).replace(',"note":"ask Ramesh"', '');
  const parsedOld = parseBackup(old);
  assert.ok(parsedOld.ok && parsedOld.data.notes?.webHighlights?.[0].note === '');
});

test('an alarm made from a note keeps its link to the note', () => {
  const item = { ...newItem('reminder', NOW), id: 'r1', noteId: 'note-7' };
  assert.equal(normalizeItem(JSON.parse(JSON.stringify(item)))?.noteId, 'note-7');
  assert.equal(normalizeItem({ ...item, noteId: '' })?.noteId, undefined);
});

test("an alarm's linked notes and a task's note come back from a backup", () => {
  const item = { ...newItem('alarm', NOW), id: 'a1', noteIds: ['n1', 'n2', 'n1', '', 7] } as unknown as Item;
  assert.deepEqual(normalizeItem(JSON.parse(JSON.stringify(item)))?.noteIds, ['n1', 'n2']);
  assert.equal(normalizeItem({ ...item, noteIds: [] })?.noteIds, undefined);
  assert.deepEqual(normalizeItem({ ...item, taskIds: ['t1', 't1', 3, 't2'] } as unknown as Item)?.taskIds, ['t1', 't2']);
  const data: BackupData = { items: [], tasks: [{ id: 't9', text: 'Bags', day: null, done: false, doneAt: null, createdAt: 1, order: 1, noteId: 'n4' }] };
  const back = parseBackup(makeBackup(data, NOW));
  assert.ok(back.ok && back.data.tasks?.[0].noteId === 'n4');
});

test('revision (schedules, plans, reminder times) and the browser travel in a backup', () => {
  const data = {
    items: [],
    tags: [],
    sliderHint: { alarm: true, pre: true },
    tasks: [],
    revisionTimes: [540, 1260, 5000],
    browser: { bookmarks: [{ url: 'https://aishwaryarice.org', title: 'Aishwarya', at: 1 }], history: [] },
    notes: {
      folders: [],
      notes: [],
      revisions: [{ id: 'n1', revise: '{"plan":"p1","step":1}', next: '2026-12-21' }, { id: 7 }],
      plans: [{ id: 'p1', name: 'Exams', gaps: '[7,12,18]', after: 'double', every: 0, is_default: 1, created_at: 1, updated_at: 2 }],
    },
  } as unknown as BackupData;
  const back = parseBackup(makeBackup(data, NOW));
  assert.ok(back.ok);
  if (!back.ok) return;
  assert.deepEqual(back.data.revisionTimes, [540, 1260], 'a time past midnight is dropped');
  assert.equal((back.data.browser?.bookmarks as unknown[]).length, 1);
  assert.deepEqual(back.data.notes?.revisions, [{ id: 'n1', revise: '{"plan":"p1","step":1}', next: '2026-12-21' }]);
  assert.equal(back.data.notes?.plans?.[0].name, 'Exams');
  assert.equal(back.data.notes?.plans?.[0].is_default, 1);
  assert.equal(back.skipped, 1, 'the broken schedule is counted as skipped');
});

console.log(`backup tests: ${passed} passed`);
