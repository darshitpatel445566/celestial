// Run: npx tsx tests/pieces.test.ts
import assert from 'node:assert/strict';

import { bytesOf, checkedBytes, Pieces } from '../src/notes/pdf/pieces';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  void name;
}

test('three pieces: done only after the third (build 30 stopped after the first)', () => {
  const p = new Pieces();
  assert.equal(p.add(0, 3, 'AAAA'), false);
  assert.equal(p.add(1, 3, 'BBBB'), false);
  assert.equal(p.add(2, 3, 'CC=='), true);
  const all = p.take();
  assert.deepEqual(all, ['AAAA', 'BBBB', 'CC==']);
  assert.equal(checkedBytes(all), 3 + 3 + 1);
});

test('one piece is done at once', () => {
  const p = new Pieces();
  assert.equal(p.add(0, 1, 'AAAA'), true);
  assert.deepEqual(p.take(), ['AAAA']);
});

test('a piece sent twice is counted once; a piece out of range or not text is ignored', () => {
  const p = new Pieces();
  assert.equal(p.add(0, 3, 'AAAA'), false);
  assert.equal(p.add(1, 3, 'BBBB'), false);
  assert.equal(p.add(1, 3, 'BBBB'), false);
  assert.equal(p.add(5, 3, 'EEEE'), false);
  assert.equal(p.add(2, 3, undefined), false);
  assert.equal(p.add(2, 4, 'CCCC'), false);
  assert.equal(p.add(2, 3, 'CCCC'), true);
  assert.deepEqual(p.take(), ['AAAA', 'BBBB', 'CCCC']);
});

test('a new first piece starts afresh', () => {
  const p = new Pieces();
  p.add(0, 2, 'AAAA');
  assert.equal(p.add(0, 1, 'DDDD'), true);
  assert.deepEqual(p.take(), ['DDDD']);
});

test('a missing piece is refused before anything is written', () => {
  const holes = new Array<string>(3);
  holes[0] = 'AAAA';
  assert.throws(() => checkedBytes(holes), /Piece 2 of 3/);
  assert.equal(bytesOf('AAA='), 2);
});

console.log(`pieces: ${passed} passed`);
