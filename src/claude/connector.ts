/**
 * Pages from Claude. Claude (on your Claude plan, through a custom connector) pushes HTML pages
 * to the Celestial connector, a small server of ours (supabase/functions/celestial). Celestial
 * fetches them when it opens or comes back, and from the Claude tab; each becomes a note in the
 * Claude folder holding the page as an .html file, so deleting, Recently deleted, search and
 * backups work as they do for notes. While Celestial is closed the phone checks about every 15
 * minutes and shows a notification (modules/celestial-alarm, ClaudePages.kt).
 */
import { create } from 'zustand';

import Native from '../../modules/celestial-alarm';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { attachmentHtml, Problem } from '../notes/attach';
import { fileOf, newAttachmentId } from '../notes/files';
import { addAttachment, CLAUDE_ID, claudeNoteId, createNote, ensureClaudeFolder, type Attachment } from '../notes/sql';
import { changeNotes } from '../notes/store';
import { pagePreview, pageWords } from './pageText';

/** Where the connector answers; empty until it is live. The same address, ending /mcp, goes into Claude. */
export const CONNECTOR_URL: string = 'https://mklgzamwxwlskxfjyxnf.supabase.co/functions/v1/celestial';

/** Pages asked for at a time (a page can be up to 2 MB). */
const BATCH = 5;

type Page = { id: string; title: string; html: string; createdAt: number };
type Connection = { url: string; key: string; seen: number };

export type ClaudeState = {
  /** A key is saved on this phone */
  key: boolean;
  syncing: boolean;
  /** The last check's problem, in words ('' when it went fine) */
  error: string;
  /** When pages were last checked for (this run of the app) */
  checkedAt: number | null;
};

function connection(): Connection {
  const N = Native;
  if (!N || typeof N.getClaudeConnection !== 'function') return { url: '', key: '', seen: 0 };
  try {
    const o = JSON.parse(N.getClaudeConnection()) as Partial<Connection>;
    return { url: o.url ?? '', key: o.key ?? '', seen: Number(o.seen) || 0 };
  } catch {
    return { url: '', key: '', seen: 0 };
  }
}

export const useClaude = create<ClaudeState>()(() => ({ key: !!connection().key, syncing: false, error: '', checkedAt: null }));

/** This phone can hold a connection (false on web and on builds before Claude's tab). */
export const canConnectClaude = () => Native != null && typeof Native.setClaudeConnection === 'function';

/** The connector is live (its address is in this version of the app). */
export const connectorLive = () => CONNECTOR_URL !== '';

export const claudeKey = () => connection().key;

/** Saves (or, empty, removes) the key; the phone's own check starts or stops with it. */
export function setClaudeKey(key: string): void {
  const N = Native;
  if (!N || typeof N.setClaudeConnection !== 'function') return;
  N.setClaudeConnection(CONNECTOR_URL, key.trim());
  useClaude.setState({ key: key.trim() !== '', error: '', checkedAt: null });
}

const isPage = (p: unknown): p is Page => {
  const o = p as Partial<Page> | null;
  return !!o && typeof o.id === 'string' && /^[\w-]{1,64}$/.test(o.id) && typeof o.title === 'string' && typeof o.html === 'string' && typeof o.createdAt === 'number';
};

async function fetchPages(key: string, after: number): Promise<Page[]> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 60_000);
  try {
    const res = await fetch(`${CONNECTOR_URL}/pages?after=${after}&limit=${BATCH}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: stop.signal,
    });
    if (res.status === 401) throw new Problem('The key doesn’t match the connector’s. Check it in Settings → Claude.');
    if (!res.ok) throw new Error(`The connector answered ${res.status}`);
    const body = (await res.json()) as { pages?: unknown };
    return Array.isArray(body.pages) ? body.pages.filter(isPage) : [];
  } finally {
    clearTimeout(timer);
  }
}

/** One page as a note in the Claude folder. False when it is already here, or was deleted for good. */
async function keepPage(p: Page): Promise<boolean> {
  const noteId = claudeNoteId(p.id);
  return changeNotes(async (db) => {
    const had = await db.get<{ id: string }>('SELECT id FROM notes WHERE id = ? UNION ALL SELECT id FROM tombstones WHERE id = ?', [noteId, noteId]);
    if (had) return false;
    const id = newAttachmentId();
    const file = fileOf({ id, ext: 'html' });
    file.create({ overwrite: true });
    await file.write(p.html);
    const words = pageWords(p.html);
    const title = p.title.trim() || 'Page from Claude';
    const a: Attachment = {
      id,
      noteId,
      kind: 'file',
      name: `${title}.html`,
      mime: 'text/html',
      ext: 'html',
      size: file.size ?? p.html.length,
      text: words,
      readState: '',
      createdAt: p.createdAt,
    };
    await db.tx(async () => {
      await ensureClaudeFolder(db, p.createdAt);
      await addAttachment(db, a);
      const html = `${attachmentHtml(a)}<p></p>`;
      await createNote(db, { id: noteId, folderId: CLAUDE_ID, font: 'sans', title, html, text: pagePreview(words), checks: 0, checked: 0 }, p.createdAt);
      // A page's # words (headings, colours, "#1") aren't your tags.
      await db.run("UPDATE notes SET tags = '' WHERE id = ?", [noteId]);
    });
    return true;
  });
}

async function run(): Promise<number> {
  const N = Native;
  const c = connection();
  if (!N || typeof N.setClaudeSeen !== 'function' || !c.key || !CONNECTOR_URL) return 0;
  // The address comes with the app; the phone's own check follows it.
  if (c.url !== CONNECTOR_URL) N.setClaudeConnection(CONNECTOR_URL, c.key);
  useClaude.setState({ syncing: true });
  const added: Page[] = [];
  let after = c.seen;
  try {
    for (let round = 0; round < 40; round++) {
      const pages = await fetchPages(c.key, after);
      for (const p of pages) {
        if (await keepPage(p)) added.push(p);
        after = Math.max(after, p.createdAt);
        // Saved page by page: one that can't be kept is tried again next time, the ones before it stay.
        N.setClaudeSeen(after);
      }
      if (pages.length < BATCH) break;
    }
    useClaude.setState({ error: '', checkedAt: Date.now() });
  } catch (e) {
    const offline = e instanceof TypeError || (e instanceof Error && e.name === 'AbortError');
    if (!(e instanceof Problem) && !offline) logProblem('Getting pages from Claude', e);
    useClaude.setState({
      error:
        e instanceof Problem
          ? e.message
          : offline
            ? 'Couldn’t reach the connector (no internet?). Pull down to try again.'
            : 'Something went wrong getting pages (it’s in Settings → Problems). Pull down to try again.',
    });
  } finally {
    useClaude.setState({ syncing: false });
  }
  if (added.length) {
    const last = added[added.length - 1];
    const text = added.length === 1 ? `New from Claude: “${last.title.trim() || 'Page'}”` : `${added.length} new pages from Claude`;
    useUi.getState().showToast(text, undefined, 'creation');
  }
  return added.length;
}

let running: Promise<number> | null = null;

/** Gets the pages Claude pushed since the last ones kept (one check at a time). Returns how many arrived. */
export function syncClaude(): Promise<number> {
  running ??= run().finally(() => {
    running = null;
  });
  return running;
}
