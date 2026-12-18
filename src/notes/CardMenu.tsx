import { Pressable, StyleSheet } from 'react-native';

import { Sheet } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import type { LinkCardAttrs } from './editor/protocol';

export type CardAt = { kind: LinkCardAttrs['kind']; ref: string; label: string; pos: number };

type Act = 'open' | 'link' | 'remove';

/** A card's ⋯ in a note: open it, show a note's card as a link in the line again, or take the card out. */
export function CardMenu({ card, onAct, onClose }: { card: CardAt | null; onAct: (act: Act, card: CardAt) => void; onClose: () => void }) {
  const word = card?.kind === 'note' ? 'note' : card?.kind === 'alarm' ? 'alarm' : 'reminder';
  const rows: { key: Act; label: string; icon: IconName; danger?: boolean }[] = [
    { key: 'open', label: `Open the ${word}`, icon: 'open-in-new' },
    ...(card?.kind === 'note' ? [{ key: 'link' as const, label: 'Show as link', icon: 'link-variant' as const }] : []),
    { key: 'remove', label: 'Remove the card', icon: 'trash-can-outline', danger: true },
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
          <T v="body" c={r.danger ? color.red : color.ink}>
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
});
