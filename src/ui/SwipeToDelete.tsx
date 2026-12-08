import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureActiveEvent } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { tick } from '../lib/haptics';
import { Icon } from './Icon';
import { T } from './Text';
import { color } from './theme';

/** Share of the row's width to drag before letting go deletes it. */
const THRESHOLD = 0.35;

/**
 * Swipe the row to the left to delete it (red underneath). Let go before the line and it glides back.
 * A quick flick deletes too. Up-and-down movement is left to the list, so scrolling still works.
 */
export function SwipeToDelete({
  children,
  onDelete,
  onSwiping,
}: {
  children: ReactNode;
  onDelete: () => void;
  /** True from the moment the row starts moving until just after it is let go, so its tap can be ignored. */
  onSwiping?: (active: boolean) => void;
}) {
  const x = useSharedValue(0);
  const width = useSharedValue(1);
  const armed = useSharedValue(0);
  const latest = useRef({ onDelete, onSwiping });
  useEffect(() => {
    latest.current = { onDelete, onSwiping };
  });
  const remove = useCallback(() => latest.current.onDelete(), []);
  const started = useCallback(() => latest.current.onSwiping?.(true), []);
  // The tap that ends a swipe arrives right after it; it is still ignored for a moment.
  const ended = useCallback(() => setTimeout(() => latest.current.onSwiping?.(false), 300), []);

  const onLayout = (e: LayoutChangeEvent) => width.set(Math.max(1, e.nativeEvent.layout.width));

  const config = useMemo(
    () => ({
      // Only a move to the left starts it; a move up or down first belongs to the list.
      activeOffsetX: [-14, 100000] as [number, number],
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
        const v = Math.min(0, e.translationX);
        x.set(v);
        const past = -v > width.get() * THRESHOLD ? 1 : 0;
        if (past !== armed.get()) {
          armed.set(past);
          scheduleOnRN(tick);
        }
      },
      onDeactivate: (e: PanGestureActiveEvent & { canceled: boolean }) => {
        'worklet';
        const w = width.get();
        const flick = e.velocityX < -900 && -x.get() > 48;
        if (!e.canceled && (-x.get() > w * THRESHOLD || flick)) {
          x.set(
            withTiming(-w, { duration: 170, easing: Easing.out(Easing.cubic) }, (finished) => {
              if (finished) scheduleOnRN(remove);
            }),
          );
        } else {
          armed.set(0);
          x.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.cubic) }));
        }
      },
    }),
    [armed, ended, remove, started, width, x],
  );
  const pan = usePanGesture(config);

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  // The bin grows a little once letting go would delete.
  const binStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, -x.get() / 48),
    transform: [{ scale: withTiming(armed.get() ? 1.12 : 1, { duration: 120 }) }],
  }));

  return (
    <View onLayout={onLayout}>
      <View style={styles.under} pointerEvents="none">
        <Animated.View style={[styles.bin, binStyle]}>
          <Icon name="delete-outline" size={22} c={color.white} />
          <T v="footMedium" c={color.white}>
            Delete
          </T>
        </Animated.View>
      </View>
      <GestureDetector gesture={pan}>
        <Animated.View style={rowStyle}>{children}</Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  under: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: color.red,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingRight: 24,
  },
  bin: { alignItems: 'center', gap: 2 },
});
