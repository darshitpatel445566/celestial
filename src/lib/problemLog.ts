/**
 * Pure helpers for the on-phone problem log. No native imports, so tests run in Node.
 * The log keeps the newest problems first and folds repeats into a count.
 */

export type Problem = {
  id: string;
  /** First time this problem was seen (ms) */
  first: number;
  /** Last time it was seen (ms) */
  at: number;
  /** What the app was doing, in plain words */
  where: string;
  message: string;
  stack?: string;
  /** The app closed because of it */
  fatal: boolean;
  count: number;
};

export const MAX_PROBLEMS = 30;
const MAX_MESSAGE = 1000;
const MAX_STACK = 3000;

export function describeError(err: unknown): { message: string; stack?: string } {
  if (err instanceof Error) {
    const prefix = err.name && err.name !== 'Error' ? `${err.name}: ` : '';
    return {
      message: (prefix + (err.message || 'No message')).slice(0, MAX_MESSAGE),
      stack: err.stack ? err.stack.slice(0, MAX_STACK) : undefined,
    };
  }
  if (typeof err === 'string') return { message: err.slice(0, MAX_MESSAGE) || 'No message' };
  try {
    const json = JSON.stringify(err);
    if (json && json !== '{}') return { message: json.slice(0, MAX_MESSAGE) };
  } catch {
    // fall through
  }
  return { message: String(err).slice(0, MAX_MESSAGE) };
}

/** Adds a problem (newest first). The same problem seen again moves to the top with a higher count. */
export function addProblem(list: Problem[], where: string, err: unknown, fatal: boolean, now: number): Problem[] {
  const { message, stack } = describeError(err);
  const same = list.find((p) => p.where === where && p.message === message);
  if (same) {
    const updated: Problem = {
      ...same,
      at: now,
      count: same.count + 1,
      fatal: same.fatal || fatal,
      stack: stack ?? same.stack,
    };
    return [updated, ...list.filter((p) => p !== same)];
  }
  const entry: Problem = {
    id: now.toString(36) + Math.random().toString(36).slice(2, 6),
    first: now,
    at: now,
    where,
    message,
    stack,
    fatal,
    count: 1,
  };
  return [entry, ...list].slice(0, MAX_PROBLEMS);
}

/** Reads a stored log, dropping anything that doesn't look like a problem. */
export function parseProblems(raw: string | null | undefined): Problem[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const out: Problem[] = [];
    for (const p of value) {
      if (!p || typeof p !== 'object') continue;
      const r = p as Record<string, unknown>;
      if (typeof r.where !== 'string' || typeof r.message !== 'string' || typeof r.at !== 'number') continue;
      out.push({
        id: typeof r.id === 'string' ? r.id : String(r.at),
        first: typeof r.first === 'number' ? r.first : r.at,
        at: r.at,
        where: r.where,
        message: r.message,
        stack: typeof r.stack === 'string' ? r.stack : undefined,
        fatal: r.fatal === true,
        count: typeof r.count === 'number' && r.count > 0 ? r.count : 1,
      });
    }
    return out.slice(0, MAX_PROBLEMS);
  } catch {
    return [];
  }
}

export type ReportContext = {
  /** e.g. "Celestial 1.0.0 · build 484311a · Update 7" */
  app: string;
  /** e.g. "Nothing A001 · Android 16 (API 36)" */
  phone: string;
  now: number;
};

/** Plain-text report to paste into a chat. */
export function formatReport(list: Problem[], ctx: ReportContext, fmt: (ms: number) => string): string {
  const lines = ['Celestial problem report', ctx.app, ctx.phone, `Made ${fmt(ctx.now)}`, ''];
  if (list.length === 0) lines.push('No problems recorded.');
  list.forEach((p, i) => {
    const repeats = p.count > 1 ? ` (${p.count} times, first ${fmt(p.first)})` : '';
    lines.push(`${i + 1}. ${fmt(p.at)} · ${p.where}${repeats}${p.fatal ? ' · app closed' : ''}`);
    lines.push(`   ${p.message}`);
    if (p.stack) {
      for (const l of p.stack.split('\n').slice(0, 12)) {
        const t = l.trim();
        if (t) lines.push(`     ${t}`);
      }
    }
    lines.push('');
  });
  return lines.join('\n').trimEnd();
}
