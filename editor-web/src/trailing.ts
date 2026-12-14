import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

/**
 * A note always ends with a line to write on: after a photo, a file or a table at the very end, an
 * empty line is added, so a tap below the last thing puts the caret there. (Saving ignores
 * that empty line: opening an old note doesn't count as an edit.)
 */
export const TrailingLine = Extension.create({
  name: 'trailingLine',
  addProseMirrorPlugins() {
    const key = new PluginKey('celTrailingLine');
    // Lists and quotes are left by pressing Enter; a photo, file or table can't be.
    const needsLine = (last: { isAtom: boolean; type: { name: string } } | null | undefined) =>
      !!last && (last.isAtom || last.type.name === 'table');
    return [
      new Plugin({
        key,
        appendTransaction: (_trs, _old, state) => {
          if (!needsLine(state.doc.lastChild)) return null;
          const tr = state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create());
          // Not something to undo.
          return tr.setMeta('addToHistory', false);
        },
        // A note opened as it was saved (no change yet) gets its line too.
        view: (view) => {
          setTimeout(() => {
            const { state } = view;
            if (view.isDestroyed || !needsLine(state.doc.lastChild)) return;
            view.dispatch(state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create()).setMeta('addToHistory', false));
          }, 0);
          return {};
        },
      }),
    ];
  },
});
