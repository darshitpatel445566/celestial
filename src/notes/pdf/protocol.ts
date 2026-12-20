/**
 * What the app and the PDF pages say to each other. The viewer page (PDF.js) shows a PDF, makes
 * highlights and saves them into the file; the tools page (pdf-lib) writes the words read from a
 * scan into it. PDFs travel in base64 pieces both ways.
 */

/** A highlight in a saved PDF, for search and counts. */
export type PdfHighlight = { page: number; text: string; note: string; color: string };

export type PdfSummary = { pages: number; highlights: PdfHighlight[] };

/** App → viewer page: window.celPdf(command). */
export type PdfCommand =
  /** The PDF, in pieces; the last piece opens it. */
  | { cmd: 'part'; i: number; n: number; b64: string }
  | { cmd: 'find'; q: string; back?: boolean; again?: boolean }
  | { cmd: 'findEnd' }
  /** The page list (to jump to a page). */
  | { cmd: 'grid'; open: boolean }
  | { cmd: 'goto'; page: number }
  /** Save now if anything changed (leaving); answered with pdf-saved or pdf-save-failed. */
  | { cmd: 'save'; id: number }
  /** A highlight's note, written in the app's sheet ('' removes it). */
  | { cmd: 'note'; key: string; text: string }
  /** The note sheet closed without a change. */
  | { cmd: 'noteClosed' }
  /** Read aloud: send the text from this page on (or from the selection). */
  | { cmd: 'read'; from: 'page' | 'selection' }
  | { cmd: 'readMark'; page: number; start: number; end: number }
  | { cmd: 'readFollow' }
  | { cmd: 'readEnd' }
  /** The PDF belongs to a note: its menus offer Add to note. */
  | { cmd: 'canQuote'; on: boolean }
  /**
   * The hidden reader (nothing shown): a PDF in pieces whose words are wanted for search. Pages
   * with fewer than `minChars` letters of their own come back as pictures (`side` pixels on their
   * long side, at most `maxPictures`) for the phone's reader.
   */
  | { cmd: 'words'; job: number; i: number; n: number; b64: string; minChars?: number; maxPictures?: number; side?: number };

/** Viewer page → app. */
export type PdfMessage =
  | { type: 'pdf-ready' }
  | { type: 'pdf-loaded'; pages: number; hasText: boolean }
  | { type: 'pdf-error'; message: string }
  | { type: 'pdf-page'; page: number; pages: number }
  /** The page list opened or closed (Back closes it). */
  | { type: 'pdf-grid'; open: boolean }
  | { type: 'pdf-find'; index: number; count: number }
  /** Highlights changed: the page saves a moment later. */
  | { type: 'pdf-changed' }
  | { type: 'pdf-save-part'; id: number; i: number; n: number; b64: string }
  | { type: 'pdf-saved'; id: number; summary: PdfSummary }
  /** Nothing to save (asked on leaving, with no changes). */
  | { type: 'pdf-unchanged'; id: number }
  | { type: 'pdf-save-failed'; id: number; message: string }
  /** Open the note sheet for a highlight (key names it for the answer). */
  | { type: 'pdf-hl-note'; key: string; note: string; quote: string; color: string }
  | { type: 'pdf-copy'; text: string }
  | { type: 'pdf-link'; url: string }
  /** Text to read aloud: one block per page, starting with `page`. */
  | { type: 'pdf-read'; page: number; blocks: string[]; start: number }
  | { type: 'pdf-read-none' }
  /** Add these highlighted words to the PDF's note (each with its page and the highlight's note). */
  | { type: 'pdf-quote'; items: { text: string; page: number; note: string }[] }
  /** Look up the selected words (the app's search sheet). */
  | { type: 'pdf-lookup'; text: string }
  /** Share the selected words (from this page). */
  | { type: 'pdf-share'; text: string; page: number }
  /** The hidden reader: a page's picture (JPEG, in pieces), still at work (every 20 pages), done, failed. */
  | { type: 'pdf-words-pic'; job: number; page: number; i: number; n: number; b64: string }
  | { type: 'pdf-words-busy'; job: number; page: number }
  /** Each page's own words, in order, and the pages sent as pictures. */
  | { type: 'pdf-words'; job: number; pages: string[]; pictures: number[] }
  | { type: 'pdf-words-failed'; job: number; message: string; password?: boolean };

/** App → tools page. */
export type ToolsCommand =
  /**
   * A piece of a scan. The first piece says what to do: 'add' writes the words read on each page
   * into it (null for a page that wasn't read); 'remove' takes them out again.
   */
  | { cmd: 'part'; job: number; i: number; n: number; b64: string; op?: 'add' | 'remove'; words?: PageWords[] }
  | { cmd: 'cancel'; job: number };

/** A box as fractions of the page picture: left, top, right, bottom (0–1, top-left origin). */
export type Box = [number, number, number, number];

/** A line read on a page picture, with its words when the reader gave them. */
export type ScanLine = { t: string; b: Box; w?: { t: string; b: Box }[] };

/** The lines read on one page (null: that page wasn't read). */
export type PageWords = { lines: ScanLine[] } | null;

/** Tools page → app. */
export type ToolsMessage =
  | { type: 'tools-ready' }
  /** A piece of the changed scan. */
  | { type: 'tools-part'; job: number; i: number; n: number; b64: string }
  /** Nothing to change (no words to add, or already there / already out). */
  | { type: 'tools-same'; job: number }
  | { type: 'tools-failed'; job: number; message: string };
