/**
 * Dictation: while someone speaks, the words being heard show in grey at the caret (not part of
 * the note yet); each finished phrase is typed there, with a space before it when needed and a
 * capital letter at the start of a sentence. The app sends the words; the page only places them.
 */
import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

type Dictating = { on: boolean; heard: string };

const dictKey = new PluginKey<Dictating>('celDictate');

function setState(editor: Editor, next: Dictating) {
  editor.view.dispatch(editor.state.tr.setMeta(dictKey, next).setMeta('addToHistory', false));
}

/** What sits just before the caret in its line ('' at the start of a line). */
function before(editor: Editor): { text: string; inTitle: boolean } {
  const { $head } = editor.state.selection;
  const inTitle = $head.parent.type.name === 'noteTitle';
  if (!$head.parent.isTextblock) return { text: '', inTitle };
  return { text: $head.parent.textBetween(0, $head.parentOffset, '\n', ' '), inTitle };
}

/** The phrase as it should be typed after `prev`: a space when needed, a capital to start a sentence. */
export function shape(prev: string, phrase: string): string {
  let t = phrase.replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const sentenceStart = !prev.trim() || /[.?!]["')\]]?\s*$/.test(prev);
  // Capitals after . ? ! inside the phrase, and at its start when a sentence starts there.
  t = t.replace(/([.?!]["')\]]?\s+)([a-z])/g, (_m, mark: string, letter: string) => mark + letter.toUpperCase());
  if (sentenceStart) t = t.replace(/^([^A-Za-z]*)([a-z])/, (_m, lead: string, letter: string) => lead + letter.toUpperCase());
  const needsSpace = prev.length > 0 && !/\s$/.test(prev) && !/^[,.?!;:)]/.test(t);
  return (needsSpace ? ' ' : '') + t;
}

export function dictatePlugin() {
  return new Plugin<Dictating>({
    key: dictKey,
    state: {
      init: () => ({ on: false, heard: '' }),
      apply(tr, value) {
        const meta = tr.getMeta(dictKey) as Dictating | undefined;
        return meta ?? value;
      },
    },
    props: {
      decorations(state) {
        const d = dictKey.getState(state);
        if (!d?.on) return null;
        const head = state.selection.head;
        const $head = state.selection.$head;
        const prev = $head.parent.isTextblock ? $head.parent.textBetween(0, $head.parentOffset, '\n', ' ') : '';
        const shown = d.heard ? shape(prev, d.heard) : '';
        const widget = Decoration.widget(
          head,
          () => {
            const span = document.createElement('span');
            span.className = 'dict-live';
            span.setAttribute('aria-hidden', 'true');
            span.textContent = shown;
            const bar = document.createElement('i');
            bar.className = 'dict-caret';
            span.appendChild(bar);
            return span;
          },
          { side: 1, key: `dict-${shown}` }
        );
        return DecorationSet.create(state.doc, [widget]);
      },
    },
  });
}

/** Keeps the place in view (the keyboard is down while dictating). */
function keepInView(editor: Editor) {
  requestAnimationFrame(() => {
    const el = document.querySelector('.dict-live');
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

export function dictStart(editor: Editor) {
  const sel = editor.state.selection;
  // From a picked block (a photo, say), the words go on the line after it.
  if (!(sel instanceof TextSelection)) {
    const near = TextSelection.near(editor.state.doc.resolve(sel.to), 1);
    editor.view.dispatch(editor.state.tr.setSelection(near));
  }
  setState(editor, { on: true, heard: '' });
  keepInView(editor);
}

export function dictHeard(editor: Editor, text: string) {
  const d = dictKey.getState(editor.state);
  if (!d?.on) return;
  setState(editor, { on: true, heard: text });
  keepInView(editor);
}

/** A finished phrase: typed at the caret. */
export function dictType(editor: Editor, text: string) {
  const { text: prev, inTitle } = before(editor);
  const phrase = shape(prev, inTitle ? text.replace(/\s*\n\s*/g, ' ') : text);
  const d = dictKey.getState(editor.state);
  const { state } = editor;
  const tr = state.tr;
  if (phrase) {
    // Bold or slanted carries on; a link or highlight ends where the spoken words begin.
    const { from, to } = state.selection;
    const marks = (state.storedMarks ?? state.selection.$from.marks()).filter(
      (m) => m.type.name !== 'link' && m.type.name !== 'highlight'
    );
    tr.replaceWith(from, to, state.schema.text(phrase, marks));
    tr.setSelection(TextSelection.create(tr.doc, from + phrase.length));
  }
  if (d?.on) tr.setMeta(dictKey, { on: true, heard: '' });
  editor.view.dispatch(tr.scrollIntoView());
  keepInView(editor);
}

export function dictEnd(editor: Editor) {
  setState(editor, { on: false, heard: '' });
}
