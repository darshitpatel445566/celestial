import { useRef, useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';

import type { HighlightNote } from './editor/protocol';
import { Button, Sheet } from '../ui/controls';
import { T } from '../ui/Text';
import { color, font } from '../ui/theme';

/** The highlight colours, a shade deeper than in the note, for the bar beside the quoted words. */
const BAR: Record<string, string> = {
  yellow: '#F5D86A',
  green: '#9FDC90',
  blue: '#A9CBFF',
  pink: '#FFADC9',
  purple: '#CBB3FF',
};

/**
 * The note on a highlight: the highlighted words, and what you wrote about them. Save keeps it
 * (an empty note removes it); a deleted note's highlights can be read but not changed.
 */
export function HighlightNoteSheet({
  note,
  onSave,
  onClose,
}: {
  note: HighlightNote | null;
  onSave: (id: string, text: string) => void;
  onClose: () => void;
}) {
  const input = useRef<TextInputInstance | null>(null);
  const [text, setText] = useState('');
  // Fresh each time it opens for a highlight.
  const [openFor, setOpenFor] = useState<string | null>(null);
  if ((note?.id ?? null) !== openFor) {
    setOpenFor(note?.id ?? null);
    setText(note?.note ?? '');
  }
  const had = !!note?.note;
  const editable = !!note?.editable;
  const changed = text.trim() !== (note?.note ?? '').trim();
  return (
    <Sheet
      visible={!!note}
      onClose={onClose}
      title={had ? 'Note on this highlight' : 'Write a note'}
      onShow={() => {
        if (editable) setTimeout(() => input.current?.focus(), 60);
      }}>
      {note ? (
        <View style={s.body}>
          <View style={[s.quote, { borderLeftColor: BAR[note.color] ?? BAR.yellow }]}>
            <T v="sub" c={color.ink2} numberOfLines={4}>
              {note.text}
            </T>
          </View>
          {editable ? (
            <TextInput
              ref={input}
              value={text}
              onChangeText={setText}
              multiline
              placeholder="Write a note…"
              placeholderTextColor={color.ink3}
              style={s.input}
              textAlignVertical="top"
              accessibilityLabel="Note on this highlight"
            />
          ) : (
            <T v="body">{note.note || 'No note on this highlight.'}</T>
          )}
          {editable ? (
            <View style={s.buttons}>
              {had ? (
                <Button label="Delete note" kind="danger" onPress={() => onSave(note.id, '')} style={s.flex} />
              ) : null}
              <Button label="Save" onPress={() => onSave(note.id, text)} disabled={!changed} style={s.flex} />
            </View>
          ) : null}
        </View>
      ) : null}
    </Sheet>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  body: { gap: 12, paddingTop: 4 },
  quote: { borderLeftWidth: 4, borderRadius: 2, paddingLeft: 12, paddingVertical: 2 },
  input: {
    minHeight: 96,
    maxHeight: 220,
    padding: 12,
    borderRadius: 12,
    backgroundColor: color.fill,
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 22,
    color: color.ink,
  },
  buttons: { flexDirection: 'row', gap: 10 },
});
