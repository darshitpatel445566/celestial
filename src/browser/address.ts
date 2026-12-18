import { searchUrl } from '../ui/webSearchStore';

/** What the address box opens: a web address as typed (https:// added when missing), anything else a Google search. */
export function addressOf(typed: string): string {
  const q = typed.trim();
  if (!q) return '';
  if (/^https?:\/\//i.test(q)) return q;
  const tail = '(:\\d{1,5})?([/?#]\\S*)?$';
  // example.com, en.m.wikipedia.org/wiki/Rice, amazon.in/s?k=rice
  if (new RegExp(`^([a-z0-9-]+\\.)+[a-z]{2,}${tail}`, 'i').test(q)) return `https://${q}`;
  // A computer on the home network: localhost:8081, 192.168.1.5
  if (new RegExp(`^(localhost|\\d{1,3}(\\.\\d{1,3}){3})${tail}`, 'i').test(q)) return `http://${q}`;
  return searchUrl(q);
}

/** The same page, whatever its #part. */
export const samePage = (a: string, b: string) => a.replace(/#.*$/, '') === b.replace(/#.*$/, '');
