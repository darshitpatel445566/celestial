import { RichText, useBridgeState, useEditorBridge } from '@10play/tentap-editor';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Keyboard, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { Icon } from '../ui/Icon';
import { useReadingBarSpace } from '../ui/ReadAloud';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import { TASK_START } from './noteTasks';
import { BAR_H, EditorBar, FormatPanel } from './EditorBar';
import { useNoteAttachments } from './useNoteAttachments';
import { celBridge, listenToNote, NOTE_DOC, type NoteEditor, type NoteEditorState } from './editor/bridge';
import { editorHtml } from './editor/editorHtml';
import {
  QUIET_MENU,
  titleHtml,
  type CelMessage,
  type NoteContent,
  type NoteFont,
  type NoteInit,
} from './editor/protocol';
import { handleSharedMessage } from './editor/shared';
import { captureExtras, finishCapture, leaveCapture, useCapture } from './captureIn';
import { FolderSheet, NewFolderSheet, rememberFolder } from './FolderSheet';
import { lastKeyboardHeight, useKeyboardOverlap } from './keyboard';
import { folderPath, uuid } from './model';
import { draftPreview, readDraft, spaceOf, useQuick, writeDraft } from './quick';
import { singleUrl } from './linkMeta';
import { textToHtml } from './shareText';
import {
  appendToNote,
  createFolder,
  createNote,
  INBOX_ID,
  isEmptyDraft,
  listFolders,
  listTemplates,
  moveAttachments,
  purgeNotes,
  TASKS_ID,
  TEMPLATES_ID,
  type NoteRow,
} from './sql';
import { changeNotes, useNotesQuery } from './store';
import { openNoteLink } from './openNote';
import { CHIPS_H, TemplateChips, TemplatePartSheet } from './TemplateSheets';
import { fillPart, fillTemplate } from './templates';
import { byUse, notePartUse, noteTemplateUse } from './templateUse';

/**
 * "Write a quick note…" on Notes home (lands in Inbox) and in a folder (lands there). Opening the
 * Notes tab gets the card ready, so tapping this opens it at once with the keyboard up.
 */
export function QuickPill({ bottom: base, folderId, from }: { bottom: number; folderId: string; from: string }) {
  // Above the Read aloud bar while something is being read.
  const bottom = base + useReadingBarSpace();
  const warmUp = useQuick((s) => s.warmUp);
  const show = useQuick((s) => s.show);
  const preview = useQuick((s) => s.previews[spaceOf(folderId)]);
  useEffect(() => {
    warmUp();
  }, [warmUp]);
  return (
    <Pressable
      onPress={() => {
        tick();
        show(folderId, from);
      }}
      style={({ pressed }) => [s.pill, { bottom }, pressed && s.pillPressed]}
      accessibilityRole="button"
      accessibilityLabel={preview ? `Quick note, not saved yet: ${preview}` : 'Write a quick note'}>
      <Icon name="pencil-outline" size={20} c={color.ink2} />
      <T v="sub" c={preview ? color.ink : color.ink2} numberOfLines={1} style={s.flex}>
        {preview || 'Write a quick note…'}
      </T>
      <Pressable
        onPress={() => {
          tick();
          show(folderId, from, { record: true });
        }}
        hitSlop={10}
        style={({ pressed }) => [s.pillMic, pressed && s.pillPressed]}
        accessibilityRole="button"
        accessibilityLabel="Record a voice note"
        accessibilityHint="Opens the quick note and records; it is saved when you press Send">
        <Icon name="microphone-outline" size={21} c={color.ink} />
      </Pressable>
    </Pressable>
  );
}

/** In the root layout, over every screen: the quick card, once Notes has been opened. */
export function QuickNoteHost() {
  const warm = useQuick((s) => s.warm);
  const session = useQuick((s) => s.session);
  if (!warm) return null;
  return <QuickCard key={session} />;
}

/** Title, chip and a line of text; it grows with the writing up to the room above the keyboard. */
const MIN_EDITOR = 104;
/** A capture's row above the writing (Paste link, Keep screenshot). */
const CAPTURE_H = 40;

/**
 * The quick card: the same editor as a note (title, text, Format, checklist, undo, redo) in a card
 * above the keyboard, and Send. It stays alive while closed, so it opens at once and an unsent
 * draft is still there next time (and after the app closes).
 */
function QuickCard() {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const open = useQuick((s) => s.open);
  const place = useQuick((s) => s.folder);
  const placeName = useQuick((s) => s.from);
  const keyboardSoon = useQuick((s) => s.keyboardSoon);
  const showToast = useUi((s) => s.showToast);
  const folders = useNotesQuery('folders', listFolders).data;
  // This card's draft: Notes' or Tasks' (a card is made afresh when it changes).
  const [space] = useState(() => useQuick.getState().space);
  const [draft] = useState(() => readDraft(space));
  // The id the note will have: voice notes recorded here are kept under it until Send.
  const [noteId] = useState(() => draft?.noteId ?? uuid());
  const [picked, setPicked] = useState(draft?.folder);
  /** Picked with the chip: the writing goes at the end of this note instead of a new one. */
  const [into, setInto] = useState<{ id: string; title: string } | null>(null);
  const capture = useCapture();
  const [panel, setPanel] = useState(false);
  const [picking, setPicking] = useState(false);
  const [naming, setNaming] = useState(false);
  const [insertingTemplate, setInsertingTemplate] = useState(false);
  const [contentHeight, setContentHeight] = useState(0);
  const templateRows = useNotesQuery('templates', listTemplates).data;
  const templates = useMemo(() => byUse(templateRows ?? []), [templateRows]);
  const { box, overlap } = useKeyboardOverlap();

  const exists = (id: string | undefined): id is string => !!id && !!folders?.some((f) => f.id === id);
  const folderId = exists(picked) ? picked : exists(place) ? place : INBOX_ID;
  const label = into ? `Into “${into.title || 'Untitled'}”` : folders ? folderPath(folders, folderId) : 'Inbox';

  // The writing as last sent by the page, its font, and a folder picked with the chip.
  const live = useRef({
    content: draft as NoteContent | null,
    font: (draft?.font ?? 'sans') as NoteFont,
    picked: draft?.folder,
  });
  const flushes = useRef({ seq: 0, waiting: new Map<number, (c: NoteContent) => void>() });

  const [init] = useState<NoteInit>(() => ({ date: '', folder: 'Inbox', font: draft?.font ?? 'sans', mode: 'quick' }));
  const bridges = useMemo(() => [NOTE_DOC, celBridge(init)], [init]);
  const editor = useEditorBridge({
    customSource: editorHtml,
    bridgeExtensions: bridges,
    initialContent: titleHtml(draft?.title ?? '') + (draft?.html || '<p></p>'),
    autofocus: false,
    avoidIosKeyboard: true,
  }) as NoteEditor;
  const state = useBridgeState(editor) as NoteEditorState;

  // The chip says where the note will land.
  useEffect(() => {
    if (state.isReady) editor.cel({ cmd: 'folder', label });
  }, [label, state.isReady, editor]);

  /** Every change is kept as the draft, so closing the card (or the app) loses nothing. */
  const keep = (c: NoteContent) => {
    live.current.content = c;
    const quick = useQuick.getState();
    if (isEmptyDraft(c)) {
      writeDraft(null, space);
      quick.setPreview('', space);
    } else {
      writeDraft({ ...c, font: live.current.font, folder: live.current.picked, noteId }, space);
      quick.setPreview(draftPreview(c), space);
    }
  };

  /** Asks the page for its latest writing and waits for it (a moment at most). */
  const flush = () =>
    new Promise<NoteContent | null>((resolve) => {
      const f = flushes.current;
      const n = ++f.seq;
      const timer = setTimeout(() => {
        f.waiting.delete(n);
        resolve(live.current.content);
      }, 700);
      f.waiting.set(n, (c) => {
        clearTimeout(timer);
        resolve(c);
      });
      editor.cel({ cmd: 'flush', id: n });
    });

  const stopTyping = () => {
    setPanel(false);
    editor.blur();
    Keyboard.dismiss();
  };

  const close = () => {
    stopTyping();
    useQuick.getState().hide();
    // From a capture: back to the app it came from (the writing stays as the draft).
    leaveCapture(null);
  };

  // Voice notes (the mic in the bar): recorded into the card, played, made into text, as in a note.
  const att = useNoteAttachments({
    noteId,
    editor,
    ready: state.isReady,
    blur: stopTyping,
    latestHtml: () => live.current.content?.html ?? draft?.html ?? '',
  });

  const onMessage = (m: CelMessage) => {
    if (att.handle(m)) return;
    switch (m.type) {
      case 'cel-content': {
        const { flushId, ...c } = m.payload;
        keep(c);
        if (flushId !== undefined) {
          flushes.current.waiting.get(flushId)?.(c);
          flushes.current.waiting.delete(flushId);
        }
        return;
      }
      case 'cel-height':
        setContentHeight(m.payload);
        return;
      case 'cel-chip':
        stopTyping();
        setPicking(true);
        return;
      case 'cel-search':
      case 'cel-ask':
        // The keyboard makes way for the sheet.
        stopTyping();
        handleSharedMessage(m, editor);
        return;
      case 'cel-nl-open': {
        // A link chip (pasted in): the card closes (the draft stays) and that note opens.
        const { note, section } = m.payload;
        close();
        void openNoteLink(note, { section }, { from: 'Notes' });
        return;
      }
      default:
        handleSharedMessage(m, editor);
    }
  };
  const onMessageRef = useRef(onMessage);
  useEffect(() => {
    onMessageRef.current = onMessage;
  });
  useEffect(() => listenToNote(editor, (m) => onMessageRef.current(m)), [editor]);

  // Opened with the pill's mic: recording starts at once (no keyboard first); the voice note then
  // waits in the card with everything else until Send.
  const recordSoon = useQuick((s) => s.recordSoon);
  useEffect(() => {
    if (!open || !state.isReady || !recordSoon) return;
    useQuick.setState({ recordSoon: false });
    att.start('record');
  }, [open, state.isReady, recordSoon, att]);

  // Opening puts the caret in: the title of a new note, or the end of a draft. The keyboard follows.
  useEffect(() => {
    if (!open || !state.isReady || useQuick.getState().recordSoon) return;
    const c = live.current.content;
    const where = c && !isEmptyDraft(c) ? 'end' : 'start';
    const id = setTimeout(() => editor.focus(where), 60);
    // Again once the screen has settled (a capture brings Celestial forward first), so the keyboard is up.
    const again = setTimeout(() => editor.focus(null), 450);
    return () => {
      clearTimeout(id);
      clearTimeout(again);
    };
  }, [open, state.isReady, editor]);

  // Brought forward with the card open (a capture from another app): the caret again, so the keyboard comes up.
  useEffect(() => {
    if (!open || !state.isReady) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') t = setTimeout(() => editor.focus(null), 150);
    });
    return () => {
      sub.remove();
      if (t) clearTimeout(t);
    };
  }, [open, state.isReady, editor]);

  // Back closes the Format panel, then the card.
  const panelRef = useRef(panel);
  const closeRef = useRef(close);
  useEffect(() => {
    panelRef.current = panel;
    closeRef.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (panelRef.current) setPanel(false);
      else closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, [open]);
  // The Format panel goes when the keyboard comes back (a tap in the text).
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (panelRef.current) setPanel(false);
    });
    return () => sub.remove();
  }, []);

  const openFormat = () => {
    if (panel) {
      setPanel(false);
      editor.focus(null);
      return;
    }
    editor.blur();
    Keyboard.dismiss();
    setPanel(true);
  };

  const setFont = (f: NoteFont) => {
    editor.cel({ cmd: 'font', font: f });
    live.current.font = f;
    const c = live.current.content;
    if (c && !isEmptyDraft(c)) writeDraft({ ...c, font: f, folder: live.current.picked, noteId }, space);
  };

  const pick = (id: string) => {
    setPicking(false);
    setInto(null);
    setPicked(id);
    live.current.picked = id;
    const c = live.current.content;
    if (c && !isEmptyDraft(c)) writeDraft({ ...c, font: live.current.font, folder: id, noteId }, space);
    editor.focus(null);
  };

  const makeFolder = async (name: string, parent: string | null, folderColor?: string) => {
    setNaming(false);
    const f = await changeNotes((db) => createFolder(db, name, parent, uuid(), { color: folderColor }));
    rememberFolder(f.id);
    pick(f.id);
  };

  /** The empty card becomes a copy of the template (placeholders filled in), the caret where writing starts. */
  const startFromTemplate = (t: NoteRow) => {
    const filled = fillTemplate(t, new Date());
    editor.cel({ cmd: 'template', title: filled.title, html: filled.html });
    if (t.font !== live.current.font) setFont(t.font);
    noteTemplateUse(t.id);
    editor.focus(null);
  };

  /** The template button: a template (all of it, or one part) at the cursor. */
  const addFromTemplate = (t: NoteRow, part: number) => {
    setInsertingTemplate(false);
    const html = fillPart(t.html, part, new Date());
    if (html.trim()) {
      editor.cel({ cmd: 'insertBlocks', html });
      notePartUse(t, part);
    }
    editor.focus(null);
  };

  /** Saves the note where the chip says, then a fresh card waits for the next one. Undo brings it back. */
  const send = async () => {
    const got = await flush();
    if (!got || isEmptyDraft(got)) return;
    // A capture's note takes its page's title when none is written.
    const c = !got.title.trim() && useCapture.getState().title ? { ...got, title: useCapture.getState().title } : got;
    const id = noteId;
    const target = folderId;
    const where = label;
    const font = live.current.font;
    const kept = live.current.picked;
    if (into) {
      await sendInto(c, into);
      return;
    }
    try {
      const extra = await captureExtras(id);
      await changeNotes((db) => createNote(db, { id, folderId: target, font, ...c, html: c.html + extra }));
    } catch (e) {
      logProblem('Saving a quick note', e);
      showToast('Couldn’t save the note. Try again.', undefined, 'alert-circle-outline');
      return;
    }
    tick();
    rememberFolder(target);
    writeDraft(null, space);
    const quick = useQuick.getState();
    quick.setPreview('', space);
    stopTyping();
    quick.hide();
    quick.reset();
    if (leaveCapture(where)) return;
    showToast(
      `Saved in ${where}`,
      () => {
        // Back to a draft: its voice notes go with it (under a new id: the old one is erased).
        const again = uuid();
        changeNotes(async (db) => {
          await moveAttachments(db, id, again);
          await purgeNotes(db, [id]);
        }).catch((e) => logProblem('Undoing a quick note', e));
        writeDraft({ ...c, font, folder: kept, noteId: again }, space);
        quick.setPreview(draftPreview(c), space);
        quick.reset();
      },
      'check',
    );
  };

  /** Send into a note picked with the chip: the writing (and its voice notes) goes at its end. */
  const sendInto = async (c: NoteContent, n: { id: string; title: string }) => {
    const where = `“${n.title || 'Untitled'}”`;
    try {
      const extra = await captureExtras(n.id);
      const html = (c.title.trim() ? textToHtml(c.title.trim()) : '') + c.html + extra;
      const ok = await changeNotes(async (db) => {
        await moveAttachments(db, noteId, n.id);
        return appendToNote(db, n.id, html);
      });
      if (!ok) throw new Error('That note is gone');
    } catch (e) {
      logProblem('Adding a quick note to a note', e);
      showToast('Couldn’t add it to that note. Try again.', undefined, 'alert-circle-outline');
      return;
    }
    tick();
    writeDraft(null, space);
    const quick = useQuick.getState();
    quick.setPreview('', space);
    stopTyping();
    quick.hide();
    quick.reset();
    if (leaveCapture(where)) return;
    showToast(`Added to ${where}`, undefined, 'check');
  };

  /** No link came with a capture: the one copied (Share → Copy link) goes in. */
  const pasteLink = async () => {
    const url = singleUrl((await Clipboard.getStringAsync().catch(() => '')) ?? '');
    if (!url) {
      showToast('Copy the link first (Share → Copy link), then tap Paste link.', undefined, 'link-variant');
      return;
    }
    editor.cel({ cmd: 'insertBlocks', html: textToHtml(url) });
    useCapture.setState({ url });
    editor.focus(null);
  };

  /** ⤢: the writing becomes a full note where the chip says, and opens with the caret at its end. */
  const expand = async () => {
    const c = await flush();
    const quick = useQuick.getState();
    const target = folderId;
    stopTyping();
    quick.hide();
    if (!c || isEmptyDraft(c)) {
      router.push({ pathname: '/note', params: { folder: target, from: placeName } });
      return;
    }
    const id = noteId;
    try {
      const extra = await captureExtras(id);
      await changeNotes((db) =>
        createNote(db, { id, folderId: target, font: live.current.font, ...c, html: c.html + extra }),
      );
      finishCapture();
    } catch (e) {
      logProblem('Opening a quick note full size', e);
      showToast('Couldn’t open the note. Try again.', undefined, 'alert-circle-outline');
      return;
    }
    rememberFolder(target);
    writeDraft(null, space);
    quick.setPreview('', space);
    quick.reset();
    router.push({ pathname: '/note', params: { id, from: placeName, focus: 'end' } });
  };

  // From the Tasks page: an empty card starts as a checklist (title first; Enter goes to its first line).
  const taskStart = useRef(false);
  useEffect(() => {
    if (!open || folderId !== TASKS_ID || !state.isReady || state.celEmpty !== true || taskStart.current) return;
    taskStart.current = true;
    editor.cel({ cmd: 'template', title: '', html: TASK_START, caret: 'title' });
  }, [open, folderId, state.isReady, state.celEmpty, editor]);

  const empty = state.isReady ? !!state.celEmpty : !draft || isEmptyDraft(draft);
  // Nothing written yet: the templates as chips at the top of the card (as on a full note).
  const showChips =
    state.isReady && state.celEmpty === true && templates.length > 0 && folderId !== TEMPLATES_ID && !capture.active;
  // A capture: Paste link (when no link came) and Keep screenshot (when a picture came), small, on top.
  const captureRow = capture.active && (!!capture.shot || !capture.url);
  const panelHeight = Math.max(240, lastKeyboardHeight() - insets.bottom);
  const cardBottom = panel
    ? panelHeight + insets.bottom + 8
    : overlap > 0
      ? overlap + 8
      : keyboardSoon
        ? lastKeyboardHeight() + 8
        : insets.bottom + 12;
  // The card grows up to the top of the screen; past that the writing scrolls inside it.
  const room = Math.max(
    MIN_EDITOR,
    Math.floor(
      windowHeight -
        insets.top -
        12 -
        cardBottom -
        BAR_H -
        8 -
        (showChips ? CHIPS_H : 0) -
        (captureRow ? CAPTURE_H : 0),
    ),
  );
  const editorHeight = Math.min(room, Math.max(MIN_EDITOR, contentHeight));
  useEffect(() => {
    if (state.isReady) editor.cel({ cmd: 'room', height: room });
  }, [room, state.isReady, editor]);

  const fade = useAnimatedStyle(() => ({ opacity: withTiming(open ? 1 : 0, { duration: open ? 160 : 120 }) }));
  const rise = useAnimatedStyle(() => ({
    opacity: withTiming(open ? 1 : 0, { duration: open ? 160 : 120 }),
    transform: [{ translateY: withTiming(open ? 0 : 24, { duration: 180 }) }],
  }));

  return (
    <View
      ref={box}
      style={StyleSheet.absoluteFill}
      pointerEvents={open ? 'box-none' : 'none'}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      <Animated.View style={[StyleSheet.absoluteFill, fade]}>
        {/* A capture shows the screen it came from behind the card. */}
        {capture.active && capture.shot ? (
          <Image
            source={{ uri: capture.shot.uri }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            accessible={false}
          />
        ) : null}
        <View style={[StyleSheet.absoluteFill, s.dim]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close quick note" />
      </Animated.View>
      <Animated.View style={[s.card, { bottom: cardBottom }, rise]} accessibilityViewIsModal={open}>
        {showChips ? <TemplateChips templates={templates} onPick={startFromTemplate} inset={14} /> : null}
        {captureRow ? (
          <View style={s.captureRow}>
            {!capture.url ? (
              <Pressable
                onPress={() => void pasteLink()}
                hitSlop={6}
                style={({ pressed }) => [s.captureChip, pressed && s.expandPressed]}
                accessibilityRole="button"
                accessibilityLabel="Paste link">
                <Icon name="link-variant" size={16} c={color.ink2} />
                <T v="foot" c={color.ink2} numberOfLines={1}>
                  {capture.app ? `No link from ${capture.app} · Paste link` : 'Paste link'}
                </T>
              </Pressable>
            ) : null}
            <View style={s.flex} />
            {capture.shot ? (
              <Pressable
                onPress={() => {
                  tick();
                  useCapture.setState({ keepShot: !capture.keepShot });
                }}
                hitSlop={6}
                style={({ pressed }) => [s.captureChip, capture.keepShot && s.captureOn, pressed && s.expandPressed]}
                accessibilityRole="switch"
                accessibilityState={{ checked: capture.keepShot }}
                accessibilityLabel="Keep screenshot">
                <Icon
                  name={capture.keepShot ? 'checkbox-marked' : 'checkbox-blank-outline'}
                  size={16}
                  c={capture.keepShot ? color.ink : color.ink2}
                />
                <T v="foot" c={capture.keepShot ? color.ink : color.ink2}>
                  Keep screenshot
                </T>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <View style={{ height: editorHeight }}>
          <RichText editor={editor} menuItems={Platform.OS === 'android' ? QUIET_MENU : undefined} />
          {!state.isReady ? <View style={[StyleSheet.absoluteFill, s.starting]} /> : null}
          <Pressable
            onPress={() => {
              tick();
              expand().catch((e) => logProblem('Opening a quick note full size', e));
            }}
            hitSlop={6}
            style={({ pressed }) => [s.expand, pressed && s.expandPressed]}
            accessibilityRole="button"
            accessibilityLabel="Open as a full note">
            <Icon name="arrow-expand" size={18} c={color.ink} />
          </Pressable>
        </View>
        <EditorBar
          plain
          formatOpen={panel}
          canUndo={!!state.celCanUndo}
          canRedo={!!state.celCanRedo}
          checklistOn={state.celList === 'task'}
          quoteOn={!!state.celQuote}
          inTable={!!state.celInTable}
          onFormat={openFormat}
          onChecklist={() => editor.cel({ cmd: 'list', kind: 'task' })}
          onQuote={() => editor.cel({ cmd: 'quote' })}
          onIndent={(dir) => editor.cel({ cmd: 'indent', dir })}
          onRecord={() => att.start('record')}
          onTable={() => editor.cel({ cmd: 'table' })}
          onTemplate={() => {
            // The keyboard makes way for the sheet; the caret's place is kept for the part.
            stopTyping();
            setInsertingTemplate(true);
          }}
          onUndo={() => editor.cel({ cmd: 'undo' })}
          onRedo={() => editor.cel({ cmd: 'redo' })}
          trailing={
            <Pressable
              onPress={send}
              disabled={empty}
              style={({ pressed }) => [s.send, empty && s.off, pressed && s.sendPressed]}
              accessibilityRole="button"
              accessibilityLabel={`Save note in ${label}`}
              accessibilityState={{ disabled: empty }}>
              <Icon name="arrow-up" size={22} c={color.ink} />
            </Pressable>
          }
        />
      </Animated.View>
      {panel ? (
        <View style={[s.panelBox, { paddingBottom: insets.bottom }]}>
          <FormatPanel
            height={panelHeight}
            state={state}
            onStyle={(st) => editor.cel({ cmd: 'style', style: st })}
            onMark={(mk) => editor.cel({ cmd: 'mark', mark: mk })}
            onList={(kind) => editor.cel({ cmd: 'list', kind })}
            onQuote={() => editor.cel({ cmd: 'quote' })}
            onFont={setFont}
            onClose={openFormat}
          />
        </View>
      ) : null}
      <TemplatePartSheet
        visible={insertingTemplate}
        templates={templates}
        onPick={addFromTemplate}
        onClose={() => {
          setInsertingTemplate(false);
          editor.focus(null);
        }}
      />
      <FolderSheet
        visible={picking}
        title="Save this in"
        folders={folders ?? []}
        current={into ? undefined : folderId}
        onPick={pick}
        currentNote={into?.id}
        onPickNote={(n) => {
          setPicking(false);
          setInto(n);
          editor.focus(null);
        }}
        onNewFolder={() => {
          setPicking(false);
          setNaming(true);
        }}
        onClose={() => {
          setPicking(false);
          editor.focus(null);
        }}
      />
      <NewFolderSheet visible={naming} folders={folders ?? []} onCreate={makeFolder} onClose={() => setNaming(false)} />
      {open ? att.ui : null}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  pill: {
    position: 'absolute',
    left: 16,
    right: 20 + 60 + 10,
    height: 52,
    borderRadius: 26,
    // White with an edge and a shadow, so it stands out from the grey cards scrolling under it.
    backgroundColor: color.bg,
    borderWidth: 1,
    borderColor: color.line,
    elevation: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
  },
  pillPressed: { backgroundColor: color.fillStrong },
  pillMic: { width: 40, height: 40, marginRight: -8, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  dim: { backgroundColor: 'rgba(29,27,58,0.28)' },
  captureRow: { height: CAPTURE_H, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  captureChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 15,
    backgroundColor: color.fill,
    flexShrink: 1,
  },
  captureOn: { backgroundColor: color.yellowSoft },
  card: {
    position: 'absolute',
    left: 10,
    right: 10,
    backgroundColor: color.bg,
    borderRadius: 20,
    paddingTop: 6,
    paddingBottom: 2,
    overflow: 'hidden',
    elevation: 10,
    shadowColor: color.ink,
    shadowOpacity: 0.2,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
  },
  starting: { backgroundColor: color.bg },
  expand: {
    position: 'absolute',
    top: 4,
    right: 6,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: color.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandPressed: { backgroundColor: color.fillStrong },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: color.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendPressed: { backgroundColor: color.yellowDeep },
  off: { opacity: 0.4 },
  panelBox: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color.fill },
});
