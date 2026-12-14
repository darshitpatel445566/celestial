/**
 * What a link box shows, read from a web page's HTML: its title, one line about it, the site's name
 * and a picture. Pure (no app code), so it is tested on its own (tests/linkMeta.test.ts).
 *
 * Sources, best first: Open Graph (`og:*`, what WhatsApp and Facebook read), Twitter cards,
 * JSON-LD (schema.org, e.g. a shop's Product), then the page's own <title>, description and icon.
 * Amazon pages often have no og:image: their main product picture is read from the page.
 */

export type PageMeta = { title: string; description: string; site: string; image: string | null };

const URL_ONLY = /^(?:https?:\/\/|www\.)[^\s<>"]+$/i;

/** The web address when the text is only one (else null); "www.…" gets https. */
export function singleUrl(text: string): string | null {
  const t = text.trim();
  if (t.length > 2000 || !URL_ONLY.test(t)) return null;
  const url = /^www\./i.test(t) ? `https://${t}` : t;
  try {
    const u = new URL(url);
    return u.hostname.includes('.') ? url : null;
  } catch {
    return null;
  }
}

/** "www.amazon.in" → "amazon.in". */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\.|^m\./i, '');
  } catch {
    return url.replace(/^https?:\/\//i, '').split(/[/?#]/)[0] ?? url;
  }
}

/** A YouTube video's address (watch, youtu.be, shorts, live): YouTube's own preview service answers it. */
export function isYouTube(url: string): boolean {
  const h = hostOf(url);
  return h === 'youtu.be' || h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'music.youtube.com';
}

export const youTubePreview = (url: string) =>
  `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(t: string): string {
  return t.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const tidy = (t: string | null | undefined) =>
  decodeEntities((t ?? '').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

/** Every <meta> tag's name/property → content (the first one of each wins). */
function metaTags(html: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = /\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = content ? (content[1] ?? content[2] ?? '') : '';
    if (key && value && !out.has(key)) out.set(key, value);
  }
  return out;
}

/** The first JSON-LD thing with a name (a product, an article, a video…). */
function jsonLd(html: string): { name?: string; description?: string; image?: string } {
  for (const m of html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1].trim()) as unknown;
      const things: unknown[] = Array.isArray(data) ? data : [data];
      const flat: Record<string, unknown>[] = [];
      for (const t of things) {
        if (!t || typeof t !== 'object') continue;
        const graph = (t as { '@graph'?: unknown })['@graph'];
        if (Array.isArray(graph)) flat.push(...(graph.filter((g) => g && typeof g === 'object') as Record<string, unknown>[]));
        else flat.push(t as Record<string, unknown>);
      }
      const best = flat.find((t) => typeof t.name === 'string' && /product|article|video|recipe|book|event|course/i.test(String(t['@type'])))
        ?? flat.find((t) => typeof t.name === 'string');
      if (!best) continue;
      const img = best.image;
      const image =
        typeof img === 'string'
          ? img
          : Array.isArray(img)
            ? (img.find((x) => typeof x === 'string') as string | undefined) ??
              ((img.find((x) => x && typeof x === 'object') as { url?: string } | undefined)?.url)
            : img && typeof img === 'object'
              ? (img as { url?: string }).url
              : undefined;
      return {
        name: typeof best.name === 'string' ? best.name : undefined,
        description: typeof best.description === 'string' ? best.description : undefined,
        image,
      };
    } catch {
      // Not valid JSON: the next one.
    }
  }
  return {};
}

/** A shop's main picture when the page doesn't name one (Amazon keeps it on the product image). */
function productPicture(html: string): string | null {
  const m =
    /data-old-hires\s*=\s*"(https:\/\/[^"]+)"/i.exec(html) ??
    /data-a-hires\s*=\s*"(https:\/\/[^"]+)"/i.exec(html) ??
    /"hiRes"\s*:\s*"(https:\/\/[^"]+)"/i.exec(html) ??
    /"large"\s*:\s*"(https:\/\/[^"]+\.(?:jpg|jpeg|png|webp))"/i.exec(html) ??
    /id\s*=\s*"landingImage"[^>]*\bsrc\s*=\s*"(https:\/\/[^"]+)"/i.exec(html);
  return m ? decodeEntities(m[1]) : null;
}

/** The site's own icon (a picture to show when the page has none). */
function siteIcon(html: string): string | null {
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
  const pick = (re: RegExp) => {
    for (const l of links) {
      if (!re.test(/\brel\s*=\s*["']([^"']+)["']/i.exec(l)?.[1] ?? '')) continue;
      const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(l)?.[1];
      if (href) return decodeEntities(href);
    }
    return null;
  };
  return pick(/apple-touch-icon/i) ?? pick(/^(shortcut )?icon$/i);
}

/** A page's address for a picture or link written relative to it. */
export function absolute(href: string | null | undefined, base: string): string | null {
  if (!href) return null;
  const h = href.trim();
  if (!h || h.startsWith('data:') || h.startsWith('javascript:')) return null;
  try {
    const u = new URL(h, base);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The name a site goes by in its address: "en.wikipedia.org" → "wikipedia", "amazon.co.in" → "amazon". */
function siteWord(host: string): string {
  const labels = host.toLowerCase().split('.').filter(Boolean);
  labels.pop(); // the ending (.in, .com)
  if (labels.length > 1 && /^(co|com|org|net|gov|ac|edu)$/.test(labels[labels.length - 1])) labels.pop();
  return (labels.pop() ?? '').replace(/[^a-z0-9]/g, '');
}

/** Shops and sites put their own name around the title ("Amazon.in: …", "… | The Hindu"): it goes. */
export function cleanTitle(title: string, host: string, siteName = ''): string {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  const names = [siteWord(host), norm(siteName)].filter((n) => n.length >= 3);
  const isSite = (part: string) => {
    const p = norm(part);
    return p.length >= 3 && names.some((n) => p === n || p.startsWith(n) || n.startsWith(p));
  };
  let t = title.trim();
  // Amazon's own frame: "Amazon.in: …" and "…: Amazon.in: Grocery & Gourmet Foods".
  t = t.replace(/\s*:\s*Amazon\.[a-z.]+(\s*:.*)?$/i, '').replace(/^Amazon\.[a-z.]+\s*:\s*/i, '');
  for (let i = 0; i < 2; i++) {
    const tail = /\s+[|–—-]\s+([^|–—]{2,60})$|\s*\|\s*([^|]{2,60})$/.exec(t);
    const part = tail ? (tail[1] ?? tail[2] ?? '') : '';
    if (tail && isSite(part)) t = t.slice(0, tail.index).trim();
    else break;
  }
  const lead = /^([^|–—:]{2,40}?)\s*(?:[|–—]|\s-|:)\s+/.exec(t);
  if (lead && isSite(lead[1])) t = t.slice(lead[0].length).trim();
  return t || title.trim();
}

/** Words that mean a site answered with a wall instead of the page. */
const WALL = /^(just a moment|attention required|access denied|robot check|are you a (robot|human)|captcha|security check|verify you are human|403 forbidden|forbidden|not acceptable|service unavailable|page not found|404)\b/i;

export function looksBlocked(title: string): boolean {
  return WALL.test(title.trim());
}

/** Title, description, site name and picture from a page's HTML (`pageUrl`: where it came from). */
export function parseMeta(html: string, pageUrl: string): PageMeta {
  const head = html.slice(0, 1_500_000);
  const meta = metaTags(head);
  const ld = jsonLd(head);
  const host = hostOf(pageUrl);
  const site = tidy(meta.get('og:site_name')) || host;
  const amazonTitle = /amazon\./i.test(host) ? tidy(/id\s*=\s*"productTitle"[^>]*>([\s\S]*?)<\/span>/i.exec(head)?.[1]) : '';
  const pageTitle = tidy(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1]);
  const rawTitle =
    amazonTitle ||
    tidy(meta.get('og:title')) ||
    tidy(meta.get('twitter:title')) ||
    tidy(ld.name) ||
    tidy(meta.get('title')) ||
    pageTitle;
  const title = rawTitle ? cleanTitle(rawTitle, host, tidy(meta.get('og:site_name'))) : '';
  const description =
    tidy(meta.get('og:description')) ||
    tidy(meta.get('twitter:description')) ||
    tidy(meta.get('description')) ||
    tidy(ld.description);
  const image =
    absolute(decodeEntities(meta.get('og:image:secure_url') ?? meta.get('og:image') ?? ''), pageUrl) ??
    absolute(decodeEntities(meta.get('twitter:image') ?? meta.get('twitter:image:src') ?? ''), pageUrl) ??
    absolute(ld.image, pageUrl) ??
    absolute(productPicture(head), pageUrl) ??
    absolute(/<link\b[^>]*rel\s*=\s*["']image_src["'][^>]*href\s*=\s*["']([^"']+)["']/i.exec(head)?.[1], pageUrl) ??
    absolute(siteIcon(head), pageUrl);
  return { title: title.slice(0, 300), description: description.slice(0, 500), site: site.slice(0, 80), image };
}

/** A short, stable name for a file kept for this address (FNV-1a, two ways, in hex). */
export function hashOf(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ (c + i), 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/** The addresses of a note's link boxes, from its HTML. */
export function linkBoxUrls(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<div\b[^>]*data-link-box[^>]*>/gi)) {
    const url = /\bdata-url\s*=\s*"([^"]*)"/i.exec(m[0])?.[1];
    if (url) {
      const u = decodeEntities(url);
      if (!out.includes(u)) out.push(u);
    }
  }
  return out;
}
