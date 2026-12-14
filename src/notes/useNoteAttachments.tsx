/**
 * Everything a note does with photos, scans, files and voice notes: adding them from the blue +,
 * answering its page (pictures, taps, ⋯), playing voice notes, recording, dictating, and removing
 * them (from the note or from the photo viewer).
 */
import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { pauseReading, readingNow } from '../ui/ReadAloud';
import { onRemoveFromNote, openInPhoneApp, photoIdsIn, pickAndAdd, Problem, toInfo, type AttachWay } from './attach';
import { AttachmentSheet, BusyPill, VoicePlayback, type VoiceControl } from './AttachmentUi';
import { DictateBar } from './DictateBar';
import type { NoteEditor } from './editor/bridge';
import type { AttachmentInfo, CelMessage } from './editor/protocol';
import { addVoice, fileOf, pageOf, photoDataUrl, readWordsSoon } from './files';
import { isMakingText, makeText, onVoiceText, takePendingText, useMakingText, type TextLanguage } from './makeText';
import { RecordSheet } from './RecordSheet';
import { getAttachment, updateAttachment, type Attachment } from './sql';
import { changeNotes, notesDb } from './store';

export type AttachChoice = AttachWay | 'record' | 'dictate';

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function useNoteAttachments({
  noteId,
  editor,
  blur,
  latestHtml,
  onFlowEnd,
  ready,
}: {
  noteId: string;
  editor: NoteEditor;
  /** The note's page is ready for commands (and the note can be changed) */
  ready: boolean;
  /** Puts the keyboard away (the note's Done) */
  blur: () => void;
  /** The note's body as last saved: the photo viewer shows its photos in this order */
  latestHtml: () => string;
  /** After adding, recording or dictating: how many things went into the note */
  onFlowEnd?: (added: number) => void;
}): { start: (choice: AttachChoice) => void; handle: (m: CelMessage) => boolean; ui: ReactNode; bar: ReactNode; dictating: boolean } {
  const showToast = useUi((u) => u.showToast);
  const [busy, setBusy] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [more, setMore] = useState<string | null>(null);
  // How the photo the ⋯ sheet is for shows: whole, or as a small card.
  const [moreDisplay, setMoreDisplay] = useState<'' | 'card'>('');
  const [playing, setPlaying] = useState<string | null>(null);
  const voice = useRef<VoiceControl>(null);
  const makingText = useMakingText(noteId);

  // Text made from a voice note goes under its card: now if the note is open, else when it opens.
  useEffect(() => {
    if (!ready) return;
    for (const m of takePendingText(noteId)) editor.cel({ cmd: 'voiceText', id: m.attId, title: m.title, paragraphs: m.paragraphs });
    return onVoiceText(noteId, (m) => editor.cel({ cmd: 'voiceText', id: m.attId, title: m.title, paragraphs: m.paragraphs }));
  }, [ready, noteId, editor]);

  const insert = (atts: Attachment[], afterLine = false) => {
    if (atts.length) editor.cel({ cmd: 'insertAtt', atts: atts.map(toInfo), afterLine });
  };

  const fail = (what: string, e: unknown) => {
    if (!(e instanceof Problem)) logProblem(what, e);
    showToast(e instanceof Problem ? e.message : `${what} didn’t work: ${why(e)}`, undefined, 'alert-circle-outline');
  };

  const add = async (way: AttachWay) => {
    let n = 0;
    try {
      const atts = await pickAndAdd(noteId, way, setBusy);
      insert(atts);
      n = atts.length;
    } catch (e) {
      fail('Adding to the note', e);
    } finally {
      setBusy(null);
    }
    onFlowEnd?.(n);
  };

  const start = (choice: AttachChoice) => {
    blur();
    voice.current?.stop();
    if (choice === 'record' || choice === 'dictate') {
      if (choice === 'dictate' && isMakingText()) {
        // Speech recognition does one thing at a time.
        showToast('Making text from a voice note… dictate when it’s done.', undefined, 'microphone-off');
        onFlowEnd?.(0);
        return;
      }
      // The microphone shouldn't hear the phone reading aloud.
      if (readingNow()) pauseReading();
      if (choice === 'record') setRecording(true);
      else setDictating(true);
      return;
    }
    void add(choice);
  };

  const open = async (id: string, kind: AttachmentInfo['kind']) => {
    try {
      const a = await getAttachment(await notesDb(), id);
      if (!a) throw new Problem('This isn’t on this phone (it may have come from another phone’s note).');
      if (kind === 'voice') {
        voice.current?.toggle(a);
        return;
      }
      blur();
      if (!fileOf(a).exists) throw new Problem('This file isn’t on this phone any more.');
      if (a.kind === 'photo') {
        router.push({ pathname: '/photo', params: { note: noteId, id, ids: photoIdsIn(latestHtml()).join(',') } });
        return;
      }
      if (a.kind === 'pdf') {
        router.push({ pathname: '/pdfview', params: { id, from: 'Note' } });
        return;
      }
      // Other files open in the phone's app for them.
      await openInPhoneApp(a);
    } catch (e) {
      fail('Opening it', e);
    }
  };

  /** Reads a photo's or scan's words again (a scan needs its page pictures, kept if reading failed). */
  const reread = async (a: Attachment) => {
    try {
      if (a.kind === 'pdf' && !pageOf(a.id, 1).exists) {
        throw new Problem('This scan’s page pictures are no longer kept, so its words can’t be read again. Scan the pages again to get them.');
      }
      await changeNotes((db) => updateAttachment(db, a.id, { readState: 'waiting', text: '' }));
      readWordsSoon();
      showToast('Reading its words again…', undefined, 'text-search');
    } catch (e) {
      fail('Reading the words again', e);
    }
  };

  const startMakeText = (a: Attachment, language: TextLanguage = 'english') => {
    if (dictating || recording) {
      showToast('Finish recording first, then make the text.', undefined, 'microphone-off');
      return;
    }
    voice.current?.stop();
    makeText(a, language).then(
      () => showToast('Text added under the voice note', undefined, 'text-recognition'),
      (e) => fail('Making text', e)
    );
  };

  const remove = (id: string) => {
    if (playing === id) voice.current?.stop();
    editor.cel({ cmd: 'attRemove', id });
    showToast('Removed from the note', () => editor.cel({ cmd: 'undo' }), 'delete-outline');
  };

  // The photo viewer removes photos through here.
  const removeRef = useRef(remove);
  useEffect(() => {
    removeRef.current = remove;
  });
  useEffect(
    () =>
      onRemoveFromNote((nid, id) => {
        if (nid === noteId) removeRef.current(id);
      }),
    [noteId]
  );

  const handle = (m: CelMessage): boolean => {
    switch (m.type) {
      case 'cel-att-need':
        void photoDataUrl(m.payload).then((url) => editor.cel({ cmd: 'attData', id: m.payload, url: url ?? '' }));
        return true;
      case 'cel-att-open':
        void open(m.payload.id, m.payload.kind);
        return true;
      case 'cel-att-more':
        blur();
        setMoreDisplay(m.payload.display === 'card' ? 'card' : '');
        setMore(m.payload.id);
        return true;
      default:
        return false;
    }
  };

  const keepVoice = async (uri: string, ms: number, afterLine: boolean) => {
    try {
      insert([await addVoice(noteId, uri, ms)], afterLine);
      return 1;
    } catch (e) {
      fail('Keeping the voice note', e);
      return 0;
    }
  };

  const ui = (
    <>
      {busy ? <BusyPill text={busy} /> : makingText ? <BusyPill text={makingText.status} /> : null}
      <VoicePlayback
        ref={voice}
        onProgress={(id, pos, dur, on) => {
          editor.cel({ cmd: 'attPlayback', id, pos: Math.round(pos), dur: Math.round(dur), playing: on });
          setPlaying(on ? id : null);
        }}
        onLength={(id, ms) => {
          editor.cel({ cmd: 'attUpdate', id, attrs: { duration: ms } });
          changeNotes((db) => updateAttachment(db, id, { duration: ms })).catch((e) =>
            logProblem('Saving a voice note’s length', e)
          );
        }}
      />
      {recording ? (
        <RecordSheet
          onSave={(uri, ms) => {
            setRecording(false);
            void keepVoice(uri, ms, false).then((n) => onFlowEnd?.(n));
          }}
          onDiscard={() => {
            setRecording(false);
            onFlowEnd?.(0);
          }}
        />
      ) : null}
      <AttachmentSheet
        id={more}
        playingId={playing}
        onClose={() => setMore(null)}
        onOpen={(a) => void open(a.id, a.kind)}
        onRemove={(a) => remove(a.id)}
        onRenamed={(a, name) => editor.cel({ cmd: 'attUpdate', id: a.id, attrs: { name } })}
        onMakeText={startMakeText}
        display={moreDisplay}
        onDisplay={(a, display) => editor.cel({ cmd: 'attUpdate', id: a.id, attrs: { display } })}
        onReread={(a) => void reread(a)}
      />
    </>
  );

  // Recordings made while dictating go in after the line the words went into.
  const added = useRef(0);
  const bar = dictating ? (
    <DictateBar
      editor={editor}
      onRecorded={(uri, ms) => {
        void keepVoice(uri, ms, true).then((n) => {
          added.current += n;
        });
      }}
      onClose={() => {
        setDictating(false);
        onFlowEnd?.(added.current);
        added.current = 0;
      }}
    />
  ) : null;

  return { start, handle, ui, bar, dictating };
}
