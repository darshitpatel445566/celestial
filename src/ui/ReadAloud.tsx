import * as Speech from 'expo-speech';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { chunksOf, nextRate, pickVoice, RATES, rateLabel, type Chunk } from '../lib/readAloud';
import { appStorage } from '../lib/storage';
import { useUi } from '../lib/store';
import { Icon } from './Icon';
import { T } from './Text';
import { color } from './theme';

const RATE_KEY = 'readAloud.rate';

function savedRate(): number {
  const n = Number(appStorage.getItem(RATE_KEY));
  return (RATES as readonly number[]).includes(n) ? n : 1;
}

type Reading = {
  chunks: Chunk[] | null;
  /** The piece being read */
  index: number;
  playing: boolean;
  rate: number;
};

const useReading = create<Reading>()(() => ({ chunks: null, index: 0, playing: false, rate: savedRate() }));

// Every start, pause and stop gets a new number, so callbacks from earlier speech are ignored.
let generation = 0;
/** Where in the current piece speaking starts (resuming starts at the word it stopped on). */
let startAt = 0;
/** Where in the current piece the word being spoken starts. */
let wordAt = 0;
let voices: { en?: string; hi?: string } | null = null;
let voicesLoading: Promise<void> | null = null;
let waitedForVoices = false;

/**
 * Finds the phone's Indian English and Hindi voices. Waits for them once, briefly; if the phone is
 * slow to list them, reading starts with its default voices and switches when the list arrives.
 */
async function ensureVoices() {
  if (voices || waitedForVoices) return;
  voicesLoading ??= Speech.getAvailableVoicesAsync()
    .then((all) => {
      voices = { en: pickVoice(all, 'en-IN'), hi: pickVoice(all, 'hi-IN') };
    })
    .catch(() => {
      voices = {};
    });
  await Promise.race([voicesLoading, new Promise<void>((resolve) => setTimeout(resolve, 1500))]);
  waitedForVoices = true;
}

/** Reads the text aloud from the start, one line at a time; replaces any reading in progress. */
export function readAloud(text: string) {
  const chunks = chunksOf(text);
  if (!chunks.length) return;
  generation++;
  Speech.stop().catch(() => {});
  startAt = 0;
  useReading.setState({ chunks, index: 0, playing: true });
  void speakCurrent();
}

async function speakCurrent() {
  const { chunks, index, rate } = useReading.getState();
  if (!chunks) return;
  const chunk = chunks[index];
  if (!chunk) {
    stopReading();
    return;
  }
  const mine = ++generation;
  await ensureVoices();
  if (mine !== generation) return;
  const from = startAt;
  wordAt = from;
  const voice = chunk.hindi ? voices?.hi : voices?.en;
  Speech.speak(chunk.text.slice(from), {
    rate,
    ...(voice ? { voice } : { language: chunk.hindi ? 'hi' : 'en' }),
    onBoundary: (e: { charIndex: number }) => {
      if (mine === generation) wordAt = from + e.charIndex;
    },
    onDone: () => {
      if (mine !== generation) return;
      startAt = 0;
      useReading.setState({ index: index + 1 });
      void speakCurrent();
    },
    onError: (e: Error) => {
      if (mine !== generation) return;
      logProblem('Reading aloud', e);
      stopReading();
      useUi.getState().showToast('Couldn’t read aloud on this phone', undefined, 'volume-off');
    },
  });
}

export function pauseReading() {
  generation++;
  Speech.stop().catch(() => {});
  startAt = wordAt;
  useReading.setState({ playing: false });
}

export function resumeReading() {
  useReading.setState({ playing: true });
  void speakCurrent();
}

export function stopReading() {
  generation++;
  Speech.stop().catch(() => {});
  startAt = 0;
  useReading.setState({ chunks: null, index: 0, playing: false });
}

/** The next speed; while reading, the current word starts again at the new speed. */
function changeRate() {
  const rate = nextRate(useReading.getState().rate);
  appStorage.setItem(RATE_KEY, String(rate));
  useReading.setState({ rate });
  if (!useReading.getState().playing) return;
  generation++;
  startAt = wordAt;
  Speech.stop()
    .catch(() => {})
    .finally(() => {
      if (useReading.getState().playing) void speakCurrent();
    });
}

/**
 * Over every screen (in the root layout) while something is being read: play or pause, how far
 * along, the speed (tap to change), and stop. It keeps reading when you leave the note.
 */
export function ReadAloudHost() {
  const chunks = useReading((s) => s.chunks);
  const index = useReading((s) => s.index);
  const playing = useReading((s) => s.playing);
  const rate = useReading((s) => s.rate);
  const insets = useSafeAreaInsets();
  if (!chunks) return null;
  return (
    <View pointerEvents="box-none" style={[s.wrap, { top: insets.top + 64 }]}>
      <Animated.View entering={FadeInUp.duration(200)} exiting={FadeOutUp.duration(160)} style={s.pill}>
        <Pressable
          onPress={() => {
            tick();
            if (playing) pauseReading();
            else resumeReading();
          }}
          style={s.round}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause reading' : 'Go on reading'}>
          <Icon name={playing ? 'pause' : 'play'} size={22} c={color.ink} />
        </Pressable>
        <View style={s.label}>
          <T v="subMedium" c={color.white} numberOfLines={1}>
            {playing ? 'Reading aloud' : 'Paused'}
          </T>
          <T v="cap" c={color.ink3} numberOfLines={1}>
            Line {Math.min(index + 1, chunks.length)} of {chunks.length}
          </T>
        </View>
        <Pressable
          onPress={() => {
            tick();
            changeRate();
          }}
          style={s.speed}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Speed ${rateLabel(rate)}. Change speed`}>
          <T v="subMedium" c={color.yellow} tabular>
            {rateLabel(rate)}
          </T>
        </Pressable>
        <Pressable
          onPress={stopReading}
          style={s.close}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Stop reading">
          <Icon name="close" size={20} c={color.white} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 6,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: 28,
    backgroundColor: color.ink,
    shadowColor: color.ink,
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { minWidth: 104 },
  speed: { minWidth: 52, height: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  close: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
});
