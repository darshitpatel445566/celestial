/**
 * "Linked from" at the bottom of a note: the notes that link to this one, each with the line its
 * link sits in. Tapping one opens that note at its link. It sits under the note's text (outside
 * what can be edited), and steps aside while typing.
 */
import { Plugin, PluginKey } from '@tiptap/pm/state';

import type { Backlink, CelMessage } from '../../src/notes/editor/protocol';
import { NOTE_ICON } from './noteLink';

let box: HTMLElement | null = null;
let items: Backlink[] = [];
let typing = false;

function render() {
  if (!box) return;
  box.replaceChildren();
  box.hidden = !items.length || typing;
  if (!items.length) return;
  const label = document.createElement('div');
  label.className = 'bl-label';
  label.textContent = 'Linked from';
  box.append(label);
  for (const it of items) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'bl-row';
    row.setAttribute('data-id', it.id);
    row.setAttribute('aria-label', `Open ${it.title || 'Untitled note'}, which links here${it.line ? `: ${it.line}` : ''}`);
    row.innerHTML = NOTE_ICON;
    const words = document.createElement('span');
    words.className = 'bl-words';
    const title = document.createElement('span');
    title.className = 'bl-title';
    title.textContent = it.title || 'Untitled note';
    words.append(title);
    if (it.line) {
      const line = document.createElement('span');
      line.className = 'bl-line';
      line.textContent = it.line;
      words.append(line);
    }
    row.append(words);
    box.append(row);
  }
}

/** The app's list (on opening, and again when the note comes back into view). */
export function setBacklinks(list: Backlink[]) {
  items = list;
  render();
}

/** While typing the list steps aside (it is for reading). */
export function backlinksTyping(up: boolean) {
  if (typing === up) return;
  typing = up;
  render();
}

export function backlinksPlugin(post: (m: CelMessage) => void) {
  return new Plugin({
    key: new PluginKey('celBacklinks'),
    view(view) {
      const el = document.createElement('div');
      el.className = 'backlinks';
      el.hidden = true;
      // Under the note's text, outside what can be edited.
      view.dom.after(el);
      box = el;
      render();
      el.addEventListener('mousedown', (e) => e.preventDefault());
      el.addEventListener('click', (e) => {
        const row = (e.target as Element).closest('.bl-row');
        const id = row?.getAttribute('data-id');
        if (!id) return;
        e.preventDefault();
        post({ type: 'cel-backlink-open', payload: id });
      });
      return {
        destroy() {
          el.remove();
          if (box === el) box = null;
        },
      };
    },
  });
}
