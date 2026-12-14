/**
 * The note's attachment pieces that live in the app: voice notes playing inside the note, the ⋯
 * sheet of an attachment (open, share, save to the phone, rename, remove), and the small
 * "Adding…" pill while photos are shrunk or files copied.
 */
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { isCancel, saveToPhone } from '../lib/phoneFolder';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { Sheet } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { pauseReading, readingNow } from '../ui/ReadAloud';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';
import { openInPhoneApp, outName, shareAttachment } from './attach';
import { fileOf } from './files';
import type { TextLanguage } from './makeText';
import { getAttachment, updateAttachment, type Attachment } from './sql';
import { changeNotes, notesDb } from './store';

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function clock(ms: number | null | undefined): string {
  const s = Math.max(0, Math.round((ms ?? 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function sizeText(bytes: number | null | undefined): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ── Voice notes play inside the note ────────────────────────────────────────

export type VoiceControl = { toggle: (a: Attachment) => void; stop: () => void };

/**
 * One player for the note's voice notes. Tapping a card plays it (or pauses it); the card's bar
 * follows. Read aloud pauses while a voice note plays.
 */
export function VoicePlayback({
  ref,
  onProgress,
  onLength,
}: {
  ref: Ref<VoiceControl>;
  onProgress: (id: string, posMs: number, durMs: number, playing: boolean) => void;
  /** The real length once the file is loaded (a dictation's recording starts with a guess) */
  onLength: (id: string, ms: number) => void;
}) {
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const current = useRef<Attachment | null>(null);
  const lengthChecked = useRef<string | null>(null);

  useImperativeHandle(ref, () => ({
    toggle: (a) => {
      if (current.current?.id === a.id) {
        if (player.playing) player.pause();
        else {
          if (readingNow()) pauseReading();
          player.play();
        }
        return;
      }
      const before = current.current;
      if (before) onProgress(before.id, 0, before.duration ?? 0, false);
      const f = fileOf(a);
      if (!f.exists) {
        useUi.getState().showToast('This voice note isn’t on this phone any more.', undefined, 'alert-circle-outline');
        return;
      }
      if (readingNow()) pauseReading();
      current.current = a;
      player.replace({ uri: f.uri });
      player.play();
    },
    stop: () => {
      const a = current.current;
      if (!a) return;
      player.pause();
      onProgress(a.id, 0, a.duration ?? 0, false);
      current.current = null;
    },
  }));

  useEffect(() => {
    const a = current.current;
    if (!a) return;
    const dur = status.duration > 0 ? status.duration * 1000 : (a.duration ?? 0);
    if (status.isLoaded && status.duration > 0 && lengthChecked.current !== a.id) {
      lengthChecked.current = a.id;
      if (Math.abs(dur - (a.duration ?? 0)) > 1500) onLength(a.id, Math.round(dur));
    }
    if (status.didJustFinish) {
      player.pause();
      player.seekTo(0).catch(() => {});
      onProgress(a.id, 0, dur, false);
      current.current = null;
      return;
    }
    onProgress(a.id, status.currentTime * 1000, dur, status.playing);
    // Only the player's own changes matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.currentTime, status.playing, status.duration, status.didJustFinish, status.isLoaded]);

  return null;
}

// ── "Adding…" ───────────────────────────────────────────────────────────────

export function BusyPill({ text }: { text: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.busy, { top: insets.top + 60 }]} pointerEvents="none" accessibilityLiveRegion="polite">
      <ActivityIndicator size="small" color={color.ink} />
      <T v="subMedium">{text}</T>
    </View>
  );
}

// ── The ⋯ sheet ─────────────────────────────────────────────────────────────

type Action = { key: string; label: string; icon: IconName; danger?: boolean };

function actionsFor(a: Attachment, playing: boolean, display: '' | 'card'): Action[] {
  const open: Action =
    a.kind === 'photo'
      ? { key: 'open', label: 'View', icon: 'eye-outline' }
      : a.kind === 'voice'
        ? { key: 'open', label: playing ? 'Pause' : 'Play', icon: playing ? 'pause' : 'play' }
        : { key: 'open', label: a.kind === 'pdf' ? 'Open' : 'Open with…', icon: 'open-in-app' };
  const out: Action[] = [open];
  if (a.kind === 'pdf') out.push({ key: 'other', label: 'Open in another app', icon: 'open-in-new' });
  if (a.kind === 'voice') {
    out.push({ key: 'text', label: 'Make text (English)', icon: 'text-recognition' });
    out.push({ key: 'text-hinglish', label: 'Make text (Hinglish)', icon: 'translate' });
  }
  if (a.kind === 'photo') {
    out.push(
      display === 'card'
        ? { key: 'display', label: 'Show as photo', icon: 'image-outline' }
        : { key: 'display', label: 'Show as small card', icon: 'card-text-outline' }
    );
  }
  // Photos and scans: their words are read for search; try again if that went wrong.
  if ((a.readState === 'done' || a.readState === 'failed') && (a.kind === 'photo' || a.kind === 'pdf')) {
    out.push({ key: 'reread', label: 'Read its words again', icon: 'text-search' });
  }
  out.push({ key: 'share', label: 'Share', icon: 'share-variant-outline' });
  if (a.kind !== 'photo') {
    out.push({ key: 'save', label: 'Save to phone', icon: 'folder-download-outline' });
    out.push({ key: 'rename', label: 'Rename', icon: 'form-textbox' });
  }
  out.push({ key: 'remove', label: 'Remove from note', icon: 'delete-outline', danger: true });
  return out;
}

function metaOf(a: Attachment): string {
  const size = sizeText(a.size);
  if (a.kind === 'photo') return [a.width && a.height ? `${a.width} × ${a.height}` : '', size].filter(Boolean).join(' · ');
  if (a.kind === 'pdf') {
    const marks = a.marks?.length ?? 0;
    return [
      a.pages ? `${a.pages} page${a.pages === 1 ? '' : 's'}` : 'PDF',
      marks ? `${marks} highlight${marks === 1 ? '' : 's'}` : '',
      size,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  if (a.kind === 'voice') return [clock(a.duration), size].filter(Boolean).join(' · ');
  return size || 'File';
}

/** Whether search can find the words in it (scans and photos are read on the phone). */
function wordsLine(a: Attachment): string | null {
  if (a.readState === 'waiting') return 'Reading its words for search…';
  if (a.readState === 'failed') return 'Couldn’t read its words (Settings → Problems says why)';
  if (a.readState === 'done') {
    const n = a.text.split(/\s+/).filter(Boolean).length;
    return n ? `Search finds its words (${n})` : 'No words found in it';
  }
  return null;
}

/** "Scan 13 Dec.pdf" → editable "Scan 13 Dec" (the extension stays). */
function editableName(a: Attachment): string {
  return a.name.replace(new RegExp(`\\.${a.ext}$`, 'i'), '');
}

export function AttachmentSheet({
  id,
  playingId,
  onClose,
  onOpen,
  onRemove,
  onRenamed,
  onMakeText,
  display,
  onDisplay,
  onReread,
}: {
  id: string | null;
  /** The voice note playing now, if any */
  playingId: string | null;
  onClose: () => void;
  onOpen: (a: Attachment) => void;
  onRemove: (a: Attachment) => void;
  onRenamed: (a: Attachment, name: string) => void;
  /** Voice notes: write their words under the card */
  onMakeText: (a: Attachment, language: TextLanguage) => void;
  /** Photos: shown whole ('') or as a small card */
  display: '' | 'card';
  onDisplay: (a: Attachment, display: '' | 'card') => void;
  /** Photos and scans: read their words again */
  onReread: (a: Attachment) => void;
}) {
  const showToast = useUi((u) => u.showToast);
  const [a, setA] = useState<Attachment | null>(null);
  // Renaming this attachment: the name as typed (kept with its id, so another one starts fresh).
  const [naming, setNaming] = useState<{ id: string; text: string } | null>(null);
  const renaming = naming && naming.id === id ? naming.text : null;
  const setRenaming = (text: string | null) => setNaming(text === null || !id ? null : { id, text });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    notesDb()
      .then((db) => getAttachment(db, id))
      .then((x) => alive && setA(x))
      .catch((e) => logProblem('Opening an attachment’s menu', e));
    return () => {
      alive = false;
    };
  }, [id]);

  const visible = !!id && !!a && a.id === id;

  const act = async (key: string) => {
    if (!a || busy) return;
    tick();
    if (key === 'open') {
      onClose();
      onOpen(a);
    } else if (key === 'text' || key === 'text-hinglish') {
      onClose();
      onMakeText(a, key === 'text' ? 'english' : 'hinglish');
    } else if (key === 'display') {
      onClose();
      onDisplay(a, display === 'card' ? '' : 'card');
    } else if (key === 'reread') {
      onClose();
      onReread(a);
    } else if (key === 'other') {
      try {
        await openInPhoneApp(a);
        onClose();
      } catch (e) {
        showToast(why(e), undefined, 'alert-circle-outline');
      }
    } else if (key === 'remove') {
      onClose();
      onRemove(a);
    } else if (key === 'rename') {
      setRenaming(editableName(a));
    } else if (key === 'share') {
      setBusy(true);
      try {
        await shareAttachment(a);
      } catch (e) {
        logProblem('Sharing an attachment', e);
        showToast(`Couldn’t share: ${why(e)}`, undefined, 'alert-circle-outline');
      } finally {
        setBusy(false);
      }
    } else if (key === 'save') {
      setBusy(true);
      try {
        const where = await saveToPhone(fileOf(a), outName(a), a.mime);
        onClose();
        showToast(`Saved in ${where}`, undefined, 'check');
      } catch (e) {
        if (!isCancel(e)) {
          logProblem('Saving an attachment to the phone', e);
          showToast(`Couldn’t save there: ${why(e)}`, undefined, 'alert-circle-outline');
        }
      } finally {
        setBusy(false);
      }
    }
  };

  const saveName = async () => {
    if (!a || renaming === null) return;
    const typed = renaming.replace(/\s+/g, ' ').trim();
    if (!typed) return;
    const name = a.kind === 'voice' || typed.toLowerCase().endsWith(`.${a.ext}`) ? typed : `${typed}.${a.ext}`;
    try {
      await changeNotes((db) => updateAttachment(db, a.id, { name }));
      onRenamed(a, name);
      onClose();
    } catch (e) {
      logProblem('Renaming an attachment', e);
    }
  };

  const words = a ? wordsLine(a) : null;
  return (
    <Sheet visible={visible} onClose={onClose}>
      {!a ? null : renaming !== null ? (
        <View style={s.renameBox}>
          <T v="headline">Rename</T>
          <View style={s.inputRow}>
            <TextInput
              value={renaming}
              onChangeText={setRenaming}
              style={s.input}
              autoFocus
              selectTextOnFocus
              onSubmitEditing={saveName}
              returnKeyType="done"
              accessibilityLabel="New name"
            />
            {a.kind !== 'voice' ? (
              <T v="sub" c={color.ink2}>
                .{a.ext}
              </T>
            ) : null}
          </View>
          <View style={s.renameButtons}>
            <Pressable onPress={() => setRenaming(null)} style={s.textBtn} accessibilityRole="button">
              <T v="headline" c={color.ink2}>
                Cancel
              </T>
            </Pressable>
            <Pressable onPress={saveName} style={s.textBtn} accessibilityRole="button">
              <T v="headline">Save</T>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          <View style={s.head}>
            <T v="headline" numberOfLines={2}>
              {a.kind === 'photo' ? 'Photo' : a.name}
            </T>
            <T v="foot" c={color.ink2}>
              {metaOf(a)}
            </T>
            {words ? (
              <T v="foot" c={color.ink2}>
                {words}
              </T>
            ) : null}
          </View>
          {actionsFor(a, playingId === a.id, display).map((x) => (
            <Pressable
              key={x.key}
              onPress={() => act(x.key)}
              disabled={busy}
              style={({ pressed }) => [s.row, pressed && s.pressed]}
              accessibilityRole="button">
              <Icon name={x.icon} size={22} c={x.danger ? color.red : color.ink} />
              <T v="body" c={x.danger ? color.red : color.ink}>
                {x.label}
              </T>
            </Pressable>
          ))}
        </>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  busy: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.white,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  head: { paddingHorizontal: SIDE, paddingVertical: 8, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: SIDE },
  pressed: { backgroundColor: color.fill },
  renameBox: { paddingHorizontal: SIDE, gap: 12, paddingVertical: 8 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: color.fill,
  },
  input: { flex: 1, fontFamily: font.regular, fontSize: 17, color: color.ink, paddingVertical: 0 },
  renameButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  textBtn: { height: 44, paddingHorizontal: 14, justifyContent: 'center' },
});
