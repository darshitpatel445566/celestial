/**
 * PDFs going to and coming back from the PDF pages (the viewer and the tools page) travel as
 * base64 pieces: each piece is whole groups of 4 characters (3 bytes), so pieces decode on their
 * own and can be written one after another.
 */
import { File } from 'expo-file-system';

/** About 1.2 MB of PDF per piece (the pages use the same size coming back). */
const PIECE = 4 * 384 * 1024;

export async function pdfPieces(file: File): Promise<string[]> {
  const b64 = await file.base64();
  const out: string[] = [];
  for (let i = 0; i < b64.length; i += PIECE) out.push(b64.slice(i, i + PIECE));
  return out.length ? out : [''];
}

/** Bytes a base64 text decodes to. */
function bytesOf(b64: string): number {
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return (b64.length / 4) * 3 - pad;
}

/** Collects pieces coming back from a page (numbered; the first one starts afresh). */
export class Pieces {
  private parts: (string | undefined)[] = [];

  /** True once all `n` pieces are in. */
  add(i: number, n: number, b64: string): boolean {
    if (i === 0) this.parts = new Array<string | undefined>(n);
    if (this.parts.length !== n) return false;
    this.parts[i] = b64;
    return this.parts.every((p) => p !== undefined);
  }

  take(): string[] {
    const all = this.parts as string[];
    this.parts = [];
    return all;
  }
}

/**
 * Writes the pieces next to `target`, checks every byte arrived, then puts the new file in its
 * place (the old one stays if anything goes wrong). Returns the new size.
 */
export async function writeOver(target: File, pieces: string[]): Promise<number> {
  const expected = pieces.reduce((n, p) => n + bytesOf(p), 0);
  if (!expected) throw new Error('Nothing came back');
  const tmp = new File(`${target.uri}.new`);
  tmp.create({ overwrite: true });
  try {
    for (const p of pieces) await tmp.write(p, { encoding: 'base64', append: true });
    if (tmp.size !== expected) throw new Error(`The new file is incomplete (${tmp.size} of ${expected} bytes)`);
    await tmp.move(target, { overwrite: true });
  } catch (e) {
    try {
      if (tmp.exists) tmp.delete();
    } catch {
      // Left in the app's folder: the start-up sweep removes stray files.
    }
    throw e;
  }
  return target.size ?? expected;
}
