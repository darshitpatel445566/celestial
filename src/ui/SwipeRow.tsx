import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureActiveEvent } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { tick } from '../lib/haptics';
import { Icon, type IconName } from './Icon';
import { T } from './Text';
import { color } from './theme';

/** Share of the row's width to drag before letting go does the action. */
const THRESHOLD = 0.35;

/** What a swipe in one direction does, and what shows underneath while dragging. */
export type SwipeAction = {
  label: string;
  icon: IconName;
  /** The colour underneath */
  bg: string;
  onAction: () => void;
  /** The row slides away before the action (delete); otherwise it glides back (move). */
  away?: boolean;
};

/**
 * A row that does something when swiped: `left` for a swipe to the left, `right` for a swipe to
 * the right. Let go before the line and it glides back; a quick flick counts too. Up-and-down
 * movement is left to the list, so scrolling still works.
 */
export function SwipeRow({
  children,
  left,
  right,
  enabled = true,
  onSwiping,
}: {
  children: ReactNode;
  left?: SwipeAction;
  right?: SwipeAction;
  enabled?: boolean;
  /** True from the moment the row starts moving until just after it is let go, so its tap can be ignored. */
  onSwiping?: (active: boolean) => void;
}) {
  const x = useSharedValue(0);
  const width = useSharedValue(1);
  const armed = useSharedValue(0);
  const latest = useRef({ left, right, onSwiping });
  useEffect(() => {
    latest.current = { left, right, onSwiping };
  });
  const doLeft = useCallback(() => latest.current.left?.onAction(), []);
  const doRight = useCallback(() => latest.current.right?.onAction(), []);
  const started = useCallback(() => latest.current.onSwiping?.(true), []);
  // The tap that ends a swipe arrives right after it; it is still ignored for a moment.
  const ended = useCallback(() => setTimeout(() => latest.current.onSwiping?.(false), 300), []);

  const onLayout = (e: LayoutChangeEvent) => width.set(Math.max(1, e.nativeEvent.layout.width));

  const canLeft = !!left;
  const canRight = !!right;
  const leftAway = !!left?.away;
  const rightAway = !!right?.away;

  const config = useMemo(
    () => ({
      enabled,
      // Only a sideways move starts it; a move up or down first belongs to the list.
      activeOffsetX: [canLeft ? -14 : -100000, canRight ? 14 : 100000] as [number, number],
      failOffsetY: [-12, 12] as [number, number],
      onActivate: () => {
        'worklet';
        scheduleOnRN(started);
      },
      onFinalize: () => {
        'worklet';
        scheduleOnRN(ended);
      },
      onUpdate: (e: PanGestureActiveEvent) => {
        'worklet';
        const v = Math.max(canLeft ? -100000 : 0, Math.min(canRight ? 100000 : 0, e.translationX));
        x.set(v);
        const past = Math.abs(v) > width.get() * THRESHOLD ? 1 : 0;
        if (past !== armed.get()) {
          armed.set(past);
          scheduleOnRN(tick);
        }
      },
      onDeactivate: (e: PanGestureActiveEvent & { canceled: boolean }) => {
        'worklet';
        const w = width.get();
        const v = x.get();
        const toLeft = v < 0 && (-v > w * THRESHOLD || (e.velocityX < -900 && -v > 48));
        const toRight = v > 0 && (v > w * THRESHOLD || (e.velocityX > 900 && v > 48));
        const back = () => {
          armed.set(0);
          x.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
        };
        if (e.canceled || (!toLeft && !toRight)) {
          back();
          return;
        }
        const away = toLeft ? leftAway : rightAway;
        const act = toLeft ? doLeft : doRight;
        if (away) {
          x.set(
            withTiming(toLeft ? -w : w, { duration: 170, easing: Easing.out(Easing.cubic) }, (finished) => {
              if (finished) scheduleOnRN(act);
            }),
          );
        } else {
          back();
          scheduleOnRN(act);
        }
      },
    }),
    [armed, canLeft, canRight, doLeft, doRight, enabled, ended, leftAway, rightAway, started, width, x],
  );
  const pan = usePanGesture(config);

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  // Each side's colour shows only while the row moves its way.
  const leftUnder = useAnimatedStyle(() => ({ opacity: x.get() < 0 ? 1 : 0 }));
  const rightUnder = useAnimatedStyle(() => ({ opacity: x.get() > 0 ? 1 : 0 }));
  // The sign grows a little once letting go would act.
  const leftSign = useAnimatedStyle(() => ({
    opacity: Math.min(1, -x.get() / 48),
    transform: [{ scale: withTiming(armed.get() && x.get() < 0 ? 1.12 : 1, { duration: 120 }) }],
  }));
  const rightSign = useAnimatedStyle(() => ({
    opacity: Math.min(1, x.get() / 48),
    transform: [{ scale: withTiming(armed.get() && x.get() > 0 ? 1.12 : 1, { duration: 120 }) }],
  }));

  return (
    <View onLayout={onLayout}>
      {left ? (
        <Animated.View style={[styles.under, styles.end, { backgroundColor: left.bg }, leftUnder]} pointerEvents="none">
          <Animated.View style={[styles.sign, leftSign]}>
            <Icon name={left.icon} size={22} c={color.white} />
            <T v="footMedium" c={color.white}>
              {left.label}
            </T>
          </Animated.View>
        </Animated.View>
      ) : null}
      {right ? (
        <Animated.View
          style={[styles.under, styles.start, { backgroundColor: right.bg }, rightUnder]}
          pointerEvents="none">
          <Animated.View style={[styles.sign, rightSign]}>
            <Icon name={right.icon} size={22} c={color.white} />
            <T v="footMedium" c={color.white}>
              {right.label}
            </T>
          </Animated.View>
        </Animated.View>
      ) : null}
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  under: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'center' },
  end: { alignItems: 'flex-end', paddingRight: 24 },
  start: { alignItems: 'flex-start', paddingLeft: 24 },
  sign: { alignItems: 'center', gap: 2 },
});
