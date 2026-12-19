import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { bump, tick } from '../lib/haptics';
import { MenuItem } from '../ui/AddMenu';
import { Icon, type IconName } from '../ui/Icon';
import { color } from '../ui/theme';

/** What the note's blue + does: a reminder or alarm about the note, a link, or something attached. */
export type NotePlusChoice =
  | 'reminder'
  | 'alarm'
  | 'link'
  | 'noteLink'
  | 'task'
  | 'template'
  | 'camera'
  | 'photo'
  | 'photos'
  | 'scan'
  | 'file'
  | 'record'
  | 'dictate';

type Row = { key: NotePlusChoice; label: string; icon: IconName; kind: 'note' | 'time'; say: string };

/**
 * Top to bottom; the most used sit lowest, nearest the thumb: Photo, then Voice note, then the
 * reminder and alarm about this note, then Link to a note. Thin lines part the groups; yellow is
 * what goes into the note, blue is a reminder or alarm about it.
 */
const GROUPS: Row[][] = [
  [
    { key: 'template', label: 'Template', icon: 'file-document-multiple-outline', kind: 'note', say: 'All of one, or a part, at the cursor' },
    { key: 'link', label: 'Web link', icon: 'link-variant', kind: 'note', say: 'Add a web address' },
    { key: 'file', label: 'File or PDF', icon: 'paperclip', kind: 'note', say: 'From the phone or Drive' },
    { key: 'scan', label: 'Scan', icon: 'scanner', kind: 'note', say: 'Pages become a searchable PDF' },
    { key: 'dictate', label: 'Dictate', icon: 'account-voice', kind: 'note', say: 'Your words typed as you speak' },
    { key: 'noteLink', label: 'Link', icon: 'file-link-outline', kind: 'note', say: 'A note, an alarm or a reminder: a link or a card' },
  ],
  [
    { key: 'reminder', label: 'Reminder', icon: 'bell-plus-outline', kind: 'time', say: 'About this note, linked to it' },
    { key: 'alarm', label: 'Alarm', icon: 'alarm-plus', kind: 'time', say: 'About this note, always rings' },
    { key: 'task', label: 'Task', icon: 'checkbox-marked-outline', kind: 'time', say: 'This paragraph, this whole note, or one of your tasks' },
  ],
  [
    { key: 'record', label: 'Voice note', icon: 'microphone-outline', kind: 'note', say: 'Keeps recording with the screen off' },
    // Tap: the gallery (one photo or several, in the order picked). The camera button: a new photo.
    { key: 'photos', label: 'Photo', icon: 'image-outline', kind: 'note', say: 'From the gallery, one or several' },
  ],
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
  const pick = (choice: NotePlusChoice) => {
    tick();
    onClose();
    onPick(choice);
  };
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
          {GROUPS.map((group, gi) => (
            <View key={gi} style={gi > 0 && s.group}>
              {group.map((r) => (
                <MenuItem
                  key={r.key}
                  label={r.label}
                  icon={r.icon}
                  kind={r.kind}
                  say={r.say}
                  onPress={() => pick(r.key)}
                  trailing={
                    r.key === 'photos' ? (
                      <Pressable
                        onPress={() => pick('camera')}
                        style={({ pressed }) => [s.camera, pressed && s.pressed]}
                        hitSlop={4}
                        accessibilityRole="button"
                        accessibilityLabel="Take a photo">
                        <Icon name="camera-outline" size={22} c={color.ink} />
                      </Pressable>
                    ) : undefined
                  }
                />
              ))}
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
  group: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, marginTop: 6, paddingTop: 6 },
  pressed: { backgroundColor: color.fill },
  camera: {
    width: 44,
    height: 44,
    marginRight: 10,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.yellowSoft,
  },
});
