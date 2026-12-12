import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { bump, tick } from '../lib/haptics';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';

/** What the note's blue + can do now; attachments are listed greyed until they work. */
export type NotePlusChoice = 'reminder' | 'alarm' | 'link';

type Row = { key: NotePlusChoice; label: string; sub: string; icon: IconName; iconColor: string; bg: string };

const ROWS: Row[] = [
  {
    key: 'reminder',
    label: 'Reminder about this note',
    sub: 'Linked to this note',
    icon: 'bell-plus-outline',
    iconColor: color.blue,
    bg: color.blueSoft,
  },
  {
    key: 'alarm',
    label: 'Alarm about this note',
    sub: 'Always rings, even on silent',
    icon: 'alarm-plus',
    iconColor: color.ink,
    bg: color.fill,
  },
  {
    key: 'link',
    label: 'Link',
    sub: 'Add a web address',
    icon: 'link-variant',
    iconColor: color.ink,
    bg: color.fill,
  },
];

const COMING: { label: string; icon: IconName }[] = [
  { label: 'Photo or video', icon: 'image-outline' },
  { label: 'Scan a page', icon: 'scanner' },
  { label: 'File or PDF', icon: 'file-pdf-box' },
  { label: 'Voice note', icon: 'microphone-outline' },
];

/**
 * The note's own + (blue, so it is never mistaken for the yellow + that makes new things):
 * a reminder or alarm about this note, a link, and attachments once they arrive.
 */
export function NotePlusButton({ onPress, style }: { onPress: () => void; style?: ViewStyle }) {
  return (
    <Pressable
      onPress={() => {
        bump();
        onPress();
      }}
      style={({ pressed }) => [s.plus, style, pressed && s.plusPressed]}
      accessibilityRole="button"
      accessibilityLabel="Add to this note: reminder, alarm, link">
      <Icon name="plus" size={26} c={color.white} />
    </Pressable>
  );
}

/** The card of choices above the blue + (bottom: distance of its bottom edge from the screen's). */
export function NotePlusMenu({
  visible,
  bottom,
  onPick,
  onClose,
}: {
  visible: boolean;
  bottom: number;
  onPick: (choice: NotePlusChoice) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(100)} style={StyleSheet.absoluteFill}>
        <Pressable style={[StyleSheet.absoluteFill, s.dim]} onPress={onClose} accessibilityLabel="Close menu" />
      </Animated.View>
      <Animated.View
        entering={FadeIn.duration(140)}
        style={[s.card, { bottom, maxHeight: height - bottom - insets.top - 16 }]}
        accessibilityRole="menu">
        <ScrollView bounces={false}>
          <T v="footMedium" c={color.ink2} style={s.head}>
            For this note
          </T>
          {ROWS.map((r) => (
            <Pressable
              key={r.key}
              onPress={() => {
                tick();
                onClose();
                onPick(r.key);
              }}
              style={({ pressed }) => [s.row, pressed && s.pressed]}
              accessibilityRole="menuitem">
              <View style={[s.icon, { backgroundColor: r.bg }]}>
                <Icon name={r.icon} size={20} c={r.iconColor} />
              </View>
              <View style={s.text}>
                <T v="body">{r.label}</T>
                <T v="foot" c={color.ink2}>
                  {r.sub}
                </T>
              </View>
            </Pressable>
          ))}
          <View style={s.divider} />
          {COMING.map((c) => (
            <View
              key={c.label}
              style={[s.row, s.coming]}
              accessible
              accessibilityRole="menuitem"
              accessibilityState={{ disabled: true }}
              accessibilityLabel={`${c.label}, coming soon`}>
              <View style={[s.icon, { backgroundColor: color.fill }]}>
                <Icon name={c.icon} size={20} c={color.ink2} />
              </View>
              <View style={s.text}>
                <T v="body" c={color.ink2}>
                  {c.label}
                </T>
                <T v="foot" c={color.ink3}>
                  Coming soon
                </T>
              </View>
            </View>
          ))}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const s = StyleSheet.create({
  plus: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: color.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusPressed: { backgroundColor: '#2F6AE0' },
  dim: { backgroundColor: 'rgba(29,27,58,0.18)' },
  card: {
    position: 'absolute',
    right: 16,
    width: 300,
    backgroundColor: color.bg,
    borderRadius: 16,
    paddingVertical: 6,
    elevation: 8,
    shadowColor: color.ink,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
  },
  head: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 9, paddingHorizontal: 16 },
  pressed: { backgroundColor: color.fill },
  coming: { opacity: 0.6 },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginVertical: 4 },
});
