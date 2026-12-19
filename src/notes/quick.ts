/** The quick card's state, shared by the pills on Notes and the card that lives over every screen. */
import { create } from 'zustand';

import { appStorage } from '../lib/storage';
import type { NoteContent, NoteFont } from './editor/protocol';
import { INBOX_ID, TASKS_ID } from './sql';

const DRAFT_KEY = 'notes.quickDraft';

/** The quick card keeps one unfinished draft for Notes and another for Tasks. */
export type QuickSpace = 'notes' | 'tasks';
export const spaceOf = (folder: string): QuickSpace => (folder === TASKS_ID ? 'tasks' : 'notes');
const keyOf = (space: QuickSpace) => (space === 'tasks' ? `${DRAFT_KEY}.tasks` : DRAFT_KEY);

/** An unsent quick note. It stays when the card closes, and when the app closes. */
export type QuickDraft = NoteContent & {
  font: NoteFont;
  /** A folder picked with the chip (otherwise it lands where the pill was tapped) */
  folder?: string;
  /** The id the note will have: its voice notes are kept under it until it is sent */
  noteId?: string;
};

/** The ids quick drafts keep their voice notes under (so the tidy-up leaves those files alone). */
export function draftNoteIds(): string[] {
  return (['notes', 'tasks'] as QuickSpace[]).flatMap((sp) => {
    const id = readDraft(sp)?.noteId;
    return id ? [id] : [];
  });
}

export function readDraft(space: QuickSpace = 'notes'): QuickDraft | null {
  try {
    const raw = appStorage.getItem(keyOf(space));
    if (typeof raw !== 'string') return null;
    const d = JSON.parse(raw) as Partial<QuickDraft>;
    if (typeof d.title !== 'string' || typeof d.html !== 'string') return null;
    return {
      title: d.title,
      html: d.html,
      text: typeof d.text === 'string' ? d.text : '',
      checks: Number(d.checks) || 0,
      checked: Number(d.checked) || 0,
      font: d.font === 'serif' || d.font === 'mono' ? d.font : 'sans',
      folder: typeof d.folder === 'string' ? d.folder : undefined,
    };
  } catch {
    return null;
  }
}

export function writeDraft(draft: QuickDraft | null, space: QuickSpace = 'notes'): void {
  if (draft) appStorage.setItem(keyOf(space), JSON.stringify(draft));
  else appStorage.removeItem(keyOf(space));
}

/** What the pill shows for a draft: its title, else its first line. */
export function draftPreview(d: Pick<NoteContent, 'title' | 'text'> | null): string {
  if (!d) return '';
  const first = d.text.split('\n').find((l) => l.trim()) ?? '';
  return (d.title.trim() || first.trim()).slice(0, 80);
}

type Quick = {
  /** The card's editor exists: made on the first visit to Notes, then kept ready. */
  warm: boolean;
  open: boolean;
  /** Where the pill was tapped (Inbox on Notes home, else that folder) */
  folder: string;
  /** That page's name ("Notes" or the folder's), for Back when the card opens as a full note */
  from: string;
  /** Opening raises the keyboard; until it is up, the card waits where the keyboard will end. */
  keyboardSoon: boolean;
  /** Whose draft the card holds now */
  space: QuickSpace;
  /** Each space's draft, its first words (for the pill) */
  previews: Record<QuickSpace, string>;
  /** A new card (after Send, or when Undo brings a draft back) */
  session: number;
  warmUp: () => void;
  /** record: opened with the pill's mic — recording starts at once (no keyboard) */
  show: (folder: string, from: string, o?: { record?: boolean }) => void;
  /** The card starts recording as soon as it is ready (then clears this) */
  recordSoon: boolean;
  hide: () => void;
  setPreview: (preview: string, space: QuickSpace) => void;
  reset: () => void;
};

let soonTimer: ReturnType<typeof setTimeout> | null = null;

export const useQuick = create<Quick>()((set) => ({
  warm: false,
  open: false,
  folder: INBOX_ID,
  from: 'Notes',
  keyboardSoon: false,
  space: 'notes',
  previews: { notes: '', tasks: '' },
  session: 0,
  warmUp: () =>
    set((s) => (s.warm ? s : { warm: true, previews: { notes: draftPreview(readDraft('notes')), tasks: draftPreview(readDraft('tasks')) } })),
  recordSoon: false,
  show: (folder, from, o) => {
    if (soonTimer) clearTimeout(soonTimer);
    // If the keyboard hasn't come up by then, the card settles at the bottom.
    soonTimer = setTimeout(() => set({ keyboardSoon: false }), 900);
    // From the other space: a fresh card, with that space's own draft.
    set((s) => ({
      warm: true,
      open: true,
      folder,
      from,
      keyboardSoon: !o?.record,
      recordSoon: !!o?.record,
      ...(spaceOf(folder) !== s.space ? { space: spaceOf(folder), session: s.session + 1 } : {}),
    }));
  },
  hide: () => set({ open: false, keyboardSoon: false, recordSoon: false }),
  setPreview: (preview, space) => set((s) => ({ previews: { ...s.previews, [space]: preview } })),
  reset: () => set((s) => ({ session: s.session + 1 })),
}));
