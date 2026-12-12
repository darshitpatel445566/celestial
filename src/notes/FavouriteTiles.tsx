import type { HostInstance } from 'react-native';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { bump } from '../lib/haptics';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { folderTint } from './rows';
import type { Folder } from './sql';

/** The folder's colour, very light, behind its tile. */
function wash(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const mix = (c: number) => Math.round(c + (255 - c) * 0.88);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

/**
 * Favourite folders as big tiles on Notes home, two to a row: the folder's colour, its name and how
 * many notes it holds (with the folders inside it). Tap opens it; hold opens its options.
 */
export function FavouriteTiles({
  folders,
  counts,
  onOpen,
  onHold,
  tileRef,
}: {
  folders: Folder[];
  counts: Record<string, number>;
  onOpen: (f: Folder) => void;
  onHold: (f: Folder) => void;
  tileRef: (id: string) => (node: HostInstance | null) => void;
}) {
  const { width } = useWindowDimensions();
  // Two to a row.
  const tileW = Math.floor((width - SIDE * 2 - GAP) / 2);
  return (
    <View style={s.grid}>
      {folders.map((f) => {
        const tint = folderTint(f);
        const n = counts[f.id] ?? 0;
        return (
          <Pressable
            key={f.id}
            ref={tileRef(f.id)}
            onPress={() => onOpen(f)}
            onLongPress={() => {
              bump();
              onHold(f);
            }}
            style={({ pressed }) => [s.tile, { width: tileW, backgroundColor: wash(tint) }, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`${f.name}, ${n} ${n === 1 ? 'note' : 'notes'}`}
            accessibilityActions={[{ name: 'longpress', label: 'Folder options' }]}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === 'longpress') onHold(f);
            }}>
            <Icon name="folder" size={26} c={tint} />
            <View style={s.words}>
              <T v="headline" numberOfLines={2}>
                {f.name}
              </T>
              <T v="foot" c={color.ink2}>
                {n} {n === 1 ? 'note' : 'notes'}
              </T>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const GAP = 10;

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: SIDE, paddingTop: 4 },
  tile: {
    minHeight: 96,
    borderRadius: 16,
    padding: 14,
    justifyContent: 'space-between',
    gap: 10,
  },
  words: { gap: 1 },
  pressed: { opacity: 0.75 },
});
