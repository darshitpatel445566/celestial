/**
 * Everything on the server too: the phone copies its notes, folders, alarms and reminders, and
 * tasks to the Celestial connector (supabase/functions/celestial, POST /sync) as they change, so
 * Claude can read them (with their links and connections) and nothing lives only on this phone.
 * One way for now; the sync stage brings them to other devices (iPhone, PC).
 *
 * Notes go in full (HTML, words, a Markdown copy) when anything about them changes. Notes in
 * Recently deleted stay on the server, marked; notes erased for good (a tombstone each) go from it.
 * Folders, alarms and reminders, and tasks go as whole lists when they change. What was sent is
 * remembered on the phone, so only changes go next time; a failed copy is tried again later.
 */
import { AppState } from 'react-native';
import { create } from 'zustand';

import { CONNECTOR_URL, claudeKey, connectorLive } from '../claude/connector';
import { fmtTime, repeatLabel } from '../lib/format';
import { logProblem } from '../lib/problems';
import { nextRing, titleOf } from '../lib/schedule';
import { appStorage } from '../lib/storage';
import { useStore } from '../lib/store';
import { listPlans } from '../notes/revisionDb';
import { notesDb, onNotesChanged } from '../notes/store';
import { hash, stampOf, toFolder, toNote, toPlan, type Row, type Stamp } from './copyRows';

export type CopyState = {
  running: boolean;
  /** The last copy's problem, in words ('' when it went fine) */
  error: string;
  /** When the server last took a copy */
  at: number | null;
  /** Notes on the server then */
  notes: number | null;
  /** Notes still to send in this copy */
  waiting: number;
};

type Saved = {
  /** What each note was like when sent (see stampOf) */
  notes: Record<string, string>;
  /** Tombstones up to this time are gone from the server */
  erasedAt: number;
  folders: string;
  items: string;
  tasks: string;
  plans?: string;
  at: number | null;
  count: number | null;
};

const KEY = 'serverCopy.v1';
const fresh = (): Saved => ({ notes: {}, erasedAt: 0, folders: '', items: '', tasks: '', at: null, count: null });

function load(): Saved {
  try {
    const raw = appStorage.getItem(KEY);
    if (typeof raw === 'string') return { ...fresh(), ...(JSON.parse(raw) as Partial<Saved>) };
  } catch {
    // unreadable: start over (the server takes the same notes again)
  }
  return fresh();
}
const keep = (s: Saved) => appStorage.setItem(KEY, JSON.stringify(s));

const begun = load();
export const useServerCopy = create<CopyState>()(() => ({ running: false, error: '', at: begun.at, notes: begun.count, waiting: 0 }));

class CopyError extends Error {}

function itemRows() {
  return useStore.getState().items.map((i) => {
    const next = nextRing(i);
    return {
      id: i.id,
      kind: i.kind,
      title: titleOf(i),
      label: `${fmtTime(i.time)} · ${repeatLabel(i)}${i.enabled ? '' : ' · turned off'}`,
      note_ids: [...new Set([...(i.noteIds ?? []), ...(i.noteId ? [i.noteId] : [])])],
      task_ids: [...new Set([...(i.taskIds ?? []), ...(i.taskId ? [i.taskId] : [])])],
      info: { date: i.date, time: i.time, repeat: i.repeat, enabled: i.enabled, endRepeat: i.endRepeat, next: next ? next.at.toISOString() : null },
    };
  });
}

function taskRows() {
  return useStore.getState().tasks.map((t) => ({
    id: t.id,
    text: t.text,
    label: t.done ? 'done' : t.day ? `for ${t.day}` : 'no day',
    done: t.done,
    note_id: t.noteId ?? null,
    info: { day: t.day, doneAt: t.doneAt, createdAt: t.createdAt },
  }));
}

async function post(body: unknown): Promise<{ notes: number }> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 90_000);
  let res: Response;
  try {
    res = await fetch(`${CONNECTOR_URL}/sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${claudeKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: stop.signal,
    });
  } catch {
    throw new CopyError('No connection to your server just now; it tries again later.');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401) throw new CopyError('Your server didn’t take the connector key: check it above.');
  if (!res.ok) {
    const why = await res.text().catch(() => '');
    logProblem('Copying notes to the server', new Error(`${res.status} ${why.slice(0, 300)}`));
    throw new CopyError(`Your server said no (${res.status}); it tries again later.`);
  }
  return (await res.json()) as { notes: number };
}

/** The phone's time zone ("Asia/Kolkata"), so the server knows which day it is for you. */
function timeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/** Notes in one request, at most (and about this many characters). */
const BATCH = 40;
const BATCH_CHARS = 1_500_000;
/** The server takes a note's HTML up to 4,000,000 characters (MAX_NOTE_HTML in its sync.ts). */
const MAX_HTML = 3_900_000;

async function copyOnce(all: boolean): Promise<void> {
  const db = await notesDb();
  const saved = all ? { ...fresh(), erasedAt: load().erasedAt } : load();
  const stamps = await db.all<Stamp>('SELECT id, folder_id, updated_at, deleted_at, pin_folder, pin_home, tags, length(html) AS len, revise FROM notes');
  const stampById = new Map(stamps.map((s) => [s.id, s]));
  const queue = stamps.filter((s) => saved.notes[s.id] !== stampOf(s)).map((s) => s.id);
  const erased = await db.all<{ id: string; deleted_at: number }>("SELECT id, deleted_at FROM tombstones WHERE kind = 'note' AND deleted_at > ? ORDER BY deleted_at", [
    saved.erasedAt,
  ]);
  // Erased, unless it is back (a restored backup).
  const removed = erased.filter((e) => !stampById.has(e.id)).map((e) => e.id);
  const folders = (await db.all<Row>('SELECT * FROM folders')).map(toFolder);
  const items = itemRows();
  const tasks = taskRows();
  const planList = await listPlans(db);
  const planById = new Map(planList.map((p) => [p.id, p]));
  const plans = planList.map(toPlan);
  const lists = { folders: hash(JSON.stringify(folders)), items: hash(JSON.stringify(items)), tasks: hash(JSON.stringify(tasks)), plans: hash(JSON.stringify(plans)) };
  const lists0 = {
    folders: lists.folders !== saved.folders,
    items: lists.items !== saved.items,
    tasks: lists.tasks !== saved.tasks,
    plans: lists.plans !== (saved.plans ?? ''),
  };
  if (!queue.length && !erased.length && !lists0.folders && !lists0.items && !lists0.tasks && !lists0.plans) return;

  let first = true;
  useServerCopy.setState({ waiting: queue.length });
  do {
    const notes: ReturnType<typeof toNote>[] = [];
    let size = 0;
    while (queue.length && notes.length < BATCH && size < BATCH_CHARS) {
      const ids = queue.splice(0, 10);
      const rows = await db.all<Row>(`SELECT * FROM notes WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
      const byId = new Map(rows.map((r) => [String(r.id), r]));
      for (let k = 0; k < ids.length; k++) {
        if (notes.length && (notes.length >= BATCH || size >= BATCH_CHARS)) {
          queue.unshift(...ids.slice(k)); // the next request's
          break;
        }
        const r = byId.get(ids[k]);
        if (!r) continue; // erased since
        const n = toNote(r, planById);
        // Far too big for one request (no note is, unless pictures got into its HTML): its words and
        // Markdown still go, so the rest of the copy is not held up.
        if (n.html.length > MAX_HTML) {
          logProblem('Copying notes to the server', new Error(`Note ${ids[k]} has ${n.html.length} characters of HTML; it went as words only`));
          n.html = '';
          n.info = { ...n.info, html_left_out: true };
        }
        size += n.html.length + n.markdown.length + String(n.text ?? '').length;
        notes.push(n);
      }
    }
    const body = first
      ? {
          notes,
          removed,
          tz: timeZone(),
          ...(lists0.folders ? { folders } : {}),
          ...(lists0.items ? { items } : {}),
          ...(lists0.tasks ? { tasks } : {}),
          ...(lists0.plans ? { plans } : {}),
        }
      : { notes, removed: [] };
    const got = await post(body);
    // Kept as it goes: a copy cut short carries on from here next time.
    for (const n of notes) {
      const s = stampById.get(String(n.id));
      if (s) saved.notes[s.id] = stampOf(s);
    }
    if (first) {
      for (const e of erased) delete saved.notes[e.id];
      if (erased.length) saved.erasedAt = Math.max(saved.erasedAt, erased[erased.length - 1].deleted_at);
      if (lists0.folders) saved.folders = lists.folders;
      if (lists0.items) saved.items = lists.items;
      if (lists0.tasks) saved.tasks = lists.tasks;
      if (lists0.plans) saved.plans = lists.plans;
    }
    saved.at = Date.now();
    saved.count = got.notes;
    keep(saved);
    useServerCopy.setState({ at: saved.at, notes: got.notes, waiting: queue.length });
    first = false;
  } while (queue.length);
}

let running = false;
let again = false;

/** Copies what changed (`all`: every note again). Quiet when there is no key or no connector. */
export async function copyToServer(o: { all?: boolean } = {}): Promise<void> {
  if (!connectorLive() || !claudeKey()) return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  useServerCopy.setState({ running: true });
  try {
    await copyOnce(o.all === true);
    useServerCopy.setState({ error: '' });
  } catch (e) {
    if (!(e instanceof CopyError)) logProblem('Copying notes to the server', e);
    useServerCopy.setState({ error: e instanceof CopyError ? e.message : 'Copying to your server went wrong; it tries again later.' });
  } finally {
    running = false;
    useServerCopy.setState({ running: false, waiting: 0 });
    if (again) {
      again = false;
      copySoon(2000);
    }
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** A copy in a moment (changes made together go together). */
export function copySoon(ms = 10_000): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void copyToServer();
  }, ms);
}

/** From the root layout: a copy soon after start, after changes, when the app comes back or goes. */
export function startServerCopy(): () => void {
  copySoon(6000);
  const offNotes = onNotesChanged(() => copySoon());
  const offStore = useStore.subscribe((s, prev) => {
    if (s.items !== prev.items || s.tasks !== prev.tasks) copySoon();
  });
  const sub = AppState.addEventListener('change', (st) => {
    if (st === 'active') copySoon(3000);
    // Leaving: now, while the phone still lets it run.
    else if (st === 'background' && timer) {
      clearTimeout(timer);
      timer = null;
      void copyToServer();
    }
  });
  return () => {
    offNotes();
    offStore();
    sub.remove();
    if (timer) clearTimeout(timer);
    timer = null;
  };
}
