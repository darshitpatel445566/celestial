import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { noteCardColor, tint } from '../notes/colors';
import { noteName } from '../notes/links';
import { noteTasks } from '../notes/noteTasks';
import { Checkbox } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';

export type CardNoteRow = { id: string; title: string; html: string; text: string; color: string };

/**
 * A note as a card: tinted in its colour, its name, its first three open tasks to tick, "+ N more"
 * (or its first words, or "All done"). The Tasks page's cards, and the notes linked to an alarm or
 * reminder in its editor: the same card.
 */
export function NoteTaskCard({
  note,
  onOpen,
  onLongPress,
  onTick,
  onRemove,
  locked,
  hint,
  style,
}: {
  note: CardNoteRow;
  onOpen?: () => void;
  onLongPress?: () => void;
  onTick?: (index: number, text: string) => void;
  /** A small × (unlink) */
  onRemove?: () => void;
  /** Open behind this screen: shown, but changed only there */
  locked?: boolean;
  hint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const all = noteTasks(note.html);
  const open = all.filter((t) => !t.checked);
  const c = noteCardColor(note.id, note.color);
  const name = noteName({ title: note.title ?? '', text: note.text ?? '' });
  return (
    <Pressable
      onPress={locked ? undefined : onOpen}
      onLongPress={locked ? undefined : onLongPress}
      disabled={locked}
      style={({ pressed }) => [s.card, { backgroundColor: tint(c, 0.14), borderColor: tint(c, 0.3) }, pressed && s.pressed, style]}
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityHint={locked ? undefined : hint}>
      <View style={s.head}>
        <T v="subMedium" numberOfLines={2} style={s.flex}>
          {name}
        </T>
        {onRemove && !locked ? (
          <Pressable onPress={onRemove} hitSlop={12} style={s.remove} accessibilityRole="button" accessibilityLabel={`Unlink ${name}`}>
            <Icon name="close" size={18} c={color.ink2} />
          </Pressable>
        ) : null}
      </View>
      {open.slice(0, 3).map((t) => (
        <View key={t.index} style={s.item}>
          <Checkbox checked={false} onPress={locked || !onTick ? undefined : () => onTick(t.index, t.text)} size={20} />
          <T v="foot" numberOfLines={2} style={s.flex}>
            {t.text || ' '}
          </T>
        </View>
      ))}
      {open.length > 3 ? (
        <T v="cap" c={color.ink2}>
          + {open.length - 3} more
        </T>
      ) : null}
      {all.length === 0 ? (
        <T v="foot" c={color.ink2} numberOfLines={3}>
          {note.text}
        </T>
      ) : open.length === 0 ? (
        <T v="foot" c={color.ink2}>
          All done
        </T>
      ) : null}
      {locked ? (
        <T v="cap" c={color.ink2}>
          Open behind this screen: change it there
        </T>
      ) : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.bg, padding: 12, gap: 6 },
  pressed: { opacity: 0.6 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  remove: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', marginTop: -4, marginRight: -6 },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  flex: { flex: 1 },
});
