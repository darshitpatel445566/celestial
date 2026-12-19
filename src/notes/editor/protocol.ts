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

/**
 * A reminder or alarm made from (or linked to) this note, or a task linked to it: a chip beside the
 * folder chip. Tapping it opens the alarm's editor, or the task's box.
 */
export type LinkedItem = {
  id: string;
  kind: 'alarm' | 'reminder' | 'task';
  /** "Sun 6 Dec, 8:00 PM", "Off", or the task's words */
  label: string;
};

/** A card in a note's text: another note (live: its open tasks can be ticked there) or an alarm or reminder. */
export type LinkCardAttrs = {
  kind: 'note' | 'alarm' | 'reminder' | 'task';
  /** The note's or the alarm's id */
  ref: string;
  /** Its name when the card was made: shown until the app sends what it is now, or once it is gone */
  label: string;
};

/** What a note card shows now (the app sends it). */
export type CardNote = {
  id: string;
  title: string;
  /** The card's colours: the note's Tasks colour, lightened as on the Tasks page */
  bg: string;
  border: string;
  /** Its first few open checklist items (index: its place among all the note's items) */
  tasks: { index: number; text: string }[];
  /** Open items in all, and all items (0: no checklist) */
  open: number;
  total: number;
  /** Its first words, for a note with no checklist */
  preview: string;
  /** 'deleted': in Recently deleted; 'gone': deleted for good */
  state: 'ok' | 'deleted' | 'gone';
};

/** What a task card, or a paragraph's Task mark, shows now. */
export type CardTask = {
  id: string;
  text: string;
  done: boolean;
  /** "Today · 7:00 AM", "Sat 19 Dec", or '' (no day) */
  when: string;
  state: 'ok' | 'gone';
};

/** What an alarm or reminder card shows now. */
export type CardItem = {
  id: string;
  kind: 'alarm' | 'reminder';
  /** "7:00 AM" */
  time: string;
  /** "Gym · Daily", "Pay rent · Sat 20 Dec", "Gym · Off" */
  line: string;
  state: 'ok' | 'off' | 'gone';
};

/** A link to another note (or a part of it): the chip in the line. */
export type NoteLinkAttrs = {
  /** The note it opens */
  note: string;
  /** The part (a heading's link id, `data-sid`), or null for the whole note */
  section: string | null;
  /** The words saved with it ("Rates › Diesel"): shown until the note's current name arrives */
  label: string;
};

/** What a link chip shows for its note: the current name, the names of its parts, and whether it still exists. */
export type NoteLinkInfo = {
  id: string;
  title: string;
  /** Part names by link id */
  sections: Record<string, string>;
  /** 'deleted': in Recently deleted (grey; opens read-only); 'gone': deleted for good (grey) */
  state: 'ok' | 'deleted' | 'gone';
};

/** A note that links to this one, for "Linked from" at the bottom: its name and the line the link is in. */
export type Backlink = { id: string; title: string; line: string };

/** App → page, sent as `{ type: 'cel', payload }`. */
export type CelCommand =
  | { cmd: 'style'; style: BlockStyle }
  | { cmd: 'mark'; mark: MarkName }
  | { cmd: 'list'; kind: ListKind }
  /** Quote on or off for the lines at the caret ("> " does the same while typing). */
  | { cmd: 'quote' }
  /** Plain text in place of the selection (Paste without formatting). */
  | { cmd: 'insertText'; text: string }
  /** Paste with formatting: the clipboard's HTML when it has some, else its text (plain in the title). */
  | { cmd: 'paste'; text: string; html?: string }
  | { cmd: 'undo' }
  | { cmd: 'redo' }
  | { cmd: 'font'; font: NoteFont }
  | { cmd: 'folder'; label: string }
  /** Send the content now; the reply carries the same id. */
  | { cmd: 'flush'; id: number }
  /** Put the caret in the title (new notes) or keep it where it was. */
  | { cmd: 'focus'; where: 'title' | 'keep' }
  /** Move the paragraph right (1) or left (-1); in a list a sub-point; in a table the next cell. */
  | { cmd: 'indent'; dir: 1 | -1 }
  /** A 3 × 3 table with a heading row at the caret. */
  | { cmd: 'table' }
  /** Link the selected words to a web address, or add the address (or `text`) as a link at the caret. */
  | { cmd: 'link'; url: string; text?: string }
  /** The reminders and alarms made from this note (blue chips). */
  | { cmd: 'links'; items: LinkedItem[] }
  /** Quick card: the tallest it can grow, in CSS pixels; past that the writing scrolls inside. */
  | { cmd: 'room'; height: number }
  /** Read aloud from the caret or selection to the end (`all`: the whole note); the page answers `cel-read`. */
  | { cmd: 'read'; all?: boolean }
  /** What is being said now: offsets into a block's text from `cel-read` (sentence, and the word when known). */
  | { cmd: 'readMark'; block: number; sentence: [number, number]; word?: [number, number] }
  /** Reading this note ended: the highlight goes and the note can be edited again. */
  | { cmd: 'readEnd' }
  /** Scroll back to the words being said, and follow them again. */
  | { cmd: 'readFollow' }
  /** The note on a highlight (empty removes it). */
  | { cmd: 'hlNote'; id: string; note: string }
  /** Attachments: put these where the caret is; a photo's picture; a voice note's playback; remove; change. */
  // afterLine: after the caret's line, the caret staying put (a dictation's recording).
  | { cmd: 'insertAtt'; atts: AttachmentInfo[]; afterLine?: boolean }
  | { cmd: 'attData'; id: string; url: string }
  | { cmd: 'attPlayback'; id: string; pos: number; dur: number; playing: boolean }
  | { cmd: 'attRemove'; id: string }
  | { cmd: 'attUpdate'; id: string; attrs: Partial<AttachmentInfo> }
  /** A voice note's text, under its card after text made before: a heading and paragraphs. */
  | { cmd: 'voiceText'; id: string; title: string; paragraphs: string[] }
  /**
   * Quotes (from a PDF's highlights, a web page, the Look up sheet): under `of` after what is already
   * there — a PDF's card (its id), a link box (`lb:<address>`), the line with a link
   * (`link:<address>`) or the line the words were looked up from (`lookup`) — else at the end.
   */
  | { cmd: 'quotes'; of: string | null; items: QuoteItem[] }
  /** The phone's keyboard came up or went down: with it down, taps on links and source lines open them. */
  | { cmd: 'kb'; up: boolean }
  /** A new note filled from a template: its title and text (placeholders already filled in). */
  | { cmd: 'template'; title: string; html: string; caret?: 'title' }
  /** A template's part (or all of it) at the caret. */
  | { cmd: 'insertBlocks'; html: string }
  /** A link box's preview (or that it couldn't be read); `image` is a picture's data address. */
  | { cmd: 'lbData'; url: string; preview: LinkBoxPreview }
  /** A link box back to a link in a line of its own; or gone. `pos` is where its ⋯ was tapped. */
  | { cmd: 'lbToLink'; url: string; pos: number }
  | { cmd: 'lbRemove'; url: string; pos: number }
  // Dictation: start (caret marked), words being heard (grey), a finished phrase (typed), stop.
  | { cmd: 'dictStart' }
  | { cmd: 'dictHeard'; text: string }
  | { cmd: 'dictType'; text: string }
  | { cmd: 'dictEnd' }
  /** Find in note: light up these words (the page answers `cel-find`); next / previous; close. */
  | { cmd: 'find'; query: string }
  | { cmd: 'findStep'; dir: 1 | -1 }
  | { cmd: 'findEnd' }
  /** The note opened again while it is still being read: the same lines from `start`, at this mark. */
  | { cmd: 'readResume'; start: number; block: number; sentence: [number, number]; word?: [number, number] }
  /** A link to another note (or a part of it) at the caret; at the end when the note was only being read. */
  | { cmd: 'noteLink'; link: NoteLinkAttrs }
  /** What the link chips show for their notes (answer to `cel-nl-need`, or fresh when the note is back in view). */
  | { cmd: 'nlData'; items: NoteLinkInfo[] }
  /** Show a part (heading link id) or the first link to a note: unfolded, scrolled to, flashed. */
  | { cmd: 'goTo'; section?: string | null; link?: string | null; tasks?: boolean; task?: string | null }
  /** The "Show in Tasks" taps above checklists: shown or not, and whether the note is on the Tasks page */
  | { cmd: 'tasksFlag'; show: boolean; on: boolean }
  /** The notes that link to this one ("Linked from" at the bottom; none: hidden). */
  | { cmd: 'backlinks'; items: Backlink[] }
  /** A card at the caret (on its own line): a note, or an alarm or reminder */
  | { cmd: 'linkCard'; card: LinkCardAttrs }
  /** What the cards show (answer to `cel-card-need`, or fresh when the note is back in view) */
  | { cmd: 'cardData'; notes: CardNote[]; items: CardItem[]; tasks: CardTask[] }
  /** Asks for the words to make a task from (answer: `cel-task-from`) */
  | { cmd: 'taskFrom' }
  /** A paragraph made a task: its Task mark (pos: where it is) */
  | { cmd: 'markTask'; id: string; pos: number }
  /** The Task marks of this task taken off (the task stays) */
  | { cmd: 'unmarkTask'; id: string }
  /** A note card back to a link in a line; a card taken out (pos: where it is, else the first for ref) */
  | { cmd: 'cardToLink'; ref: string; pos: number }
  | { cmd: 'cardRemove'; ref: string; pos: number };

export const CEL_COMMAND = 'cel';

export type ReadRequest = { start: number; blocks: string[] };

/** What a note's page shows for an attachment (its file stays in the app). */
export type AttachmentInfo = {
  id: string;
  kind: 'photo' | 'pdf' | 'file' | 'voice';
  name: string;
  size?: number | null;
  pages?: number | null;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
  /** Photos: 'card' shows a small card instead of the whole picture */
  display?: '' | 'card' | null;
};

/** A quote put into a note: the words, a source line ("Rates.pdf, page 4"), what it opens, a first thought. */
export type QuoteItem = { text: string; source: string; src: string; note?: string };

/** What a link box shows for its page. */
export type LinkBoxPreview = {
  state: 'ready' | 'failed';
  title: string;
  description: string;
  site: string;
  /** The small picture as a data address, or null */
  image: string | null;
};

/** A highlight's note, for the sheet that shows it: the highlighted words, its colour and note. */
export type HighlightNote = { id: string; text: string; note: string; color: string; editable: boolean };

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
  /**
   * Cut or Copy from the menu: `copied` when the page managed it itself (with formatting), else the
   * app puts `html` and `text` on the clipboard. `cut`: the words were also removed.
   */
  | { type: 'cel-copy'; payload: { text: string; html: string; copied: boolean; cut?: boolean } }
  /** Paste from the menu: the app reads the clipboard and sends `paste` (or `insertText` when plain). */
  | { type: 'cel-paste'; payload: { plain: boolean } }
  /** Search the web for the selected words (the app opens its search sheet). */
  | { type: 'cel-search'; payload: string }
  /**
   * Read aloud: the note's lines (text blocks) from `start`, the note position reading begins at,
   * to the end. Empty lines are left out; marks refer to these blocks by index.
   */
  | { type: 'cel-read'; payload: ReadRequest }
  /** Ask an AI app about the selected words. */
  | { type: 'cel-ask'; payload: string }
  /** Open the note on a highlight (to write, read or edit it). */
  | { type: 'cel-hl-note'; payload: HighlightNote }
  /** Attachments: a photo's picture is wanted; one was tapped (open / play); its ⋯ was tapped. */
  | { type: 'cel-att-need'; payload: string }
  | { type: 'cel-att-open'; payload: { id: string; kind: AttachmentInfo['kind'] } }
  | { type: 'cel-att-more'; payload: { id: string; kind: AttachmentInfo['kind']; display?: '' | 'card' } }
  /** Link boxes: its preview is needed; tapped (open); its ⋯ (at `pos`). */
  | { type: 'cel-lb-need'; payload: string }
  | { type: 'cel-lb-open'; payload: string }
  | { type: 'cel-lb-more'; payload: { url: string; pos: number } }
  /** A quote's source line was tapped: what it opens (`pdf:<id>:<page>`). */
  | { type: 'cel-qsrc'; payload: string }
  /** Find in note: how many matches, and which one is current (-1: none). */
  | { type: 'cel-find'; payload: { count: number; index: number } }
  /** Quick card only: how tall the writing is, in CSS pixels, so the card can grow with it. */
  | { type: 'cel-height'; payload: number }
  /** A blue reminder or alarm chip was tapped: its id. */
  | { type: 'cel-item'; payload: string }
  /** Link chips whose notes the page doesn't know yet (their names and parts are wanted). */
  | { type: 'cel-nl-need'; payload: string[] }
  /** A link chip was tapped while reading (or Open in its bar): open that note, at the part. */
  | { type: 'cel-nl-open'; payload: { note: string; section: string | null } }
  /** `goTo` found nothing: the part (heading) or the link is no longer in the note. */
  | { type: 'cel-goto-missing'; payload: 'section' | 'link' | 'tasks' | 'task' }
  /** "Show in Tasks" (or "In Tasks") above a checklist was tapped. */
  | { type: 'cel-tasks-toggle' }
  /** Cards whose notes or alarms the page doesn't know yet */
  | { type: 'cel-card-need'; payload: { notes: string[]; items: string[]; tasks: string[] } }
  /**
   * Words to make a task from: the selected words, else the caret's paragraph (pos: that paragraph,
   * -1 in the title). direct: from the text menu's "Add to Tasks" (the task box opens at once).
   */
  | { type: 'cel-task-from'; payload: { text: string; pos: number; direct: boolean } }
  /** A paragraph's Task mark was tapped */
  | { type: 'cel-task-mark'; payload: { id: string; pos: number } }
  /** A task card's box was ticked (or unticked) */
  | { type: 'cel-task-tick'; payload: { id: string; done: boolean } }
  /** A card was tapped: open its note, or its alarm or reminder */
  | { type: 'cel-card-open'; payload: { kind: LinkCardAttrs['kind']; ref: string } }
  /** A task on a note card was ticked */
  | { type: 'cel-card-tick'; payload: { note: string; index: number } }
  /** A card's ⋯ */
  | { type: 'cel-card-more'; payload: { kind: LinkCardAttrs['kind']; ref: string; label: string; pos: number } }
  /** A note under "Linked from" was tapped: open it at its link to this note. */
  | { type: 'cel-backlink-open'; payload: string };

export const CEL_MESSAGES = [
  'cel-content',
  'cel-chip',
  'cel-open',
  'cel-haptic',
  'cel-copy',
  'cel-paste',
  'cel-search',
  'cel-read',
  'cel-ask',
  'cel-hl-note',
  'cel-find',
  'cel-att-need',
  'cel-att-open',
  'cel-att-more',
  'cel-lb-need',
  'cel-lb-open',
  'cel-lb-more',
  'cel-qsrc',
  'cel-height',
  'cel-item',
  'cel-nl-need',
  'cel-nl-open',
  'cel-goto-missing',
  'cel-tasks-toggle',
  'cel-card-need',
  'cel-task-from',
  'cel-task-mark',
  'cel-task-tick',
  'cel-card-open',
  'cel-card-tick',
  'cel-card-more',
  'cel-backlink-open',
] as const;

/**
 * Passed to the editor's web view as its menu items: the app's patched web view (see patches/)
 * then shows no Android text bar and tells the page instead, so only our menus appear.
 */
export const QUIET_MENU = [{ label: '', key: 'celestial-quiet' }];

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
  /**
   * Nothing at all in the note: no title, no words, no photo, box, table, list, note link or
   * checkbox. Template chips show while it is true; the quick card's Send waits for something.
   */
  celEmpty: boolean;
  /** Some words are selected (Link then links them). */
  celHasSelection: boolean;
  /** The caret is in a table. */
  celInTable: boolean;
};

/** The title node's HTML: the page keeps the note's title as the first line of the editor. */
export function titleHtml(title: string): string {
  const safe = title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<h1 data-note-title="">${safe}</h1>`;
}

/** A typed web address made usable: "example.com" → "https://example.com". Null when it isn't one. */
export function webAddress(raw: string): string | null {
  const url = raw.trim();
  if (!url || /\s/.test(url)) return null;
  if (/^(https?:\/\/[^/\s]+|mailto:[^\s]+|tel:[^\s]+)/i.test(url)) return url;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/.test(url)) return `https://${url}`;
  return null;
}
