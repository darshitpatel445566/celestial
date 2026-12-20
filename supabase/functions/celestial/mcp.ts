/**
 * The Celestial connector's MCP side, with no Supabase or Deno in it (tests run it with in-memory
 * stores): JSON-RPC over plain HTTP POST, no sessions, no event streams. Claude adds it as a custom
 * connector and can then push HTML pages into Celestial's Claude tab, and read Darshit's notes (the
 * phone keeps a copy of them on the server): folders, search, whole notes with their connections.
 */

export type StoredPage = { id: string; title: string; html: string; createdAt: number };

/** Where pages are kept (Supabase Storage in the function; a list in tests). */
export interface PageStore {
  add(page: StoredPage): Promise<void>;
  /** Newest first */
  recent(limit: number): Promise<Omit<StoredPage, 'html'>[]>;
}

export type FolderInfo = { id: string; name: string; parentId: string | null; notes: number };
export type FoundNote = { id: string; title: string; folder: string; updatedAt: number | null; deleted: boolean; snippet: string };
export type FullNote = {
  id: string;
  title: string;
  folder: string;
  folderId: string;
  tags: string;
  createdAt: number | null;
  updatedAt: number | null;
  /** In Recently deleted */
  deleted: boolean;
  markdown: string;
  web: { url: string; title: string }[];
  /** Notes this one links to (title '' when that note isn't on the server) */
  linksTo: { id: string; title: string; folder: string; deleted: boolean }[];
  linkedFrom: { id: string; title: string; folder: string }[];
  items: { id: string; kind: string; title: string; label: string }[];
  tasks: { id: string; text: string; label: string; done: boolean }[];
  /** Under revision: its schedule and where it stands */
  revision: Revision | null;
  /** Its photos, PDFs, voice notes and other files, with the words read from them */
  files?: FileInfo[];
};

export type FileInfo = { id: string; kind: string; name: string; words: string; reading: string; pages: number | null; stored: boolean };

export type Revision = {
  /** Its schedule in words ("Every 10 days") */
  text: string;
  /** Its plan's name ('' for a schedule of its own) */
  plan: string;
  /** Next due "yyyy-mm-dd" (his day), or null when its schedule has ended */
  due: string | null;
  /** "3rd revision" */
  nextLabel: string;
  done: number;
  skipped: number;
};
export type DueRevisions = { today: string; total: number; notes: ({ id: string; title: string; folder: string } & Revision)[] };

/** The notes the phone copied (Postgres in the function; lists in tests). */
export interface NoteStore {
  folders(): Promise<FolderInfo[]>;
  /** By words (all of them, each the start of a word), or the latest when there are none */
  find(q: { words: string[]; folderId: string | null; limit: number; deleted: boolean }): Promise<FoundNote[]>;
  /** In the order asked */
  read(ids: string[]): Promise<FullNote[]>;
  /** Notes due within `days` of his today (late ones too), soonest first */
  revisions(days: number): Promise<DueRevisions>;
  /** A photo's picture from file storage, or why it can't be shown */
  photo?(id: string): Promise<Photo | string>;
}

export type Photo = { name: string; mime: string; data: string };

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type RpcMessage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
type RpcReply = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

/** Newest first; a client asking for one of these gets it back. */
export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export const MAX_HTML = 2_000_000;
export const MAX_TITLE = 120;

export const MAX_READ = 10;
/** A note's Markdown at most, and a read_notes answer at most (characters) */
const NOTE_CAP = 60_000;
const ANSWER_CAP = 250_000;

const INSTRUCTIONS =
  "Celestial is Darshit's own notes-and-alarms app on his Android phone. push_page puts an HTML page " +
  'into its Claude tab and his phone gets a notification. Make each page one complete, self-contained ' +
  'HTML file (CSS inline, no outside scripts or fonts it cannot do without), easy to read on a phone ' +
  'about 400 px wide. Give it a short title he will recognise in a list. ' +
  'His notes are here too, as the phone last copied them: list_folders, find_notes (words or a folder) and ' +
  'read_notes (whole notes as Markdown with their links, the notes they link to and from, and their alarms, ' +
  'reminders and tasks). Follow the connections you need for context; nothing you read changes his notes. ' +
  'He revises whole notes on spaced plans: revision_due lists what is late, due today and coming up; read those ' +
  'notes and make the revision the way he asks (you decide what in a note is the point and what is context). ' +
  "A note's photos come with the words read from them on his phone; when those aren't enough (layout, who " +
  'wrote what, colours, an exact link or code), view_photo shows you the photo itself.';

export const TOOLS = [
  {
    name: 'push_page',
    title: 'Push a page to Celestial',
    description:
      "Saves an HTML page to the Claude tab of Darshit's Celestial app; his phone shows it and notifies him. " +
      'Use one self-contained HTML document (inline CSS), readable on a phone.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: `Short title shown in the list and the notification (up to ${MAX_TITLE} characters)` },
        html: { type: 'string', description: 'The whole page: an HTML document with its CSS inline' },
      },
      required: ['title', 'html'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: 'list_pages',
    title: 'List pages in Celestial',
    description: 'The pages pushed to Celestial most recently (titles and dates, newest first), e.g. to avoid repeating one.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many (default 10)' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'list_folders',
    title: "List Darshit's note folders",
    description: 'His note folders (folders inside folders indented) with how many notes each holds, and their ids for find_notes.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'find_notes',
    title: "Find Darshit's notes",
    description:
      'Notes whose title or text has all the words (each may be the start of a word: "grad" finds "graded"), ' +
      'best first; with no words, the latest changed. Optionally in one folder (name or id). Gives ids, ' +
      'titles, folders, dates and a few words around the match; read_notes gives the whole notes.',
    inputSchema: {
      type: 'object',
      properties: {
        words: { type: 'string', description: 'What to look for (any language); leave out for the latest notes' },
        folder: { type: 'string', description: 'A folder name or id, to look only there' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many (default 15)' },
        include_deleted: { type: 'boolean', description: 'Also notes in Recently deleted (default false)' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'read_notes',
    title: "Read Darshit's notes",
    description:
      `Whole notes (up to ${MAX_READ}) by id, as Markdown, each with its folder, dates, web links, the notes it ` +
      'links to and the notes that link to it (with ids, to read next), and its alarms, reminders and tasks.',
    inputSchema: {
      type: 'object',
      properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: MAX_READ, description: 'Note ids' } },
      required: ['ids'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'view_photo',
    title: 'See a photo in his notes',
    description:
      "A photo kept with one of his notes (a screenshot, a bill, a page), as the picture itself: for what the words " +
      'read from it miss, such as layout, who wrote which message, colours or an exact link or code. Give its id ' +
      "from read_notes (the note's Files list).",
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: "The photo's id (from read_notes)" } },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'revision_due',
    title: "Darshit's notes due for revision",
    description:
      'Notes under revision that are late, due today, or due in the next days (default 7), each with its plan, ' +
      'which revision is next, and its id for read_notes. Dates are his own days (his time zone).',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'integer', minimum: 0, maximum: 365, description: 'How many days ahead (default 7; 0 = only late and today)' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

function revisionLine(r: Revision): string {
  const what = [r.plan ? `plan “${r.plan}”` : '', r.text].filter(Boolean).join(': ') || 'its own schedule';
  const where = r.due ? `next ${r.due}${r.nextLabel ? ` (${r.nextLabel})` : ''}` : 'finished';
  return `revision: ${what} · ${where} · ${r.done} done, ${r.skipped} skipped`;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

function dueList(d: DueRevisions, days: number): string {
  const until = new Date(Date.parse(`${d.today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const head = `Today is ${d.today} (his day). ${d.total} ${d.total === 1 ? 'note' : 'notes'} under revision; ${d.notes.length} due by ${until}.`;
  if (!d.notes.length) return head;
  const row = (n: DueRevisions['notes'][number], when: string) =>
    `- ${n.title || '(untitled)'} — ${n.folder || '?'} · ${when} · ${[n.plan, n.text].filter(Boolean).join(': ') || 'its own schedule'}` +
    `${n.nextLabel ? ` · ${n.nextLabel}` : ''} · id ${n.id}`;
  const late = d.notes.filter((n) => n.due && n.due < d.today);
  const now = d.notes.filter((n) => n.due === d.today);
  const soon = d.notes.filter((n) => n.due && n.due > d.today);
  const parts = [head];
  if (late.length) parts.push(`Late:\n${late.map((n) => row(n, `due ${n.due}, ${daysBetween(n.due as string, d.today)} days late`)).join('\n')}`);
  if (now.length) parts.push(`Today:\n${now.map((n) => row(n, 'due today')).join('\n')}`);
  if (soon.length) parts.push(`Coming up:\n${soon.map((n) => row(n, `due ${n.due}`)).join('\n')}`);
  return parts.join('\n\n');
}

const day = (t: number | null) => (t ? new Date(t).toISOString().slice(0, 10) : '?');

function folderTree(list: FolderInfo[]): string {
  const known = new Set(list.map((f) => f.id));
  const lines: string[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const f of list.filter((x) => (x.parentId && known.has(x.parentId) ? x.parentId : null) === parent)) {
      lines.push(`${'  '.repeat(depth)}- ${f.name || '(no name)'} (${f.notes}) — id ${f.id}`);
      if (depth < 8) walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return lines.join('\n');
}

function fullNote(n: FullNote): string {
  const head = [
    `# ${n.title || '(untitled)'}`,
    `id ${n.id} · folder: ${n.folder || '?'} · made ${day(n.createdAt)} · changed ${day(n.updatedAt)}${n.deleted ? ' · in Recently deleted' : ''}`,
  ];
  if (n.tags.trim()) head.push(`tags: ${n.tags.trim()}`);
  if (n.revision) head.push(revisionLine(n.revision));
  const body = n.markdown.length > NOTE_CAP ? `${n.markdown.slice(0, NOTE_CAP)}\n\n…(the rest is cut: read this note alone for all of it)` : n.markdown;
  const parts = [head.join('\n'), body.trim() || '(empty)'];
  const list = (title: string, rows: string[]) => {
    if (rows.length) parts.push(`${title}:\n${rows.map((r) => `- ${r}`).join('\n')}`);
  };
  list('Web links', n.web.map((w) => (w.title ? `${w.title} — ${w.url}` : w.url)));
  list(
    'Links to these notes',
    n.linksTo.map((l) => (l.title || !l.deleted ? `${l.title || '(untitled)'} (${l.folder}) — id ${l.id}${l.deleted ? ', in Recently deleted' : ''}` : `id ${l.id} (not on the server)`))
  );
  list('Linked from', n.linkedFrom.map((l) => `${l.title || '(untitled)'} (${l.folder}) — id ${l.id}`));
  list('Alarms and reminders', n.items.map((i) => `${i.kind === 'alarm' ? 'Alarm' : 'Reminder'}: ${i.title}${i.label ? ` — ${i.label}` : ''}`));
  list('Tasks', n.tasks.map((t) => `[${t.done ? 'x' : ' '}] ${t.text}${t.label ? ` — ${t.label}` : ''}`));
  const files = n.files ?? [];
  if (files.length)
    parts.push(
      `Files (${files.length}):\n` +
        files
          .map((f) => {
            const what = { photo: 'Photo', pdf: 'PDF', voice: 'Voice note', file: 'File' }[f.kind] ?? 'File';
            const see = f.kind === 'photo' && f.stored ? ' (view_photo shows the picture)' : '';
            const words = f.words.trim();
            const shown = words.length > FILE_WORDS_CAP ? `${words.slice(0, FILE_WORDS_CAP)}…(cut)` : words;
            const state = words
              ? `words read from it:\n${shown}`
              : f.reading === 'waiting'
                ? '(its words are still being read on the phone)'
                : f.reading === 'failed'
                  ? '(reading its words failed on the phone)'
                  : '(no words read from it)';
            return `- ${what} “${f.name}”${f.pages ? `, ${f.pages} pages` : ''} — id ${f.id}${see}, ${state}`;
          })
          .join('\n')
    );
  return parts.join('\n\n');
}

/** Words shown per file in read_notes (a long PDF's text is cut there). */
const FILE_WORDS_CAP = 12_000;

const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], isError });

class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string
  ) {
    super(message);
  }
}

async function callTool(
  name: unknown,
  args: Record<string, unknown>,
  store: PageStore,
  now: () => number,
  newId: () => string,
  notes: NoteStore | null
) {
  if (name === 'push_page') {
    const title = typeof args.title === 'string' ? args.title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE) : '';
    const html = typeof args.html === 'string' ? args.html : '';
    if (!title) return text('A title is needed.', true);
    if (!html.trim()) return text('The page is empty: send the whole HTML document.', true);
    if (html.length > MAX_HTML) return text(`The page is too big (${html.length} characters; at most ${MAX_HTML}).`, true);
    const page = { id: newId(), title, html, createdAt: now() };
    await store.add(page);
    return text(`Pushed "${title}" to Celestial. His phone will show it in the Claude tab.`);
  }
  if (name === 'list_pages') {
    const limit = Math.min(50, Math.max(1, Number(args.limit) || 10));
    const pages = await store.recent(limit);
    if (!pages.length) return text('No pages yet.');
    return text(pages.map((p) => `${new Date(p.createdAt).toISOString().slice(0, 16).replace('T', ' ')} UTC  ${p.title}`).join('\n'));
  }
  if (name === 'list_folders' || name === 'find_notes' || name === 'read_notes' || name === 'revision_due' || name === 'view_photo') {
    if (!notes) return text('His notes are not on the server yet.', true);
    if (name === 'view_photo') {
      const id = typeof args.id === 'string' ? args.id.trim() : '';
      if (!id) return text("Give the photo's id (read_notes lists a note's files with their ids).", true);
      if (!notes.photo) return text('Photos are not on the server yet.', true);
      const got = await notes.photo(id);
      if (typeof got === 'string') return text(got, true);
      return { content: [{ type: 'image', data: got.data, mimeType: got.mime }, { type: 'text', text: `“${got.name}”` }], isError: false };
    }
    if (name === 'revision_due') {
      const days = Math.min(365, Math.max(0, Number.isFinite(Number(args.days)) && args.days !== undefined ? Math.floor(Number(args.days)) : 7));
      return text(dueList(await notes.revisions(days), days));
    }
    if (name === 'list_folders') {
      const list = await notes.folders();
      return text(list.length ? `Folders (notes in each):\n${folderTree(list)}` : 'No folders copied yet.');
    }
    if (name === 'find_notes') {
      const words = typeof args.words === 'string' ? args.words.split(/\s+/).filter(Boolean).slice(0, 12) : [];
      const limit = Math.min(50, Math.max(1, Number(args.limit) || 15));
      let folderId: string | null = null;
      if (typeof args.folder === 'string' && args.folder.trim()) {
        const want = args.folder.trim().toLowerCase();
        const all = await notes.folders();
        const f = all.find((x) => x.id === args.folder) ?? all.find((x) => x.name.toLowerCase() === want);
        if (!f) return text(`No folder "${args.folder}". list_folders shows them.`, true);
        folderId = f.id;
      }
      const found = await notes.find({ words, folderId, limit, deleted: args.include_deleted === true });
      if (!found.length) return text(words.length ? `No notes with "${words.join(' ')}".` : 'No notes there.');
      const rows = found.map(
        (f) =>
          `- ${f.title || '(untitled)'} — ${f.folder || '?'} · changed ${day(f.updatedAt)}${f.deleted ? ' · in Recently deleted' : ''} · id ${f.id}` +
          (f.snippet ? `\n  “${f.snippet}”` : '')
      );
      return text(`${found.length} ${found.length === 1 ? 'note' : 'notes'}${words.length ? ', best first' : ', latest first'}:\n${rows.join('\n')}`);
    }
    const ids = Array.isArray(args.ids) ? [...new Set(args.ids.filter((x): x is string => typeof x === 'string'))] : [];
    if (!ids.length) return text('Give the ids of the notes to read (find_notes shows them).', true);
    if (ids.length > MAX_READ) return text(`At most ${MAX_READ} notes at a time.`, true);
    const got = await notes.read(ids);
    const missing = ids.filter((id) => !got.some((n) => n.id === id));
    let out = got.map(fullNote).join('\n\n---\n\n');
    if (out.length > ANSWER_CAP) out = `${out.slice(0, ANSWER_CAP)}\n\n…(cut: ask for fewer notes at a time)`;
    if (missing.length) out += `${out ? '\n\n' : ''}Not found: ${missing.join(', ')}`;
    return text(out || 'Not found.', !got.length);
  }
  throw new RpcError(-32602, `Unknown tool: ${String(name)}`);
}

async function reply(msg: RpcMessage, store: PageStore, now: () => number, newId: () => string, notes: NoteStore | null): Promise<unknown> {
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '';
      return {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'celestial', title: 'Celestial', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      };
    }
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call': {
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      return callTool(msg.params?.name, args, store, now, newId, notes);
    }
    default:
      throw new RpcError(-32601, `Method not found: ${String(msg.method)}`);
  }
}

/**
 * One HTTP POST body (a message or a batch): the replies to send back (null: only notifications
 * came, answer 202 with no body).
 */
export async function handleRpc(
  body: unknown,
  store: PageStore,
  now: () => number = Date.now,
  newId: () => string = () => crypto.randomUUID(),
  notes: NoteStore | null = null
): Promise<RpcReply | RpcReply[] | null> {
  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as RpcMessage[];
  const replies: RpcReply[] = [];
  for (const msg of messages) {
    if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string') {
      replies.push({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
      continue;
    }
    // A notification (no id) gets no reply.
    if (msg.id === undefined || msg.id === null) continue;
    try {
      replies.push({ jsonrpc: '2.0', id: msg.id, result: (await reply(msg, store, now, newId, notes)) as Json });
    } catch (e) {
      const code = e instanceof RpcError ? e.code : -32603;
      replies.push({ jsonrpc: '2.0', id: msg.id, error: { code, message: e instanceof Error ? e.message : 'Internal error' } });
    }
  }
  if (!replies.length) return null;
  return batch ? replies : replies[0];
}

/** Same length and same characters, without stopping at the first difference. */
export function sameKey(given: string, want: string): boolean {
  if (!want || given.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= given.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

/** The key a request carries: `Authorization: Bearer <key>` (Claude's connector header), or `/mcp/<key>` in the path. */
export function keyOf(authorization: string | null, path: string): string {
  const bearer = /^Bearer\s+(.+)$/i.exec(authorization ?? '')?.[1]?.trim();
  if (bearer) return bearer;
  const inPath = /\/mcp\/([^/]+)$/.exec(path)?.[1];
  return inPath ? decodeURIComponent(inPath) : '';
}
