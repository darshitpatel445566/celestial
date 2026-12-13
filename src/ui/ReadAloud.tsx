import { usePathname } from 'expo-router';
import * as Speech from 'expo-speech';
import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { lineRange, pickVoice, piecesOf, RATES, rateLabel, type Piece } from '../lib/readAloud';
import { appStorage } from '../lib/storage';
import { useUi } from '../lib/store';
import { BAR_HEIGHT } from './BottomBar';
import { Icon } from './Icon';
import { T } from './Text';
import { color } from './theme';

const RATE_KEY = 'readAloud.rate';

function savedRate(): number {
  const n = Number(appStorage.getItem(RATE_KEY));
  return (RATES as readonly number[]).includes(n) ? n : 1;
}

/** What is being said: offsets into one of the lines that were sent to be read. */
export type ReadMark = { block: number; sentence: [number, number]; word?: [number, number] };

/** What to read: a note's lines from `start` (a place in the note), or any text (`noteId` null). */
export type ReadSource = { noteId: string | null; start: number; blocks: string[] };

type Session = { noteId: string | null; start: number; pieces: Piece[] };

type Reading = {
  session: Session | null;
  playing: boolean;
  rate: number;
  /** A screen that needs the bottom of the screen (a note while typing) hides the bar. */
  barHidden: boolean;
};

const useReading = create<Reading>()(() => ({ session: null, playing: false, rate: savedRate(), barHidden: false }));

export type ReadEvent =
  | { kind: 'mark'; noteId: string | null; start: number; mark: ReadMark }
  | { kind: 'end'; noteId: string | null };

const listeners = new Set<(e: ReadEvent) => void>();

/** Marks and endings as they happen (a note's page highlights the words being said). */
export function onReading(listener: (e: ReadEvent) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(e: ReadEvent) {
  for (const l of listeners) l(e);
}

// Every start, pause, speed change and stop gets a new number: callbacks from earlier speech are ignored.
let generation = 0;
/** The sentence being said, and where in it speaking started and the current word starts. */
let at = 0;
let startAt = 0;
let wordAt = 0;
/** The last sentence handed to the phone (the next one goes in as soon as one starts: no gaps). */
let queued = -1;
let lastMark: ReadMark | null = null;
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

/** What is being read now, for a note's page that opens while its words are being said. */
export function readingNow(): { noteId: string | null; start: number; mark: ReadMark | null } | null {
  const session = useReading.getState().session;
  return session ? { noteId: session.noteId, start: session.start, mark: lastMark } : null;
}

/** Reads aloud from the first line, a sentence at a time; replaces any reading in progress. */
export function readAloud(source: ReadSource) {
  const pieces = piecesOf(source.blocks);
  const before = useReading.getState().session;
  // The note that was being read lets go of its highlight (the same note has already moved on).
  if (before && before.noteId !== source.noteId) emit({ kind: 'end', noteId: before.noteId });
  if (!pieces.length) {
    stopReading();
    return;
  }
  lastMark = null;
  useReading.setState({ session: { noteId: source.noteId, start: source.start, pieces }, playing: true });
  void speakFrom(0, 0);
}

async function speakFrom(index: number, offset: number) {
  const mine = ++generation;
  await Promise.all([ensureVoices(), Speech.stop().catch(() => {})]);
  if (mine !== generation) return;
  at = index;
  startAt = offset;
  wordAt = offset;
  queued = index - 1;
  say(index, offset, mine);
}

function mark(piece: Piece, word: [number, number] | null) {
  const session = useReading.getState().session;
  if (!session) return;
  const m: ReadMark = {
    block: piece.block,
    sentence: lineRange(piece, 0, piece.text.length),
    ...(word ? { word: lineRange(piece, word[0], word[1]) } : {}),
  };
  lastMark = m;
  emit({ kind: 'mark', noteId: session.noteId, start: session.start, mark: m });
}

/** Hands one sentence (from `offset`) to the phone's speech. */
function say(index: number, offset: number, mine: number) {
  const session = useReading.getState().session;
  const piece = session?.pieces[index];
  if (!session || !piece) return;
  queued = index;
  const voice = piece.hindi ? voices?.hi : voices?.en;
  const last = index === session.pieces.length - 1;
  Speech.speak(piece.text.slice(offset), {
    rate: useReading.getState().rate,
    ...(voice ? { voice } : { language: piece.hindi ? 'hi' : 'en' }),
    onStart: () => {
      if (mine !== generation) return;
      at = index;
      startAt = offset;
      wordAt = offset;
      mark(piece, null);
      if (queued === index && !last) say(index + 1, 0, mine);
    },
    onBoundary: (e: { charIndex: number; charLength: number }) => {
      if (mine !== generation || at !== index) return;
      const from = offset + e.charIndex;
      wordAt = from;
      mark(piece, [from, from + Math.max(1, e.charLength)]);
    },
    onDone: () => {
      if (mine === generation && last) stopReading();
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
  if (!useReading.getState().session) return;
  useReading.setState({ playing: true });
  void speakFrom(at, startAt);
}

export function stopReading() {
  const session = useReading.getState().session;
  generation++;
  Speech.stop().catch(() => {});
  lastMark = null;
  useReading.setState({ session: null, playing: false });
  if (session) emit({ kind: 'end', noteId: session.noteId });
}

/** A new speed; while reading, the current word starts again at it. */
function setRate(rate: number) {
  appStorage.setItem(RATE_KEY, String(rate));
  useReading.setState({ rate });
  if (!useReading.getState().playing) return;
  startAt = wordAt;
  void speakFrom(at, wordAt);
}

/** Whether this note is the one being read (or anything, with no id). */
export function useIsReading(noteId?: string): boolean {
  return useReading((s) => !!s.session && (noteId === undefined || s.session.noteId === noteId));
}

/** A screen that needs the bottom of the screen for itself hides the bar meanwhile (e.g. a note while typing). */
export function hideReadingBar(hidden: boolean) {
  if (useReading.getState().barHidden !== hidden) useReading.setState({ barHidden: hidden });
}

function useKeyboardUp() {
  const [up, setUp] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const shown = Keyboard.addListener('keyboardDidShow', () => setUp(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setUp(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return up;
}

/** Pages with the bottom bar (Alarms, Tasks, Notes): the reading bar sits just above it. */
const hasTabs = (path: string) => path === '/' || path === '/tasks' || path === '/notes' || path.startsWith('/notes/');

/** The reading bar's height and the gap above it. */
const BAR = 52;
const GAP = 8;

function useBarShown() {
  const reading = useReading((s) => !!s.session && !s.barHidden);
  const path = usePathname();
  const keyboardUp = useKeyboardUp();
  return reading && !keyboardUp && path !== '/ring';
}

/** How far buttons at the bottom of a screen move up so the reading bar fits under them. */
export function useReadingBarSpace(): number {
  return useBarShown() ? BAR + GAP : 0;
}

/**
 * Over every screen (in the root layout) while something is being read: play or pause, the speed,
 * and stop. It sits at the bottom, just above the Alarms/Tasks/Notes bar, and keeps reading when
 * you leave the note.
 */
export function ReadAloudHost() {
  const playing = useReading((s) => s.playing);
  const rate = useReading((s) => s.rate);
  const shown = useBarShown();
  const insets = useSafeAreaInsets();
  const path = usePathname();
  if (!shown) return null;
  const bottom = insets.bottom + (hasTabs(path) ? BAR_HEIGHT : 0) + GAP;
  return (
    <View pointerEvents="box-none" style={[s.wrap, { bottom }]}>
      <Animated.View
        entering={FadeInDown.duration(200)}
        exiting={FadeOutDown.duration(160)}
        style={s.bar}
        accessibilityLabel={playing ? 'Reading aloud' : 'Reading paused'}>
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
        <View style={s.speeds} accessibilityRole="radiogroup" accessibilityLabel="Reading speed">
          {RATES.map((r) => {
            const on = r === rate;
            return (
              <Pressable
                key={r}
                onPress={() => {
                  if (on) return;
                  tick();
                  setRate(r);
                }}
                style={[s.speed, on && s.speedOn]}
                hitSlop={4}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`Speed ${rateLabel(r)}`}>
                <T v="subMedium" c={on ? color.ink : color.white} tabular>
                  {r}
                </T>
              </Pressable>
            );
          })}
        </View>
        <Pressable
          onPress={() => {
            tick();
            stopReading();
          }}
          style={s.close}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Stop reading">
          <Icon name="close" size={22} c={color.white} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  bar: {
    height: BAR,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 6,
    borderRadius: BAR / 2,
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
  speeds: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  speed: { minWidth: 42, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  speedOn: { backgroundColor: color.yellow },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
