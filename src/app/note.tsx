import { CoreBridge, RichText, useBridgeState, useEditorBridge, type BridgeState, type EditorBridge } from '@10play/tentap-editor';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Clipboard, Keyboard, Linking, Pressable, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { BAR_H, DeletedBar, EditorBar, FormatPanel, ReadBar } from '../notes/EditorBar';
import { celBridge, listenToNote, type CelInstance } from '../notes/editor/bridge';
import { editorHtml } from '../notes/editor/editorHtml';
import { titleHtml, type CelMessage, type CelState, type NoteContent, type NoteFont, type NoteInit } from '../notes/editor/protocol';
import { FolderSheet, NewFolderSheet, rememberFolder } from '../notes/FolderSheet';
import { lastKeyboardHeight, useKeyboardOverlap } from '../notes/keyboard';
import { displayTitle, folderPath, headerDate, uuid } from '../notes/model';
import { GOLD_TEXT } from '../notes/rows';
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
import { AddChoices, type AddChoice } from '../ui/AddMenu';
import { Icon } from '../ui/Icon';
import { PopupMenu, useAnchor } from '../ui/popups';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';

type Params = { id?: string; folder?: string; from?: string; deleted?: string };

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

type Editor = EditorBridge & CelInstance;
type EditorState = BridgeState & Partial<CelState>;

/** The note page's own document: the title line first, then the text. */
const NOTE_DOC = CoreBridge.extendExtension({ content: 'noteTitle block+' });

function NoteEditing({
  id,
  isNew,
  from,
  folders,
  initial,
  deletedAt = null,
}: {
  id: string;
  isNew: boolean;
  from: string;
  folders: Folder[];
  initial: Initial;
  /** Opened from Recently deleted: read only, with Recover and Delete now */
  deletedAt?: number | null;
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
  const [adding, setAdding] = useState(false);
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
  }) as Editor;
  const state = useBridgeState(editor) as EditorState;

  // The chip follows moves and renames.
  const chip = folderPath(folders, folderId);
  useEffect(() => {
    if (state.isReady) editor.cel({ cmd: 'folder', label: chip });
  }, [chip, state.isReady, editor]);

  // A new note starts with the caret in its title (and the keyboard up).
  const focusedOnce = useRef(false);
  useEffect(() => {
    if (isNew && state.isReady && !focusedOnce.current) {
      focusedOnce.current = true;
      editor.focus('start');
    }
  }, [isNew, state.isReady, editor]);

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
      case 'cel-open':
        if (/^(https?:|mailto:|tel:)/i.test(m.payload)) Linking.openURL(m.payload).catch(() => {});
        return;
      case 'cel-haptic':
        tick();
        return;
      case 'cel-copy':
        if (!m.payload.copied) Clipboard.setString(m.payload.text);
        showToast('Copied', undefined, 'content-copy');
        return;
      case 'cel-paste':
        Clipboard.getString()
          .then((text) => {
            if (text) editor.cel({ cmd: 'insertText', text });
            else showToast('Nothing to paste', undefined, 'clipboard-outline');
          })
          .catch((e) => logProblem('Reading the clipboard', e));
        return;
    }
  };
  const onMessageRef = useRef(onMessage);
  useEffect(() => {
    onMessageRef.current = onMessage;
  });
  useEffect(() => listenToNote(editor, (m) => onMessageRef.current(m)), [editor]);

  /** Leaving: the last words are saved; an empty note disappears; a new one says where it went. */
  const finish = async () => {
    const c = await flush();
    await writes.current;
    try {
      if (c && isEmptyDraft(c)) {
        if (live.current.created) {
          const db = await notesDb();
          await purgeNotes(db, [id]);
        }
      } else if (isNew && live.current.created) {
        showToast(`Saved in ${label(live.current.folderId)}`, undefined, 'check');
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

  const done = () => {
    setPanel(false);
    editor.blur();
    Keyboard.dismiss();
  };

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

  const makeFolder = async (name: string) => {
    setNaming(false);
    const f = await changeNotes((db) => createFolder(db, name, null, uuid()));
    rememberFolder(f.id);
    await moveTo(f.id);
  };

  const setFont = async (f: NoteFont) => {
    editor.cel({ cmd: 'font', font: f });
    live.current.font = f;
    if (live.current.created) await changeNotes((db) => setNoteFont(db, id, f));
  };

  const del = async () => {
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
          await changeNotes((db) => purgeNotes(db, [id]));
          showToast('Deleted for good', undefined, 'delete-outline');
          router.back();
        },
      },
    ]);
  };

  const share = async () => {
    const c = await flush();
    if (!c || isEmptyDraft(c)) return;
    Share.share({ message: [c.title, c.text].filter(Boolean).join('\n\n') }).catch(() => {});
  };

  const add = (choice: AddChoice) => {
    if (choice === 'note') {
      const title = latest.current ? displayTitle(latest.current) : 'Note';
      router.push({ pathname: '/note', params: { folder: live.current.folderId, from: title.slice(0, 24) } });
    } else {
      router.push({ pathname: '/edit', params: { kind: choice } });
    }
  };

  const typing = !readOnly && (!!state.isFocused || panel);
  const keyboardUp = overlap > 0 && !panel;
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

      <View style={s.flex}>
        <RichText editor={editor} />
        {!state.isReady ? <Preview initial={initial} folder={chip} /> : null}
      </View>

      {readOnly ? (
        <DeletedBar
          folder={folders.some((f) => f.id === folderId) ? label(folderId) : 'Inbox'}
          daysLeft={daysLeft(deletedAt ?? Date.now())}
          onRecover={recover}
          onDelete={eraseNow}
        />
      ) : typing ? (
        <EditorBar
          formatOpen={panel}
          canUndo={!!state.celCanUndo}
          canRedo={!!state.celCanRedo}
          checklistOn={state.celList === 'task'}
          onFormat={openFormat}
          onChecklist={() => editor.cel({ cmd: 'list', kind: 'task' })}
          onUndo={() => editor.cel({ cmd: 'undo' })}
          onRedo={() => editor.cel({ cmd: 'redo' })}
          onPlus={() => setAdding(true)}
        />
      ) : (
        <ReadBar onShare={share} onPlus={() => setAdding(true)} />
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
          { key: 'move', label: 'Move to folder', icon: 'folder-move-outline' },
          { key: 'share', label: 'Share', icon: 'share-variant-outline' },
          { key: 'delete', label: 'Delete', icon: 'delete-outline', danger: true, dividerBefore: true },
        ]}
        onSelect={(k) => {
          if (k === 'move') openMove();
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
      <NewFolderSheet
        visible={naming}
        folders={folders}
        onCreate={(name) => makeFolder(name)}
        onClose={() => setNaming(false)}
      />
      <AddChoices
        visible={adding}
        bottom={(keyboardUp ? overlap : insets.bottom) + BAR_H + 8}
        noteFolder={label(folderId)}
        onPick={add}
        onClose={() => setAdding(false)}
      />
    </View>
  );
}

/** The note as plain text while its editor starts, so opening never shows a blank page. */
function Preview({ initial, folder }: { initial: Initial; folder: string }) {
  const lines = useMemo(
    () =>
      initial.html
        .replace(/<\/(p|h1|h2|h3|li)>/g, '\n')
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

function Loading() {
  const insets = useSafeAreaInsets();
  return <View style={[s.root, { paddingTop: insets.top }]} />;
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
});
