/**
 * Links between notes, read from the notes' HTML (no phone parts, so they can be tested on their
 * own): a note's parts (its top-level headings, with their link ids), giving a part a link id, the
 * notes a note links to, and the line a link sits in (for "Linked from").
 *
 * A link is a chip `<span data-note-link="<note id>" data-section="<link id>">words</span>`; a part's
 * heading carries its link id as `data-sid` (the note's page gives every heading one).
 */
import { plainText, topBlockSpans } from './templates';

/** A part of a note: a top-level heading. `index` counts every top-level heading, from 0. */
export type NoteSection = { index: number; title: string; level: number; sid: string | null };

const HEADING = /^<h([1-3])\b([^>]*)>([\s\S]*)<\/h\1>$/i;

/** A new link id for a part (the page makes its own the same way). */
export const newSectionId = () => `s${Math.random().toString(36).slice(2, 10)}`;

/**
 * A note's parts, in order: its top-level headings with words in them. A voice note's text heading
 * ("Text from voice note") isn't one.
 */
export function sectionsOf(html: string): NoteSection[] {
  const out: NoteSection[] = [];
  let index = 0;
  for (const { start, end } of topBlockSpans(html)) {
    const m = HEADING.exec(html.slice(start, end).trim());
    if (!m) continue;
    const at = index++;
    const attrs = m[2];
    if (/\sdata-of="/.test(attrs)) continue;
    const title = plainText(m[3]);
    if (!title) continue;
    out.push({ index: at, title, level: Number(m[1]), sid: /\sdata-sid="([^"]+)"/.exec(attrs)?.[1] ?? null });
  }
  return out;
}

/** The HTML with the `index`-th top-level heading given link id `sid` (unchanged if it has one). */
export function withSectionId(html: string, index: number, sid: string): string {
  let n = 0;
  for (const { start, end } of topBlockSpans(html)) {
    const m = /^<h([1-3])\b([^>]*)>/i.exec(html.slice(start, end));
    if (!m) continue;
    if (n++ !== index) continue;
    if (/\sdata-sid="/.test(m[2])) return html;
    const at = start + 3; // after "<h2"
    return `${html.slice(0, at)} data-sid="${sid}"${html.slice(at)}`;
  }
  return html;
}

/** The notes a note links to (each once, in order). */
export function linkedNoteIds(html: string): string[] {
  const ids: string[] = [];
  for (const m of html.matchAll(/\sdata-note-link="([^"]+)"/g)) if (!ids.includes(m[1])) ids.push(m[1]);
  return ids;
}

/** Lines that can hold words: where a link's line starts. */
const LINE_OPEN = /<(p|h[1-6]|li|td|th)\b[^>]*>/gi;

/**
 * The words of the line where a note first links to `id` (the link's own words included), cut to
 * about `max` letters around the link: what "Linked from" shows under the note's name.
 */
export function linkContext(html: string, id: string, max = 90): string {
  const at = html.indexOf(`data-note-link="${id}"`);
  if (at < 0) return '';
  let start = 0;
  let tag = 'p';
  LINE_OPEN.lastIndex = 0;
  for (let m = LINE_OPEN.exec(html); m && m.index < at; m = LINE_OPEN.exec(html)) {
    start = m.index + m[0].length;
    tag = m[1].toLowerCase();
  }
  const close = html.toLowerCase().indexOf(`</${tag}>`, at);
  const inner = html.slice(start, close < 0 ? html.length : close);
  const line = plainText(inner);
  if (line.length <= max) return line;
  // Long: the stretch around the link's own words.
  const span = /<span\b[^>]*data-note-link="[^"]*"[^>]*>([\s\S]*?)<\/span>/.exec(html.slice(html.lastIndexOf('<span', at)));
  const words = span ? plainText(span[1]) : '';
  const where = words ? line.indexOf(words) : 0;
  const from = Math.max(0, Math.min(where - 30, line.length - max));
  const cut = line.slice(from, from + max).trim();
  return `${from > 0 ? '…' : ''}${cut}${from + max < line.length ? '…' : ''}`;
}

/** A note's name for lists and links: its title, else its first line. */
export function noteName(n: { title: string; text: string }): string {
  return (
    n.title.trim() ||
    n.text
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ||
    'Untitled note'
  );
}
