/**
 * Templates on the page: a new note filled from one (its title and text), or a part of one put in
 * at the caret. The app fills in {date}, {time} and {day} and leaves out a template's files before
 * sending the HTML; here it only becomes the note's own text.
 */
import type { Editor } from '@tiptap/core';
import { DOMParser as PMDOMParser } from '@tiptap/pm/model';
import type { Fragment, Node as PMNode } from '@tiptap/pm/model';
import { Selection, TextSelection } from '@tiptap/pm/state';

import { titleHtml } from '../../src/notes/editor/protocol';
import { everFocused } from './attachments';

/** A line still to be filled in: empty, or a label waiting for words ("With: "). */
const toFill = (n: PMNode) => n.isTextblock && (n.content.size === 0 || /:\s*$/.test(n.textContent));

/** The caret at the end of the first line to fill in between `from` and `to`, if any. */
function firstToFill(doc: PMNode, from: number, to: number): Selection | null {
  let at = -1;
  doc.nodesBetween(from, to, (node, pos) => {
    if (at >= 0) return false;
    if (toFill(node)) {
      at = pos + 1 + node.content.size;
      return false;
    }
    return true;
  });
  return at >= 0 ? TextSelection.create(doc, at) : null;
}

/** The whole note becomes the template's title and text (one step to undo). */
export function applyTemplate(editor: Editor, title: string, html: string, caret?: 'title') {
  const { state } = editor;
  const box = document.createElement('div');
  box.innerHTML = titleHtml(title) + (html.trim() ? html : '<p></p>');
  const doc = PMDOMParser.fromSchema(state.schema).parse(box);
  const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content);
  // The caret goes where writing starts: an open title ("Book: "), else the first line to fill.
  const first = tr.doc.firstChild;
  const sel =
    caret === 'title' && first?.type.name === 'noteTitle'
      ? TextSelection.create(tr.doc, first.nodeSize - 1)
      : (firstToFill(tr.doc, 0, tr.doc.content.size) ?? Selection.atEnd(tr.doc));
  tr.setSelection(sel);
  editor.view.dispatch(tr.scrollIntoView());
}

/**
 * A template's part (or all of it) at the caret: in place of an empty line, else after the caret's
 * line. In the title, or when the note was only being read, at the end of the note.
 */
export function insertBlocks(editor: Editor, html: string) {
  const box = document.createElement('div');
  box.innerHTML = html;
  const { state } = editor;
  const content: Fragment = PMDOMParser.fromSchema(state.schema).parseSlice(box).content;
  if (!content.size) return;
  const { doc } = state;
  const first = doc.firstChild;
  const titleEnd = first?.type.name === 'noteTitle' ? first.nodeSize : 0;
  const $at = state.selection.$from;
  let from: number;
  let to: number;
  if ((!everFocused() && !editor.view.hasFocus()) || $at.pos < titleEnd) {
    const last = doc.lastChild;
    from = last && last.type.name === 'paragraph' && last.content.size === 0 && doc.childCount > 1 ? doc.content.size - last.nodeSize : doc.content.size;
    to = from;
  } else if ($at.depth === 0) {
    from = to = $at.pos;
  } else {
    const start = $at.before(1);
    const line = doc.child($at.index(0));
    from = start;
    to = line.type.name === 'paragraph' && line.content.size === 0 ? start + line.nodeSize : start;
    if (to === start) from = to = start + line.nodeSize;
  }
  const tr = state.tr.replaceWith(from, to, content);
  const end = from + content.size;
  tr.setSelection(firstToFill(tr.doc, from, end) ?? Selection.near(tr.doc.resolve(end), -1));
  editor.view.dispatch(tr.scrollIntoView());
}
