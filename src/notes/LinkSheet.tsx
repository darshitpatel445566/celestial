import { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';
import { webAddress } from './editor/protocol';
import { GOLD_TEXT } from './rows';

/**
 * Add a web link: on the selected words, or at the caret (`withText`: then the words to show can
 * be typed too; empty shows the address itself).
 */
export function LinkSheet({
  visible,
  withText,
  onAdd,
  onClose,
}: {
  visible: boolean;
  withText: boolean;
  onAdd: (url: string, text?: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const input = useRef<TextInputInstance | null>(null);
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  // Fresh each time it opens.
  const [shown, setShown] = useState(visible);
  if (visible !== shown) {
    setShown(visible);
    if (visible) {
      setUrl('');
      setText('');
      setTried(false);
    }
  }
  const href = webAddress(url);
  const add = () => {
    setTried(true);
    if (!href) return;
    tick();
    onAdd(href, withText ? text.trim() || undefined : undefined);
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      onShow={() => {
        setTimeout(() => input.current?.focus(), 60);
      }}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.dialog, { top: insets.top + 56 }]}>
        <View style={s.head}>
          <T v="headline" style={s.flex}>
            {withText ? 'Add a link' : 'Link the selected words'}
          </T>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
            <T v="body" c={GOLD_TEXT}>
              Cancel
            </T>
          </Pressable>
        </View>
        <View style={s.field}>
          <Icon name="link-variant" size={20} c={color.ink2} />
          <TextInput
            ref={input}
            value={url}
            onChangeText={setUrl}
            placeholder="Web address, e.g. example.com"
            placeholderTextColor={color.ink3}
            style={s.input}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType={withText ? 'next' : 'done'}
            onSubmitEditing={withText ? undefined : add}
            accessibilityLabel="Web address"
          />
        </View>
        {withText ? (
          <View style={s.field}>
            <Icon name="format-text" size={20} c={color.ink2} />
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Words to show (optional)"
              placeholderTextColor={color.ink3}
              style={s.input}
              returnKeyType="done"
              onSubmitEditing={add}
              accessibilityLabel="Words to show"
            />
          </View>
        ) : null}
        {tried && !href ? (
          <T v="foot" c={color.red} style={s.error}>
            That doesn’t look like a web address.
          </T>
        ) : null}
        <Pressable
          onPress={add}
          disabled={!url.trim()}
          style={({ pressed }) => [s.button, !url.trim() && s.off, pressed && s.buttonPressed]}
          accessibilityRole="button">
          <T v="headline">Add link</T>
        </Pressable>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(29,27,58,0.32)' },
  dialog: {
    position: 'absolute',
    left: 16,
    right: 16,
    paddingBottom: 16,
    backgroundColor: color.bg,
    borderRadius: 22,
    overflow: 'hidden',
    elevation: 8,
  },
  head: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: SIDE,
    backgroundColor: color.fillStrong,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: SIDE,
    marginTop: 14,
    height: 50,
    paddingLeft: 12,
    borderRadius: 12,
    backgroundColor: color.fill,
  },
  input: { flex: 1, height: 50, paddingRight: 14, fontFamily: font.regular, fontSize: 17, color: color.ink },
  error: { paddingHorizontal: SIDE, paddingTop: 8 },
  button: {
    marginHorizontal: SIDE,
    marginTop: 16,
    height: 52,
    borderRadius: 26,
    backgroundColor: color.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: { backgroundColor: color.yellowDeep },
  off: { opacity: 0.4 },
});
