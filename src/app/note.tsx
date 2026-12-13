import { RichText, useBridgeState, useEditorBridge } from '@10play/tentap-editor';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Keyboard, Platform, Pressable, Share, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { minutesOf, ymd } from '../lib/dates';
import { fmtDay, fmtTime } from '../lib/format';
import { logProblem } from '../lib/problems';
import { nextRing } from '../lib/schedule';
import { useStore, useUi } from '../lib/store';
import type { Item } from '../lib/types';
import { BAR_H, DeletedBar, EditorBar, FormatPanel, ReadButtons } from '../notes/EditorBar';
import { celBridge, listenToNote, NOTE_DOC, type NoteEditor, type NoteEditorState } from '../notes/editor/bridge';
import { editorHtml } from '../notes/editor/editorHtml';
import {
  QUIET_MENU,
  titleHtml,
  type CelMessage,
  type HighlightNote,
  type LinkedItem,
  type NoteContent,
  type NoteFont,
  type NoteInit,
} from '../notes/editor/protocol';
import { handleSharedMessage } from '../notes/editor/shared';
import { FolderSheet, NewFolderSheet, rememberFolder } from '../notes/FolderSheet';
import { lastKeyboardHeight, useKeyboardOverlap } from '../notes/keyboard';
import { HighlightNoteSheet } from '../notes/HighlightNoteSheet';
import { LinkSheet } from '../notes/LinkSheet';
import { displayTitle, folderPath, headerDate, uuid } from '../notes/model';
import { dropUnused, eraseFilesOf } from '../notes/files';
import { NotePlusButton, NotePlusMenu, type NotePlusChoice } from '../notes/NotePlus';
import { GOLD_TEXT } from '../notes/rows';
import { SidePanelButton } from '../notes/SidePanel';
import {
  createFolder,
  createNote,
  daysLeft,
  getNote,
  INBOX_ID,
  isEmptyDraft,
  listFolders,
  moveNotes,
  purgeNotes,
  recoverNotes,
  saveNote,
  setNoteFont,
  trashNotes,
  type Folder,
  type NoteRow,
} from '../notes/sql';
import { changeNotes, notesChanged, notesDb, useNotesQuery } from '../notes/store';
import { useNoteAttachments } from '../notes/useNoteAttachments';
import { Icon } from '../ui/Icon';
import { PopupMenu, useAnchor } from '../ui/popups';
import {
  hideReadingBar,
  onReading,
  readAloud,
  readingNow,
  stopReading,
  useIsReading,
  useNoteOnScreen,
  useReadingBarSpace,
} from '../ui/ReadAloud';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';

// focus=end: opened from the quick card's ⤢, so the caret goes back to the end of the writing.
// attach=record|camera: a voice note or photo note from the yellow +, the recorder or camera opening first.
type Params = { id?: string; folder?: string; from?: string; deleted?: string; focus?: string; find?: string; attach?: string };

/** A note: new from + (lands in Inbox or the folder it was made in), or one from a list. */
export default function NoteScreen() {
  const params = useLocalSearchParams<Params>();
  const [start] = useState(() => {
    const now = Date.now();
    return {
      id: params.id ?? uuid(),
      isNew: !params.id,
      folderId: params.folder || INBOX_ID,
      now,
    };
  });
  const [note, setNote] = useState<NoteRow | null | 'missing'>(null);
  useEffect(() => {
    if (start.isNew) return;
    let alive = true;
    notesDb()
      .then((db) => getNote(db, start.id))
      .then((n) => alive && setNote(n && (n.deletedAt === null) !== (params.deleted === '1') ? n : 'missing'))
      .catch((e) => {
        logProblem('Opening a note', e);
        if (alive) setNote('missing');
      });
    return () => {
      alive = false;
    };
  }, [start, params.deleted]);

  const folders = useNotesQuery('folders', listFolders).data;
  const from = params.from || 'Notes';
  if (!folders) return <Loading />;
  if (start.isNew) {
    const folderId = folders.some((f) => f.id === start.folderId) ? start.folderId : INBOX_ID;
    return (
      <NoteEditing
        id={start.id}
        isNew
        from={from}
        folders={folders}
        initial={{ title: '', html: '', folderId, font: 'sans', updatedAt: start.now }}
        attach={params.attach === 'record' || params.attach === 'camera' ? params.attach : undefined}
      />
    );
  }
  if (note === 'missing') return <Missing from={from} />;
  if (!note) return <Loading />;
  return (
    <NoteEditing
      id={note.id}
      isNew={false}
      from={from}
      folders={folders}
      initial={note}
      deletedAt={params.deleted === '1' ? note.deletedAt : null}
      focusEnd={params.focus === 'end'}
      findFirst={params.find}
    />
  );
}

type Initial = Pick<NoteRow, 'title' | 'html' | 'folderId' | 'font' | 'updatedAt'>;

/** The part of the stack navigator this screen uses to save before it closes. */
type Leaving = {
  addListener: (
    type: 'beforeRemove',
    listener: (e: { preventDefault: () => void; data: { action: object } }) => void
  ) => () => void;
  dispatch: (action: object) => void;
};

function NoteEditing({
  id,
  isNew,
  from,
  folders,
  initial,
  deletedAt = null,
  focusEnd = false,
  findFirst,
  attach,
}: {
  id: string;
  isNew: boolean;
  from: string;
  folders: Folder[];
  initial: Initial;
  /** Opened from Recently deleted: read only, with Recover and Delete now */
  deletedAt?: number | null;
  /** Typing goes on at the end (a quick note opened full size) */
  focusEnd?: boolean;
  /** Opened from Search: Find in note shows these words */
  findFirst?: string;
  /** A voice note or photo note: the recorder or camera opens first */
  attach?: 'record' | 'camera';
}) {
  const readOnly = deletedAt !== null;
  const insets = useSafeAreaInsets();
  const navigation = useNavigation() as unknown as Leaving;
  const showToast = useUi((s) => s.showToast);
  const [folderId, setFolderId] = useState(initial.folderId);
  const [created, setCreated] = useState(!isNew);
  const [panel, setPanel] = useState(false);
  const [moving, setMoving] = useState(false);
  const [naming, setNaming] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [linking, setLinking] = useState(false);
  const [hlNote, setHlNote] = useState<HighlightNote | null>(null);
  // Find in note: the words (null: closed), and what the page found.
  const [finding, setFinding] = useState<string | null>(null);
  const [found, setFound] = useState({ count: 0, index: -1 });
  // From ⋯ the keyboard comes up to type; from Search the matches show first.
  const [findTyping, setFindTyping] = useState(false);
  const menu = useAnchor<'more'>();
  const { box, overlap } = useKeyboardOverlap();

  // What the note is now, for saving and for leaving.
  const live = useRef({
    folderId: initial.folderId,
    font: initial.font as NoteFont,
    created: !isNew,
    // A deleted note opened to look at is never saved.
    leaving: readOnly,
  });
  const latest = useRef<NoteContent | null>(null);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const flushes = useRef({ seq: 0, waiting: new Map<number, (c: NoteContent) => void>() });

  const label = (fid: string) => folderPath(folders, fid);

  const [init] = useState<NoteInit>(() => ({
    date: headerDate(initial.updatedAt),
    folder: folderPath(folders, initial.folderId),
    font: initial.font,
  }));
  const bridges = useMemo(() => [NOTE_DOC, celBridge(init)], [init]);
  const editor = useEditorBridge({
    customSource: editorHtml,
    bridgeExtensions: bridges,
    initialContent: titleHtml(initial.title) + (initial.html || '<p></p>'),
    autofocus: false,
    avoidIosKeyboard: true,
    editable: !readOnly,
  }) as NoteEditor;
  const state = useBridgeState(editor) as NoteEditorState;

  // Photos, scans, files and voice notes. A voice note or photo note from the yellow + opens the
  // recorder or camera first; backing out of it with nothing added leaves the empty note.
  const attachFlow = useRef(!!attach);
  const att = useNoteAttachments({
    noteId: id,
    editor,
    blur: done,
    latestHtml: () => latest.current?.html ?? initial.html,
    onFlowEnd: (added) => {
      if (!attachFlow.current) return;
      attachFlow.current = false;
      if (added === 0 && isNew && !live.current.created) router.back();
    },
  });
  const attachedOnce = useRef(false);
  useEffect(() => {
    if (!attach || readOnly || !state.isReady || attachedOnce.current) return;
    attachedOnce.current = true;
    att.start(attach);
  }, [attach, readOnly, state.isReady, att]);

  // The chip follows moves and renames.
  const chip = folderPath(folders, folderId);
  useEffect(() => {
    if (state.isReady) editor.cel({ cmd: 'folder', label: chip });
  }, [chip, state.isReady, editor]);

  // A new note starts with the caret in its title (and the keyboard up); a quick note opened full
  // size goes on at the end.
  const focusedOnce = useRef(false);
  useEffect(() => {
    if ((isNew || focusEnd) && !attach && state.isReady && !focusedOnce.current) {
      focusedOnce.current = true;
      editor.focus(isNew ? 'start' : 'end');
    }
  }, [isNew, focusEnd, attach, state.isReady, editor]);

  // Reminders and alarms made from this note show as blue chips beside its folder.
  const allItems = useStore((st) => st.items);
  const linked = useMemo(
    () => allItems.filter((i) => i.noteId === id).map((i): LinkedItem => ({ id: i.id, kind: i.kind, label: linkLabel(i) })),
    [allItems, id]
  );
  useEffect(() => {
    if (state.isReady) editor.cel({ cmd: 'links', items: linked });
  }, [linked, state.isReady, editor]);

  /** Saves in order; an empty note is never written. */
  const save = (c: NoteContent) => {
    latest.current = c;
    writes.current = writes.current
      .then(async () => {
        if (isEmptyDraft(c)) return;
        const db = await notesDb();
        if (!live.current.created) {
          await createNote(db, { id, folderId: live.current.folderId, font: live.current.font, ...c });
          live.current.created = true;
          setCreated(true);
          notesChanged();
        } else {
          await saveNote(db, id, c);
        }
      })
      .catch((e) => logProblem('Saving a note', e));
  };

  /** Asks the page for its latest text and waits for it (a moment at most). */
  const flush = () =>
    new Promise<NoteContent | null>((resolve) => {
      const f = flushes.current;
      const n = ++f.seq;
      const timer = setTimeout(() => {
        f.waiting.delete(n);
        resolve(latest.current);
      }, 700);
      f.waiting.set(n, (c) => {
        clearTimeout(timer);
        resolve(c);
      });
      editor.cel({ cmd: 'flush', id: n });
    });

  const onMessage = (m: CelMessage) => {
    if (att.handle(m)) return;
    switch (m.type) {
      case 'cel-content': {
        const { flushId, ...content } = m.payload;
        if (!readOnly) save(content);
        if (flushId !== undefined) {
          flushes.current.waiting.get(flushId)?.(content);
          flushes.current.waiting.delete(flushId);
        }
        return;
      }
      case 'cel-chip':
        if (!readOnly) openMove();
        return;
      case 'cel-height':
        return;
      case 'cel-item':
        done();
        router.push({ pathname: '/edit', params: { id: m.payload, fromNote: '1' } });
        return;
      case 'cel-search':
      case 'cel-ask':
        // The keyboard makes way for the sheet.
        done();
        handleSharedMessage(m, editor);
        return;
      case 'cel-find':
        setFound(m.payload);
        return;
      case 'cel-hl-note':
        // The note on a highlight: the keyboard makes way for its sheet.
        done();
        setHlNote(m.payload);
        return;
      case 'cel-read':
        // Read aloud from the page's menu or the ⋯ menu: this note's lines, highlighted as they're said.
        done();
        readAloud({
          noteId: id,
          title: displayTitle({
            title: latest.current?.title ?? initial.title,
            text: latest.current?.text ?? m.payload.blocks.join('\n'),
          }),
          ...m.payload,
        });
        return;
      default:
        handleSharedMessage(m, editor);
    }
  };
  const onMessageRef = useRef(onMessage);
  useEffect(() => {
    onMessageRef.current = onMessage;
  });
  useEffect(() => listenToNote(editor, (m) => onMessageRef.current(m)), [editor]);

  // Find in note: opened from Search with its words, or from ⋯.
  const foundFirst = useRef(false);
  useEffect(() => {
    if (state.isReady && findFirst && !foundFirst.current) {
      foundFirst.current = true;
      setFinding(findFirst);
    }
  }, [state.isReady, findFirst]);
  useEffect(() => {
    if (finding === null || !state.isReady) return;
    const t = setTimeout(() => editor.cel({ cmd: 'find', query: finding }), 150);
    return () => clearTimeout(t);
  }, [finding, state.isReady, editor]);
  const closeFind = () => {
    setFinding(null);
    setFindTyping(false);
    setFound({ count: 0, index: -1 });
    editor.cel({ cmd: 'findEnd' });
  };

  // Read aloud: the words being said light up in this note, and stay lit when it is opened again.
  useNoteOnScreen(id, from);
  const beingRead = useIsReading(id);
  useEffect(() => {
    if (!state.isReady) return;
    const now = readingNow();
    if (now && now.noteId === id) {
      const mark = now.mark ?? { block: 0, sentence: [0, 0] as [number, number] };
      editor.cel({ cmd: 'readResume', start: now.start, ...mark });
    }
    return onReading((e) => {
      if (e.noteId !== id) return;
      if (e.kind === 'mark') editor.cel({ cmd: 'readMark', ...e.mark });
      else if (e.kind === 'follow') editor.cel({ cmd: 'readFollow' });
      else editor.cel({ cmd: 'readEnd' });
    });
  }, [state.isReady, editor, id]);

  /** Leaving: the last words are saved; an empty note disappears; a new one says where it went. */
  const finish = async () => {
    const c = await flush();
    await writes.current;
    try {
      if (c && isEmptyDraft(c)) {
        // Nothing kept: files added and then removed go too.
        await eraseFilesOf([id]);
        if (live.current.created) {
          const db = await notesDb();
          await purgeNotes(db, [id]);
        }
      } else {
        // Files removed from the note go now (Undo worked until here).
        if (c) await dropUnused(id, c.html);
        if (isNew && live.current.created) showToast(`Saved in ${label(live.current.folderId)}`, undefined, 'check');
      }
    } catch (e) {
      logProblem('Closing a note', e);
    }
    notesChanged();
  };

  useEffect(() => {
    const sub = navigation.addListener('beforeRemove', (e) => {
      if (live.current.leaving) return;
      e.preventDefault();
      live.current.leaving = true;
      Keyboard.dismiss();
      finish().finally(() => navigation.dispatch(e.data.action));
    });
    return sub;
    // finish reads refs only; one listener for the screen's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  // However the page closes, every list shows the note as it is now.
  useEffect(() => () => notesChanged(), []);

  // Going to the background saves too (the phone may close the app there).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active' && !live.current.leaving) flush().catch(() => {});
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The Format panel closes when the keyboard comes back (a tap in the text).
  const panelRef = useRef(panel);
  useEffect(() => {
    panelRef.current = panel;
  }, [panel]);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (panelRef.current) setPanel(false);
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!panelRef.current) return false;
      setPanel(false);
      return true;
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

  function done() {
    setPanel(false);
    editor.blur();
    Keyboard.dismiss();
  }

  function openMove() {
    editor.blur();
    Keyboard.dismiss();
    setPanel(false);
    setMoving(true);
  }

  const moveTo = async (fid: string) => {
    setMoving(false);
    setFolderId(fid);
    live.current.folderId = fid;
    if (live.current.created) await changeNotes((db) => moveNotes(db, [id], fid));
    showToast(isNew ? `This note now saves to ${label(fid)}.` : `Moved to ${label(fid)}`, undefined, 'folder-outline');
  };

  const makeFolder = async (name: string, parent: string | null, folderColor: string) => {
    setNaming(false);
    const f = await changeNotes((db) => createFolder(db, name, parent, uuid(), { color: folderColor }));
    rememberFolder(f.id);
    await moveTo(f.id);
  };

  const setFont = async (f: NoteFont) => {
    editor.cel({ cmd: 'font', font: f });
    live.current.font = f;
    if (live.current.created) await changeNotes((db) => setNoteFont(db, id, f));
  };

  const del = async () => {
    // A note that goes to Recently deleted stops being read.
    if (readingNow()?.noteId === id) stopReading();
    const c = await flush();
    await writes.current;
    live.current.leaving = true;
    if (live.current.created && !(c && isEmptyDraft(c))) {
      await changeNotes((db) => trashNotes(db, [id]));
      showToast(
        'Moved to Recently deleted',
        () => {
          changeNotes((db) => recoverNotes(db, [id])).catch((e) => logProblem('Undoing a delete', e));
        },
        'delete-outline'
      );
    } else if (live.current.created) {
      await eraseFilesOf([id]);
      await changeNotes((db) => purgeNotes(db, [id]));
    }
    router.back();
  };

  const recover = async () => {
    const where = await changeNotes((db) => recoverNotes(db, [id]));
    showToast(`Recovered to ${label(where[id] ?? INBOX_ID)}`, undefined, 'restore');
    router.back();
  };

  const eraseNow = () => {
    Alert.alert('Delete this note for good?', 'This can’t be undone.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete for good',
        style: 'destructive',
        onPress: async () => {
          await eraseFilesOf([id]);
          await changeNotes((db) => purgeNotes(db, [id]));
          showToast('Deleted for good', undefined, 'delete-outline');
          router.back();
        },
      },
    ]);
  };

  /** Reminder or alarm about this note: the note is saved first, so the link has something to open. */
  const remindAbout = async (kind: 'reminder' | 'alarm') => {
    const c = await flush();
    await writes.current;
    // No answer from the page (it may still be starting): a saved note is fine as it is.
    const empty = c ? isEmptyDraft(c) : !live.current.created;
    if (empty || !live.current.created) {
      showToast('Write something first, then add a reminder about it.', undefined, 'bell-outline');
      return;
    }
    done();
    const title = c ? displayTitle(c) : initial.title || 'Note';
    router.push({
      pathname: '/edit',
      params: { kind, note: id, title: title.slice(0, 80), fromNote: '1' },
    });
  };

  const pickPlus = (choice: NotePlusChoice) => {
    if (choice === 'link') {
      setLinking(true);
      return;
    }
    if (choice === 'reminder' || choice === 'alarm') {
      remindAbout(choice).catch((e) => logProblem('Adding a reminder to a note', e));
      return;
    }
    att.start(choice);
  };

  const addLink = (url: string, text?: string) => {
    setLinking(false);
    editor.cel({ cmd: 'link', url, text });
    editor.focus(null);
  };

  const share = async () => {
    const c = await flush();
    if (!c || isEmptyDraft(c)) return;
    Share.share({ message: [c.title, c.text].filter(Boolean).join('\n\n') }).catch(() => {});
  };

  const typing = !readOnly && (!!state.isFocused || panel);
  const keyboardUp = overlap > 0 && !panel;
  // The Read aloud bar steps aside while typing (the bar and keyboard need the bottom).
  useEffect(() => {
    hideReadingBar(typing || att.dictating);
    return () => hideReadingBar(false);
  }, [typing, att.dictating]);
  const barSpace = useReadingBarSpace();
  const panelHeight = Math.max(240, lastKeyboardHeight() - insets.bottom);

  return (
    <View ref={box} style={[s.root, { paddingTop: insets.top, paddingBottom: keyboardUp ? overlap : insets.bottom }]}>
      <View style={s.header}>
        <Pressable
          onPress={() => router.back()}
          style={s.back}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Back to ${from}`}>
          <Icon name="chevron-left" size={30} c={color.ink} />
          <T v="body" numberOfLines={1} style={s.backText}>
            {from}
          </T>
        </Pressable>
        <View style={s.headRight}>
          <SidePanelButton before={typing ? done : undefined} />
          {readOnly ? null : (
            <Pressable
              ref={menu.ref('more')}
              onPress={() => menu.show('more')}
              style={s.iconBtn}
              accessibilityRole="button"
              accessibilityLabel="More">
              <Icon name="dots-horizontal" size={24} c={color.ink} />
            </Pressable>
          )}
          {typing ? (
            <Pressable onPress={done} style={s.done} hitSlop={6} accessibilityRole="button">
              <T v="headline" c={GOLD_TEXT}>
                Done
              </T>
            </Pressable>
          ) : null}
        </View>
      </View>

      {finding !== null ? (
        <FindBar
          query={finding}
          found={found}
          autoFocus={findTyping}
          onChange={setFinding}
          onStep={(dir) => editor.cel({ cmd: 'findStep', dir })}
          onClose={closeFind}
        />
      ) : null}
      <View style={s.flex}>
        <RichText editor={editor} menuItems={Platform.OS === 'android' ? QUIET_MENU : undefined} />
        {!state.isReady ? <Preview initial={initial} folder={chip} /> : null}
      </View>

      {readOnly ? (
        <DeletedBar
          folder={folders.some((f) => f.id === folderId) ? label(folderId) : 'Inbox'}
          daysLeft={daysLeft(deletedAt ?? Date.now())}
          onRecover={recover}
          onDelete={eraseNow}
        />
      ) : att.dictating ? (
        att.bar
      ) : typing ? (
        <EditorBar
          formatOpen={panel}
          canUndo={!!state.celCanUndo}
          canRedo={!!state.celCanRedo}
          checklistOn={state.celList === 'task'}
          onFormat={openFormat}
          quoteOn={!!state.celQuote}
          inTable={!!state.celInTable}
          onChecklist={() => editor.cel({ cmd: 'list', kind: 'task' })}
          onQuote={() => editor.cel({ cmd: 'quote' })}
          onIndent={(dir) => editor.cel({ cmd: 'indent', dir })}
          onTable={() => editor.cel({ cmd: 'table' })}
          onUndo={() => editor.cel({ cmd: 'undo' })}
          onRedo={() => editor.cel({ cmd: 'redo' })}
          trailing={<NotePlusButton onPress={() => setPlusOpen(true)} />}
        />
      ) : (
        <ReadButtons
          bottom={insets.bottom + 16 + barSpace}
          onShare={share}
          plus={<NotePlusButton onPress={() => setPlusOpen(true)} style={s.readPlus} />}
        />
      )}
      {panel ? (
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
      ) : null}

      <PopupMenu
        anchor={menu.rectFor('more')}
        plain
        width={230}
        options={[
          beingRead
            ? { key: 'read', label: 'Stop reading', icon: 'stop-circle-outline' }
            : { key: 'read', label: 'Read aloud', icon: 'volume-high' },
          { key: 'find', label: 'Find in note', icon: 'magnify' },
          { key: 'move', label: 'Move to folder', icon: 'folder-move-outline' },
          { key: 'share', label: 'Share', icon: 'share-variant-outline' },
          { key: 'delete', label: 'Delete', icon: 'delete-outline', danger: true, dividerBefore: true },
        ]}
        onSelect={(k) => {
          if (k === 'find') {
            done();
            setFindTyping(true);
            setFinding((f) => f ?? '');
          } else if (k === 'read') {
            // The whole note, from its title.
            if (beingRead) stopReading();
            else editor.cel({ cmd: 'read', all: true });
          } else if (k === 'move') openMove();
          else if (k === 'share') share();
          else del();
        }}
        onClose={menu.close}
      />
      <FolderSheet
        visible={moving}
        title={isNew && !created ? 'Save this note in' : 'Move this note'}
        folders={folders}
        current={folderId}
        onPick={moveTo}
        onNewFolder={() => {
          setMoving(false);
          setNaming(true);
        }}
        onClose={() => setMoving(false)}
      />
      <HighlightNoteSheet
        note={hlNote}
        onSave={(hid, text) => {
          editor.cel({ cmd: 'hlNote', id: hid, note: text });
          setHlNote(null);
        }}
        onClose={() => setHlNote(null)}
      />
      <NewFolderSheet
        visible={naming}
        folders={folders}
        onCreate={makeFolder}
        onClose={() => setNaming(false)}
      />
      {att.ui}
      <NotePlusMenu
        visible={plusOpen}
        bottom={typing ? (keyboardUp ? overlap : insets.bottom) + BAR_H + 8 : insets.bottom + 16 + 52 + 10 + barSpace}
        onPick={pickPlus}
        onClose={() => setPlusOpen(false)}
      />
      <LinkSheet
        visible={linking}
        withText={!state.celHasSelection}
        onAdd={addLink}
        onClose={() => {
          setLinking(false);
          editor.focus(null);
        }}
      />
    </View>
  );
}

/** The note as plain text while its editor starts, so opening never shows a blank page. */
function Preview({ initial, folder }: { initial: Initial; folder: string }) {
  const lines = useMemo(
    () =>
      initial.html
        .replace(/<\/(p|h1|h2|h3|li|td|th)>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .split('\n')
        .filter((l) => l.trim())
        .slice(0, 30),
    [initial.html]
  );
  return (
    <View style={s.preview} pointerEvents="none">
      <T v="cap" c={color.ink2} style={s.previewDate}>
        {headerDate(initial.updatedAt)}
      </T>
      <T v="title" c={initial.title ? color.ink : '#8E8C9E'} style={s.previewTitle}>
        {initial.title || 'Title'}
      </T>
      <View style={s.previewChip}>
        <Icon name="folder-outline" size={15} c={color.yellowDeep} />
        <T v="footMedium">{folder}</T>
        <Icon name="chevron-down" size={14} c={color.ink2} />
      </View>
      {lines.map((l, i) => (
        <T key={i} v="body" style={s.previewLine} numberOfLines={3}>
          {l}
        </T>
      ))}
    </View>
  );
}

/** A blue chip's words: when it rings next ("Today, 8:00 PM", "Sun 6 Dec, 8:00 PM"), or Off. */
function linkLabel(item: Item): string {
  const next = item.enabled ? nextRing(item) : null;
  return next ? `${fmtDay(ymd(next.at))}, ${fmtTime(minutesOf(next.at))}` : 'Off';
}

function Loading() {
  const insets = useSafeAreaInsets();
  return <View style={[s.root, { paddingTop: insets.top }]} />;
}

/** Find in note: the words, how many there are and which is shown, next and previous, Done. */
function FindBar({
  query,
  found,
  autoFocus,
  onChange,
  onStep,
  onClose,
}: {
  query: string;
  found: { count: number; index: number };
  autoFocus: boolean;
  onChange: (q: string) => void;
  onStep: (dir: 1 | -1) => void;
  onClose: () => void;
}) {
  const none = !found.count;
  return (
    <View style={s.findBar}>
      <View style={s.findBox}>
        <Icon name="magnify" size={20} c={color.ink2} />
        <TextInput
          value={query}
          onChangeText={onChange}
          placeholder="Find in note"
          placeholderTextColor={color.ink2}
          style={s.findInput}
          autoFocus={autoFocus}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => onStep(1)}
          blurOnSubmit={false}
          accessibilityLabel="Find in note"
        />
        <T v="foot" c={color.ink2} tabular>
          {query.trim() ? (none ? 'None' : `${found.index + 1} of ${found.count}`) : ''}
        </T>
      </View>
      <Pressable
        onPress={() => onStep(-1)}
        disabled={none}
        style={s.findBtn}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="Previous match">
        <Icon name="chevron-up" size={26} c={none ? color.ink3 : color.ink} />
      </Pressable>
      <Pressable
        onPress={() => onStep(1)}
        disabled={none}
        style={s.findBtn}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="Next match">
        <Icon name="chevron-down" size={26} c={none ? color.ink3 : color.ink} />
      </Pressable>
      <Pressable onPress={onClose} style={s.findDone} hitSlop={6} accessibilityRole="button">
        <T v="headline" c={GOLD_TEXT}>
          Done
        </T>
      </Pressable>
    </View>
  );
}

function Missing({ from }: { from: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.back} accessibilityRole="button" accessibilityLabel={`Back to ${from}`}>
          <Icon name="chevron-left" size={30} c={color.ink} />
          <T v="body">{from}</T>
        </Pressable>
      </View>
      <T v="body" c={color.ink2} style={s.missing}>
        This note isn’t here any more. It may be in Recently deleted.
      </T>
    </View>
  );
}

const s = StyleSheet.create({
  findBar: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: SIDE, paddingRight: 8, paddingBottom: 6 },
  findBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: color.fill,
  },
  findInput: { flex: 1, minWidth: 0, fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 0 },
  findBtn: { width: 38, height: 40, alignItems: 'center', justifyContent: 'center' },
  findDone: { height: 40, justifyContent: 'center', paddingHorizontal: 6 },
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 2,
    paddingRight: 6,
  },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, maxWidth: 230, paddingRight: 8 },
  backText: { flexShrink: 1, marginLeft: -2 },
  headRight: { flexDirection: 'row', alignItems: 'center' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  done: { minHeight: 44, justifyContent: 'center', paddingLeft: 4, paddingRight: 10 },
  preview: { ...StyleSheet.absoluteFill, backgroundColor: color.bg, paddingHorizontal: SIDE },
  previewDate: { textAlign: 'center', marginTop: 2 },
  previewTitle: { marginTop: 10 },
  previewChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 30,
    paddingLeft: 8,
    paddingRight: 10,
    borderRadius: 15,
    backgroundColor: color.fill,
    marginTop: 8,
    marginBottom: 14,
  },
  previewLine: { fontFamily: font.regular, fontSize: 17, lineHeight: 24 },
  missing: { paddingHorizontal: SIDE, paddingTop: 24 },
  readPlus: { width: 52, height: 52, borderRadius: 26, elevation: 4 },
});
