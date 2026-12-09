import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { Icon, type IconName } from './Icon';
import { T } from './Text';
import { color, font } from './theme';

export type Tab<K extends string> = { key: K; label: string; icon: IconName; iconOn: IconName };

/** Height of the bar above the phone's own bottom inset. */
export const BAR_HEIGHT = 62;

/** Pages at the bottom of the screen: the open one sits on a soft yellow pill. */
export function BottomBar<K extends string>({
  tabs,
  value,
  onChange,
  onReselect,
}: {
  tabs: Tab<K>[];
  value: K;
  onChange: (key: K) => void;
  /** Tapping the tab that is already lit (e.g. Notes inside a folder goes back to Notes home) */
  onReselect?: (key: K) => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.bar, { paddingBottom: insets.bottom }]} accessibilityRole="tablist">
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <Pressable
            key={t.key}
            onPress={() => {
              if (on) {
                if (!onReselect) return;
                tick();
                onReselect(t.key);
                return;
              }
              tick();
              onChange(t.key);
            }}
            style={s.tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={t.label}>
            <View style={[s.pill, on && s.pillOn]}>
              <Icon name={on ? t.iconOn : t.icon} size={22} c={on ? color.ink : color.ink2} />
            </View>
            <T v="cap" c={on ? color.ink : color.ink2} style={on ? s.labelOn : undefined}>
              {t.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    backgroundColor: color.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  tab: { flex: 1, height: BAR_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 3 },
  pill: { width: 60, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: color.yellowSoft },
  labelOn: { fontFamily: font.semibold },
});
