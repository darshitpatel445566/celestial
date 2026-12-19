/**
 * The note editor's TipTap setup and its bridge to the app (see src/notes/editor/protocol.ts).
 *
 * The note's title is the first line of the document (a `noteTitle` node), so the title and the
 * text scroll together and one keyboard serves both. Everything the app asks for runs without
 * focusing the editor, so the Format panel can stay where the keyboard was.
 */
import { Extension, getHTMLFromFragment, Node, mergeAttributes, wrappingInputRule } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import Blockquote from '@tiptap/extension-blockquote';
import Bold from '@tiptap/extension-bold';
import HardBreak from '@tiptap/extension-hard-break';
import Italic from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';
import { BulletList, ListItem, ListKeymap, OrderedList, TaskItem, TaskList } from '@tiptap/extension-list';
import Strike from '@tiptap/extension-strike';
import Underline from '@tiptap/extension-underline';
import { Placeholder, UndoRedo } from '@tiptap/extensions';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import BridgeExtension from '@tentap/bridges/base';
import { sendMessage } from '@tentap/webEditorUtils/useTenTap';

import { Indent, indentParagraphs, TABLE_EXTENSIONS, tableControlsPlugin } from './blocks';
import { markTask, taskFrom, TaskMarkAttr, taskMarkPlugin, tasksHere, unmarkTask } from './taskMark';
import { FoldHeading, foldPlugin, selectionMenuPlugin, tagPlugin, tagsIn } from './extras';
import {
  attachmentLine,
  attachmentNode,
  setVoiceText,
  VoiceTextMark,
  attachmentTapPlugin,
  insertAttachments,
  removeAttachment,
  setPicture,
  setPlayback,
  updateAttachmentAttrs,
} from './attachments';
import { boxToLink, linkBarPlugin, linkBoxLine, linkBoxNode, LinkBoxPlugins, removeBox, setLinkPreview } from './linkbox';
import { backlinksPlugin, backlinksTyping, setBacklinks } from './backlinks';
import { cardToLink, insertCard, linkCardNode, linkCardTapPlugin, removeCard, setCardData } from './linkCard';
import { setTasksFlag, tasksPillPlugin } from './tasksPill';
import {
  goTo,
  goToFlashPlugin,
  insertNoteLink,
  NoteLink,
  noteLinkBarPlugin,
  noteLinkNeedPlugin,
  noteLinkTapPlugin,
  setNoteLinkData,
} from './noteLink';
import { insertQuotes, lookupPlugin, QuoteSource } from './quotes';
import { SectionIds } from './sections';
import { applyTemplate, insertBlocks } from './templates';
import { TrailingLine } from './trailing';
import { isTyping, setKeyboard } from './typing';
import { dictEnd, dictHeard, dictatePlugin, dictStart, dictType } from './dictate';
import { find, findEnd, findPlugin, findStep } from './find';
import { changeHighlight, Highlight, highlightPlugin } from './highlight';
import { endReading, followReading, markReading, readPlugin, resumeReading, startReading } from './read';

import {
  type AttachmentInfo,
  CEL_BRIDGE,
  CEL_COMMAND,
  type BlockStyle,
  type CelCommand,
  type CelMessage,
  type CelState,
  type LinkedItem,
  type ListKind,
  type MarkName,
  type NoteContent,
  type NoteFont,
  type NoteInit,
  webAddress,
} from '../../src/notes/editor/protocol';

const post = (message: CelMessage) => sendMessage(message as never);

// ── The title line ──────────────────────────────────────────────────────────

/** The note's title: plain text, always the first line. Enter moves on to the text below. */
const NoteTitle = Node.create({
  name: 'noteTitle',
  content: 'text*',
  marks: '',
  defining: true,
  parseHTML() {
    return [{ tag: 'h1[data-note-title]', priority: 100 }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['h1', mergeAttributes(HTMLAttributes, { 'data-note-title': '', class: 'note-title' }), 0];
  },
  addKeyboardShortcuts() {
    return {
      // Enter in the title goes to the first line of text, carrying any words after the caret.
      // An empty first line is reused, so a new note never starts with a stray blank line.
      Enter: ({ editor }) => {
        if (!isInTitle(editor.state)) return false;
        return editor.commands.command(({ tr, state }) => {
          if (!tr.selection.empty) tr.deleteSelection();
          const $pos = tr.selection.$from;
          const end = $pos.end();
          const rest = tr.doc.textBetween($pos.pos, end);
          if (rest) tr.delete($pos.pos, end);
          const after = tr.doc.firstChild?.nodeSize ?? 2;
          const next = tr.doc.maybeChild(1);
          // A list starting with an empty line (a new task note's checklist): its first line.
          const line = next && /^(taskList|bulletList|orderedList)$/.test(next.type.name) ? next.firstChild?.firstChild : null;
          if (line && line.type.name === 'paragraph' && line.content.size === 0) {
            const inside = after + 3;
            if (rest) tr.insertText(rest, inside);
            tr.setSelection(TextSelection.create(tr.doc, inside)).scrollIntoView();
            return true;
          }
          if (next && next.type.name === 'paragraph' && next.content.size === 0) {
            if (rest) tr.insertText(rest, after + 1);
          } else {
            tr.insert(after, state.schema.nodes.paragraph.create(null, rest ? state.schema.text(rest) : null));
          }
          tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView();
          return true;
        });
      },
    };
  },
});

const isInTitle = (state: EditorState) => state.selection.$from.parent.type.name === 'noteTitle';

// ── Lists ───────────────────────────────────────────────────────────────────

/** "* " or "+ " starts bullets; "- " is kept for dash lists. */
const NoteBulletList = BulletList.extend({
  addInputRules() {
    return [wrappingInputRule({ find: /^\s*([*+])\s$/, type: this.type })];
  },
});

/** A list with dashes, like the ones typed by hand. Same items as bullets. */
const DashList = BulletList.extend({
  name: 'dashList',
  parseHTML() {
    return [{ tag: 'ul[data-type="dashList"]', priority: 60 }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['ul', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { 'data-type': 'dashList' }), 0];
  },
  addKeyboardShortcuts() {
    return {};
  },
  addInputRules() {
    return [wrappingInputRule({ find: /^\s*-\s$/, type: this.type })];
  },
});

const LIST_NODES: Record<ListKind, { list: string; item: string }> = {
  bullet: { list: 'bulletList', item: 'listItem' },
  ordered: { list: 'orderedList', item: 'listItem' },
  dash: { list: 'dashList', item: 'listItem' },
  task: { list: 'taskList', item: 'taskItem' },
};

const KIND_OF: Record<string, ListKind> = {
  bulletList: 'bullet',
  orderedList: 'ordered',
  dashList: 'dash',
  taskList: 'task',
};

/** The innermost list around the caret, if any. */
function listAt(state: EditorState): ListKind | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const kind = KIND_OF[$from.node(d).type.name];
    if (kind) return kind;
  }
  return null;
}

/**
 * Checklist items with a box that is not a form field: ticking it never moves the caret or
 * opens the keyboard, and works while reading.
 */
const NoteTaskItem = TaskItem.extend({
  addNodeView() {
    return ({ node, getPos, editor }) => {
      let current = node;
      const li = document.createElement('li');
      li.dataset.type = 'taskItem';
      li.dataset.checked = String(current.attrs.checked);
      const box = document.createElement('span');
      box.className = 'check';
      box.contentEditable = 'false';
      box.setAttribute('role', 'checkbox');
      box.setAttribute('aria-checked', String(current.attrs.checked));
      const content = document.createElement('div');
      li.append(box, content);
      const toggle = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!editor.isEditable) return;
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (typeof pos !== 'number') return;
        const now = editor.state.doc.nodeAt(pos);
        if (!now || now.type.name !== 'taskItem') return;
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...now.attrs, checked: !now.attrs.checked }));
        post({ type: 'cel-haptic' });
      };
      // Keep focus (and the keyboard) exactly as it was.
      box.addEventListener('mousedown', (event) => event.preventDefault());
      box.addEventListener('click', toggle);
      return {
        dom: li,
        contentDOM: content,
        update(next: PMNode) {
          if (next.type !== current.type) return false;
          current = next;
          li.dataset.checked = String(next.attrs.checked);
          box.setAttribute('aria-checked', String(next.attrs.checked));
          return true;
        },
        stopEvent: (event: Event) => box.contains(event.target as globalThis.Node),
        ignoreMutation: (mutation: MutationRecord | { type: 'selection'; target: globalThis.Node }) =>
          mutation.type !== 'selection' && box.contains(mutation.target),
      };
    };
  },
});

// ── Swipe a point right or left ─────────────────────────────────────────────

const SWIPE_DECIDE = 12;
const SWIPE_DONE = 48;
/** A finger held still this long is selecting text, not swiping. */
const SWIPE_HOLD_MS = 350;

type SwipeLook = { pos: number; dir: 'in' | 'out' | 'no' } | null;
const swipeKey = new PluginKey<SwipeLook>('celSwipe');

/** Position of the list item node whose DOM is `li`. */
function itemPos(view: EditorView, li: HTMLElement): number | null {
  try {
    const inside = view.posAtDOM(li, 0);
    const $inside = view.state.doc.resolve(inside);
    for (let d = $inside.depth; d > 0; d--) {
      const name = $inside.node(d).type.name;
      if (name === 'listItem' || name === 'taskItem') return $inside.before(d);
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Swipe a point right to make it a sub-point of the one above, left to bring it back. Works
 * while reading or typing; the caret moves to that point. The point only changes look through
 * decorations: touching its DOM would make ProseMirror redraw it mid-swipe.
 */
function swipePlugin(editor: () => Editor) {
  return new Plugin<SwipeLook>({
    key: swipeKey,
    state: {
      init: () => null,
      apply: (tr, look) => {
        const meta = tr.getMeta(swipeKey) as SwipeLook | undefined;
        if (meta !== undefined) return meta;
        if (!look || !tr.docChanged) return look;
        return { ...look, pos: tr.mapping.map(look.pos) };
      },
    },
    props: {
      decorations(state) {
        const look = swipeKey.getState(state);
        if (!look) return null;
        const node = state.doc.nodeAt(look.pos);
        if (!node) return null;
        return DecorationSet.create(state.doc, [
          Decoration.node(look.pos, look.pos + node.nodeSize, { class: `swipe-${look.dir}` }),
        ]);
      },
    },
    view(view) {
      let start: { x: number; y: number; at: number; pos: number } | null = null;
      let mode: 'wait' | 'swipe' | 'none' = 'none';
      let shown: 'in' | 'out' | null = null;
      const show = (dir: SwipeLook) => view.dispatch(view.state.tr.setMeta(swipeKey, dir));
      const onStart = (event: TouchEvent) => {
        start = null;
        mode = 'none';
        shown = null;
        if (event.touches.length !== 1) return;
        const target = event.target as HTMLElement | null;
        const li = target?.closest?.('li') as HTMLElement | null;
        if (!li || !view.dom.contains(li) || target?.closest('.check')) return;
        const pos = itemPos(view, li);
        if (pos === null) return;
        const t = event.touches[0];
        start = { x: t.clientX, y: t.clientY, at: Date.now(), pos };
        mode = 'wait';
      };
      const onMove = (event: TouchEvent) => {
        if (!start || mode === 'none') return;
        const t = event.touches[0];
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        if (mode === 'wait') {
          if (Date.now() - start.at > SWIPE_HOLD_MS) {
            mode = 'none';
            return;
          }
          if (Math.abs(dy) > SWIPE_DECIDE && Math.abs(dy) >= Math.abs(dx)) {
            mode = 'none';
            return;
          }
          if (Math.abs(dx) < SWIPE_DECIDE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
          mode = 'swipe';
        }
        if (event.cancelable) event.preventDefault();
        const next = dx >= SWIPE_DONE ? 'in' : dx <= -SWIPE_DONE ? 'out' : null;
        if (next !== shown) {
          shown = next;
          show(next ? { pos: start.pos, dir: next } : null);
        }
      };
      const onEnd = (event: TouchEvent) => {
        const s = start;
        const wasSwipe = mode === 'swipe';
        start = null;
        mode = 'none';
        if (!s || !wasSwipe) return;
        if (event.cancelable) event.preventDefault();
        const t = event.changedTouches[0];
        const dx = t ? t.clientX - s.x : 0;
        if (shown) show(null);
        shown = null;
        if (Math.abs(dx) < SWIPE_DONE) return;
        const node = view.state.doc.nodeAt(s.pos);
        if (!node || (node.type.name !== 'listItem' && node.type.name !== 'taskItem')) return;
        const ed = editor();
        if (!ed.isEditable) return;
        view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(s.pos + 2))));
        const done = dx > 0 ? ed.commands.sinkListItem(node.type.name) : ed.commands.liftListItem(node.type.name);
        if (done) {
          post({ type: 'cel-haptic' });
          return;
        }
        // The first point can't go in, and a top-level point can't come further out: a small shake.
        const at = s.pos;
        show({ pos: at, dir: 'no' });
        setTimeout(() => {
          if (swipeKey.getState(view.state)?.dir === 'no') show(null);
        }, 320);
      };
      const onCancel = () => {
        start = null;
        mode = 'none';
        if (shown) show(null);
        shown = null;
      };
      const dom = view.dom as HTMLElement;
      dom.addEventListener('touchstart', onStart, { passive: true });
      dom.addEventListener('touchmove', onMove, { passive: false });
      dom.addEventListener('touchend', onEnd, { passive: false });
      dom.addEventListener('touchcancel', onCancel);
      return {
        destroy() {
          dom.removeEventListener('touchstart', onStart);
          dom.removeEventListener('touchmove', onMove);
          dom.removeEventListener('touchend', onEnd);
          dom.removeEventListener('touchcancel', onCancel);
        },
      };
    },
  });
}

// ── Links: tapping one while reading opens it ───────────────────────────────

/**
 * While reading (the keyboard down), a tap on a link or a quote's source line opens it; typing, it
 * places the caret. The touch is listened to here, not through ProseMirror: ProseMirror listens to
 * touchend "passively", so it can't stop the tap from also putting the caret in the note (that left
 * the note focused, so after coming back the next tap started typing).
 */
function linkTapPlugin() {
  return new Plugin({
    key: new PluginKey('celLinkTap'),
    view(view) {
      let start: { x: number; y: number; at: number } | null = null;
      /** When a tap last opened something: the click Android makes from it is not a second one. */
      let openedAt = 0;
      const targetOf = (event: Event) => {
        const target = event.target as HTMLElement | null;
        const a = target?.closest?.('a[href]') as HTMLAnchorElement | null;
        const src = (target?.closest?.('p[data-qsrc]') as HTMLElement | null)?.dataset.qsrc;
        return { a, src };
      };
      const open = (a: HTMLAnchorElement | null, src: string | undefined) => {
        openedAt = Date.now();
        // A quote's source line opens what it came from (the PDF at its page).
        if (src) post({ type: 'cel-qsrc', payload: src });
        else if (a) post({ type: 'cel-open', payload: a.href });
      };
      const onStart = (event: TouchEvent) => {
        const t = event.touches[0];
        start = t && event.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
      };
      const onEnd = (event: TouchEvent) => {
        const { a, src } = targetOf(event);
        const s = start;
        start = null;
        if ((!a && !src) || !s || isTyping(view)) return;
        const t = event.changedTouches[0];
        if (!t || Math.abs(t.clientX - s.x) > 10 || Math.abs(t.clientY - s.y) > 10 || Date.now() - s.at > 500) return;
        // No caret, no focus, no keyboard: only the link opens.
        if (event.cancelable) event.preventDefault();
        open(a, src);
      };
      const onClick = (event: MouseEvent) => {
        const { a, src } = targetOf(event);
        if (!a && !src) return;
        // Never let the page itself navigate away.
        if (a) event.preventDefault();
        if (Date.now() - openedAt < 800) {
          // The tap's own click (if Android still sends one): already opened.
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const touchMade = (event as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities?.firesTouchEvents;
        // A slow touch on a source line stays with the text (a link still opens).
        if (touchMade && src && !a) return;
        if (!isTyping(view)) {
          event.stopPropagation();
          open(a, src);
        }
      };
      const dom = view.dom as HTMLElement;
      dom.addEventListener('touchstart', onStart, { passive: true });
      dom.addEventListener('touchend', onEnd, { passive: false });
      dom.addEventListener('click', onClick, true);
      return {
        destroy() {
          dom.removeEventListener('touchstart', onStart);
          dom.removeEventListener('touchend', onEnd);
          dom.removeEventListener('click', onClick, true);
        },
      };
    },
  });
}

// ── The selection stays visible while the Format panel is open ─────────────

const keptKey = new PluginKey<boolean>('celKeptSelection');

/** Only while the editor is blurred, so typing on Android is never disturbed. */
function keptSelectionPlugin() {
  return new Plugin<boolean>({
    key: keptKey,
    state: {
      init: () => false,
      apply: (tr, blurred) => {
        const meta = tr.getMeta(keptKey) as boolean | undefined;
        return meta === undefined ? blurred : meta;
      },
    },
    props: {
      decorations(state) {
        if (!keptKey.getState(state) || state.selection.empty) return null;
        const { from, to } = state.selection;
        return DecorationSet.create(state.doc, [Decoration.inline(from, to, { class: 'kept-selection' })]);
      },
      handleDOMEvents: {
        focus(view) {
          if (keptKey.getState(view.state)) view.dispatch(view.state.tr.setMeta(keptKey, false));
          return false;
        },
        blur(view) {
          if (!keptKey.getState(view.state)) view.dispatch(view.state.tr.setMeta(keptKey, true));
          return false;
        },
      },
    },
  });
}

// ── The folder chip under the title ─────────────────────────────────────────

type ChipState = { label: string; items: LinkedItem[] };

const chipKey = new PluginKey<ChipState>('celChip');

const FOLDER_ICON =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#E8A800" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z"/></svg>';
const CHEVRON =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6B6982" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const BELL_ICON =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#3F80FF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>';
const TASK_ICON =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#3F80FF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>';
const ALARM_ICON =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#3F80FF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.5 1.5M4.5 5.5 7 3.5M19.5 5.5 17 3.5"/></svg>';

function chipDom(label: string, tags: string[], items: LinkedItem[]): HTMLElement {
  const row = document.createElement('div');
  row.className = 'chip-row';
  row.contentEditable = 'false';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chip';
  button.setAttribute('aria-label', `Folder: ${label}. Change folder`);
  const text = document.createElement('span');
  text.textContent = label;
  button.innerHTML = FOLDER_ICON;
  button.append(text);
  button.insertAdjacentHTML('beforeend', CHEVRON);
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', (event) => {
    event.preventDefault();
    post({ type: 'cel-chip' });
  });
  row.append(button);
  // Reminders and alarms made from this note: tap one to change it.
  for (const item of items) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip item-chip';
    chip.setAttribute('aria-label', `${item.kind === 'alarm' ? 'Alarm' : item.kind === 'task' ? 'Task' : 'Reminder'} ${item.label}. ${item.kind === 'task' ? 'Open it' : 'Change it'}`);
    const words = document.createElement('span');
    words.textContent = item.label;
    chip.innerHTML = item.kind === 'alarm' ? ALARM_ICON : item.kind === 'task' ? TASK_ICON : BELL_ICON;
    chip.append(words);
    chip.addEventListener('mousedown', (event) => event.preventDefault());
    chip.addEventListener('click', (event) => {
      event.preventDefault();
      post({ type: 'cel-item', payload: item.id });
    });
    row.append(chip);
  }
  // The note's #tags, beside the folder (searching by tag comes with Find).
  for (const tag of tags) {
    const chip = document.createElement('span');
    chip.className = 'chip tag-chip';
    chip.textContent = `#${tag}`;
    row.append(chip);
  }
  return row;
}

function chipPlugin(initial: string) {
  return new Plugin<ChipState>({
    key: chipKey,
    state: {
      init: () => ({ label: initial, items: [] }),
      apply: (tr, chips) => {
        const meta = tr.getMeta(chipKey) as Partial<ChipState> | undefined;
        return meta === undefined ? chips : { ...chips, ...meta };
      },
    },
    props: {
      decorations(state) {
        const { label, items } = chipKey.getState(state) ?? { label: '', items: [] };
        const title = state.doc.firstChild;
        if (!title || title.type.name !== 'noteTitle') return null;
        const tags = tagsIn(state.doc);
        // A task marked on a paragraph, or shown as a card, is seen there; the rest beside the folder.
        const here = items.some((i) => i.kind === 'task') ? tasksHere(state.doc) : null;
        const shown = here ? items.filter((i) => i.kind !== 'task' || !here.has(i.id)) : items;
        const itemsKey = shown.map((i) => `${i.id}=${i.label}`).join(',');
        return DecorationSet.create(state.doc, [
          Decoration.widget(title.nodeSize, () => chipDom(label, tags, shown), {
            side: -1,
            key: `chip:${label}:${tags.join(' ')}:${itemsKey}`,
            ignoreSelection: true,
            stopEvent: () => true,
          }),
        ]);
      },
    },
  });
}

// ── The quick card grows with its writing ───────────────────────────────────

/**
 * Quick card only: tells the app how tall the writing is (title, chip, text) as it changes, so the
 * card is as tall as its words. Until the card reaches the top of the screen (`room`, sent by the
 * app) the page never scrolls itself: the card grows instead. Past that it scrolls as usual,
 * keeping the caret in view.
 */
function heightPlugin(room: () => number) {
  const measure = (view: EditorView): number => {
    const page = view.dom.closest('.page') as HTMLElement | null;
    if (!page) return 0;
    const top = page.getBoundingClientRect().top;
    const last = view.dom.lastElementChild as HTMLElement | null;
    const end = last ? last.getBoundingClientRect().bottom : view.dom.getBoundingClientRect().top;
    const pad = parseFloat(getComputedStyle(page).paddingBottom) || 0;
    return Math.ceil(end - top + page.scrollTop + pad);
  };
  const fits = (view: EditorView) => room() > 0 && measure(view) <= room() + 1;
  return new Plugin({
    key: new PluginKey('celHeight'),
    view(view) {
      let sent = -1;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const page = view.dom.closest('.page') as HTMLElement | null;
      const send = () => {
        const height = measure(view);
        if (Math.abs(height - sent) < 1) return;
        sent = height;
        post({ type: 'cel-height', payload: height });
      };
      const later = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(send, 30);
      };
      // While the card can still grow, the browser's own caret-following scroll is undone.
      const hold = () => {
        if (page && page.scrollTop !== 0 && fits(view)) page.scrollTop = 0;
      };
      send();
      later();
      page?.addEventListener('scroll', hold, { passive: true });
      window.addEventListener('resize', later);
      document.fonts?.ready.then(later).catch(() => {});
      return {
        update: send,
        destroy() {
          if (timer) clearTimeout(timer);
          page?.removeEventListener('scroll', hold);
          window.removeEventListener('resize', later);
        },
      };
    },
    props: {
      // The caret stays in view by the card growing, not by scrolling, while there is room.
      handleScrollToSelection: (view) => fits(view),
    },
  });
}

// ── Reading the note back ───────────────────────────────────────────────────

export function contentOf(editor: Editor): NoteContent {
  const { doc, schema } = editor.state;
  const title = doc.firstChild?.type.name === 'noteTitle' ? doc.firstChild : null;
  const start = title ? title.nodeSize : 0;
  const body = doc.content.cut(start);
  let checks = 0;
  let checked = 0;
  doc.descendants((node) => {
    if (node.type.name === 'taskItem') {
      checks += 1;
      if (node.attrs.checked) checked += 1;
    }
    return true;
  });
  return {
    title: (title?.textContent ?? '').trim(),
    html: getHTMLFromFragment(body, schema),
    // A photo, scan, file or voice note shows in lists as a line naming it.
    text: doc
      .textBetween(start, doc.content.size, '\n', (leaf) =>
        leaf.type.name === 'attachment'
          ? attachmentLine(leaf.attrs as AttachmentInfo)
          : leaf.type.name === 'linkBox'
            ? linkBoxLine(String(leaf.attrs.url ?? ''))
            : // A link to a note reads as its words, in the line.
              leaf.type.name === 'noteLink'
              ? String(leaf.attrs.label ?? '')
              : '\n'
      )
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    checks,
    checked,
  };
}

// ── The whole kit ───────────────────────────────────────────────────────────

const HEADING_STYLE: Record<number, BlockStyle> = { 1: 'title', 2: 'heading', 3: 'subheading' };
const MARKS: MarkName[] = ['bold', 'italic', 'underline', 'strike'];
const SAVE_DELAY_MS = 400;

type KitOptions = NoteInit;

type KitStorage = {
  font: NoteFont;
  timer: ReturnType<typeof setTimeout> | null;
  /** Quick card: the tallest the card can grow (0 until the app says) */
  room: number;
};

export const NoteKit = Extension.create<KitOptions, KitStorage>({
  name: CEL_BRIDGE,

  addOptions() {
    return { date: '', folder: 'Inbox', font: 'sans', mode: 'note' };
  },

  addStorage() {
    return { font: 'sans', timer: null, room: 0 };
  },

  addExtensions() {
    return [
      NoteTitle,
      FoldHeading.configure({ levels: [1, 2, 3] }),
      Blockquote,
      Bold,
      Italic,
      Underline,
      Strike,
      Highlight,
      attachmentNode(post),
      linkBoxNode(post),
      LinkBoxPlugins,
      linkCardNode(post),
      NoteLink,
      SectionIds,
      VoiceTextMark,
      QuoteSource,
      TrailingLine,
      HardBreak,
      ListItem,
      NoteBulletList,
      OrderedList,
      DashList,
      TaskList,
      NoteTaskItem.configure({ nested: true }),
      ListKeymap,
      Link.configure({
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: 'https',
        HTMLAttributes: { target: null, rel: 'noopener noreferrer nofollow' },
      }),
      Indent,
      TaskMarkAttr,
      ...TABLE_EXTENSIONS,
      UndoRedo.configure({ depth: 300, newGroupDelay: 600 }),
      Placeholder.configure({
        showOnlyCurrent: false,
        includeChildren: false,
        placeholder: ({ node, pos, editor }) => {
          if (node.type.name === 'noteTitle') return 'Title';
          const doc = editor.state.doc;
          const first = doc.firstChild;
          // The hint sits in the empty text under an empty or new note.
          if (first && pos === first.nodeSize && doc.childCount === 2 && node.type.name === 'paragraph') {
            return this.options.mode === 'quick' ? 'Write…' : 'Start writing. It saves as you type.';
          }
          return '';
        },
      }),
    ];
  },

  addProseMirrorPlugins() {
    return [
      swipePlugin(() => this.editor),
      linkTapPlugin(),
      lookupPlugin(),
      keptSelectionPlugin(),
      chipPlugin(this.options.folder),
      foldPlugin(),
      tagPlugin(),
      selectionMenuPlugin(() => this.editor, post),
      readPlugin(),
      highlightPlugin(() => this.editor, post),
      findPlugin(post),
      attachmentTapPlugin(post),
      linkBarPlugin(() => this.editor, post),
      noteLinkTapPlugin(post),
      linkCardTapPlugin(),
      noteLinkBarPlugin(() => this.editor, post),
      noteLinkNeedPlugin(post),
      goToFlashPlugin(),
      ...(this.options.mode === 'note' ? [backlinksPlugin(post), tasksPillPlugin(post), taskMarkPlugin(post)] : []),
      dictatePlugin(),
      tableControlsPlugin(() => this.editor, () => post({ type: 'cel-haptic' })),
      ...(this.options.mode === 'quick' ? [heightPlugin(() => kitStorage(this.editor).room)] : []),
    ];
  },

  onCreate() {
    this.storage.font = this.options.font;
    applyFont(this.options.font);
  },

  onUpdate() {
    if (this.storage.timer) clearTimeout(this.storage.timer);
    this.storage.timer = setTimeout(() => {
      this.storage.timer = null;
      post({ type: 'cel-content', payload: contentOf(this.editor) });
    }, SAVE_DELAY_MS);
  },

  onBlur() {
    if (!this.storage.timer) return;
    clearTimeout(this.storage.timer);
    this.storage.timer = null;
    post({ type: 'cel-content', payload: contentOf(this.editor) });
  },

  onDestroy() {
    if (this.storage.timer) clearTimeout(this.storage.timer);
  },
});

/** The whole-note font is a class on the page, so the title, text and lists all follow it. */
function applyFont(font: NoteFont) {
  const root = document.documentElement;
  root.classList.remove('font-sans', 'font-serif', 'font-mono');
  root.classList.add(`font-${font}`);
}

function kitStorage(editor: Editor): KitStorage {
  return (editor.storage as unknown as Record<string, KitStorage>)[CEL_BRIDGE];
}

function styleAt(state: EditorState): BlockStyle | null {
  if (isInTitle(state)) return null;
  const parent = state.selection.$from.parent;
  if (parent.type.name === 'heading') return HEADING_STYLE[parent.attrs.level as number] ?? 'body';
  return 'body';
}

function run(editor: Editor, command: CelCommand) {
  const chain = () => editor.chain();
  switch (command.cmd) {
    case 'style': {
      if (isInTitle(editor.state)) return;
      if (command.style === 'body') {
        chain().setParagraph().run();
        return;
      }
      const level = command.style === 'title' ? 1 : command.style === 'heading' ? 2 : 3;
      // A heading can't live inside a list: lift the line out first.
      chain().clearNodes().setNode('heading', { level }).run();
      return;
    }
    case 'mark':
      if (isInTitle(editor.state)) return;
      chain().toggleMark(command.mark).run();
      return;
    case 'list': {
      if (isInTitle(editor.state)) {
        // From the title, a list starts on a new line below it.
        const end = editor.state.doc.firstChild?.nodeSize ?? 1;
        chain()
          .insertContentAt(end, { type: 'paragraph' })
          .setTextSelection(end + 1)
          .run();
      }
      const { list, item } = LIST_NODES[command.kind];
      chain().toggleList(list, item).run();
      return;
    }
    case 'quote':
      if (isInTitle(editor.state)) return;
      chain().toggleBlockquote().run();
      return;
    case 'insertText':
      insertPlain(editor, command.text);
      return;
    case 'paste':
      // The title takes plain text; elsewhere the paste runs as if it came from the keyboard's
      // Paste, so lists, links, tables and formatting come across.
      if (isInTitle(editor.state)) insertPlain(editor, command.text);
      else if (command.html) editor.view.pasteHTML(command.html);
      else editor.view.pasteText(command.text.replace(/\r\n?/g, '\n'));
      return;
    case 'undo':
      chain().undo().run();
      return;
    case 'redo':
      chain().redo().run();
      return;
    case 'font':
      kitStorage(editor).font = command.font;
      applyFont(command.font);
      // Tell the app so the Format panel shows the new choice.
      editor.view.dispatch(editor.state.tr.setMeta('celFont', command.font));
      return;
    case 'folder':
      editor.view.dispatch(editor.state.tr.setMeta(chipKey, { label: command.label }));
      return;
    case 'links':
      editor.view.dispatch(editor.state.tr.setMeta(chipKey, { items: command.items }));
      return;
    case 'room':
      kitStorage(editor).room = command.height;
      return;
    case 'indent': {
      if (isInTitle(editor.state)) return;
      if (tableAt(editor.state)) {
        if (command.dir > 0) editor.commands.goToNextCell();
        else editor.commands.goToPreviousCell();
        return;
      }
      const kind = listAt(editor.state);
      const moved = kind
        ? command.dir > 0
          ? editor.commands.sinkListItem(LIST_NODES[kind].item)
          : editor.commands.liftListItem(LIST_NODES[kind].item)
        : indentParagraphs(editor, command.dir);
      if (moved) post({ type: 'cel-haptic' });
      return;
    }
    case 'table': {
      if (tableAt(editor.state)) return;
      if (isInTitle(editor.state)) {
        // From the title, the table starts on a new line below it.
        const end = editor.state.doc.firstChild?.nodeSize ?? 1;
        chain()
          .insertContentAt(end, { type: 'paragraph' })
          .setTextSelection(end + 1)
          .run();
      }
      chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
      return;
    }
    case 'link': {
      const href = webAddress(command.url);
      if (!href || isInTitle(editor.state)) return;
      if (editor.state.selection.empty) {
        const text = command.text?.trim() || href.replace(/^https?:\/\//i, '').replace(/\/$/, '');
        // A space before it when it would stick to the word before.
        const before = editor.state.selection.$from.nodeBefore?.text ?? '';
        const gap = before && !/\s$/.test(before) ? [{ type: 'text', text: ' ' }] : [];
        chain()
          .insertContent([
            ...gap,
            { type: 'text', text, marks: [{ type: 'link', attrs: { href } }] },
            { type: 'text', text: ' ' },
          ])
          .run();
      } else {
        chain().extendMarkRange('link').setLink({ href }).run();
      }
      return;
    }
    case 'flush': {
      const storage = kitStorage(editor);
      if (storage.timer) {
        clearTimeout(storage.timer);
        storage.timer = null;
      }
      post({ type: 'cel-content', payload: { ...contentOf(editor), flushId: command.id } });
      return;
    }
    case 'focus':
      if (command.where === 'title') editor.commands.focus(1);
      else editor.commands.focus();
      return;
    case 'read':
      startReading(editor, command.all ?? false, post);
      return;
    case 'readMark':
      markReading(editor, { block: command.block, sentence: command.sentence, word: command.word });
      return;
    case 'readResume':
      resumeReading(editor, command.start, { block: command.block, sentence: command.sentence, word: command.word });
      return;
    case 'readEnd':
      endReading(editor);
      return;
    case 'readFollow':
      followReading(editor);
      return;
    case 'hlNote':
      changeHighlight(editor, command.id, { note: command.note.trim() });
      return;
    case 'dictStart':
      dictStart(editor);
      return;
    case 'dictHeard':
      dictHeard(editor, command.text);
      return;
    case 'dictType':
      dictType(editor, command.text);
      return;
    case 'dictEnd':
      dictEnd(editor);
      return;
    case 'insertAtt':
      insertAttachments(editor, command.atts, command.afterLine);
      return;
    case 'attData':
      setPicture(command.id, command.url);
      return;
    case 'attPlayback':
      setPlayback(command.id, command.pos, command.dur, command.playing, editor);
      return;
    case 'attRemove':
      removeAttachment(editor, command.id);
      return;
    case 'attUpdate':
      updateAttachmentAttrs(editor, command.id, command.attrs);
      return;
    case 'voiceText':
      setVoiceText(editor, command.id, command.title, command.paragraphs);
      return;
    case 'quotes':
      insertQuotes(editor, command.of, command.items);
      return;
    case 'kb':
      setKeyboard(command.up);
      backlinksTyping(command.up);
      return;
    case 'template':
      applyTemplate(editor, command.title, command.html, command.caret);
      return;
    case 'insertBlocks':
      insertBlocks(editor, command.html);
      return;
    case 'noteLink':
      if (!editor.isEditable) return;
      insertNoteLink(editor, command.link);
      return;
    case 'nlData':
      setNoteLinkData(command.items);
      return;
    case 'goTo':
      goTo(editor.view, { section: command.section, link: command.link, tasks: command.tasks, task: command.task }, post);
      return;
    case 'tasksFlag':
      setTasksFlag(editor.view, { show: command.show, on: command.on });
      return;
    case 'backlinks':
      setBacklinks(command.items);
      return;
    case 'linkCard':
      if (!editor.isEditable) return;
      insertCard(editor, command.card);
      return;
    case 'cardData':
      setCardData(command.notes, command.items, command.tasks);
      return;
    case 'taskFrom':
      post({ type: 'cel-task-from', payload: { ...taskFrom(editor), direct: false } });
      return;
    case 'markTask':
      if (editor.isEditable) markTask(editor, command.id, command.pos);
      return;
    case 'unmarkTask':
      if (editor.isEditable) unmarkTask(editor, command.id);
      return;
    case 'cardToLink':
      cardToLink(editor, command.ref, command.pos);
      return;
    case 'cardRemove':
      removeCard(editor, command.ref, command.pos);
      return;
    case 'lbData':
      setLinkPreview(command.url, command.preview);
      return;
    case 'lbToLink':
      boxToLink(editor, command.url, command.pos);
      return;
    case 'lbRemove':
      removeBox(editor, command.url, command.pos);
      return;
    case 'find':
      find(editor, command.query, post);
      return;
    case 'findStep':
      findStep(editor, command.dir, post);
      return;
    case 'findEnd':
      findEnd(editor);
      return;
  }
}

/** Plain text in place of the selection: one line in the title, a paragraph per line below it. */
function insertPlain(editor: Editor, raw: string) {
  const text = raw.replace(/\r\n?/g, '\n');
  if (!text) return;
  if (isInTitle(editor.state)) {
    editor.chain().insertContent({ type: 'text', text: text.replace(/\s*\n\s*/g, ' ') }).run();
    return;
  }
  const lines = text.split('\n');
  if (lines.length === 1) {
    editor.chain().insertContent({ type: 'text', text }).run();
    return;
  }
  editor
    .chain()
    .insertContent(lines.map((l) => ({ type: 'paragraph', content: l ? [{ type: 'text', text: l }] : [] })))
    .run();
}

function stateOf(editor: Editor): CelState {
  const state = editor.state;
  const marks = isInTitle(state) ? [] : MARKS.filter((m) => editor.isActive(m));
  return {
    celStyle: styleAt(state),
    celMarks: marks,
    celList: isInTitle(state) ? null : listAt(state),
    celQuote: !isInTitle(state) && editor.isActive('blockquote'),
    celCanUndo: editor.can().undo(),
    celCanRedo: editor.can().redo(),
    celFont: kitStorage(editor)?.font ?? 'sans',
    celEmpty: isEmptyDoc(state.doc),
    celHasSelection: !state.selection.empty,
    celInTable: tableAt(state) !== null,
  };
}

/** Where the table around the caret starts, or null. */
function tableAt(state: EditorState): number | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'table') return $from.before(d);
  }
  return null;
}


/** What an empty note may hold: lines with nothing in them. */
const BLANK_NODES = new Set(['noteTitle', 'paragraph', 'heading', 'hardBreak', 'text']);

/**
 * Nothing written at all: no title, no words, and nothing else either. A photo, a link box, a
 * table, a list, a note link or an empty checkbox all count as something.
 */
function isEmptyDoc(doc: PMNode): boolean {
  if (doc.textContent.trim()) return false;
  let found = false;
  doc.descendants((node) => {
    if (!BLANK_NODES.has(node.type.name)) found = true;
    return !found;
  });
  return !found;
}

/** The page side of the bridge: commands from the app in, state out. */
export const CelBridge = new BridgeExtension<CelState, Record<string, never>, { type: string; payload?: unknown }>({
  tiptapExtension: NoteKit,
  onBridgeMessage: (editor, message) => {
    if (message.type !== CEL_COMMAND) return false;
    run(editor, message.payload as CelCommand);
    return true;
  },
  extendEditorState: (editor) => stateOf(editor),
});
