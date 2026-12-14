/**
 * Make text: the words in a voice note, written under its card as a heading ("Text") and plain
 * paragraphs that fold under it. The recording is turned into 16 kHz mono WAV (native, any audio
 * the phone plays), then read by the phone's speech recognition from the file (Android 13+), on
 * the phone when its language is downloaded. English, or Hinglish (Hindi with English words, written
 * in Roman letters; common English words keep their English spelling). One voice note at a time;
 * it keeps going if the note is closed, and the text goes in when the note is next open.
 */
import { File, Paths } from 'expo-file-system';
import {
  AudioEncodingAndroid,
  ExpoSpeechRecognitionModule,
  RecognizerIntentEnableLanguageSwitch,
  type ExpoSpeechRecognitionErrorEvent,
} from 'expo-speech-recognition';
import { Platform } from 'react-native';
import { create } from 'zustand';

import CelestialAudio from '../../modules/celestial-audio';
import { logProblem } from '../lib/problems';
import { hasDevanagari, romanize } from '../lib/roman';
import { appStorage } from '../lib/storage';
import { Problem } from './attach';
import { explain, MIX_KEY, type Lang } from './DictateBar';
import { fileOf } from './files';
import type { Attachment } from './sql';


type Job = { attId: string; noteId: string; status: string };
const useJob = create<{ job: Job | null }>(() => ({ job: null }));

/** Whether any voice note is being made into text (speech recognition is busy). */
export const isMakingText = () => useJob.getState().job !== null;

/** The Make text running for this note, if any (for its progress pill). */
export function useMakingText(noteId: string): Job | null {
  return useJob((s) => (s.job?.noteId === noteId ? s.job : null));
}

const status = (text: string) => useJob.setState((s) => (s.job ? { job: { ...s.job, status: text } } : s));

// ── Getting the text into the note ───────────────────────────────────────────

type Made = { attId: string; title: string; paragraphs: string[] };
const PENDING_KEY = 'makeText.pending';
const open = new Map<string, (m: Made) => void>();

/** A note's page takes text as it is made (while the note is open). */
export function onVoiceText(noteId: string, put: (m: Made) => void): () => void {
  open.set(noteId, put);
  return () => {
    if (open.get(noteId) === put) open.delete(noteId);
  };
}

function pendingAll(): Record<string, Made[]> {
  try {
    const raw = appStorage.getItem(PENDING_KEY);
    return JSON.parse(typeof raw === 'string' ? raw : '{}') as Record<string, Made[]>;
  } catch {
    return {};
  }
}

/** Text made while the note was closed: goes in when it opens. */
export function takePendingText(noteId: string): Made[] {
  const all = pendingAll();
  const mine = all[noteId] ?? [];
  if (mine.length) {
    delete all[noteId];
    appStorage.setItem(PENDING_KEY, JSON.stringify(all));
  }
  return mine;
}

function deliver(noteId: string, m: Made) {
  const put = open.get(noteId);
  if (put) {
    put(m);
    return;
  }
  const all = pendingAll();
  all[noteId] = [...(all[noteId] ?? []).filter((x) => x.attId !== m.attId), m];
  appStorage.setItem(PENDING_KEY, JSON.stringify(all));
}

// ── Words into paragraphs ───────────────────────────────────────────────────

/** Recognized pieces as paragraphs of about 60 words, broken where a piece ends. */
export function paragraphsOf(pieces: string[], hindi: boolean): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let words = 0;
  for (const raw of pieces) {
    const t = (hindi && hasDevanagari(raw) ? romanize(raw) : raw).replace(/\s+/g, ' ').trim();
    if (!t) continue;
    cur.push(t);
    words += t.split(' ').length;
    if (words >= 60) {
      out.push(cur.join(' '));
      cur = [];
      words = 0;
    }
  }
  if (cur.length) out.push(cur.join(' '));
  return out.map((p) => p.charAt(0).toUpperCase() + p.slice(1));
}

// ── Recognizing ─────────────────────────────────────────────────────────────

const norm = (l: string) => l.replace('_', '-').toLowerCase();

/** Whether the phone has this language downloaded (then it reads on the phone, faster and offline). */
async function onPhone(lang: Lang): Promise<boolean> {
  try {
    const r = await ExpoSpeechRecognitionModule.getSupportedLocales({
      androidRecognitionServicePackage: 'com.google.android.as',
    });
    return r.installedLocales.some((l) => norm(l) === norm(lang));
  } catch {
    return false;
  }
}

type Heard = { pieces: string[] } | { error: ExpoSpeechRecognitionErrorEvent };

function listen(wav: string, lang: Lang, local: boolean, mixing: boolean, durationMs: number): Promise<Heard> {
  return new Promise((resolve) => {
    const pieces: string[] = [];
    let interim = '';
    const started = Date.now();
    // The file is fed at about 0.12 s (on the phone) or 0.38 s (online) per second of sound.
    const expected = Math.max(3000, durationMs * (local ? 0.12 : 0.38));
    const tick = setInterval(() => {
      const pct = Math.min(95, Math.round(((Date.now() - started) / expected) * 100));
      status(`Making text… ${pct}%`);
    }, 700);
    const subs = [
      ExpoSpeechRecognitionModule.addListener('result', (e) => {
        const t = e.results[0]?.transcript ?? '';
        if (e.isFinal) {
          if (t.trim()) pieces.push(t);
          interim = '';
        } else interim = t;
      }),
      ExpoSpeechRecognitionModule.addListener('error', (e) => {
        finish();
        // "No speech" after some words is just the end of the recording.
        if ((e.error === 'no-speech' || e.error === 'speech-timeout') && pieces.length) resolve({ pieces });
        else resolve({ error: e });
      }),
      ExpoSpeechRecognitionModule.addListener('end', () => {
        finish();
        if (interim.trim()) pieces.push(interim);
        resolve({ pieces });
      }),
    ];
    let done = false;
    function finish() {
      if (done) return;
      done = true;
      clearInterval(tick);
      subs.forEach((s) => s.remove());
    }
    try {
      start();
    } catch (e) {
      finish();
      resolve({
        error: {
          error: 'client',
          message: e instanceof Error ? e.message : String(e),
        } as ExpoSpeechRecognitionErrorEvent,
      });
    }
    function start() {
      ExpoSpeechRecognitionModule.start({
        lang,
        interimResults: true,
        continuous: true,
        addsPunctuation: true,
        requiresOnDeviceRecognition: local,
        audioSource: {
          uri: wav,
          audioChannels: 1,
          audioEncoding: AudioEncodingAndroid.ENCODING_PCM_16BIT,
          sampleRate: 16000,
        },
        // Hindi with English words written in English, where the phone can (Android 14+).
        androidIntentOptions: mixing
          ? {
              EXTRA_ENABLE_LANGUAGE_SWITCH: RecognizerIntentEnableLanguageSwitch.LANGUAGE_SWITCH_HIGH_PRECISION,
              EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES: ['hi-IN', 'en-IN'],
            }
          : undefined,
      });
    }
  });
}

/** English, or Hinglish (Hindi with English words, in Roman letters). */
export type TextLanguage = 'english' | 'hinglish';

/** The heading over text made from a voice note says which language it was made in. */
export const textTitle = (language: TextLanguage) =>
  `Text from voice note (${language === 'hinglish' ? 'Hinglish' : 'English'})`;

/** Makes the text for a voice note and puts it under its card. Throws a Problem to show. */
export async function makeText(a: Attachment, language: TextLanguage = 'english'): Promise<void> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) {
    throw new Problem('Making text from a recording needs Android 13 or newer.');
  }
  if (!CelestialAudio) throw new Problem('This needs the newest Celestial app. Install the latest build.');
  if (useJob.getState().job) throw new Problem('Already making text from a voice note. Wait for it to finish.');
  const src = fileOf(a);
  if (!src.exists) throw new Problem('This voice note isn’t on this phone any more.');
  useJob.setState({ job: { attId: a.id, noteId: a.noteId, status: 'Getting the recording ready…' } });
  const wav = new File(Paths.cache, `make-text-${a.id}.wav`);
  try {
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted)
      throw new Problem('Celestial needs speech recognition for this. Allow it in the phone’s settings for Celestial.');
    const { durationMs } = await CelestialAudio.toSpeechWav(src.uri, wav.uri);
    const lang: Lang = language === 'hinglish' ? 'hi-IN' : 'en-IN';
    const local = await onPhone(lang);
    let mixing = lang === 'hi-IN' && appStorage.getItem(MIX_KEY) !== '0';
    status('Making text…');
    let heard = await listen(wav.uri, lang, local, mixing, durationMs);
    if ('error' in heard && heard.error.error === 'language-not-supported' && mixing) {
      // This phone can't mix English into Hindi: plain Hindi from now on (as Dictate does).
      appStorage.setItem(MIX_KEY, '0');
      mixing = false;
      heard = await listen(wav.uri, lang, local, mixing, durationMs);
    }
    if ('error' in heard) {
      const e = heard.error;
      if (e.error === 'no-speech' || e.error === 'speech-timeout')
        throw new Problem('No words were heard in this recording.');
      throw new Problem(explain(e) || 'Making text was stopped.');
    }
    const paragraphs = paragraphsOf(heard.pieces, lang === 'hi-IN');
    if (!paragraphs.length) throw new Problem('No words were heard in this recording.');
    deliver(a.noteId, { attId: a.id, title: textTitle(language), paragraphs });
  } catch (e) {
    if (!(e instanceof Problem)) logProblem('Making text from a voice note', e);
    throw e;
  } finally {
    useJob.setState({ job: null });
    try {
      if (wav.exists) wav.delete();
    } catch {
      // Cleared with the cache.
    }
  }
}
