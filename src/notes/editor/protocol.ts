/**
 * What the app and the note editor page (editor-web/) say to each other.
 * Shared by both sides, so it imports nothing.
 */

/** Name of the bridge on both sides; TenTap matches bridges by name. */
export const CEL_BRIDGE = 'celNote';

/** A note's whole-note font. */
export type NoteFont = 'sans' | 'serif' | 'mono';

/** Line styles in the Format panel: Title, Heading, Subheading, Body. */
export type BlockStyle = 'title' | 'heading' | 'subheading' | 'body';

export type ListKind = 'bullet' | 'ordered' | 'dash' | 'task';

export type MarkName = 'bold' | 'italic' | 'underline' | 'strike';

/** Read once when the page starts (TenTap passes it as the bridge's config). */
export type NoteInit = {
  /** "5 December 2026 at 6:10 PM" */
  date: string;
  /** Label of the folder chip, e.g. "Inbox" or "Philosophy › Stoicism". */
  folder: string;
  font: NoteFont;
  /** 'quick': the small card on Notes (no date, smaller title, reports its height). Default 'note'. */
  mode?: 'note' | 'quick';
};

/** App → page, sent as `{ type: 'cel', payload }`. */
export type CelCommand =
  | { cmd: 'style'; style: BlockStyle }
  | { cmd: 'mark'; mark: MarkName }
  | { cmd: 'list'; kind: ListKind }
  /** Quote on or off for the lines at the caret ("> " does the same while typing). */
  | { cmd: 'quote' }
  /** Plain text in place of the selection (Paste without formatting). */
  | { cmd: 'insertText'; text: string }
  | { cmd: 'undo' }
  | { cmd: 'redo' }
  | { cmd: 'font'; font: NoteFont }
  | { cmd: 'folder'; label: string }
  /** Send the content now; the reply carries the same id. */
  | { cmd: 'flush'; id: number }
  /** Put the caret in the title (new notes) or keep it where it was. */
  | { cmd: 'focus'; where: 'title' | 'keep' };

export const CEL_COMMAND = 'cel';

/** What a note's content looks like when the page sends it. */
export type NoteContent = {
  title: string;
  /** The body without the title, as HTML. */
  html: string;
  /** The body as plain text, one block per line: previews and search. */
  text: string;
  /** Checklist items, and how many are ticked. */
  checks: number;
  checked: number;
};

/** Page → app. */
export type CelMessage =
  | { type: 'cel-content'; payload: NoteContent & { flushId?: number } }
  /** The folder chip was tapped. */
  | { type: 'cel-chip'; payload?: undefined }
  /** A link was tapped while not typing. */
  | { type: 'cel-open'; payload: string }
  /** A swipe made a sub-point, or a checkbox was ticked. */
  | { type: 'cel-haptic'; payload?: undefined }
  /** Copy from the selection menu: `copied` when the page managed it itself, else the app copies `text`. */
  | { type: 'cel-copy'; payload: { text: string; copied: boolean } }
  /** Paste without formatting from the selection menu: the app reads the clipboard and sends insertText. */
  | { type: 'cel-paste'; payload?: undefined }
  /** Search the web for the selected words (the app opens its search sheet). */
  | { type: 'cel-search'; payload: string }
  /** Quick card only: how tall the writing is, in CSS pixels, so the card can grow with it. */
  | { type: 'cel-height'; payload: number };

export const CEL_MESSAGES = [
  'cel-content',
  'cel-chip',
  'cel-open',
  'cel-haptic',
  'cel-copy',
  'cel-paste',
  'cel-search',
  'cel-height',
] as const;

/** Merged into TenTap's editor state by the page after every change. */
export type CelState = {
  /** The line style at the caret; null while the caret is in the note's title. */
  celStyle: BlockStyle | null;
  /** Active marks at the caret, e.g. ['bold']. */
  celMarks: MarkName[];
  celList: ListKind | null;
  celQuote: boolean;
  celCanUndo: boolean;
  celCanRedo: boolean;
  celFont: NoteFont;
  /** No title, no text, no checklist: the quick card's Send waits for words. */
  celEmpty: boolean;
};

/** The title node's HTML: the page keeps the note's title as the first line of the editor. */
export function titleHtml(title: string): string {
  const safe = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<h1 data-note-title="">${safe}</h1>`;
}
