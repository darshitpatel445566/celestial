// Builds the two PDF pages (viewer, tools) as single self-contained HTML files and wraps each in a
// module the app imports: src/notes/pdf/pdfViewerHtml.js and pdfToolsHtml.js (+ .d.ts).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(here, '../src/notes/pdf');

for (const [page, name] of [
  ['viewer', 'pdfViewerHtml'],
  ['tools', 'pdfToolsHtml'],
]) {
  await build({
    root: here,
    configFile: false,
    logLevel: 'warn',
    plugins: [viteSingleFile()],
    build: {
      // Old Android WebViews; PDF.js's legacy build is made for them.
      target: 'es2019',
      outDir: `dist/${page}`,
      emptyOutDir: true,
      cssCodeSplit: false,
      assetsInlineLimit: 100_000_000,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 100_000,
      rollupOptions: { input: resolve(here, `${page}.html`) },
    },
  });
  const html = readFileSync(resolve(here, `dist/${page}/${page}.html`), 'utf8');
  writeFileSync(
    resolve(out, `${name}.js`),
    '// @ts-nocheck\n/* eslint-disable */\n// Built by pdf-web (npm --prefix pdf-web run build). Do not edit.\n' +
      `export const ${name} = ${JSON.stringify(html)};\n`
  );
  writeFileSync(resolve(out, `${name}.d.ts`), `export declare const ${name}: string;\n`);
  console.log(`PDF ${page} page: ${(html.length / 1024).toFixed(0)} KB → src/notes/pdf/${name}.js`);
}
