import { File } from 'expo-file-system';

import { today } from '../lib/dates';
import { useStore, useUi } from '../lib/store';
import { attachmentHtml, Problem } from '../notes/attach';
import { savedLang } from '../notes/DictateBar';
import { addVoice } from '../notes/files';
import { wordsFrom } from '../notes/makeText';
import { uuid } from '../notes/model';
import { createNote, ensureTasksFolder, TASKS_ID } from '../notes/sql';
import { changeNotes } from '../notes/store';

/** The Make text job's owner for a task said aloud (its progress pill shows on the Tasks page). */
export const VOICE_TASK = 'tasks:voice';

/**
 * A task said aloud on the Tasks page: its words become the task (for today), with no asking; the
 * recording then goes. If no words come out of it, the recording isn't lost: it is kept as a voice
 * note in a new note in Tasks, to listen to (or make text from) later.
 */
export async function voiceTask(uri: string, ms: number): Promise<void> {
  const toast = useUi.getState().showToast;
  try {
    const paragraphs = await wordsFrom(uri, savedLang() === 'en-IN' ? 'english' : 'hinglish', { attId: '', noteId: VOICE_TASK });
    const words = paragraphs.join(' ').replace(/\s+/g, ' ').trim();
    const st = useStore.getState();
    const id = st.addQuickTask(words, today());
    try {
      new File(uri).delete();
    } catch {
      // Cleared with the cache.
    }
    toast(`Task added · ${words}`, () => useStore.getState().removeQuickTask(id), 'check');
  } catch (e) {
    const why = e instanceof Problem ? e.message : 'Making text didn’t work.';
    try {
      const id = uuid();
      const a = await addVoice(id, uri, ms);
      await changeNotes(async (db) => {
        await ensureTasksFolder(db);
        await createNote(db, { id, folderId: TASKS_ID, font: 'sans', title: 'Voice task', html: attachmentHtml(a), text: '', checks: 0, checked: 0 });
      });
      toast(`${why} Kept it as a voice note in Tasks.`, undefined, 'microphone-outline');
    } catch {
      toast(why, undefined, 'alert-circle-outline');
    }
  }
}
