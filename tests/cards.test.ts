// Run: npx tsx tests/cards.test.ts
import assert from 'node:assert/strict';

import { newItem } from '../src/lib/defaults';
import type { Item, QuickTask } from '../src/lib/types';
import { itemCards, linkedToNote, taskCards, taskWhen } from '../src/notes/cards';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  void name;
}

const NOW = new Date(2026, 11, 18, 20, 0);
const at = (kind: Item['kind'], over: Partial<Item>): Item => ({ ...newItem(kind, NOW), ...over });

test('alarm cards: time, name and when it rings; off; gone', () => {
  const gym = at('alarm', { id: 'a1', name: 'Gym', time: 7 * 60, repeat: 'daily', date: '2026-12-19' });
  const rent = at('reminder', { id: 'r1', name: 'Pay rent', time: 21 * 60, repeat: 'once', date: '2026-12-20' });
  const off = at('alarm', { id: 'a2', name: '', time: 6 * 60, enabled: false });
  const cards = itemCards(['a1', 'r1', 'a2', 'zz'], [gym, rent, off], NOW);
  assert.deepEqual(cards[0], { id: 'a1', kind: 'alarm', time: '7:00 AM', line: 'Gym · Daily', state: 'ok' });
  assert.deepEqual(cards[1], { id: 'r1', kind: 'reminder', time: '9:00 PM', line: 'Pay rent · Sun 20 Dec', state: 'ok' });
  assert.deepEqual(cards[2], { id: 'a2', kind: 'alarm', time: '6:00 AM', line: 'Alarm · Off', state: 'off' });
  assert.equal(cards[3].state, 'gone');
});

test("beside a note's folder: alarms made from it or linked to it, then its open tasks", () => {
  const made = at('reminder', { id: 'r1', noteId: 'n1', time: 21 * 60, repeat: 'once', date: '2026-12-19' });
  const linked = at('alarm', { id: 'a1', noteIds: ['n0', 'n1'], enabled: false });
  const other = at('alarm', { id: 'a2', noteIds: ['n2'] });
  const task = (id: string, text: string, noteId: string | null, done = false): QuickTask => ({ id, text, day: null, done, doneAt: null, createdAt: 1, order: 1, noteId });
  const list = linkedToNote('n1', [made, linked, other], [task('t1', 'Bags', 'n1'), task('t2', 'Old', 'n1', true), task('t3', 'Else', 'n2')], NOW);
  assert.deepEqual(list, [
    { id: 'r1', kind: 'reminder', label: 'Tomorrow, 9:00 PM' },
    { id: 'a1', kind: 'alarm', label: 'Off' },
    { id: 't1', kind: 'task', label: 'Bags' },
  ]);
});

test('tasks on cards and marks: words, done, when (own time, day, overdue), gone', () => {
  const task = (id: string, day: string | null, done = false): QuickTask => ({ id, text: `Task ${id}`, day, done, doneAt: null, createdAt: 1, order: 1 });
  const timed = at('reminder', { id: 'r9', taskId: 'tt', time: 7 * 60, repeat: 'once', date: '2026-12-19' });
  const all = [task('tt', '2026-12-19'), task('td', '2026-12-21'), task('to', '2026-12-16'), task('tn', null), task('tx', '2026-12-16', true)];
  assert.equal(taskWhen(all[0], [timed], NOW), 'Tomorrow · 7:00 AM');
  assert.equal(taskWhen(all[1], [], NOW), 'Mon 21 Dec');
  assert.equal(taskWhen(all[2], [], NOW), 'Overdue · Wed 16 Dec');
  assert.equal(taskWhen(all[3], [], NOW), '');
  assert.equal(taskWhen(all[4], [], NOW), 'Wed 16 Dec');
  const cards = taskCards(['tx', 'gone'], all, [timed], NOW);
  assert.deepEqual(cards[0], { id: 'tx', text: 'Task tx', done: true, when: 'Wed 16 Dec', state: 'ok' });
  assert.equal(cards[1].state, 'gone');
});

console.log(`cards: ${passed} passed`);
