// The Celestial connector (a Supabase Edge Function). Claude pushes HTML pages here; the phone
// fetches them into its Claude tab. Every request needs the key: `Authorization: Bearer <key>`
// (the CELESTIAL_KEY secret; Claude's custom connector sends it as a request header).
//
//   POST /celestial/mcp             Claude's custom connector (MCP over plain HTTP, no sessions)
//   GET  /celestial/pages?after=ms&limit=n  the app: pages made after that time, oldest first (n ≤ 20)
//   GET  /celestial/latest?after=ms the phone's background check: how many, and the newest title
//   POST /celestial/sync            the phone's copy of its notes, folders, alarms, reminders and tasks
//   POST /celestial/upload-url      {id}: where the phone uploads that file (a signed URL, 2 hours)
//   POST /celestial/uploaded        {id, path}: the file is in storage
//   GET  /celestial/missing         files whose bytes aren't in storage yet (at most 200)
//   GET  /celestial/usage           how full the server is (file space and the notes database)
//
// Pages are JSON files in a private Storage bucket (made on first use), named by time. Notes are in
// Postgres tables of their own (schema `celestial`, made on first use; see notes.ts).
import { createClient } from 'npm:@supabase/supabase-js@2';
import postgres from 'npm:postgres@3.4.5';

import { handleRpc, keyOf, sameKey, type PageStore, type StoredPage } from './mcp.ts';
import { applySync, ensureSchema, fileForUpload, KEEP_DAYS, makeNoteStore, markUploaded, missingFiles, usage, type Sql } from './notes.ts';
import { parseSync } from './sync.ts';

const BUCKET = 'claude-pages';
/** The notes' photos, PDFs and voice notes (private; files/<note id>/<file id>.<ext>). */
const FILES = 'celestial-files';
/** What the plan allows (Supabase Free: 1 GB of files, 500 MB of database); secrets can change them. */
const LIMIT_FILES = Number(Deno.env.get('FILES_LIMIT_BYTES')) || 1024 ** 3;
const LIMIT_DB = Number(Deno.env.get('DB_LIMIT_BYTES')) || 500 * 1024 ** 2;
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
/** At most this big a photo goes to Claude (the phone keeps photos at 2000 px, well under it). */
const MAX_PHOTO = 4 * 1024 ** 2;

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const notes = {
  ...makeNoteStore(db),
  /** A photo's picture, from file storage (uploaded by the phone). */
  async photo(id: string) {
    const sql = await db();
    const [f] = await sql`select name, kind, mime, path, size from celestial.files where id = ${id}`;
    if (!f) return 'No photo with that id (read_notes lists a note’s files with their ids).';
    if (f.kind !== 'photo') return `“${f.name}” is not a photo: its words are in read_notes.`;
    if (!f.path) return `“${f.name}” hasn’t been uploaded from his phone yet; its read words are in read_notes.`;
    if (Number(f.size) > MAX_PHOTO) return `“${f.name}” is too big to show (${Math.round(Number(f.size) / 1024 ** 2)} MB).`;
    const { data, error } = await (await filesBucket()).download(f.path as string);
    if (error || !data) return `“${f.name}” couldn’t be fetched from storage (${error?.message ?? 'no data'}).`;
    return { name: String(f.name), mime: String(f.mime || 'image/jpeg'), data: toBase64(new Uint8Array(await data.arrayBuffer())) };
  },
};

let ready = false;
async function bucket() {
  if (!ready) {
    const { error } = await supabase.storage.createBucket(BUCKET, { public: false });
    if (error && !/exist/i.test(error.message)) throw error;
    ready = true;
  }
  return supabase.storage.from(BUCKET);
}

let filesReady = false;
async function filesBucket() {
  if (!filesReady) {
    const { error } = await supabase.storage.createBucket(FILES, { public: false, fileSizeLimit: 50 * 1024 ** 2 });
    if (error && !/exist/i.test(error.message)) throw error;
    filesReady = true;
  }
  return supabase.storage.from(FILES);
}

async function bodyOf(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = (await req.json()) as unknown;
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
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
      const gone: string[] = [];
      const saved = await applySync(await db(), parsed.value, gone);
      // Files of erased notes leave storage too.
      if (gone.length) {
        const { error } = await (await filesBucket()).remove(gone);
        if (error) console.error('Removing files', error.message);
      }
      return json(saved);
    }
    if (path === '/upload-url' && req.method === 'POST') {
      const b = await bodyOf(req);
      const id = typeof b?.id === 'string' ? b.id : '';
      if (!/^[\w:.-]{1,128}$/.test(id)) return json({ error: 'Which file? Send its id' }, 400);
      const f = await fileForUpload(await db(), id);
      if (!f) return json({ error: 'Copy the file’s note first: the server doesn’t know this file yet' }, 404);
      if (f.size > 50 * 1024 ** 2) return json({ error: 'Files over 50 MB don’t fit the free plan' }, 413);
      const { data, error } = await (await filesBucket()).createSignedUploadUrl(f.path, { upsert: true });
      if (error || !data) throw error ?? new Error('No upload address');
      return json({ url: data.signedUrl, path: f.path });
    }
    if (path === '/uploaded' && req.method === 'POST') {
      const b = await bodyOf(req);
      const id = typeof b?.id === 'string' ? b.id : '';
      const where = typeof b?.path === 'string' ? b.path : '';
      if (!id || !where.startsWith('files/')) return json({ error: 'Send the file’s id and path' }, 400);
      return json({ ok: await markUploaded(await db(), id, where) });
    }
    if (path === '/missing' && req.method === 'GET') {
      return json({ ids: await missingFiles(await db()) });
    }
    // Daily backups: the phone's backup.json (everything but the files, which are here already).
    if (path === '/backup' && req.method === 'POST') {
      const text = await req.text();
      if (!text.startsWith('{') || !text.includes('"app":"celestial"')) return json({ error: 'Not a Celestial backup' }, 400);
      if (text.length > 45 * 1024 ** 2) return json({ error: 'The backup is too big for one file' }, 413);
      const test = url.searchParams.get('selftest') === '1';
      const name = test ? 'selftest.json' : `${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      const bucketF = await filesBucket();
      const { error } = await bucketF.upload(`backups/${name}`, new Blob([text], { type: 'application/json' }), { upsert: true, contentType: 'application/json' });
      if (error) return json({ error: error.message }, 500);
      if (!test) {
        // The newest 15 are kept.
        const { data: all } = await bucketF.list('backups', { limit: 1000, sortBy: { column: 'name', order: 'desc' } });
        const old = (all ?? []).filter((f) => f.name !== 'selftest.json').slice(KEEP_DAYS).map((f) => `backups/${f.name}`);
        if (old.length) await bucketF.remove(old);
      }
      return json({ name, size: text.length });
    }
    if (path === '/backups' && req.method === 'GET') {
      const { data: all, error } = await (await filesBucket()).list('backups', { limit: 100, sortBy: { column: 'name', order: 'desc' } });
      if (error) return json({ error: error.message }, 500);
      const list = (all ?? [])
        .filter((f) => f.name.endsWith('.json') && f.name !== 'selftest.json')
        .map((f) => ({ name: f.name, size: Number((f.metadata as { size?: number } | null)?.size ?? 0), at: f.created_at }));
      return json({ backups: list });
    }
    if (path === '/backup' && req.method === 'GET') {
      const name = url.searchParams.get('name') ?? '';
      if (!/^[\w.-]+\.json$/.test(name)) return json({ error: 'Which backup?' }, 400);
      const { data, error } = await (await filesBucket()).download(`backups/${name}`);
      if (error || !data) return json({ error: error?.message ?? 'Not found' }, 404);
      return new Response(await data.text(), { headers: { 'Content-Type': 'application/json' } });
    }
    // Restoring from the server: where each file can be downloaded (an hour).
    if (path === '/file-urls' && req.method === 'POST') {
      const b = (await bodyOf(req)) as { ids?: unknown } | null;
      const ids = Array.isArray(b?.ids) ? b.ids.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
      const sql = await db();
      // Files of notes erased in the last 15 days are still in storage (erased_files).
      const rows = ids.length
        ? await sql`
            select id, path from celestial.files where id in (select jsonb_array_elements_text(${ids}::jsonb)) and path is not null
            union all
            select id, path from celestial.erased_files where id in (select jsonb_array_elements_text(${ids}::jsonb))`
        : [];
      const bucketF = await filesBucket();
      const urls: Record<string, string> = {};
      for (const r of rows) {
        const { data } = await bucketF.createSignedUrl(r.path as string, 3600);
        if (data?.signedUrl) urls[r.id as string] = data.signedUrl;
      }
      return json({ urls });
    }
    if (path === '/usage' && req.method === 'GET') {
      const u = await usage(await db(), FILES);
      return json({ files: { ...u.files, limit: LIMIT_FILES }, db: { ...u.db, limit: LIMIT_DB }, notes: u.notes, backups: u.backups, keepDays: KEEP_DAYS });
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
