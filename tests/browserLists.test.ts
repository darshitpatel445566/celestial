// Run: npx tsx tests/browserLists.test.ts  (the browser's tab order, tab search and address suggestions)
import assert from 'node:assert/strict';

import { findTabs, neighbourTab, siteTint, suggestionsFor } from '../src/browser/lists';

const tab = (id: string, url: string, title: string, at = 0) => ({ id, url, title, at });
const tabs = [
  tab('a', 'https://agmarknet.gov.in/rates', 'Paddy rates today', 3),
  tab('b', 'https://en.wikipedia.org/wiki/Rice_milling', 'Rice milling', 9),
  tab('c', 'https://www.gst.gov.in/help', 'Filing GSTR-3B', 1),
];
let n = 0;
const ok = (c: () => void) => (c(), n++);

// Swiping goes through tabs in the order they were opened, and stops at either end.
ok(() => assert.equal(neighbourTab(tabs, 'b', 1), 'c'));
ok(() => assert.equal(neighbourTab(tabs, 'b', -1), 'a'));
ok(() => assert.equal(neighbourTab(tabs, 'c', 1), null));
ok(() => assert.equal(neighbourTab(tabs, 'a', -1), null));
ok(() => assert.equal(neighbourTab(tabs, 'zz', 1), null));

// Search tabs: every word, in the title or the address, any case.
ok(() =>
  assert.deepEqual(
    findTabs(tabs, '  ').map((t) => t.id),
    ['a', 'b', 'c'],
  ),
);
ok(() =>
  assert.deepEqual(
    findTabs(tabs, 'RICE').map((t) => t.id),
    ['b'],
  ),
);
ok(() =>
  assert.deepEqual(
    findTabs(tabs, 'gov rates').map((t) => t.id),
    ['a'],
  ),
);
ok(() =>
  assert.deepEqual(
    findTabs(tabs, 'paddy gst').map((t) => t.id),
    [],
  ),
);

const page = (url: string, title: string, at = 0) => ({ url, title, at });
const bookmarks = [page('https://agmarknet.gov.in/rates', 'Mill rates'), page('https://www.youtube.com/', 'YouTube')];
const history = [
  page('https://agmarknet.gov.in/rates#top', 'Paddy rates today', 5),
  page('https://news.example.com/rice-prices', 'Rice prices rise', 4),
  page('https://en.wikipedia.org/wiki/Rice_milling', 'Rice milling', 3),
];

// Nothing typed: the pages visited lately.
ok(() =>
  assert.deepEqual(
    suggestionsFor('', bookmarks, history).map((x) => x.kind),
    ['history', 'history', 'history'],
  ),
);
// Words: a Google search first, then bookmarks, then pages visited, each page once (#part ignored).
ok(() => {
  const s = suggestionsFor('rates', bookmarks, history);
  assert.equal(s[0].kind, 'search');
  assert.equal(s[0].url, 'https://www.google.com/search?q=rates');
  assert.deepEqual(
    s.slice(1).map((x) => [x.kind, x.title]),
    [['bookmark', 'Mill rates']],
  );
});
ok(() =>
  assert.deepEqual(
    suggestionsFor('rice', bookmarks, history)
      .slice(1)
      .map((x) => x.title),
    ['Rice prices rise', 'Rice milling'],
  ),
);
// An address: go there first, and that page isn't offered twice.
ok(() => {
  const s = suggestionsFor('agmarknet.gov.in/rates', bookmarks, history);
  assert.deepEqual(
    [s[0].kind, s[0].url, s[0].title],
    ['go', 'https://agmarknet.gov.in/rates', 'agmarknet.gov.in/rates'],
  );
  assert.equal(s.length, 1);
});
ok(() => assert.equal(suggestionsFor('a', bookmarks, [...history, ...history], 3).length, 3));

// A site keeps its colour.
ok(() => assert.deepEqual(siteTint('https://agmarknet.gov.in/a'), siteTint('https://agmarknet.gov.in/b')));
ok(() => assert.match(siteTint('https://x.org').bg, /^#[0-9a-f]{6}$/i));

console.log(`browserLists: ${n} passed`);
