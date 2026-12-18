import { appStorage } from '../lib/storage';
import { partKey, templateParts, type PartUse } from './templates';

const KEY = 'notes.templateUse';
/** Each part (and whole template) put in at the cursor, for "Most used" in the part sheet. */
const PART_KEY = 'notes.templatePartUse';

type Use = Record<string, { n: number; at: number }>;

function read(key: string): Use {
  try {
    const raw = appStorage.getItem(key);
    const v = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === 'object' ? (v as Use) : {};
  } catch {
    return {};
  }
}

function bump(key: string, id: string) {
  const use = read(key);
  use[id] = { n: (use[id]?.n ?? 0) + 1, at: Date.now() };
  appStorage.setItem(key, JSON.stringify(use));
}

/** A template was used to start a note. */
export function noteTemplateUse(id: string) {
  bump(KEY, id);
}

/** A template's part (index; -1: all of it) was put in at the cursor; it counts for the template too. */
export function notePartUse(t: { id: string; html: string }, part: number) {
  bump(KEY, t.id);
  const title = part < 0 ? '' : templateParts(t.html)[part]?.title;
  if (title !== undefined) bump(PART_KEY, partKey(t.id, title));
}

/** How often each part was put in. */
export function partUse(): PartUse {
  return read(PART_KEY);
}

/** Most used first (then the one used last), the rest A to Z. */
export function byUse<T extends { id: string; title: string }>(list: T[]): T[] {
  const use = read(KEY);
  return [...list].sort(
    (a, b) =>
      (use[b.id]?.n ?? 0) - (use[a.id]?.n ?? 0) ||
      (use[b.id]?.at ?? 0) - (use[a.id]?.at ?? 0) ||
      a.title.localeCompare(b.title)
  );
}
