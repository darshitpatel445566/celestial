import { router } from 'expo-router';
import { create } from 'zustand';

import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { getNote } from './sql';
import { notesDb } from './store';

/** Where to take a note once it opens or comes back into view: a part (heading link id), or its first link to a note. */
export type NoteSpot = { section?: string | null; link?: string | null };

/** A spot waiting for a note that Back is about to show again. */
export const useNoteJump = create<{ jump: (NoteSpot & { id: string }) | null; set: (j: (NoteSpot & { id: string }) | null) => void }>((set) => ({
  jump: null,
  set: (jump) => set({ jump }),
}));

/** The note open on each note screen (by its route key), so a link can go back to it rather than open it twice. */
export const openNoteScreens = new Map<string, string>();

type StackNav = { getState: () => { index: number; routes: { key: string; name: string }[] } | undefined };

/**
 * Opens a note from a link (a chip, or a row under "Linked from"), at `spot`. If that note is
 * already open further back, Back goes to it instead (two open copies of one note could overwrite
 * each other's edits). A note in Recently deleted opens read-only; one deleted for good says so.
 * `here`: the note the link is in (a link to itself just goes to the spot), with its stack and name.
 */
export async function openNoteLink(
  noteId: string,
  spot: NoteSpot,
  here: { id?: string; nav?: StackNav; from: string; goHere?: (spot: NoteSpot) => void }
): Promise<void> {
  const showToast = useUi.getState().showToast;
  let note;
  try {
    note = await getNote(await notesDb(), noteId);
  } catch (e) {
    logProblem('Opening a linked note', e);
    return;
  }
  if (!note) {
    showToast('That note was deleted for good.', undefined, 'delete-outline');
    return;
  }
  if (noteId === here.id) {
    here.goHere?.(spot);
    return;
  }
  const deleted = note.deletedAt !== null;
  const state = here.nav?.getState();
  if (!deleted && state) {
    const at = state.routes.findIndex((r, i) => i < state.index && openNoteScreens.get(r.key) === noteId);
    if (at >= 0) {
      useNoteJump.getState().set({ id: noteId, ...spot });
      router.dismiss(state.index - at);
      return;
    }
  }
  router.push({
    pathname: '/note',
    params: {
      id: noteId,
      from: here.from,
      ...(deleted ? { deleted: '1' } : {}),
      ...(spot.section ? { section: spot.section } : {}),
      ...(spot.link ? { link: spot.link } : {}),
    },
  });
}
