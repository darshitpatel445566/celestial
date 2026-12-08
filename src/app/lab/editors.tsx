import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, View, type HostInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NativeEditor } from '../../lab/NativeEditor';
import { WebEditor } from '../../lab/WebEditor';
import { Chip } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { T } from '../../ui/Text';
import { color, SIDE } from '../../ui/theme';

type Which = 'native' | 'web';

const HINTS: Record<Which, string> = {
  native:
    'The phone’s own text box. Type, make points and checkboxes ("- ", "[ ] "), select, paste, use the keyboard’s mic. One list level only.',
  web: 'TipTap in a web view. Same tries, plus subpoints (indent button) and undo.',
};

/** Stage 2 test: the same note in two editors, to feel which one to build Notes on. */
export default function EditorsLab() {
  const insets = useSafeAreaInsets();
  const [which, setWhich] = useState<Which>('native');
  // Android lays the page out under the keyboard: the editor ends where the keyboard starts.
  const box = useRef<HostInstance | null>(null);
  const [keyboard, setKeyboard] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      box.current?.measureInWindow((_x, y, _w, h) => setKeyboard(Math.max(0, y + h - e.endCoordinates.screenY)));
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  return (
    <View
      ref={box}
      style={[s.root, { paddingTop: insets.top, paddingBottom: keyboard > 0 ? keyboard : insets.bottom }]}>
      <View style={s.header}>
        <T v="title">Try editors</T>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="Close">
          <Icon name="close" size={26} c={color.ink2} />
        </Pressable>
      </View>
      <View style={s.options}>
        <Chip small label="Native" selected={which === 'native'} onPress={() => setWhich('native')} />
        <Chip small label="Web" selected={which === 'web'} onPress={() => setWhich('web')} />
      </View>
      <T v="foot" c={color.ink2} style={s.hint}>
        {HINTS[which]}
      </T>
      {/* A fresh editor each time: switching starts both from the same note. */}
      {which === 'native' ? <NativeEditor key="native" /> : <WebEditor key="web" />}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  header: {
    height: 60,
    paddingHorizontal: SIDE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  options: { flexDirection: 'row', gap: 8, paddingHorizontal: SIDE },
  hint: { paddingHorizontal: SIDE, paddingTop: 10, paddingBottom: 6 },
});
