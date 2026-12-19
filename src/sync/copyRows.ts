/**
 * The server copy's rows, made from the phone's own (plain TypeScript, no React Native: tests make
 * a copy the way the phone does and check that the server takes it).
 */
import { cardRefs, linkedNoteIds } from '../notes/links';
import { linkBoxUrls } from '../notes/linkMeta';
import { decodeEntities, htmlToMarkdown } from '../notes/markdown';

/** A short fingerprint of a string (to see whether a list changed). */
export function hash(s: string): string {
  let a = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return `${a.toString(16)}:${s.length}`;
}

export type Row = Record<string, unknown>;
/** What says a note changed: its time, place, pins, tags and size. */
export type Stamp = { id: string; folder_id: string; updated_at: number; deleted_at: number | null; pin_folder: number; pin_home: number; tags: string; len: number };
export const stampOf = (r: Stamp) => [r.updated_at, r.deleted_at ?? '', r.folder_id, r.pin_folder, r.pin_home, r.tags, r.len].join('|');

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

export function toNote(r: Row) {
  const { seq: _seq, id, folder_id, title, html, text, tags, created_at, updated_at, deleted_at, ...rest } = r;
  const h = String(html ?? '');
  const refs = cardRefs(h);
  const linked = [...new Set([...linkedNoteIds(h), ...refs.notes])].filter((x) => x !== id);
  return {
    id,
    folder_id,
    title,
    html: h,
    text,
    markdown: htmlToMarkdown(h),
    tags,
    links: { notes: linked, items: refs.items, tasks: refs.tasks, web: webLinks(h) },
    info: rest,
    created_at,
    updated_at,
    deleted_at,
  };
}

export function toFolder(r: Row) {
  const { id, parent_id, name, kind, created_at, updated_at, deleted_at, ...rest } = r;
  return { id, parent_id, name, kind, info: rest, created_at, updated_at, deleted_at };
}
