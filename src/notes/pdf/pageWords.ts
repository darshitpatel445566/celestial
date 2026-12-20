/**
 * A PDF's or photo's words for search, page by page: what the phone's reader read on a page's
 * picture, else the page's own words (a PDF from elsewhere has them for its pages that aren't
 * scanned). No app code in here, so it is tested on its own (tests/pageWords.test.ts).
 */
export function joinPages(read: readonly (string | null)[], own: readonly string[] | null = null): string {
  const n = Math.max(read.length, own?.length ?? 0);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const page = (read[i] ?? '').trim() || (own?.[i] ?? '').trim();
    if (page) out.push(page);
  }
  // A NUL can't be kept by the server's database (some PDFs have them in their words).
  return out.join('\n\n').replace(/\u0000/g, '');
}

/** A box as fractions of the picture: left, top, right, bottom. */
type Box = readonly [number, number, number, number];
type Line = { t: string; b: Box; w?: { t: string; b: Box }[] };

/** How much two boxes' heights overlap, as a share of the smaller height. */
function overlapY(a: Box, b: Box): number {
  const h = Math.min(a[3] - a[1], b[3] - b[1]);
  return h > 0 ? Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])) / h : 0;
}

/**
 * A picture's read lines as text in the order they sit on it: top to bottom, and pieces side by side
 * on one line, left to right (a chat's message and its time, a bill's item and its amount). The
 * reader gives them in blocks, which put a column of times or amounts after everything else.
 */
export function layoutLines(lines: readonly Line[]): string {
  const ls = lines.map((l) => ({ t: l.t.trim(), b: l.b })).filter((l) => l.t);
  ls.sort((a, b) => a.b[1] + a.b[3] - (b.b[1] + b.b[3]));
  const rows: (typeof ls)[] = [];
  for (const l of ls) {
    const row = rows[rows.length - 1];
    if (row && row.some((r) => overlapY(r.b, l.b) >= 0.5)) row.push(l);
    else rows.push([l]);
  }
  return rows.map((r) => r.sort((a, b) => a.b[0] - b.b[0]).map((l) => l.t).join(' · ')).join('\n');
}

/**
 * From the Hindi reader, which reads English too (with its own mistakes): only its Hindi words, so
 * nothing English comes twice. Words keep their place; a line without words is kept if it is Hindi.
 */
export function hindiOnly<L extends Line>(lines: readonly L[], isHindi: (t: string) => boolean): L[] {
  const out: L[] = [];
  for (const l of lines) {
    if (!isHindi(l.t)) continue;
    const words = l.w?.filter((w) => isHindi(w.t)) ?? null;
    if (!words) {
      out.push(l);
      continue;
    }
    if (!words.length) continue;
    const b = [
      Math.min(...words.map((w) => w.b[0])),
      Math.min(...words.map((w) => w.b[1])),
      Math.max(...words.map((w) => w.b[2])),
      Math.max(...words.map((w) => w.b[3])),
    ] as unknown as L['b'];
    out.push({ ...l, t: words.map((w) => w.t).join(' '), b, w: words });
  }
  return out;
}
