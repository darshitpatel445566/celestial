import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
  type TextInputKeyPressEvent,
  type TextInputSelectionChangeEvent,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';

import { uid } from '../lib/defaults';
import { tick } from '../lib/haptics';
import type { Line } from '../lib/types';
import { Checkbox } from '../ui/controls';
import { useScrollIntoView } from '../ui/scrollIntoView';
import { ALARM_ACCENT, color, font, type Accent } from '../ui/theme';

const newLine = (over: Partial<Line> = {}): Line => ({
  id: uid('l'),
  text: '',
  type: 'text',
  level: 0,
  done: false,
  ...over,
});

type TextBlock = { kind: 'text'; key: string; start: number; lines: Line[] };
type TaskBlock = { kind: 'task'; key: string; start: number; line: Line };
type Block = TextBlock | TaskBlock;

/** Lines run together as one writing area until a task; each task is its own row. */
function toBlocks(rows: Line[]): Block[] {
  const out: Block[] = [];
  rows.forEach((l, i) => {
    const last = out[out.length - 1];
    if (l.type !== 'task') {
      if (last && last.kind === 'text') last.lines.push(l);
      else out.push({ kind: 'text', key: l.id, start: i, lines: [l] });
    } else {
      out.push({ kind: 'task', key: l.id, start: i, line: l });
    }
  });
  return out;
}

/** "- " typed at the start of a line makes it a task, "-- " a subtask. */
function marker(text: string): { level: 0 | 1; rest: string } | null {
  if (text.startsWith('-- ')) return { level: 1, rest: text.slice(3) };
  if (text.startsWith('- ')) return { level: 0, rest: text.slice(2) };
  return null;
}

/** Where the cursor is after an edit from `before` to `after`: just past what was typed. */
function caretAfter(before: string, after: string): number {
  const max = Math.min(before.length, after.length);
  let p = 0;
  while (p < max && before[p] === after[p]) p++;
  let q = 0;
  while (q < max - p && before[before.length - 1 - q] === after[after.length - 1 - q]) q++;
  return after.length - q;
}

/** Which box holds a line, and where that line starts in the box's text. */
function locate(blocks: Block[], lineId: string): { key: string; offset: number } | null {
  for (const b of blocks) {
    if (b.kind === 'task') {
      if (b.line.id === lineId) return { key: b.key, offset: 0 };
      continue;
    }
    if (!b.lines.length && b.key === lineId) return { key: b.key, offset: 0 };
    let offset = 0;
    for (const l of b.lines) {
      if (l.id === lineId) return { key: b.key, offset };
      offset += l.text.length + 1;
    }
  }
  return null;
}

/**
 * The description: plain text is one continuous writing area (Enter is a normal new line, Backspace
 * runs back over lines); "- " at the start of a line starts a checklist. In a checklist Enter makes
 * the next task, Enter on an empty task ends the list, and Backspace at the start of a task takes
 * its box away (a subtask steps out first).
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
  /** Change it to put the cursor at the start of the description (e.g. Enter in the title). */
  focusRequest?: number;
}) {
  // An empty description still needs a box to type into, keeping its key once text arrives.
  const [firstId] = useState(() => uid('l'));
  const blocks = toBlocks(lines);
  if (!blocks.length) blocks.push({ kind: 'text', key: firstId, start: 0, lines: [] });

  const inputs = useRef(new Map<string, TextInputInstance | null>());
  const selections = useRef(new Map<string, { start: number; end: number }>());
  // Where the cursor goes after a change: a line and the position in it. Applied right after the
  // change is on screen (so typing goes on in the new box), retrying briefly if it isn't there yet.
  const pending = useRef<{ lineId: string; caret: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(blocks);
  useEffect(() => {
    latest.current = blocks;
  });

  useEffect(() => {
    // Already on its way: more typing meanwhile must not keep pushing it back.
    if (!pending.current || timer.current) return;
    let tries = 0;
    const apply = () => {
      timer.current = null;
      const p = pending.current;
      if (!p) return;
      const spot = locate(latest.current, p.lineId);
      const input = spot ? inputs.current.get(spot.key) : null;
      if (!spot || !input) {
        if (++tries < 5) timer.current = setTimeout(apply, 30);
        else pending.current = null;
        return;
      }
      pending.current = null;
      input.focus();
      const pos = spot.offset + p.caret;
      // (The web preview has no setSelection.)
      if (typeof input.setSelection === 'function') input.setSelection(pos, pos);
    };
    timer.current = setTimeout(apply, 0);
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  useEffect(() => {
    if (!focusRequest) return;
    const input = inputs.current.get(blocks[0].key);
    if (!input) return;
    input.focus();
    if (typeof input.setSelection === 'function') input.setSelection(0, 0);
    // Only when asked again, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  const replace = (next: Line[]) => onChange(next);

  /** Typing in the writing area: lines stay lines, and "- " at a line's start turns it into a task. */
  const changeText = (b: TextBlock, value: string) => {
    const caret = caretAfter(b.lines.map((l) => l.text).join('\n'), value);
    const parts = value.split('\n');
    const made: Line[] = [];
    let taskAbove = lines.slice(0, b.start).some((l) => l.type === 'task');
    let madeTask = false;
    let cursor: { lineId: string; caret: number } | null = null;
    let start = 0;
    for (let k = 0; k < parts.length; k++) {
      const text = parts[k];
      const old = b.lines[k];
      const id = old?.id ?? (k === 0 && !b.lines.length ? b.key : uid('l'));
      const m = marker(text);
      const here = caret >= start && caret <= start + text.length;
      if (m) {
        // A subtask needs a task above it.
        const level = m.level === 1 && taskAbove ? 1 : 0;
        made.push({ ...(old ?? newLine()), id, type: 'task', level, text: m.rest, done: false });
        const cut = text.length - m.rest.length;
        if (here) cursor = { lineId: id, caret: Math.min(m.rest.length, Math.max(0, caret - start - cut)) };
        taskAbove = true;
        madeTask = true;
      } else {
        made.push(old ? { ...old, text } : newLine({ id, text }));
        if (here) cursor = { lineId: id, caret: caret - start };
      }
      start += text.length + 1;
    }
    const next = lines.slice();
    next.splice(b.start, b.lines.length, ...made);
    if (madeTask) {
      // The cursor follows the text it was in, into the new task row (or the text after it).
      pending.current = cursor;
      tick();
    }
    replace(next);
  };

  /** Backspace at the very start of the writing area joins its first line onto the task above. */
  const keyText = (b: TextBlock, e: TextInputKeyPressEvent) => {
    if (e.nativeEvent.key !== 'Backspace' || b.start === 0 || !b.lines.length) return;
    const sel = selections.current.get(b.key);
    const value = b.lines.map((l) => l.text).join('\n');
    if (value !== '' && (!sel || sel.start !== 0 || sel.end !== 0)) return;
    const prev = lines[b.start - 1];
    const first = b.lines[0];
    const next = lines.slice();
    next[b.start - 1] = { ...prev, text: prev.text + first.text };
    next.splice(b.start, 1);
    pending.current = { lineId: prev.id, caret: prev.text.length };
    replace(next);
  };

  /** Enter in a task: what is after the cursor becomes the next task, right below. */
  const split = (index: number, before: string, after: string) => {
    const line = lines[index];
    const next = lines.slice();
    if (before.trim() === '' && after === '') {
      // Enter on an empty task ends the list (a subtask first steps out to a task).
      next[index] =
        line.level === 1 ? { ...line, level: 0, text: '' } : { ...line, type: 'text', level: 0, text: '', done: false };
      pending.current = { lineId: line.id, caret: 0 };
      replace(next);
      return;
    }
    next[index] = { ...line, text: before };
    const added = newLine({ type: 'task', level: line.level, text: after });
    next.splice(index + 1, 0, added);
    pending.current = { lineId: added.id, caret: 0 };
    replace(next);
  };

  const changeTask = (index: number, text: string) => {
    if (text.includes('\n')) {
      // Pasted lines, or a keyboard that still sends a line break: the rest becomes the next task.
      const at = text.indexOf('\n');
      split(index, text.slice(0, at), text.slice(at + 1).replace(/\n/g, ' ').trimStart());
      return;
    }
    const next = lines.slice();
    next[index] = { ...lines[index], text };
    replace(next);
  };

  const submitTask = (index: number) => {
    const line = lines[index];
    const end = line.text.length;
    const sel = selections.current.get(line.id) ?? { start: end, end };
    split(index, line.text.slice(0, Math.min(sel.start, end)), line.text.slice(Math.min(sel.end, end)).trimStart());
  };

  /** Backspace at the start of a task: a subtask steps out; a task loses its box and becomes text. */
  const keyTask = (index: number, e: TextInputKeyPressEvent) => {
    if (e.nativeEvent.key !== 'Backspace') return;
    const line = lines[index];
    const sel = selections.current.get(line.id);
    if (line.text !== '' && (!sel || sel.start !== 0 || sel.end !== 0)) return;
    const next = lines.slice();
    next[index] = line.level === 1 ? { ...line, level: 0 } : { ...line, type: 'text', level: 0, done: false };
    pending.current = { lineId: line.id, caret: 0 };
    tick();
    replace(next);
  };

  const toggle = (index: number) => {
    const next = lines.slice();
    next[index] = { ...next[index], done: !next[index].done };
    tick();
    replace(next);
  };

  const setLevel = (index: number, level: 0 | 1) => {
    const line = lines[index];
    if (line.type !== 'task' || line.level === level) return;
    // A subtask needs a task above it.
    if (level === 1 && !lines.slice(0, index).some((l) => l.type === 'task')) return;
    const next = lines.slice();
    next[index] = { ...line, level };
    tick();
    replace(next);
  };

  const onlyEmpty = blocks.length === 1 && blocks[0].kind === 'text' && blocks[0].lines.every((l) => !l.text);

  return (
    <View>
      {blocks.map((b) =>
        b.kind === 'text' ? (
          <TextArea
            key={b.key}
            value={b.lines.map((l) => l.text).join('\n')}
            placeholder={onlyEmpty ? placeholder : undefined}
            inputRef={(r) => {
              inputs.current.set(b.key, r);
            }}
            onText={(v) => changeText(b, v)}
            onKey={(e) => keyText(b, e)}
            onSelection={(e) => selections.current.set(b.key, e.nativeEvent.selection)}
            cursor={() => selections.current.get(b.key)?.end}
          />
        ) : (
          <TaskRow
            key={b.key}
            line={b.line}
            accent={accent}
            inputRef={(r) => {
              inputs.current.set(b.key, r);
            }}
            onText={(t) => changeTask(b.start, t)}
            onSubmit={() => submitTask(b.start)}
            onSelection={(e) => selections.current.set(b.line.id, e.nativeEvent.selection)}
            onKey={(e) => keyTask(b.start, e)}
            onToggle={() => toggle(b.start)}
            onIndent={() => setLevel(b.start, 1)}
            onOutdent={() => setLevel(b.start, 0)}
          />
        ),
      )}
    </View>
  );
}

/** The plain writing part: one box for all its lines. */
function TextArea({
  value,
  placeholder,
  inputRef,
  onText,
  onKey,
  onSelection,
  cursor,
}: {
  value: string;
  placeholder?: string;
  inputRef: (r: TextInputInstance | null) => void;
  onText: (t: string) => void;
  onKey: (e: TextInputKeyPressEvent) => void;
  onSelection: (e: TextInputSelectionChangeEvent) => void;
  cursor: () => number | undefined;
}) {
  const scroll = useScrollIntoView();
  const focused = useRef(false);
  const now = useRef({ value, cursor });
  useEffect(() => {
    now.current = { value, cursor };
  });
  // How far down the box the cursor's line ends (0 = top, 1 = bottom), so a long text keeps the
  // line being typed above the keyboard, not just the top of the box.
  const where = useCallback(() => {
    const { value: v, cursor: c } = now.current;
    const at = c() ?? v.length;
    return v.slice(0, at).split('\n').length / Math.max(1, v.split('\n').length);
  }, []);
  return (
    <TextInput
      ref={inputRef}
      value={value}
      onChangeText={onText}
      onKeyPress={onKey}
      onSelectionChange={onSelection}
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
      style={[s.input, s.text]}
      accessibilityLabel="Description"
    />
  );
}

function TaskRow({
  line,
  accent,
  inputRef,
  onText,
  onSubmit,
  onSelection,
  onKey,
  onToggle,
  onIndent,
  onOutdent,
}: {
  line: Line;
  accent: Accent;
  inputRef: (r: TextInputInstance | null) => void;
  onText: (t: string) => void;
  onSubmit: () => void;
  onSelection: (e: TextInputSelectionChangeEvent) => void;
  onKey: (e: TextInputKeyPressEvent) => void;
  onToggle: () => void;
  onIndent: () => void;
  onOutdent: () => void;
}) {
  const handlers = useRef({ onIndent, onOutdent });
  useEffect(() => {
    handlers.current = { onIndent, onOutdent };
  });
  const config = useMemo(
    () => ({
      runOnJS: true,
      activeOffsetX: [-24, 24] as [number, number],
      failOffsetY: [-10, 10] as [number, number],
      onDeactivate: (e: { translationX: number }) => {
        if (e.translationX > 40) handlers.current.onIndent();
        else if (e.translationX < -40) handlers.current.onOutdent();
      },
    }),
    [],
  );
  const swipe = usePanGesture(config);
  const scroll = useScrollIntoView();
  const focused = useRef(false);
  return (
    <GestureDetector gesture={swipe}>
      <View style={[s.row, line.level === 1 && s.sub]}>
        <View style={s.box}>
          <Checkbox checked={line.done} onPress={onToggle} size={20} round accent={accent} />
        </View>
        <TextInput
          ref={inputRef}
          value={line.text}
          onChangeText={onText}
          onKeyPress={onKey}
          onSubmitEditing={onSubmit}
          onSelectionChange={onSelection}
          onFocus={() => {
            focused.current = true;
            scroll?.showFocused();
          }}
          onBlur={() => {
            focused.current = false;
          }}
          // A long task wraps onto more lines: keep it above the keyboard.
          onContentSizeChange={() => {
            if (focused.current) scroll?.showFocused();
          }}
          // Enter makes the next task instead of a line break.
          submitBehavior="submit"
          returnKeyType="next"
          multiline
          scrollEnabled={false}
          style={[s.input, s.task, line.done && s.doneText]}
          accessibilityLabel="Task"
        />
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  sub: { paddingLeft: 28 },
  // Lines up with the first line of the task's text.
  box: { paddingTop: 5, paddingRight: 10 },
  input: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 22,
    color: color.ink,
    paddingHorizontal: 0,
    textAlignVertical: 'top',
  },
  text: { paddingVertical: 6 },
  task: { paddingVertical: 4 },
  doneText: { color: color.ink3, textDecorationLine: 'line-through' },
});
