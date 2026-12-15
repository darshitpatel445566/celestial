import { appStorage } from '../lib/storage';

const KEY = 'notes.templateUse';

type Use = Record<string, { n: number; at: number }>;

function read(): Use {
  try {
    const raw = appStorage.getItem(KEY);
    const v = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : null;
    return v && typeof v === 'object' ? (v as Use) : {};
  } catch {
    return {};
  }
}

/** A template was used (to start a note or put a part in). */
export function noteTemplateUse(id: string) {
  const use = read();
  use[id] = { n: (use[id]?.n ?? 0) + 1, at: Date.now() };
  appStorage.setItem(KEY, JSON.stringify(use));
}

/** Most used first (then the one used last), the rest A to Z. */
export function byUse<T extends { id: string; title: string }>(list: T[]): T[] {
  const use = read();
  return [...list].sort(
    (a, b) =>
      (use[b.id]?.n ?? 0) - (use[a.id]?.n ?? 0) ||
      (use[b.id]?.at ?? 0) - (use[a.id]?.at ?? 0) ||
      a.title.localeCompare(b.title)
  );
}
