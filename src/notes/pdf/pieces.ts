/**
 * PDFs going to and coming back from the PDF pages travel as base64 pieces (whole groups of 4
 * characters, so each piece decodes on its own). This part has no app code in it, so it is tested
 * on its own (tests/pieces.test.ts).
 */

/** Bytes a base64 text decodes to. */
export function bytesOf(b64: string): number {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return (b64.length / 4) * 3 - pad;
}

/**
 * Collects pieces coming back from a page (numbered; the first one starts afresh). Counts what
 * came in: `every()` skips the empty slots of `new Array(n)`, which once made one piece of three
 * look like all of them.
 */
export class Pieces {
  private parts: (string | undefined)[] = [];
  private got = 0;

  /** True once all `n` pieces are in. */
  add(i: number, n: number, b64: unknown): boolean {
    if (i === 0) {
      this.parts = Array.from({ length: n }, () => undefined);
      this.got = 0;
    }
    if (this.parts.length !== n || !Number.isInteger(i) || i < 0 || i >= n || typeof b64 !== 'string') return false;
    if (this.parts[i] === undefined) this.got += 1;
    this.parts[i] = b64;
    return this.got === n;
  }

  take(): string[] {
    const all = this.parts as string[];
    this.parts = [];
    this.got = 0;
    return all;
  }
}

/** Throws unless every piece is there; returns the bytes they make together. */
export function checkedBytes(pieces: readonly unknown[]): number {
  let total = 0;
  // A plain loop: it sees empty slots too.
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (typeof p !== 'string') throw new Error(`Piece ${i + 1} of ${pieces.length} didn’t arrive`);
    total += bytesOf(p);
  }
  return total;
}
