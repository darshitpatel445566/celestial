import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import {
  GestureDetector,
  useExclusiveGestures,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
  type PanGestureActiveEvent,
  type PinchGestureActiveEvent,
} from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { removeFromNote, shareAttachment } from '../notes/attach';
import { fileOf } from '../notes/files';
import { listAttachments, type Attachment } from '../notes/sql';
import { notesDb } from '../notes/store';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';

type Params = { note?: string; id?: string; ids?: string };

const MAX_ZOOM = 5;

/**
 * A note's photos, one at a time on black: swipe sideways for the next, pinch or double-tap to
 * zoom, tap to hide or show the bar. Share, or remove it from the note (Undo shows in the note).
 */
export default function PhotoViewer() {
  const params = useLocalSearchParams<Params>();
  const insets = useSafeAreaInsets();
  const showToast = useUi((u) => u.showToast);
  const [photos, setPhotos] = useState<Attachment[] | null>(null);
  const [at, setAt] = useState({ index: 0, from: 0 });
  const [chrome, setChrome] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      const db = await notesDb();
      const all = (await listAttachments(db, params.note)).filter((a) => a.kind === 'photo' && fileOf(a).exists);
      const order = (params.ids ?? '').split(',').filter(Boolean);
      const byId = new Map(all.map((a) => [a.id, a]));
      const list = order.length ? order.map((id) => byId.get(id)).filter((a): a is Attachment => !!a) : all;
      if (!alive) return;
      setPhotos(list);
      setAt({ index: Math.max(0, list.findIndex((a) => a.id === params.id)), from: 0 });
    })().catch((e) => {
      logProblem('Opening a photo', e);
      if (alive) setPhotos([]);
    });
    return () => {
      alive = false;
    };
  }, [params.note, params.id, params.ids]);

  const photo = photos?.[at.index] ?? null;
  const count = photos?.length ?? 0;

  const go = (dir: 1 | -1) => {
    setAt((a) => ({ index: Math.min(Math.max(a.index + dir, 0), Math.max(count - 1, 0)), from: dir }));
  };

  const share = async () => {
    if (!photo) return;
    tick();
    try {
      await shareAttachment(photo);
    } catch (e) {
      logProblem('Sharing a photo', e);
      showToast(`Couldn’t share: ${e instanceof Error ? e.message : String(e)}`, undefined, 'alert-circle-outline');
    }
  };

  const remove = () => {
    if (!photo || !photos || !params.note) return;
    tick();
    removeFromNote(params.note, photo.id);
    const rest = photos.filter((p) => p.id !== photo.id);
    if (!rest.length) {
      router.back();
      return;
    }
    setPhotos(rest);
    setAt((a) => ({ index: Math.min(a.index, rest.length - 1), from: 0 }));
  };

  return (
    <View style={s.root}>
      <StatusBar style="light" hidden={!chrome} />
      {photo ? (
        <Zoomable
          key={photo.id}
          uri={fileOf(photo).uri}
          width={photo.width ?? 0}
          height={photo.height ?? 0}
          enterFrom={at.from}
          canPrev={at.index > 0}
          canNext={at.index < count - 1}
          onSwipe={go}
          onTap={() => setChrome((c) => !c)}
        />
      ) : photos ? (
        <View style={s.center}>
          <T v="sub" c="#BDBBCC">
            This photo isn’t on this phone any more.
          </T>
        </View>
      ) : (
        <View style={s.center}>
          <ActivityIndicator color="#FFFFFF" />
        </View>
      )}
      {chrome ? (
        <View style={[s.bar, { paddingTop: insets.top + 6 }]}>
          <Pressable onPress={() => router.back()} style={s.btn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
            <Icon name="close" size={26} c="#FFFFFF" />
          </Pressable>
          <T v="subMedium" c="#FFFFFF" style={s.count}>
            {count > 1 ? `${at.index + 1} of ${count}` : ''}
          </T>
          <Pressable onPress={share} style={s.btn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Share this photo">
            <Icon name="share-variant-outline" size={24} c="#FFFFFF" />
          </Pressable>
          <Pressable onPress={remove} style={s.btn} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove this photo from the note">
            <Icon name="delete-outline" size={24} c="#FFFFFF" />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/** One photo that zooms and pans; a sideways swipe at normal size goes to the next or last one. */
function Zoomable({
  uri,
  width,
  height,
  enterFrom,
  canPrev,
  canNext,
  onSwipe,
  onTap,
}: {
  uri: string;
  width: number;
  height: number;
  /** -1 or 1: slides in from that side; 0: just appears */
  enterFrom: number;
  canPrev: boolean;
  canNext: boolean;
  onSwipe: (dir: 1 | -1) => void;
  onTap: () => void;
}) {
  const { width: W, height: H } = useWindowDimensions();
  // The photo's size on screen at normal zoom (fitted inside the screen).
  const fit = width && height ? Math.min(W / width, H / height) : 1;
  const dw = width && height ? width * fit : W;
  const dh = width && height ? height * fit : H;

  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const page = useSharedValue(enterFrom * W * 0.6);
  const start = useSharedValue({ s: 1, x: 0, y: 0, fx: 0, fy: 0 });

  useEffect(() => {
    page.set(withTiming(0, { duration: 200, easing: Easing.out(Easing.cubic) }));
  }, [page]);

  const gestures = useMemo(() => {
    const limit = (s: number, x: number, y: number) => {
      'worklet';
      const mx = Math.max(0, (dw * s - W) / 2);
      const my = Math.max(0, (dh * s - H) / 2);
      return { x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
    };
    const settle = () => {
      'worklet';
      const s = scale.get() < 1.05 ? 1 : Math.min(scale.get(), MAX_ZOOM);
      const t = limit(s, tx.get(), ty.get());
      scale.set(withTiming(s, { duration: 180 }));
      tx.set(withTiming(t.x, { duration: 180 }));
      ty.set(withTiming(t.y, { duration: 180 }));
    };
    return {
      pinch: {
        onActivate: (e: PinchGestureActiveEvent) => {
          'worklet';
          start.set({ s: scale.get(), x: tx.get(), y: ty.get(), fx: e.focalX - W / 2, fy: e.focalY - H / 2 });
        },
        onUpdate: (e: PinchGestureActiveEvent) => {
          'worklet';
          const st = start.get();
          const s = Math.min(MAX_ZOOM * 1.2, Math.max(0.8, st.s * e.scale));
          const fx = e.focalX - W / 2;
          const fy = e.focalY - H / 2;
          // The point under the fingers stays under them.
          scale.set(s);
          tx.set(fx - (s / st.s) * (st.fx - st.x));
          ty.set(fy - (s / st.s) * (st.fy - st.y));
        },
        onDeactivate: () => {
          'worklet';
          settle();
        },
      },
      pan: {
        maxPointers: 1,
        onActivate: () => {
          'worklet';
          start.set({ s: scale.get(), x: tx.get(), y: ty.get(), fx: 0, fy: 0 });
        },
        onUpdate: (e: PanGestureActiveEvent) => {
          'worklet';
          if (scale.get() > 1.01) {
            const st = start.get();
            tx.set(st.x + e.translationX);
            ty.set(st.y + e.translationY);
            return;
          }
          // At normal size: the page follows the finger (stiffer where there is nothing more).
          const edge = (e.translationX > 0 && !canPrev) || (e.translationX < 0 && !canNext);
          page.set(e.translationX * (edge ? 0.3 : 1));
        },
        onDeactivate: (e: PanGestureActiveEvent) => {
          'worklet';
          if (scale.get() > 1.01) {
            settle();
            return;
          }
          const far = W * 0.22;
          const next = (e.translationX < -far || e.velocityX < -700) && canNext;
          const prev = (e.translationX > far || e.velocityX > 700) && canPrev;
          if (next || prev) {
            const dir = next ? 1 : -1;
            page.set(
              withTiming(-dir * W, { duration: 160, easing: Easing.in(Easing.quad) }, (finished) => {
                if (finished) scheduleOnRN(onSwipe, dir);
              })
            );
          } else page.set(withTiming(0, { duration: 180 }));
        },
      },
      doubleTap: {
        numberOfTaps: 2,
        onActivate: (e: { x: number; y: number }) => {
          'worklet';
          if (scale.get() > 1.01) {
            scale.set(withTiming(1, { duration: 200 }));
            tx.set(withTiming(0, { duration: 200 }));
            ty.set(withTiming(0, { duration: 200 }));
            return;
          }
          const s = 2.5;
          const t = limit(s, -(s - 1) * (e.x - W / 2), -(s - 1) * (e.y - H / 2));
          scale.set(withTiming(s, { duration: 200 }));
          tx.set(withTiming(t.x, { duration: 200 }));
          ty.set(withTiming(t.y, { duration: 200 }));
        },
      },
      tap: {
        numberOfTaps: 1,
        onActivate: () => {
          'worklet';
          scheduleOnRN(onTap);
        },
      },
    };
  }, [W, H, dw, dh, canPrev, canNext, onSwipe, onTap, scale, tx, ty, page, start]);

  const pinch = usePinchGesture(gestures.pinch);
  const pan = usePanGesture(gestures.pan);
  const doubleTap = useTapGesture(gestures.doubleTap);
  const tap = useTapGesture(gestures.tap);
  const taps = useExclusiveGestures(doubleTap, tap);
  const all = useSimultaneousGestures(pinch, pan, taps);

  const moved = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.get() + page.get() }, { translateY: ty.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={all}>
      <View style={StyleSheet.absoluteFill} collapsable={false}>
        <Animated.View style={[StyleSheet.absoluteFill, moved]}>
          <Image source={{ uri }} style={{ width: W, height: H }} contentFit="contain" accessibilityLabel="Photo" />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingBottom: 8,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  btn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  count: { flex: 1, textAlign: 'center' },
});
