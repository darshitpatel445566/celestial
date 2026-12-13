import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type HostInstance } from 'react-native';

import { bump, tick } from '../lib/haptics';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { readableTint } from './colors';
import type { Folder } from './sql';

/** Grey label over a group of rows ("Folders", "Today", "Pinned"). */
export function SectionLabel({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.section}>
      <T v="footMedium" c={color.ink2}>
        {title}
      </T>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8} style={s.sectionAction} accessibilityRole="button">
          <T v="subMedium" c={GOLD_TEXT}>
            {action}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Gold for text on white (the logo yellow is too light to read). */
export const GOLD_TEXT = '#8A6400';

export function folderIcon(f: Pick<Folder, 'kind'>): IconName {
  return f.kind === 'inbox' ? 'inbox-outline' : 'folder-outline';
}

/** A folder's icon wears its colour (Inbox stays gold); a very pale pick is darkened to be seen. */
export function folderTint(f: Pick<Folder, 'kind' | 'color'>): string {
  return f.kind === 'inbox' ? color.yellowDeep : readableTint(f.color);
}

/** A folder in a list: icon, name, how many notes, and an arrow (which opens its subfolders here). */
export function FolderRow({
  icon,
  tint = color.yellowDeep,
  name,
  count,
  depth = 0,
  open,
  onToggle,
  onPress,
  onLongPress,
  rowRef,
}: {
  icon: IconName;
  /** The icon's colour: the folder's own (see folderTint) */
  tint?: string;
  name: string;
  count?: number;
  depth?: number;
  /** Has subfolders: the arrow shows or hides them instead of opening the folder */
  open?: boolean;
  onToggle?: () => void;
  onPress: () => void;
  /** Hold: the folder's options (name and colour, a folder inside, delete) */
  onLongPress?: () => void;
  /** Where its options pop up */
  rowRef?: (node: HostInstance | null) => void;
}) {
  return (
    <View style={[s.folder, { paddingLeft: SIDE + depth * 32 }]}>
      <Pressable
        ref={rowRef}
        onPress={() => {
          tick();
          onPress();
        }}
        onLongPress={
          onLongPress
            ? () => {
                bump();
                onLongPress();
              }
            : undefined
        }
        style={({ pressed }) => [s.folderMain, pressed && s.pressed]}
        accessibilityRole="button"
        accessibilityLabel={count === undefined ? name : `${name}, ${count} ${count === 1 ? 'note' : 'notes'}`}
        accessibilityActions={onLongPress ? [{ name: 'longpress', label: 'Folder options' }] : undefined}
        onAccessibilityAction={(e) => {
          if (e.nativeEvent.actionName === 'longpress') onLongPress?.();
        }}>
        <Icon name={icon} size={21} c={tint} />
        <T v="body" style={s.flex} numberOfLines={1}>
          {name}
        </T>
        {count !== undefined ? (
          <T v="sub" c={color.ink2} tabular>
            {count}
          </T>
        ) : null}
      </Pressable>
      {onToggle ? (
        <Pressable
          onPress={onToggle}
          style={s.arrow}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={open ? 'Hide folders inside' : 'Show folders inside'}>
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={20} c={color.ink2} />
        </Pressable>
      ) : (
        <View style={s.arrow}>
          <Icon name="chevron-right" size={20} c={color.ink3} />
        </View>
      )}
    </View>
  );
}

/**
 * A note in a list: bold title, then its date and the first words, then (when useful) its folder.
 * While several are being picked, a round tick sits on the left (`ticked` true or false).
 */
export function NoteRow({
  title,
  date,
  dateColor = color.ink,
  preview,
  previewNode,
  path,
  ticked,
  onPress,
  onLongPress,
  rowRef,
}: {
  title: string;
  date: string;
  dateColor?: string;
  preview: string;
  /** Drawn instead of the preview text (e.g. search words in bold); `preview` still names it aloud */
  previewNode?: ReactNode;
  path?: string;
  /** Undefined unless picking several */
  ticked?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  /** For a menu that opens beside the row */
  rowRef?: (node: HostInstance | null) => void;
}) {
  const picking = ticked !== undefined;
  return (
    <Pressable
      ref={rowRef}
      onPress={onPress}
      onLongPress={
        onLongPress
          ? () => {
              bump();
              onLongPress();
            }
          : undefined
      }
      style={({ pressed }) => [s.note, picking && s.notePicking, pressed && s.pressed]}
      accessibilityRole={picking ? 'checkbox' : 'button'}
      accessibilityState={picking ? { checked: !!ticked } : undefined}
      accessibilityLabel={`${title}. ${date}. ${preview}${path ? `. In ${path}` : ''}`}
      accessibilityActions={onLongPress && !picking ? [{ name: 'longpress', label: 'Note options' }] : undefined}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'longpress') onLongPress?.();
      }}>
      {picking ? (
        <View style={[s.tick, ticked && s.tickOn]}>
          {ticked ? <Icon name="check" size={16} c={color.ink} /> : null}
        </View>
      ) : null}
      <View style={s.noteText}>
        <T v="headline" numberOfLines={1}>
          {title}
        </T>
        <T v="sub" c={color.ink2} numberOfLines={2}>
          <T v="sub" c={dateColor}>
            {date}
          </T>
          {previewNode ? '  ' : preview ? `  ${preview}` : ''}
          {previewNode ?? null}
        </T>
        {path ? (
          <View style={s.path}>
            <Icon name="folder-outline" size={14} c={color.ink2} />
            <T v="foot" c={color.ink2} numberOfLines={1} style={s.flex}>
              {path}
            </T>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { backgroundColor: color.fill },
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 18,
    paddingBottom: 4,
    paddingLeft: SIDE,
    paddingRight: SIDE - 8,
    minHeight: 44,
  },
  sectionAction: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8 },
  folder: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
    paddingRight: 8,
  },
  folderMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50 },
  arrow: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: SIDE,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
    // Opaque, so a swipe's colour shows only beside the row.
    backgroundColor: color.bg,
  },
  notePicking: { paddingLeft: SIDE - 6 },
  noteText: { flex: 1, gap: 2 },
  tick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: color.ink3,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tickOn: { backgroundColor: color.yellow, borderColor: color.yellow },
  path: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
});
