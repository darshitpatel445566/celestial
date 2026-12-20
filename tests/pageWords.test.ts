// Run: npx tsx tests/pageWords.test.ts
import assert from 'node:assert/strict';

import { joinPages } from '../src/notes/pdf/pageWords';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
}

test('a scan or photo: what was read on each picture, pages apart, empty pages left out', () => {
  assert.equal(joinPages(['Rate list\npaddy 2450', null, '  ', 'Mul market ']), 'Rate list\npaddy 2450\n\nMul market');
  assert.equal(joinPages([]), '');
});

test('a PDF from elsewhere: a read picture wins, else the page’s own words', () => {
  // Page 2 was scanned (read from its picture); pages 1 and 3 have their own words.
  assert.equal(joinPages([null, 'Stamp paper 500', null], ['Agreement', '', 'Signed at Nagpur']), 'Agreement\n\nStamp paper 500\n\nSigned at Nagpur');
  // A picture that gave nothing keeps the page's own few words.
  assert.equal(joinPages([null, ''], ['Annexure', 'Page 2']), 'Annexure\n\nPage 2');
  // More own pages than pictures read.
  assert.equal(joinPages([], ['a', 'b']), 'a\n\nb');
});

test('NULs (which the server can’t keep) are dropped', () => {
  assert.equal(joinPages(['Inv\u0000oice 4471']), 'Invoice 4471');
});

console.log(`pageWords: ${passed} passed`);
