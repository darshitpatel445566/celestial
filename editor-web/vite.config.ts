import { resolve } from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const app = resolve(__dirname, '..');
const modules = resolve(app, 'node_modules');

/**
 * One self-contained HTML file. TenTap's web side is built from its source, so it shares one
 * copy of TipTap and ProseMirror with the note kit.
 */
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  resolve: {
    alias: {
      '@tentap': resolve(modules, '@10play/tentap-editor/src'),
      // npm keeps TenTap's copy of @tiptap/react inside its own folder.
      '@tiptap/react': resolve(modules, '@10play/tentap-editor/node_modules/@tiptap/react'),
    },
    dedupe: ['react', 'react-dom', '@tiptap/core', '@tiptap/pm', '@tiptap/react'],
  },
  build: {
    // Old Android WebViews: the same syntax target TenTap's own page uses.
    target: 'es2015',
    outDir: 'dist',
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    reportCompressedSize: false,
  },
});
