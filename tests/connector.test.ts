// Run: npx tsx tests/connector.test.ts  (the Celestial connector's MCP side, with pages kept in memory)
import assert from 'node:assert/strict';

import { handleRpc, keyOf, MAX_HTML, sameKey, type PageStore, type StoredPage } from '../supabase/functions/celestial/mcp';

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
    assert.deepEqual(tools.result?.tools?.map((t) => t.name), ['push_page', 'list_pages']);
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

  console.log(`connector: ${passed} passed`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
