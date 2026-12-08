// Run: npx tsx tests/roman.test.ts
import assert from 'node:assert/strict';

import { hasDevanagari, romanize } from '../src/lib/roman';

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

test('everyday sentences', () => {
  assert.equal(romanize('मुझे कल ऑफिस जाना है'), 'mujhe kal office jana hai');
  assert.equal(romanize('क्या तुमने खाना खाया'), 'kya tumne khana khaya');
  assert.equal(romanize('मैं घर पर हूँ'), 'main ghar par hoon');
  assert.equal(romanize('समझ नहीं आया'), 'samajh nahi aaya');
  assert.equal(romanize('बात करनी है'), 'baat karni hai');
  assert.equal(romanize('अच्छा ठीक है'), 'accha theek hai');
});

test('the unsaid a is dropped', () => {
  assert.equal(romanize('करना'), 'karna');
  assert.equal(romanize('कमरा'), 'kamra');
  assert.equal(romanize('समझना'), 'samajhna');
  assert.equal(romanize('बदलना'), 'badalna');
  assert.equal(romanize('कमल'), 'kamal');
  assert.equal(romanize('अपना'), 'apna');
  assert.equal(romanize('न'), 'na');
  assert.equal(romanize('मित्र'), 'mitra');
});

test('long vowels, nasals and dotted letters', () => {
  assert.equal(romanize('काम'), 'kaam');
  assert.equal(romanize('का'), 'ka');
  assert.equal(romanize('आज'), 'aaj');
  assert.equal(romanize('हमारा'), 'hamara');
  assert.equal(romanize('लड़की'), 'ladki');
  assert.equal(romanize('बढ़ गया'), 'badh gaya');
  assert.equal(romanize('करें'), 'karein');
  assert.equal(romanize('बातें'), 'batein');
  assert.equal(romanize('संभव'), 'sambhav');
  assert.equal(romanize('हंसना'), 'hansna');
  assert.equal(romanize('आँख'), 'aankh');
  assert.equal(romanize('कृपया'), 'kripya');
  assert.equal(romanize('बच्चे'), 'bacche');
  // The dot below written separately (ड + ़) or as one letter (ड़) reads the same.
  assert.equal(romanize('लड़की'), 'ladki');
  assert.equal(romanize('ड़र'), 'dar');
});

test('English words, digits and punctuation', () => {
  assert.equal(romanize('प्लांट में मीटिंग 3 बजे'), 'plant mein meeting 3 baje');
  assert.equal(romanize('फोन करो।'), 'phone karo.');
  assert.equal(romanize('२०२६'), '2026');
  // Already Roman (the phone switched to English for these): untouched.
  assert.equal(romanize('kal meeting है'), 'kal meeting hai');
  assert.equal(hasDevanagari('kal meeting'), false);
  assert.equal(hasDevanagari('कल meeting'), true);
});

console.log(`roman tests: ${passed} passed`);
