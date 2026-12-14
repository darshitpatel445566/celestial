/**
 * Quotes put into a note from elsewhere (a PDF's highlights now; web pages next): a quote block with
 * the words and a small source line under them ("— Rates.pdf, page 4"), then a line for your own
 * thoughts. The source line keeps what it opens in `data-qsrc` (e.g. `pdf:<id>:<page>`): tapped
 * while reading, the app opens it there.
 *
 * Quotes from a PDF go under its card, after what is already there (marked with its id, `data-of`,
 * like a voice note's text), so they stay together in the order they were added.
 */
import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';

import type { QuoteItem } from '../../src/notes/editor/protocol';
import { afterCardText } from './attachments';

export const QuoteSource = Extension.create({
  name: 'quoteSource',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          qsrc: {
            default: null,
            keepOnSplit: false,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-qsrc'),
            renderHTML: (attrs: Record<string, unknown>) => (attrs.qsrc ? { 'data-qsrc': String(attrs.qsrc) } : {}),
          },
        },
      },
    ];
  },
});

/** Puts the quotes under the card `of` (after what is there), or at the end of the note. */
export function insertQuotes(editor: Editor, of: string | null, items: QuoteItem[]): boolean {
  const clean = items.map((q) => ({ ...q, text: q.text.replace(/[ \t]+/g, ' ').trim() })).filter((q) => q.text);
  if (!clean.length) return false;
  const { state } = editor;
  const { schema } = state;
  const under = of ? afterCardText(editor, of) : null;
  const mark = under !== null ? of : null;
  const text = (t: string) => (t ? schema.text(t) : null);
  const nodes: PMNode[] = [];
  for (const q of clean) {
    const lines = q.text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const body = lines.map((l) => schema.nodes.paragraph.create({ of: mark }, text(l)));
    const source = schema.nodes.paragraph.create({ of: mark, qsrc: q.src || null }, text(`— ${q.source}`));
    nodes.push(schema.nodes.blockquote.create({ of: mark }, [...body, source]));
    nodes.push(schema.nodes.paragraph.create({ of: mark }, text((q.note ?? '').trim())));
  }
  let at: number;
  if (under !== null) at = under;
  else {
    // At the end, above a last empty line if there is one.
    const last = state.doc.lastChild;
    at = last && last.type.name === 'paragraph' && last.content.size === 0 && state.doc.childCount > 1 ? state.doc.content.size - last.nodeSize : state.doc.content.size;
  }
  editor.view.dispatch(state.tr.insert(at, nodes));
  return true;
}
