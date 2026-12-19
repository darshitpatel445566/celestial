import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type TextStyle, type ViewStyle } from 'react-native';

import { tick } from '../lib/haptics';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, font } from '../ui/theme';
import type { BlockStyle, CelState, ListKind, MarkName, NoteFont } from './editor/protocol';

export const BAR_H = 52;

/** Buttons before the one at the right end (blue + or Send), without the voice and template buttons. */
const TOOLS = 7;

/**
 * The bar under a note while typing: Format, checklist, quote, Move (its small row: move left or
 * right, or cell to cell in a table), record a voice note, table, undo, redo, then the note's blue +
 * (the quick card has a template button after table, and Send at the end). The same bar in a note
 * and in the quick card. Buttons are as big as the width allows; on a narrow phone the row scrolls
 * sideways and the end button stays put.
 */
export function EditorBar({
  formatOpen,
  canUndo,
  canRedo,
  checklistOn,
  quoteOn,
  inTable,
  onFormat,
  onChecklist,
  onQuote,
  onIndent,
  onRecord,
  onTable,
  onTemplate,
  onUndo,
  onRedo,
  trailing,
  plain,
}: {
  formatOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  checklistOn: boolean;
  quoteOn: boolean;
  /** The caret is in a table: ⊞ shows on, and the arrows go cell to cell */
  inTable: boolean;
  onFormat: () => void;
  onChecklist: () => void;
  onQuote: () => void;
  onIndent: (dir: 1 | -1) => void;
  /** Records a voice note into the note (where the cursor is) */
  onRecord?: () => void;
  onTable: () => void;
  /** The quick card's template button (a note has Template in its blue + instead) */
  onTemplate?: () => void;
  onUndo: () => void;
  onRedo: () => void;
  /** At the right end: the note's blue +, or the quick card's Send */
  trailing?: React.ReactNode;
  /** No line or background: inside the quick card */
  plain?: boolean;
}) {
  const { width } = useWindowDimensions();
  // The quick card is 20 narrower than the screen; the end button takes 44 and a gap.
  const room = width - (plain ? 20 + 12 : 20) - (trailing ? 50 : 0);
  const tools = TOOLS + (onRecord ? 1 : 0) + (onTemplate ? 1 : 0);
  const size = Math.max(34, Math.min(44, Math.floor(room / tools)));
  const btn = { width: size };
  // Move: its own small row in the bar (left and right, or cell to cell), until closed.
  const [moving, setMoving] = useState(false);
  return (
    <View style={[s.bar, plain && s.barPlain]} accessibilityRole="toolbar" accessibilityLabel="Edit this note">
      {moving ? (
        <View style={s.moveRow}>
          <BarButton label="Back to all the buttons" onPress={() => setMoving(false)} style={btn}>
            <Icon name="close" size={22} c={color.ink} />
          </BarButton>
          <BarButton label={inTable ? 'Previous cell' : 'Move left'} onPress={() => onIndent(-1)} style={s.moveBtn}>
            <Icon name="format-indent-decrease" size={22} c={color.ink} />
            <T v="sub">{inTable ? 'Previous cell' : 'Move left'}</T>
          </BarButton>
          <BarButton label={inTable ? 'Next cell' : 'Move right'} onPress={() => onIndent(1)} style={s.moveBtn}>
            <Icon name="format-indent-increase" size={22} c={color.ink} />
            <T v="sub">{inTable ? 'Next cell' : 'Move right'}</T>
          </BarButton>
        </View>
      ) : (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        style={s.toolsScroll}
        contentContainerStyle={s.tools}>
        <BarButton label="Text format" on={formatOpen} onPress={onFormat} style={btn}>
          <T v="headline" style={s.aa}>
            Aa
          </T>
        </BarButton>
        <BarButton label="Checklist" on={checklistOn} onPress={onChecklist} style={btn}>
          <Icon name="checkbox-marked-outline" size={22} c={color.ink} />
        </BarButton>
        <BarButton label="Quote" on={quoteOn} onPress={onQuote} style={btn}>
          <Icon name="format-quote-open" size={22} c={color.ink} />
        </BarButton>
        <BarButton label={inTable ? 'Previous or next cell' : 'Move left or right'} onPress={() => setMoving(true)} style={btn}>
          <Icon name="format-indent-increase" size={22} c={color.ink} />
        </BarButton>
        {onRecord ? (
          <BarButton label="Record a voice note" onPress={onRecord} style={btn}>
            <Icon name="microphone-outline" size={22} c={color.ink} />
          </BarButton>
        ) : null}
        <BarButton label="Add a table" on={inTable} onPress={onTable} style={btn}>
          <Icon name="table-large-plus" size={22} c={color.ink} />
        </BarButton>
        {onTemplate ? (
          <BarButton label="Add from a template" onPress={onTemplate} style={btn}>
            <Icon name="file-document-multiple-outline" size={22} c={color.ink} />
          </BarButton>
        ) : null}
        <BarButton label="Undo" disabled={!canUndo} onPress={onUndo} style={btn}>
          <Icon name="undo-variant" size={22} c={color.ink} />
        </BarButton>
        <BarButton label="Redo" disabled={!canRedo} onPress={onRedo} style={btn}>
          <Icon name="redo-variant" size={22} c={color.ink} />
        </BarButton>
      </ScrollView>
      )}
      {trailing ? <View style={s.trailing}>{trailing}</View> : null}
    </View>
  );
}

function BarButton({
  label,
  on,
  disabled,
  onPress,
  style,
  children,
}: {
  label: string;
  on?: boolean;
  disabled?: boolean;
  onPress: () => void;
  style?: { width: number } | ViewStyle;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={() => {
        tick();
        onPress();
      }}
      disabled={disabled}
      style={({ pressed }) => [s.btn, style, on && s.btnOn, pressed && s.btnPressed, disabled && s.off]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!on, disabled: !!disabled }}>
      {children}
    </Pressable>
  );
}

/**
 * While reading a note: no bar, just two round buttons floating at the bottom right: Share
 * (export joins it in Stage 4) and the note's blue +. Tap the text to type again.
 */
export function ReadButtons({ bottom, onShare, plus }: { bottom: number; onShare: () => void; plus: React.ReactNode }) {
  return (
    <View style={[s.readButtons, { bottom }]} pointerEvents="box-none">
      <Pressable
        onPress={() => {
          tick();
          onShare();
        }}
        style={({ pressed }) => [s.shareFab, pressed && s.shareFabPressed]}
        accessibilityRole="button"
        accessibilityLabel="Share this note">
        <Icon name="share-variant-outline" size={22} c={color.ink} />
      </Pressable>
      {plus}
    </View>
  );
}

/** Under a note opened from Recently deleted: how long it stays, Recover, Delete now. */
export function DeletedBar({
  folder,
  daysLeft,
  onRecover,
  onDelete,
}: {
  folder: string;
  daysLeft: number;
  onRecover: () => void;
  onDelete: () => void;
}) {
  return (
    <View style={s.deleted}>
      <T v="foot" c={daysLeft <= 3 ? color.red : color.ink2} style={s.deletedLine}>
        Gone for good in {daysLeft} {daysLeft === 1 ? 'day' : 'days'}. Recover puts it back in {folder}.
      </T>
      <View style={s.deletedRow}>
        <Pressable
          onPress={() => {
            tick();
            onRecover();
          }}
          style={({ pressed }) => [s.recover, pressed && s.goldPressed]}
          accessibilityRole="button">
          <Icon name="restore" size={20} c={color.ink} />
          <T v="headline" numberOfLines={1} style={s.flexShrink}>
            Recover
          </T>
        </Pressable>
        <Pressable
          onPress={onDelete}
          style={({ pressed }) => [s.eraseBtn, pressed && s.btnPressed]}
          accessibilityRole="button">
          <T v="headline" c={color.red}>
            Delete now
          </T>
        </Pressable>
      </View>
    </View>
  );
}

const STYLES: { key: BlockStyle; label: string; text: TextStyle }[] = [
  { key: 'title', label: 'Title', text: { fontFamily: font.semibold, fontSize: 17 } },
  { key: 'heading', label: 'Heading', text: { fontFamily: font.semibold, fontSize: 15 } },
  { key: 'subheading', label: 'Subheading', text: { fontFamily: font.semibold, fontSize: 14 } },
  { key: 'body', label: 'Body', text: { fontFamily: font.regular, fontSize: 14 } },
];

const MARKS: { key: MarkName; label: string; text: TextStyle }[] = [
  { key: 'bold', label: 'Bold', text: { fontFamily: font.semibold } },
  { key: 'italic', label: 'Italic', text: { fontStyle: 'italic' } },
  { key: 'underline', label: 'Underline', text: { textDecorationLine: 'underline' } },
  { key: 'strike', label: 'Strikethrough', text: { textDecorationLine: 'line-through' } },
];

const LISTS: { key: ListKind | 'quote'; label: string; mark?: string; icon?: IconName }[] = [
  { key: 'bullet', label: 'Bulleted list', mark: '•' },
  { key: 'ordered', label: 'Numbered list', mark: '1.' },
  { key: 'dash', label: 'Dashed list', mark: '–' },
  { key: 'task', label: 'Checklist', icon: 'checkbox-marked-outline' },
  { key: 'quote', label: 'Quote', icon: 'format-quote-open' },
];

const FONTS: { key: NoteFont; label: string; family: string }[] = [
  { key: 'sans', label: 'Inter', family: font.regular },
  { key: 'serif', label: 'Serif', family: 'serif' },
  { key: 'mono', label: 'Mono', family: 'monospace' },
];

/**
 * Where the keyboard was: line style, bold/italic/underline/strike, the four kinds of list, and
 * the note's font. The highlighted words stay highlighted in the note while this is open.
 */
export function FormatPanel({
  height,
  state,
  onStyle,
  onMark,
  onList,
  onQuote,
  onFont,
  onClose,
}: {
  height: number;
  state: Partial<CelState>;
  onStyle: (style: BlockStyle) => void;
  onMark: (mark: MarkName) => void;
  onList: (kind: ListKind) => void;
  onQuote: () => void;
  onFont: (font: NoteFont) => void;
  onClose: () => void;
}) {
  // In the note's title only lists work (they start on the next line).
  const inTitle = state.celStyle === null;
  const marks = state.celMarks ?? [];
  // Nine buttons in one row: as big as the screen allows, 40 at most.
  const { width } = useWindowDimensions();
  const size = Math.max(32, Math.min(40, Math.floor((width - 32 - 12) / 9)));
  const btn = { width: size, height: 40 };
  return (
    <View style={[s.panel, { height }]}>
      <View style={s.panelHead}>
        <T v="subMedium" style={s.bold}>
          Format
        </T>
        <Pressable onPress={onClose} style={s.close} hitSlop={6} accessibilityRole="button" accessibilityLabel="Close format">
          <Icon name="close" size={18} c={color.ink} />
        </Pressable>
      </View>
      <View style={s.styles}>
        {STYLES.map((st) => (
          <Pressable
            key={st.key}
            disabled={inTitle}
            onPress={() => {
              tick();
              onStyle(st.key);
            }}
            style={({ pressed }) => [
              s.styleBtn,
              state.celStyle === st.key && s.gold,
              pressed && s.pressed,
              inTitle && s.off,
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: state.celStyle === st.key, disabled: inTitle }}>
            <T v="body" style={st.text}>
              {st.label}
            </T>
          </Pressable>
        ))}
      </View>
      <View style={s.groups}>
        <View style={[s.group, inTitle && s.off]}>
          {MARKS.map((m) => (
            <Pressable
              key={m.key}
              disabled={inTitle}
              onPress={() => {
                tick();
                onMark(m.key);
              }}
              style={({ pressed }) => [s.groupBtn, btn, marks.includes(m.key) && s.gold, pressed && s.pressed]}
              accessibilityRole="button"
              accessibilityLabel={m.label}
              accessibilityState={{ selected: marks.includes(m.key) }}>
              <T v="body" style={[s.markText, m.text]}>
                {m.label[0]}
              </T>
            </Pressable>
          ))}
        </View>
        <View style={s.group}>
          {LISTS.map((l) => {
            const on = l.key === 'quote' ? !!state.celQuote : state.celList === l.key;
            const off = l.key === 'quote' && inTitle;
            return (
            <Pressable
              key={l.key}
              disabled={off}
              onPress={() => {
                tick();
                if (l.key === 'quote') onQuote();
                else onList(l.key);
              }}
              style={({ pressed }) => [s.groupBtn, btn, on && s.gold, pressed && s.pressed, off && s.off]}
              accessibilityRole="button"
              accessibilityLabel={l.label}
              accessibilityState={{ selected: on, disabled: off }}>
              {l.icon ? (
                <Icon name={l.icon} size={20} c={color.ink} />
              ) : (
                <T v="body" style={l.key === 'ordered' ? s.number : s.listMark}>
                  {l.mark}
                </T>
              )}
            </Pressable>
            );
          })}
        </View>
      </View>
      <View style={s.fonts}>
        <T v="foot" c={color.ink2} style={s.fontLabel}>
          Font
        </T>
        {FONTS.map((f) => (
          <Pressable
            key={f.key}
            onPress={() => {
              tick();
              onFont(f.key);
            }}
            style={({ pressed }) => [s.fontBtn, (state.celFont ?? 'sans') === f.key && s.gold, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityState={{ selected: (state.celFont ?? 'sans') === f.key }}>
            <T v="sub" style={{ fontFamily: f.family }}>
              {f.label}
            </T>
          </Pressable>
        ))}
      </View>
      <T v="foot" c={color.ink2} style={s.tip}>
        Swipe a point right to make it a sub-point, left to bring it back.
      </T>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    height: BAR_H,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
    backgroundColor: color.bg,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  barPlain: { borderTopWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 6 },
  toolsScroll: { flex: 1 },
  tools: { alignItems: 'center' },
  moveRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  moveBtn: { flexDirection: 'row', gap: 6, paddingHorizontal: 12, width: 'auto', minWidth: 44 },
  trailing: { marginLeft: 6 },
  aa: { fontSize: 17 },
  btn: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  btnOn: { backgroundColor: color.yellowSoft },
  btnPressed: { backgroundColor: color.fill },
  off: { opacity: 0.35 },
  goldPressed: { backgroundColor: color.yellowDeep },
  panel: { backgroundColor: color.fill, paddingTop: 6, paddingHorizontal: 16, paddingBottom: 12, gap: 12 },
  panelHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bold: { fontFamily: font.semibold },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: color.fillStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  styles: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  styleBtn: { height: 40, paddingHorizontal: 12, borderRadius: 12, backgroundColor: color.bg, justifyContent: 'center' },
  gold: { backgroundColor: color.yellow },
  pressed: { opacity: 0.7 },
  groups: { flexDirection: 'row', justifyContent: 'space-between' },
  group: { flexDirection: 'row', backgroundColor: color.bg, borderRadius: 12, overflow: 'hidden' },
  groupBtn: { alignItems: 'center', justifyContent: 'center' },
  markText: { fontSize: 16 },
  listMark: { fontSize: 18 },
  number: { fontSize: 14, fontFamily: font.semibold },
  fonts: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fontLabel: { width: 40 },
  fontBtn: { height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: color.bg, justifyContent: 'center' },
  tip: { marginTop: -2 },
  readButtons: { position: 'absolute', right: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  shareFab: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: color.bg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    elevation: 4,
    shadowColor: color.ink,
    shadowOpacity: 0.16,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
  },
  shareFabPressed: { backgroundColor: color.fill },
  deleted: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
    backgroundColor: color.bg,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 8,
  },
  deletedLine: { textAlign: 'center' },
  deletedRow: { flexDirection: 'row', gap: 10 },
  recover: {
    flex: 1,
    height: 48,
    borderRadius: 24,
    backgroundColor: color.yellow,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  eraseBtn: { height: 48, borderRadius: 24, paddingHorizontal: 16, backgroundColor: color.fill, justifyContent: 'center' },
  flexShrink: { flexShrink: 1 },
});
