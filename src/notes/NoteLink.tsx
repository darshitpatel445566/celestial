import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { tick } from '../lib/haptics';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import { displayTitle } from './model';
import { getNote } from './sql';
import { notesDb } from './store';

/**
 * In an alarm's or reminder's editor: the note it was made from. Tapping opens the note, except
 * when the editor was opened from that note (`fromNote`): Back goes there already, and a second
 * copy of the same note open at once could overwrite its newer words.
 */
export function NoteLink({ noteId, fromNote, from }: { noteId: string; fromNote: boolean; from: string }) {
  const [title, setTitle] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    notesDb()
      .then((db) => getNote(db, noteId))
      .then((n) => {
        if (alive) setTitle(n && n.deletedAt === null ? displayTitle(n) : '');
      })
      .catch(() => {
        if (alive) setTitle('');
      });
    return () => {
      alive = false;
    };
  }, [noteId]);
  if (title === null) return null;
  if (!title) {
    return (
      <View style={s.chip}>
        <Icon name="note-off-outline" size={16} c={color.ink2} />
        <T v="foot" c={color.ink2}>
          Made from a note that was deleted
        </T>
      </View>
    );
  }
  const content = (
    <>
      <Icon name="note-text-outline" size={16} c={color.ink} />
      <T v="footMedium" numberOfLines={1} style={s.title}>
        {title}
      </T>
      {fromNote ? null : <Icon name="chevron-right" size={16} c={color.ink2} />}
    </>
  );
  if (fromNote) {
    return (
      <View style={s.chip} accessibilityLabel={`About the note ${title}`}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={() => {
        tick();
        router.push({ pathname: '/note', params: { id: noteId, from } });
      }}
      style={({ pressed }) => [s.chip, pressed && s.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`About the note ${title}. Open it`}>
      {content}
    </Pressable>
  );
}

const s = StyleSheet.create({
  chip: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: 16,
    backgroundColor: color.fill,
    marginBottom: 8,
  },
  pressed: { backgroundColor: color.fillStrong },
  title: { flexShrink: 1 },
});
