import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Chip, Sheet } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import type { NoteRow } from './sql';
import { templateName, templateParts } from './templates';

/** "Agenda, Notes, Decisions, Actions": what a template has in it. */
const partsLine = (t: NoteRow) =>
  templateParts(t.html)
    .map((p) => p.title)
    .join(', ') || t.text.split('\n').filter(Boolean).slice(0, 3).join(', ');

/**
 * On a new, empty note: the templates (most used first) as chips under the header. Tapping one
 * fills the note from it; they go once you type.
 */
export function TemplateChips({ templates, onPick }: { templates: NoteRow[]; onPick: (t: NoteRow) => void }) {
  if (!templates.length) return null;
  return (
    <ScrollView
      horizontal
      // A tap on a chip mustn't first close the keyboard.
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      style={s.chipsBar}
      contentContainerStyle={s.chips}>
      <T v="foot" c={color.ink2}>
        Start from
      </T>
      {templates.map((t) => (
        <Chip key={t.id} small icon="file-document-outline" label={templateName(t)} onPress={() => onPick(t)} />
      ))}
    </ScrollView>
  );
}

function NoTemplates() {
  return (
    <T v="sub" c={color.ink2} style={s.empty}>
      No templates yet. Write one in the Templates folder (at the bottom of Folders), or use ⋯ → Save as template on any note.
    </T>
  );
}

/** From template (the yellow +): which template the new note starts from. */
export function TemplatePickSheet({
  visible,
  templates,
  onPick,
  onClose,
}: {
  visible: boolean;
  templates: NoteRow[];
  onPick: (t: NoteRow) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Start from a template">
      <ScrollView style={s.list} keyboardShouldPersistTaps="always">
        {templates.map((t) => (
          <Pressable
            key={t.id}
            onPress={() => onPick(t)}
            style={({ pressed }) => [s.row, pressed && s.pressed]}
            accessibilityRole="button">
            <Icon name="file-document-outline" size={22} c={color.ink} />
            <View style={s.flex}>
              <T v="body" numberOfLines={1}>
                {templateName(t)}
              </T>
              <T v="foot" c={color.ink2} numberOfLines={1}>
                {partsLine(t)}
              </T>
            </View>
          </Pressable>
        ))}
        {templates.length ? null : <NoTemplates />}
      </ScrollView>
    </Sheet>
  );
}

/**
 * A note's + → Template: each template (all of it) and its parts (a heading and what is under it).
 * The chosen one goes in at the cursor.
 */
export function TemplatePartSheet({
  visible,
  templates,
  onPick,
  onClose,
}: {
  visible: boolean;
  templates: NoteRow[];
  /** `part` -1 is the whole template (without its title). */
  onPick: (t: NoteRow, part: number) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Add from a template">
      {templates.length ? (
        <T v="foot" c={color.ink2} style={s.hint}>
          A whole template or one of its parts, where the cursor is.
        </T>
      ) : null}
      <ScrollView style={s.list} keyboardShouldPersistTaps="always">
        {templates.map((t) => {
          const parts = templateParts(t.html);
          const top = Math.min(...parts.map((p) => p.level), 3);
          return (
            <View key={t.id} style={s.group}>
              <Pressable
                onPress={() => onPick(t, -1)}
                style={({ pressed }) => [s.row, pressed && s.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`All of ${templateName(t)}`}>
                <Icon name="file-document-outline" size={22} c={color.ink} />
                <T v="headline" numberOfLines={1} style={s.flex}>
                  {templateName(t)}
                </T>
                <T v="foot" c={color.ink2}>
                  All of it
                </T>
              </Pressable>
              {parts.map((p, i) => (
                <Pressable
                  key={`${t.id}-${i}`}
                  onPress={() => onPick(t, i)}
                  style={({ pressed }) => [s.partRow, { paddingLeft: SIDE + 38 + (p.level - top) * 18 }, pressed && s.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`${p.title}, from ${templateName(t)}`}>
                  <T v="body" numberOfLines={1} style={s.flex}>
                    {p.title}
                  </T>
                </Pressable>
              ))}
            </View>
          );
        })}
        {templates.length ? null : <NoTemplates />}
      </ScrollView>
    </Sheet>
  );
}

const s = StyleSheet.create({
  chipsBar: { flexGrow: 0 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: SIDE, paddingVertical: 6 },
  list: { maxHeight: 480 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: SIDE },
  partRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: SIDE },
  group: { paddingBottom: 6 },
  pressed: { backgroundColor: color.fill },
  hint: { paddingHorizontal: SIDE, paddingBottom: 6 },
  empty: { paddingHorizontal: SIDE, paddingVertical: 16 },
  flex: { flex: 1 },
});
