/**
 * Getting photos, scans, files and voice notes into a note, and the small jobs around them:
 * the block a note keeps for each, opening and sharing their files, and removing one from a note
 * when asked from another screen (the photo viewer).
 */
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';

import CelestialScan from '../../modules/celestial-scan';
import { safeFileName } from '../lib/phoneFolder';
import type { AttachmentInfo } from './editor/protocol';
import { addFile, addPhoto, addScan, fileOf } from './files';
import type { Attachment } from './sql';

/** The ways the note's + adds something that opens another app's screen. */
export type AttachWay = 'camera' | 'photo' | 'photos' | 'scan' | 'file';

export const toInfo = (a: Attachment): AttachmentInfo => ({
  id: a.id,
  kind: a.kind,
  name: a.name,
  size: a.size,
  pages: a.pages ?? null,
  duration: a.duration ?? null,
  width: a.width ?? null,
  height: a.height ?? null,
});

const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The block a note keeps for an attachment: the same the note's page writes. */
export function attachmentHtml(a: Attachment): string {
  const parts = [
    `class="att"`,
    `data-att="${attr(a.id)}"`,
    `data-kind="${a.kind}"`,
    `data-name="${attr(a.name)}"`,
    a.size ? `data-size="${a.size}"` : '',
    a.pages ? `data-pages="${a.pages}"` : '',
    a.duration ? `data-duration="${a.duration}"` : '',
    a.width ? `data-w="${a.width}"` : '',
    a.height ? `data-h="${a.height}"` : '',
  ].filter(Boolean);
  return `<div ${parts.join(' ')}></div>`;
}

/** The photos in a note, in the order it shows them. */
export function photoIdsIn(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<div\b[^>]*\bdata-att="([^"]+)"[^>]*>/g)) {
    if (/\bdata-kind="photo"/.test(m[0])) out.push(m[1]);
  }
  return out;
}

export class Problem extends Error {}

/**
 * Opens the camera, gallery, scanner or file picker, and keeps what comes back with the note.
 * Resolves to what was added, in order ([] when backed out). `busy` says what is happening while
 * photos are shrunk and files copied.
 */
export async function pickAndAdd(noteId: string, way: AttachWay, busy: (text: string | null) => void): Promise<Attachment[]> {
  if (way === 'camera') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new Problem('Celestial needs the camera. Allow it in the phone’s settings for Celestial.');
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], allowsEditing: true, quality: 1 });
    if (r.canceled || !r.assets.length) return [];
    busy('Adding the photo…');
    return [await addPhoto(noteId, r.assets[0])];
  }
  if (way === 'photo' || way === 'photos') {
    const several = way === 'photos';
    const r = await ImagePicker.launchImageLibraryAsync(
      several
        ? { mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 30, orderedSelection: true, quality: 1 }
        : { mediaTypes: ['images'], allowsEditing: true, quality: 1 }
    );
    if (r.canceled || !r.assets.length) return [];
    const out: Attachment[] = [];
    for (const [i, asset] of r.assets.entries()) {
      busy(r.assets.length > 1 ? `Adding photo ${i + 1} of ${r.assets.length}…` : 'Adding the photo…');
      out.push(await addPhoto(noteId, asset));
    }
    return out;
  }
  if (way === 'scan') {
    if (!CelestialScan) throw new Problem('Scanning works in the app on an Android phone.');
    const r = await CelestialScan.scan(30, true);
    if (!r || !r.pdf) return [];
    busy('Adding the scan…');
    return [await addScan(noteId, r)];
  }
  const r = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  if (r.canceled || !r.assets.length) return [];
  const out: Attachment[] = [];
  for (const [i, f] of r.assets.entries()) {
    busy(r.assets.length > 1 ? `Adding file ${i + 1} of ${r.assets.length}…` : 'Adding the file…');
    out.push(await addFile(noteId, f));
  }
  return out;
}

/** The name the file goes out with (its extension added if the name lacks it). */
export function outName(a: Attachment): string {
  const base = safeFileName(a.name, a.kind === 'voice' ? 'Voice note' : 'File');
  return base.toLowerCase().endsWith(`.${a.ext.toLowerCase()}`) ? base : `${base}.${a.ext}`;
}

/** A copy named as the attachment, so other apps show that name. */
function namedCopy(a: Attachment): File {
  const named = new File(Paths.cache, outName(a));
  if (named.exists) named.delete();
  fileOf(a).copySync(named);
  return named;
}

export async function shareAttachment(a: Attachment): Promise<void> {
  const f = fileOf(a);
  if (!f.exists) throw new Problem('This file isn’t on this phone any more.');
  await Sharing.shareAsync(namedCopy(a).uri, { mimeType: a.mime, dialogTitle: outName(a) });
}

/** Opens it in the phone's app for that kind of file (PDFs until Celestial has its own viewer). */
export async function openInPhoneApp(a: Attachment): Promise<void> {
  const f = fileOf(a);
  if (!f.exists) throw new Problem('This file isn’t on this phone any more.');
  try {
    await namedCopy(a).preview({ mimeType: a.mime });
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    throw new Problem(/activity|no app|resolve/i.test(why) ? 'No app on this phone opens this kind of file.' : why);
  }
}

// Removing from a note, asked from another screen: the note's page removes it (Undo works).
const removers = new Set<(noteId: string, id: string) => void>();

export function onRemoveFromNote(fn: (noteId: string, id: string) => void): () => void {
  removers.add(fn);
  return () => {
    removers.delete(fn);
  };
}

export function removeFromNote(noteId: string, id: string): void {
  removers.forEach((fn) => fn(noteId, id));
}
