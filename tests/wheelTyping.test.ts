// Run: npx tsx tests/wheelTyping.test.ts
import assert from 'node:assert/strict';

import { activeSlot, maxDigits, nearest, splitDigits, typedValues, type TypeSlot } from '../src/ui/wheelTyping';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  void name;
}

const HOUR: TypeSlot = { value: 9, min: 1, max: 12 };
const MIN: TypeSlot = { value: 15, min: 0, max: 59 };
const TIME = [HOUR, MIN];

test('the time wheel: hour first, then minutes, like the iPhone', () => {
  assert.deepEqual(splitDigits('730', TIME), ['7', '30']);
  assert.deepEqual(splitDigits('1030', TIME), ['10', '30']);
  assert.deepEqual(splitDigits('155', TIME), ['1', '55']);
  assert.deepEqual(splitDigits('0730', TIME), ['07', '30']);
  assert.deepEqual(splitDigits('12', TIME), ['12', '']);
  assert.deepEqual(splitDigits('7305', TIME), ['7', '30'], 'extra digits are left out');
  assert.deepEqual(splitDigits('76', TIME), ['7', '6']);
  assert.deepEqual(splitDigits('7a3-0', TIME), ['7', '30'], 'only digits count');
});

test('values while typing: what is not typed yet keeps its value', () => {
  assert.deepEqual(typedValues('', TIME, [9, 15]), [9, 15]);
  assert.deepEqual(typedValues('7', TIME, [9, 15]), [7, 15]);
  assert.deepEqual(typedValues('73', TIME, [9, 15]), [7, 3]);
  assert.deepEqual(typedValues('730', TIME, [9, 15]), [7, 30]);
  // The 0 of "07" waits for the next digit; "00" is too small and becomes the smallest hour.
  assert.deepEqual(typedValues('0', TIME, [9, 15]), [9, 15]);
  assert.deepEqual(typedValues('00', TIME, [9, 15]), [1, 15]);
  assert.deepEqual(typedValues('1', TIME, [9, 15]), [1, 15]);
  assert.deepEqual(typedValues('11', TIME, [9, 15]), [11, 15]);
});

test('the line shows where the next digit goes', () => {
  assert.equal(activeSlot(splitDigits('', TIME), TIME), 0);
  assert.equal(activeSlot(splitDigits('1', TIME), TIME), 0, '1 could still be 10, 11 or 12');
  assert.equal(activeSlot(splitDigits('7', TIME), TIME), 1, '7 is a whole hour');
  assert.equal(activeSlot(splitDigits('75', TIME), TIME), 1, '5 could still be 50–59');
  assert.equal(activeSlot(splitDigits('730', TIME), TIME), -1);
});

test('lists with gaps take the nearest allowed value (snooze length)', () => {
  const SNOOZE: TypeSlot = { value: 10, min: 1, max: 60, allowed: [...Array.from({ length: 30 }, (_, i) => i + 1), 45, 60] };
  const TIMES: TypeSlot = { value: 3, min: 0, max: 10 };
  assert.deepEqual(typedValues('40', [SNOOZE, TIMES], [10, 3]), [45, 3]);
  assert.deepEqual(typedValues('552', [SNOOZE, TIMES], [10, 3]), [60, 2]);
  assert.deepEqual(typedValues('15', [SNOOZE, TIMES], [10, 3]), [15, 3]);
  assert.deepEqual(typedValues('100', [SNOOZE, TIMES], [10, 3]), [10, 0], '10 minutes, 0 times');
  assert.equal(nearest(37, [30, 45]), 30);
  assert.equal(nearest(38, [30, 45]), 45);
  assert.equal(maxDigits([SNOOZE, TIMES]), 4);
});

test('one-number wheels (rounds, every, how many, gap)', () => {
  const ROUNDS: TypeSlot = { value: 3, min: 1, max: 30 };
  assert.deepEqual(typedValues('5', [ROUNDS], [3]), [5]);
  assert.deepEqual(typedValues('25', [ROUNDS], [3]), [25]);
  assert.deepEqual(typedValues('9', [ROUNDS], [3]), [9]);
  assert.deepEqual(typedValues('39', [ROUNDS], [3]), [3], '3 could start 30 but 39 is too big: the 9 has nowhere to go');
  const GAP: TypeSlot = { value: 15, min: 1, max: 120, allowed: [...Array.from({ length: 60 }, (_, i) => i + 1), 75, 90, 120] };
  assert.deepEqual(typedValues('80', [GAP], [15]), [75]);
  assert.deepEqual(typedValues('100', [GAP], [15]), [90]);
  assert.deepEqual(typedValues('120', [GAP], [15]), [120]);
});

console.log(`wheelTyping: ${passed} passed`);
