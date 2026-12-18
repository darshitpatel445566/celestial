// Run: npx tsx tests/address.test.ts  (what the Browser tab's address box opens)
import assert from 'node:assert/strict';

import { addressOf, samePage } from '../src/browser/address';

const g = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
const cases: [string, string][] = [
  ['  ', ''],
  ['https://example.com/a', 'https://example.com/a'],
  ['HTTP://x.org', 'HTTP://x.org'],
  ['example.com', 'https://example.com'],
  ['en.m.wikipedia.org/wiki/Rice', 'https://en.m.wikipedia.org/wiki/Rice'],
  ['amazon.in/s?k=basmati rice', g('amazon.in/s?k=basmati rice')],
  ['192.168.1.5:8081', 'http://192.168.1.5:8081'],
  ['localhost', 'http://localhost'],
  ['rice price today', g('rice price today')],
  ['what is 2.5kg', g('what is 2.5kg')],
  ['v2.0', g('v2.0')],
];
for (const [typed, want] of cases) assert.equal(addressOf(typed), want, typed);
assert.equal(samePage('https://a.com/x#top', 'https://a.com/x'), true);
assert.equal(samePage('https://a.com/x', 'https://a.com/y'), false);
console.log(`address: ${cases.length + 2} passed`);
