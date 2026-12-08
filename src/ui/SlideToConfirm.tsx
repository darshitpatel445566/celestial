import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureActiveEvent } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { success } from '../lib/haptics';
import { Icon, type IconName } from './Icon';
import { T } from './Text';

const PAD = 5;

/**
 * "Slide to stop": drag the handle to the end. Let go early and it glides back to the start,
 * without bouncing, and it can never leave the bar.
 */
export function SlideToConfirm({
  label,
  onConfirm,
  knob,
  knobIcon = 'chevron-double-right',
  iconColor,
  track = 'rgba(255,255,255,0.14)',
  text = 'rgba(255,255,255,0.85)',
  height = 64,
  centerLabel,
}: {
  label: string;
  onConfirm: () => void;
  knob: string;
  knobIcon?: IconName;
  iconColor: string;
  track?: string;
  text?: string;
  /** Bar height; the round handle fills it */
  height?: number;
  /** Label in the middle of the whole bar rather than of the part right of the handle */
  centerLabel?: boolean;
}) {
  const knobSize = height - PAD * 2;
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);
  const max = useSharedValue(1);
  const done = useSharedValue(0);
  const latest = useRef(onConfirm);
  useEffect(() => {
    latest.current = onConfirm;
  });
  const confirm = useCallback(() => {
    success();
    latest.current();
  }, []);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setWidth(w);
    max.set(Math.max(1, w - knobSize - PAD * 2));
  };

  const config = useMemo(
    () => ({
      activeOffsetX: [-4, 4] as [number, number],
      onUpdate: (e: PanGestureActiveEvent) => {
        'worklet';
        if (done.get()) return;
        x.set(Math.min(Math.max(0, e.translationX), max.get()));
      },
      onDeactivate: () => {
        'worklet';
        if (done.get()) return;
        if (x.get() > max.get() * 0.82) {
          done.set(1);
          x.set(withTiming(max.get(), { duration: 120 }));
          scheduleOnRN(confirm);
        } else {
          // Glide back; a timing curve (not a spring) so it never overshoots past the start.
          x.set(withTiming(0, { duration: 240, easing: Easing.out(Easing.cubic) }));
        }
      },
    }),
    [confirm, done, max, x],
  );
  const pan = usePanGesture(config);

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: Math.min(Math.max(x.get(), 0), max.get()) }],
  }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - (x.get() / max.get()) * 1.6) }));

  return (
    <View
      style={[styles.track, { height, borderRadius: height / 2, backgroundColor: track }]}
      onLayout={onLayout}
      accessibilityRole="adjustable"
      accessibilityLabel={label}>
      <Animated.View
        style={[styles.labelWrap, { left: centerLabel ? PAD * 2 : knobSize + PAD * 2 }, labelStyle]}
        pointerEvents="none">
        <T v="headline" c={text}>
          {label}
        </T>
      </Animated.View>
      {width ? (
        <GestureDetector gesture={pan}>
          <Animated.View
            style={[
              styles.knob,
              { width: knobSize, height: knobSize, borderRadius: knobSize / 2, backgroundColor: knob },
              knobStyle,
            ]}>
            <Icon name={knobIcon} size={Math.round(knobSize * 0.36)} c={iconColor} />
          </Animated.View>
        </GestureDetector>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { justifyContent: 'center' },
  labelWrap: { position: 'absolute', right: PAD * 2, alignItems: 'center' },
  knob: {
    position: 'absolute',
    left: PAD,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
