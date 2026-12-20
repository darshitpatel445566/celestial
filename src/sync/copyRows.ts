/**
 * The server copy's rows, made from the phone's own (plain TypeScript, no React Native: tests make
 * a copy the way the phone does and check that the server takes it).
 */
import { cardRefs, linkedNoteIds } from '../notes/links';
import { linkBoxUrls } from '../notes/linkMeta';
import { decodeEntities, htmlToMarkdown } from '../notes/markdown';
import { describe, nextLabel, parseRevise, scheduleOf, type Plan } from '../notes/revision';
import type { Attachment } from '../notes/sql';

/** A short fingerprint of a string (to see whether a list changed). */
export function hash(s: string): string {
  let a = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return `${a.toString(16)}:${s.length}`;
}

/**
 * Words the server keeps for search, a note's or a file's: Postgres indexes at most about 1 MB of
 * words a row (1.5 million characters of figures, a ledger's, went over), so a longer text's end is
 * left to the phone's own search.
 */
export const MAX_SERVER_WORDS = 400_000;

export type Row = Record<string, unknown>;
/** What says a note changed: its time, place, pins, tags and size. */
export type Stamp = {
  id: string;
  folder_id: string;
  updated_at: number;
  deleted_at: number | null;
  pin_folder: number;
  pin_home: number;
  tags: string;
  len: number;
  revise?: string | null;
};
/** Notes not under revision keep the stamp they had before revision existed (so nothing is sent again). */
export const stampOf = (r: Stamp) =>
  [r.updated_at, r.deleted_at ?? '', r.folder_id, r.pin_folder, r.pin_home, r.tags, r.len].join('|') + (r.revise ? `|${r.revise}` : '');

/** The web addresses a note links to: its link boxes and its links (with their words). */
export function webLinks(html: string): { url: string; title: string }[] {
  const out: { url: string; title: string }[] = [];
  const add = (url: string, title: string) => {
    if (/^https?:\/\//i.test(url) && !out.some((w) => w.url === url)) out.push({ url, title });
  };
  for (const url of linkBoxUrls(html)) add(url, '');
  for (const m of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const words = decodeEntities(m[2].replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    const url = decodeEntities(m[1]);
    add(url, words === url ? '' : words);
  }
  return out;
}

/** A note's revision for the server: its place, its schedule in words, its plan's name. */
function reviseOf(raw: unknown, plans: ReadonlyMap<string, Plan>) {
  const r = parseRevise(raw);
  if (!r) return null;
  const schedule = scheduleOf(r, plans);
  return { ...r, plan_name: r.plan ? (plans.get(r.plan)?.name ?? '') : '', text: schedule ? describe(schedule) : '', next_label: nextLabel(r) };
}

export function toNote(r: Row, plans: ReadonlyMap<string, Plan> = new Map()) {
  // `extra` (its files' words, for the phone's search) stays: the files go with their words.
  const { seq: _seq, extra: _extra, id, folder_id, title, html, text, tags, created_at, updated_at, deleted_at, revise, revise_next, ...rest } = r;
  const h = String(html ?? '');
  const refs = cardRefs(h);
  const linked = [...new Set([...linkedNoteIds(h), ...refs.notes])].filter((x) => x !== id);
  return {
    id,
    folder_id,
    title,
    html: h,
    text: typeof text === 'string' ? text.slice(0, MAX_SERVER_WORDS) : text,
    markdown: htmlToMarkdown(h),
    tags,
    links: { notes: linked, items: refs.items, tasks: refs.tasks, web: webLinks(h) },
    info: rest,
    revise: reviseOf(revise, plans),
    revise_next: typeof revise_next === 'string' ? revise_next : null,
    created_at,
    updated_at,
    deleted_at,
  };
}

/** A note's photo, PDF, voice note or file for the server: what it is and the words read from it. */
export function toFile(a: Attachment) {
  return {
    id: a.id,
    note_id: a.noteId,
    kind: a.kind,
    name: a.name,
    mime: a.mime,
    size: a.size,
    text: a.text.slice(0, MAX_SERVER_WORDS),
    read_state: a.readState,
    info: {
      ext: a.ext,
      width: a.width ?? null,
      height: a.height ?? null,
      duration: a.duration ?? null,
      pages: a.pages ?? null,
      highlights: (a.marks ?? []).map((m) => ({ page: m.page, text: m.text, note: m.note })),
    },
    created_at: a.createdAt,
  };
}

/** What says a file changed: its note, name, size, reading and highlights. */
export const fileStamp = (a: Attachment) =>
  [a.noteId, a.name, a.size, a.readState, a.text.length, (a.marks ?? []).map((m) => m.text.length + m.note.length).join(',')].join('|');

/** A saved plan for the server (with its schedule in words). */
export function toPlan(p: Plan) {
  return {
    id: p.id,
    name: p.name,
    plan: { gaps: p.gaps, after: p.after, every: p.every, is_default: p.isDefault, text: describe(p), created_at: p.createdAt, updated_at: p.updatedAt },
  };
}

export function toFolder(r: Row) {
  const { id, parent_id, name, kind, created_at, updated_at, deleted_at, ...rest } = r;
  return { id, parent_id, name, kind, info: rest, created_at, updated_at, deleted_at };
}
