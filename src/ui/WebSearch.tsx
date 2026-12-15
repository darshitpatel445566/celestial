import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Linking, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureActiveEvent } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import WebView, { type WebViewNavigation } from 'react-native-webview';
import { scheduleOnRN } from 'react-native-worklets';

import { tick } from '../lib/haptics';
import { QUIET_MENU } from '../notes/editor/protocol';
import { openBrowser } from '../notes/web/openBrowser';
import { PAGE_SCRIPT } from '../notes/web/pageScript';
import { useWebPage } from '../notes/web/useWebPage';
import { Icon } from './Icon';
import { T } from './Text';
import { color } from './theme';
import { searchUrl, useSearch, type LookupTarget } from './webSearchStore';

export { openWebSearch, searchUrl } from './webSearchStore';

/** Over every screen (in the root layout): the search sheet, while there is something to search. */
export function WebSearchHost() {
  const query = useSearch((s) => s.query);
  const target = useSearch((s) => s.target);
  const close = useSearch((s) => s.close);
  if (query === null) return null;
  return <SearchSheet key={query} query={query} target={target} onClose={close} />;
}

const MIN_HEIGHT = 140;

/**
 * Google results for the selected words, in a sheet from the bottom (like Look Up on an iPhone).
 * It opens halfway; drag the top up to read more, down to close. Results open inside the sheet,
 * with the same menu as Celestial's browser: highlight, Note, Add to note (under the line the words
 * were looked up from, under a PDF's card, or a note picked here), Copy, Look up, Share. "Open in
 * browser" takes the page you are on to the browser, full screen.
 */
function SearchSheet({ query, target, onClose }: { query: string; target: LookupTarget | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const half = Math.round(height * 0.6);
  const full = Math.max(half, height - insets.top - 12);
  // (Its typings need a props type here, or they collapse to `never`.)
  const web = useRef<WebView<object>>(null);
  const [first] = useState(() => searchUrl(query));
  const [page, setPage] = useState({ url: first, canGoBack: false });
  const [progress, setProgress] = useState(0);
  const webPage = useWebPage({ web, target, url: first });

  const sheetH = useSharedValue(half);
  const startH = useSharedValue(half);
  const shown = useSharedValue(0);

  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  const finish = useCallback(() => closeRef.current(), []);
  const leave = useCallback(() => {
    shown.set(
      withTiming(0, { duration: 170, easing: Easing.in(Easing.cubic) }, (done) => {
        if (done) scheduleOnRN(finish);
      })
    );
  }, [shown, finish]);

  useEffect(() => {
    shown.set(withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) }));
  }, [shown]);

  // Back goes back a page inside the sheet first, then closes it.
  const back = useRef({ canGoBack: false });
  useEffect(() => {
    back.current.canGoBack = page.canGoBack;
  }, [page.canGoBack]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (back.current.canGoBack) web.current?.goBack();
      else leave();
      return true;
    });
    return () => sub.remove();
  }, [leave]);

  const dragConfig = useMemo(
    () => ({
      activeOffsetY: [-6, 6] as [number, number],
      onActivate: () => {
        'worklet';
        startH.set(sheetH.get());
      },
      onUpdate: (e: PanGestureActiveEvent) => {
        'worklet';
        sheetH.set(Math.min(full, Math.max(MIN_HEIGHT, startH.get() - e.translationY)));
      },
      onDeactivate: (e: PanGestureActiveEvent & { canceled: boolean }) => {
        'worklet';
        const h = sheetH.get();
        // Pulled well below halfway, or flicked down from there: close.
        if (h < half * 0.72 || (e.velocityY > 1400 && h <= half + 24)) {
          scheduleOnRN(leave);
          return;
        }
        const to = e.velocityY < -700 ? full : e.velocityY > 700 ? half : h > (half + full) / 2 ? full : half;
        sheetH.set(withTiming(to, { duration: 220, easing: Easing.out(Easing.cubic) }));
      },
    }),
    [full, half, leave, sheetH, startH]
  );
  const drag = usePanGesture(dragConfig);

  const dimStyle = useAnimatedStyle(() => ({ opacity: shown.get() }));
  const sheetStyle = useAnimatedStyle(() => ({
    height: sheetH.get(),
    transform: [{ translateY: (1 - shown.get()) * sheetH.get() }],
  }));

  const onNav = (n: WebViewNavigation) => setPage({ url: n.url, canGoBack: n.canGoBack });

  const openOutside = () => {
    tick();
    onClose();
    const t = webPage.target.current;
    openBrowser({ url: page.url, from: 'Look up', noteId: t?.noteId, anchor: t?.anchor ?? undefined });
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, s.dim, dimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={leave} accessibilityLabel="Close search" />
      </Animated.View>
      <Animated.View style={[s.sheet, sheetStyle]} accessibilityViewIsModal>
        <GestureDetector gesture={drag}>
          <View style={s.head}>
            <View style={s.grabber} />
            <View style={s.headRow}>
              <Icon name="magnify" size={20} c={color.ink2} />
              <T v="subMedium" numberOfLines={1} style={s.query}>
                {query}
              </T>
              <Pressable
                onPress={openOutside}
                hitSlop={6}
                style={({ pressed }) => [s.headBtn, pressed && s.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Open in browser">
                <Icon name="open-in-new" size={20} c={color.ink} />
              </Pressable>
              <Pressable
                onPress={leave}
                hitSlop={6}
                style={({ pressed }) => [s.headBtn, s.closeBtn, pressed && s.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Close search">
                <Icon name="close" size={18} c={color.ink} />
              </Pressable>
            </View>
            <View style={s.track}>
              {progress < 1 ? <View style={[s.bar, { width: `${Math.max(6, progress * 100)}%` }]} /> : null}
            </View>
          </View>
        </GestureDetector>
        <WebView<object>
          ref={web}
          source={{ uri: first }}
          style={s.web}
          injectedJavaScript={PAGE_SCRIPT}
          menuItems={Platform.OS === 'android' ? QUIET_MENU : undefined}
          onMessage={webPage.onMessage}
          onNavigationStateChange={onNav}
          onLoadProgress={(e) => setProgress(e.nativeEvent.progress)}
          setSupportMultipleWindows={false}
          // Links the sheet can't show (phone numbers, maps, other apps) go to the phone.
          onShouldStartLoadWithRequest={(req) => {
            if (/^(https?|about|data|blob|javascript):/i.test(req.url)) return true;
            Linking.openURL(req.url).catch(() => {});
            return false;
          }}
        />
        <View style={{ height: insets.bottom, backgroundColor: color.bg }} />
      </Animated.View>
      {webPage.sheets}
    </View>
  );
}

const s = StyleSheet.create({
  dim: { backgroundColor: 'rgba(29,27,58,0.32)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: color.bg,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: 'hidden',
    elevation: 16,
    shadowColor: color.ink,
    shadowOpacity: 0.2,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -4 },
  },
  head: { paddingTop: 8, backgroundColor: color.bg },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: color.fillStrong },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 10, height: 52 },
  query: { flex: 1 },
  headBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  closeBtn: { backgroundColor: color.fill },
  pressed: { opacity: 0.6 },
  track: { height: 2, backgroundColor: color.line },
  bar: { height: 2, backgroundColor: color.yellow },
  web: { flex: 1, backgroundColor: color.bg },
});
