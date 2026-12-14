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

/** A top-level block that carries a link to `url`. */
function hasLink(node: PMNode, url: string): boolean {
  let found = false;
  node.descendants((n) => {
    if (found) return false;
    if (n.isText && n.marks.some((m) => m.type.name === 'link' && m.attrs.href === url)) found = true;
    return !found;
  });
  return found;
}

/**
 * Where quotes for `of` go: after its card (a PDF), its link box (`lb:<address>`) or the line with
 * its link (`link:<address>`), and after the quotes already there for it. Null when it's gone.
 */
function afterAnchor(editor: Editor, of: string): number | null {
  const box = of.startsWith('lb:');
  if (!box && !of.startsWith('link:')) return afterCardText(editor, of);
  const url = of.slice(of.indexOf(':') + 1);
  const { doc } = editor.state;
  let index = -1;
  let end = 0;
  doc.forEach((node, offset, i) => {
    if (index >= 0) return;
    if (box ? node.type.name === 'linkBox' && node.attrs.url === url : hasLink(node, url)) {
      index = i;
      end = offset + node.nodeSize;
    }
  });
  if (index < 0) return null;
  for (let i = index + 1; i < doc.childCount && doc.child(i).attrs.of === of; i++) end += doc.child(i).nodeSize;
  return end;
}

/** Puts the quotes under the card, box or link `of` (after what is there), or at the end of the note. */
export function insertQuotes(editor: Editor, of: string | null, items: QuoteItem[]): boolean {
  const clean = items.map((q) => ({ ...q, text: q.text.replace(/[ \t]+/g, ' ').trim() })).filter((q) => q.text);
  if (!clean.length) return false;
  const { state } = editor;
  const { schema } = state;
  const under = of ? afterAnchor(editor, of) : null;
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
