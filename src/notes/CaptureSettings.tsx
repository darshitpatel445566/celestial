import * as IntentLauncher from 'expo-intent-launcher';
import { useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';

import CelestialAssist from '../../modules/celestial-assist';
import { logProblem } from '../lib/problems';
import { Button } from '../ui/controls';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';

const isOn = () => {
  try {
    return !!CelestialAssist?.isAssistant();
  } catch {
    return false;
  }
};

/** Settings: hold the power button in any app for a quick note with its link (Celestial as the assistant). */
export function CaptureSettings() {
  const [on, setOn] = useState(isOn);
  // Back from the phone's settings: look again.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && setOn(isOn()));
    return () => sub.remove();
  }, []);
  if (Platform.OS !== 'android' || !CelestialAssist) return null;

  const open = async () => {
    try {
      await IntentLauncher.startActivityAsync('android.settings.VOICE_INPUT_SETTINGS');
    } catch {
      try {
        await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.MANAGE_DEFAULT_APPS_SETTINGS);
      } catch (e) {
        logProblem('Opening the assistant settings', e);
      }
    }
  };

  return (
    <>
      <T v="footMedium" c={color.ink2} style={s.section}>
        Capture from any app
      </T>
      <View style={s.row}>
        <View style={s.flex}>
          <T v="body">{on ? 'On: hold the power button' : 'Hold the power button for a quick note'}</T>
          <T v="foot" c={color.ink2}>
            {on
              ? 'In any app, the quick note opens with the link of what you’re watching or reading (Chrome, YouTube and others share it). Save, and you’re back where you were.'
              : 'Make Celestial the phone’s digital assistant: tap Set up, pick Celestial as “Digital assistant app” and turn on “Use screenshot”. Then search the phone’s Settings for “power button” and set holding it to the digital assistant.'}
          </T>
        </View>
        <Button label={on ? 'Settings' : 'Set up'} kind="secondary" onPress={() => void open()} />
      </View>
      {on ? (
        <T v="foot" c={color.ink2} style={s.pad}>
          While Celestial is the assistant, a few apps that use Android’s own speech service may not hear you; Gboard’s
          mic and Celestial’s dictation keep working.
        </T>
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  section: { paddingHorizontal: SIDE, paddingTop: 28, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: SIDE, paddingVertical: 10 },
  pad: { paddingHorizontal: SIDE, paddingBottom: 12 },
});
