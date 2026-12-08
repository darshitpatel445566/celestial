import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { tick } from '../lib/haptics';
import { Icon, type IconName } from '../ui/Icon';
import { color, SIDE } from '../ui/theme';

export type Tool = {
  key: string;
  icon: IconName;
  label: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
};

/** The same formatting buttons under both editors, so only the typing feel differs. */
export function Toolbar({ tools }: { tools: Tool[] }) {
  return (
    <View style={s.bar}>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.row}>
        {tools.map((t) => (
          <Pressable
            key={t.key}
            onPress={() => {
              tick();
              t.onPress();
            }}
            disabled={t.disabled}
            style={({ pressed }) => [s.btn, t.active && s.on, t.disabled && s.off, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: !!t.active, disabled: !!t.disabled }}>
            <Icon name={t.icon} size={22} c={t.active ? color.ink : color.ink2} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  bar: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, backgroundColor: color.bg },
  row: { paddingHorizontal: SIDE - 6, paddingVertical: 6, gap: 4 },
  btn: { width: 44, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: color.yellowSoft },
  off: { opacity: 0.35 },
  pressed: { backgroundColor: color.fill },
});
