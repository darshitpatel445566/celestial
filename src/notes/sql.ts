/**
 * Notes and folders in a database on the phone (expo-sqlite; tests use Node's own SQLite).
 *
 * Ready for sync later (Stage 6): every row has a random id and timestamps, deletes are marked
 * (deleted_at), and notes erased for good leave a tombstone.
 */
import { noteCardColor, tint } from './colors';
import type { Backlink, CardNote, NoteFont, NoteLinkInfo } from './editor/protocol';
import { hostOf, linkBoxUrls } from './linkMeta';
import { linkContext, noteName, sectionsOf, stripItemCards, withSectionId } from './links';
import { noteTasks, setNoteTask } from './noteTasks';
import { STARTERS } from './templates';

export type SqlParam = string | number | null;

/** The few calls the notes code needs, so the phone and the tests can each plug in their SQLite. */
export interface SqlDb {
  exec(sql: string): Promise<void>;
  run(sql: string, params?: SqlParam[]): Promise<void>;
  all<T>(sql: string, params?: SqlParam[]): Promise<T[]>;
  get<T>(sql: string, params?: SqlParam[]): Promise<T | null>;
  tx<T>(fn: () => Promise<T>): Promise<T>;
}

export const INBOX_ID = 'inbox';
/** The folder of templates: ordinary notes, used to start new notes or put parts into one. */
export const TEMPLATES_ID = 'templates';
/** Where pages Claude pushes arrive (made with the first one). */
export const CLAUDE_ID = 'claude';
/** Notes for the Tasks page: the quick note there writes here, and everything in it shows on Tasks. */
export const TASKS_ID = 'tasks';
/** A page from Claude is the note `claude-<page id>` (wherever it is moved); it opens as the page. */
export const claudeNoteId = (pageId: string) => `claude-${pageId}`;
export const isClaudePage = (noteId: string) => noteId.startsWith('claude-');
/** Notes stay in Recently deleted this long. */
export const KEEP_DELETED_DAYS = 30;
const DAY_MS = 86_400_000;

export type FolderKind = 'inbox' | 'templates' | 'claude' | 'tasks' | 'folder';

/** Templates and Claude: kept apart from your own folders, below them; nothing goes inside them. */
export const isFixedFolder = (f: { kind: FolderKind }) => f.kind === 'templates' || f.kind === 'claude' || f.kind === 'tasks';

export const folderKindOf = (k: unknown): FolderKind =>
  k === 'inbox' || k === 'templates' || k === 'claude' || k === 'tasks' ? k : 'folder';

export type Folder = {
  id: string;
  parentId: string | null;
  name: string;
  kind: FolderKind;
  color: string;
  favourite: boolean;
  favOrder: number;
  createdAt: number;
  updatedAt: number;
};

export type NoteRow = {
  id: string;
  folderId: string;
  title: string;
  html: string;
  text: string;
  font: NoteFont;
  tags: string;
  checks: number;
  checked: number;
  /** Folders whose Pinned section shows it: its own and/or folders above it */
  pinnedIn: string[];
  pinHome: boolean;
  /** On the Tasks page (its "Show in Tasks" tap); notes in the Tasks folder always are */
  inTasks: boolean;
  /** Its card's colour on the Tasks page ('' = one picked for it) */
  taskColor: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  /** Lists only: what its row shows on the right (see THUMB) */
  thumb?: NoteThumb | null;
};

/** The attachment a note's row shows small on its right. */
export type NoteThumb = { id: string; kind: Attachment['kind']; ext: string };

/** A note in a list: everything but its HTML. */
export type NoteItem = Omit<NoteRow, 'html'>;

export type NoteDraft = Pick<NoteRow, 'title' | 'html' | 'text' | 'checks' | 'checked'>;

// ── Schema ──────────────────────────────────────────────────────────────────

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY NOT NULL,
  parent_id TEXT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'folder',
  color TEXT NOT NULL DEFAULT '',
  favourite INTEGER NOT NULL DEFAULT 0,
  fav_order REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE TABLE IF NOT EXISTS notes (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  folder_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  html TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  font TEXT NOT NULL DEFAULT 'sans',
  tags TEXT NOT NULL DEFAULT '',
  checks INTEGER NOT NULL DEFAULT 0,
  checked INTEGER NOT NULL DEFAULT 0,
  pin_folder INTEGER NOT NULL DEFAULT 0,
  pin_home INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS notes_by_folder ON notes (folder_id, deleted_at, updated_at);
CREATE TABLE IF NOT EXISTS tombstones (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  deleted_at INTEGER NOT NULL
);
`;

const SCHEMA_V4 = `
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  note_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT '',
  ext TEXT NOT NULL DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  duration INTEGER,
  pages INTEGER,
  text TEXT NOT NULL DEFAULT '',
  read_state TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS attachments_note ON attachments (note_id);
`;

/** Link boxes' previews (title, words, site, small picture), by address: a cache, fetched again when missing. */
const SCHEMA_V6 = `
CREATE TABLE IF NOT EXISTS link_previews (
  url TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  site TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  ok INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER NOT NULL
);
`;

/** Highlights made on web pages in Celestial's browser (found again on the page by their words). */
const SCHEMA_V7 = `
CREATE TABLE IF NOT EXISTS web_highlights (
  id TEXT PRIMARY KEY NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL,
  prefix TEXT NOT NULL DEFAULT '',
  suffix TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'yellow',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS web_highlights_url ON web_highlights (url, created_at);
`;

const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS note_pins (
  note_id TEXT NOT NULL,
  folder_id TEXT NOT NULL,
  PRIMARY KEY (note_id, folder_id)
);
CREATE INDEX IF NOT EXISTS note_pins_folder ON note_pins (folder_id);
`;

/** The search index. Kept apart: an SQLite built without FTS5 still keeps notes (search then scans). */
const SEARCH_INDEX = `
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
  title, text, tags, extra,
  content='notes', content_rowid='seq',
  tokenize='unicode61 remove_diacritics 2', prefix='2 3'
);
CREATE TRIGGER IF NOT EXISTS notes_fts_insert AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts (rowid, title, text, tags, extra) VALUES (new.seq, new.title, new.text, new.tags, new.extra);
END;
CREATE TRIGGER IF NOT EXISTS notes_fts_delete AFTER DELETE ON notes BEGIN
  INSERT INTO notes_fts (notes_fts, rowid, title, text, tags, extra)
    VALUES ('delete', old.seq, old.title, old.text, old.tags, old.extra);
END;
CREATE TRIGGER IF NOT EXISTS notes_fts_update AFTER UPDATE OF title, text, tags, extra ON notes BEGIN
  INSERT INTO notes_fts (notes_fts, rowid, title, text, tags, extra)
    VALUES ('delete', old.seq, old.title, old.text, old.tags, old.extra);
  INSERT INTO notes_fts (rowid, title, text, tags, extra) VALUES (new.seq, new.title, new.text, new.tags, new.extra);
END;
`;

/**
 * Words a note holds besides its text, for search: the notes written on its highlights (later also
 * file names and the words read from scans).
 */
export function extraOf(html: string): string {
  const out: string[] = [];
  for (const m of html.matchAll(/data-note="([^"]*)"/g)) {
    const note = m[1]
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&#x27;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .trim();
    if (note && !out.includes(note)) out.push(note);
  }
  return out.join('\n');
}

/** Brings an empty or older database up to date, and makes sure Inbox exists. */
export async function migrate(db: SqlDb, now: number = Date.now()): Promise<void> {
  const row = await db.get<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  if (version < 1) {
    await db.tx(async () => {
      await db.exec(SCHEMA_V1);
      await db.exec('PRAGMA user_version = 1');
    });
  }
  if (version < 2) {
    // A note can be pinned in its own folder and in folders above it; old pins carry over.
    await db.tx(async () => {
      await db.exec(SCHEMA_V2);
      await db.exec('INSERT OR IGNORE INTO note_pins (note_id, folder_id) SELECT id, folder_id FROM notes WHERE pin_folder = 1');
      await db.exec('PRAGMA user_version = 2');
    });
  }
  if (version < 3) {
    // Search also looks in the notes written on highlights: a new column, and the index rebuilt.
    await db.tx(async () => {
      const cols = await db.all<{ name: string }>('PRAGMA table_info(notes)');
      if (!cols.some((c) => c.name === 'extra')) await db.exec("ALTER TABLE notes ADD COLUMN extra TEXT NOT NULL DEFAULT ''");
      for (const r of await db.all<{ id: string; html: string }>("SELECT id, html FROM notes WHERE html LIKE '%data-note=%'")) {
        await db.run('UPDATE notes SET extra = ? WHERE id = ?', [extraOf(r.html), r.id]);
      }
      for (const t of ['notes_fts_insert', 'notes_fts_delete', 'notes_fts_update']) await db.exec(`DROP TRIGGER IF EXISTS ${t}`);
      await db.exec('DROP TABLE IF EXISTS notes_fts');
      await db.exec('PRAGMA user_version = 3');
    });
  }
  if (version < 4) {
    // Photos, scans, files and voice notes kept with notes (the files live in the app's storage).
    await db.tx(async () => {
      await db.exec(SCHEMA_V4);
      await db.exec('PRAGMA user_version = 4');
    });
  }
  if (version < 5) {
    // PDFs: their highlights (for search and counts), and how much a scan's read words added to it.
    await db.tx(async () => {
      const cols = await db.all<{ name: string }>('PRAGMA table_info(attachments)');
      if (!cols.some((c) => c.name === 'marks')) await db.exec("ALTER TABLE attachments ADD COLUMN marks TEXT NOT NULL DEFAULT ''");
      if (!cols.some((c) => c.name === 'words_added')) await db.exec('ALTER TABLE attachments ADD COLUMN words_added INTEGER');
      await db.exec('PRAGMA user_version = 5');
    });
  }
  if (version < 6) {
    await db.tx(async () => {
      await db.exec(SCHEMA_V6);
      await db.exec('PRAGMA user_version = 6');
    });
  }
  if (version < 7) {
    await db.tx(async () => {
      await db.exec(SCHEMA_V7);
      await db.exec('PRAGMA user_version = 7');
    });
  }
  if (version < 8) {
    // A web highlight can have a note, like a PDF's.
    await db.tx(async () => {
      const cols = await db.all<{ name: string }>('PRAGMA table_info(web_highlights)');
      if (!cols.some((c) => c.name === 'note')) await db.exec("ALTER TABLE web_highlights ADD COLUMN note TEXT NOT NULL DEFAULT ''");
      await db.exec('PRAGMA user_version = 8');
    });
  }
  if (version < 9) {
    // A note can be shown on the Tasks page.
    await db.tx(async () => {
      const cols = await db.all<{ name: string }>('PRAGMA table_info(notes)');
      if (!cols.some((c) => c.name === 'in_tasks')) await db.exec('ALTER TABLE notes ADD COLUMN in_tasks INTEGER NOT NULL DEFAULT 0');
      await db.exec('PRAGMA user_version = 9');
    });
  }
  if (version < 10) {
    // A task note's card can have its own colour.
    await db.tx(async () => {
      const cols = await db.all<{ name: string }>('PRAGMA table_info(notes)');
      if (!cols.some((c) => c.name === 'task_color')) await db.exec("ALTER TABLE notes ADD COLUMN task_color TEXT NOT NULL DEFAULT ''");
      await db.exec('PRAGMA user_version = 10');
    });
  }
  if (version < 11) {
    // Revision: a note's place on its schedule and when it is next due; saved plans (src/notes/revisionDb.ts).
    await db.tx(async () => {
      const cols = await db.all<{ name: string }>('PRAGMA table_info(notes)');
      if (!cols.some((c) => c.name === 'revise')) await db.exec('ALTER TABLE notes ADD COLUMN revise TEXT');
      if (!cols.some((c) => c.name === 'revise_next')) await db.exec('ALTER TABLE notes ADD COLUMN revise_next TEXT');
      await db.exec(`CREATE TABLE IF NOT EXISTS revision_plans (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        gaps TEXT NOT NULL,
        after TEXT NOT NULL,
        every INTEGER NOT NULL DEFAULT 0,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`);
      await db.exec('CREATE INDEX IF NOT EXISTS notes_by_revision ON notes (revise_next) WHERE revise_next IS NOT NULL');
      await db.exec('PRAGMA user_version = 11');
    });
  }
  if (!(await hasSearchIndex(db))) {
    try {
      await db.exec(SEARCH_INDEX);
      await db.run("INSERT INTO notes_fts (notes_fts) VALUES ('rebuild')");
    } catch {
      // No FTS5 in this SQLite: search falls back to scanning.
    }
  }
  await db.run(
    `INSERT OR IGNORE INTO folders (id, parent_id, name, kind, color, favourite, fav_order, created_at, updated_at)
     VALUES (?, NULL, 'Inbox', 'inbox', '#FFC93D', 1, 0, ?, ?)`,
    [INBOX_ID, now, now]
  );
}

export async function hasSearchIndex(db: SqlDb): Promise<boolean> {
  const row = await db.get<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'notes_fts'");
  return !!row;
}

// ── Rows to objects ─────────────────────────────────────────────────────────

type FolderSql = {
  id: string;
  parent_id: string | null;
  name: string;
  kind: string;
  color: string;
  favourite: number;
  fav_order: number;
  created_at: number;
  updated_at: number;
};

type NoteSql = {
  id: string;
  folder_id: string;
  title: string;
  html?: string;
  text: string;
  font: string;
  tags: string;
  checks: number;
  checked: number;
  pin_home: number;
  in_tasks?: number;
  task_color?: string;
  /** Space-separated folder ids from note_pins */
  pins?: string | null;
  /** Lists: "id|kind|ext" of the attachment its row shows */
  thumb?: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
};

const FONTS: readonly NoteFont[] = ['sans', 'serif', 'mono'];

function toFolder(r: FolderSql): Folder {
  return {
    id: r.id,
    parentId: r.parent_id,
    name: r.name,
    kind: folderKindOf(r.kind),
    color: r.color,
    favourite: !!r.favourite,
    favOrder: r.fav_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toItem(r: NoteSql): NoteItem {
  return {
    id: r.id,
    folderId: r.folder_id,
    title: r.title,
    text: r.text,
    font: FONTS.includes(r.font as NoteFont) ? (r.font as NoteFont) : 'sans',
    tags: r.tags,
    checks: r.checks,
    checked: r.checked,
    pinnedIn: r.pins ? r.pins.split(' ').filter(Boolean) : [],
    pinHome: !!r.pin_home,
    inTasks: onTasks(r.in_tasks, r.folder_id),
    taskColor: r.task_color ?? '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    thumb: thumbOf(r.thumb),
  };
}

function thumbOf(v: string | null | undefined): NoteThumb | null {
  if (!v) return null;
  const [id, kind, ext] = v.split('|');
  return id && kind ? { id, kind: kind as NoteThumb['kind'], ext: ext ?? '' } : null;
}

function toNote(r: NoteSql): NoteRow {
  return { ...toItem(r), html: r.html ?? '' };
}

/** Where a note is pinned, from note_pins (the old pin_folder column is no longer read). */
const PINS = "(SELECT group_concat(folder_id, ' ') FROM note_pins WHERE note_pins.note_id = notes.id) AS pins";

/**
 * What a note's row shows on its right: its first photo, else a PDF, a voice note or a file it
 * shows (only attachments still in its text count). "id|kind|ext", or null.
 */
const THUMB = `(SELECT a.id || '|' || a.kind || '|' || a.ext FROM attachments a
  WHERE a.note_id = notes.id AND instr(notes.html, 'data-att="' || a.id || '"') > 0
  ORDER BY CASE a.kind WHEN 'photo' THEN 0 WHEN 'pdf' THEN 1 WHEN 'voice' THEN 2 ELSE 3 END, a.created_at
  LIMIT 1) AS thumb`;

const ITEM_BASE = ['id', 'folder_id', 'title', 'text', 'font', 'tags', 'checks', 'checked', 'pin_home', 'in_tasks', 'task_color', 'created_at', 'updated_at', 'deleted_at'];
const ITEM_COLUMNS = `${ITEM_BASE.join(', ')}, ${PINS}, ${THUMB}`;

// ── Folders ─────────────────────────────────────────────────────────────────

/** Colours new folders take in turn. */
/** New folders take these in turn unless a colour is picked (the first eight were the only ones before Update 17). */
export const FOLDER_COLORS = [
  '#3F80FF',
  '#E0784A',
  '#27A567',
  '#8E6BD8',
  '#E5484D',
  '#14A3A3',
  '#26245E',
  '#E8A800',
  '#E2589A',
  '#8A6B4E',
];

/** "#RRGGBB" or null. */
function cleanColor(c: string | undefined): string | null {
  return c && /^#[0-9a-f]{6}$/i.test(c) ? c.toUpperCase() : null;
}

export async function listFolders(db: SqlDb): Promise<Folder[]> {
  const rows = await db.all<FolderSql>('SELECT * FROM folders WHERE deleted_at IS NULL');
  return rows.map(toFolder);
}

export async function createFolder(
  db: SqlDb,
  name: string,
  parentId: string | null,
  id: string,
  opts: { color?: string; now?: number } = {}
): Promise<Folder> {
  const now = opts.now ?? Date.now();
  const clean = name.trim().slice(0, 80) || 'New folder';
  const count = await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM folders');
  const color = cleanColor(opts.color) ?? FOLDER_COLORS[(count?.n ?? 0) % FOLDER_COLORS.length];
  await db.run(
    `INSERT INTO folders (id, parent_id, name, kind, color, favourite, fav_order, created_at, updated_at)
     VALUES (?, ?, ?, 'folder', ?, 0, 0, ?, ?)`,
    [id, parentId, clean, color, now, now]
  );
  return { id, parentId, name: clean, kind: 'folder', color, favourite: false, favOrder: 0, createdAt: now, updatedAt: now };
}

export async function renameFolder(db: SqlDb, id: string, name: string, now: number = Date.now()): Promise<void> {
  await updateFolder(db, id, { name }, now);
}

/** A new name, a new colour, or both (Inbox keeps its own). */
export async function updateFolder(
  db: SqlDb,
  id: string,
  change: { name?: string; color?: string },
  now: number = Date.now()
): Promise<void> {
  if (id === INBOX_ID) return;
  const name = change.name === undefined ? null : change.name.trim().slice(0, 80) || null;
  const color = cleanColor(change.color);
  if (!name && !color) return;
  await db.run(
    'UPDATE folders SET name = COALESCE(?, name), color = COALESCE(?, color), updated_at = ? WHERE id = ?',
    [name, color, now, id]
  );
}

/** A favourite folder shows as a tile on Notes home; new favourites join the end. Inbox can't be one. */
export async function setFavourite(db: SqlDb, id: string, on: boolean, now: number = Date.now()): Promise<void> {
  if (id === INBOX_ID) return;
  if (!on) {
    await db.run('UPDATE folders SET favourite = 0, updated_at = ? WHERE id = ?', [now, id]);
    return;
  }
  const last = await db.get<{ n: number | null }>('SELECT MAX(fav_order) AS n FROM folders WHERE favourite = 1');
  await db.run('UPDATE folders SET favourite = 1, fav_order = ?, updated_at = ? WHERE id = ? AND favourite = 0', [
    (last?.n ?? 0) + 1,
    now,
    id,
  ]);
}

/** Every folder ever made, deleted ones included (to name where a deleted note came from). */
export async function listAllFolders(db: SqlDb): Promise<(Folder & { deleted: boolean })[]> {
  const rows = await db.all<FolderSql & { deleted_at: number | null }>('SELECT * FROM folders');
  return rows.map((r) => ({ ...toFolder(r), deleted: r.deleted_at !== null }));
}

export type FolderDeletion = { folders: string[]; notes: string[]; at: number };

/**
 * Deletes a folder with the folders inside it. Their notes go to Recently deleted (30 days);
 * the returned record undoes it all.
 */
export async function deleteFolder(db: SqlDb, id: string, now: number = Date.now()): Promise<FolderDeletion> {
  await db.run('DELETE FROM note_pins WHERE folder_id = ?', [id]);
  const none = { folders: [], notes: [], at: now };
  if (id === INBOX_ID) return none;
  const all = await listFolders(db);
  if (!all.some((f) => f.id === id)) return none;
  const ids = [id];
  for (let i = 0; i < ids.length; i++) {
    for (const f of all) if (f.parentId === ids[i] && !ids.includes(f.id)) ids.push(f.id);
  }
  const marks = ids.map(() => '?').join(', ');
  const notes = (
    await db.all<{ id: string }>(`SELECT id FROM notes WHERE deleted_at IS NULL AND folder_id IN (${marks})`, ids)
  ).map((r) => r.id);
  await db.tx(async () => {
    await db.run(`UPDATE folders SET deleted_at = ?, updated_at = ? WHERE id IN (${marks})`, [now, now, ...ids]);
    await trashNotes(db, notes, now);
  });
  return { folders: ids, notes, at: now };
}

export async function undoDeleteFolder(db: SqlDb, done: FolderDeletion): Promise<void> {
  if (done.folders.length === 0) return;
  const fm = done.folders.map(() => '?').join(', ');
  await db.tx(async () => {
    await db.run(`UPDATE folders SET deleted_at = NULL WHERE id IN (${fm})`, done.folders);
    if (done.notes.length) {
      const nm = done.notes.map(() => '?').join(', ');
      await db.run(`UPDATE notes SET deleted_at = NULL WHERE deleted_at = ? AND id IN (${nm})`, [done.at, ...done.notes]);
    }
  });
}

/** Notes in each folder, not counting Recently deleted. */
export async function folderCounts(db: SqlDb): Promise<Record<string, number>> {
  const rows = await db.all<{ folder_id: string; n: number }>(
    'SELECT folder_id, COUNT(*) AS n FROM notes WHERE deleted_at IS NULL GROUP BY folder_id'
  );
  const out: Record<string, number> = {};
  for (const r of rows) out[r.folder_id] = r.n;
  return out;
}

// ── Notes ───────────────────────────────────────────────────────────────────

/** Every #word with a letter in it, lowercased, once each: "#Habits #habits #1" → "habits". */
export function tagsOf(text: string): string {
  const found = new Set<string>();
  for (const m of text.matchAll(/(^|[^\p{L}\p{M}\p{N}_&])#([\p{L}\p{M}\p{N}_-]*\p{L}[\p{L}\p{M}\p{N}_-]*)/gu)) {
    found.add(m[2].toLowerCase());
  }
  return [...found].join(' ');
}

export function isEmptyDraft(d: Pick<NoteDraft, 'title' | 'text' | 'checks'> & { html?: string }): boolean {
  // A note with only a photo, a scan or a voice note isn't empty.
  return !d.title.trim() && !d.text.trim() && d.checks === 0 && !(d.html ?? '').includes('data-att=');
}

/** Notes in these folders, newest edit first, not counting Recently deleted. */
export async function listNotes(db: SqlDb, folderIds: string[]): Promise<NoteItem[]> {
  if (folderIds.length === 0) return [];
  const marks = folderIds.map(() => '?').join(', ');
  const rows = await db.all<NoteSql>(
    `SELECT ${ITEM_COLUMNS} FROM notes WHERE deleted_at IS NULL AND folder_id IN (${marks}) ORDER BY updated_at DESC`,
    folderIds
  );
  return rows.map(toItem);
}

export async function listPinnedHome(db: SqlDb): Promise<NoteItem[]> {
  const rows = await db.all<NoteSql>(
    `SELECT ${ITEM_COLUMNS} FROM notes WHERE deleted_at IS NULL AND pin_home = 1 ORDER BY updated_at DESC`
  );
  return rows.map(toItem);
}

export async function getNote(db: SqlDb, id: string): Promise<NoteRow | null> {
  const row = await db.get<NoteSql>('SELECT * FROM notes WHERE id = ?', [id]);
  return row ? toNote(row) : null;
}

// ── Links between notes ─────────────────────────────────────────────────────

/** What link chips show for these notes: the name now, the parts' names, and whether each is still there. */
export async function noteLinkInfo(db: SqlDb, ids: string[]): Promise<NoteLinkInfo[]> {
  if (!ids.length) return [];
  const rows = await db.all<{ id: string; title: string; text: string; html: string; deleted_at: number | null }>(
    `SELECT id, title, text, html, deleted_at FROM notes WHERE id IN (${ids.map(() => '?').join(', ')})`,
    ids
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id): NoteLinkInfo => {
    const r = byId.get(id);
    if (!r) return { id, title: '', sections: {}, state: 'gone' };
    const sections: Record<string, string> = {};
    for (const sec of sectionsOf(r.html ?? '')) if (sec.sid) sections[sec.sid] = sec.title;
    return { id, title: noteName({ title: r.title ?? '', text: r.text ?? '' }), sections, state: r.deleted_at === null ? 'ok' : 'deleted' };
  });
}

/** The notes that link to this one (not deleted, not templates), latest edited first, each with the line its link is in. */
export async function backlinksOf(db: SqlDb, id: string, limit = 50): Promise<Backlink[]> {
  const rows = await db.all<{ id: string; title: string; text: string; html: string }>(
    `SELECT id, title, text, html FROM notes
     WHERE deleted_at IS NULL AND folder_id <> ? AND id <> ? AND instr(html, ?) > 0
     ORDER BY updated_at DESC LIMIT ?`,
    [TEMPLATES_ID, id, `data-note-link="${id}"`, limit]
  );
  return rows.map((r) => ({ id: r.id, title: noteName({ title: r.title ?? '', text: r.text ?? '' }), line: linkContext(r.html ?? '', id) }));
}

/** The HTML of these notes, by id (the link sheet shows their parts). */
export async function notesHtml(db: SqlDb, ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await db.all<{ id: string; html: string }>(
    `SELECT id, html FROM notes WHERE id IN (${ids.map(() => '?').join(', ')})`,
    ids
  );
  return new Map(rows.map((r) => [r.id, r.html ?? '']));
}

/**
 * A part (the note's `index`-th top-level heading) gets link id `sid`, written into its heading
 * without counting as an edit. If it has one already, that one is kept; the id in use is returned.
 */
export async function setSectionId(db: SqlDb, noteId: string, index: number, sid: string): Promise<string> {
  const row = await db.get<{ html: string }>('SELECT html FROM notes WHERE id = ?', [noteId]);
  if (!row) return sid;
  const had = sectionsOf(row.html ?? '').find((sec) => sec.index === index)?.sid;
  if (had) return had;
  const html = withSectionId(row.html ?? '', index, sid);
  if (html !== row.html) await db.run('UPDATE notes SET html = ? WHERE id = ?', [html, noteId]);
  return sid;
}

/**
 * The Templates folder, made once with its four starters (Meeting, Call log, Daily review, Book
 * notes). It can't be deleted, so starters you delete don't come back. True when it was just made.
 */
export async function ensureTemplates(db: SqlDb, now: number = Date.now()): Promise<boolean> {
  const there = await db.get<{ id: string }>('SELECT id FROM folders WHERE id = ?', [TEMPLATES_ID]);
  if (there) return false;
  await db.tx(async () => {
    await db.run(
      `INSERT OR IGNORE INTO folders (id, parent_id, name, kind, color, favourite, fav_order, created_at, updated_at)
       VALUES (?, NULL, 'Templates', 'templates', '#8E6BD8', 0, 0, ?, ?)`,
      [TEMPLATES_ID, now, now]
    );
    for (const [i, t] of STARTERS.entries()) {
      const had = await db.get<{ id: string }>('SELECT id FROM notes WHERE id = ?', [t.id]);
      if (had) continue;
      // A moment apart, so they list in this order (newest edit first: Meeting on top).
      const at = now - i;
      await createNote(db, { id: t.id, folderId: TEMPLATES_ID, font: 'sans', title: t.title, html: t.html, text: t.text, checks: t.checks, checked: 0 }, at);
    }
  });
  return true;
}

/** The Tasks folder (the Tasks page makes it). */
export async function ensureTasksFolder(db: SqlDb, now: number = Date.now()): Promise<void> {
  await db.run(
    `INSERT OR IGNORE INTO folders (id, parent_id, name, kind, color, favourite, fav_order, created_at, updated_at)
     VALUES (?, NULL, 'Tasks', 'tasks', '#FFC93D', 0, 0, ?, ?)`,
    [TASKS_ID, now, now]
  );
}

/**
 * Whether a note is on the Tasks page: put there ("Show in Tasks": in_tasks 1), or in the Tasks folder
 * and not taken off (in_tasks -1: "Take it off Tasks", which works for those too).
 */
export const onTasks = (inTasks: number | null | undefined, folderId: string) => inTasks === 1 || (folderId === TASKS_ID && inTasks !== -1);

/** Puts a note on the Tasks page, or takes it off (not an edit: its date stays). */
export async function setInTasks(db: SqlDb, id: string, on: boolean): Promise<void> {
  await db.run('UPDATE notes SET in_tasks = ? WHERE id = ?', [on ? 1 : -1, id]);
}

export type TaskNote = { id: string; title: string; html: string; text: string; folderId: string; inTasks: boolean; color: string; createdAt: number };

/** The notes on the Tasks page (shown there, or in the Tasks folder), newest first. */
export async function listTaskNotes(db: SqlDb): Promise<TaskNote[]> {
  const rows = await db.all<{ id: string; title: string; html: string; text: string; folder_id: string; in_tasks: number; task_color: string; created_at: number }>(
    'SELECT id, title, html, text, folder_id, in_tasks, task_color, created_at FROM notes WHERE deleted_at IS NULL AND (in_tasks = 1 OR (folder_id = ? AND in_tasks <> -1)) ORDER BY created_at DESC',
    [TASKS_ID]
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    html: r.html,
    text: r.text,
    folderId: r.folder_id,
    inTasks: true,
    color: r.task_color ?? '',
    createdAt: r.created_at,
  }));
}

/** These notes as cards show them (deleted ones too, marked), in the order asked. */
export async function notesByIds(db: SqlDb, ids: string[]): Promise<(TaskNote & { deleted: boolean })[]> {
  if (!ids.length) return [];
  const rows = await db.all<{ id: string; title: string; html: string; text: string; folder_id: string; in_tasks: number; task_color: string; created_at: number; deleted_at: number | null }>(
    `SELECT id, title, html, text, folder_id, in_tasks, task_color, created_at, deleted_at FROM notes WHERE id IN (${ids.map(() => '?').join(', ')})`,
    ids
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    return [{ id, title: r.title, html: r.html, text: r.text, folderId: r.folder_id, inTasks: onTasks(r.in_tasks, r.folder_id), color: r.task_color ?? '', createdAt: r.created_at, deleted: r.deleted_at !== null }];
  });
}

/** What note cards in a note's text show: name, colour, first open tasks (ids asked for and not found: gone). */
export async function noteCards(db: SqlDb, ids: string[]): Promise<CardNote[]> {
  const found = new Map((await notesByIds(db, ids)).map((n) => [n.id, n]));
  return ids.map((id): CardNote => {
    const n = found.get(id);
    if (!n) return { id, title: '', bg: '', border: '', tasks: [], open: 0, total: 0, preview: '', state: 'gone' };
    const all = noteTasks(n.html);
    const open = all.filter((t) => !t.checked);
    const c = noteCardColor(n.id, n.color);
    return {
      id,
      title: noteName({ title: n.title ?? '', text: n.text ?? '' }),
      bg: tint(c, 0.14),
      border: tint(c, 0.3),
      tasks: open.slice(0, 3).map((t) => ({ index: t.index, text: t.text })),
      open: open.length,
      total: all.length,
      preview: all.length ? '' : (n.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 160),
      state: n.deleted ? 'deleted' : 'ok',
    };
  });
}

/** The notes (not deleted, not templates) with a card for this alarm or reminder in their text. */
export async function notesWithItemCard(db: SqlDb, itemId: string): Promise<string[]> {
  const rows = await db.all<{ id: string }>(
    'SELECT id FROM notes WHERE deleted_at IS NULL AND folder_id <> ? AND instr(html, ?) > 0 ORDER BY updated_at DESC',
    [TEMPLATES_ID, `data-item-link="${itemId}"`]
  );
  return rows.map((r) => r.id);
}

/** Takes this alarm's or reminder's cards out of a note's text (unlinked from its editor). */
export async function unlinkItemCards(db: SqlDb, noteId: string, itemId: string, now: number = Date.now()): Promise<boolean> {
  const n = await getNote(db, noteId);
  if (!n) return false;
  const html = stripItemCards(n.html, itemId);
  if (html === n.html) return false;
  const all = noteTasks(html);
  return saveNote(db, noteId, { title: n.title, html, text: n.text, checks: all.length, checked: all.filter((t) => t.checked).length }, now);
}

/** A task note card's colour ('' = one picked for it). Not an edit: its date stays. */
export async function setTaskColor(db: SqlDb, id: string, hex: string): Promise<void> {
  await db.run('UPDATE notes SET task_color = ? WHERE id = ?', [hex, id]);
}

/** Ticks a note's checklist item (or unticks it) from the Tasks page. False when the note is gone. */
export async function tickNoteTask(db: SqlDb, id: string, index: number, checked: boolean, now: number = Date.now()): Promise<boolean> {
  const n = await getNote(db, id);
  if (!n || n.deletedAt != null) return false;
  const html = setNoteTask(n.html, index, checked);
  if (html === n.html) return false;
  const all = noteTasks(html);
  return saveNote(db, id, { title: n.title, html, text: n.text, checks: all.length, checked: all.filter((t) => t.checked).length }, now);
}

/** The Claude folder; made when the first page arrives, so it only shows for those who use it. */
export async function ensureClaudeFolder(db: SqlDb, now: number = Date.now()): Promise<void> {
  await db.run(
    `INSERT OR IGNORE INTO folders (id, parent_id, name, kind, color, favourite, fav_order, created_at, updated_at)
     VALUES (?, NULL, 'Claude', 'claude', '#D97757', 0, 0, ?, ?)`,
    [CLAUDE_ID, now, now]
  );
}

/** The templates (notes in the Templates folder, not deleted), A to Z. */
export async function listTemplates(db: SqlDb): Promise<NoteRow[]> {
  const rows = await db.all<NoteSql>('SELECT * FROM notes WHERE deleted_at IS NULL AND folder_id = ? ORDER BY lower(title)', [TEMPLATES_ID]);
  return rows.map(toNote);
}

/** The notes edited last (not deleted, not templates), newest first. */
export async function recentNotes(db: SqlDb, limit = 8): Promise<NoteItem[]> {
  const rows = await db.all<NoteSql>(
    `SELECT ${ITEM_COLUMNS} FROM notes WHERE deleted_at IS NULL AND folder_id <> ? ORDER BY updated_at DESC LIMIT ?`,
    [TEMPLATES_ID, limit]
  );
  return rows.map(toItem);
}

export async function createNote(
  db: SqlDb,
  note: NoteDraft & { id: string; folderId: string; font: NoteFont },
  now: number = Date.now()
): Promise<void> {
  await db.run(
    `INSERT INTO notes (id, folder_id, title, html, text, font, tags, extra, checks, checked, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      note.id,
      note.folderId,
      note.title,
      note.html,
      note.text,
      note.font,
      tagsOf(`${note.title}\n${note.text}`),
      await extraFor(db, note.id, note.html),
      note.checks,
      note.checked,
      now,
      now,
    ]
  );
}

/** Folding a heading changes only this attribute; it is kept, but it is not an edit. */
const withoutFolds = (html: string) => html.replace(/ data-collapsed="true"/g, '');

/**
 * New text for a note. The edit time only moves when something actually changed (folding or
 * unfolding a heading is saved without moving it). Returns whether it counted as an edit.
 */
/** A link box for a web address, as notes keep them (the app fetches its preview). */
export const linkBoxHtml = (url: string) =>
  `<div class="lb" data-link-box="" data-url="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}"></div>`;

/** Adds HTML at the end of a note (a page's link from the browser). False when the note is gone or deleted. */
export async function appendToNote(db: SqlDb, id: string, html: string, now: number = Date.now()): Promise<boolean> {
  const n = await getNote(db, id);
  if (!n || n.deletedAt != null) return false;
  const body = n.html.replace(/(\s*<p>(<br\s*\/?>)?<\/p>)+\s*$/i, '');
  return saveNote(db, id, { title: n.title, html: `${body}${html}<p></p>`, text: n.text, checks: n.checks, checked: n.checked }, now);
}

export async function saveNote(db: SqlDb, id: string, draft: NoteDraft, now: number = Date.now()): Promise<boolean> {
  const old = await db.get<NoteSql & { extra: string }>(
    'SELECT title, html, text, checks, checked, extra FROM notes WHERE id = ?',
    [id]
  );
  if (!old) return false;
  const extra = await extraFor(db, id, draft.html);
  const sameWords =
    old.title === draft.title &&
    old.text === draft.text &&
    old.checks === draft.checks &&
    old.checked === draft.checked &&
    (old.extra ?? '') === extra;
  if (sameWords && old.html === draft.html) return false;
  // Folding a heading, recolouring a highlight, showing a photo as a card, a heading's link id or
  // the empty line added after a photo at the end isn't an edit: no move to the top of the list.
  const quiet = (html: string) =>
    withoutFolds(html)
      .replace(/ data-sid="[^"]*"/g, '')
      .replace(/ data-color="[a-z]+"/g, '')
      .replace(/ data-display="[a-z]*"/g, '')
      .replace(/(<p><\/p>)+$/, '');
  if (sameWords && quiet(old.html ?? '') === quiet(draft.html)) {
    await db.run('UPDATE notes SET html = ? WHERE id = ?', [draft.html, id]);
    return false;
  }
  await db.run(
    'UPDATE notes SET title = ?, html = ?, text = ?, tags = ?, extra = ?, checks = ?, checked = ?, updated_at = ? WHERE id = ?',
    [draft.title, draft.html, draft.text, tagsOf(`${draft.title}\n${draft.text}`), extra, draft.checks, draft.checked, now, id]
  );
  return true;
}

export async function setNoteFont(db: SqlDb, id: string, font: NoteFont): Promise<void> {
  await db.run('UPDATE notes SET font = ? WHERE id = ?', [font, id]);
}

/** A folder and every folder above it, nearest first. */
async function chainOf(db: SqlDb, folderId: string): Promise<string[]> {
  const chain: string[] = [];
  let at: string | null = folderId;
  while (at && !chain.includes(at)) {
    chain.push(at);
    const row: { parent_id: string | null } | null = await db.get('SELECT parent_id FROM folders WHERE id = ?', [at]);
    at = row?.parent_id ?? null;
  }
  return chain;
}

/** Moves notes; a pin in a folder that no longer holds them (directly or inside) goes. */
export async function moveNotes(db: SqlDb, ids: string[], folderId: string): Promise<void> {
  if (ids.length === 0) return;
  const marks = ids.map(() => '?').join(', ');
  const keep = await chainOf(db, folderId);
  await db.tx(async () => {
    await db.run(`UPDATE notes SET folder_id = ? WHERE id IN (${marks})`, [folderId, ...ids]);
    await db.run(
      `DELETE FROM note_pins WHERE note_id IN (${marks}) AND folder_id NOT IN (${keep.map(() => '?').join(', ')})`,
      [...ids, ...keep]
    );
  });
}

/**
 * Pins notes in a folder (its Pinned section) or on Notes home ('home'), or unpins them. A folder
 * pin is only kept where the note lives: that folder or one inside it.
 */
export async function pinNotes(db: SqlDb, ids: string[], where: string, on: boolean): Promise<void> {
  if (ids.length === 0) return;
  const marks = ids.map(() => '?').join(', ');
  if (where === 'home') {
    await db.run(`UPDATE notes SET pin_home = ? WHERE id IN (${marks})`, [on ? 1 : 0, ...ids]);
    return;
  }
  await db.tx(async () => {
    for (const id of ids) {
      if (!on) {
        await db.run('DELETE FROM note_pins WHERE note_id = ? AND folder_id = ?', [id, where]);
        continue;
      }
      const note = await db.get<{ folder_id: string }>('SELECT folder_id FROM notes WHERE id = ?', [id]);
      if (note && (await chainOf(db, note.folder_id)).includes(where)) {
        await db.run('INSERT OR IGNORE INTO note_pins (note_id, folder_id) VALUES (?, ?)', [id, where]);
      }
    }
  });
}

// ── Attachments ────────────────────────────────────────────────────────────────

export type AttachmentKind = 'photo' | 'pdf' | 'file' | 'voice';

/** A photo, scan (PDF), file or voice note kept with a note; its file is `<id>.<ext>`. */
export type Attachment = {
  id: string;
  noteId: string;
  kind: AttachmentKind;
  name: string;
  mime: string;
  ext: string;
  size: number;
  width?: number | null;
  height?: number | null;
  /** Voice notes, ms */
  duration?: number | null;
  /** PDFs */
  pages?: number | null;
  /** Words read from it (a scan's pages, a photo of a bill), for search */
  text: string;
  /** '' nothing to read, 'waiting' to be read, 'done', 'failed' (reading went wrong; can be tried again) */
  readState: '' | 'waiting' | 'done' | 'failed';
  createdAt: number;
  /** PDFs: the highlights saved in the file (their words and notes are searched) */
  marks?: PdfMark[];
  /**
   * Scans: bytes the read words added to the PDF when they were written into it (null: not in
   * the file; -1: writing them failed)
   */
  wordsAdded?: number | null;
};

/** A highlight saved in a PDF: its page, the words under it, its note and colour. */
export type PdfMark = { page: number; text: string; note: string; color: string };

const marksOf = (json: string | null | undefined): PdfMark[] => {
  if (!json) return [];
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? (v as PdfMark[]) : [];
  } catch {
    return [];
  }
};

const marksJson = (m: PdfMark[] | undefined): string => (m?.length ? JSON.stringify(m) : '');

type AttachmentSql = {
  id: string;
  note_id: string;
  kind: AttachmentKind;
  name: string;
  mime: string;
  ext: string;
  size: number;
  width: number | null;
  height: number | null;
  duration: number | null;
  pages: number | null;
  text: string;
  read_state: '' | 'waiting' | 'done' | 'failed';
  created_at: number;
  marks?: string | null;
  words_added?: number | null;
};

const toAttachment = (r: AttachmentSql): Attachment => ({
  id: r.id,
  noteId: r.note_id,
  kind: r.kind,
  name: r.name,
  mime: r.mime,
  ext: r.ext,
  size: r.size,
  width: r.width,
  height: r.height,
  duration: r.duration,
  pages: r.pages,
  text: r.text,
  readState: r.read_state,
  createdAt: r.created_at,
  marks: marksOf(r.marks),
  wordsAdded: r.words_added ?? null,
});

export async function addAttachment(db: SqlDb, a: Attachment): Promise<void> {
  await db.run(
    `INSERT OR REPLACE INTO attachments
       (id, note_id, kind, name, mime, ext, size, width, height, duration, pages, text, read_state, created_at, marks, words_added)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      a.id,
      a.noteId,
      a.kind,
      a.name,
      a.mime,
      a.ext,
      a.size,
      a.width ?? null,
      a.height ?? null,
      a.duration ?? null,
      a.pages ?? null,
      a.text,
      a.readState,
      a.createdAt,
      marksJson(a.marks),
      a.wordsAdded ?? null,
    ]
  );
  await refreshExtra(db, a.noteId);
}

export async function getAttachment(db: SqlDb, id: string): Promise<Attachment | null> {
  const r = await db.get<AttachmentSql>('SELECT * FROM attachments WHERE id = ?', [id]);
  return r ? toAttachment(r) : null;
}

export async function listAttachments(db: SqlDb, noteId?: string): Promise<Attachment[]> {
  const rows = noteId
    ? await db.all<AttachmentSql>('SELECT * FROM attachments WHERE note_id = ? ORDER BY created_at', [noteId])
    : await db.all<AttachmentSql>('SELECT * FROM attachments ORDER BY created_at');
  return rows.map(toAttachment);
}

/** Changes a few details (e.g. a voice note's length once dictation stops, or its name). */
export async function updateAttachment(
  db: SqlDb,
  id: string,
  set: Partial<Pick<Attachment, 'name' | 'size' | 'duration' | 'pages' | 'text' | 'readState' | 'marks' | 'wordsAdded'>>
): Promise<void> {
  const cols: Record<string, string> = {
    name: 'name',
    size: 'size',
    duration: 'duration',
    pages: 'pages',
    text: 'text',
    readState: 'read_state',
    marks: 'marks',
    wordsAdded: 'words_added',
  };
  const keys = Object.keys(set).filter((k) => k in cols) as (keyof typeof set)[];
  if (!keys.length) return;
  await db.run(`UPDATE attachments SET ${keys.map((k) => `${cols[k]} = ?`).join(', ')} WHERE id = ?`, [
    ...keys.map((k) => (k === 'marks' ? marksJson(set.marks) : (set[k] as string | number | null))),
    id,
  ]);
  if ('text' in set || 'name' in set || 'marks' in set) {
    const r = await db.get<{ note_id: string }>('SELECT note_id FROM attachments WHERE id = ?', [id]);
    if (r) await refreshExtra(db, r.note_id);
  }
}

/** Takes attachments' rows away; their ids (the files go too: the caller deletes them). */
export async function removeAttachments(db: SqlDb, ids: string[]): Promise<void> {
  if (!ids.length) return;
  const notes = await db.all<{ note_id: string }>(
    `SELECT DISTINCT note_id FROM attachments WHERE id IN (${ids.map(() => '?').join(', ')})`,
    ids
  );
  await db.run(`DELETE FROM attachments WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
  for (const n of notes) await refreshExtra(db, n.note_id);
}

/** Ids of the attachments a note's HTML shows, in order. */
export function attachmentIdsIn(html: string): string[] {
  return [...html.matchAll(/data-att="([^"]+)"/g)].map((m) => m[1]);
}

/** Search words a note's attachments add: their names and the words read from them. */
async function attachmentWords(db: SqlDb, noteId: string): Promise<string> {
  const rows = await db.all<{ name: string; text: string; marks: string }>(
    'SELECT name, text, marks FROM attachments WHERE note_id = ?',
    [noteId]
  );
  return rows
    .flatMap((r) => [r.name, r.text, ...marksOf(r.marks).flatMap((m) => [m.text, m.note])])
    .filter((x) => x && x.trim())
    .join('\n');
}

/** The words of a note's link boxes (their pages' titles, descriptions and sites), for search. */
async function linkWords(db: SqlDb, html: string): Promise<string> {
  const urls = linkBoxUrls(html);
  if (!urls.length) return '';
  const out: string[] = [];
  for (const url of urls) {
    const p = await getLinkPreview(db, url);
    out.push(...(p && p.ok ? [p.title, p.description, p.site] : [hostOf(url)]));
  }
  return out.filter((x) => x && x.trim()).join('\n');
}

async function extraFor(db: SqlDb, noteId: string, html: string): Promise<string> {
  return [extraOf(html), await attachmentWords(db, noteId), await linkWords(db, html)].filter(Boolean).join('\n');
}

// ── Link previews ───────────────────────────────────────────────────────────

export type LinkPreview = {
  url: string;
  title: string;
  description: string;
  site: string;
  /** The small picture's file name ('' for none) */
  image: string;
  /** False: the page couldn't be read (tried again later) */
  ok: boolean;
  fetchedAt: number;
};

type LinkPreviewSql = { url: string; title: string; description: string; site: string; image: string; ok: number; fetched_at: number };

export async function getLinkPreview(db: SqlDb, url: string): Promise<LinkPreview | null> {
  const r = await db.get<LinkPreviewSql>('SELECT * FROM link_previews WHERE url = ?', [url]);
  return r
    ? { url: r.url, title: r.title, description: r.description, site: r.site, image: r.image, ok: !!r.ok, fetchedAt: r.fetched_at }
    : null;
}

/** Keeps a page's preview, and the search words of the notes that have a box for it. */
export async function putLinkPreview(db: SqlDb, p: LinkPreview): Promise<string[]> {
  await db.run(
    `INSERT OR REPLACE INTO link_previews (url, title, description, site, image, ok, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [p.url, p.title, p.description, p.site, p.image, p.ok ? 1 : 0, p.fetchedAt]
  );
  const ids = await notesWithLink(db, p.url);
  for (const id of ids) await refreshExtra(db, id);
  return ids;
}

// ── Highlights on web pages ─────────────────────────────────────────────────

/** A highlight on a web page: its words, and a little of the text before and after (to find it again). */
export type WebHighlight = {
  id: string;
  /** The page's address without its #part */
  url: string;
  title: string;
  quote: string;
  prefix: string;
  suffix: string;
  color: string;
  /** What you wrote about it ('' for none) */
  note: string;
  createdAt: number;
};

type WebHighlightSql = {
  id: string;
  url: string;
  title: string;
  quote: string;
  prefix: string;
  suffix: string;
  color: string;
  note?: string | null;
  created_at: number;
};

const toWebHighlight = (r: WebHighlightSql): WebHighlight => ({
  id: r.id,
  url: r.url,
  title: r.title,
  quote: r.quote,
  prefix: r.prefix,
  suffix: r.suffix,
  color: r.color,
  note: r.note ?? '',
  createdAt: r.created_at,
});

/** The page a web address shows (its #part only scrolls within it). */
export const pageKey = (url: string) => url.split('#')[0];

/** Pages with highlights, the most recently highlighted first (the Browser tab). */
export async function webHighlightPages(db: SqlDb, limit = 20): Promise<{ url: string; title: string; count: number; at: number }[]> {
  return db.all(
    'SELECT url, MAX(title) AS title, COUNT(*) AS count, MAX(created_at) AS at FROM web_highlights GROUP BY url ORDER BY at DESC LIMIT ?',
    [limit]
  );
}

export async function listWebHighlights(db: SqlDb, url: string): Promise<WebHighlight[]> {
  const rows = await db.all<WebHighlightSql>('SELECT * FROM web_highlights WHERE url = ? ORDER BY created_at', [pageKey(url)]);
  return rows.map(toWebHighlight);
}

export async function getWebHighlight(db: SqlDb, id: string): Promise<WebHighlight | null> {
  const r = await db.get<WebHighlightSql>('SELECT * FROM web_highlights WHERE id = ?', [id]);
  return r ? toWebHighlight(r) : null;
}

export async function putWebHighlight(db: SqlDb, h: WebHighlight): Promise<void> {
  await db.run(
    'INSERT OR REPLACE INTO web_highlights (id, url, title, quote, prefix, suffix, color, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [h.id, pageKey(h.url), h.title, h.quote, h.prefix, h.suffix, h.color, h.note ?? '', h.createdAt]
  );
}

export async function setWebHighlightColor(db: SqlDb, id: string, color: string): Promise<void> {
  await db.run('UPDATE web_highlights SET color = ? WHERE id = ?', [color, id]);
}

export async function setWebHighlightNote(db: SqlDb, id: string, note: string): Promise<void> {
  await db.run('UPDATE web_highlights SET note = ? WHERE id = ?', [note.trim(), id]);
}

export async function removeWebHighlight(db: SqlDb, id: string): Promise<void> {
  await db.run('DELETE FROM web_highlights WHERE id = ?', [id]);
}

/** Notes with a link box for this address. */
export async function notesWithLink(db: SqlDb, url: string): Promise<string[]> {
  const attr = `data-url="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`;
  const rows = await db.all<{ id: string; html: string }>('SELECT id, html FROM notes WHERE instr(html, ?) > 0', [attr]);
  return rows.filter((r) => linkBoxUrls(r.html).includes(url)).map((r) => r.id);
}

/** A note's search words again (its highlight notes, and its attachments' names and words). */
export async function refreshExtra(db: SqlDb, noteId: string): Promise<void> {
  const r = await db.get<{ html: string }>('SELECT html FROM notes WHERE id = ?', [noteId]);
  if (!r) return;
  await db.run('UPDATE notes SET extra = ? WHERE id = ?', [await extraFor(db, noteId, r.html), noteId]);
}

/** What a note can be asked to have, in the Search screen's Has filter. */
export type NoteHas = 'checklist' | 'link' | 'highlight' | 'table' | 'linked' | AttachmentKind;

export type SearchOptions = {
  query: string;
  /** Only these folders (a folder and the ones inside it) */
  folderIds?: string[];
  /** Last edited at or after / before (ms) */
  editedFrom?: number;
  editedTo?: number;
  has?: NoteHas[];
  /** Notes with all of these tags */
  tags?: string[];
  /** Notes with a reminder or alarm made from them (the app knows; needed for has 'linked') */
  linkedIds?: string[];
  sort?: 'best' | 'newest' | 'oldest';
  limit?: number;
};

/** Where the matched words are in a snippet: wrapped in these two characters. */
export const HIT_START = '\u0001';
export const HIT_END = '\u0002';

export type SearchHit = NoteItem & { snippet: string | null };

const hasKind = (kind: AttachmentKind) =>
  `EXISTS (SELECT 1 FROM attachments a WHERE a.note_id = n.id AND a.kind = '${kind}' AND instr(n.html, 'data-att="' || a.id || '"') > 0)`;

const HAS_SQL: Record<Exclude<NoteHas, 'linked'>, string> = {
  checklist: 'n.checks > 0',
  link: "instr(n.html, '<a ') > 0",
  highlight: `(instr(n.html, 'data-hl=') > 0 OR EXISTS (SELECT 1 FROM attachments a WHERE a.note_id = n.id AND a.marks <> '' AND instr(n.html, 'data-att="' || a.id || '"') > 0))`,
  table: "instr(n.html, '<table') > 0",
  photo: hasKind('photo'),
  pdf: hasKind('pdf'),
  file: hasKind('file'),
  voice: hasKind('voice'),
};

/** A short piece of text around the first matched word, matched words marked (when the index can't). */
function snippetAround(text: string, words: string[]): string | null {
  const flat = text.replace(/\s+/g, ' ').trim();
  const lower = flat.toLowerCase();
  let at = -1;
  for (const w of words) {
    const i = lower.indexOf(w);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return null;
  const from = Math.max(0, at - 40);
  let piece = (from > 0 ? '…' : '') + flat.slice(from, from + 140) + (from + 140 < flat.length ? '…' : '');
  for (const w of words) {
    if (!w) continue;
    piece = piece.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (m) => `${HIT_START}${m}${HIT_END}`);
  }
  return piece;
}

/**
 * The Search screen: notes matching the words (word starts, in titles, text, tags and notes on
 * highlights) and the filters. Without words, every note the filters allow, newest first.
 */
export async function searchNotes(db: SqlDb, o: SearchOptions): Promise<SearchHit[]> {
  const where = ['n.deleted_at IS NULL'];
  const args: (string | number)[] = [];
  if (o.folderIds?.length) {
    where.push(`n.folder_id IN (${o.folderIds.map(() => '?').join(', ')})`);
    args.push(...o.folderIds);
  } else {
    // Templates are found by looking in their folder, not among notes.
    where.push('n.folder_id <> ?');
    args.push(TEMPLATES_ID);
  }
  if (o.editedFrom !== undefined) {
    where.push('n.updated_at >= ?');
    args.push(o.editedFrom);
  }
  if (o.editedTo !== undefined) {
    where.push('n.updated_at < ?');
    args.push(o.editedTo);
  }
  for (const h of o.has ?? []) {
    if (h === 'linked') {
      const ids = o.linkedIds ?? [];
      if (!ids.length) return [];
      where.push(`n.id IN (${ids.map(() => '?').join(', ')})`);
      args.push(...ids);
    } else where.push(HAS_SQL[h]);
  }
  for (const t of o.tags ?? []) {
    where.push("instr(' ' || n.tags || ' ', ?) > 0");
    args.push(` ${t.toLowerCase().replace(/^#/, '')} `);
  }
  const limit = o.limit ?? 200;
  const q = o.query.trim();
  const order = o.sort === 'oldest' ? 'n.updated_at ASC' : 'n.updated_at DESC';
  const cols = `${ITEM_BASE.map((c) => `n.${c}`).join(', ')}, ${PINS.replace('notes.id', 'n.id')}, ${THUMB.replace(/notes\./g, 'n.')}`;
  type Row = NoteSql & { snip?: string | null };
  const done = (rows: Row[], snip: (r: Row) => string | null) =>
    rows.map((r): SearchHit => ({ ...toItem(r), snippet: snip(r) }));

  if (!q) {
    const rows = await db.all<Row>(`SELECT ${cols} FROM notes n WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`, [
      ...args,
      limit,
    ]);
    return done(rows, () => null);
  }
  const words = q
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^#/, ''))
    .filter(Boolean);
  const match = ftsQuery(q);
  if (match && (await hasSearchIndex(db))) {
    try {
      const pick = (col: number) => `snippet(notes_fts, ${col}, char(1), char(2), '…', 14)`;
      const rows = await db.all<Row>(
        `SELECT ${cols},
           CASE WHEN instr(${pick(1)}, char(1)) > 0 THEN ${pick(1)} ELSE ${pick(-1)} END AS snip
         FROM notes_fts f JOIN notes n ON n.seq = f.rowid
         WHERE notes_fts MATCH ? AND ${where.join(' AND ')}
         ORDER BY ${o.sort === 'best' || !o.sort ? 'bm25(notes_fts, 10.0, 1.0, 4.0, 2.0)' : order} LIMIT ?`,
        [match, ...args, limit]
      );
      return done(rows, (r) => (r.snip && r.snip.includes(HIT_START) ? r.snip : null));
    } catch {
      // A query the index can't read: scan instead.
    }
  }
  const likes = words.map((w) => `%${w.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  for (const like of likes) {
    where.push(
      "(lower(n.title) LIKE ? ESCAPE '\\' OR lower(n.text) LIKE ? ESCAPE '\\' OR lower(n.tags) LIKE ? ESCAPE '\\' OR lower(n.extra) LIKE ? ESCAPE '\\')"
    );
    args.push(like, like, like, like);
  }
  const rows = await db.all<Row & { extra: string }>(
    `SELECT ${cols}, n.extra AS extra FROM notes n WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`,
    [...args, limit]
  );
  return done(rows, (r) => snippetAround(`${r.text}\n${(r as Row & { extra: string }).extra ?? ''}`, words));
}

export type Found = { notes: NoteItem[]; folders: Folder[]; tags: string[] };

/** Words as typed: each must match the start of a word. */
function ftsQuery(q: string): string {
  return q
    .split(/\s+/)
    .map((w) => w.replace(/["*^():]/g, '').trim())
    .filter(Boolean)
    .map((w) => `"${w}"*`)
    .join(' ');
}

/**
 * Search across Notes: notes whose title, words or tags start with what was typed (newest first),
 * folders and tags whose names contain it. Without the search index, notes are scanned instead.
 */
export async function searchAll(db: SqlDb, query: string, limit = 30): Promise<Found> {
  const q = query.trim();
  if (!q) return { notes: [], folders: [], tags: [] };
  const lower = q.toLowerCase().replace(/^#/, '');
  let notes: NoteItem[] = [];
  const match = ftsQuery(q);
  if (match && (await hasSearchIndex(db))) {
    try {
      notes = (
        await db.all<NoteSql>(
          `SELECT ${ITEM_COLUMNS} FROM notes WHERE deleted_at IS NULL AND folder_id <> ? AND seq IN
             (SELECT rowid FROM notes_fts WHERE notes_fts MATCH ?)
           ORDER BY updated_at DESC LIMIT ?`,
          [TEMPLATES_ID, match, limit]
        )
      ).map(toItem);
    } catch {
      notes = [];
    }
  }
  if (notes.length === 0) {
    const like = `%${lower.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    notes = (
      await db.all<NoteSql>(
        `SELECT ${ITEM_COLUMNS} FROM notes WHERE deleted_at IS NULL AND folder_id <> ? AND
           (lower(title) LIKE ? ESCAPE '\\' OR lower(text) LIKE ? ESCAPE '\\' OR lower(extra) LIKE ? ESCAPE '\\')
         ORDER BY updated_at DESC LIMIT ?`,
        [TEMPLATES_ID, like, like, like, limit]
      )
    ).map(toItem);
  }
  const folders = (await listFolders(db)).filter((f) => f.name.toLowerCase().includes(lower));
  const tags = (await listTags(db)).filter((t) => t.includes(lower));
  return { notes, folders, tags };
}

/** Every #tag on notes outside Recently deleted (and outside Templates), A to Z. */
export async function listTags(db: SqlDb): Promise<string[]> {
  const rows = await db.all<{ tags: string }>("SELECT tags FROM notes WHERE deleted_at IS NULL AND tags <> '' AND folder_id <> ?", [
    TEMPLATES_ID,
  ]);
  const all = new Set<string>();
  for (const r of rows) for (const t of r.tags.split(' ')) if (t) all.add(t);
  return [...all].sort((a, b) => a.localeCompare(b));
}

/** Notes with this #tag (as a whole tag), newest edit first. */
export async function listTagged(db: SqlDb, tag: string): Promise<NoteItem[]> {
  const t = tag.replace(/^#/, '').toLowerCase().trim();
  if (!t) return [];
  const rows = await db.all<NoteSql>(
    `SELECT ${ITEM_COLUMNS} FROM notes WHERE deleted_at IS NULL AND folder_id <> ? AND instr(' ' || tags || ' ', ?) > 0 ORDER BY updated_at DESC`,
    [TEMPLATES_ID, ` ${t} `]
  );
  return rows.map(toItem);
}

// ── Recently deleted ────────────────────────────────────────────────────────

export async function trashNotes(db: SqlDb, ids: string[], now: number = Date.now()): Promise<void> {
  if (ids.length === 0) return;
  const marks = ids.map(() => '?').join(', ');
  await db.run(`UPDATE notes SET deleted_at = ? WHERE id IN (${marks}) AND deleted_at IS NULL`, [now, ...ids]);
}

/** Back to their folders; a note whose folder is gone goes to Inbox. Returns where each went. */
export async function recoverNotes(db: SqlDb, ids: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (ids.length === 0) return out;
  const live = new Set((await listFolders(db)).map((f) => f.id));
  await db.tx(async () => {
    for (const id of ids) {
      const row = await db.get<{ folder_id: string }>('SELECT folder_id FROM notes WHERE id = ?', [id]);
      if (!row) continue;
      const folder = live.has(row.folder_id) ? row.folder_id : INBOX_ID;
      await db.run('UPDATE notes SET deleted_at = NULL, folder_id = ? WHERE id = ?', [folder, id]);
      out[id] = folder;
    }
  });
  return out;
}

/** Erased for good. A tombstone remembers it, so sync can erase it elsewhere too. */
export async function purgeNotes(db: SqlDb, ids: string[], now: number = Date.now()): Promise<void> {
  if (ids.length === 0) return;
  await db.tx(async () => {
    for (const id of ids) {
      await db.run('DELETE FROM notes WHERE id = ?', [id]);
      await db.run('DELETE FROM note_pins WHERE note_id = ?', [id]);
      // Its photos, scans and voice notes go too (their files are cleared by sweepFiles).
      await db.run('DELETE FROM attachments WHERE note_id = ?', [id]);
      await db.run("INSERT OR REPLACE INTO tombstones (id, kind, deleted_at) VALUES (?, 'note', ?)", [id, now]);
    }
  });
}

/** A note's photos, files and voice notes now belong to another id (a quick note unsent with Undo). */
export async function moveAttachments(db: SqlDb, from: string, to: string): Promise<void> {
  await db.run('UPDATE attachments SET note_id = ? WHERE note_id = ?', [to, from]);
}

/** Erases notes that waited in Recently deleted for 30 days. Returns how many. */
export async function purgeExpired(db: SqlDb, now: number = Date.now()): Promise<number> {
  const rows = await db.all<{ id: string }>('SELECT id FROM notes WHERE deleted_at IS NOT NULL AND deleted_at <= ?', [
    now - KEEP_DELETED_DAYS * DAY_MS,
  ]);
  await purgeNotes(
    db,
    rows.map((r) => r.id),
    now
  );
  return rows.length;
}

export async function listDeleted(db: SqlDb): Promise<NoteItem[]> {
  const rows = await db.all<NoteSql>(
    `SELECT ${ITEM_COLUMNS} FROM notes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`
  );
  return rows.map(toItem);
}

/** Whole days left before a deleted note is erased (at least 1 while it is still there). */
export function daysLeft(deletedAt: number, now: number = Date.now()): number {
  const left = KEEP_DELETED_DAYS - Math.floor((now - deletedAt) / DAY_MS);
  return Math.max(1, Math.min(KEEP_DELETED_DAYS, left));
}

// ── Backups ─────────────────────────────────────────────────────────────────

export type NotesBackup = {
  folders: Folder[];
  notes: NoteRow[];
  /** Photos, scans, files and voice notes (their files travel in the .zip backup) */
  attachments?: Attachment[];
  /** Highlights made on web pages in Celestial's browser */
  webHighlights?: WebHighlight[];
  /** Notes under revision: plan, history and next day (backups before 20 Dec 2026 have none) */
  revisions?: { id: string; revise: string; next: string | null }[];
  /** Saved revision plans, as stored */
  plans?: PlanRow[];
};

export type PlanRow = {
  id: string;
  name: string;
  gaps: string;
  after: string;
  every: number;
  is_default: number;
  created_at: number;
  updated_at: number;
};

/** Everything, Recently deleted included. */
export async function exportAll(db: SqlDb): Promise<NotesBackup> {
  const folders = (await db.all<FolderSql>('SELECT * FROM folders WHERE deleted_at IS NULL')).map(toFolder);
  const notes = (await db.all<NoteSql>(`SELECT *, ${PINS} FROM notes`)).map(toNote);
  const webHighlights = (await db.all<WebHighlightSql>('SELECT * FROM web_highlights ORDER BY created_at')).map(toWebHighlight);
  const revisions = (
    await db.all<{ id: string; revise: string; revise_next: string | null }>('SELECT id, revise, revise_next FROM notes WHERE revise IS NOT NULL')
  ).map((r) => ({ id: r.id, revise: r.revise, next: r.revise_next }));
  const plans = await db.all<PlanRow>('SELECT id, name, gaps, after, every, is_default, created_at, updated_at FROM revision_plans');
  return {
    folders,
    notes,
    attachments: await listAttachments(db),
    ...(webHighlights.length ? { webHighlights } : {}),
    ...(revisions.length ? { revisions } : {}),
    ...(plans.length ? { plans } : {}),
  };
}

/**
 * Adds a backup's folders and notes. Nothing made since is lost: a note that exists here and
 * was edited later than the backup's copy is kept as it is. Returns how many notes came in.
 */
export async function importAll(db: SqlDb, backup: NotesBackup): Promise<number> {
  let added = 0;
  await db.tx(async () => {
    for (const h of backup.webHighlights ?? []) await putWebHighlight(db, h);
    // Attachments first, so the notes' search words include their names and read words.
    for (const a of backup.attachments ?? []) {
      await db.run(
        `INSERT OR REPLACE INTO attachments
           (id, note_id, kind, name, mime, ext, size, width, height, duration, pages, text, read_state, created_at, marks, words_added)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          a.id,
          a.noteId,
          a.kind,
          a.name,
          a.mime,
          a.ext,
          a.size,
          a.width ?? null,
          a.height ?? null,
          a.duration ?? null,
          a.pages ?? null,
          a.text,
          a.readState,
          a.createdAt,
          marksJson(a.marks),
          // The file in a backup is the file as it was: with or without the read words in it.
          a.wordsAdded ?? null,
        ]
      );
    }
    for (const f of backup.folders) {
      // Inbox and Templates are always here already.
      if (f.id === INBOX_ID || f.id === TEMPLATES_ID) continue;
      await db.run(
        `INSERT INTO folders (id, parent_id, name, kind, color, favourite, fav_order, created_at, updated_at)
         VALUES (?, ?, ?, 'folder', ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           parent_id = excluded.parent_id, name = excluded.name, color = excluded.color,
           favourite = excluded.favourite, fav_order = excluded.fav_order,
           updated_at = excluded.updated_at, deleted_at = NULL
         WHERE excluded.updated_at > folders.updated_at OR folders.deleted_at IS NOT NULL`,
        [f.id, f.parentId, f.name, f.color, f.favourite ? 1 : 0, f.favOrder, f.createdAt, f.updatedAt]
      );
    }
    const folders = new Set((await listFolders(db)).map((f) => f.id));
    for (const n of backup.notes) {
      const here = await db.get<{ updated_at: number }>('SELECT updated_at FROM notes WHERE id = ?', [n.id]);
      if (here && here.updated_at >= n.updatedAt) continue;
      const folderId = folders.has(n.folderId) ? n.folderId : INBOX_ID;
      await db.run(
        `INSERT INTO notes (id, folder_id, title, html, text, font, tags, extra, checks, checked, pin_home, in_tasks, task_color, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           folder_id = excluded.folder_id, title = excluded.title, html = excluded.html, text = excluded.text,
           font = excluded.font, tags = excluded.tags, extra = excluded.extra, checks = excluded.checks,
           checked = excluded.checked, pin_home = excluded.pin_home, in_tasks = excluded.in_tasks, task_color = excluded.task_color, updated_at = excluded.updated_at,
           deleted_at = excluded.deleted_at`,
        [
          n.id,
          folderId,
          n.title,
          n.html,
          n.text,
          n.font,
          tagsOf(`${n.title}\n${n.text}`),
          await extraFor(db, n.id, n.html),
          n.checks,
          n.checked,
          n.pinHome ? 1 : 0,
          n.inTasks ? 1 : folderId === TASKS_ID ? -1 : 0,
          n.taskColor,
          n.createdAt,
          n.updatedAt,
          n.deletedAt,
        ]
      );
      await db.run('DELETE FROM note_pins WHERE note_id = ?', [n.id]);
      const chain = await chainOf(db, folderId);
      for (const f of n.pinnedIn) {
        if (chain.includes(f)) await db.run('INSERT OR IGNORE INTO note_pins (note_id, folder_id) VALUES (?, ?)', [n.id, f]);
      }
      added += 1;
    }
    // Revision: plans first (one default at most), then each note's schedule and history.
    if ((backup.plans ?? []).some((p) => p.is_default)) await db.run('UPDATE revision_plans SET is_default = 0');
    for (const p of backup.plans ?? []) {
      await db.run(
        `INSERT OR REPLACE INTO revision_plans (id, name, gaps, after, every, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [p.id, p.name, p.gaps, p.after, p.every, p.is_default ? 1 : 0, p.created_at, p.updated_at]
      );
    }
    for (const r of backup.revisions ?? []) await db.run('UPDATE notes SET revise = ?, revise_next = ? WHERE id = ?', [r.revise, r.next, r.id]);
  });
  return added;
}
