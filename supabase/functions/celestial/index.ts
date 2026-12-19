// The Celestial connector (a Supabase Edge Function). Claude pushes HTML pages here; the phone
// fetches them into its Claude tab. Every request needs the key: `Authorization: Bearer <key>`
// (the CELESTIAL_KEY secret; Claude's custom connector sends it as a request header).
//
//   POST /celestial/mcp             Claude's custom connector (MCP over plain HTTP, no sessions)
//   GET  /celestial/pages?after=ms&limit=n  the app: pages made after that time, oldest first (n ≤ 20)
//   GET  /celestial/latest?after=ms the phone's background check: how many, and the newest title
//   POST /celestial/sync            the phone's copy of its notes, folders, alarms, reminders and tasks
//
// Pages are JSON files in a private Storage bucket (made on first use), named by time. Notes are in
// Postgres tables of their own (schema `celestial`, made on first use; see notes.ts).
import { createClient } from 'npm:@supabase/supabase-js@2';
import postgres from 'npm:postgres@3.4.5';

import { handleRpc, keyOf, sameKey, type PageStore, type StoredPage } from './mcp.ts';
import { applySync, ensureSchema, makeNoteStore, type Sql } from './notes.ts';
import { parseSync } from './sync.ts';

const BUCKET = 'claude-pages';
const KEY = Deno.env.get('CELESTIAL_KEY') ?? '';
/** The project's secret key: the new kind (SUPABASE_SECRET_KEYS, a JSON dictionary) or the older service_role key. */
function adminKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    const key = keys.default ?? Object.values(keys)[0];
    if (key) return key;
  } catch {
    // not set, or not JSON: the older key below
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

const supabase = createClient(Deno.env.get('SUPABASE_URL') ?? '', adminKey(), { auth: { persistSession: false } });

// The project's own database (Supabase gives every function its address).
const pg = postgres(Deno.env.get('SUPABASE_DB_URL') ?? '', { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 15 }) as unknown as Sql;
let schema: Promise<void> | null = null;
async function db(): Promise<Sql> {
  schema ??= ensureSchema(pg).catch((e) => {
    schema = null;
    throw e;
  });
  await schema;
  return pg;
}
const notes = makeNoteStore(db);

let ready = false;
async function bucket() {
  if (!ready) {
    const { error } = await supabase.storage.createBucket(BUCKET, { public: false });
    if (error && !/exist/i.test(error.message)) throw error;
    ready = true;
  }
  return supabase.storage.from(BUCKET);
}

const fileName = (p: { createdAt: number; id: string }) => `${String(p.createdAt).padStart(15, '0')}_${p.id}.json`;
const timeOf = (name: string) => Number(name.split('_')[0]);

/** Every page's file name, oldest first. */
async function names(): Promise<string[]> {
  const b = await bucket();
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await b.list('pages', { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw error;
    out.push(...(data ?? []).map((o) => o.name).filter((n) => n.endsWith('.json')));
    if (!data || data.length < 1000) break;
  }
  return out.sort();
}

async function read(name: string): Promise<StoredPage> {
  const { data, error } = await (await bucket()).download(`pages/${name}`);
  if (error || !data) throw error ?? new Error(`No page ${name}`);
  return JSON.parse(await data.text()) as StoredPage;
}

const store: PageStore = {
  async add(page) {
    const body = new Blob([JSON.stringify(page)], { type: 'application/json' });
    const { error } = await (await bucket()).upload(`pages/${fileName(page)}`, body, { contentType: 'application/json' });
    if (error) throw error;
  },
  async recent(limit) {
    const picked = (await names()).slice(-limit).reverse();
    const pages = await Promise.all(picked.map(read));
    return pages.map(({ id, title, createdAt }) => ({ id, title, createdAt }));
  },
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const afterOf = (url: URL) => Math.max(0, Number(url.searchParams.get('after') ?? 0) || 0);

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/celestial(?=\/|$)/, '') || '/';
  if (!sameKey(keyOf(req.headers.get('authorization'), path), KEY)) return json({ error: 'Not allowed' }, 401);
  try {
    if (path === '/mcp' || path.startsWith('/mcp/')) {
      if (req.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
      }
      const out = await handleRpc(body, store, Date.now, () => crypto.randomUUID(), notes);
      return out === null ? new Response(null, { status: 202 }) : json(out);
    }
    if (path === '/sync' && req.method === 'POST') {
      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return json({ error: 'Send JSON' }, 400);
      }
      const parsed = parseSync(body);
      if (!parsed.ok) return json({ error: parsed.error }, 400);
      return json(await applySync(await db(), parsed.value));
    }
    if (path === '/pages' && req.method === 'GET') {
      const after = afterOf(url);
      const limit = Math.min(20, Math.max(1, Number(url.searchParams.get('limit')) || 20));
      const fresh = (await names()).filter((n) => timeOf(n) > after).slice(0, limit);
      return json({ pages: await Promise.all(fresh.map(read)) });
    }
    if (path === '/latest' && req.method === 'GET') {
      const after = afterOf(url);
      const fresh = (await names()).filter((n) => timeOf(n) > after);
      const newest = fresh.length ? await read(fresh[fresh.length - 1]) : null;
      return json({ count: fresh.length, title: newest?.title ?? null, createdAt: newest?.createdAt ?? null });
    }
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    console.error(e);
    // Only someone with the key gets here: the reason helps them (and the deploy check) see what broke.
    return json({ error: 'Something went wrong', detail: (e instanceof Error ? e.message : String(e)).slice(0, 300) }, 500);
  }
});
