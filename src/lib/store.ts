import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { DEFAULT_TAGS, uid } from './defaults';
import { rollForwardIfPast } from './schedule';
import { appStorage } from './storage';
import type { PendingActions } from '../../modules/celestial-alarm';
import type { IconName } from '../ui/Icon';
import type { Item, Line, QuickTask, Tag } from './types';

type State = {
  items: Item[];
  tags: Tag[];
  /** First-use hint under the slider until both handles were dragged */
  sliderHint: { alarm: boolean; pre: boolean };
  /** Single-line tasks from the Tasks page */
  tasks: QuickTask[];
  addQuickTask: (text: string, day: string | null, noteId?: string | null) => string;
  updateQuickTask: (id: string, patch: Partial<Pick<QuickTask, 'text' | 'day' | 'noteId'>>) => void;
  setQuickTaskDone: (id: string, done: boolean) => void;
  removeQuickTask: (id: string) => void;
  /** These tasks in this order (one day's, after a drag) */
  orderQuickTasks: (ids: string[]) => void;
  upsert: (item: Item) => void;
  remove: (id: string) => void;
  setEnabled: (id: string, on: boolean) => void;
  setDone: (id: string, occurrence: string, done: boolean) => void;
  setLines: (id: string, lines: Line[]) => void;
  /** The rings left out with "Skip next…" (see Item.skip); empty list = none */
  setSkip: (id: string, skip: string[]) => void;
  /** Tick or untick one task for an occurrence (repeating items start each occurrence fresh). */
  toggleTask: (id: string, lineId: string, occurrence: string | null) => void;
  /** Apply ticks and "Mark done" taps made in notifications. */
  applyPending: (p: PendingActions) => void;
  addTag: (name: string, color: string) => Tag;
  updateTag: (id: string, patch: Partial<Omit<Tag, 'id'>>) => void;
  removeTag: (id: string) => void;
  markSliderUsed: (which: 'alarm' | 'pre') => void;
};

/** Sets (or flips, when `done` is undefined) one task for an occurrence. */
function setTask(item: Item, lineId: string, occurrence: string | null, done: boolean | undefined): Item {
  const repeating = item.repeat !== 'once' && !!occurrence;
  const fresh = repeating && item.tasksFor !== occurrence;
  const lines = item.lines.map((l) => {
    const base = fresh && l.type === 'task' ? { ...l, done: false } : l;
    return l.id === lineId ? { ...base, done: done ?? !base.done } : base;
  });
  return { ...item, lines, tasksFor: repeating ? (occurrence as string) : item.tasksFor };
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      items: [],
      tags: DEFAULT_TAGS,
      sliderHint: { alarm: false, pre: false },
      tasks: [],
      addQuickTask: (text, day, noteId = null) => {
        const id = uid();
        const order = get().tasks.reduce((m, t) => Math.max(m, t.order), 0) + 1;
        const task: QuickTask = { id, text: text.trim(), day, done: false, doneAt: null, createdAt: Date.now(), order };
        if (noteId) task.noteId = noteId;
        set((s) => ({ tasks: [...s.tasks, task] }));
        return id;
      },
      updateQuickTask: (id, patch) => set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
      setQuickTaskDone: (id, done) =>
        set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, done, doneAt: done ? Date.now() : null } : t)) })),
      removeQuickTask: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })),
      orderQuickTasks: (ids) =>
        set((s) => {
          const at = new Map(ids.map((id, i) => [id, i]));
          return { tasks: s.tasks.map((t) => (at.has(t.id) ? { ...t, order: at.get(t.id) as number } : t)) };
        }),
      upsert: (item) =>
        set((s) => {
          const next = { ...item, updatedAt: Date.now() };
          const exists = s.items.some((i) => i.id === item.id);
          return { items: exists ? s.items.map((i) => (i.id === item.id ? next : i)) : [...s.items, next] };
        }),
      remove: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
      setEnabled: (id, on) =>
        set((s) => ({
          items: s.items.map((i) =>
            i.id === id ? (on ? rollForwardIfPast({ ...i, enabled: true }) : { ...i, enabled: false }) : i,
          ),
        })),
      setDone: (id, occurrence, done) =>
        set((s) => ({
          items: s.items.map((i) => {
            if (i.id !== id) return i;
            const rest = i.done.filter((d) => d !== occurrence);
            return { ...i, done: done ? [...rest, occurrence].slice(-60) : rest };
          }),
        })),
      setLines: (id, lines) => set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, lines } : i)) })),
      setSkip: (id, skip) =>
        set((s) => ({
          items: s.items.map((i) => (i.id === id ? { ...i, skip: skip.length ? skip : undefined } : i)),
        })),
      toggleTask: (id, lineId, occurrence) =>
        set((s) => ({
          items: s.items.map((i) => (i.id === id ? setTask(i, lineId, occurrence, undefined) : i)),
        })),
      applyPending: (p) =>
        set((s) => {
          let items = s.items;
          for (const t of p.toggles ?? []) {
            items = items.map((i) => (i.id === t.alarmId ? setTask(i, t.taskId, t.occurrence, t.done) : i));
          }
          for (const d of p.done ?? []) {
            items = items.map((i) =>
              i.id === d.alarmId ? { ...i, done: [...i.done.filter((x) => x !== d.occurrence), d.occurrence].slice(-60) } : i,
            );
          }
          return { items };
        }),
      addTag: (name, color) => {
        const tag = { id: uid('t'), name: name.trim(), color };
        set((s) => ({ tags: [...s.tags, tag] }));
        return tag;
      },
      updateTag: (id, patch) => set((s) => ({ tags: s.tags.map((t) => (t.id === id ? { ...t, ...patch } : t)) })),
      removeTag: (id) =>
        set((s) => ({
          tags: s.tags.filter((t) => t.id !== id),
          items: s.items.map((i) => (i.tagId === id ? { ...i, tagId: null } : i)),
        })),
      markSliderUsed: (which) => set((s) => ({ sliderHint: { ...s.sliderHint, [which]: true } })),
    }),
    {
      name: 'celestial-v1',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({ items: s.items, tags: s.tags, sliderHint: s.sliderHint, tasks: s.tasks }),
    },
  ),
);

/** The tabs along the bottom bar. */
export type HomePage = 'alarms' | 'tasks' | 'notes' | 'claude' | 'browser';

/** The chips over the Alarms and Tasks lists: everything, one kind, or one tag. */
export type HomeFilter = 'all' | 'alarm' | 'reminder' | `tag:${string}`;

/** Short-lived UI state shared between screens (toast after saving, update banner, alarm errors). */
type Ui = {
  toast: { text: string; undo?: () => void; icon?: IconName; id: number } | null;
  /** Shared by the Alarms and Tasks tabs */
  homeFilter: HomeFilter;
  setHomeFilter: (filter: HomeFilter) => void;
  updateReady: boolean;
  /** Set when the phone refused the alarm schedule; cleared by the next successful sync */
  alarmError: string | null;
  showToast: (text: string, undo?: () => void, icon?: IconName) => void;
  hideToast: () => void;
  /** The tabs at the bottom slide away while a page is read in the Browser tab */
  barHidden: boolean;
  setBarHidden: (v: boolean) => void;
  setUpdateReady: (v: boolean) => void;
  setAlarmError: (v: string | null) => void;
};

export const useUi = create<Ui>()((set) => ({
  toast: null,
  homeFilter: 'all',
  setHomeFilter: (filter) => set({ homeFilter: filter }),
  updateReady: false,
  alarmError: null,
  showToast: (text, undo, icon) => set({ toast: { text, undo, icon, id: Date.now() } }),
  hideToast: () => set({ toast: null }),
  barHidden: false,
  setBarHidden: (v) => set((s) => (s.barHidden === v ? s : { barHidden: v })),
  setUpdateReady: (v) => set({ updateReady: v }),
  setAlarmError: (v) => set({ alarmError: v }),
}));
