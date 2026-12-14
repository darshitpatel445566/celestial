/**
 * Link boxes' previews, made on the phone (no server): the page is asked for the way WhatsApp asks
 * (most shops and news sites answer that with a title, a line and a picture), then the way a phone
 * browser does; YouTube answers through its own preview service; a page that still says nothing is
 * opened in a hidden web view (LinkPeek). The picture is kept small with the app, and the preview is
 * kept in the notes database (search finds a box by its page's title and words).
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { logProblem } from '../lib/problems';
import type { LinkBoxPreview } from './editor/protocol';
import { hashOf, hostOf, isYouTube, looksBlocked, parseMeta, youTubePreview, type PageMeta } from './linkMeta';
import { peekPage, PHONE_UA } from './LinkPeek';
import { getLinkPreview, putLinkPreview, type LinkPreview } from './sql';
import { changeNotes, notesDb } from './store';

const WHATSAPP_UA = 'WhatsApp/2.24.25.78 A';
/** Pages that couldn't be read are tried again after this long (or when Refresh is tapped). */
const RETRY_FAILED_MS = 30 * 60_000;
/** Pictures are kept this big (their longer side), as JPEG. */
const PICTURE_PX = 320;

function dir(): Directory {
  const d = new Directory(Paths.document, 'link-previews');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

const pictureFile = (name: string) => new File(dir(), name);

type Page = { status: number; type: string; html: string; finalUrl: string };

/**
 * The page's HTML (up to a few MB). Anything that isn't a web page (a PDF, a photo, a video) is
 * stopped as soon as its headers say so, so a link to a big file doesn't download it.
 */
function getPage(url: string, ua: string, ms = 9000): Promise<Page> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    let type = '';
    let settled = false;
    const done = (p: Page | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (p instanceof Error) reject(p);
      else resolve(p);
    };
    const timer = setTimeout(() => {
      x.abort();
      done(new Error('The page took too long'));
    }, ms);
    x.open('GET', url);
    x.setRequestHeader('User-Agent', ua);
    x.setRequestHeader('Accept', 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8');
    x.setRequestHeader('Accept-Language', 'en-IN,en;q=0.9,hi;q=0.7');
    x.onreadystatechange = () => {
      if (x.readyState !== 2) return;
      type = (x.getResponseHeader('content-type') ?? '').toLowerCase();
      const size = Number(x.getResponseHeader('content-length') ?? 0);
      if ((type && !/html|xml/.test(type)) || size > 4_000_000) {
        const status = x.status;
        const finalUrl = x.responseURL || url;
        x.abort();
        done({ status, type, html: '', finalUrl });
      }
    };
    x.onload = () => done({ status: x.status, type, html: x.responseText ?? '', finalUrl: x.responseURL || url });
    x.onerror = () => done(new Error('No connection'));
    x.send();
  });
}

const fileName = (url: string) => {
  try {
    const last = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '');
    return last || hostOf(url);
  } catch {
    return hostOf(url);
  }
};

type Read = PageMeta & { ok: boolean };

/** Everything a box shows, by the first way that works. Never throws. */
async function readPage(url: string): Promise<Read> {
  const host = hostOf(url);
  if (isYouTube(url)) {
    try {
      const r = await fetch(youTubePreview(url));
      if (r.ok) {
        const j = (await r.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
        if (j.title) {
          return { title: j.title, description: j.author_name ?? '', site: 'YouTube', image: j.thumbnail_url ?? null, ok: true };
        }
      }
    } catch {
      // The page itself next.
    }
  }
  for (const ua of [WHATSAPP_UA, PHONE_UA]) {
    try {
      const page = await getPage(url, ua);
      if (!page.html) {
        if (page.status >= 400 || !page.type) continue;
        // A link straight to a file: its name, and the picture itself when it is one.
        const kind = page.type.split(';')[0];
        return {
          title: fileName(page.finalUrl),
          description: kind.startsWith('image/') ? 'Picture' : kind === 'application/pdf' ? 'PDF' : kind,
          site: hostOf(page.finalUrl),
          image: kind.startsWith('image/') ? page.finalUrl : null,
          ok: true,
        };
      }
      const meta = parseMeta(page.html, page.finalUrl);
      if (page.status < 400 && meta.title && !looksBlocked(meta.title)) return { ...meta, ok: true };
    } catch {
      // The next way.
    }
  }
  const seen = await peekPage(url).catch(() => null);
  if (seen?.title) return { ...seen, ok: true };
  return { title: '', description: '', site: host, image: null, ok: false };
}

/** The page's picture, small, kept with the app; its file name ('' when there is none). */
async function savePicture(src: string, pageUrl: string): Promise<string> {
  const tmp = new File(Paths.cache, `link-${hashOf(src)}`);
  let got: File | null = null;
  try {
    got = await File.downloadFileAsync(src, tmp, { headers: { 'User-Agent': PHONE_UA, Referer: pageUrl }, idempotent: true });
    const first = await ImageManipulator.manipulate(got.uri).renderAsync();
    const long = Math.max(first.width, first.height);
    const img =
      long > PICTURE_PX
        ? await ImageManipulator.manipulate(got.uri)
            .resize(first.width >= first.height ? { width: PICTURE_PX } : { height: PICTURE_PX })
            .renderAsync()
        : first;
    const saved = await img.saveAsync({ compress: 0.78, format: SaveFormat.JPEG });
    const name = `${hashOf(pageUrl)}.jpg`;
    const out = pictureFile(name);
    if (out.exists) out.delete();
    new File(saved.uri).move(out);
    return name;
  } catch {
    // No picture (an icon the phone can't draw, or the site said no): the box shows a globe.
    return '';
  } finally {
    try {
      if (got?.exists) got.delete();
    } catch {
      // Cleared with the cache.
    }
  }
}

const busy = new Map<string, Promise<LinkPreview>>();

/** A page's preview: kept, or read now (`fresh`: read again even if kept). */
export function previewFor(url: string, fresh = false): Promise<LinkPreview> {
  const running = busy.get(url);
  if (running) return running;
  const job = (async () => {
    const db = await notesDb();
    const had = await getLinkPreview(db, url);
    const pictureThere = !had?.image || pictureFile(had.image).exists;
    if (had && !fresh && pictureThere && (had.ok || Date.now() - had.fetchedAt < RETRY_FAILED_MS)) return had;
    const read = await readPage(url);
    let image = read.image ? await savePicture(read.image, url) : '';
    // The page gave no picture this time: the one kept before stays.
    if (!image && had?.image && pictureFile(had.image).exists) image = had.image;
    const p: LinkPreview = {
      url,
      title: read.title,
      description: read.description,
      site: read.site || hostOf(url),
      image,
      ok: read.ok,
      fetchedAt: Date.now(),
    };
    await changeNotes((d) => putLinkPreview(d, p));
    return p;
  })()
    .catch((e) => {
      logProblem('Getting a link’s preview', e);
      return { url, title: '', description: '', site: hostOf(url), image: '', ok: false, fetchedAt: Date.now() };
    })
    .finally(() => busy.delete(url));
  busy.set(url, job);
  return job;
}

/** What a note's page shows for a box (its picture as a data address). */
export async function boxPreview(p: LinkPreview): Promise<LinkBoxPreview> {
  let image: string | null = null;
  if (p.image) {
    try {
      const f = pictureFile(p.image);
      if (f.exists) image = `data:image/jpeg;base64,${await f.base64()}`;
    } catch {
      image = null;
    }
  }
  return { state: p.ok ? 'ready' : 'failed', title: p.title, description: p.description, site: p.site, image };
}
