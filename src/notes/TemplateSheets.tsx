import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Chip, Sheet } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { SearchField } from '../ui/SearchField';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import type { NoteRow } from './sql';
import { matchTemplates, mostUsedParts, templateName, templateParts } from './templates';
import { partUse } from './templateUse';

/** "Agenda, Notes, Decisions, Actions": what a template has in it. */
const partsLine = (t: NoteRow) =>
  templateParts(t.html)
    .map((p) => p.title)
    .join(', ') || t.text.split('\n').filter(Boolean).slice(0, 3).join(', ');

/** The row of template chips: its height, so the quick card can make room for it. */
export const CHIPS_H = 44;

/**
 * On an empty note (nothing in it at all): the templates (most used first) as chips. Tapping one
 * fills the note from it; they go once you type and come back if the note is emptied again.
 * `inset`: the row's side margin (the quick card's is narrower than a page's).
 */
export function TemplateChips({
  templates,
  onPick,
  inset = SIDE,
}: {
  templates: NoteRow[];
  onPick: (t: NoteRow) => void;
  inset?: number;
}) {
  if (!templates.length) return null;
  return (
    <ScrollView
      horizontal
      // A tap on a chip mustn't first close the keyboard.
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      style={s.chipsBar}
      contentContainerStyle={[s.chips, { paddingHorizontal: inset }]}>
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

function NoMatch({ query }: { query: string }) {
  return (
    <T v="sub" c={color.ink2} style={s.empty}>
      No template or part called “{query.trim()}”.
    </T>
  );
}

/** From template (the yellow +, or Start from): which template the new note starts from. */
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
  const [query, setQuery] = useState('');
  const found = useMemo(() => matchTemplates(templates, query), [templates, query]);
  const close = () => {
    setQuery('');
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={close} title="Start from a template">
      {templates.length ? <SearchField value={query} onChange={setQuery} placeholder="Find a template" style={s.search} /> : null}
      <ScrollView style={s.list} keyboardShouldPersistTaps="always">
        {found.map(({ t }) => (
          <Pressable
            key={t.id}
            onPress={() => {
              setQuery('');
              onPick(t);
            }}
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
        {!templates.length ? <NoTemplates /> : !found.length ? <NoMatch query={query} /> : null}
      </ScrollView>
    </Sheet>
  );
}

/**
 * A note's + → Template (and the quick card's template button): the parts used most, then each
 * template (all of it) and its parts (a heading and what is under it), most used templates first.
 * A search finds templates and parts by name. The chosen one goes in at the cursor.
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
  const [query, setQuery] = useState('');
  const found = useMemo(() => matchTemplates(templates, query), [templates, query]);
  // Read again each time the sheet opens, so what was just used counts.
  const used = useMemo(() => (visible ? mostUsedParts(templates, partUse()) : []), [templates, visible]);
  const searching = !!query.trim();
  const pick = (t: NoteRow, part: number) => {
    setQuery('');
    onPick(t, part);
  };
  const close = () => {
    setQuery('');
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={close} title="Add from a template">
      {templates.length ? (
        <>
          <SearchField value={query} onChange={setQuery} placeholder="Find a template or part" style={s.search} />
          {searching ? null : (
            <T v="foot" c={color.ink2} style={s.hint}>
              A whole template or one of its parts, where the cursor is.
            </T>
          )}
        </>
      ) : null}
      <ScrollView style={s.list} keyboardShouldPersistTaps="always">
        {!searching && used.length ? (
          <View style={s.group}>
            <T v="footMedium" c={color.ink2} style={s.label}>
              Most used
            </T>
            {used.map((u) => (
              <Pressable
                key={`${u.t.id}:${u.index}`}
                onPress={() => pick(u.t, u.index)}
                style={({ pressed }) => [s.usedRow, pressed && s.pressed]}
                accessibilityRole="button"
                accessibilityLabel={u.index < 0 ? `All of ${templateName(u.t)}` : `${u.title}, from ${templateName(u.t)}`}>
                <Icon name="history" size={20} c={color.ink2} />
                <T v="body" numberOfLines={1} style={s.flex}>
                  {u.index < 0 ? 'All of it' : u.title}
                </T>
                <T v="foot" c={color.ink2} numberOfLines={1} style={s.usedFrom}>
                  {templateName(u.t)}
                </T>
              </Pressable>
            ))}
            <View style={s.rule} />
          </View>
        ) : null}
        {found.map(({ t, parts }) => {
          const top = Math.min(...parts.map((p) => p.part.level), 3);
          return (
            <View key={t.id} style={s.group}>
              <Pressable
                onPress={() => pick(t, -1)}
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
              {parts.map(({ part, index }) => (
                <Pressable
                  key={`${t.id}-${index}`}
                  onPress={() => pick(t, index)}
                  style={({ pressed }) => [s.partRow, { paddingLeft: SIDE + 38 + (part.level - top) * 18 }, pressed && s.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`${part.title}, from ${templateName(t)}`}>
                  <T v="body" numberOfLines={1} style={s.flex}>
                    {part.title}
                  </T>
                </Pressable>
              ))}
            </View>
          );
        })}
        {!templates.length ? <NoTemplates /> : !found.length ? <NoMatch query={query} /> : null}
      </ScrollView>
    </Sheet>
  );
}

const s = StyleSheet.create({
  chipsBar: { flexGrow: 0, height: CHIPS_H },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  // The sheet has its own side margin; the box lines up with its title.
  search: { marginHorizontal: 0, marginTop: 0, marginBottom: 8 },
  // Shrinks with the keyboard up, so the search box stays in view.
  list: { maxHeight: 480, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: SIDE },
  partRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: SIDE },
  usedRow: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 46, paddingHorizontal: SIDE },
  usedFrom: { maxWidth: '40%' },
  label: { paddingHorizontal: SIDE, paddingTop: 4, paddingBottom: 4 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginTop: 6, marginHorizontal: SIDE },
  group: { paddingBottom: 6 },
  pressed: { backgroundColor: color.fill },
  hint: { paddingHorizontal: SIDE, paddingBottom: 6 },
  empty: { paddingHorizontal: SIDE, paddingVertical: 16 },
  flex: { flex: 1 },
});
