/**
 * What the phone sends to keep its copy on the server (POST /celestial/sync), checked and tidied.
 * Plain TypeScript (no Deno, no database): tests run it directly.
 *
 * - notes: notes that changed (each whole); `removed`: notes erased for good on the phone (out of
 *   Recently deleted), which go from the server too. Notes in Recently deleted stay, with deleted_at.
 * - folders, items (alarms and reminders), tasks, plans (revision plans): when sent, the whole list
 *   (the server's becomes it). tz: the phone's time zone, so the server knows which day it is.
 */

export type WebLink = { url: string; title: string };
export type NoteLinks = { notes: string[]; items: string[]; tasks: string[]; web: WebLink[] };

export type SyncNote = {
  id: string;
  folder_id: string;
  title: string;
  /** The note as the app keeps it */
  html: string;
  /** Its words, for search */
  text: string;
  /** The note as Markdown: what Claude reads */
  markdown: string;
  tags: string;
  links: NoteLinks;
  /** Anything else of the note's (pins, font, checklist counts…) */
  info: Record<string, unknown>;
  /** Its revision (src/notes/revision.ts, plus the schedule in words), or null */
  revise: Record<string, unknown> | null;
  /** The day it is next due ("yyyy-mm-dd") */
  revise_next: string | null;
  /** Times in ms */
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
};
export type SyncFolder = {
  id: string;
  parent_id: string | null;
  name: string;
  kind: string;
  info: Record<string, unknown>;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
};
export type SyncItem = { id: string; kind: string; title: string; label: string; note_ids: string[]; task_ids: string[]; info: Record<string, unknown> };
export type SyncTask = { id: string; text: string; label: string; done: boolean; note_id: string | null; info: Record<string, unknown> };
export type SyncPlan = { id: string; name: string; plan: Record<string, unknown> };
/** A photo, PDF, voice note or other file of a note, with the words read from it. */
export type SyncFile = {
  id: string;
  note_id: string;
  kind: string;
  name: string;
  mime: string;
  size: number;
  /** Words read from it (a photo, a scan or a PDF's text; a voice note's words) */
  text: string;
  read_state: string;
  /** width, height, duration, pages, ext, highlights … */
  info: Record<string, unknown>;
  created_at: number;
};
export type SyncPayload = {
  notes: SyncNote[];
  removed: string[];
  folders?: SyncFolder[];
  items?: SyncItem[];
  tasks?: SyncTask[];
  plans?: SyncPlan[];
  tz?: string;
  /** Files changed since the last copy (not the whole list) */
  files?: SyncFile[];
  /** Files gone from the phone (their notes erased) */
  files_removed?: string[];
};

export const MAX_NOTES = 200;
export const MAX_NOTE_HTML = 4_000_000;
const ID = /^[\w:.-]{1,128}$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
// NULs can't be kept in Postgres text (some PDFs' words have them).
const str = (v: unknown, max = 1_000_000) => (typeof v === 'string' ? v.replace(/\u0000/g, '').slice(0, max) : '');
/** Words kept for search, a note's or a file's: Postgres indexes about 1 MB of words a row at most. */
export const MAX_WORDS = 400_000;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && ID.test(x)))] : []);
const info = (v: unknown): Obj => (isObj(v) ? v : {});

function links(v: unknown): NoteLinks {
  const o = isObj(v) ? v : {};
  const web = Array.isArray(o.web)
    ? o.web
        .filter(isObj)
        .map((w) => ({ url: str(w.url, 4000), title: str(w.title, 500) }))
        .filter((w) => /^https?:\/\//i.test(w.url))
    : [];
  return { notes: ids(o.notes), items: ids(o.items), tasks: ids(o.tasks), web };
}

class Bad extends Error {}

function list<T>(v: unknown, what: string, one: (o: Obj) => T): T[] {
  if (!Array.isArray(v)) throw new Bad(`${what} must be a list`);
  return v.map((o, i) => {
    if (!isObj(o) || typeof o.id !== 'string' || !ID.test(o.id)) throw new Bad(`${what}[${i}] has no proper id`);
    return one(o);
  });
}

/** The body checked: what to save, or why not. */
export function parseSync(body: unknown): { ok: true; value: SyncPayload } | { ok: false; error: string } {
  try {
    if (!isObj(body)) throw new Bad('Send a JSON object');
    const notes =
      body.notes === undefined
        ? []
        : list(body.notes, 'notes', (o) => {
            const html = str(o.html, MAX_NOTE_HTML + 1);
            if (html.length > MAX_NOTE_HTML) throw new Bad(`Note ${String(o.id)} is too big`);
            return {
              id: String(o.id),
              folder_id: str(o.folder_id, 128),
              title: str(o.title, 2000),
              html,
              text: str(o.text, MAX_WORDS),
              markdown: str(o.markdown, MAX_NOTE_HTML),
              tags: str(o.tags, 2000),
              links: links(o.links),
              info: info(o.info),
              revise: isObj(o.revise) ? o.revise : null,
              revise_next: typeof o.revise_next === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.revise_next) ? o.revise_next : null,
              created_at: num(o.created_at),
              updated_at: num(o.updated_at),
              deleted_at: numOrNull(o.deleted_at),
            };
          });
    if (notes.length > MAX_NOTES) throw new Bad(`At most ${MAX_NOTES} notes at a time`);
    const out: SyncPayload = { notes, removed: ids(body.removed) };
    if (body.folders !== undefined)
      out.folders = list(body.folders, 'folders', (o) => ({
        id: String(o.id),
        parent_id: typeof o.parent_id === 'string' && ID.test(o.parent_id) ? o.parent_id : null,
        name: str(o.name, 500),
        kind: str(o.kind, 40) || 'folder',
        info: info(o.info),
        created_at: num(o.created_at),
        updated_at: num(o.updated_at),
        deleted_at: numOrNull(o.deleted_at),
      }));
    if (body.items !== undefined)
      out.items = list(body.items, 'items', (o) => ({
        id: String(o.id),
        kind: str(o.kind, 20) || 'reminder',
        title: str(o.title, 1000),
        label: str(o.label, 1000),
        note_ids: ids(o.note_ids),
        task_ids: ids(o.task_ids),
        info: info(o.info),
      }));
    if (body.tasks !== undefined)
      out.tasks = list(body.tasks, 'tasks', (o) => ({
        id: String(o.id),
        text: str(o.text, 4000),
        label: str(o.label, 1000),
        done: o.done === true,
        note_id: typeof o.note_id === 'string' && ID.test(o.note_id) ? o.note_id : null,
        info: info(o.info),
      }));
    if (body.plans !== undefined) out.plans = list(body.plans, 'plans', (o) => ({ id: String(o.id), name: str(o.name, 200), plan: info(o.plan) }));
    if (body.files !== undefined)
      out.files = list(body.files, 'files', (o) => ({
        id: String(o.id),
        note_id: str(o.note_id, 128),
        kind: str(o.kind, 32),
        name: str(o.name, 500),
        mime: str(o.mime, 200),
        size: num(o.size),
        text: str(o.text, MAX_WORDS),
        read_state: str(o.read_state, 16),
        info: info(o.info),
        created_at: num(o.created_at),
      }));
    if (body.files_removed !== undefined) out.files_removed = ids(body.files_removed);
    if (typeof body.tz === 'string' && /^[A-Za-z][\w+\-/]{0,63}$/.test(body.tz)) out.tz = body.tz;
    return { ok: true, value: out };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, error: e.message };
    throw e;
  }
}
