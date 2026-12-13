// Run: npx tsx tests/readAloud.test.ts
import assert from 'node:assert/strict';

import { lineRange, nextRate, pickVoice, piecesOf, rateLabel } from '../src/lib/readAloud';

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

const texts = (blocks: string[], max?: number) => piecesOf(blocks, max).map((p) => p.text);

test('a piece per sentence, lines kept apart, empty lines skipped', () => {
  const p = piecesOf(['Title', '   ', 'First one. Second one?  Third!', 'Last line']);
  assert.deepEqual(
    p.map((x) => [x.block, x.text]),
    [
      [0, 'Title'],
      [2, 'First one.'],
      [2, 'Second one?'],
      [2, 'Third!'],
      [3, 'Last line'],
    ],
  );
});

test('Hindi pieces are marked; Hinglish stays English; । ends a sentence', () => {
  const p = piecesOf(['Kal subah milte hain', 'मुझे कल ऑफिस जाना है। फिर घर'], 3000);
  assert.deepEqual(
    p.map((x) => [x.text, x.hindi]),
    [
      ['Kal subah milte hain', false],
      ['मुझे कल ऑफिस जाना है।', true],
      ['फिर घर', true],
    ],
  );
});

test('web addresses are said as the site name, and light up whole', () => {
  const line = 'See https://www.example.com/a/very/long?x=1 now';
  const [p] = piecesOf([line]);
  assert.equal(p.text, 'See example.com now');
  // "example.com" (spoken 4..15) is the whole address in the line.
  assert.deepEqual(lineRange(p, 4, 15), [4, line.indexOf(' now')]);
  assert.equal(texts(['http://claude.ai'])[0], 'claude.ai');
});

test('spaces collapse, and words still land on the right place in the line', () => {
  const line = '  Buy   rice\tand dal.  Call broker';
  const p = piecesOf([line]);
  assert.deepEqual(
    p.map((x) => x.text),
    ['Buy rice and dal.', 'Call broker'],
  );
  // "rice" in the first piece starts at spoken 4.
  const [a, b] = lineRange(p[0], 4, 8);
  assert.equal(line.slice(a, b), 'rice');
  // The whole second sentence.
  const [c, d] = lineRange(p[1], 0, p[1].text.length);
  assert.equal(line.slice(c, d), 'Call broker');
});

test('a sentence over the limit is cut at a space, nothing lost', () => {
  const long = 'word '.repeat(100).trim();
  const p = piecesOf([long], 60);
  assert.ok(p.length > 1);
  assert.ok(p.every((x) => x.text.length <= 60));
  assert.equal(p.map((x) => x.text).join(' '), long);
  const solid = 'x'.repeat(130);
  assert.equal(texts([solid], 60).join(''), solid);
});

test('speeds go round', () => {
  assert.equal(nextRate(1), 1.25);
  assert.equal(nextRate(1.5), 2);
  assert.equal(nextRate(2), 0.75);
  assert.equal(nextRate(0.75), 1);
  assert.equal(nextRate(3), 0.75);
  assert.equal(rateLabel(1.25), '1.25×');
});

test('voices: offline first, then any of the language', () => {
  const voices = [
    { identifier: 'en-us-x-sfg-local', language: 'en-US' },
    { identifier: 'en-in-x-ene-network', language: 'en-IN' },
    { identifier: 'en-in-x-ena-local', language: 'en-IN' },
    { identifier: 'hi-in-x-hie-network', language: 'hi-IN' },
  ];
  assert.equal(pickVoice(voices, 'en-IN'), 'en-in-x-ena-local');
  assert.equal(pickVoice(voices, 'hi-IN'), 'hi-in-x-hie-network');
  assert.equal(pickVoice(voices, 'ta-IN'), undefined);
});

console.log(`readAloud: ${passed} passed`);
