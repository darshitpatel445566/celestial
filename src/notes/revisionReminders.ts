/**
 * Revision reminders: on a day with notes due (or late), one notification at each reminder time
 * (7 AM, 10 AM, 1 PM, 4 PM, 8 PM unless changed) listing them all. They are not alarms and never
 * show on the Alarms screen; they ride along with the alarms' own triggers (engine.setExtraTriggers).
 * A tap opens the note when one is due, else the Revision page (src/app/+native-intent.tsx).
 */
import { AppState } from 'react-native';

import type { NativeTrigger } from '../../modules/celestial-alarm';
import { today, wallClock } from '../lib/dates';
import { cancelSnooze, dismissReminder, setExtraTriggers, syncSchedule } from '../lib/engine';
import { logProblem } from '../lib/problems';
import { appStorage } from '../lib/storage';
import { useStore } from '../lib/store';
import { DEFAULT_TIMES, reminderSlots, type Slot } from './revision';
import { dueNotes } from './revisionDb';
import { notesDb, onNotesChanged } from './store';

/** The alarm id the revision notification goes by (one notification, replaced at each time). */
export const REVISION_ALARM = 'revision';
const TIMES_KEY = 'revision.times';
const TAP_KEY = 'revision.tap';
const LAST_KEY = 'revision.triggers';
/** Reminders are set this far ahead (a due day's own ones), and late ones for the first week. */
const AHEAD_DAYS = 60;
const CARRY_DAYS = 7;

// The last reminders set, so alarms re-synced before the notes database opens (at start) keep them.
try {
  const raw = appStorage.getItem(LAST_KEY);
  const last = typeof raw === 'string' ? (JSON.parse(raw) as NativeTrigger[]) : [];
  const now = Date.now();
  setExtraTriggers(Array.isArray(last) ? last.filter((t) => t.at > now) : []);
} catch {
  // none
}

export function reminderTimes(): number[] {
  try {
    const raw = appStorage.getItem(TIMES_KEY);
    const t = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(t)) {
      const ok = [...new Set(t.filter((m): m is number => Number.isInteger(m) && m >= 0 && m < 1440))].sort((a, b) => a - b);
      if (ok.length) return ok;
    }
  } catch {
    // unreadable: the usual times
  }
  return DEFAULT_TIMES;
}

export function setReminderTimes(times: number[]): void {
  appStorage.setItem(TIMES_KEY, JSON.stringify([...new Set(times)].sort((a, b) => a - b)));
  syncRevisionSoon(0);
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function toTrigger(s: Slot): NativeTrigger {
  const wall = wallClock(s.at);
  const one = s.notes.length === 1 ? s.notes[0] : null;
  const late = s.notes.some((x) => x.late > 0);
  const lines = s.notes.slice(0, 8).map((x) => (x.late > 0 ? `${x.title} · ${plural(x.late, 'day')} late` : x.title));
  if (s.notes.length > 8) lines.push(`+${s.notes.length - 8} more in the app`);
  return {
    id: `${REVISION_ALARM}:${wall}`,
    alarmId: REVISION_ALARM,
    kind: 'main',
    style: 'notify',
    wall,
    at: s.at.getTime(),
    title: one ? `Revise: ${one.title}` : `Revise ${s.notes.length} notes`,
    body: lines.join('\n'),
    sound: '',
    rising: false,
    vibrate: true,
    ringMinutes: 1,
    // Its Snooze waits until the next reminder time (after 8 PM: the morning).
    snoozeMinutes: Math.max(1, Math.round((s.next.getTime() - s.at.getTime()) / 60000)),
    snoozeLimit: 0,
    occurrence: s.day,
    itemKind: 'reminder',
    due: one ? (one.late > 0 ? `${plural(one.late, 'day')} late` : 'Due today') : s.notes.map((x) => x.title).join(' · '),
    overdue: late,
    canDone: false,
  };
}

/** Rebuilds the revision reminders from the notes (and remembers, per day, which notes a tap means). */
export async function syncRevisionReminders(): Promise<void> {
  const db = await notesDb();
  const notes = await dueNotes(db);
  const slots = reminderSlots(notes, reminderTimes(), new Date(), AHEAD_DAYS, CARRY_DAYS);
  const triggers = slots.map(toTrigger);
  setExtraTriggers(triggers);
  syncSchedule(useStore.getState().items);
  appStorage.setItem(LAST_KEY, JSON.stringify(triggers));
  const byDay: Record<string, string[]> = {};
  for (const s of slots) byDay[s.day] = s.notes.map((x) => x.id);
  const now = today();
  if (!byDay[now]) byDay[now] = notes.filter((x) => x.due <= now).map((x) => x.id);
  appStorage.setItem(TAP_KEY, JSON.stringify(byDay));
}

/** Where a tap on the revision notification goes (read synchronously when the app opens from it). */
export function revisionTapPath(): string {
  try {
    const raw = appStorage.getItem(TAP_KEY);
    const byDay = typeof raw === 'string' ? (JSON.parse(raw) as Record<string, string[]>) : {};
    const ids = byDay[today()] ?? [];
    if (ids.length === 1) return `/note?id=${encodeURIComponent(ids[0])}&from=Revision`;
  } catch {
    // the page then
  }
  return '/notes/revision';
}

/** After Done / Skip / a plan change in the app: the notification on screen is out of date. */
export function clearShownRevision(): void {
  dismissReminder(REVISION_ALARM);
  cancelSnooze(REVISION_ALARM);
}

let timer: ReturnType<typeof setTimeout> | null = null;
export function syncRevisionSoon(ms = 1500): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    syncRevisionReminders().catch((e) => logProblem('Setting revision reminders', e));
  }, ms);
}

/** From the root layout: now, after any change to notes, and whenever the app comes back (a new day). */
export function startRevisionReminders(): () => void {
  syncRevisionSoon(1500);
  const off = onNotesChanged(() => syncRevisionSoon());
  const sub = AppState.addEventListener('change', (st) => {
    if (st === 'active') syncRevisionSoon(800);
  });
  return () => {
    off();
    sub.remove();
    if (timer) clearTimeout(timer);
    timer = null;
  };
}
