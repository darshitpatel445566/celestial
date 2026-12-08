// Wraps the built page in a module the app imports: src/notes/editor/editorHtml.js (+ .d.ts).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(resolve(here, '../dist/index.html'), 'utf8');
if (!html.includes('<!--TENTAP_BOOT-->')) throw new Error('The boot marker is missing from the built page');

const out = resolve(here, '../../src/notes/editor');
writeFileSync(
  resolve(out, 'editorHtml.js'),
  '// @ts-nocheck\n/* eslint-disable */\n// Built by editor-web (npm --prefix editor-web run build). Do not edit.\n' +
    `export const editorHtml = ${JSON.stringify(html)};\n`
);
writeFileSync(resolve(out, 'editorHtml.d.ts'), 'export declare const editorHtml: string;\n');
console.log(`Note editor page: ${(html.length / 1024).toFixed(0)} KB → src/notes/editor/editorHtml.js`);
