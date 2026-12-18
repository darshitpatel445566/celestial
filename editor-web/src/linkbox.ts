/**
 * Link boxes: a web link shown as a box with the page's picture, title, a line about it and the
 * site (`<div class="lb" data-link-box data-url>`). The note keeps only the address; the app fetches
 * the preview on the phone and keeps it, so a box looks the same in every note and offline.
 *
 * A link pasted alone on an empty line becomes a box (also when the keyboard's clipboard types it
 * in). With the caret in a link, a small bar offers Open · Show as box · Copy. Tapping a box opens
 * it; its ⋯ asks the app for more (Show as link, Refresh, Delete…).
 */
import { Extension, getMarkRange, mergeAttributes, Node } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

import type { CelMessage, LinkBoxPreview } from '../../src/notes/editor/protocol';
import { hostOf, singleUrl } from '../../src/notes/linkMeta';
import { place } from './menuPlace';

const previews = new Map<string, LinkBoxPreview>();
const asked = new Set<string>();
let postOut: (m: CelMessage) => void = () => {};

const SVG = (path: string, size = 22) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const GLOBE = SVG('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', 24);
const MORE = SVG('<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>', 20);
/** The link bars' Open (web links here; note links use the same). */
export const OPEN = SVG('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 20);
const BOX = SVG('<rect x="3" y="5" width="18" height="14" rx="3"/><rect x="6" y="8" width="5" height="8" rx="1"/><path d="M14 9h4M14 13h3"/>', 20);
const COPY = SVG('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>', 20);

const esc = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** "https://www.amazon.in/dp/B0C1…" for a box whose page couldn't be read. */
const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 80);

function render(dom: HTMLElement, url: string) {
  const p = previews.get(url);
  const host = hostOf(url);
  dom.className = 'lb';
  dom.dataset.linkBox = '';
  dom.dataset.url = url;
  dom.contentEditable = 'false';
  const ready = p?.state === 'ready';
  const title = ready && p.title ? p.title : host;
  const line = ready ? p.description : p?.state === 'failed' ? shortUrl(url) : 'Getting the preview…';
  const site = ready && p.site ? p.site : host;
  const thumb = p?.image ? `<img alt="" src="${esc(p.image)}">` : GLOBE;
  dom.classList.toggle('loading', !p);
  dom.innerHTML =
    `<div class="lb-card"><span class="lb-thumb${p?.image ? ' has-img' : ''}">${thumb}</span>` +
    `<span class="lb-text"><b>${esc(title)}</b>${line ? `<small class="lb-desc">${esc(line)}</small>` : ''}` +
    `<small class="lb-site">${esc(site)}</small></span>` +
    `<button type="button" class="lb-more" aria-label="More for this link">${MORE}</button></div>`;
  if (!p) askWhenNear(dom, url);
}

function ask(url: string) {
  if (asked.has(url)) return;
  asked.add(url);
  postOut({ type: 'cel-lb-need', payload: url });
}

let near: IntersectionObserver | null = null;
/** A box's preview is asked for when it comes within about a screen and a half of view. */
function askWhenNear(dom: HTMLElement, url: string) {
  if (asked.has(url)) return;
  if (typeof IntersectionObserver === 'undefined') {
    ask(url);
    return;
  }
  near ??= new IntersectionObserver(
    (seen) => {
      for (const e of seen) {
        if (!e.isIntersecting) continue;
        near?.unobserve(e.target);
        ask((e.target as HTMLElement).dataset.url ?? '');
      }
    },
    { rootMargin: '1200px 0px 1200px 0px' }
  );
  near.observe(dom);
}

/** The app's answer: every box for this address shows it. */
export function setLinkPreview(url: string, p: LinkBoxPreview) {
  previews.set(url, p);
  asked.delete(url);
  asked.add(url);
  document.querySelectorAll<HTMLElement>('.lb').forEach((el) => {
    if (el.dataset.url === url) render(el, url);
  });
}

/**
 * The line a box puts in the note's plain text (lists show it): the site. It never changes, so a
 * preview arriving doesn't count as an edit; the page's title and words are in search all the same.
 */
export const linkBoxLine = (url: string) => hostOf(url);

export function linkBoxNode(post: (m: CelMessage) => void) {
  postOut = post;
  return Node.create({
    name: 'linkBox',
    group: 'block',
    atom: true,
    selectable: true,
    draggable: false,
    // No priority of its own: a high one would make it the first kind of block, and ProseMirror
    // then makes an empty link box wherever it needs a blank line (select all → delete). Its paste
    // handling goes first through LinkBoxPlugins instead.
    addAttributes() {
      return {
        url: {
          default: '',
          parseHTML: (el: HTMLElement) => el.getAttribute('data-url') ?? '',
          renderHTML: (a: Record<string, unknown>) => ({ 'data-url': String(a.url ?? '') }),
        },
      };
    },
    parseHTML() {
      return [{ tag: 'div[data-link-box]' }];
    },
    renderHTML({ HTMLAttributes }) {
      return ['div', mergeAttributes({ class: 'lb', 'data-link-box': '' }, HTMLAttributes)];
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('div');
        let url = String(node.attrs.url ?? '');
        render(dom, url);
        return {
          dom,
          update(next) {
            if (next.type.name !== 'linkBox') return false;
            const u = String(next.attrs.url ?? '');
            if (u !== url) {
              url = u;
              render(dom, url);
            }
            return true;
          },
          ignoreMutation: () => true,
          // Taps on it are its own (open, ⋯), not the editor's.
          stopEvent: (e) => /^(touch|mouse|click|pointer)/.test(e.type),
        };
      };
    },
  });
}

/** The link box's taps and paste, ahead of Link's own paste handling (priority 1000), so a link alone on a line becomes a box. */
export const LinkBoxPlugins = Extension.create({
  name: 'celLinkBoxPlugins',
  priority: 1001,
  addProseMirrorPlugins() {
    return [linkBoxTapPlugin(), pasteAsBoxPlugin()];
  },
});

/** Where a box's block starts (for its ⋯), found from its element. */
function posOfBox(view: EditorView, el: HTMLElement): number {
  let found = -1;
  view.state.doc.descendants((node, pos) => {
    if (found >= 0) return false;
    if (node.type.name === 'linkBox' && view.nodeDOM(pos) === el) found = pos;
    return node.isBlock && node.type.name !== 'linkBox';
  });
  return found;
}

/** Taps on boxes: open, or ⋯ — without raising the keyboard. */
function linkBoxTapPlugin() {
  return new Plugin({
    key: new PluginKey('celLinkBoxTap'),
    view(view) {
      let start: { x: number; y: number; at: number } | null = null;
      const act = (target: HTMLElement | null) => {
        const box = target?.closest?.('.lb') as HTMLElement | null;
        const url = box?.dataset.url;
        if (!box || !url) return false;
        if (target?.closest('.lb-more')) postOut({ type: 'cel-lb-more', payload: { url, pos: posOfBox(view, box) } });
        else postOut({ type: 'cel-lb-open', payload: url });
        return true;
      };
      const onStart = (e: TouchEvent) => {
        const t = e.touches[0];
        start = t ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
      };
      const onEnd = (e: TouchEvent) => {
        const s = start;
        start = null;
        const t = e.changedTouches[0];
        if (!s || !t || Math.abs(t.clientX - s.x) > 10 || Math.abs(t.clientY - s.y) > 10 || Date.now() - s.at > 600) return;
        if (act(e.target as HTMLElement | null)) e.preventDefault();
      };
      const onClick = (e: MouseEvent) => {
        // Mouse (the page tests); touch already acted on touchend.
        if ((e as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } }).sourceCapabilities?.firesTouchEvents) return;
        if (act(e.target as HTMLElement | null)) e.preventDefault();
      };
      view.dom.addEventListener('touchstart', onStart, { passive: true });
      view.dom.addEventListener('touchend', onEnd);
      view.dom.addEventListener('click', onClick);
      return {
        destroy() {
          view.dom.removeEventListener('touchstart', onStart);
          view.dom.removeEventListener('touchend', onEnd);
          view.dom.removeEventListener('click', onClick);
        },
      };
    },
  });
}

/** An empty top-level line at the caret becomes a box for `url` (and an empty line after it). */
function boxOnEmptyLine(view: EditorView, url: string): boolean {
  const { state } = view;
  const { $from, empty } = state.selection;
  if (!empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph' || $from.parent.content.size > 0) return false;
  const { schema } = state;
  const box = schema.nodes.linkBox.create({ url });
  const start = $from.before();
  const tr = state.tr.replaceWith(start, $from.after(), [box, schema.nodes.paragraph.create()]);
  tr.setSelection(TextSelection.create(tr.doc, start + box.nodeSize + 1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

/** A link pasted (or typed in at once by the keyboard's clipboard) alone on an empty line: a box. */
function pasteAsBoxPlugin() {
  return new Plugin({
    key: new PluginKey('celPasteAsBox'),
    props: {
      handlePaste(view, _event, slice) {
        const url = singleUrl(slice.content.textBetween(0, slice.content.size, '\n', '\n'));
        return !!url && boxOnEmptyLine(view, url);
      },
      handleTextInput(view, from, to, text) {
        if (from !== to || text.length < 10) return false;
        const url = singleUrl(text);
        return !!url && boxOnEmptyLine(view, url);
      },
    },
  });
}

// ── The link at the caret ───────────────────────────────────────────────────

type LinkAt = { from: number; to: number; href: string };

function linkAt(state: EditorState): LinkAt | null {
  const { $from, empty } = state.selection;
  if (!empty) return null;
  const type = state.schema.marks.link;
  if (!type) return null;
  const mark = $from.marks().find((m) => m.type === type) ?? $from.nodeBefore?.marks.find((m) => m.type === type);
  if (!mark) return null;
  const range = getMarkRange($from, type, mark.attrs) ?? getMarkRange(state.doc.resolve(Math.max(0, $from.pos - 1)), type, mark.attrs);
  return range ? { ...range, href: String(mark.attrs.href ?? '') } : null;
}

/** The link at the caret as a box: in its place when it is the whole line, else on a line after it. */
export function linkToBox(editor: Editor, link: LinkAt): boolean {
  const { state } = editor;
  const url = singleUrl(link.href) ?? (/^https?:\/\//i.test(link.href) ? link.href : null);
  if (!url) return false;
  const $at = state.doc.resolve(link.from);
  if ($at.depth < 1) return false;
  const top = $at.before(1);
  const block = state.doc.nodeAt(top);
  if (!block) return false;
  const box = state.schema.nodes.linkBox.create({ url });
  const whole = $at.depth === 1 && $at.parent.type.name === 'paragraph' && $at.parent.textContent.trim() === state.doc.textBetween(link.from, link.to).trim();
  const tr = whole ? state.tr.replaceWith(top, top + block.nodeSize, box) : state.tr.insert(top + block.nodeSize, box);
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

/** The box for `url` (at `pos` when it is still there, else the first one). */
function boxAt(state: EditorState, url: string, pos: number): { pos: number; node: PMNode } | null {
  const there = pos >= 0 ? state.doc.nodeAt(pos) : null;
  if (there?.type.name === 'linkBox' && there.attrs.url === url) return { pos, node: there };
  let found: { pos: number; node: PMNode } | null = null;
  state.doc.descendants((node, p) => {
    if (found) return false;
    if (node.type.name === 'linkBox' && node.attrs.url === url) found = { pos: p, node };
    return node.isBlock && node.type.name !== 'linkBox';
  });
  return found;
}

/** A box back to a link on a line of its own (named by the page's title when known). */
export function boxToLink(editor: Editor, url: string, pos: number) {
  const { state } = editor;
  const at = boxAt(state, url, pos);
  if (!at) return;
  const { schema } = state;
  const p = previews.get(url);
  const words = p?.state === 'ready' && p.title ? p.title : url;
  const line = schema.nodes.paragraph.create(null, schema.text(words, [schema.marks.link.create({ href: url })]));
  editor.view.dispatch(state.tr.replaceWith(at.pos, at.pos + at.node.nodeSize, line));
}

export function removeBox(editor: Editor, url: string, pos: number) {
  const at = boxAt(editor.state, url, pos);
  if (at) editor.view.dispatch(editor.state.tr.delete(at.pos, at.pos + at.node.nodeSize));
}

/** With the caret in a link: Open · Show as box · Copy, just above it (a moment after it settles). */
export function linkBarPlugin(editor: () => Editor, post: (m: CelMessage) => void) {
  return new Plugin({
    key: new PluginKey('celLinkBar'),
    view(view) {
      const host = (view.dom.closest('.page') as HTMLElement | null) ?? document.body;
      const bar = document.createElement('div');
      bar.className = 'sel-menu link-bar';
      bar.setAttribute('role', 'toolbar');
      bar.setAttribute('aria-label', 'Link');
      bar.innerHTML =
        `<div class="sel-row"><button type="button" class="sel-btn text" data-act="open">${OPEN}<span>Open</span></button>` +
        `<button type="button" class="sel-btn text" data-act="box">${BOX}<span>Show as box</span></button>` +
        `<button type="button" class="sel-btn text" data-act="copy">${COPY}<span>Copy</span></button></div>`;
      host.append(bar);
      let current: LinkAt | null = null;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const hide = () => bar.classList.remove('shown');
      const check = () => {
        timer = null;
        const caretMenu = document.querySelector('.sel-menu.caret.shown');
        current = view.hasFocus() && editor().isEditable && !caretMenu ? linkAt(view.state) : null;
        if (!current) {
          hide();
          return;
        }
        place(bar, host, view, current.from, current.to);
      };
      // Buttons keep the caret where it is.
      bar.addEventListener('mousedown', (e) => e.preventDefault());
      bar.addEventListener('click', (e) => {
        const b = (e.target as Element).closest('button');
        const link = current;
        if (!b || !link) return;
        e.preventDefault();
        hide();
        const act = b.getAttribute('data-act');
        if (act === 'open') post({ type: 'cel-open', payload: link.href });
        else if (act === 'copy') post({ type: 'cel-copy', payload: { text: link.href, html: '', copied: false } });
        else if (act === 'box') linkToBox(editor(), link);
      });
      const onBlur = () => hide();
      view.dom.addEventListener('blur', onBlur);
      return {
        update(v, prev) {
          if (prev && prev.selection.eq(v.state.selection) && prev.doc.eq(v.state.doc)) return;
          hide();
          if (timer) clearTimeout(timer);
          timer = setTimeout(check, 350);
        },
        destroy() {
          if (timer) clearTimeout(timer);
          view.dom.removeEventListener('blur', onBlur);
          bar.remove();
        },
      };
    },
  });
}
