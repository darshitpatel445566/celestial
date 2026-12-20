import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useFonts } from 'expo-font';
import { router, Stack, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Updates from 'expo-updates';
import { useEffect } from 'react';
import { AppState, Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { syncClaude } from '../claude/connector';
import { startServerCopy } from '../sync/serverCopy';
import { startRevisionReminders } from '../notes/revisionReminders';
import { addPendingListener, addRingListener, getRingState, syncSchedule, takePendingActions } from '../lib/engine';
import { installProblemHandlers, logProblem } from '../lib/problems';
import { ensureViews, readWordsSoon, sweepFiles } from '../notes/files';
import { LinkBoxSheetHost } from '../notes/LinkBoxSheet';
import { LinkPeekHost } from '../notes/LinkPeek';
import { PdfReaderHost } from '../notes/pdf/pdfReader';
import { ScanWordsHost, scanWordsSoon } from '../notes/pdf/scanWords';
import { listenForCaptures } from '../notes/captureIn';
import { listenForShares } from '../notes/shareIn';
import { useStore, useUi } from '../lib/store';
import { QuickNoteHost } from '../notes/QuickNote';
import { SidePanelEdge, SidePanelHost } from '../notes/SidePanel';
import { AskAiHost } from '../ui/AskAi';
import { ErrorScreen } from '../ui/ErrorScreen';
import { Toast } from '../ui/Toast';
import { ReadAloudHost } from '../ui/ReadAloud';
import { color } from '../ui/theme';
import { WebSearchHost } from '../ui/WebSearch';

// Record crashes and errors from the very first moment, so they can be shared from Settings.
installProblemHandlers();

/** Any screen that crashes shows this instead (with Stop alarm first if one is ringing). */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return <ErrorScreen error={error} retry={retry} />;
}

// On Android the Inter fonts are built into the app; the web preview loads them here.
const webFonts: Record<string, number> =
  Platform.OS === 'web'
    ? {
        'Inter-Light': require('../../assets/fonts/Inter-Light.ttf'),
        'Inter-Regular': require('../../assets/fonts/Inter-Regular.ttf'),
        'Inter-Medium': require('../../assets/fonts/Inter-Medium.ttf'),
        'Inter-SemiBold': require('../../assets/fonts/Inter-SemiBold.ttf'),
      }
    : {};

// Deep links (ring screen, reminder taps) open on top of the tabs, so Back always works.
export const unstable_settings = { initialRouteName: '(tabs)' };

function openRingIfRinging() {
  if (getRingState()?.ringing) router.navigate('/ring');
}

/** Ticks and "Mark done" taps made in notifications while the app was closed. */
function applyNotificationActions() {
  const p = takePendingActions();
  if (p) useStore.getState().applyPending(p);
}

export default function RootLayout() {
  useFonts({ ...MaterialCommunityIcons.font, ...webFonts });
  const items = useStore((s) => s.items);

  // Every change to alarms re-arms the phone's exact alarms.
  useEffect(() => {
    const id = setTimeout(() => syncSchedule(items), 200);
    return () => clearTimeout(id);
  }, [items]);

  useEffect(() => {
    applyNotificationActions();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        applyNotificationActions();
        syncSchedule(useStore.getState().items);
        openRingIfRinging();
        void syncClaude();
      }
    });
    const offRing = addRingListener(() => router.navigate('/ring'));
    // A tick in the notification while the app is open lands here straight away.
    const offPending = addPendingListener(applyNotificationActions);
    const first = setTimeout(openRingIfRinging, 50);
    // Pages Claude pushed while Celestial was closed.
    const pages = setTimeout(() => void syncClaude(), 2500);
    // Notes, folders, alarms and tasks copied to the server as they change.
    const offCopy = startServerCopy();
    // Revision reminders follow the notes (never on the Alarms screen).
    const offRevision = startRevisionReminders();
    return () => {
      offCopy();
      offRevision();
      sub.remove();
      offRing();
      offPending();
      clearTimeout(first);
      clearTimeout(pages);
    };
  }, []);

  // A few seconds after start: files of erased notes go, photos from a restore get their shown
  // copy, scans and photos still waiting have their words read for search, and scans whose words
  // are read get them written in (or taken out, if turned off in Settings).
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const id = setTimeout(() => {
      sweepFiles()
        .then(ensureViews)
        .then(readWordsSoon)
        .then(scanWordsSoon)
        .catch((e) => logProblem('Tidying notes’ files at start', e));
    }, 5000);
    return () => clearTimeout(id);
  }, []);

  // Share to Celestial / Open with Celestial: what it was opened with, and what comes in while it
  // is open, goes into a new note (a moment after start, once the screens can be opened).
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let stop = () => {};
    const t = setTimeout(() => {
      const shares = listenForShares();
      // Holding the power button in another app (Celestial as the assistant): the quick note with its link.
      const captures = listenForCaptures();
      stop = () => {
        shares();
        captures();
      };
    }, 600);
    return () => {
      clearTimeout(t);
      stop();
    };
  }, []);

  // Quietly download a newer version; never while an alarm is ringing.
  useEffect(() => {
    if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return;
    const id = setTimeout(async () => {
      if (getRingState()?.ringing) return;
      try {
        const r = await Updates.checkForUpdateAsync();
        if (r.isAvailable) {
          await Updates.fetchUpdateAsync();
          useUi.getState().setUpdateReady(true);
        }
      } catch (e) {
        // Usually just offline; logged so a real update problem is visible.
        logProblem('Checking for an update (often just no internet)', e);
      }
    }, 3000);
    return () => clearTimeout(id);
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.bg } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="edit" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="setup" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="restore" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="note" />
        <Stack.Screen name="lab/editors" />
        <Stack.Screen name="lab/voice" />
        <Stack.Screen name="lab/phone" />
        <Stack.Screen name="pdf" options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="photo" options={{ animation: 'fade' }} />
        <Stack.Screen name="pdfview" />
        <Stack.Screen name="browse" />
        <Stack.Screen name="htmlview" />
        <Stack.Screen name="completed" />
        <Stack.Screen name="ring" options={{ gestureEnabled: false, animation: 'fade' }} />
      </Stack>
      {/* Over every screen: the strip that opens the Notes side panel from the left edge, the quick
          note card (once Notes was opened), the search sheet, Read aloud's controls, the Ask AI
          sheet, the side panel itself, the hidden PDF tools page (only while scans get their
          read words), toasts. */}
      <SidePanelEdge />
      <QuickNoteHost />
      <WebSearchHost />
      <ReadAloudHost />
      <AskAiHost />
      <SidePanelHost />
      <ScanWordsHost />
      <PdfReaderHost />
      <LinkPeekHost />
      <LinkBoxSheetHost />
      <Toast />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
});
