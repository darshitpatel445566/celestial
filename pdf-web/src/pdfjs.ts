// PDF.js's viewer component reads the library from a global: this module sets it before the
// component's module runs (imports run in order).
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerCode from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?raw';

(globalThis as unknown as { pdfjsLib: typeof pdfjsLib }).pdfjsLib = pdfjsLib;

// The worker parses PDFs off the page's main thread; it comes from inside this page.
pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));

export { pdfjsLib };
