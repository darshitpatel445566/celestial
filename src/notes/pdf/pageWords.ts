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
