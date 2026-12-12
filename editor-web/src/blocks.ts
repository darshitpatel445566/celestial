/**
 * Moving paragraphs left and right, and tables (with their row and column buttons).
 */
import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// ── Paragraphs move left and right ──────────────────────────────────────────

export const MAX_INDENT = 6;

const INDENTED = ['paragraph', 'heading'];
/** Lists move by their own rule (sub-points); tables and quotes are left alone. */
const SKIP_INSIDE = ['bulletList', 'orderedList', 'dashList', 'taskList', 'table'];

const clampIndent = (n: number) => Math.max(0, Math.min(MAX_INDENT, n));

/**
 * A step to the right or left for whole paragraphs and headings (24 px each, six at most), saved
 * with the note as data-indent. Tab and Shift+Tab do it on a keyboard, outside lists and tables.
 */
export const Indent = Extension.create({
  name: 'celIndent',
  addGlobalAttributes() {
    return [
      {
        types: INDENTED,
        attributes: {
          indent: {
            default: 0,
            parseHTML: (el: HTMLElement) => clampIndent(parseInt(el.getAttribute('data-indent') ?? '0', 10) || 0),
            renderHTML: (attrs: Record<string, unknown>) =>
              attrs.indent ? { 'data-indent': String(attrs.indent) } : {},
          },
        },
      },
    ];
  },
  addKeyboardShortcuts() {
    const move = (dir: 1 | -1) => () => {
      if (inListOrTable(this.editor.state)) return false;
      return indentParagraphs(this.editor, dir);
    };
    return { Tab: move(1), 'Shift-Tab': move(-1) };
  },
});

/** Inside a list or a table (or the title, which never moves). */
export function inListOrTable(state: EditorState): boolean {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if (SKIP_INSIDE.includes($from.node(d).type.name)) return true;
  }
  return false;
}

/** Moves every paragraph and heading in the selection one step. False when none could move. */
export function indentParagraphs(editor: Editor, dir: 1 | -1): boolean {
  const { state } = editor;
  const { from, to } = state.selection;
  const tr = state.tr;
  state.doc.nodesBetween(from, to, (node: PMNode, pos: number) => {
    if (SKIP_INSIDE.includes(node.type.name)) return false;
    if (INDENTED.includes(node.type.name)) {
      const now = (node.attrs.indent as number) ?? 0;
      const next = clampIndent(now + dir);
      if (next !== now) tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next });
      return false;
    }
    return true;
  });
  if (!tr.docChanged) return false;
  editor.view.dispatch(tr);
  return true;
}

// ── Tables ──────────────────────────────────────────────────────────────────

/** Tables fit the page: cells wrap their words, and the table is never wider than the screen. */
export const TABLE_EXTENSIONS = [
  Table.configure({ resizable: false, cellMinWidth: 40, allowTableNodeSelection: false }),
  TableRow,
  TableHeader,
  TableCell,
];

const ICON = (path: string) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

type TableAction = { key: string; label: string; icon: string; run: (editor: Editor) => boolean; danger?: boolean };

const TABLE_ACTIONS: TableAction[] = [
  { key: 'row', label: 'Row', icon: ICON('<path d="M12 5v14M5 12h14"/>'), run: (e) => e.chain().addRowAfter().run() },
  { key: 'col', label: 'Column', icon: ICON('<path d="M12 5v14M5 12h14"/>'), run: (e) => e.chain().addColumnAfter().run() },
  { key: 'delRow', label: 'Row', icon: ICON('<path d="M5 12h14"/>'), run: (e) => e.chain().deleteRow().run() },
  { key: 'delCol', label: 'Column', icon: ICON('<path d="M5 12h14"/>'), run: (e) => e.chain().deleteColumn().run() },
  {
    key: 'delTable',
    label: 'Delete table',
    icon: ICON('<path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13"/>'),
    run: (e) => e.chain().deleteTable().run(),
    danger: true,
  },
];

const tableControlsKey = new PluginKey('celTableControls');

/** Where the table around the caret starts, if the caret is in one. */
function tableStart(state: EditorState): number | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === 'table') return $from.before(d);
  }
  return null;
}

/**
 * While the caret is in a table, a row of small buttons sits above it: + Row, + Column, − Row,
 * − Column, Delete table (as in the Notes design). They keep the keyboard where it is.
 */
export function tableControlsPlugin(editor: () => Editor, haptic: () => void) {
  const controls = () => {
    const row = document.createElement('div');
    row.className = 'table-tools';
    row.contentEditable = 'false';
    row.setAttribute('role', 'toolbar');
    row.setAttribute('aria-label', 'Table');
    for (const a of TABLE_ACTIONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `table-tool${a.danger ? ' danger icon-only' : ''}`;
      const sign = a.key === 'row' || a.key === 'col' ? 'Add' : a.key === 'delTable' ? '' : 'Remove';
      b.setAttribute('aria-label', sign ? `${sign} ${a.label.toLowerCase()}` : a.label);
      // Delete table is the bin alone, so the five buttons fit one line.
      b.innerHTML = a.danger ? a.icon : `${a.icon}<span>${a.label}</span>`;
      const act = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        if (a.run(editor())) haptic();
      };
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('touchend', act);
      b.addEventListener('click', act);
      row.append(b);
    }
    return row;
  };
  return new Plugin({
    key: tableControlsKey,
    props: {
      decorations(state) {
        const at = tableStart(state);
        if (at === null || !editor().isEditable) return null;
        return DecorationSet.create(state.doc, [
          // Just before the table (after the folder chip when the table is the note's first block).
          Decoration.widget(at, controls, { side: 1, key: 'table-tools', ignoreSelection: true, stopEvent: () => true }),
        ]);
      },
    },
  });
}
