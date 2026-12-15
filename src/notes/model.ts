/** How notes and folders are shown: titles, previews, dates, sections, folder paths. No React here. */
import { addDays, today as todayYmd, ymd } from '../lib/dates';
import { fmtTime, MONTHS_LONG, MONTHS_SHORT, WEEKDAYS_LONG } from '../lib/format';
import type { Folder, NoteItem } from './sql';
import { INBOX_ID, TEMPLATES_ID } from './sql';

/** Random v4-style id (sync later wants ids no other phone will ever make). */
export function uuid(): string {
  const hex = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 36; i++) {
    if (i === 8 || i === 13 || i === 18 || i === 23) out += '-';
    else if (i === 14) out += '4';
    else if (i === 19) out += hex[8 + Math.floor(Math.random() * 4)];
    else out += hex[Math.floor(Math.random() * 16)];
  }
  return out;
}

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

/** The title, or else the first line of text (as Apple Notes does). */
export function displayTitle(note: Pick<NoteItem, 'title' | 'text'>): string {
  return note.title.trim() || lines(note.text)[0] || 'New note';
}

/** The text under the title in a list row: the next line or two, on one line. */
export function previewOf(note: Pick<NoteItem, 'title' | 'text'>): string {
  const all = lines(note.text);
  const rest = note.title.trim() ? all : all.slice(1);
  return rest.slice(0, 3).join(' ').slice(0, 160);
}

function minutes(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

/** "5:53 PM" today, "Yesterday", "Tuesday" this week, "30 Nov", "30 Nov 2025". */
export function rowDate(ts: number, now: Date = new Date()): string {
  const d = new Date(ts);
  const day = ymd(d);
  const t = todayYmd(now);
  if (day === t) return fmtTime(minutes(d));
  if (day === addDays(t, -1)) return 'Yesterday';
  if (day > addDays(t, -7) && day < t) return WEEKDAYS_LONG[d.getDay()];
  const base = `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** "4 December 2026 at 5:53 PM", at the top of a note. */
export function headerDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getDate()} ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()} at ${fmtTime(minutes(d))}`;
}

/**
 * Which group a note goes under, by when it was last changed.
 * Inbox (`byDay`): Today, Yesterday, then weekdays of this week. Folders: Previous 7 days instead.
 * Both then go Previous 30 days, months of this year, then years.
 */
export function sectionOf(ts: number, now: Date = new Date(), byDay = false): string {
  const d = new Date(ts);
  const day = ymd(d);
  const t = todayYmd(now);
  if (day >= t) return 'Today';
  if (day === addDays(t, -1)) return 'Yesterday';
  if (day > addDays(t, -7)) return byDay ? WEEKDAYS_LONG[d.getDay()] : 'Previous 7 days';
  if (day > addDays(t, -30)) return 'Previous 30 days';
  if (d.getFullYear() === now.getFullYear()) return MONTHS_LONG[d.getMonth()];
  return String(d.getFullYear());
}

export type NoteSection = { title: string; notes: NoteItem[] };

/** Pinned first (when asked), then date groups in order. Notes come newest edit first. */
export function sectionsOf(
  notes: NoteItem[],
  opts: { now?: Date; byDay?: boolean; pinned?: (n: NoteItem) => boolean } = {}
): NoteSection[] {
  const now = opts.now ?? new Date();
  const out: NoteSection[] = [];
  const pinned = opts.pinned ? notes.filter(opts.pinned) : [];
  if (pinned.length) out.push({ title: 'Pinned', notes: pinned });
  for (const n of notes) {
    if (opts.pinned?.(n)) continue;
    const title = sectionOf(n.updatedAt, now, opts.byDay);
    const last = out[out.length - 1];
    if (last && last.title === title) last.notes.push(n);
    else out.push({ title, notes: [n] });
  }
  return out;
}

// ── Folders ─────────────────────────────────────────────────────────────────

/** Folders can sit inside folders, three levels at most. */
export const MAX_FOLDER_DEPTH = 3;

/** The tiles on Notes home: favourite folders in the order they were added (Inbox is never one). */
export function favouriteFolders(folders: Folder[]): Folder[] {
  return folders.filter((f) => f.favourite && f.kind !== 'inbox').sort((a, b) => a.favOrder - b.favOrder);
}

const byName = (a: Folder, b: Folder) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export type FolderLine = { folder: Folder; depth: number; hasChildren: boolean };

/** Inbox, then every folder A–Z with its subfolders under it. */
export function folderTree(folders: Folder[]): FolderLine[] {
  const kids = new Map<string | null, Folder[]>();
  for (const f of folders) {
    if (f.id === INBOX_ID || f.id === TEMPLATES_ID) continue;
    const parent = f.parentId && folders.some((p) => p.id === f.parentId) ? f.parentId : null;
    const list = kids.get(parent) ?? [];
    list.push(f);
    kids.set(parent, list);
  }
  const out: FolderLine[] = [];
  const inbox = folders.find((f) => f.id === INBOX_ID);
  if (inbox) out.push({ folder: inbox, depth: 0, hasChildren: false });
  const walk = (parent: string | null, depth: number) => {
    for (const f of (kids.get(parent) ?? []).sort(byName)) {
      const children = kids.get(f.id) ?? [];
      out.push({ folder: f, depth, hasChildren: children.length > 0 });
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  // Templates at the bottom.
  const templates = folders.find((f) => f.id === TEMPLATES_ID);
  if (templates) out.push({ folder: templates, depth: 0, hasChildren: false });
  return out;
}

/** How deep a folder sits: 1 for a top-level folder. */
export function depthOf(folders: Folder[], id: string): number {
  let depth = 0;
  let cur = folders.find((f) => f.id === id);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    depth += 1;
    const parentId = cur.parentId;
    cur = parentId ? folders.find((f) => f.id === parentId) : undefined;
  }
  return depth;
}

/** "Philosophy › Stoicism" */
export function folderPath(folders: Folder[], id: string): string {
  const names: string[] = [];
  let cur = folders.find((f) => f.id === id);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    names.unshift(cur.name);
    const parentId = cur.parentId;
    cur = parentId ? folders.find((f) => f.id === parentId) : undefined;
  }
  return names.join(' › ') || 'Inbox';
}

/** A folder and everything inside it. */
export function folderAndInside(folders: Folder[], id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) {
    for (const f of folders) if (f.parentId === out[i] && !out.includes(f.id)) out.push(f.id);
  }
  return out;
}
