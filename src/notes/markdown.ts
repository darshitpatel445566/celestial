/**
 * A note as Markdown, from the HTML the editor keeps: what the server copy holds for Claude (and
 * what an export can use). Plain TypeScript, no DOM: a small, forgiving reader of the editor's own
 * HTML (paragraphs, headings, lists and checklists, quotes, code, tables, highlights, links) and of
 * Celestial's blocks (note links, cards, link boxes, photos, PDFs, files, voice notes).
 */

type El = { tag: string; attrs: Record<string, string>; kids: Node[] };
type Node = El | string;

const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'col', 'wbr', 'source']);
const BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'hr', 'table', 'div', 'figure', 'section', 'details', 'summary']);

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    }
    return ENTITY[e.toLowerCase()] ?? all;
  });
}

function attrsOf(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

/** The HTML as a tree; unclosed tags close with their parent, stray closing tags are dropped. */
function parse(html: string): Node[] {
  const root: El = { tag: '#root', attrs: {}, kids: [] };
  const stack: El[] = [root];
  const top = () => stack[stack.length - 1];
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g)) {
    const [all, close, name, rest] = m;
    if (all.startsWith('<!--')) continue;
    if (!name) {
      top().kids.push(decodeEntities(all));
      continue;
    }
    const tag = name.toLowerCase();
    if (close) {
      const at = stack.map((e) => e.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const el: El = { tag, attrs: attrsOf(rest ?? ''), kids: [] };
    // A new paragraph or item ends one left open (the browser does the same).
    if ((tag === 'p' || tag === 'li') && top().tag === tag) stack.pop();
    top().kids.push(el);
    if (!VOID.has(tag) && !/\/\s*$/.test(rest ?? '')) stack.push(el);
  }
  return root.kids;
}

const isEl = (n: Node): n is El => typeof n !== 'string';
const textOf = (n: Node): string => (isEl(n) ? n.kids.map(textOf).join('') : n);

const ATTACHMENT: Record<string, string> = { photo: 'Photo', pdf: 'PDF', file: 'File', voice: 'Voice note' };

function attachment(a: Record<string, string>): string {
  const kind = ATTACHMENT[a['data-kind']] ?? 'File';
  const extra: string[] = [];
  if (a['data-pages']) extra.push(`${a['data-pages']} ${a['data-pages'] === '1' ? 'page' : 'pages'}`);
  // A voice note's length is kept in ms.
  const s = Math.round(Number(a['data-duration']) / 1000);
  if (s > 0) extra.push(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
  const name = a['data-name'] ? `: ${a['data-name']}` : '';
  return `[${kind}${name}${extra.length ? ` (${extra.join(', ')})` : ''}]`;
}

const CARD: Record<string, string> = { note: 'Note', alarm: 'Alarm', reminder: 'Reminder', task: 'Task' };

function inline(nodes: Node[]): string {
  let out = '';
  for (const n of nodes) {
    if (!isEl(n)) {
      out += n.replace(/[ \t\r\n\f]+/g, ' ');
      continue;
    }
    const inner = () => inline(n.kids);
    const wrap = (mark: string) => {
      const t = inner();
      const lead = /^\s*/.exec(t)?.[0] ?? '';
      const tail = /\s*$/.exec(t)?.[0] ?? '';
      const core = t.trim();
      return core ? `${lead}${mark}${core}${mark}${tail}` : t;
    };
    switch (n.tag) {
      case 'br':
        out += '\n';
        break;
      case 'strong':
      case 'b':
        out += wrap('**');
        break;
      case 'em':
      case 'i':
        out += wrap('*');
        break;
      case 's':
      case 'del':
      case 'strike':
        out += wrap('~~');
        break;
      case 'mark':
        out += wrap('==');
        break;
      case 'code':
        out += `\`${textOf(n)}\``;
        break;
      case 'a': {
        const href = n.attrs.href ?? '';
        const t = inner().trim();
        out += /^https?:|^mailto:|^tel:/i.test(href) ? (t && t !== href ? `[${t}](${href})` : `<${href}>`) : t;
        break;
      }
      case 'span':
        out += n.attrs['data-note-link'] !== undefined ? `[[${inner().trim()}]]` : inner();
        break;
      case 'img':
        out += n.attrs.src ? `![${n.attrs.alt ?? ''}](${n.attrs.src})` : '';
        break;
      case 'input':
      case 'label':
        break;
      default:
        out += BLOCK.has(n.tag) ? ` ${inner()} ` : inner();
    }
  }
  return out;
}

const clean = (s: string) =>
  s
    .split('\n')
    .map((l) => l.replace(/ +/g, ' ').trim())
    .join('\n')
    .trim();

function table(t: El): string {
  const rows: string[][] = [];
  const walk = (n: El) => {
    for (const k of n.kids.filter(isEl)) {
      if (k.tag === 'tr') rows.push(k.kids.filter(isEl).filter((c) => c.tag === 'td' || c.tag === 'th').map((c) => clean(inline(c.kids)).replace(/\n/g, ' ').replace(/\|/g, '\\|')));
      else walk(k);
    }
  };
  walk(t);
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
  return [line(rows[0]), `| ${Array(width).fill('---').join(' | ')} |`, ...rows.slice(1).map(line)].join('\n');
}

function list(l: El, depth: number): string {
  const ordered = l.tag === 'ol';
  let n = Number(l.attrs.start) || 1;
  const lines: string[] = [];
  for (const li of l.kids.filter(isEl).filter((k) => k.tag === 'li')) {
    const task = li.attrs['data-type'] === 'taskItem' || li.attrs['data-checked'] !== undefined || l.attrs['data-type'] === 'taskList';
    const marker = task ? `- [${li.attrs['data-checked'] === 'true' ? 'x' : ' '}] ` : ordered ? `${n++}. ` : '- ';
    const inner = blocks(li.kids, depth + 1).join('\n');
    const pad = ' '.repeat(marker.length);
    lines.push(marker + inner.split('\n').map((x, i) => (i && x ? pad + x : x)).join('\n'));
  }
  return lines.join('\n');
}

/** The blocks of a list of nodes, each a string (lines inside, no blank lines at the ends). */
function blocks(nodes: Node[], depth = 0): string[] {
  const out: string[] = [];
  let loose: Node[] = [];
  const flush = () => {
    const t = clean(inline(loose));
    if (t) out.push(t);
    loose = [];
  };
  for (const n of nodes) {
    if (!isEl(n) || (!BLOCK.has(n.tag) && n.tag !== 'br')) {
      loose.push(n);
      continue;
    }
    if (n.tag === 'br') {
      loose.push(n);
      continue;
    }
    flush();
    const a = n.attrs;
    let b = '';
    if (/^h[1-6]$/.test(n.tag)) {
      // The note's title is kept on its own (the server shows it); not twice.
      if (a['data-note-title'] === undefined) {
        const t = clean(inline(n.kids));
        if (t) b = `${'#'.repeat(Number(n.tag[1]))} ${t.replace(/\n/g, ' ')}`;
      }
    } else if (n.tag === 'p' || n.tag === 'summary') b = clean(inline(n.kids));
    else if (n.tag === 'ul' || n.tag === 'ol') b = list(n, depth);
    else if (n.tag === 'li') b = list({ tag: 'ul', attrs: {}, kids: [n] }, depth);
    else if (n.tag === 'blockquote')
      b = blocks(n.kids, depth)
        .join('\n\n')
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n');
    else if (n.tag === 'pre') b = `\`\`\`\n${textOf(n).replace(/\n+$/, '')}\n\`\`\``;
    else if (n.tag === 'hr') b = '---';
    else if (n.tag === 'table') b = table(n);
    else if (a['data-att'] !== undefined) b = attachment(a);
    else if (a['data-link-box'] !== undefined) b = a['data-url'] ? `<${a['data-url']}>` : '';
    else if (a['data-link-card'] !== undefined) b = `→ ${CARD[a['data-link-card']] ?? 'Link'}: ${a['data-label'] || 'untitled'}`;
    else b = blocks(n.kids, depth).join('\n\n');
    if (b.trim()) out.push(b);
  }
  flush();
  return out;
}

/** The note's HTML as Markdown (no title line: the title is kept apart). */
export function htmlToMarkdown(html: string): string {
  if (!html.trim()) return '';
  try {
    return blocks(parse(html)).join('\n\n').trim();
  } catch {
    // Never a reason not to copy a note: its words, then.
    return clean(decodeEntities(html.replace(/<[^>]+>/g, ' ')));
  }
}
