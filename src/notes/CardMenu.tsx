import { Pressable, StyleSheet } from 'react-native';

import { Sheet } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import type { LinkCardAttrs } from './editor/protocol';

/** A card's ⋯ in a note, or a paragraph's Task mark (mark: true). done: the task's state, for tasks. */
export type CardAt = { kind: LinkCardAttrs['kind']; ref: string; label: string; pos: number; mark?: boolean; done?: boolean };

export type CardAct = 'open' | 'link' | 'remove' | 'done';

/**
 * What can be done with a card in a note: open it, show a note's card as a link in the line again,
 * tick a task (or untick it), or take the card (or a paragraph's Task mark) out.
 */
export function CardMenu({ card, onAct, onClose }: { card: CardAt | null; onAct: (act: CardAct, card: CardAt) => void; onClose: () => void }) {
  const kind = card?.kind;
  const word = kind === 'note' ? 'note' : kind === 'alarm' ? 'alarm' : kind === 'task' ? 'task' : 'reminder';
  const rows: { key: CardAct; label: string; icon: IconName; danger?: boolean }[] = [
    ...(kind === 'task'
      ? [card?.done ? { key: 'done' as const, label: 'Mark not done', icon: 'checkbox-blank-outline' as const } : { key: 'done' as const, label: 'Mark done', icon: 'checkbox-marked-outline' as const }]
      : []),
    { key: 'open', label: `Open the ${word}`, icon: 'open-in-new' },
    ...(kind === 'note' ? [{ key: 'link' as const, label: 'Show as link', icon: 'link-variant' as const }] : []),
    card?.mark
      ? { key: 'remove', label: 'Take the Task mark off (the task stays)', icon: 'close-circle-outline', danger: true }
      : { key: 'remove', label: kind === 'task' ? 'Remove the card (the task stays)' : 'Remove the card', icon: 'trash-can-outline', danger: true },
  ];
  return (
    <Sheet visible={!!card} onClose={onClose} title={card?.label || undefined}>
      {rows.map((r) => (
        <Pressable
          key={r.key}
          onPress={() => {
            if (!card) return;
            onClose();
            onAct(r.key, card);
          }}
          style={({ pressed }) => [s.row, pressed && s.pressed]}
          accessibilityRole="button">
          <Icon name={r.icon} size={22} c={r.danger ? color.red : color.ink} />
          <T v="body" c={r.danger ? color.red : color.ink} style={s.flex}>
            {r.label}
          </T>
        </Pressable>
      ))}
    </Sheet>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52 },
  pressed: { backgroundColor: color.fill },
  flex: { flex: 1 },
});
