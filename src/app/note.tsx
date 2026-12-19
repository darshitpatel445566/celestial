import { RichText, useBridgeState, useEditorBridge } from '@10play/tentap-editor';
import { router, useLocalSearchParams, useNavigation, useRoute } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Keyboard, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { useStore, useUi } from '../lib/store';
import type { QuickTask } from '../lib/types';
import { CardMenu, type CardAt } from '../notes/CardMenu';
import { itemCards, linkedToNote, taskCards } from '../notes/cards';
import { noteTasks, TASK_START } from '../notes/noteTasks';
import { TaskComposer } from '../tasks/TaskBar';
import { TaskFromSheet, type TaskFrom } from '../tasks/TaskFromSheet';
import { tickTask } from '../tasks/tick';
import { BAR_H, DeletedBar, EditorBar, FormatPanel, ReadButtons } from '../notes/EditorBar';
import { celBridge, listenToNote, NOTE_DOC, type NoteEditor, type NoteEditorState } from '../notes/editor/bridge';
import { editorHtml } from '../notes/editor/editorHtml';
import {
  QUIET_MENU,
  titleHtml,
  type CelMessage,
  type HighlightNote,
  type LinkCardAttrs,
  type NoteContent,
  type NoteLinkAttrs,
  type NoteFont,
  type NoteInit,
} from '../notes/editor/protocol';
import { handleSharedMessage } from '../notes/editor/shared';
import { FolderSheet, NewFolderSheet, rememberFolder } from '../notes/FolderSheet';
import { lastKeyboardHeight, useKeyboardOverlap } from '../notes/keyboard';
import { HighlightNoteSheet } from '../notes/HighlightNoteSheet';
import { LinkNoteSheet } from '../notes/LinkNoteSheet';
import { cardRefs, linkedNoteIds, noteName } from '../notes/links';
import { LinkSheet } from '../notes/LinkSheet';
import { displayTitle, folderPath, headerDate, uuid } from '../notes/model';
import { dropUnused, eraseFilesOf } from '../notes/files';
import { NotePlusButton, NotePlusMenu, type NotePlusChoice } from '../notes/NotePlus';
import { openNoteLink, openNoteScreens, useNoteJump, type NoteSpot } from '../notes/openNote';
import { GOLD_TEXT } from '../notes/rows';
import { SidePanelButton } from '../notes/SidePanel';
import { fillPart, fillTemplate, forNewNote, templateName } from '../notes/templates';
import { TemplateChips, TemplatePartSheet, TemplatePickSheet } from '../notes/TemplateSheets';
import { ReviseSheet } from '../notes/RevisionSheets';
import { byUse, notePartUse, noteTemplateUse } from '../notes/templateUse';
import {
  createFolder,
  createNote,
  daysLeft,
  backlinksOf,
  getNote,
  INBOX_ID,
  isEmptyDraft,
  listFolders,
  listTemplates,
  moveNotes,
  noteCards,
  noteLinkInfo,
  purgeNotes,
  recoverNotes,
  saveNote,
  setNoteFont,
  TEMPLATES_ID,
  TASKS_ID,
  setInTasks,
  tickNoteTask,
  trashNotes,
  type Folder,
  type NoteRow,
} from '../notes/sql';
import { changeNotes, notesChanged, notesDb, useNotesQuery } from '../notes/store';
import { useNoteAttachments } from '../notes/useNoteAttachments';
import { FindBar } from '../ui/FindBar';
import { Icon } from '../ui/Icon';
import { PopupMenu, useAnchor } from '../ui/popups';
import { openWebSearch } from '../ui/WebSearch';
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
// template=pick: From template on the yellow +, the list of templates opening first.
type Params = {
  id?: string;
  folder?: string;
  from?: string;
  deleted?: string;
  focus?: string;
  find?: string;
  attach?: string;
  template?: string;
  // section=<heading link id>: opened from a link to that part. link=<note id>: from "Linked from" in that note.
  section?: string;
  // tasks=1: opened from the Tasks page, so it shows its first checklist.
  tasks?: string;
  // task=<id>: opened from a task made from one of its paragraphs (or shown here as a card): shows it.
  task?: string;
  link?: string;
};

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
        initial={{ title: '', html: '', folderId, font: 'sans', updatedAt: start.now, inTasks: false }}
        attach={params.attach === 'record' || params.attach === 'camera' ? params.attach : undefined}
        pickTemplate={params.template === 'pick'}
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
      spotSection={params.section}
      spotLink={params.link}
      spotTasks={params.tasks === '1'}
      spotTask={params.task}
    />
  );
}

type Initial = Pick<NoteRow, 'title' | 'html' | 'folderId' | 'font' | 'updatedAt'> & { inTasks?: boolean };

/** The part of the stack navigator this screen uses to save before it closes. */
type Leaving = {
  addListener: ((
    type: 'beforeRemove',
    listener: (e: { preventDefault: () => void; data: { action: object } }) => void
  ) => () => void) &
    ((type: 'focus' | 'blur', listener: () => void) => () => void);
  dispatch: (action: object) => void;
  /** The stack: a link goes back to a note already open in it */
  getState: () => { index: number; routes: { key: string; name: string }[] } | undefined;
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
  pickTemplate = false,
  spotSection,
  spotLink,
  spotTasks,
  spotTask,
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
  /** From template: the list of templates opens first */
  pickTemplate?: boolean;
  /** Opened from a link to one of its parts: that heading's link id */
  spotSection?: string;
  /** Opened from "Linked from" in another note: that note's id (its link here is shown) */
  spotLink?: string;
  /** Opened from the Tasks page: show the first checklist */
  spotTasks?: boolean;
  /** Opened from a task made from one of its paragraphs: show that paragraph */
  spotTask?: string;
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
  // Link to a note (+): the sheet of notes to link.
  const [linkingNote, setLinkingNote] = useState(false);
  // A card's ⋯; a task linked to this note (its chip beside the folder), opened in its box.
  const [cardMenu, setCardMenu] = useState<CardAt | null>(null);
  const [taskOpen, setTaskOpen] = useState<QuickTask | null>(null);
  // + → Task: what the cursor is on (its words, its paragraph's place) and the note's name; then a new
  // task from it (the paragraph gets its Task mark once the task is added), or one of the tasks as a card.
  const [taskFrom, setTaskFrom] = useState<{ words: string; pos: number; name: string } | null>(null);
  const [taskNew, setTaskNew] = useState<{ text: string; pos: number } | null>(null);
  const [pickingTask, setPickingTask] = useState(false);
  const [hlNote, setHlNote] = useState<HighlightNote | null>(null);
  // Templates: the list to start from (From template), and the one to put a part in from (+).
  const [pickingTemplate, setPickingTemplate] = useState(pickTemplate);
  const [insertingTemplate, setInsertingTemplate] = useState(false);
  const templateRows = useNotesQuery('templates', listTemplates).data;
  const templates = useMemo(() => byUse(templateRows ?? []), [templateRows]);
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
    ready: state.isReady && !readOnly,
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
    if ((isNew || focusEnd) && !attach && !pickTemplate && state.isReady && !focusedOnce.current) {
      focusedOnce.current = true;
      // A new note in the Tasks folder starts as a checklist: the title first, Enter goes to its first line.
      if (isNew && folderId === TASKS_ID) editor.cel({ cmd: 'template', title: '', html: TASK_START, caret: 'title' });
      editor.focus(isNew ? 'start' : 'end');
    }
  }, [isNew, focusEnd, attach, pickTemplate, state.isReady, editor, folderId]);

  // The page knows when the keyboard is up: with it down, a tap on a link or a quote's source line
  // opens it (reading); with it up, the tap places the caret (typing).
  useEffect(() => {
    if (!state.isReady || Platform.OS === 'web') return;
    editor.cel({ cmd: 'kb', up: Keyboard.isVisible() });
    const shown = Keyboard.addListener('keyboardDidShow', () => editor.cel({ cmd: 'kb', up: true }));
    const hidden = Keyboard.addListener('keyboardDidHide', () => editor.cel({ cmd: 'kb', up: false }));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [state.isReady, editor]);

  // An empty note (nothing at all in it) offers the templates; they go with the first letter and
  // come back if everything is cleared again.
  const showTemplateChips =
    !readOnly && state.isReady && state.celEmpty === true && folderId !== TEMPLATES_ID && templates.length > 0;

  /** A new note becomes a copy of the template (placeholders filled in), the caret where writing starts. */
  const startFromTemplate = (t: NoteRow) => {
    setPickingTemplate(false);
    const filled = fillTemplate(t, new Date());
    editor.cel({ cmd: 'template', title: filled.title, html: filled.html });
    if (t.font !== live.current.font) void setFont(t.font);
    noteTemplateUse(t.id);
    focusedOnce.current = true;
    editor.focus(null);
  };

  /** A template (all of it, or one part) at the cursor. */
  const addFromTemplate = (t: NoteRow, part: number) => {
    setInsertingTemplate(false);
    const html = fillPart(t.html, part, new Date());
    if (!html.trim()) return;
    editor.cel({ cmd: 'insertBlocks', html });
    notePartUse(t, part);
    editor.focus(null);
  };

  // Reminders and alarms made from (or linked to) this note, and its tasks: blue chips beside its folder.
  const allItems = useStore((st) => st.items);
  const allTasks = useStore((st) => st.tasks);
  const linked = useMemo(() => linkedToNote(id, allItems, allTasks), [allItems, allTasks, id]);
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
      case 'cel-item': {
        done();
        // A task linked to this note opens in its box, here; an alarm or reminder in its editor.
        const task = useStore.getState().tasks.find((t) => t.id === m.payload);
        if (task) setTaskOpen(task);
        else router.push({ pathname: '/edit', params: { id: m.payload, fromNote: '1' } });
        return;
      }
      case 'cel-task-from': {
        const { text, pos, direct } = m.payload;
        done();
        // From the text menu: the task box opens with the selected words. From + → Task: the choices.
        if (direct) setTaskNew({ text, pos });
        else {
          const c = latest.current;
          setTaskFrom({ words: text, pos, name: noteName({ title: c?.title ?? initial.title ?? '', text: c?.text ?? '' }) });
        }
        return;
      }
      case 'cel-task-mark': {
        done();
        const task = useStore.getState().tasks.find((t) => t.id === m.payload.id);
        setCardMenu({ kind: 'task', ref: m.payload.id, label: task?.text || 'Task', pos: m.payload.pos, mark: true, done: !!task?.done });
        return;
      }
      case 'cel-task-tick':
        tickTask(m.payload.id, m.payload.done);
        return;
      case 'cel-card-open': {
        const { kind, ref } = m.payload;
        if (kind === 'task') {
          done();
          const task = useStore.getState().tasks.find((t) => t.id === ref);
          if (task) setTaskOpen(task);
          else showToast('That task was deleted.', undefined, 'delete-outline');
          return;
        }
        if (kind === 'note') {
          void flush().then(() => openNoteLink(ref, {}, here()));
          return;
        }
        done();
        if (!useStore.getState().items.some((i) => i.id === ref)) {
          showToast(`That ${kind} was deleted.`, undefined, 'delete-outline');
          return;
        }
        router.push({ pathname: '/edit', params: { id: ref, fromNote: '1' } });
        return;
      }
      case 'cel-card-tick':
        tickCard(m.payload.note, m.payload.index);
        return;
      case 'cel-card-more':
        done();
        setCardMenu({ ...m.payload, done: m.payload.kind === 'task' && !!useStore.getState().tasks.find((t) => t.id === m.payload.ref)?.done });
        return;
      case 'cel-search':
        // The keyboard makes way for the sheet. Add to note in it puts the words under the line they
        // were looked up from.
        done();
        openWebSearch(m.payload, {
          noteId: id,
          anchor: 'lookup',
          title: displayTitle({ title: latest.current?.title ?? initial.title, text: latest.current?.text ?? '' }),
        });
        return;
      case 'cel-ask':
        // The keyboard makes way for the sheet.
        done();
        handleSharedMessage(m, editor);
        return;
      case 'cel-find':
        setFound(m.payload);
        return;
      case 'cel-nl-open':
        // A link chip: that note opens (at the part). What was typed here is saved first.
        done();
        void flush().then(() => openNoteLink(m.payload.note, { section: m.payload.section }, here()));
        return;
      case 'cel-backlink-open':
        // "Linked from": that note opens at its link to this one.
        void flush().then(() => openNoteLink(m.payload, { link: id }, here()));
        return;
      case 'cel-tasks-toggle':
        toggleTasks().catch((e) => logProblem('Showing a note on the Tasks page', e));
        return;
      case 'cel-goto-missing':
        if (m.payload === 'tasks') return;
        showToast(
          m.payload === 'section' ? 'That part isn’t in this note any more.' : 'The link isn’t in this note any more.',
          undefined,
          'information-outline'
        );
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
        handleSharedMessage(m, editor, { noteId: id, label: 'Note' });
    }
  };
  /** This note, for opening a linked one: Back goes to it, and its name is the way back. */
  function here() {
    return {
      id,
      nav: navigation,
      from: displayTitle({ title: latest.current?.title ?? initial.title, text: latest.current?.text ?? '' }),
      goHere: (spot: NoteSpot) => editor.cel({ cmd: 'goTo', section: spot.section ?? null, link: spot.link ?? null }),
    };
  }

  /** "Linked from" at the bottom, the names on this note's link chips, and what its cards show, as they are now. */
  const refreshLinks = () => {
    if (readOnly) return;
    notesDb()
      .then(async (db) => {
        const html = latest.current?.html ?? initial.html;
        const ids = linkedNoteIds(html);
        const cards = cardRefs(html);
        const [items, info, notes] = await Promise.all([backlinksOf(db, id), noteLinkInfo(db, ids), noteCards(db, cards.notes)]);
        editor.cel({ cmd: 'backlinks', items });
        if (info.length) editor.cel({ cmd: 'nlData', items: info });
        if (notes.length || cards.items.length || cards.tasks.length) {
          const st = useStore.getState();
          editor.cel({ cmd: 'cardData', notes, items: itemCards(cards.items, st.items), tasks: taskCards(cards.tasks, st.tasks, st.items) });
        }
      })
      .catch((e) => logProblem('Reading the links to a note', e));
  };

  /**
   * A task ticked on a note's card in this note: done in that note (Undo puts it back). Not while
   * that note is open behind this one: its page would write its own copy back over the tick.
   */
  const tickCard = (noteId: string, index: number) => {
    const resend = () => refreshLinksRef.current();
    if ([...openNoteScreens.values()].some((n) => n === noteId)) {
      showToast('That note is open behind this one: tick it there.', undefined, 'information-outline');
      resend();
      return;
    }
    tick();
    changeNotes(async (db) => {
      const n = await getNote(db, noteId);
      const words = n ? (noteTasks(n.html).find((t) => t.index === index)?.text ?? '') : '';
      return (await tickNoteTask(db, noteId, index, true)) ? words : null;
    })
      .then((words) => {
        resend();
        if (words === null) return;
        showToast(
          `Done · ${words || 'Task'}`,
          () => {
            changeNotes((db) => tickNoteTask(db, noteId, index, false))
              .then(resend)
              .catch((e) => logProblem('Unticking a task', e));
          },
          'check'
        );
      })
      .catch((e) => logProblem('Ticking a task on a card', e));
  };
  const refreshLinksRef = useRef(refreshLinks);
  useEffect(() => {
    refreshLinksRef.current = refreshLinks;
  });
  useEffect(() => {
    if (state.isReady) refreshLinksRef.current();
  }, [state.isReady]);

  // Opened from a link: once the page is ready it shows that part (or that link), unfolded and flashed.
  const spotShown = useRef(false);
  useEffect(() => {
    if (!state.isReady || spotShown.current || (!spotSection && !spotLink && !spotTasks && !spotTask)) return;
    spotShown.current = true;
    setTimeout(
      () => editor.cel({ cmd: 'goTo', section: spotSection ?? null, link: spotLink ?? null, tasks: !!spotTasks, task: spotTask ?? null }),
      150
    );
  }, [state.isReady, spotSection, spotLink, spotTasks, spotTask, editor]);

  // Tasks or alarms changed (ticked, renamed, deleted) while this note is open: its cards and Task marks follow.
  useEffect(() => {
    if (!state.isReady || readOnly) return;
    const refs = cardRefs(latest.current?.html ?? initial.html);
    if (!refs.tasks.length && !refs.items.length) return;
    const st = useStore.getState();
    editor.cel({ cmd: 'cardData', notes: [], items: itemCards(refs.items, st.items), tasks: taskCards(refs.tasks, st.tasks, st.items) });
  }, [allTasks, allItems, state.isReady, readOnly, editor, initial.html]);

  // "Show in Tasks" above its checklists: shown on the page once it is ready, and kept up to date.
  // On the Tasks page: put there, or in the Tasks folder (a new note there too) and not taken off.
  const [inTasks, setInTasksOn] = useState(() => !!initial.inTasks || (isNew && folderId === TASKS_ID));
  const onTasks = inTasks;
  useEffect(() => {
    if (state.isReady) editor.cel({ cmd: 'tasksFlag', show: !readOnly && folderId !== TEMPLATES_ID, on: onTasks });
  }, [state.isReady, readOnly, folderId, onTasks, editor]);
  const [revising, setRevising] = useState(false);
  const openRevise = async () => {
    // A new note is saved first, so there is something to revise.
    await flush();
    await writes.current;
    if (!live.current.created) {
      showToast('Write something first, then revise it');
      return;
    }
    done();
    setRevising(true);
  };

  const toggleTasks = async () => {
    // A new note is saved first, so there is something to show.
    await flush();
    await writes.current;
    if (!live.current.created) return;
    const next = !inTasks;
    await changeNotes((db) => setInTasks(db, id, next));
    setInTasksOn(next);
    showToast(next ? 'Shown on the Tasks page' : 'Taken off the Tasks page', () => {
      void changeNotes((db) => setInTasks(db, id, !next)).then(() => setInTasksOn(!next));
    }, 'checkbox-marked-outline');
  };

  // Each note screen says which note it has open, so a link to it goes back here rather than opening it twice.
  const route = useRoute();
  useEffect(() => {
    openNoteScreens.set(route.key, id);
    return () => {
      openNoteScreens.delete(route.key);
    };
  }, [route.key, id]);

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
  // Back from another screen (the browser, a PDF, a photo), Android gives the note its focus back
  // with the keyboard down: that is reading, so it reads (no typing bar, links open).
  useEffect(() => {
    let away = false;
    const left = navigation.addListener('blur', () => {
      away = true;
    });
    const back = navigation.addListener('focus', () => {
      if (!away) return;
      away = false;
      if (!Keyboard.isVisible() && !panelRef.current) editor.blur();
      // Links may have changed elsewhere; and a link back here may want a part (or a link) shown.
      refreshLinksRef.current();
      const j = useNoteJump.getState();
      if (j.jump?.id === id) {
        const spot = j.jump;
        j.set(null);
        editor.cel({ cmd: 'goTo', section: spot.section ?? null, link: spot.link ?? null });
      }
    });
    return () => {
      left();
      back();
    };
  }, [navigation, editor, id]);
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
    if (choice === 'task') {
      // The page says what the cursor is on; the choices open with it.
      done();
      editor.cel({ cmd: 'taskFrom' });
      return;
    }
    if (choice === 'noteLink') {
      // The keyboard makes way for the list of notes; the caret's place is kept for the link.
      done();
      setLinkingNote(true);
      return;
    }
    if (choice === 'template') {
      done();
      setInsertingTemplate(true);
      return;
    }
    if (choice === 'reminder' || choice === 'alarm') {
      remindAbout(choice).catch((e) => logProblem('Adding a reminder to a note', e));
      return;
    }
    att.start(choice);
  };

  /** Link to a note: the chip goes in where the caret was (at the end if the note was only being read). */
  const addNoteLink = (link: NoteLinkAttrs) => {
    setLinkingNote(false);
    editor.cel({ cmd: 'noteLink', link });
    editor.focus(null);
  };

  /** A card where the caret was: a note's, an alarm's or a reminder's; its data follows. */
  const addCard = (card: LinkCardAttrs) => {
    setLinkingNote(false);
    editor.cel({ cmd: 'linkCard', card });
    editor.focus(null);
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

  /** A copy of this note in Templates (without its photos, scans and voice notes; boxes unticked). */
  const saveAsTemplate = async () => {
    const c = await flush();
    if (!c || isEmptyDraft(c)) {
      showToast('Write something first, then save it as a template.', undefined, 'file-document-outline');
      return;
    }
    try {
      await changeNotes((db) =>
        createNote(db, {
          id: uuid(),
          folderId: TEMPLATES_ID,
          font: live.current.font,
          title: c.title,
          html: forNewNote(c.html),
          text: c.text,
          checks: c.checks,
          checked: 0,
        })
      );
      showToast(`Saved as a template: “${templateName(c)}”`, undefined, 'file-document-multiple-outline');
    } catch (e) {
      logProblem('Saving a note as a template', e);
      showToast('Couldn’t save the template', undefined, 'alert-circle-outline');
    }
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
              onPress={() => remindAbout('reminder').catch((e) => logProblem('Adding a reminder to a note', e))}
              style={s.iconBtn}
              accessibilityRole="button"
              accessibilityLabel="Remind me about this note">
              <Icon name="bell-plus-outline" size={23} c={color.ink} />
            </Pressable>
          )}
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

      {showTemplateChips ? <TemplateChips templates={templates} onPick={startFromTemplate} /> : null}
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
          onRecord={() => pickPlus('record')}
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
          ...(folderId === TEMPLATES_ID
            ? []
            : [
                onTasks
                  ? { key: 'tasks', label: 'Take off Tasks', icon: 'checkbox-blank-off-outline' as const }
                  : { key: 'tasks', label: 'Show in Tasks', icon: 'checkbox-marked-outline' as const },
              ]),
          ...(folderId === TEMPLATES_ID ? [] : [{ key: 'revise', label: 'Revise…', icon: 'calendar-sync' as const }]),
          { key: 'share', label: 'Share', icon: 'share-variant-outline' },
          ...(folderId === TEMPLATES_ID
            ? []
            : [{ key: 'template', label: 'Save as template', icon: 'file-document-multiple-outline' as const }]),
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
          else if (k === 'tasks') toggleTasks().catch((e) => logProblem('Showing a note on the Tasks page', e));
          else if (k === 'revise') openRevise().catch((e) => logProblem('Opening revision', e));
          else if (k === 'share') share();
          else if (k === 'template') void saveAsTemplate();
          else del();
        }}
        onClose={menu.close}
      />
      <ReviseSheet noteId={id} visible={revising} onClose={() => setRevising(false)} />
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
      <TemplatePickSheet
        visible={pickingTemplate && state.isReady && templateRows !== undefined}
        templates={templates}
        onPick={startFromTemplate}
        onClose={() => {
          setPickingTemplate(false);
          // None picked: an empty note, the caret in its title as usual.
          if (!focusedOnce.current) {
            focusedOnce.current = true;
            editor.focus('start');
          }
        }}
      />
      <TemplatePartSheet
        visible={insertingTemplate}
        templates={templates}
        onPick={addFromTemplate}
        onClose={() => setInsertingTemplate(false)}
      />
      <NotePlusMenu
        visible={plusOpen}
        bottom={typing ? (keyboardUp ? overlap : insets.bottom) + BAR_H + 8 : insets.bottom + 16 + 52 + 10 + barSpace}
        onPick={pickPlus}
        onClose={() => setPlusOpen(false)}
      />
      <LinkNoteSheet
        visible={linkingNote}
        noteId={id}
        onPick={addNoteLink}
        onCard={addCard}
        onClose={() => {
          setLinkingNote(false);
          editor.focus(null);
        }}
      />
      <CardMenu
        card={cardMenu}
        onClose={() => setCardMenu(null)}
        onAct={(act, c) => {
          if (c.kind === 'task') {
            const task = useStore.getState().tasks.find((t) => t.id === c.ref);
            if (act === 'done') tickTask(c.ref, !c.done);
            else if (act === 'open') {
              if (task) setTaskOpen(task);
              else showToast('That task was deleted.', undefined, 'delete-outline');
            } else if (c.mark) editor.cel({ cmd: 'unmarkTask', id: c.ref });
            else editor.cel({ cmd: 'cardRemove', ref: c.ref, pos: c.pos });
            return;
          }
          if (act === 'open') {
            if (c.kind === 'note') void flush().then(() => openNoteLink(c.ref, {}, here()));
            else if (useStore.getState().items.some((i) => i.id === c.ref)) router.push({ pathname: '/edit', params: { id: c.ref, fromNote: '1' } });
            else showToast(`That ${c.kind} was deleted.`, undefined, 'delete-outline');
          } else if (act === 'link') editor.cel({ cmd: 'cardToLink', ref: c.ref, pos: c.pos });
          else editor.cel({ cmd: 'cardRemove', ref: c.ref, pos: c.pos });
        }}
      />
      <TaskComposer
        visible={!!taskOpen || !!taskNew}
        editing={taskOpen}
        initial={taskNew ? { text: taskNew.text, noteId: id } : null}
        onAdded={(tid) => {
          // A paragraph's task: the paragraph gets its Task mark.
          if (taskNew && taskNew.pos >= 0) editor.cel({ cmd: 'markTask', id: tid, pos: taskNew.pos });
        }}
        onClose={() => {
          setTaskOpen(null);
          setTaskNew(null);
        }}
      />
      <TaskFromSheet
        visible={!!taskFrom}
        words={taskFrom?.words ?? ''}
        noteName={taskFrom?.name ?? ''}
        onClose={() => setTaskFrom(null)}
        onChoose={(what: TaskFrom) => {
          const from = taskFrom;
          if (!from) return;
          if (what === 'paragraph') setTaskNew({ text: from.words, pos: from.pos });
          else if (what === 'note') setTaskNew({ text: from.name, pos: -1 });
          else setPickingTask(true);
        }}
      />
      <LinkNoteSheet
        visible={pickingTask}
        noteId={id}
        tabs={['task']}
        title="A task from Tasks"
        onPick={() => setPickingTask(false)}
        onTask={(t) => {
          setPickingTask(false);
          editor.cel({ cmd: 'linkCard', card: { kind: 'task', ref: t.id, label: t.text } });
          // A task with no note yet: this one (its row on the Tasks page shows this note).
          if (!t.noteId) useStore.getState().updateQuickTask(t.id, { noteId: id });
          editor.focus(null);
        }}
        onClose={() => setPickingTask(false)}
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
  readPlus: { width: 52, height: 52, borderRadius: 26, elevation: 4 },
});
