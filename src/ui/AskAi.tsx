import { setStringAsync } from 'expo-clipboard';
import * as IntentLauncher from 'expo-intent-launcher';
import { useEffect, useMemo, useState } from 'react';
import { Image, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { create } from 'zustand';

import CelestialText from '../../modules/celestial-text';
import { AI_APPS, orderApps, playStoreApp, playStoreWeb, type AiApp } from '../lib/aiApps';
import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { appStorage } from '../lib/storage';
import { useUi } from '../lib/store';
import { Sheet } from './controls';
import { Icon } from './Icon';
import { T } from './Text';
import { color, SIDE } from './theme';

const LAST_KEY = 'askAi.last';

const lastUsed = () => {
  const raw = appStorage.getItem(LAST_KEY);
  return typeof raw === 'string' ? raw : null;
};

type Ask = { text: string | null; open: (text: string) => void; close: () => void };

const useAsk = create<Ask>()((set) => ({
  text: null,
  open: (text) => set({ text }),
  close: () => set({ text: null }),
}));

/** Opens the "Ask AI" sheet for the selected words. */
export function openAskAi(text: string) {
  const t = text.trim();
  if (t) useAsk.getState().open(t);
}

const installed = (pkg: string) => {
  try {
    return CelestialText?.appInstalled(pkg) ?? false;
  } catch {
    return false;
  }
};

// The apps' own icons, read once per run of the app.
const icons = new Map<string, string>();

function useAppIcon(app: AiApp, isInstalled: boolean) {
  const [uri, setUri] = useState(() => icons.get(app.pkg) ?? '');
  useEffect(() => {
    if (!isInstalled || Platform.OS !== 'android' || icons.has(app.pkg)) return;
    let live = true;
    IntentLauncher.getApplicationIconAsync(app.pkg)
      .then((data) => {
        icons.set(app.pkg, data);
        if (live) setUri(data);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [app.pkg, isInstalled]);
  return uri;
}

async function openStore(pkg: string) {
  try {
    await Linking.openURL(playStoreApp(pkg));
  } catch {
    Linking.openURL(playStoreWeb(pkg)).catch((e) => logProblem('Opening the Play Store', e));
  }
}

/** Hands the words to the app; if its share screen won't open, copies them and opens the app. */
async function askIn(app: AiApp, text: string) {
  appStorage.setItem(LAST_KEY, app.key);
  const showToast = useUi.getState().showToast;
  try {
    if (await CelestialText?.sendText(app.pkg, text)) return;
  } catch (e) {
    logProblem(`Asking ${app.name}`, e);
  }
  try {
    await setStringAsync(text);
    IntentLauncher.openApplication(app.pkg);
    showToast(`Copied. Paste it in ${app.name}`, undefined, 'content-copy');
  } catch {
    await openStore(app.pkg);
  }
}

/** Over every screen (in the root layout): the Ask AI sheet while there are words to ask about. */
export function AskAiHost() {
  const text = useAsk((s) => s.text);
  const close = useAsk((s) => s.close);
  return <AskSheet text={text} onClose={close} />;
}

/**
 * Pick an AI app; it opens with the selected words ready to send, so you can add your question.
 * Apps that aren't on the phone link to the Play Store.
 */
function AskSheet({ text, onClose }: { text: string | null; onClose: () => void }) {
  const visible = text !== null;
  const apps = useMemo(
    () => (visible ? orderApps(AI_APPS, installed, lastUsed()) : AI_APPS),
    [visible],
  );
  return (
    <Sheet visible={visible} onClose={onClose} title="Ask an AI app">
      <View style={s.quote}>
        <T v="sub" c={color.ink2} numberOfLines={3}>
          {text ?? ''}
        </T>
      </View>
      {apps.map((app) => (
        <AppRow
          key={app.key}
          app={app}
          onPress={(isInstalled) => {
            tick();
            const words = text ?? '';
            onClose();
            if (isInstalled) void askIn(app, words);
            else void openStore(app.pkg);
          }}
        />
      ))}
      <T v="foot" c={color.ink3} style={s.note}>
        The app opens with these words ready; add your question there and send.
      </T>
    </Sheet>
  );
}

function AppRow({ app, onPress }: { app: AiApp; onPress: (installed: boolean) => void }) {
  const isInstalled = installed(app.pkg);
  const icon = useAppIcon(app, isInstalled);
  return (
    <Pressable
      onPress={() => onPress(isInstalled)}
      style={({ pressed }) => [s.row, pressed && s.pressed]}
      accessibilityRole="button"
      accessibilityLabel={isInstalled ? `Ask ${app.name}` : `${app.name} isn't installed. Get it from the Play Store`}>
      {icon ? (
        <Image source={{ uri: icon }} style={s.icon} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[s.icon, s.letter]}>
          <T v="headline" c={color.ink2}>
            {app.name[0]}
          </T>
        </View>
      )}
      <View style={s.flex}>
        <T v="body" c={isInstalled ? color.ink : color.ink2}>
          {app.name}
        </T>
        {isInstalled ? null : (
          <T v="foot" c={color.ink3}>
            Not on this phone
          </T>
        )}
      </View>
      {isInstalled ? (
        <Icon name="chevron-right" size={22} c={color.ink3} />
      ) : (
        <T v="subMedium" c={color.blue}>
          Get
        </T>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  quote: {
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: color.fill,
    borderLeftWidth: 3,
    borderLeftColor: color.yellow,
  },
  // The sheet already has the page's side padding; pressing shades the row edge to edge.
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, marginHorizontal: -SIDE, paddingHorizontal: SIDE },
  pressed: { backgroundColor: color.fill },
  icon: { width: 40, height: 40, borderRadius: 10 },
  letter: { backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  note: { paddingTop: 8 },
});
