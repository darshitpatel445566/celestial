/**
 * Link ids for a note's parts. Every heading at the top level carries a short id of its own
 * (`data-sid`), so a link to that part still finds it after the heading is renamed or moved. Ids
 * are given as the note opens and whenever a heading appears (a pasted copy of one gets a new id);
 * giving them is never an edit to undo, and the app doesn't count it as a change to the note.
 */
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';

const sidKey = new PluginKey('celSectionIds');

export const newSid = () => `s${Math.random().toString(36).slice(2, 10)}`;

/** A step giving each top-level heading without an id (or with one used above it) its own; null if all have one. */
export function fixSectionIds(state: EditorState): Transaction | null {
  const seen = new Set<string>();
  let tr: Transaction | null = null;
  state.doc.forEach((node, pos) => {
    if (node.type.name !== 'heading') return;
    const sid = node.attrs.sid as string | null;
    if (sid && !seen.has(sid)) {
      seen.add(sid);
      return;
    }
    let fresh = newSid();
    while (seen.has(fresh)) fresh = newSid();
    seen.add(fresh);
    // Same size, so the positions after it don't move.
    tr = (tr ?? state.tr).setNodeMarkup(pos, undefined, { ...node.attrs, sid: fresh });
  });
  return tr ? (tr as Transaction).setMeta('addToHistory', false).setMeta(sidKey, true) : null;
}

export const SectionIds = Extension.create({
  name: 'celSectionIds',

  addGlobalAttributes() {
    return [
      {
        types: ['heading'],
        attributes: {
          sid: {
            default: null,
            // Splitting a heading: the second half is a new part.
            keepOnSplit: false,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-sid'),
            renderHTML: (attrs: { sid?: string | null }) => (attrs.sid ? { 'data-sid': attrs.sid } : {}),
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: sidKey,
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.docChanged)) return null;
          return fixSectionIds(state);
        },
        view(view) {
          // The note as it opened (no step made it, so nothing above saw it).
          const t = setTimeout(() => {
            if (view.isDestroyed) return;
            const tr = fixSectionIds(view.state);
            if (tr) view.dispatch(tr);
          }, 0);
          return {
            destroy() {
              clearTimeout(t);
            },
          };
        },
      }),
    ];
  },
});
