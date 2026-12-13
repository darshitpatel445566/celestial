import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { bump, tick } from '../lib/haptics';
import { Icon, type IconName } from './Icon';
import { useReadingBarSpace } from './ReadAloud';
import { T } from './Text';
import { color } from './theme';

export type AddChoice = 'note' | 'voice' | 'photo' | 'reminder' | 'alarm';

/** A new note's page params for a note choice: a voice note opens the recorder, a photo note the camera. */
export function newNoteParams(choice: 'note' | 'voice' | 'photo'): { attach?: string } {
  if (choice === 'voice') return { attach: 'record' };
  if (choice === 'photo') return { attach: 'camera' };
  return {};
}

/** Scan to PDF opens its own screen, so the pages that show the + don't handle it. */
type Choice = AddChoice | 'pdf';

type Row = { key: Choice; label: string; sub: string; icon: IconName; iconColor: string; bg: string };

/** Where a new note will land, shown under "Note". */
function rows(noteFolder: string): Row[] {
  return [
    { key: 'note', label: 'Note', sub: `Lands in ${noteFolder}`, icon: 'note-text-outline', iconColor: color.ink, bg: color.yellowSoft },
    {
      key: 'reminder',
      label: 'Reminder',
      sub: 'A notification, or tick to ring',
      icon: 'bell-outline',
      iconColor: color.blue,
      bg: color.blueSoft,
    },
    { key: 'alarm', label: 'Alarm', sub: 'Always rings, even on silent', icon: 'alarm', iconColor: color.ink, bg: color.fill },
    {
      key: 'voice',
      label: 'Voice note',
      sub: `Record; lands in ${noteFolder}`,
      icon: 'microphone-outline',
      iconColor: color.ink,
      bg: color.yellowSoft,
    },
    {
      key: 'photo',
      label: 'Photo note',
      sub: `Camera; lands in ${noteFolder}`,
      icon: 'camera-outline',
      iconColor: color.ink,
      bg: color.yellowSoft,
    },
    {
      key: 'pdf',
      label: 'Scan to PDF',
      sub: 'From the camera or photos',
      icon: 'file-pdf-box',
      iconColor: color.ink,
      bg: color.fill,
    },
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
        {rows(noteFolder).map((r) => (
          <Pressable
            key={r.key}
            onPress={() => {
              tick();
              onClose();
              onPick(r.key);
            }}
            style={({ pressed }) => [s.row, pressed && s.pressed]}
            accessibilityRole="menuitem"
            accessibilityLabel={`${r.label}. ${r.sub}`}>
            <View style={[s.icon, { backgroundColor: r.bg }]}>
              <Icon name={r.icon} size={20} c={r.iconColor} />
            </View>
            <View style={s.text}>
              <T v="body">{r.label}</T>
              <T v="foot" c={color.ink2} numberOfLines={1}>
                {r.sub}
              </T>
            </View>
          </Pressable>
        ))}
      </Animated.View>
      {children}
    </Modal>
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingHorizontal: 16 },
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
