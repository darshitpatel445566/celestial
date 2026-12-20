import { folderKindOf, type NotesBackup } from '../notes/sql';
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
  QuickTask,
} from './types';

/**
 * Backups are plain JSON text, so they can be sent to yourself on WhatsApp or saved anywhere.
 * Restoring checks every field: anything missing gets the app's default, anything broken is
 * dropped, so a bad backup can never leave an alarm half-set.
 */

/** 2 added notes and folders (8 Dec 2026). Version 1 backups still restore. */
export const BACKUP_VERSION = 2;

export type BackupData = {
  items: Item[];
  tags: Tag[];
  sliderHint: { alarm: boolean; pre: boolean };
  /** Single-line tasks (backups from before 18 Dec 2026 have none) */
  tasks?: QuickTask[];
  /** Notes and their folders, Recently deleted included */
  notes?: NotesBackup;
  /** Revision reminder times (minutes after midnight) */
  revisionTimes?: number[];
  /** Celestial's browser: bookmarks, recent pages, tab groups (as its store keeps them) */
  browser?: Record<string, unknown>;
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
  if (isStr(v.noteId) && v.noteId) item.noteId = v.noteId;
  if (isStr(v.taskId) && v.taskId) item.taskId = v.taskId;
  for (const key of ['noteIds', 'taskIds'] as const) {
    const list = v[key];
    if (!Array.isArray(list)) continue;
    const ids = list.filter((k): k is string => isStr(k) && !!k).slice(0, 50);
    if (ids.length) item[key] = [...new Set(ids)];
  }
  if (Array.isArray(v.skip)) {
    const skip = v.skip.filter((k): k is string => isStr(k) && isYmd(k.slice(0, 10))).slice(-40);
    if (skip.length) item.skip = skip;
  }
  return item;
}

function normalizeQuickTask(v: unknown): QuickTask | null {
  if (!isObj(v) || !isStr(v.id) || !v.id || !isStr(v.text)) return null;
  return {
    id: v.id,
    text: v.text,
    day: isStr(v.day) && isYmd(v.day) ? v.day : null,
    done: v.done === true,
    doneAt: isNum(v.doneAt) ? v.doneAt : null,
    createdAt: isNum(v.createdAt) ? v.createdAt : 0,
    order: isNum(v.order) ? v.order : 0,
    ...(isStr(v.noteId) && v.noteId ? { noteId: v.noteId } : {}),
  };
}

function normalizeTag(v: unknown): Tag | null {
  if (!isObj(v) || !isStr(v.id) || !v.id || !isStr(v.name) || !isStr(v.color)) return null;
  return { id: v.id, name: v.name, color: v.color };
}

const FONTS = ['sans', 'serif', 'mono'] as const;

/** A backup's notes and folders; broken ones are left out (counted in `skipped`). */
export function normalizeNotes(v: unknown): { notes: NotesBackup; skipped: number } {
  const out: NotesBackup = { folders: [], notes: [] };
  let skipped = 0;
  if (!isObj(v)) return { notes: out, skipped };
  const seen = new Set<string>();
  for (const f of Array.isArray(v.folders) ? v.folders : []) {
    if (!isObj(f) || !isStr(f.id) || !f.id || !isStr(f.name) || seen.has(f.id)) {
      skipped++;
      continue;
    }
    seen.add(f.id);
    out.folders.push({
      id: f.id,
      parentId: isStr(f.parentId) && f.parentId ? f.parentId : null,
      name: f.name.slice(0, 80) || 'Folder',
      kind: folderKindOf(f.kind),
      color: isStr(f.color) ? f.color : '',
      favourite: f.favourite === true,
      favOrder: isNum(f.favOrder) ? f.favOrder : 0,
      createdAt: isNum(f.createdAt) ? f.createdAt : Date.now(),
      updatedAt: isNum(f.updatedAt) ? f.updatedAt : Date.now(),
    });
  }
  const notes = new Set<string>();
  for (const n of Array.isArray(v.notes) ? v.notes : []) {
    if (!isObj(n) || !isStr(n.id) || !n.id || !isStr(n.folderId) || !isNum(n.updatedAt) || notes.has(n.id)) {
      skipped++;
      continue;
    }
    notes.add(n.id);
    out.notes.push({
      id: n.id,
      folderId: n.folderId,
      title: isStr(n.title) ? n.title : '',
      html: isStr(n.html) ? n.html : '',
      text: isStr(n.text) ? n.text : '',
      font: oneOf(FONTS, n.font) ? n.font : 'sans',
      tags: isStr(n.tags) ? n.tags : '',
      checks: isNum(n.checks) ? Math.max(0, Math.round(n.checks)) : 0,
      checked: isNum(n.checked) ? Math.max(0, Math.round(n.checked)) : 0,
      pinnedIn: Array.isArray(n.pinnedIn)
        ? n.pinnedIn.filter(isStr)
        : n.pinFolder === true
          ? [n.folderId]
          : [],
      pinHome: n.pinHome === true,
      inTasks: n.inTasks === true,
      taskColor: isStr(n.taskColor) && /^#[0-9a-f]{6}$/i.test(n.taskColor) ? n.taskColor : '',
      createdAt: isNum(n.createdAt) ? n.createdAt : n.updatedAt,
      updatedAt: n.updatedAt,
      deletedAt: isNum(n.deletedAt) ? n.deletedAt : null,
    });
  }
  const kinds = ['photo', 'pdf', 'file', 'voice'] as const;
  const atts: NonNullable<NotesBackup['attachments']> = [];
  for (const a of Array.isArray(v.attachments) ? v.attachments : []) {
    if (!isObj(a) || !isStr(a.id) || !a.id || !isStr(a.noteId) || !oneOf(kinds, a.kind)) {
      skipped++;
      continue;
    }
    const num = (x: unknown) => (isNum(x) ? x : null);
    atts.push({
      id: a.id,
      noteId: a.noteId,
      kind: a.kind,
      name: isStr(a.name) ? a.name : 'File',
      mime: isStr(a.mime) ? a.mime : '',
      ext: isStr(a.ext) ? a.ext.replace(/[^a-z0-9]/gi, '').slice(0, 8) : '',
      size: isNum(a.size) ? a.size : 0,
      width: num(a.width),
      height: num(a.height),
      duration: num(a.duration),
      pages: num(a.pages),
      text: isStr(a.text) ? a.text : '',
      readState: a.readState === 'waiting' || a.readState === 'done' || a.readState === 'failed' ? a.readState : '',
      createdAt: isNum(a.createdAt) ? a.createdAt : Date.now(),
    });
  }
  if (atts.length) out.attachments = atts;
  const marks: NonNullable<NotesBackup['webHighlights']> = [];
  for (const h of Array.isArray(v.webHighlights) ? v.webHighlights : []) {
    if (!isObj(h) || !isStr(h.id) || !h.id || !isStr(h.url) || !/^https?:\/\//i.test(h.url) || !isStr(h.quote) || !h.quote) {
      skipped++;
      continue;
    }
    marks.push({
      id: h.id,
      url: h.url,
      title: isStr(h.title) ? h.title : '',
      quote: h.quote,
      prefix: isStr(h.prefix) ? h.prefix : '',
      suffix: isStr(h.suffix) ? h.suffix : '',
      color: isStr(h.color) && /^(yellow|green|blue|pink|purple)$/.test(h.color) ? h.color : 'yellow',
      note: isStr(h.note) ? h.note : '',
      createdAt: isNum(h.createdAt) ? h.createdAt : Date.now(),
    });
  }
  if (marks.length) out.webHighlights = marks;
  const revisions: NonNullable<NotesBackup['revisions']> = [];
  for (const r of Array.isArray(v.revisions) ? v.revisions : []) {
    if (isObj(r) && isStr(r.id) && r.id && isStr(r.revise) && r.revise) revisions.push({ id: r.id, revise: r.revise, next: isStr(r.next) ? r.next : null });
    else skipped++;
  }
  if (revisions.length) out.revisions = revisions;
  const plans: NonNullable<NotesBackup['plans']> = [];
  for (const p of Array.isArray(v.plans) ? v.plans : []) {
    if (isObj(p) && isStr(p.id) && p.id && isStr(p.name) && isStr(p.gaps) && isStr(p.after)) {
      plans.push({
        id: p.id,
        name: p.name,
        gaps: p.gaps,
        after: p.after,
        every: isNum(p.every) ? p.every : 0,
        is_default: p.is_default ? 1 : 0,
        created_at: isNum(p.created_at) ? p.created_at : Date.now(),
        updated_at: isNum(p.updated_at) ? p.updated_at : Date.now(),
      });
    } else skipped++;
  }
  if (plans.length) out.plans = plans;
  return { notes: out, skipped };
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
  const notes = 'notes' in data ? normalizeNotes(data.notes) : null;
  return {
    ok: true,
    data: {
      items,
      tags,
      sliderHint: { alarm: hint.alarm !== false, pre: hint.pre !== false },
      tasks: (Array.isArray(data.tasks) ? data.tasks : []).map(normalizeQuickTask).filter((t): t is QuickTask => t !== null),
      ...(notes ? { notes: notes.notes } : {}),
      ...(Array.isArray(data.revisionTimes)
        ? { revisionTimes: data.revisionTimes.filter((t): t is number => isNum(t) && t >= 0 && t < 1440) }
        : {}),
      ...(isObj(data.browser) ? { browser: data.browser } : {}),
    },
    madeAt,
    skipped: skipped + (notes?.skipped ?? 0),
  };
}

export function countsLine(data: BackupData): string {
  const alarms = data.items.filter((i) => i.kind === 'alarm').length;
  const reminders = data.items.length - alarms;
  const part = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [part(alarms, 'alarm', 'alarms'), part(reminders, 'reminder', 'reminders'), part(data.tags.length, 'tag', 'tags')];
  if (data.notes) {
    const live = data.notes.notes.filter((n) => n.deletedAt === null).length;
    const folders = data.notes.folders.filter((f) => f.kind === 'folder').length;
    parts.push(part(live, 'note', 'notes'), part(folders, 'folder', 'folders'));
  }
  return parts.join(' · ');
}
