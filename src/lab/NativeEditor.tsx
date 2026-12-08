import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  EnrichedTextInput,
  type EnrichedTextInputInstance,
  type HtmlStyle,
  type OnChangeStateEvent,
  type TextShortcut,
} from 'react-native-enriched-html';

import { color, font, SIDE } from '../ui/theme';
import { NATIVE_SAMPLE } from './samples';
import { Toolbar, type Tool } from './Toolbar';

const HTML_STYLE: HtmlStyle = {
  h1: { fontSize: 26, bold: true },
  h2: { fontSize: 21, bold: true },
  blockquote: { borderColor: color.yellow, borderWidth: 3, gapWidth: 12, color: color.ink2 },
  ul: { bulletColor: color.ink, bulletSize: 6, marginLeft: 4, gapWidth: 12 },
  ol: { marginLeft: 4, gapWidth: 10, markerColor: color.ink },
  ulCheckbox: { boxSize: 18, gapWidth: 12, marginLeft: 2, boxColor: color.navy },
  a: { color: color.blue, textDecorationLine: 'underline' },
};

// Typed at the start of a line, like the web editor's: "- " bullets, "1. " numbers, "[ ] " checkboxes.
const SHORTCUTS: TextShortcut[] = [
  { trigger: '- ', style: 'unordered_list' },
  { trigger: '1. ', style: 'ordered_list' },
  { trigger: '[ ] ', style: 'checkbox_list' },
  { trigger: '# ', style: 'h1' },
  { trigger: '## ', style: 'h2' },
  { trigger: '> ', style: 'blockquote' },
];

/** Software Mansion's editor: the phone's own text box with rich text (one list level for now). */
export function NativeEditor() {
  const ref = useRef<EnrichedTextInputInstance>(null);
  const [st, setSt] = useState<OnChangeStateEvent | null>(null);
  const tools: Tool[] = [
    {
      key: 'h',
      icon: 'format-header-2',
      label: 'Heading',
      active: st?.h2.isActive,
      onPress: () => ref.current?.toggleH2(),
    },
    {
      key: 'b',
      icon: 'format-bold',
      label: 'Bold',
      active: st?.bold.isActive,
      onPress: () => ref.current?.toggleBold(),
    },
    {
      key: 'i',
      icon: 'format-italic',
      label: 'Italic',
      active: st?.italic.isActive,
      onPress: () => ref.current?.toggleItalic(),
    },
    {
      key: 'ul',
      icon: 'format-list-bulleted',
      label: 'Bullets',
      active: st?.unorderedList.isActive,
      onPress: () => ref.current?.toggleUnorderedList(),
    },
    {
      key: 'ol',
      icon: 'format-list-numbered',
      label: 'Numbers',
      active: st?.orderedList.isActive,
      onPress: () => ref.current?.toggleOrderedList(),
    },
    {
      key: 'cb',
      icon: 'format-list-checks',
      label: 'Checkboxes',
      active: st?.checkboxList.isActive,
      onPress: () => ref.current?.toggleCheckboxList(false),
    },
    {
      key: 'q',
      icon: 'format-quote-close',
      label: 'Quote',
      active: st?.blockQuote.isActive,
      onPress: () => ref.current?.toggleBlockQuote(),
    },
    // No subpoints in this editor yet: shown greyed so the difference is visible.
    {
      key: 'in',
      icon: 'format-indent-increase',
      label: 'Subpoint (not in this editor)',
      disabled: true,
      onPress: () => {},
    },
  ];
  return (
    <View style={s.flex}>
      <EnrichedTextInput
        ref={ref}
        defaultValue={NATIVE_SAMPLE}
        onChangeState={(e) => setSt(e.nativeEvent)}
        style={s.input}
        htmlStyle={HTML_STYLE}
        textShortcuts={SHORTCUTS}
        placeholder="Write a note"
        placeholderTextColor={color.ink3}
        cursorColor={color.ink}
        selectionColor="rgba(255, 201, 61, 0.45)"
        autoCapitalize="sentences"
      />
      <Toolbar tools={tools} />
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  input: {
    flex: 1,
    paddingHorizontal: SIDE,
    paddingVertical: 12,
    fontFamily: font.regular,
    fontSize: 17,
    lineHeight: 25,
    color: color.ink,
    backgroundColor: color.bg,
  },
});
