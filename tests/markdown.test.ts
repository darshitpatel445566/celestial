// Run: npx tsx tests/markdown.test.ts  (a note's HTML as Markdown: the server copy Claude reads)
import assert from 'node:assert/strict';

import { htmlToMarkdown } from '../src/notes/markdown';

let n = 0;
const eq = (html: string, md: string) => {
  assert.equal(htmlToMarkdown(html), md, html);
  n++;
};

eq('', '');
eq('<p>Plain &amp; simple</p><p></p><p>Two</p>', 'Plain & simple\n\nTwo');
eq('<h1 data-note-title="">Grading</h1><h2>Moisture</h2><p>Below <strong>14%</strong>, <em>always</em>.</p>', '## Moisture\n\nBelow **14%**, *always*.');
eq('<p>A <mark>key line</mark> and <s>old</s> and <code>GSTR-3B</code></p>', 'A ==key line== and ~~old~~ and `GSTR-3B`');
eq('<p>See <a href="https://agmarknet.gov.in/">Agmarknet</a> or <a href="https://x.in">https://x.in</a></p>', 'See [Agmarknet](https://agmarknet.gov.in/) or <https://x.in>');
eq('<p>Line one<br>line two</p>', 'Line one\nline two');
eq('<ul><li><p>One</p></li><li><p>Two</p><ul><li><p>Two a</p></li></ul></li></ul>', '- One\n- Two\n  - Two a');
eq('<ol start="3"><li><p>Third</p></li><li><p>Fourth</p></li></ol>', '3. Third\n4. Fourth');
eq(
  '<ul data-type="taskList"><li data-checked="true" data-type="taskItem"><label><input type="checkbox" checked><span></span></label><div><p>Weighbridge &amp; belts</p></div></li>' +
    '<li data-type="taskItem" data-checked="false"><p>Call broker</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Inner</p></li></ul></li></ul>',
  '- [x] Weighbridge & belts\n- [ ] Call broker\n      - [ ] Inner'
);
eq('<ul data-type="dashList"><li><p>Dash item</p></li></ul>', '- Dash item');
eq('<blockquote><p>Drier paddy fetches more</p><p data-qsrc="web:h1:x">— Grading · agmarknet.gov.in</p></blockquote>', '> Drier paddy fetches more\n>\n> — Grading · agmarknet.gov.in');
eq('<pre><code>a = 1\nb = 2\n</code></pre>', '```\na = 1\nb = 2\n```');
eq('<table><tbody><tr><th>Mandi</th><th>Rate</th></tr><tr><td>Nagpur</td><td>3,150 | qtl</td></tr></tbody></table>', '| Mandi | Rate |\n| --- | --- |\n| Nagpur | 3,150 \\| qtl |');
eq('<p>Ask <span data-note-link="n2">Mill rates</span> first</p>', 'Ask [[Mill rates]] first');
eq('<div data-link-card="note" data-note-link="n2" data-label="Mill rates"></div><div data-link-card="reminder" data-item-link="a1" data-label="Pay GST"></div>', '→ Note: Mill rates\n\n→ Reminder: Pay GST');
eq('<div class="lb" data-link-box="" data-url="https://a.in/x?a=1&amp;b=2"></div>', '<https://a.in/x?a=1&b=2>');
eq(
  '<div class="att" data-att="x1" data-kind="pdf" data-name="Bill.pdf" data-pages="3"></div><div class="att" data-att="x2" data-kind="voice" data-name="Voice" data-duration="83400"></div><div class="att" data-att="x3" data-kind="photo" data-name="Sample"></div>',
  '[PDF: Bill.pdf (3 pages)]\n\n[Voice note: Voice (1:23)]\n\n[Photo: Sample]'
);
eq('<p>धान की <strong>ग्रेडिंग</strong></p>', 'धान की **ग्रेडिंग**');
eq('<hr><p>After</p>', '---\n\nAfter');
// Broken HTML still gives the words.
eq('<p>Open <b>bold <i>both</p><p>Next', 'Open **bold *both***\n\nNext');
eq('loose text <b>here</b>', 'loose text **here**');

console.log(`markdown: ${n} passed`);
