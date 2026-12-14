/**
 * Dictate: a bar at the bottom of the note while speaking. The words being heard show in grey
 * at the caret, and each finished phrase is typed there (Hindi comes out in Roman letters). The
 * recording is kept as a voice note after the words (Android 13 and later). The bar says when
 * the phone stops listening; the mic goes on, Done closes.
 */
import {
  ExpoSpeechRecognitionModule,
  RecognizerIntentEnableLanguageSwitch,
  useSpeechRecognitionEvent,
  type ExpoSpeechRecognitionErrorEvent,
} from 'expo-speech-recognition';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { bump, tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { hasDevanagari, romanize } from '../lib/roman';
import { appStorage } from '../lib/storage';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import type { NoteEditor } from './editor/bridge';

export type Lang = 'hi-IN' | 'en-IN';
type Phase = 'starting' | 'listening' | 'stopping' | 'idle';

const LANG_KEY = 'dictate.lang';
/** '0' once this phone said it can't mix English words into Hindi. */
export const MIX_KEY = 'dictate.mix';

/** The language last used for dictating (Make text uses it too). */
export function savedLang(): Lang {
  return appStorage.getItem(LANG_KEY) === 'en-IN' ? 'en-IN' : 'hi-IN';
}

export function explain(e: ExpoSpeechRecognitionErrorEvent): string {
  switch (e.error) {
    case 'not-allowed':
      return 'Celestial needs the microphone. Allow it in the phone’s settings for Celestial.';
    case 'language-not-supported':
      return 'This phone has no recognizer for this language yet (Settings → Try voice can download it).';
    case 'network':
      return 'No internet, and this language isn’t downloaded (Settings → Try voice can download it).';
    case 'no-speech':
    case 'speech-timeout':
      return 'Didn’t hear anything. Tap the mic to go on.';
    case 'service-not-allowed':
      return 'Speech recognition isn’t available on this phone (it comes with the Google app).';
    case 'busy':
      return 'The recognizer is busy. Wait a moment and tap the mic.';
    case 'aborted':
      return '';
    default:
      return e.message || `Something went wrong (${e.error}).`;
  }
}

export function DictateBar({
  editor,
  onRecorded,
  onClose,
}: {
  editor: NoteEditor;
  onRecorded: (uri: string, ms: number) => void;
  onClose: () => void;
}) {
  const [lang, setLang] = useState<Lang>(savedLang);
  const [phase, setPhase] = useState<Phase>('starting');
  const [level, setLevel] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  // One listening session at a time: what it heard as finished so far, its recording, and why it ended.
  const session = useRef({
    n: 0,
    lang: 'hi-IN' as Lang,
    finals: '',
    startedAt: 0,
    ended: false,
    wantsAudio: false,
    uri: null as string | null,
    closing: false,
    switchTo: null as Lang | null,
    mixing: false,
  });

  const shown = (text: string) => {
    const t = session.current.lang === 'hi-IN' && hasDevanagari(text) ? romanize(text) : text;
    return t.replace(/\s+/g, ' ').trim();
  };

  const begin = async (l: Lang) => {
    const st = session.current;
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      setNote(null);
      if (!perm.granted) {
        setPhase('idle');
        setNote('Celestial needs the microphone. Allow it in the phone’s settings for Celestial.');
        return;
      }
      const saves = ExpoSpeechRecognitionModule.supportsRecording();
      const mixing = l === 'hi-IN' && appStorage.getItem(MIX_KEY) !== '0';
      st.n += 1;
      st.lang = l;
      st.finals = '';
      st.startedAt = Date.now();
      st.ended = false;
      st.wantsAudio = saves;
      st.uri = null;
      st.mixing = mixing;
      editor.cel({ cmd: 'dictStart' });
      ExpoSpeechRecognitionModule.start({
        lang: l,
        interimResults: true,
        continuous: true,
        addsPunctuation: true,
        recordingOptions: saves ? { persist: true } : undefined,
        // Hindi with English words written in English, where the phone can (Android 14+).
        androidIntentOptions: mixing
          ? {
              EXTRA_ENABLE_LANGUAGE_SWITCH: RecognizerIntentEnableLanguageSwitch.LANGUAGE_SWITCH_HIGH_PRECISION,
              EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES: ['hi-IN', 'en-IN'],
            }
          : undefined,
        volumeChangeEventOptions: { enabled: true, intervalMillis: 120 },
      });
      setPhase('starting');
    } catch (e) {
      setPhase('idle');
      setNote(e instanceof Error ? e.message : String(e));
      logProblem('Dictating into a note', e);
    }
  };

  /** After a session ends: its recording goes into the note, then the next step. */
  const settle = (force: boolean) => {
    const st = session.current;
    if (!st.ended) return;
    if (st.wantsAudio && !st.uri && !force) return;
    if (st.uri) {
      onRecorded(st.uri, Date.now() - st.startedAt);
      st.uri = null;
    }
    st.wantsAudio = false;
    if (st.switchTo) {
      const next = st.switchTo;
      st.switchTo = null;
      void begin(next);
      return;
    }
    if (st.closing) onClose();
  };

  // Starts listening as soon as the bar shows; stops if it goes away some other way.
  useEffect(() => {
    const t = setTimeout(() => void begin(savedLang()), 0);
    return () => {
      clearTimeout(t);
      editor.cel({ cmd: 'dictEnd' });
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Already stopped.
      }
    };
    // Once, for the bar's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useSpeechRecognitionEvent('start', () => {
    bump();
    setPhase('listening');
  });
  useSpeechRecognitionEvent('result', (e) => {
    const st = session.current;
    const text = e.results[0]?.transcript ?? '';
    if (!e.isFinal) {
      editor.cel({ cmd: 'dictHeard', text: shown(text) });
      return;
    }
    // Some phones repeat everything so far in each finished part; others send only the new part.
    const t = text.trim();
    let part = t;
    if (st.finals && t.startsWith(st.finals)) {
      part = t.slice(st.finals.length).trim();
      st.finals = t;
    } else st.finals = st.finals ? `${st.finals} ${t}` : t;
    if (part) editor.cel({ cmd: 'dictType', text: shown(part) });
  });
  useSpeechRecognitionEvent('volumechange', (e) => setLevel(Math.min(1, Math.max(0, e.value / 10))));
  useSpeechRecognitionEvent('audioend', (e) => {
    const st = session.current;
    if (e.uri) st.uri = e.uri;
    settle(false);
  });
  useSpeechRecognitionEvent('error', (e) => {
    const st = session.current;
    if (e.error === 'language-not-supported' && st.mixing) {
      // This phone can't mix English into Hindi: plain Hindi from now on.
      appStorage.setItem(MIX_KEY, '0');
      st.switchTo = 'hi-IN';
      return;
    }
    const why = explain(e);
    if (why) setNote(why);
    if (!['aborted', 'no-speech', 'speech-timeout'].includes(e.error)) {
      logProblem('Dictating into a note', new Error(`${e.error}: ${e.message}`));
    }
  });
  useSpeechRecognitionEvent('end', () => {
    const st = session.current;
    st.ended = true;
    setPhase('idle');
    setLevel(0);
    editor.cel({ cmd: 'dictEnd' });
    const n = st.n;
    settle(false);
    // The recording's file can come a moment after the end; don't wait for ever.
    setTimeout(() => {
      if (session.current.n === n) settle(true);
    }, 1500);
  });

  const stop = () => {
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch (e) {
      logProblem('Stopping dictation', e);
    }
  };

  const mic = () => {
    tick();
    if (phase === 'listening' || phase === 'starting') {
      setPhase('stopping');
      stop();
    } else if (phase === 'idle') void begin(lang);
  };

  const done = () => {
    tick();
    const st = session.current;
    st.closing = true;
    if (phase === 'idle') {
      // Ended already: its recording (if any) goes in, then the bar closes.
      if (st.ended) settle(true);
      else onClose();
      return;
    }
    setPhase('stopping');
    stop();
  };

  const switchLang = () => {
    tick();
    const next: Lang = lang === 'hi-IN' ? 'en-IN' : 'hi-IN';
    setLang(next);
    appStorage.setItem(LANG_KEY, next);
    if (phase === 'listening' || phase === 'starting') {
      // The words so far stay; listening goes on in the other language.
      session.current.switchTo = next;
      setPhase('stopping');
      stop();
    }
  };

  const listening = phase === 'listening';
  const status =
    note ??
    (phase === 'starting'
      ? 'Starting…'
      : listening
        ? 'Listening… words appear in grey, then typed'
        : phase === 'stopping'
          ? 'Finishing…'
          : 'Not listening. Tap the mic to go on.');
  return (
    <View style={s.bar} accessibilityLiveRegion="polite">
      <Pressable onPress={switchLang} style={s.lang} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Language: ${lang === 'hi-IN' ? 'Hindi, typed in Roman letters' : 'English'}. Tap to switch`}>
        <T v="footMedium">{lang === 'hi-IN' ? 'Hindi' : 'English'}</T>
        <Icon name="swap-horizontal" size={14} c={color.ink2} />
      </Pressable>
      <Pressable
        onPress={mic}
        style={[s.mic, listening ? { transform: [{ scale: 1 + level * 0.18 }] } : s.micIdle]}
        accessibilityRole="button"
        accessibilityLabel={listening ? 'Stop listening' : 'Listen'}>
        <Icon name={listening ? 'microphone' : 'microphone-off'} size={24} c={listening ? color.white : color.ink} />
      </Pressable>
      <T v="foot" c={note ? color.red : color.ink2} style={s.status} numberOfLines={2}>
        {status}
      </T>
      <Pressable onPress={done} style={s.done} hitSlop={6} accessibilityRole="button" accessibilityLabel="Done dictating">
        <T v="headline">Done</T>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 64,
    paddingHorizontal: SIDE - 4,
    paddingVertical: 8,
    backgroundColor: color.white,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  lang: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: color.fill,
  },
  mic: { width: 48, height: 48, borderRadius: 24, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  micIdle: { backgroundColor: color.fill },
  status: { flex: 1 },
  done: { height: 44, paddingHorizontal: 8, justifyContent: 'center' },
});
