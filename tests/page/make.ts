// Makes test pages from the built note editor page: the boot config the app would inject, plus a
// stand-in for the app (messages from the page are collected in window.__posted; window.__send(cmd)
// sends a command the way the app does).
// Run from the repo: npx tsx tests/page/make.ts  (pages go to /tmp/celestial-pages)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildBootConfig, injectBootIntoHtml } from '../../node_modules/@10play/tentap-editor/src/shared/bootConfig';
import { editorHtml } from '../../src/notes/editor/editorHtml.js';

const out = process.argv[2] ?? '/tmp/celestial-pages';
mkdirSync(out, { recursive: true });

const title = (t: string) => `<h1 data-note-title="">${t}</h1>`;

const APP = `<script>
window.__posted = [];
window.ReactNativeWebView = { postMessage: (s) => { try { window.__posted.push(JSON.parse(s)); } catch (e) { window.__posted.push({ raw: s }); } } };
window.__seq = 0;
window.__send = (command) => {
  const env = { type: 'action', payload: { type: 'cel', payload: command }, id: 'ed.' + (++window.__seq), editorId: 'ed' };
  const data = JSON.stringify(env);
  window.dispatchEvent(new MessageEvent('message', { data }));
  document.dispatchEvent(new MessageEvent('message', { data }));
};
window.__msgs = (type) => window.__posted.filter((m) => m && m.type === type);
</script>`;

function page(name: string, content: string, opts: { mode?: 'note' | 'quick'; editable?: boolean } = {}) {
  const config = buildBootConfig({
    editorId: 'ed',
    bridges: [
      { name: 'doc', extendConfig: { content: 'noteTitle block+' } },
      { name: 'celNote', config: { date: 'Today, 10:07 PM', folder: 'Inbox', font: 'sans', ...(opts.mode === 'quick' ? { mode: 'quick' } : {}) } },
    ],
    platform: 'android',
    initialContent: content,
    editable: opts.editable ?? true,
    dynamicHeight: opts.mode === 'quick',
  });
  const html = injectBootIntoHtml(editorHtml, config).replace('<head>', `<head>${APP}`);
  writeFileSync(join(out, `${name}.html`), html);
}

const chip = (id: string, words: string, sec?: string) =>
  `<span class="nl" data-note-link="${id}"${sec ? ` data-section="${sec}"` : ''}>${words}</span>`;
const filler = (n: number, w = 'Line') => Array.from({ length: n }, (_, i) => `<p>${w} ${i + 1} of the long note, with some words.</p>`).join('');

page('empty', title('') + '<p></p>');
page('photo', title('') + '<div data-att="a1"></div><p></p>');
page('list', title('') + '<ul><li><p></p></li></ul>');
page('words', title('Hello') + '<p>Some text</p>');
page('taskstart', title('') + '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>');
// Update 44: cards (a note's, an alarm's) and a chip that can become a card.
page('cards', title('Plan') + '<p>Before</p><div data-link-card="note" data-note-link="n2" data-label="Rates"></div><div data-link-card="alarm" data-item-link="a1" data-label="Gym"></div><p>After</p>');
page('cardchip', title('Plan') + '<p>' + chip('n2', 'Rates') + ' </p><p>Words ' + chip('n3', 'Belts') + ' more</p><p></p>');
// Update 45: a paragraph made a task (its mark), and a task card.
page('taskpara', title('Plan') + '<p>Order 200 bags from Ramesh</p><p data-task="t1">Call broker about rates</p><p>End</p>');
page('taskcard', title('Plan') + '<p>Before</p><div data-link-card="task" data-task-link="t5" data-label="Bags"></div><p>After</p>');
page('tasks', title('Mill') + '<p>Plan</p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Weighbridge</p></li><li data-type="taskItem" data-checked="true"><p>Belts</p></li></ul><p>After</p>');
page('sections', title('Rates') + '<p>Intro</p><h2>Diesel</h2><p>92</p><h2 data-sid="sKeep">Rice</h2><p>40</p><h2 data-sid="sKeep">Copy</h2><p>x</p>');
page('chips', title('Meeting') + `<p>Ramesh sends ${chip('r1', 'Rates › Diesel', 'sD')} by Friday</p><p>See ${chip('gone1', 'Old note')} and ${chip('del1', 'Binned')} too</p><p>End line</p>`);
page('folded', title('Long') + filler(30) + '<h2 data-sid="sFold" data-collapsed="true">Folded part</h2><p>Hidden inside</p>' + filler(10, 'After') + `<p>Back link ${chip('src1', 'Source note')}</p>` + filler(20, 'Tail'));
page('nested', title('Nest') + '<h2 data-sid="sTop" data-collapsed="true">Top</h2><p>a</p><h3 data-sid="sIn">Inner</h3><p>b</p>');
page('quick', title('') + '<p></p>', { mode: 'quick' });
page('weblink', title('Links') + '<p>Read <a href="https://example.com/a">this page</a> today</p><p></p>');
page('readonly', title('Gone') + `<p>${chip('r1', 'Rates')}</p>`, { editable: false });
console.log(`pages in ${out}`);
