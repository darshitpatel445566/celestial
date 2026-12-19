import { Pressable, StyleSheet, View } from 'react-native';

import { Sheet } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';

export type TaskFrom = 'paragraph' | 'note' | 'pick';

/**
 * A note's + → Task: this paragraph (where the cursor is, or the selected words) as a task, this
 * whole note as a task, or one of your tasks shown here as a card.
 */
export function TaskFromSheet({
  visible,
  words,
  noteName,
  onChoose,
  onClose,
}: {
  visible: boolean;
  /** The paragraph's (or selection's) words: '' when the cursor is in the title or an empty line */
  words: string;
  noteName: string;
  onChoose: (what: TaskFrom) => void;
  onClose: () => void;
}) {
  const rows: { key: TaskFrom; label: string; say: string; icon: IconName; off?: boolean }[] = [
    {
      key: 'paragraph',
      label: 'This paragraph',
      say: words || 'Put the cursor in a paragraph (or select some words) first',
      icon: 'text-short',
      off: !words,
    },
    { key: 'note', label: 'This whole note', say: noteName, icon: 'note-text-outline' },
    { key: 'pick', label: 'A task from Tasks', say: 'It shows here as a card you can tick', icon: 'checkbox-marked-outline' },
  ];
  return (
    <Sheet visible={visible} onClose={onClose} title="Task">
      {rows.map((r) => (
        <Pressable
          key={r.key}
          disabled={r.off}
          onPress={() => {
            onClose();
            onChoose(r.key);
          }}
          style={({ pressed }) => [s.row, pressed && s.pressed]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!r.off }}>
          <Icon name={r.icon} size={22} c={r.off ? color.ink3 : color.ink} />
          <View style={s.flex}>
            <T v="body" c={r.off ? color.ink3 : color.ink}>
              {r.label}
            </T>
            <T v="foot" c={color.ink2} numberOfLines={2}>
              {r.say}
            </T>
          </View>
        </Pressable>
      ))}
    </Sheet>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 60, paddingVertical: 8 },
  pressed: { backgroundColor: color.fill },
  flex: { flex: 1 },
});
