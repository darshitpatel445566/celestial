/**
 * Templates: ordinary notes kept in the Templates folder. A new note can start from one (its title
 * and text), and a note's + puts a template's part (a heading and what is under it) or all of it at
 * the caret. {date}, {time} and {day} are filled in when a template is used.
 *
 * Plain functions over the notes' HTML (no phone parts), so they can be tested on their own.
 */
import { fmtTime, MONTHS_LONG, WEEKDAYS_LONG } from '../lib/format';

export type Starter = { id: string; title: string; html: string; text: string; checks: number };

const task = '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>';
const bullet = '<ul><li><p></p></li></ul>';

/** Made once, with the Templates folder; after that they are notes like any other, to change or delete. */
export const STARTERS: Starter[] = [
  {
    id: 'tpl-meeting',
    title: 'Meeting – {date}',
    html: `<p>With: </p><h2>Agenda</h2>${bullet}<h2>Notes</h2><p></p><h2>Decisions</h2>${bullet}<h2>Actions</h2>${task}`,
    text: 'With:\nAgenda\nNotes\nDecisions\nActions',
    checks: 1,
  },
  {
    id: 'tpl-call',
    title: 'Call – {date}, {time}',
    html: `<p>With: </p><p>About: </p><h2>What was said</h2>${bullet}<h2>Rates and quantities</h2><p></p><h2>Follow-up</h2>${task}`,
    text: 'With:\nAbout:\nWhat was said\nRates and quantities\nFollow-up',
    checks: 1,
  },
  {
    id: 'tpl-daily',
    title: 'Daily review – {day}, {date}',
    html: `<h2>Done today</h2>${task}<h2>What went well</h2><p></p><h2>What to change</h2><p></p><h2>Tomorrow</h2>${task}`,
    text: 'Done today\nWhat went well\nWhat to change\nTomorrow',
    checks: 2,
  },
  {
    id: 'tpl-book',
    title: 'Book: ',
    html: `<p>Author: </p><p>Started: {date}</p><h2>Big ideas</h2>${bullet}<h2>Quotes</h2><p></p><h2>My thoughts</h2><p></p><h2>To try</h2>${task}`,
    text: 'Author:\nStarted: {date}\nBig ideas\nQuotes\nMy thoughts\nTo try',
    checks: 1,
  },
];

/** A template's short name (its title without the placeholders): "Meeting", "Call", "Daily review", "Book". */
export function templateName(t: { title: string; text: string }): string {
  const bare = t.title
    .replace(/\{(date|time|day)\}/gi, '')
    .replace(/[\s,:;|·–—-]+$/u, '')
    .replace(/^[\s,:;|·–—-]+/u, '')
    .trim();
  return bare || t.text.split('\n').map((l) => l.trim()).find(Boolean) || 'Untitled template';
}

/** {date} → "14 December 2026", {time} → "10:07 PM", {day} → "Monday" (the words as they are when used). */
export function fillWords(s: string, now: Date): string {
  const date = `${now.getDate()} ${MONTHS_LONG[now.getMonth()]} ${now.getFullYear()}`;
  const time = fmtTime(now.getHours() * 60 + now.getMinutes());
  const day = WEEKDAYS_LONG[now.getDay()];
  return s.replace(/\{(date|time|day)\}/gi, (_m, k: string) => {
    const key = k.toLowerCase();
    return key === 'date' ? date : key === 'time' ? time : day;
  });
}

// ── The note's HTML, block by block ─────────────────────────────────────────

const VOID = /^(br|img|hr|input|col|wbr|source|meta|link|area|base|embed|track)$/i;

/** Where each top-level block of a note's HTML starts and ends. */
export function topBlockSpans(html: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) break;
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    // The tag's end, past any > inside a quoted attribute.
    let j = lt + 1;
    let quote: string | null = null;
    for (; j < html.length; j++) {
      const c = html[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '>') break;
    }
    const tag = html.slice(lt, j + 1);
    const m = /^<(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)/.exec(tag);
    if (m) {
      const closing = m[1] === '/';
      const selfClosing = VOID.test(m[2]) || /\/\s*>$/.test(tag);
      if (closing) {
        depth = Math.max(0, depth - 1);
        if (depth === 0) out.push({ start, end: j + 1 });
      } else if (selfClosing) {
        if (depth === 0) out.push({ start: lt, end: j + 1 });
      } else {
        if (depth === 0) start = lt;
        depth += 1;
      }
    }
    i = j + 1;
  }
  return out;
}

/** The top-level blocks of a note's HTML, each as its own HTML. */
export function topBlocks(html: string): string[] {
  return topBlockSpans(html).map(({ start, end }) => html.slice(start, end));
}

const headingOf = (block: string): { level: number; text: string } | null => {
  const m = /^<h([1-3])\b[^>]*>([\s\S]*)<\/h\1>$/i.exec(block.trim());
  if (!m) return null;
  return { level: Number(m[1]), text: plainText(m[2]) };
};

/** HTML's words as plain text (tags dropped, the usual entities read). */
export function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export type TemplatePart = { title: string; level: number; html: string };

/**
 * A template's parts: each heading at the top level with what is under it (down to the next
 * heading of the same size or bigger).
 */
export function templateParts(html: string): TemplatePart[] {
  const blocks = topBlocks(html);
  const heads = blocks.map(headingOf);
  const out: TemplatePart[] = [];
  heads.forEach((h, i) => {
    if (!h || !h.text) return;
    let j = i + 1;
    while (j < blocks.length && !(heads[j] && (heads[j] as { level: number }).level <= h.level)) j++;
    out.push({ title: h.text, level: h.level, html: blocks.slice(i, j).join('') });
  });
  return out;
}

/** A new highlight id for each one in the HTML, so a part put in twice doesn't share them. */
function freshHighlightIds(html: string): string {
  const seen = new Map<string, string>();
  let n = 0;
  const stamp = Date.now().toString(36);
  return html.replace(/data-hl="([^"]*)"/g, (_m, id: string) => {
    if (!seen.has(id)) seen.set(id, `h${stamp}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`);
    return `data-hl="${seen.get(id)}"`;
  });
}

/**
 * A template's HTML ready to become a note's own: without its files (photos, scans and voice notes
 * belong to the template note), without the marks that tie lines to them or its headings' link ids,
 * every checkbox unticked, its highlights given new ids.
 */
export function forNewNote(html: string): string {
  const kept = topBlocks(html)
    .filter((b) => !/^<div\b[^>]*\bdata-att=/i.test(b))
    .join('');
  return freshHighlightIds(
    kept
      .replace(/<div\b[^>]*\bdata-att="[^"]*"[^>]*>\s*<\/div>/gi, '')
      .replace(/\sdata-of="[^"]*"/g, '')
      // A part's link id belongs to the note it was in; the new note gives its headings their own.
      .replace(/\sdata-sid="[^"]*"/g, '')
      .replace(/data-checked="true"/g, 'data-checked="false"')
  );
}

/** A template used now: placeholders filled in, ready to become a note's own. */
export function fillTemplate(t: { title: string; html: string }, now: Date): { title: string; html: string } {
  return { title: fillWords(t.title, now), html: forNewNote(fillWords(t.html, now)) };
}

/** A part of a template (or all of it: index -1) used now. */
export function fillPart(html: string, index: number, now: Date): string {
  const part = index < 0 ? html : (templateParts(html)[index]?.html ?? '');
  return forNewNote(fillWords(part, now));
}

// ── Finding and ranking templates in the sheets ─────────────────────────────

type Tpl = { id: string; title: string; text: string; html: string };

/** A template shown in a sheet: which of its parts to list (with their index in the template). */
export type TemplateMatch<T extends Tpl> = { t: T; parts: { part: TemplatePart; index: number }[] };

/**
 * The templates a search finds, in the order given: a template whose name has the words, with all
 * its parts; else one with parts whose names have them, with just those parts. No words: all.
 */
export function matchTemplates<T extends Tpl>(list: T[], query: string): TemplateMatch<T>[] {
  const q = query.trim().toLowerCase();
  const out: TemplateMatch<T>[] = [];
  for (const t of list) {
    const parts = templateParts(t.html).map((part, index) => ({ part, index }));
    if (!q || templateName(t).toLowerCase().includes(q)) {
      out.push({ t, parts });
      continue;
    }
    const some = parts.filter((p) => p.part.title.toLowerCase().includes(q));
    if (some.length) out.push({ t, parts: some });
  }
  return out;
}

/** How often each part was put in: key `partKey(id, title)`; the whole template is title ''. */
export type PartUse = Record<string, { n: number; at: number }>;

export const partKey = (templateId: string, partTitle: string) => `${templateId}::${partTitle}`;

/** One of the most used: a template's part (index ≥ 0) or all of it (-1). */
export type UsedPart<T extends Tpl> = { t: T; index: number; title: string };

/**
 * The parts (and whole templates) used most, most first, then the one used last; only those that
 * still exist, at most `limit`.
 */
export function mostUsedParts<T extends Tpl>(list: T[], use: PartUse, limit = 4): UsedPart<T>[] {
  const found: (UsedPart<T> & { n: number; at: number })[] = [];
  for (const t of list) {
    const whole = use[partKey(t.id, '')];
    if (whole?.n) found.push({ t, index: -1, title: '', n: whole.n, at: whole.at });
    const seen = new Set<string>();
    templateParts(t.html).forEach((p, index) => {
      // Two parts with the same name share a count: the first one stands for both.
      if (seen.has(p.title)) return;
      seen.add(p.title);
      const u = use[partKey(t.id, p.title)];
      if (u?.n) found.push({ t, index, title: p.title, n: u.n, at: u.at });
    });
  }
  return found
    .sort((a, b) => b.n - a.n || b.at - a.at)
    .slice(0, limit)
    .map(({ t, index, title }) => ({ t, index, title }));
}
