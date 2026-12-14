// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'scripts/*', 'editor-web/*', 'pdf-web/*', 'src/notes/editor/editorHtml.js', 'src/notes/pdf/pdfViewerHtml.js', 'src/notes/pdf/pdfToolsHtml.js'],
  },
]);
