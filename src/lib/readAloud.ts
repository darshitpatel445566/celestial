/**
 * Read aloud, the parts that need no phone: what gets said, in which pieces, at which speed.
 * The phone's text-to-speech reads one piece at a time (it has a length limit), and each piece is
 * read in Hindi when it has Hindi letters, else in Indian English (which also suits Hinglish).
 */
import { hasDevanagari } from './roman';

export type Chunk = { text: string; hindi: boolean };

/** Android's speech engine refuses longer pieces (its limit is 4000 characters). */
export const MAX_CHUNK = 3000;

export const RATES = [0.75, 1, 1.25, 1.5, 2] as const;

/** The speed after this one: 1 → 1.25 → 1.5 → 2 → 0.75 → 1. */
export function nextRate(rate: number): number {
  const i = RATES.findIndex((r) => r === rate);
  return RATES[(i + 1) % RATES.length] ?? 1;
}

export function rateLabel(rate: number): string {
  return `${rate}×`;
}

/** A web address is read as its site's name: "https://www.example.com/a/b" → "example.com". */
function speakable(line: string): string {
  return line
    .replace(/\b(?:https?:\/\/)(?:www\.)?([^\s/?#]+)[^\s]*/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits a long line after a sentence where it can, else at a space. */
function splitLong(line: string, max: number): string[] {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > max) {
    const slice = rest.slice(0, max);
    let cut = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('? '), slice.lastIndexOf('! '), slice.lastIndexOf('। '));
    if (cut < max / 2) cut = slice.lastIndexOf(' ');
    if (cut <= 0) cut = max - 1;
    parts.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** The note's text (one block per line) as pieces to read, empty lines left out. */
export function chunksOf(text: string, max = MAX_CHUNK): Chunk[] {
  const out: Chunk[] = [];
  for (const raw of text.split('\n')) {
    const line = speakable(raw);
    if (!line) continue;
    for (const part of splitLong(line, max)) out.push({ text: part, hindi: hasDevanagari(part) });
  }
  return out;
}

export type VoiceInfo = { identifier: string; language: string };

/**
 * The phone's voice for a language ("en-IN", "hi-IN"): one that works without internet when there
 * is one (Google's offline voices are named "…-local"), else any.
 */
export function pickVoice(voices: VoiceInfo[], lang: string): string | undefined {
  const want = lang.toLowerCase();
  const same = voices.filter((v) => v.language.toLowerCase().replace('_', '-') === want);
  const local = same.find((v) => /local/i.test(v.identifier));
  const offline = same.find((v) => !/network/i.test(v.identifier));
  return (local ?? offline ?? same[0])?.identifier;
}
