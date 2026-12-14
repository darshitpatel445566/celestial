/** Talking to the app, and moving PDFs as base64 pieces (the bridge carries strings only). */

type RNWindow = {
  ReactNativeWebView?: { postMessage(m: string): void };
  __msgs?: unknown[];
};

export function post(message: object) {
  const w = window as unknown as RNWindow;
  const text = JSON.stringify(message);
  if (w.ReactNativeWebView) w.ReactNativeWebView.postMessage(text);
  else if (window.parent && window.parent !== window) window.parent.postMessage(text, '*');
  // Tests read what the page said from here.
  w.__msgs?.push(message);
}

/** base64 → bytes */
export function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** bytes → base64, a slice at a time (String.fromCharCode can't take millions of arguments). */
export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + step)));
  }
  return btoa(bin);
}

/** Pieces of about 1.5 MB of base64 (a multiple of 3 bytes each, so each piece decodes alone). */
export const PIECE_BYTES = 3 * 384 * 1024;

export function pieces(bytes: Uint8Array): string[] {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += PIECE_BYTES) out.push(toBase64(bytes.subarray(i, i + PIECE_BYTES)));
  return out.length ? out : [''];
}

/** Collects pieces until the last one arrives. */
export class Assembler {
  private parts: Uint8Array[] = [];
  private got = 0;
  add(i: number, n: number, b64: string): Uint8Array | null {
    if (i === 0) {
      this.parts = new Array(n);
      this.got = 0;
    }
    this.parts[i] = fromBase64(b64);
    this.got += 1;
    if (this.got < n) return null;
    const size = this.parts.reduce((s, p) => s + p.length, 0);
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of this.parts) {
      all.set(p, at);
      at += p.length;
    }
    this.parts = [];
    return all;
  }
}
