import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { GOLD_TEXT } from '../notes/rows';
import { Icon } from './Icon';
import { T } from './Text';
import { color, font, SIDE } from './theme';

/** Find words (in a note or a PDF): the words, how many there are and which is shown, next and previous, Done. */
export function FindBar({
  query,
  found,
  autoFocus,
  placeholder = 'Find in note',
  onChange,
  onStep,
  onClose,
}: {
  query: string;
  found: { count: number; index: number };
  autoFocus: boolean;
  placeholder?: string;
  onChange: (q: string) => void;
  onStep: (dir: 1 | -1) => void;
  onClose: () => void;
}) {
  const none = !found.count;
  return (
    <View style={s.findBar}>
      <View style={s.findBox}>
        <Icon name="magnify" size={20} c={color.ink2} />
        <TextInput
          value={query}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={color.ink2}
          style={s.findInput}
          autoFocus={autoFocus}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => onStep(1)}
          blurOnSubmit={false}
          accessibilityLabel={placeholder}
        />
        <T v="foot" c={color.ink2} tabular>
          {query.trim() ? (none ? 'None' : `${found.index + 1} of ${found.count}`) : ''}
        </T>
      </View>
      <Pressable
        onPress={() => onStep(-1)}
        disabled={none}
        style={s.findBtn}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="Previous match">
        <Icon name="chevron-up" size={26} c={none ? color.ink3 : color.ink} />
      </Pressable>
      <Pressable
        onPress={() => onStep(1)}
        disabled={none}
        style={s.findBtn}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="Next match">
        <Icon name="chevron-down" size={26} c={none ? color.ink3 : color.ink} />
      </Pressable>
      <Pressable onPress={onClose} style={s.findDone} hitSlop={6} accessibilityRole="button">
        <T v="headline" c={GOLD_TEXT}>
          Done
        </T>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  findBar: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: SIDE, paddingRight: 8, paddingBottom: 6 },
  findBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: color.fill,
  },
  findInput: { flex: 1, minWidth: 0, fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 0 },
  findBtn: { width: 38, height: 40, alignItems: 'center', justifyContent: 'center' },
  findDone: { height: 40, justifyContent: 'center', paddingHorizontal: 6 },
});
