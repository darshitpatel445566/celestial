// Run: npx tsx tests/readAloud.test.ts
import assert from 'node:assert/strict';

import { chunksOf, nextRate, pickVoice, rateLabel } from '../src/lib/readAloud';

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

test('one piece per line, empty lines skipped', () => {
  const c = chunksOf('Title\n\nFirst line.\n   \nSecond   line');
  assert.deepEqual(
    c.map((x) => x.text),
    ['Title', 'First line.', 'Second line'],
  );
});

test('Hindi lines are marked; Hinglish stays English', () => {
  const c = chunksOf('Kal subah milte hain\nमुझे कल ऑफिस जाना है');
  assert.deepEqual(
    c.map((x) => x.hindi),
    [false, true],
  );
});

test('web addresses are read as the site name', () => {
  assert.equal(chunksOf('See https://www.example.com/a/very/long?x=1 now')[0].text, 'See example.com now');
  assert.equal(chunksOf('http://claude.ai')[0].text, 'claude.ai');
});

test('long lines split after a sentence, all text kept', () => {
  const sentence = 'This is one sentence that goes on for a while. ';
  const long = sentence.repeat(20).trim();
  const c = chunksOf(long, 200);
  assert.ok(c.length > 1);
  assert.ok(c.every((x) => x.text.length <= 200));
  assert.ok(c.slice(0, -1).every((x) => x.text.endsWith('.')));
  assert.equal(c.map((x) => x.text).join(' '), long);
});

test('a long line with no spaces still splits', () => {
  const c = chunksOf('x'.repeat(450), 200);
  assert.equal(c.map((x) => x.text).join(''), 'x'.repeat(450));
  assert.ok(c.every((x) => x.text.length <= 200));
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
