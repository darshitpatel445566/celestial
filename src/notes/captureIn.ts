/**
 * Capture from any app: hold the power button (Celestial as the phone's digital assistant) and the
 * quick note card opens with the link of what you were watching or reading (Chrome, YouTube and
 * other apps that share it), keyboard up. Save, and you are back where you were. A picture of the
 * screen comes too; it goes into the note only with "Keep screenshot" on (off at first).
 */
import { File } from 'expo-file-system';
import { AppState, Platform, ToastAndroid } from 'react-native';
import { create } from 'zustand';

import CelestialAssist, { type Capture } from '../../modules/celestial-assist';
import { logProblem } from '../lib/problems';
import { attachmentHtml } from './attach';
import { addPhoto } from './files';
import { previewFor } from './linkPreview';
import { readDraft, useQuick, writeDraft } from './quick';
import { textToHtml } from './shareText';
import { INBOX_ID, isEmptyDraft } from './sql';

type Shot = { uri: string; width: number; height: number };

type CaptureState = {
  /** The quick card is open for a capture */
  active: boolean;
  url: string | null;
  /** The app it came from, by name, when known */
  app: string | null;
  shot: Shot | null;
  keepShot: boolean;
  /** The link's page title (fetched while writing): the note's title when none is written */
  title: string;
};

const NONE: CaptureState = { active: false, url: null, app: null, shot: null, keepShot: false, title: '' };
export const useCapture = create<CaptureState>(() => NONE);

/** Names for apps the phone may not name to Celestial. */
const NAMES: Record<string, string> = {
  'com.instagram.android': 'Instagram',
  'com.google.android.youtube': 'YouTube',
  'com.android.chrome': 'Chrome',
  'com.whatsapp': 'WhatsApp',
  'com.facebook.katana': 'Facebook',
  'com.linkedin.android': 'LinkedIn',
  'com.twitter.android': 'X',
};

function receive(c: Capture) {
  finishCapture();
  const url = c.url;
  if (url) {
    // The link goes into the card's draft as a link box (after anything not yet sent).
    const link = textToHtml(url);
    const d = readDraft('notes');
    writeDraft(
      d && !isEmptyDraft(d)
        ? { ...d, html: `${d.html}${link}<p></p>`, text: `${d.text}\n${url}` }
        : {
            title: '',
            html: `${link}<p></p>`,
            text: url,
            checks: 0,
            checked: 0,
            font: d?.font ?? 'sans',
            folder: d?.folder,
          },
      'notes',
    );
    previewFor(url)
      .then((p) => {
        if (useCapture.getState().url === url) useCapture.setState({ title: p.title.trim() });
      })
      .catch(() => {});
  }
  useCapture.setState({
    active: true,
    url,
    app: c.app ?? (c.pkg ? (NAMES[c.pkg] ?? null) : null),
    shot: c.shot ? { uri: c.shot, width: c.width, height: c.height } : null,
    keepShot: false,
    title: '',
  });
  const q = useQuick.getState();
  q.reset(); // a fresh card reads the draft with the link
  q.show(INBOX_ID, 'Notes');
}

/** On Save: the screenshot, if kept, goes into that note; gives the HTML to add for it. */
export async function captureExtras(noteId: string): Promise<string> {
  const s = useCapture.getState();
  if (!s.active || !s.keepShot || !s.shot) return '';
  try {
    const a = await addPhoto(noteId, {
      uri: s.shot.uri,
      width: s.shot.width,
      height: s.shot.height,
      fileName: 'Screenshot',
      mimeType: 'image/jpeg',
    });
    return attachmentHtml(a);
  } catch (e) {
    logProblem('Keeping the screenshot of a capture', e);
    return '';
  }
}

/** The capture is over: its picture (a copy is in the note if kept) goes. */
export function finishCapture(): void {
  const s = useCapture.getState();
  if (!s.active) return;
  if (s.shot) {
    try {
      const f = new File(s.shot.uri);
      if (f.exists) f.delete();
    } catch {
      // the cache is cleared by the phone too
    }
  }
  useCapture.setState(NONE);
}

/** Saved (`where`), or closed (null): back to the app it came from. False when it wasn't a capture. */
export function leaveCapture(where: string | null): boolean {
  if (!useCapture.getState().active) return false;
  finishCapture();
  if (where) ToastAndroid.show(`Saved in ${where}`, ToastAndroid.SHORT);
  CelestialAssist?.goBack().catch(() => {});
  return true;
}

/** In the root layout: a capture that started Celestial, and those made while it runs. */
export function listenForCaptures(): () => void {
  const assist = CelestialAssist;
  if (Platform.OS !== 'android' || !assist) return () => {};
  const check = () => {
    try {
      const c = assist.take();
      if (c) receive(c);
    } catch (e) {
      logProblem('A capture from another app', e);
    }
  };
  const sub = assist.addListener('capture', check);
  const app = AppState.addEventListener('change', (st) => {
    if (st === 'active') check();
  });
  check();
  return () => {
    sub.remove();
    app.remove();
  };
}

/** While Celestial is the assistant, Android's default speech service is its stand-in: dictation names the real one. */
export function speechOptions(): { androidRecognitionServicePackage?: string } {
  try {
    const pkg = CelestialAssist?.isAssistant() ? CelestialAssist.speechService() : null;
    return pkg ? { androidRecognitionServicePackage: pkg } : {};
  } catch {
    return {};
  }
}
