/**
 * Find in note: every match of the words lit softly, the current one strongly and kept in view.
 * The app's find bar sends the words and next / previous; the page answers how many and which.
 */
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';

import type { CelMessage } from '../../src/notes/editor/protocol';
import { textOf } from './read';

type Hit = { from: number; to: number };
type Finding = { query: string; hits: Hit[]; index: number };
type Meta = { finding: Finding | null };

const findKey = new PluginKey<Finding | null>('celFind');

function hitsOfOne(doc: PMNode, q: string): Hit[] {
  const out: Hit[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = textOf(node).toLowerCase();
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + q.length)) {
      out.push({ from: pos + 1 + i, to: pos + 1 + i + q.length });
    }
    return false;
  });
  return out;
}

/**
 * Where the words are, in order (case doesn't matter; within one line at a time). The whole phrase
 * when it is there, else each word (search finds notes with the words anywhere).
 */
export function hitsOf(doc: PMNode, query: string): Hit[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return [];
  const phrase = hitsOfOne(doc, q);
  const words = q.split(' ').map((w) => w.replace(/^#/, '')).filter(Boolean);
  if (phrase.length || words.length < 2) return phrase;
  const all = words.flatMap((w) => hitsOfOne(doc, w)).sort((a, b) => a.from - b.from || b.to - a.to);
  return all.filter((h, i) => i === 0 || h.from >= all[i - 1].to);
}

function set(editor: Editor, finding: Finding | null) {
  const meta: Meta = { finding };
  editor.view.dispatch(editor.state.tr.setMeta(findKey, meta).setMeta('addToHistory', false));
}

function tell(editor: Editor, post: (m: CelMessage) => void) {
  const f = findKey.getState(editor.state);
  post({ type: 'cel-find', payload: { count: f?.hits.length ?? 0, index: f && f.hits.length ? f.index : -1 } });
}

/** New words: the first match at or after the top of the screen becomes the current one. */
export function find(editor: Editor, query: string, post: (m: CelMessage) => void) {
  const hits = hitsOf(editor.state.doc, query);
  let index = 0;
  const host = editor.view.dom.closest('.page') as HTMLElement | null;
  if (host && hits.length) {
    const top = host.getBoundingClientRect().top;
    const visible = hits.findIndex((h) => {
      try {
        return editor.view.coordsAtPos(h.from).top >= top;
      } catch {
        return false;
      }
    });
    index = Math.max(0, visible);
  }
  set(editor, { query, hits, index });
  tell(editor, post);
}

export function findStep(editor: Editor, dir: 1 | -1, post: (m: CelMessage) => void) {
  const f = findKey.getState(editor.state);
  if (!f || !f.hits.length) return;
  set(editor, { ...f, index: (f.index + dir + f.hits.length) % f.hits.length });
  tell(editor, post);
}

export function findEnd(editor: Editor) {
  if (findKey.getState(editor.state)) set(editor, null);
}

export function findPlugin(post: (m: CelMessage) => void) {
  return new Plugin<Finding | null>({
    key: findKey,
    state: {
      init: () => null,
      apply(tr, value, _old, state) {
        const meta = tr.getMeta(findKey) as Meta | undefined;
        if (meta) return meta.finding;
        if (!value || !tr.docChanged) return value;
        // Typing while finding: the matches follow the text.
        const hits = hitsOf(state.doc, value.query);
        return { ...value, hits, index: Math.min(value.index, Math.max(0, hits.length - 1)) };
      },
    },
    props: {
      decorations(state) {
        const f = findKey.getState(state);
        if (!f || !f.hits.length) return null;
        return DecorationSet.create(
          state.doc,
          f.hits.map((h, i) => Decoration.inline(h.from, h.to, { class: i === f.index ? 'find-hit current' : 'find-hit' })),
        );
      },
    },
    view(view: EditorView) {
      const host = (view.dom.closest('.page') as HTMLElement | null) ?? null;
      return {
        update(v, prev) {
          const now = findKey.getState(v.state);
          const before = findKey.getState(prev);
          if (!now || !now.hits.length || !host) return;
          if (before && before.index === now.index && before.query === now.query && !(v.state.doc !== prev.doc)) return;
          if (v.state.doc !== prev.doc && before?.query === now.query) {
            // The words changed under an open find: tell the bar, don't jump.
            post({ type: 'cel-find', payload: { count: now.hits.length, index: now.index } });
            return;
          }
          const hit = now.hits[now.index];
          try {
            const y = v.coordsAtPos(hit.from).top - host.getBoundingClientRect().top;
            const h = host.clientHeight;
            if (y < h * 0.12 || y > h * 0.7) host.scrollTo({ top: Math.max(0, host.scrollTop + y - h * 0.35), behavior: 'smooth' });
          } catch {
            // Not on the page (e.g. under a folded heading).
          }
        },
      };
    },
  });
}
