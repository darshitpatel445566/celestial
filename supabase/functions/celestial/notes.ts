/**
 * Darshit's notes on the server: the phone's copy (POST /sync) in Postgres tables of their own
 * (schema `celestial`, not reachable through Supabase's public API), and what Claude reads from
 * them (list_folders, find_notes, read_notes). Takes a `postgres` client (npm:postgres in the
 * function, the postgres package in tests); no Deno here.
 *
 * Notes keep the app's HTML (for a later two-way sync) and a Markdown copy (for Claude). Erased
 * notes go; notes in Recently deleted stay, with deleted_at.
 */
import type { FolderInfo, FoundNote, FullNote, NoteStore, Revision } from './mcp.ts';
import type { SyncPayload } from './sync.ts';

/** The few parts of the postgres client used here. */
export interface Sql {
  // deno-lint-ignore no-explicit-any
  (strings: TemplateStringsArray, ...values: any[]): Promise<any[]>;
  unsafe(query: string): Promise<unknown>;
  begin<T>(fn: (tx: Sql) => Promise<T>): Promise<T>;
}

export const SCHEMA = `
create schema if not exists celestial;
create table if not exists celestial.folders (
  id text primary key,
  parent_id text,
  name text not null default '',
  kind text not null default 'folder',
  info jsonb not null default '{}'::jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  copied_at timestamptz not null default now()
);
create table if not exists celestial.notes (
  id text primary key,
  folder_id text not null default '',
  title text not null default '',
  html text not null default '',
  text text not null default '',
  markdown text not null default '',
  tags text not null default '',
  links jsonb not null default '{}'::jsonb,
  info jsonb not null default '{}'::jsonb,
  revise jsonb,
  revise_next date,
  created_at timestamptz,
  updated_at timestamptz,
  deleted_at timestamptz,
  copied_at timestamptz not null default now(),
  search tsvector generated always as (to_tsvector('simple'::regconfig, title || ' ' || text)) stored
);
create index if not exists notes_search on celestial.notes using gin (search);
create index if not exists notes_folder on celestial.notes (folder_id);
create index if not exists notes_links on celestial.notes using gin (links jsonb_path_ops);
create table if not exists celestial.items (
  id text primary key,
  kind text not null default 'reminder',
  title text not null default '',
  label text not null default '',
  note_ids text[] not null default '{}',
  task_ids text[] not null default '{}',
  info jsonb not null default '{}'::jsonb,
  copied_at timestamptz not null default now()
);
create table if not exists celestial.tasks (
  id text primary key,
  text text not null default '',
  label text not null default '',
  done boolean not null default false,
  note_id text,
  info jsonb not null default '{}'::jsonb,
  copied_at timestamptz not null default now()
);
create table if not exists celestial.revision_plans (
  id text primary key,
  name text not null default '',
  plan jsonb not null default '{}'::jsonb,
  copied_at timestamptz not null default now()
);
create table if not exists celestial.meta (
  key text primary key,
  value text not null
);
-- Files of erased notes stay in storage this long, so a daily backup from those days can bring them back.
create table if not exists celestial.erased_files (
  id text primary key,
  path text not null,
  erased_at timestamptz not null default now()
);
create table if not exists celestial.files (
  id text primary key,
  note_id text not null default '',
  kind text not null default '',
  name text not null default '',
  mime text not null default '',
  size bigint not null default 0,
  text text not null default '',
  read_state text not null default '',
  info jsonb not null default '{}'::jsonb,
  path text,
  uploaded_at timestamptz,
  created_at timestamptz,
  copied_at timestamptz not null default now(),
  search tsvector generated always as (to_tsvector('simple'::regconfig, coalesce(name, '') || ' ' || coalesce(text, ''))) stored
);
create index if not exists files_note on celestial.files (note_id);
create index if not exists files_search on celestial.files using gin (search);
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on schema celestial from anon, authenticated';
  end if;
end $$;
`;

export async function ensureSchema(sql: Sql): Promise<void> {
  await sql.unsafe(SCHEMA);
}

// Values go in as they are: the client turns them into JSON for a jsonb parameter (a JSON string would be sent twice).
const ms = (d: unknown): number | null => (d instanceof Date ? d.getTime() : d == null ? null : new Date(String(d)).getTime());

/**
 * Saves a copy from the phone in one go. `filePaths` gets the stored files of erased ones (the
 * caller deletes them from file storage).
 */
export async function applySync(sql: Sql, s: SyncPayload, filePaths: string[] = []) {
  return await sql.begin(async (tx) => {
    if (s.folders) {
      await tx`delete from celestial.folders where id not in (select jsonb_array_elements_text(${s.folders.map((f) => f.id)}::jsonb))`;
      if (s.folders.length)
        await tx`
          insert into celestial.folders (id, parent_id, name, kind, info, created_at, updated_at, deleted_at, copied_at)
          select r.id, r.parent_id, coalesce(r.name, ''), coalesce(r.kind, 'folder'), coalesce(r.info, '{}'::jsonb),
            to_timestamp(r.created_at / 1000.0), to_timestamp(r.updated_at / 1000.0), to_timestamp(r.deleted_at / 1000.0), now()
          from jsonb_to_recordset(${s.folders}::jsonb) as r(id text, parent_id text, name text, kind text, info jsonb,
            created_at double precision, updated_at double precision, deleted_at double precision)
          on conflict (id) do update set parent_id = excluded.parent_id, name = excluded.name, kind = excluded.kind,
            info = excluded.info, created_at = excluded.created_at, updated_at = excluded.updated_at,
            deleted_at = excluded.deleted_at, copied_at = now()`;
    }
    if (s.notes.length)
      await tx`
        insert into celestial.notes (id, folder_id, title, html, text, markdown, tags, links, info, revise, revise_next,
          created_at, updated_at, deleted_at, copied_at)
        select r.id, coalesce(r.folder_id, ''), coalesce(r.title, ''), coalesce(r.html, ''), coalesce(r.text, ''),
          coalesce(r.markdown, ''), coalesce(r.tags, ''), coalesce(r.links, '{}'::jsonb), coalesce(r.info, '{}'::jsonb),
          r.revise, r.revise_next,
          to_timestamp(r.created_at / 1000.0), to_timestamp(r.updated_at / 1000.0), to_timestamp(r.deleted_at / 1000.0), now()
        from jsonb_to_recordset(${s.notes}::jsonb) as r(id text, folder_id text, title text, html text, text text,
          markdown text, tags text, links jsonb, info jsonb, revise jsonb, revise_next date, created_at double precision,
          updated_at double precision, deleted_at double precision)
        on conflict (id) do update set folder_id = excluded.folder_id, title = excluded.title, html = excluded.html,
          text = excluded.text, markdown = excluded.markdown, tags = excluded.tags, links = excluded.links,
          info = excluded.info, revise = excluded.revise, revise_next = excluded.revise_next,
          created_at = excluded.created_at, updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at, copied_at = now()`;
    if (s.removed.length) {
      await tx`delete from celestial.notes where id in (select jsonb_array_elements_text(${s.removed}::jsonb))`;
      // A note erased for good takes its files with it (the phone also sends them as removed; this catches any left).
      await tx`
        with gone as (
          delete from celestial.files where note_id in (select jsonb_array_elements_text(${s.removed}::jsonb)) returning id, path)
        insert into celestial.erased_files (id, path) select id, path from gone where path is not null
        on conflict (id) do nothing`;
    }
    if (s.items) {
      await tx`delete from celestial.items where id not in (select jsonb_array_elements_text(${s.items.map((i) => i.id)}::jsonb))`;
      if (s.items.length)
        await tx`
          insert into celestial.items (id, kind, title, label, note_ids, task_ids, info, copied_at)
          select r.id, coalesce(r.kind, 'reminder'), coalesce(r.title, ''), coalesce(r.label, ''),
            coalesce(array(select jsonb_array_elements_text(r.note_ids)), '{}'),
            coalesce(array(select jsonb_array_elements_text(r.task_ids)), '{}'), coalesce(r.info, '{}'::jsonb), now()
          from jsonb_to_recordset(${s.items}::jsonb) as r(id text, kind text, title text, label text, note_ids jsonb, task_ids jsonb, info jsonb)
          on conflict (id) do update set kind = excluded.kind, title = excluded.title, label = excluded.label,
            note_ids = excluded.note_ids, task_ids = excluded.task_ids, info = excluded.info, copied_at = now()`;
    }
    if (s.tasks) {
      await tx`delete from celestial.tasks where id not in (select jsonb_array_elements_text(${s.tasks.map((t) => t.id)}::jsonb))`;
      if (s.tasks.length)
        await tx`
          insert into celestial.tasks (id, text, label, done, note_id, info, copied_at)
          select r.id, coalesce(r.text, ''), coalesce(r.label, ''), coalesce(r.done, false), r.note_id, coalesce(r.info, '{}'::jsonb), now()
          from jsonb_to_recordset(${s.tasks}::jsonb) as r(id text, text text, label text, done boolean, note_id text, info jsonb)
          on conflict (id) do update set text = excluded.text, label = excluded.label, done = excluded.done,
            note_id = excluded.note_id, info = excluded.info, copied_at = now()`;
    }
    if (s.plans) {
      await tx`delete from celestial.revision_plans where id not in (select jsonb_array_elements_text(${s.plans.map((p) => p.id)}::jsonb))`;
      if (s.plans.length)
        await tx`
          insert into celestial.revision_plans (id, name, plan, copied_at)
          select r.id, coalesce(r.name, ''), coalesce(r.plan, '{}'::jsonb), now()
          from jsonb_to_recordset(${s.plans}::jsonb) as r(id text, name text, plan jsonb)
          on conflict (id) do update set name = excluded.name, plan = excluded.plan, copied_at = now()`;
    }
    if (s.tz) await tx`insert into celestial.meta (key, value) values ('tz', ${s.tz}) on conflict (key) do update set value = excluded.value`;
    if (s.files?.length)
      await tx`
        insert into celestial.files (id, note_id, kind, name, mime, size, text, read_state, info, created_at, copied_at)
        select r.id, coalesce(r.note_id, ''), coalesce(r.kind, ''), coalesce(r.name, ''), coalesce(r.mime, ''),
          coalesce(r.size, 0)::bigint, coalesce(r.text, ''), coalesce(r.read_state, ''), coalesce(r.info, '{}'::jsonb),
          to_timestamp(r.created_at / 1000.0), now()
        from jsonb_to_recordset(${s.files}::jsonb) as r(id text, note_id text, kind text, name text, mime text,
          size double precision, text text, read_state text, info jsonb, created_at double precision)
        on conflict (id) do update set note_id = excluded.note_id, kind = excluded.kind, name = excluded.name,
          mime = excluded.mime, size = excluded.size, text = excluded.text, read_state = excluded.read_state,
          info = excluded.info, created_at = excluded.created_at, copied_at = now(),
          uploaded_at = case when celestial.files.size = excluded.size then celestial.files.uploaded_at end`;
    if (s.files_removed?.length) {
      await tx`
        with gone as (
          delete from celestial.files where id in (select jsonb_array_elements_text(${s.files_removed}::jsonb)) returning id, path)
        insert into celestial.erased_files (id, path) select id, path from gone where path is not null
        on conflict (id) do nothing`;
    }
    // Erased more than 15 days ago: out of storage for good.
    const old = await tx`delete from celestial.erased_files where erased_at < now() - make_interval(days => ${KEEP_DAYS}) returning path`;
    filePaths.push(...old.map((g) => g.path as string));
    const [n] = await tx`select count(*)::int as notes from celestial.notes`;
    return { ok: true, saved: s.notes.length, removed: s.removed.length, notes: n.notes as number, files: s.files?.length ?? 0 };
  });
}

/**
 * Typed words as a prefix search: every word, each matching the start of a word in the note
 * ("grad" finds "graded"). Letters, marks and digits of any script; null when nothing is left.
 */
export function prefixQuery(words: string[]): string | null {
  // Marks too: Hindi's vowel signs (ा, ि…) are marks, not letters.
  const parts = words.map((w) => w.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '')).filter(Boolean);
  return parts.length ? parts.map((w) => `'${w.toLowerCase()}':*`).join(' & ') : null;
}

type RevisionRow = { revise: Record<string, unknown> | null; due: string | null; plan_name: string; plan_text: string };

/** A note's revision as Claude reads it. */
function revisionOf(n: Record<string, unknown>): Revision {
  const r = n as unknown as RevisionRow;
  const v = r.revise ?? {};
  const count = (x: unknown) => (typeof x === 'number' ? x : 0);
  return {
    text: r.plan_text,
    plan: r.plan_name,
    due: r.due,
    nextLabel: typeof v.next_label === 'string' ? v.next_label : '',
    done: count(v.done),
    skipped: count(v.skipped),
  };
}

/** A file's place in file storage: files/<its note>/<its id>.<ext>. */
export async function fileForUpload(sql: Sql, id: string): Promise<{ path: string; size: number; mime: string } | null> {
  const [f] = await sql`select note_id, size, mime, info ->> 'ext' as ext from celestial.files where id = ${id}`;
  if (!f) return null;
  const ext = String(f.ext ?? '').replace(/[^\w]/g, '').slice(0, 10);
  const note = String(f.note_id || 'none').replace(/[^\w.-]/g, '_');
  return { path: `files/${note}/${id}${ext ? `.${ext}` : ''}`, size: Number(f.size), mime: String(f.mime || 'application/octet-stream') };
}

/** Files the phone still has to upload (oldest first; too big ones left out). */
export async function missingFiles(sql: Sql): Promise<string[]> {
  const rows = await sql`
    select id from celestial.files where uploaded_at is null and size <= ${50 * 1024 ** 2}
    order by created_at nulls last limit 200`;
  return rows.map((r) => r.id as string);
}

export async function markUploaded(sql: Sql, id: string, path: string): Promise<boolean> {
  const rows = await sql`update celestial.files set path = ${path}, uploaded_at = now() where id = ${id} returning id`;
  return rows.length > 0;
}

/** How full the server is: stored files (bytes, how many) and the notes database. */
/** Erased notes' files, and daily backups, are kept this many days. */
export const KEEP_DAYS = 15;

export async function usage(
  sql: Sql,
  bucket: string
): Promise<{ files: { bytes: number; count: number }; db: { bytes: number }; notes: { live: number; deleted: number }; backups: { bytes: number; count: number } }> {
  // The plan's file space counts every bucket (Claude's pages too); the count is the notes' files.
  const [f] = await sql`
    select coalesce(sum((metadata ->> 'size')::bigint), 0)::bigint as bytes,
      count(*) filter (where bucket_id = ${bucket} and name like 'files/%')::int as count,
      coalesce(sum((metadata ->> 'size')::bigint) filter (where bucket_id = ${bucket} and name like 'backups/%' and name <> 'backups/selftest.json'), 0)::bigint as backup_bytes,
      count(*) filter (where bucket_id = ${bucket} and name like 'backups/%' and name <> 'backups/selftest.json')::int as backups
    from storage.objects`;
  const [d] = await sql`select pg_database_size(current_database())::bigint as bytes`;
  const [n] = await sql`
    select count(*) filter (where deleted_at is null)::int as live, count(*) filter (where deleted_at is not null)::int as deleted
    from celestial.notes`;
  return {
    files: { bytes: Number(f.bytes), count: Number(f.count) },
    db: { bytes: Number(d.bytes) },
    notes: { live: Number(n.live), deleted: Number(n.deleted) },
    backups: { bytes: Number(f.backup_bytes), count: Number(f.backups) },
  };
}

/** Claude's way into the notes. `db` gives the client once the tables are there. */
export function makeNoteStore(db: () => Promise<Sql>): NoteStore {
  return {
    async folders(): Promise<FolderInfo[]> {
      const sql = await db();
      const rows = await sql`
        select f.id, f.name, f.parent_id,
          (select count(*) from celestial.notes n where n.folder_id = f.id and n.deleted_at is null)::int as notes
        from celestial.folders f where f.deleted_at is null order by lower(f.name)`;
      return rows.map((r) => ({ id: r.id, name: r.name, parentId: r.parent_id, notes: r.notes }));
    },

    async find({ words, folderId, limit, deleted }): Promise<FoundNote[]> {
      const sql = await db();
      const q = prefixQuery(words);
      // A note matches by its own words or by the words read from its photos, PDFs and voice notes.
      let rows = q
        ? await sql`
            select n.id, n.title, n.updated_at, n.deleted_at, coalesce(f.name, n.folder_id) as folder,
              ts_headline('simple', n.text || ' ' || coalesce(ff.words, ''), query, 'MaxFragments=1, MaxWords=24, MinWords=8, StartSel=**, StopSel=**') as snippet
            from celestial.notes n left join celestial.folders f on f.id = n.folder_id
              left join lateral (select string_agg(fl.text, ' ') as words from celestial.files fl where fl.note_id = n.id) ff on true,
              to_tsquery('simple', ${q}) query
            where (n.search @@ query or exists (select 1 from celestial.files fl where fl.note_id = n.id and fl.search @@ query))
              and (${folderId}::text is null or n.folder_id = ${folderId})
              and (${deleted}::boolean or n.deleted_at is null)
            order by ts_rank(n.search, query) desc, n.updated_at desc nulls last limit ${limit}`
        : await sql`
            select n.id, n.title, n.updated_at, n.deleted_at, coalesce(f.name, n.folder_id) as folder, left(n.text, 160) as snippet
            from celestial.notes n left join celestial.folders f on f.id = n.folder_id
            where (${folderId}::text is null or n.folder_id = ${folderId}) and (${deleted}::boolean or n.deleted_at is null)
            order by n.updated_at desc nulls last limit ${limit}`;
      // Nothing by whole words: the words anywhere, even inside a word (any script, any database locale).
      if (q && !rows.length) {
        const likes = words.map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
        rows = await sql`
          select n.id, n.title, n.updated_at, n.deleted_at, coalesce(f.name, n.folder_id) as folder, left(n.text, 160) as snippet
          from celestial.notes n left join celestial.folders f on f.id = n.folder_id
            left join lateral (select string_agg(fl.name || ' ' || fl.text, ' ') as words from celestial.files fl where fl.note_id = n.id) ff on true
          where (n.title || ' ' || n.text || ' ' || coalesce(ff.words, '')) ilike all (${likes}::text[])
            and (${folderId}::text is null or n.folder_id = ${folderId}) and (${deleted}::boolean or n.deleted_at is null)
          order by n.updated_at desc nulls last limit ${limit}`;
      }
      return rows.map((r) => ({
        id: r.id,
        title: r.title,
        folder: r.folder,
        updatedAt: ms(r.updated_at),
        deleted: r.deleted_at != null,
        snippet: String(r.snippet ?? '').replace(/\s+/g, ' ').trim(),
      }));
    },

    async read(ids: string[]): Promise<FullNote[]> {
      const sql = await db();
      const want = ids;
      const notes = await sql`
        select n.*, coalesce(f.name, n.folder_id) as folder, n.revise_next::text as due,
          coalesce(p.name, n.revise ->> 'plan_name', '') as plan_name, coalesce(p.plan ->> 'text', n.revise ->> 'text', '') as plan_text
        from celestial.notes n left join celestial.folders f on f.id = n.folder_id
          left join celestial.revision_plans p on p.id = n.revise ->> 'plan'
        where n.id in (select jsonb_array_elements_text(${want}::jsonb))`;
      if (!notes.length) return [];
      const linked = [...new Set(notes.flatMap((n) => (n.links?.notes ?? []) as string[]))];
      const targets = linked.length
        ? await sql`
            select n.id, n.title, n.deleted_at, coalesce(f.name, n.folder_id) as folder
            from celestial.notes n left join celestial.folders f on f.id = n.folder_id
            where n.id in (select jsonb_array_elements_text(${linked}::jsonb))`
        : [];
      const from = await sql`
        select n.id, n.title, coalesce(f.name, n.folder_id) as folder, x.target
        from celestial.notes n left join celestial.folders f on f.id = n.folder_id,
          jsonb_array_elements_text(coalesce(n.links -> 'notes', '[]'::jsonb)) as x(target)
        where x.target in (select jsonb_array_elements_text(${want}::jsonb)) and n.deleted_at is null and n.id <> x.target`;
      const items = await sql`
        select * from celestial.items
        where note_ids && array(select jsonb_array_elements_text(${want}::jsonb))
          or id in (select jsonb_array_elements_text(${notes.flatMap((n) => (n.links?.items ?? []) as string[])}::jsonb))`;
      const tasks = await sql`
        select * from celestial.tasks
        where note_id in (select jsonb_array_elements_text(${want}::jsonb))
          or id in (select jsonb_array_elements_text(${notes.flatMap((n) => (n.links?.tasks ?? []) as string[])}::jsonb))`;
      const files = await sql`
        select id, note_id, kind, name, text, read_state, info, path is not null as stored from celestial.files
        where note_id in (select jsonb_array_elements_text(${want}::jsonb)) order by created_at nulls last, name`;
      const byId = new Map(notes.map((n) => [n.id as string, n]));
      return ids
        .map((id) => byId.get(id))
        .filter((n) => !!n)
        .map((n) => {
          const out = (n.links?.notes ?? []) as string[];
          const itemIds = (n.links?.items ?? []) as string[];
          const taskIds = (n.links?.tasks ?? []) as string[];
          return {
            id: n.id,
            title: n.title,
            folder: n.folder,
            folderId: n.folder_id,
            tags: n.tags,
            createdAt: ms(n.created_at),
            updatedAt: ms(n.updated_at),
            deleted: n.deleted_at != null,
            markdown: n.markdown || n.text,
            web: (n.links?.web ?? []) as { url: string; title: string }[],
            linksTo: out.map((id) => {
              const t = targets.find((x) => x.id === id);
              return { id, title: t?.title ?? '', folder: t?.folder ?? '', deleted: !t || t.deleted_at != null };
            }),
            linkedFrom: from.filter((x) => x.target === n.id).map((x) => ({ id: x.id, title: x.title, folder: x.folder })),
            items: items
              .filter((i) => (i.note_ids as string[]).includes(n.id) || itemIds.includes(i.id))
              .map((i) => ({ id: i.id, kind: i.kind, title: i.title, label: i.label })),
            tasks: tasks
              .filter((t) => t.note_id === n.id || taskIds.includes(t.id))
              .map((t) => ({ id: t.id, text: t.text, label: t.label, done: t.done })),
            revision: n.revise ? revisionOf(n) : null,
            files: files
              .filter((f) => f.note_id === n.id)
              .map((f) => ({
                id: f.id as string,
                kind: f.kind as string,
                name: f.name as string,
                words: f.text as string,
                reading: f.read_state as string,
                pages: typeof f.info?.pages === 'number' ? (f.info.pages as number) : null,
                stored: !!f.stored,
              })),
          };
        });
    },

    async revisions(days: number) {
      const sql = await db();
      const [meta] = await sql`select value from celestial.meta where key = 'tz'`;
      let today = '';
      try {
        const [t] = await sql`select (now() at time zone ${(meta?.value as string) || 'UTC'})::date::text as today`;
        today = t.today as string;
      } catch {
        const [t] = await sql`select (now() at time zone 'UTC')::date::text as today`;
        today = t.today as string;
      }
      const rows = await sql`
        select n.id, n.title, coalesce(f.name, n.folder_id) as folder, n.revise, n.revise_next::text as due,
          coalesce(p.name, n.revise ->> 'plan_name', '') as plan_name, coalesce(p.plan ->> 'text', n.revise ->> 'text', '') as plan_text
        from celestial.notes n left join celestial.folders f on f.id = n.folder_id
          left join celestial.revision_plans p on p.id = n.revise ->> 'plan'
        where n.deleted_at is null and n.revise_next is not null and n.revise_next <= ${today}::date + ${days}::int
        order by n.revise_next, lower(n.title)`;
      const [all] = await sql`select count(*)::int as total from celestial.notes where deleted_at is null and revise is not null`;
      return {
        today,
        total: all.total as number,
        notes: rows.map((n) => ({ id: n.id as string, title: n.title as string, folder: n.folder as string, ...revisionOf(n) })),
      };
    },
  };
}
