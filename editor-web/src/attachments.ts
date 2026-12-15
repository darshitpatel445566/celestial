/**
 * Photos, scans (PDFs), files and voice notes inside a note, where the caret was. The note keeps
 * a small block for each (`<div class="att" data-att data-kind ...>`); the files live in the app.
 * Photos are drawn from pictures the app sends (asked for once each); PDFs and files are cards;
 * a voice note is a card that plays (the app plays it and reports how far it got). Tapping one
 * opens it; its ⋯ asks the app for Open, Share or Remove.
 */
import { Extension, mergeAttributes, Node } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';

import type { AttachmentInfo, CelMessage } from '../../src/notes/editor/protocol';

const pictures = new Map<string, string>();
/** Whether the caret was ever put in this note: if not, attachments go at its end. */
let hadFocus = false;

/** Whether the caret was ever put in this note (opened to read, it never was). */
export const everFocused = () => hadFocus;
const asked = new Set<string>();
const playing = new Map<string, { pos: number; dur: number; on: boolean }>();
let postOut: (m: CelMessage) => void = () => {};

const SVG = (path: string, size = 22) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const PDF_ICON = SVG('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M8.5 15.5h1.2a1.3 1.3 0 0 0 0-2.6H8.5v4"/>');
const FILE_ICON = SVG('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>');
const PLAY = SVG('<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>', 20);
const PAUSE = SVG('<path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor"/>', 20);
const MORE = SVG('<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>', 20);

function sizeText(bytes: number | null | undefined): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** The line a note's plain text has for an attachment (lists and search show it). */
export function attachmentLine(a: AttachmentInfo): string {
  if (a.kind === 'photo') return 'Photo';
  if (a.kind === 'voice') return a.duration ? `Voice note ${clock(a.duration)}` : 'Voice note';
  return a.name || (a.kind === 'pdf' ? 'PDF' : 'File');
}

export function clock(ms: number | null | undefined): string {
  const s = Math.max(0, Math.round((ms ?? 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const esc = (t: string) =>
  t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

type Attrs = AttachmentInfo;

function render(dom: HTMLElement, a: Attrs) {
  dom.className = `att att-${a.kind}`;
  dom.dataset.att = a.id;
  dom.dataset.display = a.display ?? '';
  dom.contentEditable = 'false';
  if (a.kind === 'photo' && a.display === 'card') {
    const src = pictures.get(a.id);
    dom.classList.add('as-card');
    dom.innerHTML = `<div class="att-card"><span class="att-icon att-thumb"><img alt=""${src ? ` src="${src}"` : ''}></span><span class="att-text"><b>${esc(a.name || 'Photo')}</b><small>${esc(['Photo', sizeText(a.size)].filter(Boolean).join(' · '))}</small></span><button type="button" class="att-more" aria-label="More for this photo">${MORE}</button></div>`;
    if (src === undefined) askWhenNear(dom.querySelector('img') as HTMLElement, a.id);
    return;
  }
  if (a.kind === 'photo') {
    const ratio = a.width && a.height ? `${a.width} / ${a.height}` : '4 / 3';
    const src = pictures.get(a.id);
    dom.classList.toggle('missing', src === '');
    dom.innerHTML = `<img class="att-img" alt="${esc(a.name)}" style="aspect-ratio:${ratio}"${src ? ` src="${src}"` : ''}><button type="button" class="att-more on-photo" aria-label="More for this photo">${MORE}</button>`;
    if (src === undefined) askWhenNear(dom.querySelector('img') as HTMLElement, a.id);
    return;
  }
  if (a.kind === 'voice') {
    const p = playing.get(a.id);
    const dur = p?.dur || a.duration || 0;
    const done = p && dur ? Math.min(1, p.pos / dur) : 0;
    dom.innerHTML = `<div class="att-card"><button type="button" class="att-play" aria-label="${p?.on ? 'Pause' : 'Play'} the voice note">${p?.on ? PAUSE : PLAY}</button><span class="att-text"><b>${esc(a.name)}</b><span class="att-bar"><i style="width:${(done * 100).toFixed(1)}%"></i></span><small>${p && p.pos > 0 ? `${clock(p.pos)} / ` : ''}${clock(dur)}</small></span><button type="button" class="att-more" aria-label="More for this voice note">${MORE}</button></div>`;
    dom.classList.toggle('playing', !!p?.on);
    return;
  }
  const meta = [a.kind === 'pdf' && a.pages ? `${a.pages} page${a.pages === 1 ? '' : 's'}` : '', sizeText(a.size)]
    .filter(Boolean)
    .join(' · ');
  dom.innerHTML = `<div class="att-card"><span class="att-icon">${a.kind === 'pdf' ? PDF_ICON : FILE_ICON}</span><span class="att-text"><b>${esc(a.name)}</b><small>${esc(meta || (a.kind === 'pdf' ? 'PDF' : 'File'))}</small></span><button type="button" class="att-more" aria-label="More for this file">${MORE}</button></div>`;
}

const attrsOf = (node: PMNode): Attrs => node.attrs as Attrs;

function ask(id: string) {
  if (asked.has(id)) return;
  asked.add(id);
  postOut({ type: 'cel-att-need', payload: id });
}

let near: IntersectionObserver | null = null;
/** A photo's picture is asked for when it comes within about a screen and a half of view. */
function askWhenNear(img: HTMLElement | null, id: string) {
  if (asked.has(id)) return;
  if (!img || typeof IntersectionObserver === 'undefined') {
    ask(id);
    return;
  }
  near ??= new IntersectionObserver(
    (seen) => {
      for (const e of seen) {
        if (!e.isIntersecting) continue;
        near?.unobserve(e.target);
        ask((e.target as HTMLElement).dataset.need ?? '');
      }
    },
    { rootMargin: '1200px 0px 1200px 0px' }
  );
  img.dataset.need = id;
  near.observe(img);
}

export function attachmentNode(post: (m: CelMessage) => void) {
  postOut = post;
  return Node.create({
    name: 'attachment',
    group: 'block',
    atom: true,
    selectable: true,
    draggable: false,
    addAttributes() {
      const str = (key: string, data: string) => ({
        default: key === 'kind' ? 'file' : '',
        parseHTML: (el: HTMLElement) => el.getAttribute(data) ?? '',
        renderHTML: (a: Record<string, unknown>) => (a[key] ? { [data]: String(a[key]) } : {}),
      });
      const n = (key: string, data: string) => ({
        default: null,
        parseHTML: (el: HTMLElement) => {
          const v = el.getAttribute(data);
          return v ? Number(v) : null;
        },
        renderHTML: (a: Record<string, unknown>) => (a[key] == null ? {} : { [data]: String(a[key]) }),
      });
      return {
        id: str('id', 'data-att'),
        kind: str('kind', 'data-kind'),
        name: str('name', 'data-name'),
        size: n('size', 'data-size'),
        pages: n('pages', 'data-pages'),
        duration: n('duration', 'data-duration'),
        width: n('width', 'data-w'),
        height: n('height', 'data-h'),
        // Photos: 'card' shows a small card (like a PDF's) instead of the whole picture.
        display: str('display', 'data-display'),
      };
    },
    parseHTML() {
      return [{ tag: 'div[data-att]' }];
    },
    renderHTML({ HTMLAttributes }) {
      return ['div', mergeAttributes({ class: 'att' }, HTMLAttributes)];
    },
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement('div');
        let current = attrsOf(node);
        render(dom, current);
        return {
          dom,
          update(next) {
            if (next.type.name !== 'attachment') return false;
            const a = attrsOf(next);
            if (JSON.stringify(a) !== JSON.stringify(current)) {
              current = a;
              render(dom, a);
            }
            return true;
          },
          ignoreMutation: () => true,
          // Taps on it are its own (open, play, ⋯), not the editor's.
          stopEvent: (e) => /^(touch|mouse|click|pointer)/.test(e.type),
        };
      };
    },
  });
}

/** Taps on attachments: open, play/pause, or ⋯ — without raising the keyboard. */
export function attachmentTapPlugin(post: (m: CelMessage) => void) {
  return new Plugin({
    key: new PluginKey('celAttachmentTap'),
    view(view) {
      let start: { x: number; y: number; at: number } | null = null;
      const onStart = (e: TouchEvent) => {
        const t = e.touches[0];
        start = t ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
      };
      const act = (target: HTMLElement | null) => {
        const box = target?.closest?.('.att') as HTMLElement | null;
        const id = box?.dataset.att;
        if (!box || !id) return false;
        const kind = (box.className.match(/att-(photo|pdf|file|voice)/)?.[1] ?? 'file') as AttachmentInfo['kind'];
        if (target?.closest('.att-more')) post({ type: 'cel-att-more', payload: { id, kind, display: box.dataset.display === 'card' ? 'card' : '' } });
        else post({ type: 'cel-att-open', payload: { id, kind } });
        return true;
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
      const onFocus = () => {
        hadFocus = true;
      };
      if (view.hasFocus()) hadFocus = true;
      view.dom.addEventListener('focus', onFocus);
      view.dom.addEventListener('touchstart', onStart, { passive: true });
      view.dom.addEventListener('touchend', onEnd);
      view.dom.addEventListener('click', onClick);
      return {
        destroy() {
          view.dom.removeEventListener('focus', onFocus);
          view.dom.removeEventListener('touchstart', onStart);
          view.dom.removeEventListener('touchend', onEnd);
          view.dom.removeEventListener('click', onClick);
        },
      };
    },
    props: {
      // Attachments aren't copied between notes (their files belong to one note): only words.
      transformPasted(slice) {
        const strip = (fragment: Fragment): Fragment => {
          const out: PMNode[] = [];
          fragment.forEach((n) => {
            if (n.type.name === 'attachment') return;
            out.push(n.isLeaf ? n : n.copy(strip(n.content)));
          });
          return Fragment.from(out);
        };
        return new Slice(strip(slice.content), slice.openStart, slice.openEnd);
      },
    },
  });
}

/**
 * Puts attachments in the note where the caret is (after the title when it's there), and a line
 * after them to go on writing.
 */
export function insertAttachments(editor: Editor, atts: AttachmentInfo[], afterLine = false) {
  if (!atts.length) return;
  const { state } = editor;
  const first = state.doc.firstChild;
  const titleEnd = first?.type.name === 'noteTitle' ? first.nodeSize : 0;
  const $at = state.selection.$to;
  const inLine = $at.depth >= 1 && $at.parent.isTextblock && $at.pos > titleEnd;
  // Where they go, and where the caret goes after them: 'next' = the start of the line after
  // them (the line they went above, or the rest of a split line); 'line' = an empty line after
  // them (made if there isn't one), to keep writing.
  let pos: number;
  let then: 'next' | 'line' | 'stay' = 'line';
  const lastBlock = state.doc.lastChild;
  if (!hadFocus && !editor.view.hasFocus()) {
    // The caret was never put in the note (opened to read, or a photo or voice note just made):
    // at the end, above a last empty line if there is one.
    if (lastBlock && lastBlock.type.name === 'paragraph' && lastBlock.content.size === 0 && state.doc.childCount > 1) {
      pos = state.doc.content.size - lastBlock.nodeSize;
      then = 'next';
    } else pos = state.doc.content.size;
  } else if (afterLine && inLine) {
    pos = $at.after();
    then = 'stay';
  } else if (!inLine) pos = $at.pos <= titleEnd ? titleEnd : $at.pos;
  else if ($at.parent.content.size === 0) {
    pos = $at.before(); // an empty line: above it, and the caret stays on it
    then = 'next';
  } else if ($at.parentOffset === $at.parent.content.size) pos = $at.after();
  else if ($at.parentOffset === 0) {
    pos = $at.before();
    then = 'next';
  } else {
    pos = $at.pos; // mid-line: the line splits there
    then = 'next';
  }
  const nodes = atts.map((a) => ({ type: 'attachment', attrs: a }));
  editor.chain().insertContentAt(pos, nodes, { updateSelection: false }).run();
  const last = positionsOf(editor, atts[atts.length - 1].id).pop();
  if (!last) return;
  const end = last.pos + last.node.nodeSize;
  const tr = editor.state.tr;
  const next = tr.doc.nodeAt(end);
  if (then === 'stay') {
    // The caret stays where it was; a line to write on after them if they ended the note.
    if (!next) editor.view.dispatch(tr.insert(end, editor.schema.nodes.paragraph.create()));
    return;
  }
  const keep =
    !!next && next.isTextblock && (then === 'next' || (next.type.name === 'paragraph' && next.content.size === 0));
  if (!keep) tr.insert(end, editor.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, end + 1));
  editor.view.dispatch(tr.scrollIntoView());
}

/** The picture for a photo ('' when its file isn't on this phone). */
export function setPicture(id: string, url: string) {
  pictures.set(id, url);
  document.querySelectorAll<HTMLElement>(`.att[data-att="${CSS.escape(id)}"]`).forEach((el) => {
    el.classList.toggle('missing', !url);
    const img = el.querySelector<HTMLImageElement>('img.att-img, .att-thumb img');
    if (img && url) img.src = url;
  });
}

export function setPlayback(id: string, pos: number, dur: number, on: boolean, editor: Editor) {
  if (on || pos > 0) playing.set(id, { pos, dur, on });
  else playing.delete(id);
  // Redraw the voice cards for this note (cheap: only voice cards change).
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'attachment' && node.attrs.id === id) {
      document.querySelectorAll<HTMLElement>(`.att[data-att="${CSS.escape(id)}"]`).forEach((el) => render(el, attrsOf(node)));
    }
    return node.isBlock && node.type.name !== 'attachment';
  });
}

/** Every block for this attachment (normally one). */
function positionsOf(editor: Editor, id: string): { pos: number; node: PMNode }[] {
  const out: { pos: number; node: PMNode }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'attachment' && node.attrs.id === id) out.push({ pos, node });
    return node.type.name !== 'attachment';
  });
  return out;
}

export function removeAttachment(editor: Editor, id: string) {
  const at = positionsOf(editor, id);
  if (!at.length) return;
  const tr = editor.state.tr;
  for (const { pos, node } of [...at].reverse()) tr.delete(pos, pos + node.nodeSize);
  editor.view.dispatch(tr);
}

export function updateAttachmentAttrs(editor: Editor, id: string, attrs: Partial<AttachmentInfo>) {
  const at = positionsOf(editor, id);
  if (!at.length) return;
  const tr = editor.state.tr;
  for (const { pos, node } of at) tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
  editor.view.dispatch(tr);
}

// ── Text made from a voice note ──────────────────────────────────────────────

/**
 * Text made from a voice note sits right under its card: a small heading and plain paragraphs,
 * each marked with the voice note's id (`data-of`). Each heading folds just its own text (extras.ts).
 * Making text again adds another heading and text after the ones already there (nothing is
 * replaced). New lines typed inside it carry the mark along.
 */
export const VoiceTextMark = Extension.create({
  name: 'voiceTextOf',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'blockquote'],
        attributes: {
          of: {
            default: null,
            keepOnSplit: true,
            parseHTML: (el: HTMLElement) => el.getAttribute('data-of'),
            renderHTML: (attrs: Record<string, unknown>) => (attrs.of ? { 'data-of': String(attrs.of) } : {}),
          },
        },
      },
    ];
  },
});

/** Where text for an attachment goes: after its card and the blocks right under it that carry its id. */
export function afterCardText(editor: Editor, id: string): number | null {
  const at = positionsOf(editor, id)[0];
  if (!at) return null;
  const from = at.pos + at.node.nodeSize;
  const $from = editor.state.doc.resolve(from);
  const parent = $from.parent;
  let end = from;
  for (let i = $from.index(); i < parent.childCount && parent.child(i).attrs.of === id; i++) end += parent.child(i).nodeSize;
  return end;
}

/** Adds a voice note's text under its card, after any text made before. False when the card isn't in the note. */
export function setVoiceText(editor: Editor, id: string, title: string, paragraphs: string[]): boolean {
  const end = afterCardText(editor, id);
  if (end === null) return false;
  const { state } = editor;
  const { schema } = state;
  const heading = schema.nodes.heading.create({ level: 3, of: id }, schema.text(title));
  const paras = (paragraphs.length ? paragraphs : ['']).map((p) =>
    schema.nodes.paragraph.create({ of: id }, p ? schema.text(p) : null)
  );
  const tr = state.tr.insert(end, [heading, ...paras]);
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}
