import { Pressable, StyleSheet, TextInput, View, type ViewStyle } from 'react-native';

import { Icon } from './Icon';
import { color, font, SIDE } from './theme';

/**
 * The search box at the top of a picking sheet (folders, templates, notes to link): a magnifier,
 * the words, and × to clear them once there are any. The same box everywhere it appears.
 */
export function SearchField({
  value,
  onChange,
  placeholder,
  style,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
  style?: ViewStyle;
}) {
  return (
    <View style={[s.search, style]}>
      <Icon name="magnify" size={20} c={color.ink2} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={color.ink2}
        style={s.input}
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel={placeholder}
      />
      {value ? (
        <Pressable onPress={() => onChange('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear the search">
          <Icon name="close-circle" size={18} c={color.ink2} />
        </Pressable>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    marginHorizontal: SIDE,
    marginTop: 12,
    marginBottom: 4,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: color.fill,
  },
  input: { flex: 1, fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 0 },
});
