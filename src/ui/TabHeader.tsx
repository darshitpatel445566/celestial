import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { tick } from '../lib/haptics';
import { Icon } from './Icon';
import { T } from './Text';
import { color, SIDE } from './theme';

/**
 * The top of every tab (Alarms, Tasks, Notes): the page's name, then its own buttons if it has
 * any, and Settings in the same place on all of them.
 */
export function TabHeader({ title, actions, leading }: { title: string; actions?: ReactNode; leading?: ReactNode }) {
  return (
    <View style={[s.header, leading ? s.withLeading : null]}>
      {leading}
      <T v="title" numberOfLines={1} style={s.title} accessibilityRole="header">
        {title}
      </T>
      <View style={s.actions}>
        {actions}
        <Pressable
          onPress={() => {
            tick();
            router.push('/setup');
          }}
          hitSlop={6}
          style={({ pressed }) => [s.iconBtn, pressed && s.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Settings">
          <Icon name="cog-outline" size={24} c={color.ink2} />
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  header: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: SIDE,
    paddingRight: 8,
  },
  withLeading: { paddingLeft: 6, gap: 2 },
  title: { flex: 1 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: color.fill },
});
