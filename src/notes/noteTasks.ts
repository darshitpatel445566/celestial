/**
 * A note's checklist items, read from its HTML (TipTap: `<li data-type="taskItem" data-checked>`,
 * attributes in any order, lists inside items allowed). Plain functions, tested on their own.
 */

export type NoteTask = { index: number; text: string; checked: boolean };

/** How a task note starts: one empty checklist line under the title. */
export const TASK_START = '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>';

const ITEM = /<li\b([^>]*)>/gi;
const isTask = (attrs: string) => /\bdata-type="taskItem"/.test(attrs);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };

function words(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z0-9]+);/gi, (m, e: string) => {
      if (ENTITIES[e.toLowerCase()]) return ENTITIES[e.toLowerCase()];
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
      }
      return m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** Every checklist item, in order, with its own words (not those of items inside it). */
export function noteTasks(html: string): NoteTask[] {
  const out: NoteTask[] = [];
  for (const m of html.matchAll(ITEM)) {
    if (!isTask(m[1])) continue;
    const rest = html.slice((m.index ?? 0) + m[0].length);
    const stop = rest.search(/<li\b|<\/li>|<ul\b|<ol\b/i);
    out.push({ index: out.length, text: words(stop < 0 ? rest : rest.slice(0, stop)), checked: /\bdata-checked="true"/.test(m[1]) });
  }
  return out;
}

/** The HTML with checklist item `index` ticked or not. */
export function setNoteTask(html: string, index: number, checked: boolean): string {
  let i = -1;
  return html.replace(ITEM, (whole, attrs: string) => {
    if (!isTask(attrs) || ++i !== index) return whole;
    const next = /\bdata-checked="(true|false)"/.test(attrs)
      ? attrs.replace(/\bdata-checked="(true|false)"/, `data-checked="${checked}"`)
      : `${attrs} data-checked="${checked}"`;
    return `<li${next}>`;
  });
}
