import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  findNodeHandle,
  PixelRatio,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
  type HostInstance,
  type TextInputChangeEvent,
  type TextInputInstance,
  type TextInputSelectionChangeEvent,
  type TextLayoutEvent,
} from 'react-native';
import { GestureDetector, useTapGesture } from 'react-native-gesture-handler';

import CelestialText, { type LinesEvent } from '../../modules/celestial-text';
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
  lineAt,
  lineStarts,
  MARKER_EM,
  pressEnter,
  readLine,
  setLevel,
  toggleLine,
} from './descriptionText';

const SIZE = 16;
/** Every line, text or point: one plain text box has one line height. */
const LINE = 24;
const PAD = 6;
const TICK = 18;
/** Where a tick can be tapped or swiped: up to where the point's text starts. */
const TICK_AREA = 32;
/**
 * On the phone, the text box itself lays out the points (wrapped lines start under the point's
 * words) and reports where its lines are. Off: the hidden copy of the text places the ticks.
 */
const NATIVE_POINTS = Platform.OS === 'android' && !!CelestialText;

/**
 * A line as laid out on screen (a long line of the text wraps onto more rows): which line of the
 * text it belongs to, where it starts in the text, and where it is.
 */
type Row = {
  line: number;
  from: number;
  x: number;
  y: number;
  width: number;
  height: number;
  ascender: number;
  xHeight: number;
};

/** The text box's own lines (from the phone), as rows of the text's lines. */
function rowsFromNative(e: LinesEvent, text: string): Row[] {
  let line = 0;
  let scan = 0;
  return e.from.map((from, i) => {
    while (scan < from && scan < text.length) {
      if (text[scan] === '\n') line++;
      scan++;
    }
    return {
      line,
      from,
      x: e.left[i],
      y: e.top[i],
      width: e.width[i],
      height: e.height[i],
      ascender: e.baseline[i] - e.top[i],
      xHeight: e.xHeight,
    };
  });
}

/** Rows without wrapping, until the real layout arrives (the web preview never gets one). */
function estimateRows(text: string): Row[] {
  let from = 0;
  return text.split('\n').map((line, index) => {
    const row = {
      line: index,
      from,
      x: 0,
      y: index * LINE,
      width: line.length * 8,
      height: LINE,
      ascender: 17.8,
      xHeight: 8.7,
    };
    from += line.length + 1;
    return row;
  });
}

/** A tick on top of the text box: tap to tick. (Swipes are read on the whole point's line.) */
function Tick({
  left,
  top,
  height,
  done,
  accent,
  onToggle,
}: {
  left: number;
  top: number;
  height: number;
  done: boolean;
  accent: Accent;
  onToggle: () => void;
}) {
  const actions = useRef({ onToggle });
  useEffect(() => {
    actions.current = { onToggle };
  });
  // A finger that moves is a swipe (read by the description), not a tap.
  const tapConfig = useMemo(
    () => ({ runOnJS: true, maxDuration: 500, maxDistance: 10, onActivate: () => actions.current.onToggle() }),
    [],
  );
  const tap = useTapGesture(tapConfig);
  return (
    <GestureDetector gesture={tap}>
      <View
        style={[s.tickArea, { left, top, height }]}
        accessible
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done }}
        accessibilityLabel="Tick"
        onAccessibilityTap={onToggle}>
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Checkbox checked={done} size={TICK} round accent={accent} />
        </View>
      </View>
    </GestureDetector>
  );
}

/**
 * The description: one writing area for text and checklist points together. Typing, Enter and a
 * held Backspace run through all of it. "- " at the start of a line starts a point, Enter makes
 * the next one, Enter on an empty point ends the list, Backspace at the start of a point takes the
 * tick (then the indent). Tap a tick to tick it; swipe a point right or left, anywhere on its
 * line, to make it a subpoint or a point again.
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
  // Where the editor puts the cursor after changing the text itself. Sent together with the new
  // text, and let go as soon as the text box reports any cursor position again.
  const [cursor, setCursor] = useState<{ start: number; end: number } | undefined>(undefined);
  const forcing = useRef(false);
  const [measured, setMeasured] = useState<Row[] | null>(null);
  // The text box's own lines (phone), its height when the indents need more than it was given.
  const [nativeRows, setNativeRows] = useState<Row[] | null>(null);
  const [minHeight, setMinHeight] = useState<number | undefined>(undefined);
  const lastLines = useRef<LinesEvent | null>(null);
  const boxHeight = useRef(0);
  const rows = useMemo(() => nativeRows ?? measured ?? estimateRows(text), [nativeRows, measured, text]);
  const rowsNow = useRef(rows);
  useEffect(() => {
    rowsNow.current = rows;
  }, [rows]);
  const scroll = useScrollIntoView();
  const em = SIZE * PixelRatio.getFontScale();

  const commit = (next: string) => {
    const nextLines = decode(next, latest.current.lines, () => uid('l'));
    latest.current = { text: next, lines: nextLines };
    onChange(nextLines);
  };

  const putCursor = (at: number) => {
    forcing.current = true;
    selection.current = { start: at, end: at };
    setCursor({ start: at, end: at });
  };

  const changeText = (e: TextInputChangeEvent) => {
    const raw = e.nativeEvent.text;
    // (Android reports where the cursor is after the change.)
    const after = (e.nativeEvent as { selection?: { start: number; end: number } }).selection;
    const sel = selection.current;
    const r = applyEdit(latest.current.text, raw, {
      after: after && after.start === after.end ? after.start : undefined,
      before: sel.start === sel.end ? sel.start : undefined,
    });
    if (after) selection.current = after;
    if (r.text !== raw) {
      // The editor changed more than what was typed (a point made, or a pasted list).
      tick();
      putCursor(r.caret);
    }
    commit(r.text);
  };

  // The Enter key comes here instead of adding a line break itself, so the editor makes the new
  // line or the next point in one step (the keyboard's own line break and the editor's point
  // marker arriving one after the other didn't make a point on the phone).
  const enter = () => {
    const now = latest.current.text;
    const sel = selection.current;
    const r = pressEnter(now, sel.start, sel.end);
    if (readLine(now.split('\n')[lineAt(now, Math.min(sel.start, sel.end))] ?? '').kind.task) tick();
    putCursor(r.caret);
    commit(r.text);
  };

  const changeSelection = (e: TextInputSelectionChangeEvent) => {
    const sel = e.nativeEvent.selection;
    const previous = selection.current;
    selection.current = sel;
    if (forcing.current) {
      forcing.current = false;
      setCursor(undefined);
      return;
    }
    if (sel.start !== sel.end) return;
    // The cursor never sits in front of a tick.
    const from = previous.start === previous.end ? previous.start : undefined;
    const fixed = caretOutOfMarker(latest.current.text, sel.start, from);
    if (fixed !== sel.start) putCursor(fixed);
  };

  const toggle = (index: number) => {
    tick();
    commit(toggleLine(latest.current.text, index));
  };

  /** `cursor`: where the cursor was before (a swipe over the words may have dragged it along). */
  const changeLevel = (index: number, level: 0 | 1, cursor = selection.current) => {
    const now = latest.current.text;
    const r = setLevel(now, index, level);
    if (!r.shift) return;
    tick();
    const sel = cursor;
    const lineStart = lineStarts(now)[index];
    commit(r.text);
    // Keep the cursor with its text.
    if (focused.current) putCursor(sel.start > lineStart ? sel.start + r.shift : sel.start);
  };

  // Swipe a point right or left, starting anywhere on its line (its words or its tick), so the
  // swipe can start away from the screen edge, where Android's back gesture lives. The finger is
  // only watched: the text box still gets the touch. Only a quick sideways swipe counts, so
  // pressing and holding to select text, or scrolling the page, works as usual.
  const box = useRef<HostInstance | null>(null);
  const swipeStart = useRef<{
    x: number;
    y: number;
    at: number;
    index: number;
    moving: boolean;
    cursor: { start: number; end: number };
  } | null>(null);
  // While a swipe runs on a description that isn't being edited, the text box is switched off for
  // a moment, so lifting the finger doesn't open the keyboard as a tap would.
  const [locked, setLocked] = useState(false);
  const lockedNow = useRef(false);
  const unlockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lock = (on: boolean) => {
    if (unlockTimer.current) {
      clearTimeout(unlockTimer.current);
      unlockTimer.current = null;
    }
    if (on) {
      lockedNow.current = true;
      setLocked(true);
    } else if (lockedNow.current) {
      unlockTimer.current = setTimeout(() => {
        unlockTimer.current = null;
        lockedNow.current = false;
        setLocked(false);
      }, 150);
    }
  };
  useEffect(
    () => () => {
      if (unlockTimer.current) clearTimeout(unlockTimer.current);
    },
    [],
  );
  const pointAtY = (y: number): number | null => {
    const row = rowsNow.current.find((r) => y - PAD >= r.y && y - PAD < r.y + r.height);
    if (!row) return null;
    return readLine(latest.current.text.split('\n')[row.line] ?? '').kind.task ? row.line : null;
  };
  /** Where and when a touch event happened (the web preview's touch events keep this per touch). */
  const touchAt = (e: GestureResponderEvent) => {
    const n = e.nativeEvent as unknown as {
      pageX?: number;
      pageY?: number;
      timestamp?: number;
      changedTouches?: { pageX: number; pageY: number }[];
      touches?: unknown[];
    };
    const t = n.changedTouches?.[0];
    return {
      pageX: n.pageX ?? t?.pageX ?? 0,
      pageY: n.pageY ?? t?.pageY ?? 0,
      timestamp: n.timestamp ?? e.timeStamp,
      fingers: n.touches?.length ?? 1,
    };
  };
  const touchStart = (e: GestureResponderEvent) => {
    swipeStart.current = null;
    const { fingers, pageX, pageY, timestamp } = touchAt(e);
    if (fingers > 1) return;
    // (Measured now: the page may have scrolled since the last touch.)
    box.current?.measure((_x, _y, _w, _h, _pageX, top) => {
      const index = pointAtY(pageY - top);
      if (index !== null) {
        swipeStart.current = { x: pageX, y: pageY, at: timestamp, index, moving: false, cursor: selection.current };
      }
    });
  };
  const touchMove = (e: GestureResponderEvent) => {
    const st = swipeStart.current;
    if (!st) return;
    const { pageX, pageY, timestamp } = touchAt(e);
    if (Math.abs(pageY - st.y) > 16) {
      swipeStart.current = null;
      return;
    }
    if (!st.moving && Math.abs(pageX - st.x) > 10) {
      // Held first, then dragged: that selects text.
      if (timestamp - st.at > 350) swipeStart.current = null;
      else {
        st.moving = true;
        if (!focused.current) lock(true);
      }
    }
  };
  const touchEnd = (e: GestureResponderEvent) => {
    const st = swipeStart.current;
    swipeStart.current = null;
    lock(false);
    const end = touchAt(e);
    if (!st || !st.moving || Math.abs(end.pageY - st.y) > 16) return;
    const dx = end.pageX - st.x;
    if (dx > 40) changeLevel(st.index, 1, st.cursor);
    else if (dx < -40) changeLevel(st.index, 0, st.cursor);
  };

  // The phone's lines belong to the text they were laid out for: used once the app's text matches.
  // Points wrapping under their words can need a line more than React Native measured: the text box
  // is then kept as tall as its text, and let go again once the text is shorter.
  const fitHeight = useCallback(() => {
    const e = lastLines.current;
    if (!e) return;
    setMinHeight((was) => {
      if (e.contentHeight > boxHeight.current + 1) return Math.ceil(e.contentHeight);
      if (was !== undefined && e.contentHeight < was - 1) return undefined;
      return was;
    });
  }, []);
  const applyLines = useCallback(() => {
    const e = lastLines.current;
    const t = latest.current.text;
    if (!e || e.length !== t.length) return;
    setNativeRows(rowsFromNative(e, t));
    fitHeight();
  }, [fitHeight]);
  useEffect(() => {
    if (!NATIVE_POINTS || !CelestialText) return;
    const native = CelestialText;
    const tag = findNodeHandle(input.current);
    if (typeof tag !== 'number') return;
    const sub = native.addListener('onLines', (e) => {
      if (e.tag !== tag) return;
      lastLines.current = e;
      applyLines();
    });
    native.attachPoints(tag).catch(() => {});
    return () => {
      sub.remove();
      native.detachPoints(tag).catch(() => {});
    };
  }, [applyLines]);
  useEffect(() => {
    if (NATIVE_POINTS) applyLines();
  }, [text, applyLines]);

  // Enter in the name: the cursor goes to the start of the description's text.
  useEffect(() => {
    if (!focusRequest) return;
    input.current?.focus();
    putCursor(readLine(latest.current.text.split('\n')[0] ?? '').start);
  }, [focusRequest]);

  // The hidden copy of the text reports where each line is, for the ticks and the ticked look.
  const layout = (e: TextLayoutEvent) => {
    const t = latest.current.text;
    let pos = 0;
    let line = 0;
    const next: Row[] = e.nativeEvent.lines.map((l) => {
      const row = {
        line,
        from: pos,
        x: l.x,
        y: l.y,
        width: l.width,
        height: l.height,
        ascender: l.ascender,
        xHeight: l.xHeight,
      };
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

  // Each point's rows: the tick goes on the first, the ticked look over all of them.
  const rowsOf = new Map<number, Row[]>();
  for (const r of rows) {
    const list = rowsOf.get(r.line);
    if (list) list.push(r);
    else rowsOf.set(r.line, [r]);
  }
  const points = text.split('\n').flatMap((line, index) => {
    const { kind } = readLine(line);
    const own = rowsOf.get(index);
    if (!kind.task || !own) return [];
    const indent = kind.level ? INDENT_EM * em : 0;
    return [{ index, done: kind.done, indent, textStart: indent + MARKER_EM * em, rows: own }];
  });

  return (
    <View
      ref={box}
      onTouchStart={touchStart}
      onTouchMove={touchMove}
      onTouchEnd={touchEnd}
      onTouchCancel={() => {
        swipeStart.current = null;
        lock(false);
      }}>
      <TextInput
        ref={input}
        value={text}
        editable={!locked}
        selection={cursor}
        onChange={changeText}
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
        onLayout={(e) => {
          boxHeight.current = e.nativeEvent.layout.height;
          if (NATIVE_POINTS) fitHeight();
        }}
        placeholder={placeholder}
        placeholderTextColor={color.ink3}
        multiline
        scrollEnabled={false}
        submitBehavior="submit"
        returnKeyType="next"
        onSubmitEditing={enter}
        textBreakStrategy="simple"
        style={[s.input, minHeight !== undefined && { minHeight }]}
        accessibilityLabel="Description"
      />
      {Platform.OS !== 'web' && !nativeRows ? (
        <Text
          style={[s.input, s.copy]}
          textBreakStrategy="simple"
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          onTextLayout={layout}>
          {text}
        </Text>
      ) : null}
      {points.flatMap((p) =>
        p.done
          ? p.rows.flatMap((r, j) => {
              // A ticked point's text: faded and struck through.
              const left = r.x + (j === 0 ? p.textStart : 0);
              const width = r.x + r.width - left;
              if (width <= 0) return [];
              const strikeTop = PAD + r.y + r.ascender - r.xHeight / 2 - 0.75;
              return [
                <View
                  key={`fade-${p.index}-${j}`}
                  pointerEvents="none"
                  style={[s.fade, { left, width, top: PAD + r.y, height: r.height }]}
                />,
                <View
                  key={`strike-${p.index}-${j}`}
                  pointerEvents="none"
                  style={[s.strike, { left, width, top: strikeTop }]}
                />,
              ];
            })
          : [],
      )}
      {points.map((p) => (
        <Tick
          key={p.index}
          left={p.indent}
          top={PAD + p.rows[0].y}
          height={p.rows[0].height}
          done={p.done}
          accent={accent}
          onToggle={() => toggle(p.index)}
        />
      ))}
    </View>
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
  // Laid out exactly like the text box, never seen: it tells where each line is.
  copy: { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0 },
  tickArea: { position: 'absolute', width: TICK_AREA, justifyContent: 'center' },
  fade: { position: 'absolute', backgroundColor: color.bg, opacity: 0.55 },
  strike: { position: 'absolute', height: 1.5, backgroundColor: color.ink3 },
});
