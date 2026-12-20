// Run: npx tsx tests/pageWords.test.ts
import assert from 'node:assert/strict';

import { hindiOnly, joinPages, layoutLines } from '../src/notes/pdf/pageWords';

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

test('a chat screenshot: each time stays with its message, lines top to bottom', () => {
  // The reader's order: the messages, then the column of times.
  const lines = [
    { t: 'Meeting at 4?', b: [0.05, 0.1, 0.5, 0.13] as const },
    { t: 'Yes, link below', b: [0.45, 0.2, 0.85, 0.23] as const },
    { t: 'meet.google.com/gdr-nmbb-hjp', b: [0.3, 0.25, 0.8, 0.28] as const },
    { t: '12:56', b: [0.52, 0.105, 0.6, 0.125] as const },
    { t: '16:03', b: [0.87, 0.255, 0.95, 0.275] as const },
  ];
  assert.equal(layoutLines(lines), 'Meeting at 4? · 12:56\nYes, link below\nmeet.google.com/gdr-nmbb-hjp · 16:03');
  assert.equal(layoutLines([]), '');
});

test('the Hindi reader adds only its Hindi words (English is not read twice)', () => {
  const isHindi = (t: string) => /[\u0900-\u097F]/.test(t);
  const read = [
    {
      t: 'कोड gd-nmbb-hjp',
      b: [0.1, 0.5, 0.9, 0.55] as const,
      w: [
        { t: 'कोड', b: [0.1, 0.5, 0.2, 0.55] as const },
        { t: 'gd-nmbb-hjp', b: [0.25, 0.5, 0.9, 0.55] as const },
      ],
    },
    { t: 'only english', b: [0.1, 0.6, 0.5, 0.65] as const, w: [{ t: 'only', b: [0.1, 0.6, 0.2, 0.65] as const }] },
    { t: 'धान भाव', b: [0.1, 0.7, 0.5, 0.75] as const },
  ];
  const out = hindiOnly(read, isHindi);
  assert.deepEqual(out.map((l) => l.t), ['कोड', 'धान भाव']);
  assert.deepEqual(out[0].b, [0.1, 0.5, 0.2, 0.55]);
});

console.log(`pageWords: ${passed} passed`);
