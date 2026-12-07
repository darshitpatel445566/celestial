import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PixelRatio,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputSelectionChangeEvent,
  type TextLayoutEvent,
} from 'react-native';
import { GestureDetector, GestureStateManager, usePanGesture } from 'react-native-gesture-handler';

import { uid } from '../lib/defaults';
import { tick } from '../lib/haptics';
import type { Line } from '../lib/types';
import { Checkbox } from '../ui/controls';
import { useScrollIntoView } from '../ui/scrollIntoView';
import { ALARM_ACCENT, color, font, type Accent } from '../ui/theme';
import {
  applyEdit,
  caretOutOfMarker,
  decode,
  encode,
  INDENT_EM,
  lineStarts,
  readLine,
  setLevel,
  toggleLine,
} from './descriptionText';

const SIZE = 16;
/** A line of text. */
const LINE = 22;
/** A line with a tick: as tall as before, so ticks stay easy to hit. */
const POINT = 30;
const PAD = 6;
const TICK = 20;
/**
 * When the editor changes the text itself, Android moves the cursor by its own rule once the new
 * text arrives; where that is the wrong place, the cursor is put right this long after.
 */
const CURSOR_FIX_MS = 50;

/**
 * A line as laid out on screen: which line of the text it belongs to (a long one wraps onto more
 * rows), where it starts in the text, its top and its height.
 */
type Row = { line: number; from: number; y: number; height: number };

/** Where Android leaves the cursor when the app replaces the whole text: scaled to the new length. */
function androidCursor(at: number, oldLength: number, newLength: number) {
  if (at >= oldLength) return newLength;
  if (at <= 0) return at;
  return Math.floor((at * newLength) / oldLength);
}

/** Puts the cursor (the web preview's text box has its own way). */
function select(i: TextInputInstance, at: number) {
  if (typeof i.setSelection === 'function') i.setSelection(at, at);
  else (i as unknown as { setSelectionRange?: (a: number, b: number) => void }).setSelectionRange?.(at, at);
}

/**
 * Lines without wrapping, until the real layout arrives. (The web preview never gets one, and its
 * text box has one line height for every line.)
 */
function estimateRows(text: string): Row[] {
  let y = 0;
  let from = 0;
  return text.split('\n').map((line, index) => {
    const height = readLine(line).kind.task && Platform.OS !== 'web' ? POINT : LINE;
    const row = { line: index, from, y, height };
    y += height;
    from += line.length + 1;
    return row;
  });
}

/** The description's lines as styled pieces: points get their own height and the ticked look. */
function Pieces({ text }: { text: string }) {
  const rows = text.split('\n');
  // One root piece, as the text box expects.
  return (
    <Text>
      {rows.map((row, i) => {
        const br = i < rows.length - 1 ? '\n' : '';
        const { kind, start } = readLine(row);
        if (!kind.task) {
          return (
            <Text key={i} style={s.line}>
              {row + br}
            </Text>
          );
        }
        return (
          <Text key={i}>
            <Text style={s.point}>{row.slice(0, start)}</Text>
            <Text style={[s.point, kind.done && s.ticked]}>{row.slice(start) + br}</Text>
          </Text>
        );
      })}
    </Text>
  );
}

/**
 * The description: one writing area for text and checklist points together. Typing, Enter and a
 * held Backspace run through all of it. "- " at the start of a line starts a point, Enter makes
 * the next one, Enter on an empty point ends the list, Backspace at the start of a point turns it
 * back into text. Tap a tick to tick it; swipe a point right or left to make it a subpoint or a
 * point again.
 */
export function Checklist({
  lines,
  onChange,
  placeholder = 'Description',
  accent = ALARM_ACCENT,
  focusRequest,
}: {
  lines: Line[];
  onChange: (lines: Line[]) => void;
  placeholder?: string;
  accent?: Accent;
  /** Changes when the cursor should move into the description (Enter in the name). */
  focusRequest?: number;
}) {
  const text = useMemo(() => encode(lines), [lines]);
  const latest = useRef({ text, lines });
  useEffect(() => {
    latest.current = { text, lines };
  }, [text, lines]);

  const input = useRef<TextInputInstance | null>(null);
  const selection = useRef({ start: 0, end: 0 });
  const focused = useRef(false);
  const fixTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // While the editor's own change is on its way to the screen, cursor positions are stale.
  const settling = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [measured, setMeasured] = useState<Row[] | null>(null);
  const rows = useMemo(() => measured ?? estimateRows(text), [measured, text]);
  const rowsNow = useRef(rows);
  useEffect(() => {
    rowsNow.current = rows;
  }, [rows]);
  const scroll = useScrollIntoView();
  const em = SIZE * PixelRatio.getFontScale();

  useEffect(
    () => () => {
      if (fixTimer.current) clearTimeout(fixTimer.current);
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [],
  );

  const settle = (ms: number) => {
    settling.current = true;
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      settling.current = false;
      settleTimer.current = null;
    }, ms);
  };

  const commit = (next: string) => {
    const nextLines = decode(next, latest.current.lines, () => uid('l'));
    latest.current = { text: next, lines: nextLines };
    onChange(nextLines);
  };

  const putCursor = (at: number, delay: number) => {
    if (fixTimer.current) clearTimeout(fixTimer.current);
    settle(delay + 120);
    fixTimer.current = setTimeout(() => {
      fixTimer.current = null;
      if (input.current) select(input.current, at);
    }, delay);
  };

  const changeText = (raw: string) => {
    if (fixTimer.current) {
      clearTimeout(fixTimer.current);
      fixTimer.current = null;
    }
    const sel = selection.current;
    const r = applyEdit(latest.current.text, raw, sel.start === sel.end ? sel.start : undefined);
    if (r.text !== raw) {
      // The editor changed more than what was typed (a point made, ended or turned into text).
      tick();
      if (androidCursor(r.typedEnd, raw.length, r.text.length) !== r.caret) putCursor(r.caret, CURSOR_FIX_MS);
      else settle(150);
    }
    commit(r.text);
  };

  const changeSelection = (e: TextInputSelectionChangeEvent) => {
    const sel = e.nativeEvent.selection;
    const previous = selection.current;
    selection.current = sel;
    if (sel.start !== sel.end || settling.current) return;
    // The cursor never sits in front of a tick.
    const from = previous.start === previous.end ? previous.start : undefined;
    const fixed = caretOutOfMarker(latest.current.text, sel.start, from);
    if (fixed !== sel.start) putCursor(fixed, 0);
  };

  const toggle = (index: number) => {
    tick();
    commit(toggleLine(latest.current.text, index));
  };

  const changeLevel = (index: number, level: 0 | 1) => {
    const now = latest.current.text;
    const r = setLevel(now, index, level);
    if (!r.shift) return;
    tick();
    const sel = selection.current;
    const lineStart = lineStarts(now)[index];
    commit(r.text);
    // Keep the cursor with its text when the change is in front of it.
    if (focused.current && sel.start > lineStart) putCursor(sel.start + r.shift, CURSOR_FIX_MS);
  };

  // Enter in the name: the cursor goes to the start of the description's text.
  useEffect(() => {
    if (!focusRequest) return;
    const i = input.current;
    if (!i) return;
    i.focus();
    select(i, readLine(latest.current.text.split('\n')[0] ?? '').start);
  }, [focusRequest]);

  // The hidden copy of the text reports where each line is, for the ticks and swipes.
  const layout = (e: TextLayoutEvent) => {
    const t = latest.current.text;
    let pos = 0;
    let line = 0;
    const next: Row[] = e.nativeEvent.lines.map((l) => {
      const row = { line, from: pos, y: l.y, height: l.height };
      pos += l.text.length;
      let ends = l.text.endsWith('\n');
      if (!ends && t[pos] === '\n') {
        pos++;
        ends = true;
      }
      if (ends) line++;
      return row;
    });
    setMeasured(next);
  };

  // How far down the writing area the cursor's line ends (0 = top, 1 = bottom), so a long text
  // keeps the line being typed above the keyboard.
  const where = useCallback(() => {
    const all = rowsNow.current;
    if (!all.length) return 1;
    const at = selection.current.end;
    let row = all[0];
    for (const r of all) if (r.from <= at) row = r;
    const last = all[all.length - 1];
    return (PAD + row.y + row.height) / (PAD * 2 + last.y + last.height);
  }, []);

  // Swipe a point right or left. Only a quick sideways swipe counts, so pressing and holding to
  // select text, or scrolling the page, works as usual.
  const swipeStart = useRef<{ x: number; y: number; at: number; index: number | null } | null>(null);
  const actions = useRef({ changeLevel });
  useEffect(() => {
    actions.current = { changeLevel };
  });
  const swipeConfig = useMemo(() => {
    /** The point under a finger, if any. */
    const pointAt = (y: number): number | null => {
      const row = rowsNow.current.find((r) => y - PAD >= r.y && y - PAD < r.y + r.height);
      if (!row) return null;
      return readLine(latest.current.text.split('\n')[row.line] ?? '').kind.task ? row.line : null;
    };
    return {
      runOnJS: true,
      manualActivation: true,
      onTouchesDown: (e: { handlerTag: number; changedTouches: { x: number; y: number }[] }) => {
        const t = e.changedTouches[0];
        if (!t) return;
        const index = pointAt(t.y);
        swipeStart.current = { x: t.x, y: t.y, at: Date.now(), index };
        if (index === null) GestureStateManager.fail(e.handlerTag);
      },
      onTouchesMove: (e: { handlerTag: number; allTouches: { x: number; y: number }[] }) => {
        const t = e.allTouches[0];
        const st = swipeStart.current;
        if (!t || !st) return;
        const dx = t.x - st.x;
        if (Math.abs(t.y - st.y) > 10) GestureStateManager.fail(e.handlerTag);
        else if (Math.abs(dx) > 24) {
          if (Date.now() - st.at > 300) GestureStateManager.fail(e.handlerTag);
          else GestureStateManager.activate(e.handlerTag);
        }
      },
      onDeactivate: (e: { translationX: number }) => {
        const index = swipeStart.current?.index;
        if (index === null || index === undefined) return;
        if (e.translationX > 40) actions.current.changeLevel(index, 1);
        else if (e.translationX < -40) actions.current.changeLevel(index, 0);
      },
    };
  }, []);
  const swipe = usePanGesture(swipeConfig);

  // Each point's first row. (Matched by line, so typing doesn't make ticks blink while the new
  // layout is on its way.)
  const firstRow = new Map<number, Row>();
  for (const r of rows) if (!firstRow.has(r.line)) firstRow.set(r.line, r);
  const ticks = text.split('\n').flatMap((line, index) => {
    const { kind } = readLine(line);
    const row = firstRow.get(index);
    if (!kind.task || !row) return [];
    const left = kind.level ? INDENT_EM * em : 0;
    return [{ index, done: kind.done, left, top: PAD + row.y + (row.height - TICK) / 2 }];
  });

  const web = Platform.OS === 'web';
  return (
    <GestureDetector gesture={swipe}>
      <View>
        <TextInput
          ref={input}
          // The web preview can't style parts of a text box, so it gets the plain text.
          {...(web ? { value: text } : {})}
          onChangeText={changeText}
          onSelectionChange={changeSelection}
          onFocus={() => {
            focused.current = true;
            scroll?.setCursor(where);
            scroll?.showFocused();
          }}
          onBlur={() => {
            focused.current = false;
            scroll?.setCursor(null);
          }}
          onContentSizeChange={() => {
            if (focused.current) scroll?.showFocused();
          }}
          placeholder={placeholder}
          placeholderTextColor={color.ink3}
          multiline
          scrollEnabled={false}
          style={s.input}
          accessibilityLabel="Description">
          {web || !text ? undefined : <Pieces text={text} />}
        </TextInput>
        {!web ? (
          <Text
            style={[s.input, s.copy]}
            pointerEvents="none"
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            onTextLayout={layout}>
            {text ? <Pieces text={text} /> : null}
          </Text>
        ) : null}
        {ticks.map((t) => (
          <View key={t.index} style={[s.tick, { left: t.left, top: t.top }]}>
            <Checkbox checked={t.done} onPress={() => toggle(t.index)} size={TICK} round accent={accent} />
          </View>
        ))}
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  input: {
    fontFamily: font.regular,
    fontSize: SIZE,
    lineHeight: LINE,
    color: color.ink,
    paddingVertical: PAD,
    paddingHorizontal: 0,
    textAlignVertical: 'top',
  },
  line: { lineHeight: LINE },
  point: { lineHeight: POINT },
  ticked: { color: color.ink3, textDecorationLine: 'line-through' },
  // Laid out exactly like the text box, never seen: it tells where each line is.
  copy: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 },
  tick: { position: 'absolute' },
});
