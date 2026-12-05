// Run: npx tsx tests/problems.test.ts
import assert from 'node:assert/strict';

import { addProblem, describeError, formatReport, MAX_PROBLEMS, parseProblems, type Problem } from '../src/lib/problemLog';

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

test('errors, strings and odd values become readable messages', () => {
  assert.equal(describeError(new Error('boom')).message, 'boom');
  assert.equal(describeError(new TypeError('bad type')).message, 'TypeError: bad type');
  assert.ok(describeError(new Error('x')).stack);
  assert.equal(describeError('plain words').message, 'plain words');
  assert.equal(describeError({ code: 7 }).message, '{"code":7}');
  assert.equal(describeError(null).message, 'null');
  assert.equal(describeError(undefined).message, 'undefined');
});

test('newest first, repeats fold into a count', () => {
  let list: Problem[] = [];
  list = addProblem(list, 'Setting alarms', new Error('denied'), false, 1000);
  list = addProblem(list, 'Reading sounds', new Error('missing'), false, 2000);
  list = addProblem(list, 'Setting alarms', new Error('denied'), false, 3000);
  assert.equal(list.length, 2);
  assert.equal(list[0].where, 'Setting alarms');
  assert.equal(list[0].count, 2);
  assert.equal(list[0].first, 1000);
  assert.equal(list[0].at, 3000);
  assert.equal(list[1].where, 'Reading sounds');
});

test('a crash marks the entry as closing the app', () => {
  let list = addProblem([], 'Error', new Error('x'), false, 1);
  list = addProblem(list, 'Error', new Error('x'), true, 2);
  assert.equal(list[0].fatal, true);
});

test('the log never grows past its limit', () => {
  let list: Problem[] = [];
  for (let i = 0; i < MAX_PROBLEMS + 10; i++) list = addProblem(list, 'Error', new Error(`e${i}`), false, i);
  assert.equal(list.length, MAX_PROBLEMS);
  assert.equal(list[0].message, `e${MAX_PROBLEMS + 9}`);
});

test('stored logs are read safely', () => {
  const list = addProblem([], 'Error', new Error('saved'), false, 5);
  assert.deepEqual(parseProblems(JSON.stringify(list)), list);
  assert.deepEqual(parseProblems(null), []);
  assert.deepEqual(parseProblems('not json'), []);
  assert.deepEqual(parseProblems('{"a":1}'), []);
  assert.deepEqual(parseProblems('[{"where":"x"},{"where":"ok","message":"m","at":3}]').length, 1);
});

test('report lists what, when, how often', () => {
  let list = addProblem([], 'Setting alarms', new Error('denied'), false, 1000);
  list = addProblem(list, 'Setting alarms', new Error('denied'), true, 2000);
  const text = formatReport(list, { app: 'Celestial 1.0.0 · build abc · Update 3', phone: 'Phone · Android 16', now: 3000 }, (ms) => `t${ms}`);
  assert.match(text, /^Celestial problem report/);
  assert.match(text, /Celestial 1\.0\.0 · build abc · Update 3/);
  assert.match(text, /1\. t2000 · Setting alarms \(2 times, first t1000\) · app closed/);
  assert.match(text, / {3}denied/);
  const none = formatReport([], { app: 'a', phone: 'p', now: 0 }, String);
  assert.match(none, /No problems recorded\./);
});

console.log(`problem log tests: ${passed} passed`);
