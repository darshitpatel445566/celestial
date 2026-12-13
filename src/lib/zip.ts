/**
 * A small ZIP writer and reader for backups. Entries are stored as they are (photos, PDFs and
 * recordings are already compressed), and written and read in pieces, so a big file never sits
 * whole in memory. The reader takes stored (uncompressed) entries: the kind this writes.
 */

/** What a file handle offers (expo-file-system's FileHandle; an in-memory one in tests). */
export type Handle = {
  offset: number | null;
  size: number | null;
  readBytes(length: number): Promise<Uint8Array>;
  writeBytes(bytes: Uint8Array): Promise<void>;
  close(): void;
};

const CHUNK = 1 << 20;

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 as ZIP uses it; pass the last result to go on over the next piece. */
export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Names in our backups are plain ASCII; other characters become UTF-8. */
export function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    let c = ch.codePointAt(0) ?? 0;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      c = Math.min(c, 0x10ffff);
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return Uint8Array.from(out);
}

export function fromUtf8(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; ) {
    const x = b[i];
    let c: number;
    if (x < 0x80) {
      c = x;
      i += 1;
    } else if (x >= 0xf0) {
      c = ((x & 7) << 18) | ((b[i + 1] & 63) << 12) | ((b[i + 2] & 63) << 6) | (b[i + 3] & 63);
      i += 4;
    } else if (x >= 0xe0) {
      c = ((x & 15) << 12) | ((b[i + 1] & 63) << 6) | (b[i + 2] & 63);
      i += 3;
    } else {
      c = ((x & 31) << 6) | (b[i + 1] & 63);
      i += 2;
    }
    s += String.fromCodePoint(c);
  }
  return s;
}

function dosTime(d: Date) {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

class Bytes {
  private v: DataView;
  readonly b: Uint8Array;
  private at = 0;
  constructor(n: number) {
    this.b = new Uint8Array(n);
    this.v = new DataView(this.b.buffer);
  }
  u16(x: number) {
    this.v.setUint16(this.at, x, true);
    this.at += 2;
    return this;
  }
  u32(x: number) {
    this.v.setUint32(this.at, x >>> 0, true);
    this.at += 4;
    return this;
  }
  bytes(x: Uint8Array) {
    this.b.set(x, this.at);
    this.at += x.length;
    return this;
  }
}

const UTF8_NAMES = 0x0800;

type Written = { name: Uint8Array; crc: number; size: number; offset: number; time: number; date: number };

export class ZipWriter {
  private entries: Written[] = [];
  private stamp = dosTime(new Date());
  constructor(private out: Handle) {}

  private async local(name: Uint8Array, crc: number, size: number) {
    const h = new Bytes(30 + name.length)
      .u32(0x04034b50)
      .u16(20)
      .u16(UTF8_NAMES)
      .u16(0)
      .u16(this.stamp.time)
      .u16(this.stamp.date)
      .u32(crc)
      .u32(size)
      .u32(size)
      .u16(name.length)
      .u16(0)
      .bytes(name);
    await this.out.writeBytes(h.b);
  }

  async addBytes(path: string, data: Uint8Array): Promise<void> {
    const name = utf8(path);
    const offset = this.out.offset ?? 0;
    const crc = crc32(data);
    await this.local(name, crc, data.length);
    await this.out.writeBytes(data);
    this.entries.push({ name, crc, size: data.length, offset, ...this.stamp });
  }

  /** Copies from an open handle in pieces; the header's size and CRC are filled in after. */
  async addFrom(path: string, src: Handle): Promise<void> {
    const name = utf8(path);
    const offset = this.out.offset ?? 0;
    await this.local(name, 0, 0);
    let crc = 0;
    let size = 0;
    for (;;) {
      const piece = await src.readBytes(CHUNK);
      if (!piece.length) break;
      crc = crc32(piece, crc);
      size += piece.length;
      await this.out.writeBytes(piece);
    }
    const end = this.out.offset ?? offset + 30 + name.length + size;
    this.out.offset = offset + 14;
    await this.out.writeBytes(new Bytes(12).u32(crc).u32(size).u32(size).b);
    this.out.offset = end;
    this.entries.push({ name, crc, size, offset, ...this.stamp });
  }

  /** Writes the table of contents and closes the file. */
  async finish(): Promise<void> {
    const start = this.out.offset ?? 0;
    let length = 0;
    for (const e of this.entries) {
      const c = new Bytes(46 + e.name.length)
        .u32(0x02014b50)
        .u16(20)
        .u16(20)
        .u16(UTF8_NAMES)
        .u16(0)
        .u16(e.time)
        .u16(e.date)
        .u32(e.crc)
        .u32(e.size)
        .u32(e.size)
        .u16(e.name.length)
        .u16(0)
        .u16(0)
        .u16(0)
        .u16(0)
        .u32(0)
        .u32(e.offset)
        .bytes(e.name);
      await this.out.writeBytes(c.b);
      length += c.b.length;
    }
    const n = this.entries.length;
    await this.out.writeBytes(
      new Bytes(22).u32(0x06054b50).u16(0).u16(0).u16(n).u16(n).u32(length).u32(start).u16(0).b
    );
    this.out.close();
  }
}

export type ZipEntry = { name: string; size: number; method: number; headerAt: number };

export class NotAZip extends Error {}

/** The entries listed in a ZIP's table of contents. */
export async function readZip(h: Handle): Promise<ZipEntry[]> {
  const size = h.size ?? 0;
  if (size < 22) throw new NotAZip('Not a backup file');
  const tailLen = Math.min(size, 22 + 65535);
  h.offset = size - tailLen;
  const tail = await h.readBytes(tailLen);
  const tv = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new NotAZip('Not a backup file');
  const count = tv.getUint16(eocd + 10, true);
  const cdSize = tv.getUint32(eocd + 12, true);
  const cdAt = tv.getUint32(eocd + 16, true);
  h.offset = cdAt;
  const cd = await h.readBytes(cdSize);
  const v = new DataView(cd.buffer, cd.byteOffset, cd.byteLength);
  const out: ZipEntry[] = [];
  let p = 0;
  for (let i = 0; i < count && p + 46 <= cd.length; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const headerAt = v.getUint32(p + 42, true);
    const name = fromUtf8(cd.subarray(p + 46, p + 46 + nameLen));
    out.push({ name, size: csize, method, headerAt });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function dataStart(h: Handle, e: ZipEntry): Promise<number> {
  if (e.method !== 0) throw new NotAZip('This backup was zipped again by another app. Use the file Celestial made.');
  h.offset = e.headerAt;
  const head = await h.readBytes(30);
  const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
  if (v.getUint32(0, true) !== 0x04034b50) throw new NotAZip('The backup file is damaged');
  return e.headerAt + 30 + v.getUint16(26, true) + v.getUint16(28, true);
}

/** A small entry's bytes (the backup's text). */
export async function entryBytes(h: Handle, e: ZipEntry): Promise<Uint8Array> {
  h.offset = await dataStart(h, e);
  return h.readBytes(e.size);
}

/** Copies an entry into an open handle, in pieces. */
export async function copyEntry(h: Handle, e: ZipEntry, out: Handle): Promise<void> {
  let at = await dataStart(h, e);
  let left = e.size;
  while (left > 0) {
    h.offset = at;
    const piece = await h.readBytes(Math.min(CHUNK, left));
    if (!piece.length) throw new NotAZip('The backup file ends too soon');
    await out.writeBytes(piece);
    at += piece.length;
    left -= piece.length;
  }
}
