import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { bump, tick } from '../lib/haptics';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';

/** What the note's blue + does: a reminder or alarm about the note, a link, or something attached. */
export type NotePlusChoice =
  | 'reminder'
  | 'alarm'
  | 'link'
  | 'camera'
  | 'photo'
  | 'photos'
  | 'scan'
  | 'file'
  | 'record'
  | 'dictate';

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

/** Attachments go in where the caret is. */
const ATTACH: Row[] = [
  { key: 'camera', label: 'Take a photo', sub: 'Then crop it', icon: 'camera-outline', iconColor: color.ink, bg: color.yellowSoft },
  { key: 'photo', label: 'Choose a photo', sub: 'From the gallery, then crop it', icon: 'image-outline', iconColor: color.ink, bg: color.yellowSoft },
  {
    key: 'photos',
    label: 'Choose several photos',
    sub: 'Added as they are, in the order picked',
    icon: 'image-multiple-outline',
    iconColor: color.ink,
    bg: color.yellowSoft,
  },
  { key: 'scan', label: 'Scan pages', sub: 'Becomes a PDF; its words are searchable', icon: 'scanner', iconColor: color.ink, bg: color.fill },
  { key: 'file', label: 'File or PDF', sub: 'From the phone or Drive', icon: 'paperclip', iconColor: color.ink, bg: color.fill },
  { key: 'record', label: 'Record a voice note', sub: 'Keeps going with the screen off', icon: 'microphone-outline', iconColor: color.ink, bg: color.fill },
  { key: 'dictate', label: 'Dictate', sub: 'Speak, and the words are typed here', icon: 'account-voice', iconColor: color.ink, bg: color.fill },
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
      accessibilityLabel="Add to this note: reminder, alarm, link, photo, scan, file or voice">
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
            <MenuRow key={r.key} row={r} onPick={() => {
              tick();
              onClose();
              onPick(r.key);
            }} />
          ))}
          <View style={s.divider} />
          <T v="footMedium" c={color.ink2} style={s.head}>
            Add at the caret
          </T>
          {ATTACH.map((r) => (
            <MenuRow key={r.key} row={r} onPick={() => {
              tick();
              onClose();
              onPick(r.key);
            }} />
          ))}
        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

function MenuRow({ row: r, onPick }: { row: Row; onPick: () => void }) {
  return (
    <Pressable
      onPress={onPick}
      style={({ pressed }) => [s.row, pressed && s.pressed]}
      accessibilityRole="menuitem"
      accessibilityLabel={`${r.label}. ${r.sub}`}>
      <View style={[s.icon, { backgroundColor: r.bg }]}>
        <Icon name={r.icon} size={20} c={r.iconColor} />
      </View>
      <View style={s.text}>
        <T v="body">{r.label}</T>
        <T v="foot" c={color.ink2} numberOfLines={1}>
          {r.sub}
        </T>
      </View>
    </Pressable>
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
