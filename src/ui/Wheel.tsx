import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type AccessibilityActionEvent,
  type StyleProp,
  type TextInputInstance,
  type ViewStyle,
} from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  type NativeGesture,
  type PanGestureActiveEvent,
  type PanGestureEvent,
} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { detent, tick } from '../lib/haptics';
import { T } from './Text';
import { color, font } from './theme';
import { activeSlot, maxDigits, splitDigits, typedValues, type TypeSlot } from './wheelTyping';

/**
 * The page's own scroll gesture (the editor's), when a wheel sits inside a scrolling page: a finger on
 * a wheel then always turns the wheel and never scrolls the page.
 */
export const PageScrollGesture = createContext<NativeGesture | null>(null);

/** A wheel group that takes typing: a tap on its band starts it, turning a wheel ends it. */
type Typing = {
  start: () => void;
  stop: () => void;
  /** The typed number the next digit goes to (its wheel's `slot`), -1 when none */
  active: number;
};
const TypingContext = createContext<Typing | null>(null);

// ---- physics ----
// Momentum fades like the iPhone's: speed drops by this factor every millisecond, so a harder flick
// travels further and also keeps turning for longer.
const DECAY = 0.9975;
const LAMBDA = 1 - DECAY;
/** Slower than this (px per ms) at release: just settle on the nearest row. */
const MIN_FLING = 0.08;
const SETTLE_MS = 200;
/** Rows rendered on each side of the centre; more than can scroll by before React catches up. */
const SPARE_ROWS = 5;

function mod(a: number, n: number) {
  'worklet';
  return ((a % n) + n) % n;
}

type RowProps = {
  index: number;
  y: SharedValue<number>;
  label: string;
  rowHeight: number;
  pad: number;
  fontSize: number;
  align: 'left' | 'center' | 'right';
};

/** One row: fades, shrinks and tilts away from the centre line, like the side of a drum. */
const WheelRow = memo(function WheelRow({ index, y, label, rowHeight, pad, fontSize, align }: RowProps) {
  const style = useAnimatedStyle(() => {
    const off = index * rowHeight - y.get();
    const d = off / rowHeight;
    const ad = Math.min(Math.abs(d), 3);
    const tilt = -Math.max(-70, Math.min(70, d * 21));
    return {
      opacity: Math.max(0.12, 1 - ad * 0.33),
      transform: [{ translateY: pad + off }, { perspective: 500 }, { rotateX: `${tilt}deg` }, { scale: 1 - ad * 0.06 }],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.row,
        { height: rowHeight, alignItems: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center' },
        style,
      ]}>
      <T v="body" tabular style={{ fontSize, lineHeight: rowHeight, fontFamily: font.regular }}>
        {label}
      </T>
    </Animated.View>
  );
});

export type WheelProps<V> = {
  values: readonly V[];
  value: V;
  /** `steps` is how many rows the wheel moved (negative = up), e.g. to flip AM/PM when the hour passes 12. */
  onChange: (v: V, steps: number) => void;
  format?: (v: V) => string;
  /** Endless, like the iPhone hour and minute wheels */
  loop?: boolean;
  width?: number;
  align?: 'left' | 'center' | 'right';
  /** Tapping the value on the centre line (e.g. to close the wheel) */
  onConfirm?: () => void;
  rows?: number;
  rowHeight?: number;
  fontSize?: number;
  label?: string;
  /** In a group that takes typing: which of its typed numbers this wheel shows (0 = typed first) */
  slot?: number;
};

/**
 * iPhone-style wheel with its own physics (no list snapping, which drifts on Android): a flick keeps
 * it spinning and friction slows it, landing exactly on a row; a click is felt for every row that
 * passes the centre line. Touching a spinning wheel stops it. Tapping another row turns it to the
 * centre; tapping the centre row calls onConfirm.
 */
export function Wheel<V>({
  values,
  value,
  onChange,
  format,
  loop = false,
  width,
  align = 'center',
  onConfirm,
  rows = 5,
  rowHeight = 40,
  fontSize = 21,
  label,
  slot,
}: WheelProps<V>) {
  const n = values.length;
  const pad = (rowHeight * (rows - 1)) / 2;
  const maxY = Math.max(0, n - 1) * rowHeight;
  const pageScroll = useContext(PageScrollGesture);
  const typing = useContext(TypingContext);

  const [initial] = useState(() => Math.max(0, values.indexOf(value)));
  // The row index on the centre line (endless wheels count past the end, so a full turn is visible).
  const centered = useRef(initial);
  const [anchor, setAnchor] = useState(initial);
  const y = useSharedValue(initial * rowHeight);
  const anchorSV = useSharedValue(initial);
  // 1 while the wheel turns by itself (value changed elsewhere): no clicks then.
  const quiet = useSharedValue(0);
  // 1 from the moment a finger touches until the wheel has come to rest.
  const busy = useSharedValue(0);
  const spinning = useSharedValue(0);
  const stopped = useSharedValue(0);
  const activated = useSharedValue(0);
  const startY = useSharedValue(0);
  const downY = useSharedValue(0);
  const downAt = useSharedValue(0);

  const latest = useRef({ value, values, onChange, onConfirm, typing });
  useEffect(() => {
    latest.current = { value, values, onChange, onConfirm, typing };
  });

  const click = useCallback(() => detent(), []);
  // A tap on the centre line: in a group that takes typing, the number keyboard; else onConfirm.
  const confirm = useCallback(() => {
    const { typing: t, onConfirm: done } = latest.current;
    if (t) t.start();
    else done?.();
  }, []);
  // Turning a wheel ends typing (the keyboard goes).
  const stopTyping = useCallback(() => latest.current.typing?.stop(), []);

  /** The wheel came to rest on row `idx`: report the value. */
  const commit = useCallback((idx: number) => {
    const { values: vals, value: cur, onChange: change } = latest.current;
    const steps = idx - centered.current;
    centered.current = idx;
    const v = vals[mod(idx, vals.length)];
    // A full turn lands on the same value but still counts (12 hours later on the hour wheel).
    if (v !== cur || steps !== 0) change(v, steps);
  }, []);

  // Keep enough rows rendered around the centre, and click once per row passing it.
  useAnimatedReaction(
    () => Math.round(y.get() / rowHeight),
    (row, prev) => {
      if (prev === null || row === prev) return;
      if (!quiet.get()) scheduleOnRN(click);
      if (Math.abs(row - anchorSV.get()) >= 3) {
        anchorSV.set(row);
        scheduleOnRN(setAnchor, row);
      }
    },
    [rowHeight],
  );

  const gestureConfig = useMemo(() => {
    const clampRow = (idx: number) => {
      'worklet';
      return loop ? idx : Math.min(Math.max(idx, 0), n - 1);
    };
    const finishAt = (target: number) => {
      'worklet';
      return (finished?: boolean) => {
        'worklet';
        spinning.set(0);
        if (finished) {
          busy.set(0);
          scheduleOnRN(commit, Math.round(target / rowHeight));
        }
      };
    };
    const settle = () => {
      'worklet';
      const target = clampRow(Math.round(y.get() / rowHeight)) * rowHeight;
      spinning.set(1);
      y.set(withTiming(target, { duration: SETTLE_MS, easing: Easing.out(Easing.cubic) }, finishAt(target)));
    };
    const fling = (velocity: number) => {
      'worklet';
      const y0 = y.get();
      const v0 = velocity / 1000;
      if (!loop && (y0 < 0 || y0 > maxY)) {
        settle();
        return;
      }
      if (Math.abs(v0) < MIN_FLING) {
        settle();
        return;
      }
      // Where friction alone would stop it, moved to the nearest row; then glide there.
      const target = clampRow(Math.round((y0 + v0 / LAMBDA) / rowHeight)) * rowHeight;
      const dist = target - y0;
      if (dist === 0 || Math.sign(dist) !== Math.sign(v0)) {
        settle();
        return;
      }
      // Exponential slow-down that starts at the finger's speed and fades out within ~2 px of the row.
      const k = Math.max(2.5, Math.log(Math.abs(dist) / 2));
      const norm = 1 - Math.exp(-k);
      const duration = Math.min(2800, Math.max(220, (Math.abs(dist) * k) / norm / Math.abs(v0)));
      const coast = (p: number) => {
        'worklet';
        return (1 - Math.exp(-k * p)) / norm;
      };
      spinning.set(1);
      y.set(withTiming(target, { duration, easing: coast }, finishAt(target)));
    };
    return {
      activeOffsetY: [-3, 3] as [number, number],
      failOffsetX: [-24, 24] as [number, number],
      block: pageScroll ?? undefined,
      onBegin: (e: PanGestureEvent) => {
        'worklet';
        busy.set(1);
        quiet.set(0);
        activated.set(0);
        downY.set(e.y);
        downAt.set(Date.now());
        if (spinning.get()) {
          // Touching a spinning wheel stops it where it is.
          cancelAnimation(y);
          spinning.set(0);
          stopped.set(1);
        } else {
          stopped.set(0);
        }
      },
      onActivate: () => {
        'worklet';
        activated.set(1);
        startY.set(y.get());
        scheduleOnRN(stopTyping);
      },
      onUpdate: (e: PanGestureActiveEvent) => {
        'worklet';
        let next = startY.get() - e.translationY;
        if (!loop) {
          // Past the first or last value it gives way, like a rubber band.
          if (next < 0) next = next * 0.35;
          else if (next > maxY) next = maxY + (next - maxY) * 0.35;
        }
        y.set(next);
      },
      onDeactivate: (e: PanGestureActiveEvent & { canceled: boolean }) => {
        'worklet';
        if (e.canceled) settle();
        else fling(-e.velocityY);
      },
      onFinalize: () => {
        'worklet';
        if (activated.get()) return;
        if (stopped.get()) {
          settle();
          return;
        }
        if (Date.now() - downAt.get() > 600) {
          busy.set(0);
          return;
        }
        // A tap: rows counted from the centre line.
        const rel = Math.round((downY.get() - pad - rowHeight / 2) / rowHeight);
        if (rel === 0) {
          busy.set(0);
          scheduleOnRN(confirm);
          return;
        }
        const target = clampRow(Math.round(y.get() / rowHeight) + rel) * rowHeight;
        spinning.set(1);
        y.set(
          withTiming(
            target,
            { duration: 140 + Math.min(4, Math.abs(rel)) * 50, easing: Easing.out(Easing.cubic) },
            finishAt(target),
          ),
        );
      },
    };
  }, [
    activated,
    busy,
    commit,
    confirm,
    downAt,
    downY,
    loop,
    maxY,
    n,
    pad,
    pageScroll,
    quiet,
    rowHeight,
    spinning,
    startY,
    stopTyping,
    stopped,
    y,
  ]);
  const pan = usePanGesture(gestureConfig);

  // Follow the value when it changes elsewhere (shortest way round on endless wheels).
  useEffect(() => {
    const cur = centered.current;
    if (values[mod(cur, n)] === value) return;
    // The person is turning it right now: their result wins.
    if (busy.get()) return;
    const want = Math.max(0, values.indexOf(value));
    let delta = want - mod(cur, n);
    if (loop) {
      if (delta > n / 2) delta -= n;
      if (delta < -n / 2) delta += n;
    }
    const target = loop ? cur + delta : Math.min(Math.max(cur + delta, 0), n - 1);
    centered.current = target;
    quiet.set(1);
    y.set(withTiming(target * rowHeight, { duration: 280, easing: Easing.out(Easing.cubic) }));
  }, [value, values, n, loop, rowHeight, quiet, y, busy]);

  /** Screen readers: swipe up or down to step one row. */
  const onAccessibilityAction = (e: AccessibilityActionEvent) => {
    const delta = e.nativeEvent.actionName === 'increment' ? 1 : e.nativeEvent.actionName === 'decrement' ? -1 : 0;
    if (!delta) return;
    const next = loop ? centered.current + delta : Math.min(Math.max(centered.current + delta, 0), n - 1);
    if (next === centered.current) return;
    quiet.set(0);
    y.set(withTiming(next * rowHeight, { duration: 160 }));
    commit(next);
  };

  const fmt = (i: number) => {
    const v = values[mod(i, n)];
    return format ? format(v) : String(v);
  };
  const half = Math.ceil(rows / 2) + SPARE_ROWS;
  const slots: ReactNode[] = [];
  if (n > 0) {
    for (let i = anchor - half; i <= anchor + half; i++) {
      if (!loop && (i < 0 || i >= n)) continue;
      slots.push(
        <WheelRow
          key={i}
          index={i}
          y={y}
          label={fmt(i)}
          rowHeight={rowHeight}
          pad={pad}
          fontSize={fontSize}
          align={align}
        />,
      );
    }
  }

  return (
    <GestureDetector gesture={pan}>
      <View
        style={[styles.wheel, { height: rows * rowHeight }, width ? { width } : styles.flex]}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: format ? format(value) : String(value) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={onAccessibilityAction}>
        {slots}
        {typing && slot !== undefined && typing.active === slot ? (
          // Where the next typed digit goes: a line under this wheel's number.
          <View pointerEvents="none" style={[styles.caret, { top: pad + rowHeight - 7 }]} />
        ) : null}
      </View>
    </GestureDetector>
  );
}

/** A fixed word on the centre line beside a wheel, e.g. "min" or "rounds". */
export function WheelLabel({
  text,
  width,
  rows = 5,
  rowHeight = 40,
  align = 'left',
}: {
  text: string;
  width?: number;
  rows?: number;
  rowHeight?: number;
  align?: 'left' | 'center';
}) {
  return (
    <View
      pointerEvents="none"
      style={[
        { height: rows * rowHeight, paddingTop: (rowHeight * (rows - 1)) / 2 },
        width ? { width } : null,
        align === 'center' ? styles.center : null,
      ]}>
      <T v="callout" c={color.ink2} style={{ lineHeight: rowHeight }} numberOfLines={1}>
        {text}
      </T>
    </View>
  );
}

/**
 * Lays wheels side by side over one shared band that marks the centre line. With `typing`, a tap on
 * the band brings up the number keyboard: the digits fill the group's numbers in order (the hour,
 * then the minutes), like the iPhone, and the wheels turn to them as they are typed. Turning a wheel
 * or closing the keyboard ends it; Done on the keyboard also calls `onDone` (e.g. to close a panel).
 */
export function WheelGroup({
  children,
  rows = 5,
  rowHeight = 40,
  style,
  band = color.fill,
  typing,
  onDone,
}: {
  children: ReactNode;
  rows?: number;
  rowHeight?: number;
  style?: StyleProp<ViewStyle>;
  band?: string;
  /** The numbers that can be typed, first typed first (wheels show theirs with `slot`), and what to do with them */
  typing?: { slots: TypeSlot[]; onType: (values: number[]) => void; label: string };
  onDone?: () => void;
}) {
  const input = useRef<TextInputInstance | null>(null);
  // The digits typed so far; null when not typing.
  const [typed, setTyped] = useState<string | null>(null);
  // The values when typing started: what isn't typed keeps them.
  const base = useRef<number[]>([]);
  const latest = useRef({ typing, onDone });
  useEffect(() => {
    latest.current = { typing, onDone };
  });
  const slots = typing?.slots;
  const typable = !!slots;
  const active = typed !== null && slots ? activeSlot(splitDigits(typed, slots), slots) : -1;
  const ctx = useMemo<Typing | null>(
    () =>
      typable
        ? {
            start: () => {
              tick();
              base.current = (latest.current.typing?.slots ?? []).map((s) => s.value);
              setTyped('');
              input.current?.focus();
            },
            stop: () => input.current?.blur(),
            active,
          }
        : null,
    // Only whether it takes typing and where the next digit goes change what the wheels need.
    [typable, active]
  );
  const onText = (text: string) => {
    const t = latest.current.typing;
    if (!t) return;
    const digits = text.replace(/\D/g, '');
    setTyped(digits);
    t.onType(typedValues(digits, t.slots, base.current));
  };
  const top = (rowHeight * (rows - 1)) / 2;
  return (
    <View style={[styles.group, { height: rows * rowHeight }, style]}>
      <View
        pointerEvents="none"
        style={[styles.band, { top, height: rowHeight, backgroundColor: band }, typed !== null && styles.bandTyping]}
      />
      <TypingContext.Provider value={ctx}>{children}</TypingContext.Provider>
      {typing ? (
        // Never touched: a tap on the band focuses it, so the number keyboard comes up.
        <TextInput
          ref={input}
          pointerEvents="none"
          value={typed ?? ''}
          onChangeText={onText}
          keyboardType="number-pad"
          returnKeyType="done"
          maxLength={maxDigits(typing.slots)}
          caretHidden
          contextMenuHidden
          autoCorrect={false}
          importantForAutofill="no"
          onSubmitEditing={() => {
            input.current?.blur();
            latest.current.onDone?.();
          }}
          onBlur={() => setTyped(null)}
          accessibilityLabel={typing.label}
          style={[styles.typeInput, { top, height: rowHeight }]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center' },
  wheel: { overflow: 'hidden' },
  row: { position: 'absolute', left: 0, right: 0, top: 0, justifyContent: 'center', paddingHorizontal: 6 },
  group: { flexDirection: 'row', alignItems: 'stretch', justifyContent: 'center' },
  band: { position: 'absolute', left: 0, right: 0, borderRadius: 12 },
  // Typing: the band is outlined, and the wheel the next digit goes to has a line under its number.
  bandTyping: { borderWidth: 2, borderColor: color.ink },
  caret: { position: 'absolute', left: 14, right: 14, height: 2, borderRadius: 1, backgroundColor: color.ink },
  typeInput: { position: 'absolute', left: 0, right: 0, opacity: 0, color: 'transparent' },
});
