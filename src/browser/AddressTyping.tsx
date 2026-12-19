import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';
import { addressOf } from './address';
import { suggestionsFor, type Suggestion } from './lists';
import { SiteIcon } from './SiteIcon';
import { useBrowser } from './store';

function Lead({ x }: { x: Suggestion }) {
  if (x.kind === 'go') return <Icon name="web" size={21} c={color.ink2} />;
  if (x.kind === 'search') return <Icon name="magnify" size={21} c={color.ink2} />;
  return <SiteIcon url={x.url} size={22} />;
}

/**
 * Typing an address, as in Safari: the box sits at the bottom with the keyboard, and what you type
 * is offered above it (go to the address or search Google, then your bookmarks and pages visited).
 * Shown while it is mounted; `initial`: the page's address when changing it.
 */
export function AddressTyping({
  initial,
  onGo,
  onClose,
}: {
  initial: string;
  onGo: (url: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const input = useRef<TextInputInstance | null>(null);
  const [typed, setTyped] = useState(initial);
  const bookmarks = useBrowser((st) => st.bookmarks);
  const history = useBrowser((st) => st.history);
  const list = suggestionsFor(typed, bookmarks, history);
  const go = (url: string) => {
    if (url) onGo(url);
  };
  return (
    // (autoFocus can't raise the keyboard in a Modal on Android: it is focused once on screen.)
    <Modal
      visible
      transparent={false}
      animationType="fade"
      onRequestClose={onClose}
      onShow={() => input.current?.focus()}
      statusBarTranslucent>
      <KeyboardAvoidingView
        style={[s.root, { paddingTop: insets.top }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView style={s.flex} contentContainerStyle={s.list} keyboardShouldPersistTaps="handled">
          {!typed.trim() && list.length ? (
            <T v="footMedium" c={color.ink2} style={s.label}>
              Recently visited
            </T>
          ) : null}
          {list.map((x) => (
            <Pressable
              key={x.key}
              onPress={() => go(x.url)}
              style={({ pressed }) => [s.row, pressed && s.pressed]}
              accessibilityRole="link"
              accessibilityLabel={x.kind === 'search' ? `Search Google for ${x.title}` : `${x.title}, ${x.line}`}>
              <View style={s.lead}>
                <Lead x={x} />
              </View>
              <View style={s.flex}>
                <T v="callout" numberOfLines={1}>
                  {x.title}
                </T>
                <T v="foot" c={color.ink2} numberOfLines={1}>
                  {x.kind === 'bookmark' ? `Bookmark · ${x.line}` : x.line}
                </T>
              </View>
              {x.kind === 'bookmark' ? <Icon name="star" size={16} c={color.yellowDeep} /> : null}
            </Pressable>
          ))}
        </ScrollView>
        <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 8) + 6 }]}>
          <View style={s.box}>
            <Icon name="magnify" size={20} c={color.ink2} />
            <TextInput
              ref={input}
              value={typed}
              onChangeText={setTyped}
              onSubmitEditing={() => go(addressOf(typed))}
              placeholder="Search or type an address"
              placeholderTextColor={color.ink3}
              returnKeyType="go"
              keyboardType="web-search"
              autoCapitalize="none"
              autoCorrect={false}
              selectTextOnFocus
              style={s.input}
              accessibilityLabel="Search or type an address"
            />
            {typed ? (
              <Pressable
                onPress={() => setTyped('')}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Clear">
                <Icon name="close-circle" size={19} c={color.ink3} />
              </Pressable>
            ) : null}
          </View>
          <Pressable onPress={onClose} style={s.cancel} hitSlop={6} accessibilityRole="button">
            <T v="callout">Cancel</T>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  list: { paddingTop: 12, paddingBottom: 8 },
  label: { paddingHorizontal: SIDE, paddingBottom: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 56,
    paddingHorizontal: SIDE,
    paddingVertical: 8,
  },
  pressed: { backgroundColor: color.fill },
  lead: { width: 28, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 16, paddingRight: 8, paddingTop: 8 },
  // Focused: the yellow edge, as on the design.
  box: {
    flex: 1,
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 25,
    borderWidth: 2,
    borderColor: color.yellow,
    backgroundColor: color.bg,
  },
  input: { flex: 1, minWidth: 0, fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 0 },
  cancel: { height: 50, justifyContent: 'center', paddingHorizontal: 10 },
});
