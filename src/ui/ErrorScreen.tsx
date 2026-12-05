import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';

import { getRingState, snooze, stopRinging } from '../lib/engine';
import { logProblem, problemReport } from '../lib/problems';
import { Icon } from './Icon';
import { T } from './Text';
import { color, SIDE } from './theme';

/**
 * Shown instead of a screen that crashed. If an alarm is ringing, stopping it comes first:
 * a broken screen must never leave you unable to silence an alarm.
 */
export function ErrorScreen({ error, retry }: { error: Error; retry: () => Promise<void> | void }) {
  const [ringing, setRinging] = useState(() => !!getRingState()?.ringing);

  useEffect(() => {
    logProblem('A screen stopped working', error);
  }, [error]);

  const stop = () => {
    stopRinging();
    setRinging(false);
  };
  const doSnooze = () => {
    snooze();
    setRinging(false);
  };
  const share = () => {
    Share.share({ message: problemReport(), title: 'Celestial problem report' }).catch(() => {});
  };

  return (
    <ScrollView style={s.root} contentContainerStyle={s.content}>
      <Icon name="alert-circle-outline" size={44} c={color.red} />
      <T v="title" style={s.title}>
        Something went wrong
      </T>
      <T v="sub" c={color.ink2} style={s.center}>
        This screen stopped working. Your alarms are still set.
      </T>
      <T v="foot" c={color.ink2} selectable style={s.message} numberOfLines={6}>
        {error?.message || String(error)}
      </T>

      {ringing ? (
        <View style={s.group}>
          <Big label="Stop alarm" icon="alarm-off" onPress={stop} primary />
          <Big label="Snooze" icon="sleep" onPress={doSnooze} />
        </View>
      ) : null}

      <View style={s.group}>
        <Big label="Try again" icon="refresh" onPress={() => void retry()} primary={!ringing} />
        <Big label="Send error report" icon="share-variant-outline" onPress={share} />
      </View>
      <T v="foot" c={color.ink2} style={s.center}>
        The report goes wherever you choose, for example to yourself on WhatsApp, so you can paste it to Claude.
      </T>
    </ScrollView>
  );
}

function Big({
  label,
  icon,
  onPress,
  primary,
}: {
  label: string;
  icon: 'alarm-off' | 'sleep' | 'refresh' | 'share-variant-outline';
  onPress: () => void;
  primary?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [s.big, primary ? s.bigPrimary : s.bigSecondary, pressed && s.pressed]}>
      <Icon name={icon} size={22} c={color.ink} />
      <T v="headline">{label}</T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  content: { paddingHorizontal: SIDE, paddingTop: 72, paddingBottom: 48, alignItems: 'center', gap: 12 },
  title: { textAlign: 'center', marginTop: 4 },
  center: { textAlign: 'center' },
  message: {
    alignSelf: 'stretch',
    backgroundColor: color.fill,
    borderRadius: 12,
    padding: 12,
    marginTop: 4,
  },
  group: { alignSelf: 'stretch', gap: 10, marginTop: 8 },
  big: {
    height: 56,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  bigPrimary: { backgroundColor: color.yellow },
  bigSecondary: { backgroundColor: color.fill },
  pressed: { opacity: 0.7 },
});
