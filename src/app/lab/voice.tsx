import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { router } from 'expo-router';
import {
  ExpoSpeechRecognitionModule,
  RecognizerIntentEnableLanguageSwitch,
  useSpeechRecognitionEvent,
  type ExpoSpeechRecognitionErrorEvent,
} from 'expo-speech-recognition';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../../lib/haptics';
import { logProblem } from '../../lib/problems';
import { hasDevanagari, romanize } from '../../lib/roman';
import { Button, Chip, Switch } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { T } from '../../ui/Text';
import { color, SIDE } from '../../ui/theme';

type Lang = 'hi-IN' | 'en-IN';
type Phase = 'idle' | 'starting' | 'listening' | 'stopping';

/** Some phones repeat everything said so far in each finished part; others send only the new part. */
function addPart(parts: string[], text: string): string[] {
  const t = text.trim();
  if (!t) return parts;
  const all = parts.join(' ');
  if (all && t.startsWith(all)) return [t];
  return [...parts, t];
}

/** Capital letter at the start and after a full stop, question mark or exclamation mark. */
function sentenceCase(text: string): string {
  return text.replace(/(^\s*|[.?!]\s+)([a-z])/g, (_m, before: string, letter: string) => before + letter.toUpperCase());
}

function explain(e: ExpoSpeechRecognitionErrorEvent, mixing: boolean): string {
  switch (e.error) {
    case 'not-allowed':
      return 'Celestial needs the microphone. Allow it when asked, or in the phone’s settings for Celestial.';
    case 'language-not-supported':
      return mixing
        ? 'This phone can’t mix English into Hindi yet. Turn off “English words in English”, or download Hindi and English below.'
        : 'This phone has no recognizer for this language yet. Download it below.';
    case 'network':
      return 'No internet. Download the language below to use it without internet.';
    case 'no-speech':
    case 'speech-timeout':
      return 'Didn’t hear anything. Tap the mic and speak a little closer.';
    case 'service-not-allowed':
      return 'Speech recognition isn’t available on this phone (it comes with the Google app).';
    case 'busy':
      return 'The recognizer is busy. Wait a moment and try again.';
    case 'aborted':
      return '';
    default:
      return e.message || `Something went wrong (${e.error}).`;
  }
}

/** Stage 2 test: speak Hinglish, see it as text in Roman letters while speaking; the recording is kept. */
export default function VoiceLab() {
  const insets = useSafeAreaInsets();
  const [lang, setLang] = useState<Lang>('hi-IN');
  const [mixing, setMixing] = useState(true);
  const [phase, setPhase] = useState<Phase>('idle');
  const [parts, setParts] = useState<string[]>([]);
  const [saying, setSaying] = useState('');
  const [level, setLevel] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [download, setDownload] = useState<string | null>(null);
  const player = useAudioPlayer(null);
  const playing = useAudioPlayerStatus(player);

  // What this phone offers, shown small at the bottom (helps when something doesn't work).
  const [about] = useState(() => {
    if (Platform.OS !== 'android') return '';
    try {
      const m = ExpoSpeechRecognitionModule;
      const services = m.getSpeechRecognitionServices();
      return [
        `Recognizers: ${services.length ? services.join(', ') : 'none'}`,
        `On the phone: ${m.supportsOnDeviceRecognition() ? 'yes' : 'no'}`,
        `Saves audio: ${m.supportsRecording() ? 'yes' : 'no (Android 13+)'}`,
      ].join(' · ');
    } catch (e) {
      logProblem('Voice test: reading the recognizers', e);
      return '';
    }
  });

  useSpeechRecognitionEvent('start', () => setPhase('listening'));
  useSpeechRecognitionEvent('end', () => {
    setPhase('idle');
    setLevel(0);
  });
  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results[0]?.transcript ?? '';
    if (e.isFinal) {
      setParts((p) => addPart(p, text));
      setSaying('');
    } else setSaying(text);
  });
  useSpeechRecognitionEvent('error', (e) => {
    const why = explain(e, lang === 'hi-IN' && mixing);
    if (why) setProblem(why);
    if (e.error !== 'aborted' && e.error !== 'no-speech' && e.error !== 'speech-timeout') {
      logProblem('Voice test', new Error(`${e.error}: ${e.message}`));
    }
  });
  useSpeechRecognitionEvent('audioend', (e) => {
    if (!e.uri) return;
    setFile(e.uri);
    player.replace({ uri: e.uri });
  });
  useSpeechRecognitionEvent('volumechange', (e) => setLevel(e.value));

  const start = async () => {
    tick();
    setProblem(null);
    try {
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!perm.granted) {
        setProblem('Celestial needs the microphone. Allow it when asked, or in the phone’s settings for Celestial.');
        return;
      }
      player.pause();
      setParts([]);
      setSaying('');
      setFile(null);
      const saves = ExpoSpeechRecognitionModule.supportsRecording();
      ExpoSpeechRecognitionModule.start({
        lang,
        interimResults: true,
        continuous: true,
        addsPunctuation: true,
        recordingOptions: saves ? { persist: true } : undefined,
        // Hindi with English words written in English, where the phone can (Android 14+).
        androidIntentOptions:
          lang === 'hi-IN' && mixing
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
      setProblem(e instanceof Error ? e.message : String(e));
      logProblem('Voice test: starting', e);
    }
  };

  const stop = () => {
    tick();
    setPhase('stopping');
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch (e) {
      setPhase('idle');
      logProblem('Voice test: stopping', e);
    }
  };

  const fetchLanguage = async (locale: Lang) => {
    setDownload(`Asking the phone for ${locale === 'hi-IN' ? 'Hindi' : 'English (India)'}…`);
    try {
      const r = await ExpoSpeechRecognitionModule.androidTriggerOfflineModelDownload({ locale });
      const said: Record<string, string> = {
        download_success: 'downloaded',
        opened_dialog: 'the phone opened its download screen',
        download_scheduled: 'download waits for Wi-Fi',
        download_canceled: 'download cancelled',
      };
      setDownload(`${locale === 'hi-IN' ? 'Hindi' : 'English (India)'}: ${said[r.status] ?? r.status}`);
    } catch (e) {
      setDownload(`Couldn’t download: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const busy = phase !== 'idle';
  const raw = [...parts, saying].filter(Boolean).join(' ');
  const shown = lang === 'hi-IN' ? sentenceCase(romanize(raw)) : raw;
  const ring = 1 + Math.min(Math.max(level, 0), 10) / 18;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <T v="title">Try voice</T>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="Close">
          <Icon name="close" size={26} c={color.ink2} />
        </Pressable>
      </View>

      <View style={s.options}>
        <Chip
          small
          label="Hindi → Roman letters"
          selected={lang === 'hi-IN'}
          onPress={() => !busy && setLang('hi-IN')}
        />
        <Chip small label="English (India)" selected={lang === 'en-IN'} onPress={() => !busy && setLang('en-IN')} />
      </View>
      {lang === 'hi-IN' ? (
        <View style={s.mixRow}>
          <View style={s.flex}>
            <T v="sub">English words in English</T>
            <T v="foot" c={color.ink2}>
              The phone switches language mid-sentence (Android 14+)
            </T>
          </View>
          <Switch value={mixing} onChange={(v) => !busy && setMixing(v)} label="English words in English" />
        </View>
      ) : null}

      <ScrollView style={s.flex} contentContainerStyle={s.textArea}>
        {shown ? (
          <T v="body" style={s.spoken} selectable>
            {shown}
          </T>
        ) : (
          <T v="body" c={color.ink3} style={s.spoken}>
            {busy ? 'Listening… speak as you normally would, Hindi and English mixed.' : 'Tap the mic and speak.'}
          </T>
        )}
        {lang === 'hi-IN' && hasDevanagari(raw) ? (
          <View style={s.rawBox}>
            <T v="footMedium" c={color.ink2}>
              What the phone wrote
            </T>
            <T v="sub" c={color.ink2} selectable>
              {raw}
            </T>
          </View>
        ) : null}
        {problem ? (
          <View style={s.problem}>
            <Icon name="alert-circle-outline" size={20} c={color.red} />
            <T v="sub" style={s.flex}>
              {problem}
            </T>
          </View>
        ) : null}
      </ScrollView>

      <View style={[s.bottom, { paddingBottom: insets.bottom + 16 }]}>
        <View style={s.micRow}>
          <View style={[s.micRing, busy && { transform: [{ scale: ring }] }]} />
          <Pressable
            onPress={busy ? stop : start}
            disabled={phase === 'starting' || phase === 'stopping'}
            style={({ pressed }) => [s.mic, busy && s.micOn, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel={busy ? 'Stop' : 'Speak'}>
            <Icon name={busy ? 'stop' : 'microphone'} size={36} c={busy ? color.white : color.ink} />
          </Pressable>
        </View>
        <T v="foot" c={color.ink2} style={s.center}>
          {phase === 'starting'
            ? 'Starting…'
            : phase === 'listening'
              ? 'Listening · tap to stop'
              : phase === 'stopping'
                ? 'Finishing…'
                : 'Tap to speak'}
        </T>
        {file ? (
          <Button
            label={playing.playing ? 'Pause recording' : 'Play recording'}
            icon={playing.playing ? 'pause' : 'play'}
            kind="secondary"
            onPress={() => {
              if (playing.playing) player.pause();
              else {
                if (playing.didJustFinish || (playing.duration > 0 && playing.currentTime >= playing.duration - 0.1)) {
                  player.seekTo(0).catch(() => {});
                }
                player.play();
              }
            }}
            style={s.play}
          />
        ) : null}
        {Platform.OS === 'android' ? (
          <View style={s.offline}>
            <T v="foot" c={color.ink2}>
              Without internet:
            </T>
            <Pressable onPress={() => fetchLanguage('hi-IN')} hitSlop={8} accessibilityRole="button">
              <T v="footMedium" c={color.blue}>
                Download Hindi
              </T>
            </Pressable>
            <Pressable onPress={() => fetchLanguage('en-IN')} hitSlop={8} accessibilityRole="button">
              <T v="footMedium" c={color.blue}>
                English (India)
              </T>
            </Pressable>
          </View>
        ) : null}
        {download ? (
          <T v="foot" c={color.ink2} style={s.center}>
            {download}
          </T>
        ) : null}
        {about ? (
          <T v="micro" c={color.ink3} style={s.center} selectable>
            {about}
          </T>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  header: {
    height: 60,
    paddingHorizontal: SIDE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  options: { flexDirection: 'row', gap: 8, paddingHorizontal: SIDE },
  mixRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: SIDE, paddingTop: 14 },
  textArea: { paddingHorizontal: SIDE, paddingTop: 18, paddingBottom: 24, gap: 16 },
  spoken: { fontSize: 20, lineHeight: 30 },
  rawBox: { gap: 4, padding: 12, borderRadius: 12, backgroundColor: color.fill },
  problem: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 12, backgroundColor: color.redSoft },
  bottom: {
    paddingHorizontal: SIDE,
    paddingTop: 12,
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  micRow: { alignItems: 'center', justifyContent: 'center', height: 104 },
  micRing: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: color.yellowSoft,
  },
  mic: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: color.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micOn: { backgroundColor: color.red },
  center: { textAlign: 'center' },
  play: { alignSelf: 'center', height: 40, paddingHorizontal: 18 },
  offline: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 14, flexWrap: 'wrap' },
});
