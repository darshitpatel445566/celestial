// Run: npx tsx tests/zip.test.ts
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { copyEntry, crc32, entryBytes, fromUtf8, NotAZip, readZip, utf8, ZipWriter, type Handle } from '../src/lib/zip';

/** A file handle over memory (grows on write, like a file). */
class Mem implements Handle {
  buf = new Uint8Array(0);
  offset: number | null = 0;
  get size() {
    return this.buf.length;
  }
  constructor(bytes?: Uint8Array) {
    if (bytes) this.buf = bytes.slice();
  }
  async readBytes(n: number) {
    const at = this.offset ?? 0;
    const out = this.buf.slice(at, at + n);
    this.offset = at + out.length;
    return out;
  }
  async writeBytes(b: Uint8Array) {
    const at = this.offset ?? 0;
    if (at + b.length > this.buf.length) {
      const grown = new Uint8Array(at + b.length);
      grown.set(this.buf);
      this.buf = grown;
    }
    this.buf.set(b, at);
    this.offset = at + b.length;
  }
  close() {}
}

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
}

(async () => {
  await test('crc32 matches the standard check value, and goes on across pieces', () => {
    assert.equal(crc32(utf8('123456789')), 0xcbf43926);
    const all = utf8('hello world, piece by piece');
    assert.equal(crc32(all.subarray(10), crc32(all.subarray(0, 10))), crc32(all));
  });

  await test('utf8 both ways (Hindi, emoji)', () => {
    const s = 'Kal subah · मुझे कल ऑफिस जाना है 🌙';
    assert.equal(fromUtf8(utf8(s)), s);
    assert.deepEqual(Array.from(utf8('é')), [0xc3, 0xa9]);
  });

  const big = new Uint8Array(2_500_000);
  for (let i = 0; i < big.length; i++) big[i] = (i * 31 + (i >> 9)) & 255;
  const json = utf8('{"app":"celestial","note":"मुझे कल ऑफिस जाना है"}');

  const out = new Mem();
  const w = new ZipWriter(out);
  await w.addFrom('backup.json', new Mem(json));
  await w.addFrom('files/a0123456789abcdef0123.jpg', new Mem(big));
  await w.addBytes('files/empty.txt', new Uint8Array(0));
  await w.finish();

  await test('our reader lists and reads back every entry', async () => {
    const h = new Mem(out.buf);
    const entries = await readZip(h);
    assert.deepEqual(
      entries.map((e) => [e.name, e.size, e.method]),
      [
        ['backup.json', json.length, 0],
        ['files/a0123456789abcdef0123.jpg', big.length, 0],
        ['files/empty.txt', 0, 0],
      ]
    );
    assert.equal(fromUtf8(await entryBytes(h, entries[0])), fromUtf8(json));
    const copy = new Mem();
    await copyEntry(h, entries[1], copy);
    assert.equal(copy.buf.length, big.length);
    assert.equal(crc32(copy.buf), crc32(big));
  });

  await test('a standard unzip tool accepts it (sizes and CRCs right)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'celzip-'));
    const file = join(dir, 'b.zip');
    writeFileSync(file, out.buf);
    const py = `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print(','.join(f"{i.filename}:{i.file_size}" for i in z.infolist()))
print(z.read('backup.json').decode('utf-8'))`;
    const said = execFileSync('python3', ['-c', py, file]).toString().trim().split('\n');
    assert.equal(said[0], `backup.json:${json.length},files/a0123456789abcdef0123.jpg:${big.length},files/empty.txt:0`);
    assert.equal(said[1], fromUtf8(json));
  });

  await test('a ZIP made by another tool (stored) reads; a compressed entry says so', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'celzip-'));
    const file = join(dir, 'o.zip');
    const py = `import zipfile,sys
with zipfile.ZipFile(sys.argv[1],'w') as z:
    z.writestr(zipfile.ZipInfo('backup.json'), '{"x":1}')
    z.writestr('files/a.txt', 'x'*5000, compress_type=zipfile.ZIP_DEFLATED)`;
    execFileSync('python3', ['-c', py, file]);
    const h = new Mem(new Uint8Array(readFileSync(file)));
    const entries = await readZip(h);
    assert.equal(fromUtf8(await entryBytes(h, entries[0])), '{"x":1}');
    await assert.rejects(entryBytes(h, entries[1]), NotAZip);
  });

  await test('not a zip: a clear failure', async () => {
    await assert.rejects(readZip(new Mem(utf8('CELESTIAL BACKUP\n{}'))), NotAZip);
  });

  console.log(`zip: ${passed} passed`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
