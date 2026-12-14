// Run: npx tsx tests/share.test.ts
import assert from 'node:assert/strict';

import { textToHtml, titleFor } from '../src/notes/shareText';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
}

test('shared text: one paragraph a line, links made links, HTML kept as text', () => {
  assert.equal(textToHtml('Hello'), '<p>Hello</p>');
  assert.equal(
    textToHtml('Look https://example.com/a?b=1&c=2.\nNext <b>line</b>'),
    '<p>Look <a href="https://example.com/a?b=1&amp;c=2">https://example.com/a?b=1&amp;c=2</a>.</p><p>Next &lt;b&gt;line&lt;/b&gt;</p>'
  );
  assert.equal(textToHtml('(see https://x.org/p)'), '<p>(see <a href="https://x.org/p">https://x.org/p</a>)</p>');
  assert.equal(textToHtml('a\r\nb'), '<p>a</p><p>b</p>');
});

test('a shared link alone on its line becomes a link box', () => {
  assert.equal(
    textToHtml('Paddy prices rise\nhttps://agrowon.com/news/paddy?a=1&b=2'),
    '<p>Paddy prices rise</p><div class="lb" data-link-box="" data-url="https://agrowon.com/news/paddy?a=1&amp;b=2"></div>'
  );
});

test('title: the sending app’s subject, else a lone PDF’s name, else none', () => {
  assert.equal(titleFor({ subject: 'Paddy prices today', text: 'https://x.org', files: [] }), 'Paddy prices today');
  assert.equal(titleFor({ subject: 'https://x.org', text: 'https://x.org', files: [] }), '');
  assert.equal(titleFor({ subject: null, text: null, files: [{ name: 'Invoice 12.pdf', mime: 'application/pdf' }] }), 'Invoice 12');
  assert.equal(titleFor({ subject: null, text: null, files: [{ name: 'IMG_1.jpg', mime: 'image/jpeg' }] }), '');
});

console.log(`share: ${passed} passed`);
