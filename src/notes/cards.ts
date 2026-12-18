/**
 * Links between notes, alarms, reminders and tasks, as the app shows them: what an alarm's card
 * in a note says, and what is linked to a note (the chips beside its folder chip).
 */
import { minutesOf, ymd } from '../lib/dates';
import { fmtDay, fmtTime, repeatLabel } from '../lib/format';
import { nextRing, titleOf } from '../lib/schedule';
import type { Item, QuickTask } from '../lib/types';
import type { CardItem, LinkedItem } from './editor/protocol';

/** What alarm and reminder cards show now: time, name, and when it rings ("Daily", "Sat 20 Dec", "Off"). */
export function itemCards(ids: string[], all: Item[], now: Date = new Date()): CardItem[] {
  return ids.map((id): CardItem => {
    const it = all.find((i) => i.id === id);
    if (!it) return { id, kind: 'alarm', time: '', line: '', state: 'gone' };
    const next = it.enabled ? nextRing(it, now) : null;
    const when = !it.enabled ? 'Off' : it.repeat === 'once' ? fmtDay(next ? ymd(next.at) : it.date, now) : repeatLabel(it);
    return { id, kind: it.kind, time: fmtTime(it.time), line: `${titleOf(it)} · ${when}`, state: it.enabled ? 'ok' : 'off' };
  });
}

/**
 * Beside a note's folder chip: its reminders and alarms (made from it, or linked to it from their
 * editor), then the tasks linked to it that aren't done.
 */
export function linkedToNote(id: string, items: Item[], tasks: QuickTask[], now: Date = new Date()): LinkedItem[] {
  return [
    ...items
      .filter((i) => i.noteId === id || i.noteIds?.includes(id))
      .map((i): LinkedItem => {
        const next = i.enabled ? nextRing(i, now) : null;
        return { id: i.id, kind: i.kind, label: next ? `${fmtDay(ymd(next.at), now)}, ${fmtTime(minutesOf(next.at))}` : 'Off' };
      }),
    ...tasks.filter((t) => t.noteId === id && !t.done).map((t): LinkedItem => ({ id: t.id, kind: 'task', label: t.text || 'Task' })),
  ];
}
