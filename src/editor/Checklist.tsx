import { useEffect, useMemo, useRef, useState } from 'react';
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

/**
 * Description with checklists: "- " starts a task, "-- " (or a swipe right) makes a subtask.
 * Enter makes the next point right below (it never adds a line break inside a point); Enter on an
 * empty task ends the list; Backspace on an empty line steps back.
 */
export function Checklist({
  lines,
  onChange,
  placeholder = 'Description',
  accent = ALARM_ACCENT,
}: {
  lines: Line[];
  onChange: (lines: Line[]) => void;
  placeholder?: string;
  accent?: Accent;
}) {
  const rows = lines.length ? lines : [newLine()];
  const refs = useRef(new Map<string, TextInputInstance | null>());
  const selections = useRef(new Map<string, { start: number; end: number }>());
  const [focusId, setFocusId] = useState<string | null>(null);
  // A point just made with Enter gets the cursor once it is laid out, so the page never jumps.
  const pendingFocus = useRef<{ id: string; atStart: boolean } | null>(null);

  useEffect(() => {
    if (!focusId) return;
    const input = refs.current.get(focusId);
    if (input) {
      input.focus();
      setFocusId(null);
    }
  }, [focusId, lines]);

  const replace = (next: Line[]) => onChange(next.length ? next : [newLine()]);

  /** Splits the point at the cursor: what was after the cursor becomes the next point. */
  const split = (index: number, before: string, after: string) => {
    const line = rows[index];
    const next = rows.slice();
    if (line.type === 'task' && before.trim() === '' && after.trim() === '') {
      // Enter on an empty task leaves the list (a subtask first steps out to a task).
      next[index] = { ...line, type: line.level === 1 ? 'task' : 'text', level: 0, text: '' };
      replace(next);
      return;
    }
    next[index] = { ...line, text: before };
    const added = newLine({ type: line.type, level: line.level, text: after });
    next.splice(index + 1, 0, added);
    pendingFocus.current = { id: added.id, atStart: after.length > 0 };
    replace(next);
  };

  const submit = (index: number) => {
    const line = rows[index];
    const end = line.text.length;
    const sel = selections.current.get(line.id) ?? { start: end, end };
    // The new point starts with the next word, not with the space before it.
    split(index, line.text.slice(0, Math.min(sel.start, end)), line.text.slice(Math.min(sel.end, end)).trimStart());
  };

  const focusIfPending = (id: string) => {
    const p = pendingFocus.current;
    if (!p || p.id !== id) return;
    pendingFocus.current = null;
    const input = refs.current.get(id);
    if (!input) return;
    input.focus();
    // Cursor at the start of the moved text (not on the web preview, which lacks setSelection).
    if (p.atStart && typeof input.setSelection === 'function') input.setSelection(0, 0);
  };

  const changeText = (index: number, text: string) => {
    const line = rows[index];
    const next = rows.slice();
    if (text.includes('\n')) {
      // Pasted text, or a keyboard that still sends a line break: same as Enter.
      const at = text.indexOf('\n');
      split(index, text.slice(0, at), text.slice(at + 1).replace(/\n/g, ' ').trimStart());
      return;
    }
    const sub = /^(--|—|–)\s/.exec(text);
    if (sub) {
      next[index] = { ...line, type: 'task', level: 1, text: text.slice(sub[0].length) };
      tick();
    } else if (/^-\s/.test(text) && (line.type === 'text' || line.level === 0)) {
      next[index] = { ...line, type: 'task', level: line.type === 'task' ? 1 : 0, text: text.slice(2) };
      tick();
    } else {
      next[index] = { ...line, text };
    }
    replace(next);
  };

  const keyPress = (index: number, e: TextInputKeyPressEvent) => {
    if (e.nativeEvent.key !== 'Backspace') return;
    const line = rows[index];
    if (line.text !== '') return;
    const next = rows.slice();
    if (line.type === 'task' && line.level === 1) {
      next[index] = { ...line, level: 0 };
    } else if (line.type === 'task') {
      next[index] = { ...line, type: 'text' };
    } else if (index > 0) {
      next.splice(index, 1);
      setFocusId(rows[index - 1].id);
    } else {
      return;
    }
    replace(next);
  };

  const setLevel = (index: number, level: 0 | 1) => {
    const line = rows[index];
    if (line.type !== 'task' || line.level === level) return;
    const next = rows.slice();
    next[index] = { ...line, level };
    tick();
    replace(next);
  };

  const toggle = (index: number) => {
    const next = rows.slice();
    next[index] = { ...rows[index], done: !rows[index].done };
    tick();
    replace(next);
  };

  return (
    <View>
      {rows.map((line, i) => (
        <LineRow
          key={line.id}
          line={line}
          accent={accent}
          placeholder={i === 0 && rows.length === 1 ? placeholder : undefined}
          inputRef={(r) => {
            refs.current.set(line.id, r);
          }}
          onText={(t) => changeText(i, t)}
          onSubmit={() => submit(i)}
          onSelection={(e) => selections.current.set(line.id, e.nativeEvent.selection)}
          onLaidOut={() => focusIfPending(line.id)}
          onKey={(e) => keyPress(i, e)}
          onToggle={() => toggle(i)}
          onIndent={() => setLevel(i, 1)}
          onOutdent={() => setLevel(i, 0)}
        />
      ))}
    </View>
  );
}

function LineRow({
  line,
  accent,
  placeholder,
  inputRef,
  onText,
  onSubmit,
  onSelection,
  onLaidOut,
  onKey,
  onToggle,
  onIndent,
  onOutdent,
}: {
  line: Line;
  accent: Accent;
  placeholder?: string;
  inputRef: (r: TextInputInstance | null) => void;
  onText: (t: string) => void;
  onSubmit: () => void;
  onSelection: (e: TextInputSelectionChangeEvent) => void;
  onLaidOut: () => void;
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
  const isTask = line.type === 'task';
  return (
    <GestureDetector gesture={swipe}>
      <View style={[s.row, isTask && line.level === 1 && s.sub]} onLayout={onLaidOut}>
        {isTask ? (
          <View style={s.box}>
            <Checkbox checked={line.done} onPress={onToggle} size={20} round accent={accent} />
          </View>
        ) : null}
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
          // A long point wraps onto more lines: keep the cursor above the keyboard.
          onContentSizeChange={() => {
            if (focused.current) scroll?.showFocused();
          }}
          // Enter makes the next point instead of a line break.
          submitBehavior="submit"
          returnKeyType="next"
          placeholder={placeholder}
          placeholderTextColor={color.ink3}
          multiline
          scrollEnabled={false}
          style={[s.input, isTask && line.done && s.doneText]}
          accessibilityLabel={isTask ? 'Task' : 'Description'}
        />
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  sub: { paddingLeft: 28 },
  box: { paddingTop: 9, paddingRight: 10 },
  input: {
    flex: 1,
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 22,
    color: color.ink,
    paddingVertical: 8,
    paddingHorizontal: 0,
    textAlignVertical: 'top',
  },
  doneText: { color: color.ink3, textDecorationLine: 'line-through' },
});
