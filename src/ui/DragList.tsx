import { useMemo, type ReactNode } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { tick } from '../lib/haptics';

type Shared = {
  heights: SharedValue<number[]>;
  /** The row being dragged (-1: none) and where it would land */
  active: SharedValue<number>;
  target: SharedValue<number>;
  dy: SharedValue<number>;
};

function Row({ index, shared, onMove, children }: { index: number; shared: Shared; onMove: (from: number, to: number) => void; children: ReactNode }) {
  const { heights, active, target, dy } = shared;
  const pan = Gesture.Pan()
    .activateAfterLongPress(350)
    .onStart(() => {
      active.set(index);
      target.set(index);
      dy.set(0);
      runOnJS(tick)();
    })
    .onUpdate((e) => {
      dy.set(e.translationY);
      const h = heights.get();
      let t = index;
      let y = e.translationY;
      if (y > 0) {
        while (t < h.length - 1 && y > (h[t + 1] ?? 0) / 2) {
          y -= h[t + 1] ?? 0;
          t++;
        }
      } else {
        while (t > 0 && -y > (h[t - 1] ?? 0) / 2) {
          y += h[t - 1] ?? 0;
          t--;
        }
      }
      target.set(t);
    })
    .onFinalize(() => {
      const from = active.get();
      const to = target.get();
      active.set(-1);
      target.set(-1);
      dy.set(0);
      if (from >= 0 && to >= 0 && from !== to) runOnJS(onMove)(from, to);
    });
  const style = useAnimatedStyle(() => {
    const a = active.get();
    if (a === index) return { transform: [{ translateY: dy.get() }], zIndex: 10, opacity: 0.92 };
    if (a < 0) return { transform: [{ translateY: 0 }], zIndex: 0, opacity: 1 };
    const t = target.get();
    const h = heights.get()[a] ?? 0;
    const shift = a < index && index <= t ? -h : t <= index && index < a ? h : 0;
    return { transform: [{ translateY: withTiming(shift, { duration: 140 }) }], zIndex: 0, opacity: 1 };
  });
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={style}
        onLayout={(e) => {
          const next = heights.get().slice();
          next[index] = e.nativeEvent.layout.height;
          heights.set(next);
        }}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

/** A list whose rows can be held and dragged up or down; `onMove` gets where one went. */
export function DragList<T>({ items, keyOf, render, onMove }: { items: T[]; keyOf: (t: T) => string; render: (t: T) => ReactNode; onMove: (from: number, to: number) => void }) {
  const heights = useSharedValue<number[]>([]);
  const active = useSharedValue(-1);
  const target = useSharedValue(-1);
  const dy = useSharedValue(0);
  const shared = useMemo<Shared>(() => ({ heights, active, target, dy }), [heights, active, target, dy]);
  return (
    <View>
      {items.map((t, i) => (
        <Row key={keyOf(t)} index={i} shared={shared} onMove={onMove}>
          {render(t)}
        </Row>
      ))}
    </View>
  );
}

/** The list after moving the row at `from` to `to`. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice();
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it);
  return next;
}
