import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureActiveEvent } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { tick } from '../lib/haptics';
import { BAR_SLIDE } from '../ui/BottomBar';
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

const CHIP_H = 34;
/** The site's name in the small link, against its size in the bar (13 against 15). */
const CHIP_TEXT = 13 / 15;

/**
 * A page's bar, as in Safari: ‹ back, the site (⋯ for the page's menu, ⟳ to reload, tap the name to
 * type another address; swipe it sideways for the next or previous tab), and the tabs button. While
 * reading it shrinks into a small link with the site's name: ‹ and the tabs fade away, the bar
 * narrows and sinks to the bottom with the name in it (as the tabs at the bottom slide away). Tap
 * the link for all of it again.
 */
export function PageBar({
  reading,
  rowBottom,
  chipBottom,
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
  onShow,
}: {
  reading: boolean;
  /** Where the bar sits, and where the small link sits while reading (from the screen's bottom) */
  rowBottom: number;
  chipBottom: number;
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
  /** The small link tapped: the bars come back */
  onShow: () => void;
}) {
  const { width } = useWindowDimensions();
  const pillW = width - 32 - ROW * 2 - 16;
  const [labelW, setLabelW] = useState(0);
  const chipW = Math.min(pillW, Math.max(96, Math.round(labelW * CHIP_TEXT) + 32));
  const drop = rowBottom - chipBottom;

  // 0: the whole bar, 1: the small link.
  const p = useSharedValue(reading ? 1 : 0);
  useEffect(() => {
    p.set(withTiming(reading ? 1 : 0, { duration: BAR_SLIDE, easing: Easing.inOut(Easing.cubic) }));
  }, [reading, p]);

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
        // Follows the finger, a little stiffly (not while it is the small link).
        if (p.get() < 0.01) x.set(e.translationX * 0.45);
      },
      onDeactivate: (e: PanGestureActiveEvent & { canceled: boolean }) => {
        'worklet';
        const dx = Math.abs(e.translationX) > 8 ? e.translationX : e.velocityX;
        const far = Math.abs(e.translationX) > 70 || Math.abs(e.velocityX) > 700;
        if (p.get() < 0.01 && !e.canceled && far) scheduleOnRN(swipe, dx < 0 ? 1 : -1);
        x.set(withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) }));
      },
    }),
    [p, swipe, x]
  );
  const pan = usePanGesture(config);

  const sides = useAnimatedStyle(() => {
    const t = p.get();
    return {
      opacity: interpolate(t, [0, 0.55], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateY: t * drop }, { scale: interpolate(t, [0, 1], [1, 0.6]) }],
    };
  });
  const shell = useAnimatedStyle(() => {
    const t = p.get();
    const w = interpolate(t, [0, 1], [pillW, chipW]);
    const h = interpolate(t, [0, 1], [ROW, CHIP_H]);
    return {
      width: w,
      height: h,
      borderRadius: h / 2,
      left: (width - w) / 2,
      bottom: interpolate(t, [0, 1], [rowBottom, chipBottom]),
      backgroundColor: interpolateColor(t, [0, 1], [color.bg, color.fill]),
      transform: [{ translateX: x.get() }],
    };
  });
  const tools = useAnimatedStyle(() => ({ opacity: interpolate(p.get(), [0, 0.4], [1, 0], Extrapolation.CLAMP) }));
  const label = useAnimatedStyle(() => ({ transform: [{ scale: interpolate(p.get(), [0, 1], [1, CHIP_TEXT]) }] }));

  return (
    <>
      <Animated.View style={[s.side, { left: 16, bottom: rowBottom }, sides]} pointerEvents={reading ? 'none' : 'box-none'}>
        <Round onPress={onBack} label={backLabel}>
          <Icon name="chevron-left" size={30} c={color.ink} />
        </Round>
      </Animated.View>
      <Animated.View style={[s.side, { right: 16, bottom: rowBottom }, sides]} pointerEvents={reading ? 'none' : 'box-none'}>
        <TabsButton count={count} onPress={onTabs} />
      </Animated.View>
      <GestureDetector gesture={pan}>
        <Animated.View style={[s.shell, shell]}>
          <Pressable
            onPress={() => {
              tick();
              if (reading) onShow();
              else onType();
            }}
            style={s.labelBox}
            accessibilityRole="button"
            accessibilityLabel={reading ? `${host}: show the bars` : `${host}. Tap to type another address`}
            accessibilityHint={reading ? undefined : 'Swipe sideways for the next or previous tab'}>
            <Animated.View
              style={[s.label, { maxWidth: pillW - 100 }, label]}
              onLayout={(e) => setLabelW(Math.round(e.nativeEvent.layout.width))}>
              {secure ? <Icon name="lock" size={13} c={color.ink2} /> : null}
              <T v="subMedium" numberOfLines={1} style={s.host}>
                {host}
              </T>
            </Animated.View>
          </Pressable>
          <Animated.View style={[s.tool, s.toolLeft, tools]} pointerEvents={reading ? 'none' : 'auto'}>
            <Pressable
              onPress={() => {
                tick();
                onMenu();
              }}
              style={s.toolBtn}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="This page: forward, bookmark, save to a note, share, find and more">
              <Icon name="dots-horizontal" size={24} c={color.ink} />
            </Pressable>
          </Animated.View>
          <Animated.View style={[s.tool, s.toolRight, tools]} pointerEvents={reading ? 'none' : 'auto'}>
            <Pressable
              onPress={() => {
                tick();
                onReload();
              }}
              style={s.toolBtn}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel="Reload">
              <Icon name="refresh" size={22} c={color.ink} />
            </Pressable>
          </Animated.View>
          {progress > 0 && progress < 1 ? (
            <Animated.View style={[s.track, tools]} pointerEvents="none">
              <View style={[s.progress, { width: `${Math.round(progress * 100)}%` }]} />
            </Animated.View>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </>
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
  side: { position: 'absolute', width: ROW, height: ROW },
  // One shape that is the bar and then the small link: it narrows, lowers and turns grey.
  shell: { position: 'absolute', borderWidth: 1, borderColor: color.line, elevation: 3, overflow: 'hidden' },
  labelBox: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  label: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  host: { flexShrink: 1 },
  tool: { position: 'absolute', top: 0, bottom: 0, width: 44 },
  toolLeft: { left: 0 },
  toolRight: { right: 0 },
  toolBtn: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  track: { position: 'absolute', left: 22, right: 22, bottom: 4, height: 2 },
  progress: { height: 2, borderRadius: 1, backgroundColor: color.blue },
});
