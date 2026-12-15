/**
 * Quotes put into a note from elsewhere (a PDF's highlights, web pages, the Look up sheet): a quote
 * block with the words and a small source line under them ("— Rates.pdf, page 4"), then a line for
 * your own thoughts. The source line keeps what it opens in `data-qsrc` (e.g. `pdf:<id>:<page>`):
 * tapped while reading, the app opens it there.
 *
 * Quotes from a PDF go under its card, after what is already there (marked with its id, `data-of`,
 * like a voice note's text), so they stay together in the order they were added. Quotes from the
 * Look up sheet go under the line the words were looked up from.
 */
import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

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

// ── Look up: the line the words came from ────────────────────────────────────

/** The start of the top-level line the last Look up came from (kept as the note changes), and the mark its quotes carry. */
type LookupAt = { pos: number; key: string } | null;
const lookupKey = new PluginKey<LookupAt>('celLookup');

export function lookupPlugin() {
  return new Plugin<LookupAt>({
    key: lookupKey,
    state: {
      init: () => null,
      apply(tr, value) {
        const meta = tr.getMeta(lookupKey) as LookupAt | undefined;
        if (meta !== undefined) return meta;
        if (!value || !tr.docChanged) return value;
        return { ...value, pos: tr.mapping.map(value.pos, 1) };
      },
    },
  });
}

/** Remembers the line a Look up came from: the quotes added from that sheet go under it. */
export function markLookup(view: EditorView, at: number) {
  const { doc } = view.state;
  const $at = doc.resolve(Math.min(Math.max(at, 0), doc.content.size));
  const pos = $at.depth >= 1 ? $at.before(1) : $at.pos;
  view.dispatch(view.state.tr.setMeta(lookupKey, { pos, key: `lk-${Date.now().toString(36)}` }));
}

/** Under the looked-up line (and the quotes already added from that Look up). Null when there's none. */
function afterLookup(editor: Editor): { at: number; mark: string } | null {
  const look = lookupKey.getState(editor.state);
  if (!look) return null;
  const { doc } = editor.state;
  const index = doc.resolve(Math.min(look.pos, doc.content.size)).index(0);
  if (index >= doc.childCount) return null;
  let end = 0;
  for (let i = 0; i <= index; i++) end += doc.child(i).nodeSize;
  for (let i = index + 1; i < doc.childCount && doc.child(i).attrs.of === look.key; i++) end += doc.child(i).nodeSize;
  return { at: end, mark: look.key };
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

/**
 * Puts the quotes under the card, box or link `of` (after what is there), under the looked-up line
 * (`lookup`), or at the end of the note.
 */
export function insertQuotes(editor: Editor, of: string | null, items: QuoteItem[]): boolean {
  const clean = items.map((q) => ({ ...q, text: q.text.replace(/[ \t]+/g, ' ').trim() })).filter((q) => q.text);
  if (!clean.length) return false;
  const { state } = editor;
  const { schema } = state;
  let anchor: { at: number; mark: string } | null = null;
  if (of === 'lookup') anchor = afterLookup(editor);
  else if (of) {
    const after = afterAnchor(editor, of);
    if (after !== null) anchor = { at: after, mark: of };
  }
  const under = anchor ? anchor.at : null;
  const mark = anchor ? anchor.mark : null;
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
