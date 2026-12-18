import { Image } from 'expo-image';
import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';

import { tick } from '../lib/haptics';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import { hexToHsv, hsvToHex, readableTint, SWATCH_NAMES, SWATCHES, wheelPick, wheelSpot, type Hsv } from './colors';

const WHEEL = require('../../assets/images/color-wheel.png');
const SHADE = require('../../assets/images/shade-left.png');

const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();

/**
 * A folder's colour on one line: six ready ones, and the little wheel at the end for any other
 * colour (it opens a colour wheel with a brightness bar under it).
 */
export function ColorPicker({
  value,
  onChange,
  onDragging,
  swatches = SWATCHES,
}: {
  value: string;
  onChange: (hex: string) => void;
  /** The ready-made colours on the line (folders' by default) */
  swatches?: readonly string[];
  /** True while a finger is on the wheel or the bar, so a scrolling sheet around it holds still */
  onDragging?: (active: boolean) => void;
}) {
  const [wheelOpen, setWheelOpen] = useState(false);
  const custom = !swatches.some((x) => same(x, value));
  return (
    <View>
      <View style={s.swatches} accessibilityRole="radiogroup" accessibilityLabel="Folder colour">
        {swatches.map((c) => {
          const on = same(c, value);
          return (
            <Pressable
              key={c}
              onPress={() => {
                tick();
                onChange(c);
              }}
              hitSlop={4}
              style={[s.ring, on && { borderColor: c }]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={SWATCH_NAMES[c] ?? c}>
              <View style={[s.swatch, { backgroundColor: c }]}>{on ? <Icon name="check" size={18} c={color.white} /> : null}</View>
            </Pressable>
          );
        })}
        <Pressable
          onPress={() => {
            tick();
            Keyboard.dismiss();
            setWheelOpen((o) => !o);
          }}
          hitSlop={4}
          style={[s.ring, (custom || wheelOpen) && s.ringWheel]}
          accessibilityRole="button"
          accessibilityState={{ expanded: wheelOpen, selected: custom }}
          accessibilityLabel={wheelOpen ? 'Hide the colour wheel' : 'Pick any colour on a colour wheel'}>
          <Image source={WHEEL} style={s.swatch} contentFit="cover" />
          {custom ? <View style={[s.customDot, { backgroundColor: value }]} /> : null}
        </Pressable>
      </View>
      {wheelOpen ? <Wheel value={value} onChange={onChange} onDragging={onDragging} /> : null}
    </View>
  );
}

const SIZE = 196;
const R = SIZE / 2;

/** Drag on the wheel for the colour, along the bar for how light or dark. */
function Wheel({
  value,
  onChange,
  onDragging,
}: {
  value: string;
  onChange: (hex: string) => void;
  onDragging?: (active: boolean) => void;
}) {
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  // A tap on a ready colour moves the wheel there too.
  const [seen, setSeen] = useState(value);
  if (!same(value, seen)) {
    setSeen(value);
    if (!same(hsvToHex(hsv), value)) setHsv(hexToHsv(value));
  }
  const [trackWidth, setTrackWidth] = useState(0);

  const change = (next: Hsv) => {
    setHsv(next);
    const hex = hsvToHex(next);
    setSeen(hex);
    onChange(hex);
  };
  const grab = () => onDragging?.(true);
  const letGo = () => onDragging?.(false);
  const onWheel = (e: GestureResponderEvent) => {
    const { h, s: sat } = wheelPick(e.nativeEvent.locationX, e.nativeEvent.locationY, R);
    change({ h, s: sat, v: hsv.v });
  };
  const onBar = (e: GestureResponderEvent) => {
    if (trackWidth <= 0) return;
    change({ ...hsv, v: Math.min(1, Math.max(0, e.nativeEvent.locationX / trackWidth)) });
  };

  const spot = wheelSpot(hsv.h, hsv.s, R);
  const hex = hsvToHex(hsv);
  const bright = hsvToHex({ ...hsv, v: 1 });

  return (
    <View style={s.wheelBox}>
      <View
        style={s.wheel}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          grab();
          onWheel(e);
        }}
        onResponderMove={onWheel}
        onResponderRelease={letGo}
        onResponderTerminate={letGo}
        accessibilityLabel="Colour wheel"
        accessibilityHint="Drag to pick a colour">
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Image source={WHEEL} style={s.wheelImage} contentFit="cover" />
          <View style={[s.wheelShade, { opacity: 1 - hsv.v }]} />
          <View style={[s.thumb, { left: spot.x - 13, top: spot.y - 13, backgroundColor: hex }]} />
        </View>
      </View>
      <View style={s.barRow}>
        <Icon name="brightness-5" size={18} c={color.ink2} />
        <View
          style={s.bar}
          onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => {
            grab();
            onBar(e);
          }}
          onResponderMove={onBar}
          onResponderRelease={letGo}
          onResponderTerminate={letGo}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Brightness"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(hsv.v * 100) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) =>
            change({ ...hsv, v: Math.min(1, Math.max(0, hsv.v + (e.nativeEvent.actionName === 'increment' ? 0.1 : -0.1))) })
          }>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <View style={[s.barFill, { backgroundColor: bright }]} />
            <Image source={SHADE} style={s.barFill} contentFit="fill" />
            <View style={[s.barThumb, { left: Math.max(0, hsv.v * trackWidth - 13), backgroundColor: hex }]} />
          </View>
        </View>
      </View>
      <View style={s.preview}>
        <Icon name="folder" size={22} c={readableTint(hex)} />
        <T v="foot" c={color.ink2}>
          {hex}
        </T>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  swatches: { flexDirection: 'row', justifyContent: 'space-between' },
  ring: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringWheel: { borderColor: color.ink },
  swatch: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  customDot: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: color.white,
  },
  wheelBox: { alignItems: 'center', paddingTop: 14, gap: 14 },
  wheel: { width: SIZE, height: SIZE },
  wheelImage: { width: SIZE, height: SIZE },
  wheelShade: { ...StyleSheet.absoluteFill, borderRadius: R, backgroundColor: '#000000' },
  thumb: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 3,
    borderColor: color.white,
    elevation: 3,
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  barRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 10 },
  bar: { flex: 1, height: 30, justifyContent: 'center' },
  barFill: { ...StyleSheet.absoluteFill, top: 4, bottom: 4, borderRadius: 11 },
  barThumb: {
    position: 'absolute',
    top: 2,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 3,
    borderColor: color.white,
    elevation: 3,
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  preview: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
