/**
 * Read aloud, the parts that need no phone: what gets said, in which pieces, at which speed.
 *
 * A note's lines are read one sentence at a time (the phone's speech engine has a length limit, and
 * a sentence is what gets highlighted). Each piece is read in Hindi when it has Hindi letters, else
 * in Indian English (which also suits Hinglish). Web addresses are said as the site's name and runs
 * of spaces as one, so every spoken character keeps a note of where it came from in the line: the
 * highlight lands on the right words.
 */
import { hasDevanagari } from './roman';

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

export type Piece = {
  /** Which line (block) it comes from */
  block: number;
  /** What is said */
  text: string;
  hindi: boolean;
  /** For each spoken character, where it starts and ends in its line */
  from: number[];
  to: number[];
};

type Spoken = { text: string; from: number[]; to: number[] };

const URL = /\bhttps?:\/\/(?:www\.)?([^\s/?#]+)[^\s]*/gi;
const SPACE = /\s/;

/** A line as it is said, with each character's place in the line. */
function spoken(line: string): Spoken {
  let text = '';
  const from: number[] = [];
  const to: number[] = [];
  const say = (ch: string, a: number, b: number) => {
    text += ch;
    from.push(a);
    to.push(b);
  };
  let i = 0;
  const plain = (end: number) => {
    while (i < end) {
      if (SPACE.test(line[i])) {
        let j = i;
        while (j < end && SPACE.test(line[j])) j++;
        say(' ', i, j);
        i = j;
      } else {
        say(line[i], i, i + 1);
        i++;
      }
    }
  };
  for (const m of line.matchAll(URL)) {
    const at = m.index ?? 0;
    plain(at);
    // "https://www.example.com/a/b" is said "example.com"; all of it lights up meanwhile.
    const site = m[1];
    for (let k = 0; k < site.length; k++) say(site[k], at, at + m[0].length);
    i = at + m[0].length;
  }
  plain(line.length);
  let a = 0;
  let b = text.length;
  while (a < b && text[a] === ' ') a++;
  while (b > a && text[b - 1] === ' ') b--;
  return { text: text.slice(a, b), from: from.slice(a, b), to: to.slice(a, b) };
}

/** Where sentences end: . ! ? … or । (with any closing quote or bracket), then a space. */
const SENTENCE_END = /[.!?…।]+["'”’)\]]*\s+/g;

/** The sentences of a spoken line, as [start, end) ranges; a sentence over `max` is cut at a space. */
function sentences(text: string, max: number): [number, number][] {
  const out: [number, number][] = [];
  const add = (a: number, b: number) => {
    while (b > a && text[b - 1] === ' ') b--;
    while (b - a > max) {
      let cut = text.lastIndexOf(' ', a + max);
      if (cut <= a) cut = a + max;
      out.push([a, cut]);
      a = cut;
      while (a < b && text[a] === ' ') a++;
    }
    if (b > a) out.push([a, b]);
  };
  let start = 0;
  for (const m of text.matchAll(SENTENCE_END)) {
    const end = (m.index ?? 0) + m[0].length;
    add(start, end);
    start = end;
  }
  add(start, text.length);
  return out;
}

/** The lines to read as pieces to say: a sentence each, empty lines left out. */
export function piecesOf(blocks: string[], max = MAX_CHUNK): Piece[] {
  const out: Piece[] = [];
  blocks.forEach((line, block) => {
    const s = spoken(line);
    for (const [a, b] of sentences(s.text, max)) {
      const text = s.text.slice(a, b);
      out.push({ block, text, hindi: hasDevanagari(text), from: s.from.slice(a, b), to: s.to.slice(a, b) });
    }
  });
  return out;
}

/** Where spoken characters [start, end) of a piece are in its line. */
export function lineRange(piece: Piece, start: number, end: number): [number, number] {
  const last = piece.text.length - 1;
  const a = Math.min(Math.max(start, 0), last);
  const b = Math.min(Math.max(end - 1, a), last);
  return [piece.from[a], piece.to[b]];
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
