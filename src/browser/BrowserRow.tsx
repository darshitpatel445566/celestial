import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureActiveEvent } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { tick } from '../lib/haptics';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import { TabsCount } from './TabSwitcher';

/** The row's height, and the gap under it (above the tabs at the bottom, or the screen's edge). */
export const ROW = 52;
export const ROW_GAP = 12;

/** A round white button of the row (‹ back, the tabs). */
function Round({ onPress, label, children }: { onPress: () => void; label: string; children: ReactNode }) {
  return (
    <Pressable
      onPress={() => {
        tick();
        onPress();
      }}
      style={({ pressed }) => [s.round, pressed && s.pressed]}
      accessibilityRole="button"
      accessibilityLabel={label}>
      {children}
    </Pressable>
  );
}

const TabsButton = ({ count, onPress }: { count: number; onPress: () => void }) => (
  <Round onPress={onPress} label={`${count} ${count === 1 ? 'tab' : 'tabs'}: show them all`}>
    <TabsCount count={count} />
  </Round>
);

/** The start page's row, floating above the tabs at the bottom: the address box and the tabs button. */
export function StartRow({
  bottom,
  count,
  onType,
  onTabs,
}: {
  bottom: number;
  count: number;
  onType: () => void;
  onTabs: () => void;
}) {
  return (
    <View style={[s.row, { bottom }]} pointerEvents="box-none">
      <Pressable
        onPress={() => {
          tick();
          onType();
        }}
        style={({ pressed }) => [s.pill, s.pillStart, pressed && s.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Search or type an address">
        <Icon name="magnify" size={21} c={color.ink2} />
        <T v="callout" c={color.ink2} numberOfLines={1} style={s.flex}>
          Search or type an address
        </T>
      </Pressable>
      <TabsButton count={count} onPress={onTabs} />
    </View>
  );
}

/**
 * A page's row, as in Safari: ‹ back, the site (⋯ for the page's menu, ⟳ to reload, tap the name to
 * type another address; swipe it sideways for the next or previous tab), and the tabs button.
 */
export function PageRow({
  bottom,
  host,
  secure,
  progress,
  backLabel,
  count,
  onBack,
  onMenu,
  onType,
  onReload,
  onTabs,
  onSwipe,
}: {
  bottom: number;
  host: string;
  secure: boolean;
  progress: number;
  backLabel: string;
  count: number;
  onBack: () => void;
  onMenu: () => void;
  onType: () => void;
  onReload: () => void;
  onTabs: () => void;
  /** 1: the tab opened after this one (swiped left), -1: the one before */
  onSwipe: (dir: 1 | -1) => void;
}) {
  const x = useSharedValue(0);
  const swipeRef = useRef(onSwipe);
  useEffect(() => {
    swipeRef.current = onSwipe;
  });
  const swipe = useCallback((dir: 1 | -1) => swipeRef.current(dir), []);
  const config = useMemo(
    () => ({
      activeOffsetX: [-14, 14] as [number, number],
      failOffsetY: [-12, 12] as [number, number],
      onUpdate: (e: PanGestureActiveEvent) => {
        'worklet';
        // Follows the finger, a little stiffly.
        x.set(e.translationX * 0.45);
      },
      onDeactivate: (e: PanGestureActiveEvent & { canceled: boolean }) => {
        'worklet';
        const dx = Math.abs(e.translationX) > 8 ? e.translationX : e.velocityX;
        if (!e.canceled && (Math.abs(e.translationX) > 70 || Math.abs(e.velocityX) > 700))
          scheduleOnRN(swipe, dx < 0 ? 1 : -1);
        x.set(withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) }));
      },
    }),
    [swipe, x],
  );
  const pan = usePanGesture(config);
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  return (
    <View style={[s.row, { bottom }]} pointerEvents="box-none">
      <Round onPress={onBack} label={backLabel}>
        <Icon name="chevron-left" size={30} c={color.ink} />
      </Round>
      <GestureDetector gesture={pan}>
        <Animated.View style={[s.pill, slide]}>
          <Pressable
            onPress={() => {
              tick();
              onMenu();
            }}
            style={s.inner}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="This page: forward, bookmark, save to a note, share, find and more">
            <Icon name="dots-horizontal" size={24} c={color.ink} />
          </Pressable>
          <Pressable
            onPress={onType}
            style={s.site}
            accessibilityRole="button"
            accessibilityLabel={`${host}. Tap to type another address`}
            accessibilityHint="Swipe sideways for the next or previous tab">
            {secure ? <Icon name="lock" size={13} c={color.ink2} /> : null}
            <T v="subMedium" numberOfLines={1} style={s.host}>
              {host}
            </T>
          </Pressable>
          <Pressable
            onPress={() => {
              tick();
              onReload();
            }}
            style={s.inner}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel="Reload">
            <Icon name="refresh" size={22} c={color.ink} />
          </Pressable>
          {progress > 0 && progress < 1 ? (
            <View style={s.track} pointerEvents="none">
              <View style={[s.progress, { width: `${Math.round(progress * 100)}%` }]} />
            </View>
          ) : null}
        </Animated.View>
      </GestureDetector>
      <TabsButton count={count} onPress={onTabs} />
    </View>
  );
}

/** While reading, all that stays: the site's name. Tap it for the bars again. */
export function ReadingChip({
  bottom,
  host,
  secure,
  onPress,
}: {
  bottom: number;
  host: string;
  secure: boolean;
  onPress: () => void;
}) {
  return (
    <View style={[s.chipWrap, { bottom }]} pointerEvents="box-none">
      <Pressable
        onPress={onPress}
        style={s.chip}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`${host}: show the bar`}>
        {secure ? <Icon name="lock" size={12} c={color.ink2} /> : null}
        <T v="footMedium" numberOfLines={1} style={s.host}>
          {host}
        </T>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  row: { position: 'absolute', left: 16, right: 16, height: ROW, flexDirection: 'row', alignItems: 'center', gap: 8 },
  // White with an edge and a shadow, like the quick-note bar on Notes.
  round: {
    width: ROW,
    height: ROW,
    borderRadius: ROW / 2,
    backgroundColor: color.bg,
    borderWidth: 1,
    borderColor: color.line,
    elevation: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flex: 1,
    minWidth: 0,
    height: ROW,
    borderRadius: ROW / 2,
    backgroundColor: color.bg,
    borderWidth: 1,
    borderColor: color.line,
    elevation: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pillStart: { gap: 10, paddingHorizontal: 18 },
  pressed: { backgroundColor: color.fillStrong },
  inner: { width: 44, height: ROW - 2, alignItems: 'center', justifyContent: 'center' },
  site: {
    flex: 1,
    minWidth: 0,
    height: ROW - 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  host: { flexShrink: 1 },
  track: { position: 'absolute', left: 22, right: 22, bottom: 4, height: 2 },
  progress: { height: 2, borderRadius: 1, backgroundColor: color.blue },
  chipWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  chip: {
    maxWidth: 260,
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 16,
    borderRadius: 17,
    backgroundColor: color.fill,
    elevation: 2,
  },
});
