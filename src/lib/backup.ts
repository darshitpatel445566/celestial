import { newItem } from './defaults';
import type {
  CustomRepeat,
  Freq,
  Item,
  Line,
  Mission,
  MissionType,
  RepeatPreset,
  Snooze,
  SoundPrefs,
  Tag,
  Unit,
  WindowFrom,
  WindowUntil,
} from './types';

/**
 * Backups are plain JSON text, so they can be sent to yourself on WhatsApp or saved anywhere.
 * Restoring checks every field: anything missing gets the app's default, anything broken is
 * dropped, so a bad backup can never leave an alarm half-set.
 */

export const BACKUP_VERSION = 1;

export type BackupData = {
  items: Item[];
  tags: Tag[];
  sliderHint: { alarm: boolean; pre: boolean };
};

type BackupFile = {
  app: 'celestial';
  kind: 'backup';
  version: number;
  madeAt: string;
  data: BackupData;
};

export type ParsedBackup =
  | { ok: true; data: BackupData; madeAt: Date | null; skipped: number }
  | { ok: false; reason: string };

export function makeBackup(data: BackupData, now: Date = new Date()): string {
  const file: BackupFile = { app: 'celestial', kind: 'backup', version: BACKUP_VERSION, madeAt: now.toISOString(), data };
  return JSON.stringify(file);
}

const REPEATS: readonly RepeatPreset[] = [
  'once',
  'daily',
  'weekdays',
  'weekends',
  'weekly',
  'fortnightly',
  'monthly',
  '3months',
  '6months',
  'yearly',
  'custom',
];
const FREQS: readonly Freq[] = ['daily', 'weekly', 'monthly', 'yearly'];
const UNITS: readonly Unit[] = ['day', 'week', 'month'];
const MISSIONS: readonly MissionType[] = ['none', 'maths', 'tiles', 'typing'];
const YMD = /^\d{4}-\d{2}-\d{2}$/;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const isYmd = (v: unknown): v is string => isStr(v) && YMD.test(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => isStr(v) && (list as readonly string[]).includes(v);
const ints = (v: unknown, min: number, max: number): number[] =>
  Array.isArray(v) ? v.filter((n): n is number => isNum(n) && Number.isInteger(n) && n >= min && n <= max) : [];

function normalizeLine(v: unknown): Line | null {
  if (!isObj(v) || !isStr(v.id) || !isStr(v.text)) return null;
  return {
    id: v.id,
    text: v.text,
    type: v.type === 'task' ? 'task' : 'text',
    level: v.level === 1 ? 1 : 0,
    done: v.done === true,
  };
}

function normalizeCustom(v: unknown, base: CustomRepeat): CustomRepeat {
  if (!isObj(v)) return base;
  return {
    freq: oneOf(FREQS, v.freq) ? v.freq : base.freq,
    every: isNum(v.every) && v.every >= 1 ? Math.round(v.every) : base.every,
    weekdays: ints(v.weekdays, 0, 6),
    monthDays: ints(v.monthDays, 1, 31),
    months: ints(v.months, 0, 11),
  };
}

function normalizeFrom(v: unknown): WindowFrom {
  if (isObj(v) && v.kind === 'before' && isNum(v.n) && v.n > 0 && oneOf(UNITS, v.unit)) {
    return { kind: 'before', n: Math.round(v.n), unit: v.unit };
  }
  return { kind: 'none' };
}

function normalizeUntil(v: unknown): WindowUntil {
  if (isObj(v) && v.kind === 'after' && isNum(v.n) && v.n > 0 && oneOf(UNITS, v.unit)) {
    return { kind: 'after', n: Math.round(v.n), unit: v.unit };
  }
  if (isObj(v) && v.kind === 'date' && isYmd(v.date)) return { kind: 'date', date: v.date };
  return { kind: 'event' };
}

function normalizeMission(v: unknown, base: Mission): Mission {
  if (!isObj(v)) return base;
  return {
    type: oneOf(MISSIONS, v.type) ? v.type : base.type,
    level: isNum(v.level) && v.level >= 1 && v.level <= 5 ? Math.round(v.level) : base.level,
    rounds: isNum(v.rounds) && v.rounds >= 1 ? Math.round(v.rounds) : base.rounds,
    sentences: Array.isArray(v.sentences) ? v.sentences.filter(isStr) : [],
  };
}

function normalizeSnooze(v: unknown, base: Snooze): Snooze {
  if (!isObj(v)) return base;
  return {
    minutes: isNum(v.minutes) && v.minutes >= 1 ? Math.round(v.minutes) : base.minutes,
    times: isNum(v.times) && v.times >= 0 ? Math.round(v.times) : base.times,
  };
}

function normalizeSound(v: unknown, base: SoundPrefs): SoundPrefs {
  if (!isObj(v)) return base;
  return {
    main: isStr(v.main) && v.main ? v.main : base.main,
    pre: isStr(v.pre) && v.pre ? v.pre : base.pre,
    rising: isBool(v.rising) ? v.rising : base.rising,
    vibrate: isBool(v.vibrate) ? v.vibrate : base.vibrate,
  };
}

/** One alarm or reminder from a backup, or null when its core (id, kind, day, time) is broken. */
export function normalizeItem(v: unknown): Item | null {
  if (!isObj(v)) return null;
  if (!isStr(v.id) || !v.id) return null;
  if (v.kind !== 'alarm' && v.kind !== 'reminder') return null;
  if (!isYmd(v.date)) return null;
  if (!isNum(v.time) || v.time < 0 || v.time > 1439) return null;
  const base = newItem(v.kind);
  const item: Item = {
    ...base,
    id: v.id,
    kind: v.kind,
    enabled: isBool(v.enabled) ? v.enabled : base.enabled,
    date: v.date,
    time: Math.round(v.time),
    lead: isNum(v.lead) && v.lead >= 0 ? v.lead : base.lead,
    gap: isNum(v.gap) && v.gap > 0 ? v.gap : base.gap,
    pins: Array.isArray(v.pins) ? v.pins.filter((n): n is number => isNum(n) && n > 0) : [],
    name: isStr(v.name) ? v.name : '',
    lines: Array.isArray(v.lines) ? v.lines.map(normalizeLine).filter((l): l is Line => l !== null) : [],
    tagId: isStr(v.tagId) ? v.tagId : null,
    energy: v.energy === 0 || v.energy === 1 || v.energy === 2 || v.energy === 3 ? v.energy : null,
    repeat: oneOf(REPEATS, v.repeat) ? v.repeat : 'once',
    custom: normalizeCustom(v.custom, base.custom),
    endRepeat: isYmd(v.endRepeat) ? v.endRepeat : null,
    from: normalizeFrom(v.from),
    until: normalizeUntil(v.until),
    ringLikeAlarm: v.ringLikeAlarm === true,
    mission: normalizeMission(v.mission, base.mission),
    snooze: normalizeSnooze(v.snooze, base.snooze),
    sound: normalizeSound(v.sound, base.sound),
    done: Array.isArray(v.done) ? v.done.filter(isStr).slice(-60) : [],
    createdAt: isNum(v.createdAt) ? v.createdAt : base.createdAt,
    updatedAt: isNum(v.updatedAt) ? v.updatedAt : base.updatedAt,
  };
  if (isStr(v.tasksFor)) item.tasksFor = v.tasksFor;
  if (Array.isArray(v.skip)) {
    const skip = v.skip.filter((k): k is string => isStr(k) && isYmd(k.slice(0, 10))).slice(-40);
    if (skip.length) item.skip = skip;
  }
  return item;
}

function normalizeTag(v: unknown): Tag | null {
  if (!isObj(v) || !isStr(v.id) || !v.id || !isStr(v.name) || !isStr(v.color)) return null;
  return { id: v.id, name: v.name, color: v.color };
}

/** Finds the JSON in pasted text (messengers may add words around it) and parses it. */
function parseJsonLoose(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no json');
  const body = text.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    // Some notes apps turn straight quotes into curly ones.
    return JSON.parse(body.replace(/[“”„‟″]/g, '"'));
  }
}

export function parseBackup(text: string): ParsedBackup {
  if (!text.trim()) return { ok: false, reason: 'The box is empty. Long-press it and tap Paste.' };
  let raw: unknown;
  try {
    raw = parseJsonLoose(text);
  } catch {
    return { ok: false, reason: 'This doesn’t look like a Celestial backup. Paste the whole message, from { to }.' };
  }
  if (!isObj(raw) || raw.app !== 'celestial' || raw.kind !== 'backup' || !isObj(raw.data)) {
    return { ok: false, reason: 'This isn’t a Celestial backup.' };
  }
  if (isNum(raw.version) && raw.version > BACKUP_VERSION) {
    return { ok: false, reason: 'This backup comes from a newer version of Celestial. Update the app first.' };
  }
  const data = raw.data;
  const rawItems = Array.isArray(data.items) ? data.items : [];
  const byId = new Map<string, Item>();
  let skipped = 0;
  for (const r of rawItems) {
    const item = normalizeItem(r);
    if (item) byId.set(item.id, item);
    else skipped++;
  }
  const tags: Tag[] = [];
  const seenTags = new Set<string>();
  for (const r of Array.isArray(data.tags) ? data.tags : []) {
    const tag = normalizeTag(r);
    if (tag && !seenTags.has(tag.id)) {
      seenTags.add(tag.id);
      tags.push(tag);
    }
  }
  // An alarm pointing at a tag that isn't in the backup simply has no tag.
  const items = [...byId.values()].map((i) => (i.tagId && !seenTags.has(i.tagId) ? { ...i, tagId: null } : i));
  const hint = isObj(data.sliderHint) ? data.sliderHint : {};
  const madeAt = isStr(raw.madeAt) && !Number.isNaN(Date.parse(raw.madeAt)) ? new Date(raw.madeAt) : null;
  return {
    ok: true,
    data: {
      items,
      tags,
      sliderHint: { alarm: hint.alarm !== false, pre: hint.pre !== false },
    },
    madeAt,
    skipped,
  };
}

export function countsLine(data: BackupData): string {
  const alarms = data.items.filter((i) => i.kind === 'alarm').length;
  const reminders = data.items.length - alarms;
  const part = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  return [part(alarms, 'alarm', 'alarms'), part(reminders, 'reminder', 'reminders'), part(data.tags.length, 'tag', 'tags')].join(' · ');
}
