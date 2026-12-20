// Run: npx tsx tests/connector.test.ts  (the Celestial connector's MCP side, with pages kept in memory)
import assert from 'node:assert/strict';

import {
  handleRpc,
  keyOf,
  MAX_HTML,
  sameKey,
  type FullNote,
  type NoteStore,
  type PageStore,
  type StoredPage,
} from '../supabase/functions/celestial/mcp';
import { parseSync } from '../supabase/functions/celestial/sync';

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
}

function memory(): PageStore & { pages: StoredPage[] } {
  const pages: StoredPage[] = [];
  return {
    pages,
    add: async (p) => {
      pages.push(p);
    },
    recent: async (limit) =>
      [...pages]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, limit)
        .map(({ id, title, createdAt }) => ({ id, title, createdAt })),
  };
}

/** Notes kept in lists, answering the way the Postgres store does. */
function notesIn(list: FullNote[], folders = [{ id: 'f1', name: 'Mill', parentId: null, notes: 2 }, { id: 'f2', name: 'Rates', parentId: 'f1', notes: 1 }]): NoteStore {
  return {
    folders: async () => folders,
    find: async ({ words, folderId, limit, deleted }) =>
      list
        .filter((n) => (deleted || !n.deleted) && (!folderId || n.folderId === folderId))
        .filter((n) => words.every((w) => `${n.title} ${n.markdown}`.toLowerCase().split(/\W+/).some((x) => x.startsWith(w.toLowerCase()))))
        .slice(0, limit)
        .map((n) => ({ id: n.id, title: n.title, folder: n.folder, updatedAt: n.updatedAt, deleted: n.deleted, snippet: n.markdown.slice(0, 40) })),
    read: async (ids) => ids.map((id) => list.find((n) => n.id === id)).filter((n): n is FullNote => !!n),
    revisions: async (days) => {
      const today = '2026-12-19';
      const until = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
      const under = list.filter((n) => !n.deleted && n.revision);
      return {
        today,
        total: under.length,
        notes: under
          .filter((n) => n.revision?.due && n.revision.due <= until)
          .sort((a, b) => String(a.revision?.due).localeCompare(String(b.revision?.due)))
          .map((n) => ({ id: n.id, title: n.title, folder: n.folder, ...(n.revision as NonNullable<FullNote['revision']>) })),
      };
    },
  };
}
const note = (o: Partial<FullNote> & { id: string }): FullNote => ({
  title: '',
  folder: 'Mill',
  folderId: 'f1',
  tags: '',
  createdAt: Date.UTC(2026, 11, 1),
  updatedAt: Date.UTC(2026, 11, 18),
  deleted: false,
  markdown: '',
  web: [],
  linksTo: [],
  linkedFrom: [],
  items: [],
  tasks: [],
  revision: null,
  ...o,
});

const call = (id: number, name: string, args: unknown) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
type Reply = { id: unknown; result?: { content?: { text: string }[]; isError?: boolean; tools?: { name: string }[]; protocolVersion?: string }; error?: { code: number } };

async function main() {
  await test('initialize: the version asked for (if known), tools, instructions', async () => {
    const store = memory();
    const r = (await handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {} } }, store)) as Reply;
    assert.equal(r.result?.protocolVersion, '2025-06-18');
    const odd = (await handleRpc({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, store)) as Reply;
    assert.match(String(odd.result?.protocolVersion), /^20\d\d-\d\d-\d\d$/);
    // The "initialized" notification gets no reply (HTTP 202).
    assert.equal(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, store), null);
    const tools = (await handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, store)) as Reply;
    assert.deepEqual(tools.result?.tools?.map((t) => t.name), ['push_page', 'list_pages', 'list_folders', 'find_notes', 'read_notes', 'view_photo', 'revision_due']);
    const ping = (await handleRpc({ jsonrpc: '2.0', id: 4, method: 'ping' }, store)) as Reply;
    assert.deepEqual(ping.result, {});
  });

  await test('push_page keeps the page; list_pages shows it', async () => {
    const store = memory();
    let t = 1_000;
    const now = () => (t += 1000);
    const ids = ['p1', 'p2'];
    const newId = () => ids.shift() ?? 'px';
    const r = (await handleRpc(call(5, 'push_page', { title: '  Weekly   revision ', html: '<h1>Week 51</h1>' }), store, now, newId)) as Reply;
    assert.equal(r.result?.isError, false);
    assert.match(r.result?.content?.[0].text ?? '', /Pushed "Weekly revision"/);
    assert.deepEqual(store.pages, [{ id: 'p1', title: 'Weekly revision', html: '<h1>Week 51</h1>', createdAt: 2000 }]);
    await handleRpc(call(6, 'push_page', { title: 'Month', html: '<p>m</p>' }), store, now, newId);
    const list = (await handleRpc(call(7, 'list_pages', { limit: 5 }), store)) as Reply;
    const lines = (list.result?.content?.[0].text ?? '').split('\n');
    assert.equal(lines.length, 2);
    assert.match(lines[0], /Month$/);
  });

  await test('bad pushes are refused with a reason, unknown tools and methods are errors', async () => {
    const store = memory();
    const noTitle = (await handleRpc(call(8, 'push_page', { title: ' ', html: '<p>x</p>' }), store)) as Reply;
    assert.equal(noTitle.result?.isError, true);
    const empty = (await handleRpc(call(9, 'push_page', { title: 'T', html: '  ' }), store)) as Reply;
    assert.equal(empty.result?.isError, true);
    const big = (await handleRpc(call(10, 'push_page', { title: 'T', html: 'x'.repeat(MAX_HTML + 1) }), store)) as Reply;
    assert.equal(big.result?.isError, true);
    assert.equal(store.pages.length, 0);
    const unknown = (await handleRpc(call(11, 'nope', {}), store)) as Reply;
    assert.equal(unknown.error?.code, -32602);
    const method = (await handleRpc({ jsonrpc: '2.0', id: 12, method: 'resources/list' }, store)) as Reply;
    assert.equal(method.error?.code, -32601);
    const invalid = (await handleRpc({ nonsense: true }, store)) as Reply;
    assert.equal(invalid.error?.code, -32600);
  });

  await test('a batch gets a batch of replies', async () => {
    const out = (await handleRpc(
      [
        { jsonrpc: '2.0', id: 1, method: 'ping' },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      ],
      memory()
    )) as Reply[];
    assert.deepEqual(
      out.map((r) => r.id),
      [1, 2]
    );
  });

  await test('the key: from the Authorization header, or the end of the path; compared whole', () => {
    assert.equal(keyOf('Bearer abc123', '/mcp'), 'abc123');
    assert.equal(keyOf('bearer  xyz ', '/pages'), 'xyz');
    assert.equal(keyOf(null, '/mcp/s%20cret'), 's cret');
    assert.equal(keyOf(null, '/pages'), '');
    assert.equal(sameKey('abc', 'abc'), true);
    assert.equal(sameKey('abd', 'abc'), false);
    assert.equal(sameKey('ab', 'abc'), false);
    assert.equal(sameKey('', ''), false, 'no key set: nothing gets in');
  });

  const grading = note({
    id: 'n1',
    title: 'How paddy is graded',
    markdown: '## Grading\n\n- Moisture\n- Broken grains',
    tags: '#paddy',
    web: [{ url: 'https://agmarknet.gov.in/', title: 'Agmarknet' }],
    linksTo: [
      { id: 'n2', title: 'Mill rates', folder: 'Rates', deleted: false },
      { id: 'gone', title: '', folder: '', deleted: true },
    ],
    linkedFrom: [{ id: 'n3', title: 'Week plan', folder: 'Inbox' }],
    items: [{ id: 'a1', kind: 'reminder', title: 'Revise grading', label: 'every 10 days' }],
    tasks: [{ id: 't1', text: 'Ask the grader', label: 'today', done: false }],
  });
  const lists = notesIn([grading, note({ id: 'n2', title: 'Mill rates', folder: 'Rates', folderId: 'f2', markdown: 'Paddy 2,300' }), note({ id: 'n9', title: 'Old paddy', deleted: true })]);

  await test('list_folders: a tree with counts and ids', async () => {
    const r = (await handleRpc(call(20, 'list_folders', {}), memory(), Date.now, () => 'x', lists)) as Reply;
    const t = r.result?.content?.[0].text ?? '';
    assert.match(t, /^Folders/);
    assert.match(t, /\n- Mill \(2\) — id f1\n  - Rates \(1\) — id f2$/);
  });

  await test('find_notes: words (start of a word), a folder by name, Recently deleted only when asked', async () => {
    const t = async (args: unknown) => ((await handleRpc(call(21, 'find_notes', args), memory(), Date.now, () => 'x', lists)) as Reply).result;
    const byWord = await t({ words: 'grad' });
    assert.match(byWord?.content?.[0].text ?? '', /1 note, best first:\n- How paddy is graded — Mill · changed 2026-12-18 · id n1/);
    const inFolder = await t({ folder: 'rates' });
    assert.match(inFolder?.content?.[0].text ?? '', /Mill rates/);
    assert.doesNotMatch(inFolder?.content?.[0].text ?? '', /graded/);
    assert.doesNotMatch((await t({ words: 'paddy' }))?.content?.[0].text ?? '', /Old paddy/);
    assert.match((await t({ words: 'paddy', include_deleted: true }))?.content?.[0].text ?? '', /Old paddy — Mill · changed 2026-12-18 · in Recently deleted/);
    const noFolder = await t({ folder: 'Nope' });
    assert.equal(noFolder?.isError, true);
    assert.match((await t({ words: 'zzz' }))?.content?.[0].text ?? '', /No notes with "zzz"/);
  });

  await test('read_notes: the note with its links, connections, alarms and tasks; missing ids said', async () => {
    const r = (await handleRpc(call(22, 'read_notes', { ids: ['n1', 'nope'] }), memory(), Date.now, () => 'x', lists)) as Reply;
    const t = r.result?.content?.[0].text ?? '';
    assert.equal(r.result?.isError, false);
    for (const want of [
      '# How paddy is graded\nid n1 · folder: Mill · made 2026-12-01 · changed 2026-12-18\ntags: #paddy',
      '## Grading\n\n- Moisture\n- Broken grains',
      'Web links:\n- Agmarknet — https://agmarknet.gov.in/',
      'Links to these notes:\n- Mill rates (Rates) — id n2\n- id gone (not on the server)',
      'Linked from:\n- Week plan (Inbox) — id n3',
      'Alarms and reminders:\n- Reminder: Revise grading — every 10 days',
      'Tasks:\n- [ ] Ask the grader — today',
      'Not found: nope',
    ])
      assert.ok(t.includes(want), `missing: ${want}`);
    const none = (await handleRpc(call(23, 'read_notes', { ids: [] }), memory(), Date.now, () => 'x', lists)) as Reply;
    assert.equal(none.result?.isError, true);
    const tooMany = (await handleRpc(call(24, 'read_notes', { ids: Array.from({ length: 11 }, (_, i) => `n${i}`) }), memory(), Date.now, () => 'x', lists)) as Reply;
    assert.equal(tooMany.result?.isError, true);
    const noStore = (await handleRpc(call(25, 'read_notes', { ids: ['n1'] }), memory())) as Reply;
    assert.equal(noStore.result?.isError, true);
  });

  await test("the phone's copy is checked: ids, sizes, lists kept whole", () => {
    const ok = parseSync({
      notes: [{ id: 'n1', title: 'T', html: '<p>x</p>', links: { notes: ['n2', 'n2', 'bad id!'], web: [{ url: 'https://a.in', title: 'A' }, { url: 'javascript:x' }] }, updated_at: 5 }],
      removed: ['n7', 3],
      folders: [{ id: 'f1', name: 'Mill', parent_id: null }],
      items: [],
    });
    assert.ok(ok.ok);
    if (!ok.ok) return;
    assert.deepEqual(ok.value.notes[0].links, { notes: ['n2'], items: [], tasks: [], web: [{ url: 'https://a.in', title: 'A' }] });
    assert.equal(ok.value.notes[0].deleted_at, null);
    assert.deepEqual(ok.value.removed, ['n7']);
    assert.deepEqual(ok.value.items, []);
    assert.equal(ok.value.tasks, undefined, 'tasks not sent: the server keeps its own');
    assert.equal(parseSync({ notes: [{ title: 'no id' }] }).ok, false);
    assert.equal(parseSync([]).ok, false);
    assert.equal(parseSync({ notes: Array.from({ length: 201 }, (_, i) => ({ id: `n${i}` })) }).ok, false);
  });

  await test('revision_due: late, today and coming up, with plans and ids; read_notes shows the revision', async () => {
    const rev = (due: string | null, o: Partial<NonNullable<FullNote['revision']>> = {}) => ({ text: 'Every 10 days', plan: 'Principles', due, nextLabel: '3rd revision', done: 2, skipped: 0, ...o });
    const lists = notesIn([
      note({ id: 'a', title: 'Life principles', revision: rev('2026-12-19') }),
      note({ id: 'b', title: 'Paddy grading', revision: rev('2026-12-17', { plan: '', text: 'After 7, 14 days, then stop' }) }),
      note({ id: 'c', title: 'GST rules', revision: rev('2026-12-24') }),
      note({ id: 'd', title: 'Far off', revision: rev('2027-03-01') }),
      note({ id: 'e', title: 'Ended', revision: rev(null) }),
      note({ id: 'f', title: 'Deleted', deleted: true, revision: rev('2026-12-18') }),
    ]);
    const shown = (await handleRpc(call(40, 'view_photo', { id: 'p1' }), memory(), Date.now, () => 'x', {
      ...lists,
      photo: async (id: string) => (id === 'p1' ? { name: 'chat.jpg', mime: 'image/jpeg', data: 'AAAA' } : 'No photo with that id.'),
    })) as Reply;
    const parts = (shown.result as { content: { type: string; data?: string; mimeType?: string }[] }).content;
    assert.deepEqual([parts[0].type, parts[0].mimeType, parts[0].data], ['image', 'image/jpeg', 'AAAA'], 'view_photo gives the picture');
    const none = (await handleRpc(call(41, 'view_photo', { id: 'p2' }), memory(), Date.now, () => 'x', {
      ...lists,
      photo: async () => 'No photo with that id.',
    })) as Reply;
    assert.equal((none.result as { isError: boolean }).isError, true, 'a missing photo says why');
    const r = (await handleRpc(call(30, 'revision_due', {}), memory(), Date.now, () => 'x', lists)) as Reply;
    const out = r.result?.content?.[0].text ?? '';
    assert.match(out, /^Today is 2026-12-19 \(his day\)\. 5 notes under revision; 3 due by 2026-12-26\./);
    assert.match(out, /Late:\n- Paddy grading — Mill · due 2026-12-17, 2 days late · After 7, 14 days, then stop · 3rd revision · id b/);
    assert.match(out, /Today:\n- Life principles — Mill · due today · Principles: Every 10 days · 3rd revision · id a/);
    assert.match(out, /Coming up:\n- GST rules — Mill · due 2026-12-24/);
    assert.doesNotMatch(out, /Far off|Ended|Deleted/);
    const only = (await handleRpc(call(31, 'revision_due', { days: 0 }), memory(), Date.now, () => 'x', lists)) as Reply;
    assert.doesNotMatch(only.result?.content?.[0].text ?? '', /GST rules/);
    const read = (await handleRpc(call(32, 'read_notes', { ids: ['a', 'e'] }), memory(), Date.now, () => 'x', lists)) as Reply;
    const text = read.result?.content?.[0].text ?? '';
    assert.match(text, /revision: plan “Principles”: Every 10 days · next 2026-12-19 \(3rd revision\) · 2 done, 0 skipped/);
    assert.match(text, /revision: plan “Principles”: Every 10 days · finished/);
  });

  await test('parseSync keeps revision fields, plans and the time zone; drops bad ones', () => {
    const r = parseSync({
      notes: [
        { id: 'a', revise: { step: 2, from: '2026-12-10', text: 'Every 10 days' }, revise_next: '2026-12-20' },
        { id: 'b', revise: 'nope', revise_next: '20 Dec' },
      ],
      plans: [{ id: 'p1', name: 'Principles', plan: { gaps: [10], after: 'every', every: 10 } }],
      tz: 'Asia/Kolkata',
    });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.deepEqual([r.value.notes[0].revise?.step, r.value.notes[0].revise_next], [2, '2026-12-20']);
    assert.deepEqual([r.value.notes[1].revise, r.value.notes[1].revise_next], [null, null]);
    assert.deepEqual(r.value.plans, [{ id: 'p1', name: 'Principles', plan: { gaps: [10], after: 'every', every: 10 } }]);
    assert.equal(r.value.tz, 'Asia/Kolkata');
    const bad = parseSync({ tz: "UTC'; drop table x; --" });
    assert.ok(bad.ok && bad.value.tz === undefined);
    assert.equal(parseSync({ plans: [{ name: 'no id' }] }).ok, false);
  });

  console.log(`connector: ${passed} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
