/**
 * Read aloud, the page's part: which lines get read (from the caret, or the whole note), and the
 * highlight on the sentence and the word being said. The highlight stays in view while reading;
 * touching or scrolling the note lets you look elsewhere, and after a few quiet seconds the page
 * goes back to the words being read. The note can't be edited while it is read.
 */
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';

import type { CelMessage } from '../../src/notes/editor/protocol';

type Span = { from: number; to: number };
export type ReadMark = { block: number; sentence: [number, number]; word?: [number, number] };
type Session = { spans: Span[]; mark: ReadMark | null; /** Goes up when asked to show the words again */ nudge: number };
type Meta = { session: Session | null } | { mark: ReadMark } | { nudge: true };

const readKey = new PluginKey<Session | null>('celRead');

/** How long the page waits, after you touch or scroll it, before following the words again. */
const QUIET_MS = 4000;
/** Where the word being read sits: this far down the screen. */
const FOCUS_AT = 0.35;

/** A text block's words, one character per note position (a line break or other item is one space). */
export function textOf(node: PMNode): string {
  let s = '';
  node.forEach((child) => {
    if (child.isText) s += child.text ?? '';
    else if (child.type.name === 'hardBreak') s += '\n';
    else s += ' '.repeat(child.nodeSize);
  });
  return s;
}

/** The note's text blocks from `start` to the end, empty ones left out: where each is, and its words. */
export function blocksFrom(doc: PMNode, start: number): { spans: Span[]; texts: string[] } {
  const spans: Span[] = [];
  const texts: string[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const from = pos + 1;
    const to = from + node.content.size;
    if (to > start) {
      const at = Math.max(from, start);
      const text = textOf(node).slice(at - from);
      if (text.trim()) {
        spans.push({ from: at, to });
        texts.push(text);
      }
    }
    return false;
  });
  return { spans, texts };
}

/** What the page remembers between reading and not: whether the note could be edited before. */
const was = new WeakMap<Editor, boolean>();

function setSession(editor: Editor, session: Session | null) {
  const meta: Meta = { session };
  editor.view.dispatch(editor.state.tr.setMeta(readKey, meta).setMeta('addToHistory', false));
}

function lock(editor: Editor) {
  if (!was.has(editor)) was.set(editor, editor.isEditable);
  if (editor.isEditable) editor.setEditable(false, false);
}

/** Starts reading from the caret or selection (or the top, `all`): the app is asked to read these lines. */
export function startReading(editor: Editor, all: boolean, post: (m: CelMessage) => void) {
  const start = all ? 0 : editor.state.selection.from;
  const { spans, texts } = blocksFrom(editor.state.doc, start);
  if (!texts.length) return;
  editor.commands.blur();
  lock(editor);
  setSession(editor, { spans, mark: null, nudge: 0 });
  post({ type: 'cel-read', payload: { start, blocks: texts } });
}

export function markReading(editor: Editor, mark: ReadMark) {
  if (!readKey.getState(editor.state)) return;
  const meta: Meta = { mark };
  editor.view.dispatch(editor.state.tr.setMeta(readKey, meta).setMeta('addToHistory', false));
}

/** The note opened again while it is being read: the same lines, at the words being said. */
export function resumeReading(editor: Editor, start: number, mark: ReadMark) {
  const { spans } = blocksFrom(editor.state.doc, start);
  if (!spans.length) return;
  lock(editor);
  setSession(editor, { spans, mark, nudge: 0 });
}

/** Back to the words being said (the reading bar was tapped), following them again. */
export function followReading(editor: Editor) {
  if (!readKey.getState(editor.state)) return;
  const meta: Meta = { nudge: true };
  editor.view.dispatch(editor.state.tr.setMeta(readKey, meta).setMeta('addToHistory', false));
}

export function endReading(editor: Editor) {
  if (readKey.getState(editor.state)) setSession(editor, null);
  if (was.has(editor)) {
    editor.setEditable(was.get(editor) ?? true, false);
    was.delete(editor);
  }
}

/** Where the mark is in the note, clamped to its block. */
function markRange(session: Session, docSize: number): { sentence: Span; word: Span | null } | null {
  const mark = session.mark;
  const span = mark ? session.spans[mark.block] : undefined;
  if (!mark || !span) return null;
  const at = (n: number) => Math.min(Math.max(span.from + n, span.from), Math.min(span.to, docSize));
  const sentence = { from: at(mark.sentence[0]), to: at(mark.sentence[1]) };
  const word = mark.word ? { from: at(mark.word[0]), to: at(mark.word[1]) } : null;
  return { sentence, word: word && word.to > word.from ? word : null };
}

export function readPlugin() {
  return new Plugin<Session | null>({
    key: readKey,
    state: {
      init: () => null,
      apply(tr, value) {
        const meta = tr.getMeta(readKey) as Meta | undefined;
        if (meta && 'session' in meta) return meta.session;
        if (meta && 'mark' in meta) return value ? { ...value, mark: meta.mark } : value;
        if (meta && 'nudge' in meta) return value ? { ...value, nudge: value.nudge + 1 } : value;
        if (!value || !tr.docChanged) return value;
        const spans = value.spans.map((s) => ({ from: tr.mapping.map(s.from, 1), to: tr.mapping.map(s.to, -1) }));
        return { ...value, spans };
      },
    },
    props: {
      decorations(state: EditorState) {
        const session = readKey.getState(state);
        if (!session) return null;
        const range = markRange(session, state.doc.content.size);
        if (!range) return null;
        const decos: Decoration[] = [];
        if (range.sentence.to > range.sentence.from) {
          decos.push(Decoration.inline(range.sentence.from, range.sentence.to, { class: 'read-sentence' }));
        }
        if (range.word) decos.push(Decoration.inline(range.word.from, range.word.to, { class: 'read-word' }));
        return DecorationSet.create(state.doc, decos);
      },
    },
    view(view: EditorView) {
      const host = (view.dom.closest('.page') as HTMLElement | null) ?? document.scrollingElement;
      let following = true;
      let quiet: ReturnType<typeof setTimeout> | null = null;
      // Scrolling the page ourselves must not count as the reader scrolling away.
      let ownScrollUntil = 0;

      const follow = () => {
        const session = readKey.getState(view.state);
        if (!session || !following || !host) return;
        const range = markRange(session, view.state.doc.content.size);
        if (!range) return;
        let top: number;
        try {
          top = view.coordsAtPos((range.word ?? range.sentence).from).top;
        } catch {
          return;
        }
        const box = host.getBoundingClientRect();
        const y = top - box.top;
        const h = host.clientHeight;
        // Only move when the words leave the middle of the screen, so it doesn't jiggle every word.
        if (y > h * 0.15 && y < h * 0.62) return;
        ownScrollUntil = Date.now() + 700;
        host.scrollTo({ top: Math.max(0, host.scrollTop + y - h * FOCUS_AT), behavior: 'smooth' });
      };

      const lookAway = () => {
        if (!readKey.getState(view.state)) return;
        following = false;
        if (quiet) clearTimeout(quiet);
        quiet = setTimeout(() => {
          quiet = null;
          following = true;
          follow();
        }, QUIET_MS);
      };
      const onScroll = () => {
        if (Date.now() < ownScrollUntil) return;
        lookAway();
      };
      const setReadingClass = (on: boolean) => host?.classList.toggle('reading', on);

      document.addEventListener('touchstart', lookAway, { passive: true, capture: true });
      host?.addEventListener('scroll', onScroll, { passive: true });
      return {
        update(v, prev) {
          const now = readKey.getState(v.state);
          const before = readKey.getState(prev);
          if (now === before) return;
          setReadingClass(!!now);
          if (!now) {
            following = true;
            if (quiet) clearTimeout(quiet);
            quiet = null;
            return;
          }
          if (!before || now.nudge !== before.nudge) {
            following = true;
            if (quiet) clearTimeout(quiet);
            quiet = null;
          }
          if (now.mark !== before?.mark || now.nudge !== before?.nudge) follow();
        },
        destroy() {
          if (quiet) clearTimeout(quiet);
          document.removeEventListener('touchstart', lookAway, { capture: true });
          host?.removeEventListener('scroll', onScroll);
          setReadingClass(false);
        },
      };
    },
  });
}
