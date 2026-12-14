/** Turning what another app shared into a note's title and paragraphs (pure, so it is tested). */
import type { Shared, SharedFile } from '../../modules/celestial-share';
import { singleUrl } from './linkMeta';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const URL_RE = /\bhttps?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]}'’”]/gi;

/** Shared text as note paragraphs, links made into links; a link alone on a line becomes a link box. */
export function textToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const alone = singleUrl(line);
      if (alone) return `<div class="lb" data-link-box="" data-url="${esc(alone)}"></div>`;
      let out = '';
      let at = 0;
      for (const m of line.matchAll(URL_RE)) {
        out += esc(line.slice(at, m.index)) + `<a href="${esc(m[0])}">${esc(m[0])}</a>`;
        at = (m.index ?? 0) + m[0].length;
      }
      return `<p>${out + esc(line.slice(at))}</p>`;
    })
    .join('');
}

/** A title for the note: what the sending app called it, or a single PDF's name. */
export function titleFor(s: Pick<Shared, 'subject' | 'text'> & { files: Pick<SharedFile, 'name' | 'mime'>[] }): string {
  const subject = s.subject?.replace(/\s+/g, ' ').trim();
  if (subject && subject !== s.text?.trim()) return subject.slice(0, 120);
  if (s.files.length === 1 && s.files[0].mime === 'application/pdf') return s.files[0].name.replace(/\.pdf$/i, '');
  return '';
}
