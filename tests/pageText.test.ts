// Run: npx tsx tests/pageText.test.ts  (the words of a page Claude pushed)
import assert from 'node:assert/strict';

import { pagePreview, pageWords } from '../src/claude/pageText';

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

test('words only: no head, scripts, styles, comments or tags; blocks on their own lines', () => {
  const html = `<!doctype html><html><head><title>Week 51</title><style>h1{color:red}</style></head>
    <body><h1>Week&nbsp;51 revision</h1><!-- note --><p>Rice <b>prices</b> rose&nbsp;4%.</p>
    <script>const x = "<p>not this</p>";</script><ul><li>One</li><li>Two &amp; three</li></ul>
    <svg><text>chart label</text></svg><table><tr><td>A</td><td>B</td></tr></table></body></html>`;
  assert.equal(pageWords(html), 'Week 51 revision\nRice prices rose 4%.\nOne\nTwo & three\nA B');
});

test('entities: named, decimal and hex; unknown ones stay as written', () => {
  assert.equal(pageWords('<p>&lt;b&gt; &#8377;500 &#x2192; &rsquo;ok&rsquo; &bogus;</p>'), '<b> ₹500 → ’ok’ &bogus;');
});

test('cut to the limit; preview on one line', () => {
  assert.equal(pageWords('<p>abcdef</p>', 3), 'abc');
  assert.equal(pagePreview('First\nSecond'), 'First · Second');
  assert.equal(pagePreview('x'.repeat(300), 10), `${'x'.repeat(9)}…`);
});

console.log(`pageText: ${passed} passed`);
