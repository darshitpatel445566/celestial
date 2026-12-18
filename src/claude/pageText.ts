/**
 * The words of a page Claude pushed: for search (they are kept with the page's file) and for the
 * line under its title in lists. Plain functions, so they can be tested on their own.
 */

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  bull: '•',
  times: '×',
  rarr: '→',
  larr: '←',
  copy: '©',
  deg: '°',
  rupee: '₹',
};

function entity(whole: string, name: string): string {
  if (name[0] === '#') {
    const n = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
  }
  return NAMED[name.toLowerCase()] ?? whole;
}

/** A page's readable words, one line per block (no head, scripts, styles or tags), at most `max` characters. */
export function pageWords(html: string, max = 100_000): string {
  return html
    .replace(/<head\b[\s\S]*?<\/head\s*>/gi, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|hr)\b[^>]*>|<\/(p|div|li|h[1-6]|tr|section|article|header|footer|blockquote|pre|dt|dd|summary|details|figcaption)\s*>/gi, '\n')
    .replace(/<\/?(td|th)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+[0-9]*);/gi, entity)
    .split('\n')
    .map((l) => l.replace(/[\s\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, max);
}

/** The line under a page's title: its first words, on one line. */
export function pagePreview(words: string, max = 240): string {
  const line = words.replace(/\n+/g, ' · ');
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
