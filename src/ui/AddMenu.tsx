import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { bump, tick } from '../lib/haptics';
import { Icon, type IconName } from './Icon';
import { useReadingBarSpace } from './ReadAloud';
import { T } from './Text';
import { color } from './theme';

export type AddChoice = 'note' | 'voice' | 'photo' | 'template' | 'reminder' | 'alarm';

/**
 * A new note's page params for a note choice: a voice note opens the recorder, a photo note the
 * camera, From template the list of templates.
 */
export function newNoteParams(choice: 'note' | 'voice' | 'photo' | 'template'): { attach?: string; template?: string } {
  if (choice === 'voice') return { attach: 'record' };
  if (choice === 'photo') return { attach: 'camera' };
  if (choice === 'template') return { template: 'pick' };
  return {};
}

/** Scan to PDF opens its own screen, so the pages that show the + don't handle it. */
type Choice = AddChoice | 'pdf';

/** Yellow: notes and what goes into them. Blue: alarms and reminders (things with a time). */
type Row = { key: Choice; label: string; icon: IconName; kind: 'note' | 'time'; say: string };

/**
 * Top to bottom; the most used sit lowest, nearest the thumb: Alarm, then Reminder, then Note.
 * A thin line parts the notes from the alarms and reminders.
 */
function rows(noteFolder: string): Row[][] {
  return [
    [
      { key: 'pdf', label: 'Scan to PDF', icon: 'file-pdf-box', kind: 'note', say: 'From the camera or photos' },
      { key: 'photo', label: 'Photo note', icon: 'camera-outline', kind: 'note', say: `Camera; lands in ${noteFolder}` },
      { key: 'voice', label: 'Voice note', icon: 'microphone-outline', kind: 'note', say: `Record; lands in ${noteFolder}` },
      { key: 'template', label: 'From template', icon: 'file-document-multiple-outline', kind: 'note', say: 'Meeting, call log, daily review…' },
      { key: 'note', label: 'Note', icon: 'note-text-outline', kind: 'note', say: `Lands in ${noteFolder}` },
    ],
    [
      { key: 'reminder', label: 'Reminder', icon: 'bell-outline', kind: 'time', say: 'A notification, or tick to ring' },
      { key: 'alarm', label: 'Alarm', icon: 'alarm', kind: 'time', say: 'Always rings, even on silent' },
    ],
  ];
}

/** The card of choices, above whatever opened it. */
export function AddChoices({
  visible,
  bottom,
  noteFolder,
  onPick,
  onClose,
  children,
}: {
  visible: boolean;
  /** Distance of the card's bottom edge from the screen's bottom */
  bottom: number;
  noteFolder: string;
  onPick: (choice: Choice) => void;
  onClose: () => void;
  /** Drawn on top of the dimmed screen, e.g. the + button turned into × */
  children?: React.ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(100)} style={StyleSheet.absoluteFill}>
        <Pressable style={[StyleSheet.absoluteFill, s.dim]} onPress={onClose} accessibilityLabel="Close menu" />
      </Animated.View>
      <Animated.View entering={FadeIn.duration(140)} style={[s.card, { bottom }]} accessibilityRole="menu">
        {rows(noteFolder).map((group, gi) => (
          <View key={gi} style={gi > 0 && s.group}>
            {group.map((r) => (
              <MenuItem
                key={r.key}
                label={r.label}
                icon={r.icon}
                kind={r.kind}
                say={r.say}
                onPress={() => {
                  tick();
                  onClose();
                  onPick(r.key);
                }}
              />
            ))}
          </View>
        ))}
      </Animated.View>
      {children}
    </Modal>
  );
}

/**
 * One choice in a + menu: a round tile in its kind's colour (yellow for notes and what goes into
 * them, blue for alarms and reminders) and a short name. `say` is read aloud only. `trailing`: an
 * extra button at the row's end (the note's Photo row has the camera there).
 */
export function MenuItem({
  label,
  icon,
  kind,
  say,
  onPress,
  trailing,
}: {
  label: string;
  icon: IconName;
  kind: 'note' | 'time';
  say?: string;
  onPress: () => void;
  trailing?: React.ReactNode;
}) {
  const time = kind === 'time';
  return (
    <View style={s.rowWrap}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [s.row, pressed && s.pressed]}
        accessibilityRole="menuitem"
        accessibilityLabel={say ? `${label}. ${say}` : label}>
        <View style={[s.icon, { backgroundColor: time ? color.blueSoft : color.yellowSoft }]}>
          <Icon name={icon} size={20} c={time ? color.blue : color.ink} />
        </View>
        <T v="body" style={s.text}>
          {label}
        </T>
      </Pressable>
      {trailing}
    </View>
  );
}

/** The yellow + at the bottom right: Note, Reminder, Alarm, Voice note, Photo note, Scan to PDF. Turns into × while open. */
export function AddButton({
  bottom,
  noteFolder = 'Inbox',
  onPick,
}: {
  /** Distance of the button from the screen's bottom */
  bottom: number;
  noteFolder?: string;
  onPick: (choice: AddChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  // Above the Read aloud bar while something is being read.
  const lifted = bottom + useReadingBarSpace();
  const button = (isOpen: boolean) => (
    <Plus
      bottom={lifted}
      open={isOpen}
      onPress={() => {
        bump();
        setOpen(!isOpen);
      }}
    />
  );
  return (
    <>
      {button(false)}
      <AddChoices
        visible={open}
        bottom={lifted + 72}
        noteFolder={noteFolder}
        onPick={(c) => (c === 'pdf' ? router.push('/pdf') : onPick(c))}
        onClose={() => setOpen(false)}>
        {button(true)}
      </AddChoices>
    </>
  );
}

function Plus({ bottom, open, onPress }: { bottom: number; open: boolean; onPress: () => void }) {
  const turn = useAnimatedStyle(() => ({ transform: [{ rotate: withTiming(open ? '45deg' : '0deg', { duration: 160 }) }] }));
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={open ? 'Close' : 'New note, reminder, alarm, voice note, photo note or PDF scan'}
      accessibilityRole="button"
      style={({ pressed }) => [s.fab, { bottom }, pressed && s.fabPressed]}>
      <Animated.View style={turn}>
        <Icon name="plus" size={30} c={color.ink} />
      </Animated.View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  dim: { backgroundColor: 'rgba(29,27,58,0.18)' },
  card: {
    position: 'absolute',
    right: 20,
    width: 270,
    backgroundColor: color.bg,
    borderRadius: 16,
    paddingVertical: 6,
    elevation: 8,
    shadowColor: color.ink,
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
  },
  group: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, marginTop: 6, paddingTop: 6 },
  rowWrap: { flexDirection: 'row', alignItems: 'center' },
  row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingHorizontal: 16 },
  pressed: { backgroundColor: color.fill },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  fab: {
    position: 'absolute',
    right: 20,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: color.yellow,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: color.ink,
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  fabPressed: { backgroundColor: color.yellowDeep },
});
