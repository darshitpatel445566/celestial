/**
 * Recording a voice note into a note: a card at the bottom with the time, a level that moves with
 * the voice, Pause, Done and Discard. It keeps recording with the screen off (a notification
 * shows meanwhile). Back means Done, so a recording is never lost by accident.
 */
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type RecordingOptions,
} from 'expo-audio';
import { File } from 'expo-file-system';
import { useState } from 'react';
import { Alert, Linking, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { bump, tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { clock } from './AttachmentUi';

/** Speech in mono AAC at 64 kbit/s: about half a megabyte a minute. */
const VOICE: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 64000,
  isMeteringEnabled: true,
};

type Phase = 'starting' | 'recording' | 'paused' | 'saving' | 'denied' | 'failed';

/** How tall each bar of the level goes, middle tallest. */
const SHAPE = [0.3, 0.45, 0.6, 0.5, 0.75, 0.9, 0.7, 1, 0.8, 1, 0.7, 0.9, 0.75, 0.5, 0.6, 0.45, 0.3];

/** Shown while recording; mount it to start (it records as soon as it is on screen). */
export function RecordSheet({ onSave, onDiscard }: { onSave: (uri: string, ms: number) => void; onDiscard: () => void }) {
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder(VOICE);
  const state = useAudioRecorderState(recorder, 100);
  const [phase, setPhase] = useState<Phase>('starting');
  const [problem, setProblem] = useState('');
  // While saving, the recorder's own count drops to 0: the time stays as it was.
  const [finalMs, setFinalMs] = useState(0);
  const ms = phase === 'saving' ? finalMs : state.durationMillis;
  // The level moves with the voice (metering is in dB: about -60 quiet, 0 loud).
  const level = phase === 'recording' ? Math.min(1, Math.max(0, ((state.metering ?? -160) + 55) / 50)) : 0;

  const start = async () => {
    setPhase('starting');
    setProblem('');
    try {
      const p = await requestRecordingPermissionsAsync();
      if (!p.granted) {
        setPhase('denied');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, allowsBackgroundRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      bump();
      setPhase('recording');
    } catch (e) {
      logProblem('Recording a voice note', e);
      setProblem(e instanceof Error ? e.message : String(e));
      setPhase('failed');
    }
  };

  const stopRecorder = async () => {
    try {
      await recorder.stop();
    } finally {
      setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false }).catch(() => {});
    }
  };

  const done = async () => {
    if (phase === 'saving') return;
    if (phase !== 'recording' && phase !== 'paused') {
      onDiscard();
      return;
    }
    tick();
    const took = state.durationMillis;
    setFinalMs(took);
    setPhase('saving');
    try {
      await stopRecorder();
      const uri = recorder.uri;
      if (!uri || took < 300) {
        onDiscard();
        return;
      }
      onSave(uri, took);
    } catch (e) {
      logProblem('Finishing a voice note', e);
      setProblem(e instanceof Error ? e.message : String(e));
      setPhase('failed');
    }
  };

  const discard = () => {
    const drop = async () => {
      try {
        if (phase === 'recording' || phase === 'paused') await stopRecorder();
        const uri = recorder.uri;
        if (uri) {
          const f = new File(uri);
          if (f.exists) f.delete();
        }
      } catch (e) {
        logProblem('Discarding a voice note', e);
      }
      onDiscard();
    };
    if (state.durationMillis < 3000 || (phase !== 'recording' && phase !== 'paused')) {
      void drop();
      return;
    }
    Alert.alert('Discard this recording?', `${clock(state.durationMillis)} recorded.`, [
      { text: 'Keep recording', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => void drop() },
    ]);
  };

  const pause = () => {
    tick();
    if (phase === 'recording') {
      recorder.pause();
      setPhase('paused');
    } else if (phase === 'paused') {
      recorder.record();
      setPhase('recording');
    }
  };

  const live = phase === 'recording' || phase === 'paused' || phase === 'saving';
  return (
    <Modal visible transparent animationType="fade" onRequestClose={done} onShow={start} statusBarTranslucent>
      <View style={s.backdrop} />
      <View style={[s.card, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
        <View style={s.top}>
          <View style={[s.dot, phase === 'recording' ? s.dotOn : null]} />
          <T v="headline">
            {phase === 'paused' ? 'Paused' : phase === 'saving' ? 'Saving…' : live ? 'Recording' : 'Voice note'}
          </T>
        </View>
        {phase === 'denied' ? (
          <View style={s.message}>
            <T v="sub" c={color.ink2}>
              Celestial needs the microphone to record. Allow it in the phone’s settings for Celestial.
            </T>
            <Pressable onPress={() => Linking.openSettings()} style={s.link} accessibilityRole="button">
              <T v="subMedium">Open settings</T>
            </Pressable>
          </View>
        ) : phase === 'failed' ? (
          <View style={s.message}>
            <T v="sub" c={color.red}>
              {`The recording didn’t work: ${problem}`}
            </T>
            <Pressable onPress={start} style={s.link} accessibilityRole="button">
              <T v="subMedium">Try again</T>
            </Pressable>
          </View>
        ) : (
          <>
            <T v="display" tabular style={s.time} accessibilityLabel={`${clock(ms)} recorded`}>
              {clock(ms)}
            </T>
            <View style={s.levels} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {SHAPE.map((k, i) => (
                <View key={i} style={[s.level, { height: 4 + level * k * 36, opacity: phase === 'paused' ? 0.35 : 1 }]} />
              ))}
            </View>
            <T v="foot" c={color.ink2} style={s.hint}>
              Keeps recording with the screen off.
            </T>
          </>
        )}
        <View style={s.buttons}>
          <Pressable onPress={discard} style={s.side} hitSlop={8} accessibilityRole="button" accessibilityLabel="Discard">
            <View style={s.sideDot}>
              <Icon name="delete-outline" size={26} c={color.ink2} />
            </View>
            <T v="cap" c={color.ink2}>
              Discard
            </T>
          </Pressable>
          <Pressable
            onPress={pause}
            disabled={phase !== 'recording' && phase !== 'paused'}
            style={({ pressed }) => [s.big, pressed && s.pressed, !live && s.off]}
            accessibilityRole="button"
            accessibilityLabel={phase === 'paused' ? 'Go on recording' : 'Pause'}>
            <Icon name={phase === 'paused' ? 'microphone' : 'pause'} size={34} c={color.white} />
          </Pressable>
          <Pressable onPress={done} style={s.side} hitSlop={8} accessibilityRole="button" accessibilityLabel="Done, add to the note">
            <View style={s.doneDot}>
              <Icon name="check" size={24} c={color.ink} />
            </View>
            <T v="cap" c={color.ink2}>
              Done
            </T>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(23,22,58,0.32)' },
  card: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: color.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 18,
    paddingHorizontal: SIDE,
    alignItems: 'center',
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: color.ink3 },
  dotOn: { backgroundColor: color.red },
  time: { marginTop: 8 },
  levels: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, marginTop: 4 },
  level: { width: 5, borderRadius: 3, backgroundColor: color.ink },
  hint: { marginTop: 8 },
  message: { alignSelf: 'stretch', gap: 8, marginVertical: 18 },
  link: { alignSelf: 'flex-start', paddingVertical: 6 },
  buttons: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 18,
    paddingHorizontal: 12,
  },
  side: { width: 72, alignItems: 'center', gap: 4 },
  big: { width: 72, height: 72, borderRadius: 36, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.8 },
  off: { opacity: 0.3 },
  sideDot: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  doneDot: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.yellow, alignItems: 'center', justifyContent: 'center' },
});
