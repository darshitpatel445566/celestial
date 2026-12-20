/**
 * Revision's sheets: your plans (make, edit, delete, pick the default), revising one note (start
 * it on a plan or its own schedule, Done, Skip, change, stop), and the reminder times.
 */
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { TimeWheel } from '../editor/TimeWheel';
import { today } from '../lib/dates';
import { fmtDay, fmtTime } from '../lib/format';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { Button, Chip, ChipWrap, Sheet, styles as ui, Switch } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { ALARM_ACCENT, color } from '../ui/theme';
import { uuid } from './model';
import {
  describe,
  dueOf,
  MAX_GAP,
  MAX_GAPS,
  gapsParts,
  parseGaps,
  previewDates,
  revisionDates,
  scheduleOf,
  startRevise,
  type After,
  type Plan,
  type Revise,
  type Schedule,
} from './revision';
import { DateList } from './RevisionDates';
import { deletePlan, getRevise, listPlans, markRevision, noteHead, planUse, savePlan, setRevise } from './revisionDb';
import { clearShownRevision, reminderTimes, setReminderTimes } from './revisionReminders';
import { changeNotes, notesDb } from './store';

const toast = (text: string, undo?: () => void) => useUi.getState().showToast(text, undo);
/** Sheets here draw their own title (it changes as you go), and their contents start fresh each time they open. */
const Title = ({ children }: { children: string }) => (
  <T v="headline" style={ui.sheetTitle}>
    {children}
  </T>
);
const fail = (what: string) => (e: unknown) => {
  logProblem(what, e);
  toast('That didn’t work; it’s in Problems.');
};

// ── The schedule's fields (a plan's, or one note's own) ─────────────────────────────

type Draft = { mode: 'same' | 'own'; gap: string; forever: boolean; times: string; gaps: string; after: After; every: string };

function draftOf(s?: Schedule | null): Draft {
  const d: Draft = { mode: 'same', gap: '10', forever: true, times: '3', gaps: '7, 14, 18', after: 'stop', every: '30' };
  if (!s?.gaps.length) return d;
  const g0 = s.gaps[0];
  const same = s.gaps.every((g) => g === g0);
  if (same && s.after === 'every' && s.every === g0) return { ...d, gap: String(g0), forever: true };
  if (same && s.after === 'stop') return { ...d, gap: String(g0), forever: false, times: String(s.gaps.length) };
  return { ...d, mode: 'own', gaps: s.gaps.join(', '), after: s.after, every: String(s.every || 30) };
}

const whole = (t: string, max: number): number | null => {
  if (!/^\d+$/.test(t.trim())) return null;
  const n = Number(t.trim());
  return n >= 1 && n <= max ? n : null;
};

function scheduleOfDraft(d: Draft): Schedule | { error: string } {
  if (d.mode === 'same') {
    const gap = whole(d.gap, MAX_GAP);
    if (gap === null) return { error: `The gap is 1 to ${MAX_GAP} days` };
    if (d.forever) return { gaps: [gap], after: 'every', every: gap };
    const times = whole(d.times, MAX_GAPS);
    if (times === null) return { error: `1 to ${MAX_GAPS} times` };
    return { gaps: Array.from({ length: times }, () => gap), after: 'stop', every: 0 };
  }
  const parsed = parseGaps(d.gaps);
  if ('error' in parsed) return parsed;
  if (d.after !== 'every') return { gaps: parsed.gaps, after: d.after, every: 0 };
  const every = whole(d.every, MAX_GAP);
  if (every === null) return { error: `Every 1 to ${MAX_GAP} days` };
  return { gaps: parsed.gaps, after: 'every', every };
}

function NumberBox({ value, onChange, width = 64 }: { value: string; onChange: (t: string) => void; width?: number }) {
  return (
    <TextInput
      value={value}
      onChangeText={(t) => onChange(t.replace(/[^\d]/g, ''))}
      keyboardType="number-pad"
      maxLength={4}
      style={[s.input, s.number, { width }]}
      selectTextOnFocus
    />
  );
}

function ScheduleFields({ draft, set }: { draft: Draft; set: (d: Draft) => void }) {
  const result = scheduleOfDraft(draft);
  return (
    <View style={s.fields}>
      <ChipWrap>
        <Chip label="Same gap" selected={draft.mode === 'same'} onPress={() => set({ ...draft, mode: 'same' })} small />
        <Chip label="My own gaps" selected={draft.mode === 'own'} onPress={() => set({ ...draft, mode: 'own' })} small />
      </ChipWrap>
      {draft.mode === 'same' ? (
        <>
          <View style={s.line}>
            <T v="body">Every</T>
            <NumberBox value={draft.gap} onChange={(gap) => set({ ...draft, gap })} />
            <T v="body">days</T>
          </View>
          <View style={s.line}>
            <Chip label="Forever" selected={draft.forever} onPress={() => set({ ...draft, forever: true })} small />
            <Chip label="A number of times" selected={!draft.forever} onPress={() => set({ ...draft, forever: false })} small />
            {draft.forever ? null : <NumberBox value={draft.times} onChange={(times) => set({ ...draft, times })} width={52} />}
          </View>
        </>
      ) : (
        <>
          <T v="foot" c={color.ink2}>
            Days between revisions, in order (the first counts from the day you start)
          </T>
          <TextInput value={draft.gaps} onChangeText={(gaps) => set({ ...draft, gaps })} placeholder="7, 14, 18" placeholderTextColor={color.ink3} style={s.input} keyboardType="numbers-and-punctuation" />
          <T v="foot" c={color.ink2}>
            After the last one
          </T>
          <View style={s.line}>
            <Chip label="Stop" selected={draft.after === 'stop'} onPress={() => set({ ...draft, after: 'stop' })} small />
            <Chip label="Keep doubling" selected={draft.after === 'double'} onPress={() => set({ ...draft, after: 'double' })} small />
            <Chip label="Every" selected={draft.after === 'every'} onPress={() => set({ ...draft, after: 'every' })} small />
            {draft.after === 'every' ? (
              <>
                <NumberBox value={draft.every} onChange={(every) => set({ ...draft, every })} width={56} />
                <T v="body">days</T>
              </>
            ) : null}
          </View>
        </>
      )}
      {'error' in result ? (
        <T v="foot" c={color.red}>
          {result.error}
        </T>
      ) : (
        <View style={s.preview}>
          <T v="sub">{describe(result)}</T>
          <T v="foot" c={color.ink2}>
            If you start today: {previewDates(result, today(), new Date())}
          </T>
        </View>
      )}
    </View>
  );
}

// ── A plan: name, schedule, default, delete ────────────────────────────────────────

function PlanForm({ plan, uses, onDone, onCancel }: { plan: Plan | null; uses: number; onDone: (p: Plan | null) => void; onCancel: () => void }) {
  const [name, setName] = useState(plan?.name ?? '');
  const [draft, setDraft] = useState(() => draftOf(plan));
  const [isDefault, setDefault] = useState(plan?.isDefault ?? false);
  const [confirm, setConfirm] = useState(false);
  const result = scheduleOfDraft(draft);
  const ready = name.trim().length > 0 && !('error' in result);

  const save = () => {
    if (!ready || 'error' in result) return;
    const now = Date.now();
    const p: Plan = { id: plan?.id ?? uuid(), name: name.trim(), ...result, isDefault, createdAt: plan?.createdAt ?? now, updatedAt: now };
    changeNotes((db) => savePlan(db, p))
      .then(() => {
        clearShownRevision();
        onDone(p);
      })
      .catch(fail('Saving a revision plan'));
  };
  const remove = () => {
    if (!plan) return;
    changeNotes((db) => deletePlan(db, plan.id))
      .then((kept) => {
        toast(kept ? `Plan deleted; ${kept} ${kept === 1 ? 'note keeps' : 'notes keep'} its schedule` : 'Plan deleted');
        onDone(null);
      })
      .catch(fail('Deleting a revision plan'));
  };

  return (
    <ScrollView style={s.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
      <TextInput value={name} onChangeText={setName} placeholder="Name, e.g. Life principles" placeholderTextColor={color.ink3} style={s.input} maxLength={60} />
      <ScheduleFields draft={draft} set={setDraft} />
      <View style={s.switchLine}>
        <View style={s.flex}>
          <T v="body">My default plan</T>
          <T v="foot" c={color.ink2}>
            Offered first when you revise a note
          </T>
        </View>
        <Switch value={isDefault} onChange={setDefault} label="My default plan" />
      </View>
      {confirm && plan ? (
        <View style={s.confirm}>
          <T v="sub">
            Delete “{plan.name}”?{uses ? ` The ${uses} ${uses === 1 ? 'note' : 'notes'} on it keep its schedule as their own.` : ''}
          </T>
          <View style={s.buttons}>
            <Button label="Keep it" kind="secondary" onPress={() => setConfirm(false)} style={s.flex} />
            <Button label="Delete" kind="danger" onPress={remove} style={s.flex} />
          </View>
        </View>
      ) : (
        <View style={s.buttons}>
          <Button label="Cancel" kind="secondary" onPress={onCancel} style={s.flex} />
          <Button label="Save" onPress={save} disabled={!ready} style={s.flex} />
        </View>
      )}
      {plan && !confirm ? <Button label="Delete this plan" kind="danger" onPress={() => setConfirm(true)} /> : null}
    </ScrollView>
  );
}

function PlanLine({ plan, uses, picked, onPress }: { plan: Plan; uses?: number; picked?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.planLine, pressed && s.pressed]} accessibilityRole="button">
      <View style={s.flex}>
        <T v="body" numberOfLines={1}>
          {plan.name}
          {plan.isDefault ? <T v="foot" c={color.ink2}>{'  ·  Default'}</T> : null}
        </T>
        <T v="foot" c={color.ink2} numberOfLines={1}>
          {describe(plan)}
          {uses ? ` · ${uses} ${uses === 1 ? 'note' : 'notes'}` : ''}
        </T>
      </View>
      <Icon name={picked ? 'check' : 'chevron-right'} size={22} c={picked ? color.ink : color.ink3} />
    </Pressable>
  );
}

// ── Your plans ─────────────────────────────────────────────────────────────────────

export function PlansSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      <PlansBody />
    </Sheet>
  );
}

function PlansBody() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [uses, setUses] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<{ plan: Plan | null } | null>(null);

  const [loads, setLoads] = useState(0);
  const load = () => setLoads((n) => n + 1);
  useEffect(() => {
    notesDb()
      .then(async (db) => {
        setPlans(await listPlans(db));
        setUses(await planUse(db));
      })
      .catch(fail('Loading revision plans'));
  }, [loads]);

  return (
    <>
      <Title>{editing ? (editing.plan ? 'Edit plan' : 'New plan') : 'Revision plans'}</Title>
      {editing ? (
        <PlanForm
          key={editing.plan?.id ?? 'new'}
          plan={editing.plan}
          uses={editing.plan ? (uses[editing.plan.id] ?? 0) : 0}
          onDone={() => {
            setEditing(null);
            load();
          }}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <ScrollView style={s.scroll} contentContainerStyle={s.body}>
          {plans && !plans.length ? (
            <T v="sub" c={color.ink2}>
              No plans yet. A plan is the gaps between revisions, like every 10 days, or after 7, 14 and 18 days and then doubling.
            </T>
          ) : null}
          {(plans ?? []).map((p) => (
            <PlanLine key={p.id} plan={p} uses={uses[p.id]} onPress={() => setEditing({ plan: p })} />
          ))}
          <Button label="New plan" icon="plus" kind="secondary" onPress={() => setEditing({ plan: null })} />
        </ScrollView>
      )}
    </>
  );
}

// ── Revising one note ──────────────────────────────────────────────────────────────

/** "today" · "yesterday" · "Sat 28 Nov" */
function startedWord(day: string): string {
  const f = fmtDay(day);
  return f === 'Today' || f === 'Yesterday' ? f.toLowerCase() : f;
}

type Mode = { kind: 'status' } | { kind: 'pick' } | { kind: 'plan' } | { kind: 'own' };

export function ReviseSheet({ noteId, visible, onClose }: { noteId: string | null; visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible && !!noteId} onClose={onClose}>
      {noteId ? <ReviseBody noteId={noteId} onClose={onClose} /> : null}
    </Sheet>
  );
}

function ReviseBody({ noteId, onClose }: { noteId: string; onClose: () => void }) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [rev, setRev] = useState<Revise | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'status' });
  const [own, setOwn] = useState<Draft>(() => draftOf(null));
  const [head, setHead] = useState<{ title: string; folder: string } | null>(null);

  useEffect(() => {
    notesDb()
      .then(async (db) => {
        const [p, r] = [await listPlans(db), await getRevise(db, noteId)];
        setHead(await noteHead(db, noteId));
        setPlans(p);
        setRev(r);
        setMode(r ? { kind: 'status' } : { kind: 'pick' });
        setOwn(draftOf(r?.own ?? null));
      })
      .catch(fail('Loading this note’s revision'));
  }, [noteId]);

  const byId = new Map((plans ?? []).map((p) => [p.id, p]));
  const schedule = rev ? scheduleOf(rev, byId) : null;
  const due = rev && schedule ? dueOf(schedule, rev) : null;

  const start = (on: { plan: string } | { own: Schedule }, label: string, sch: Schedule) => {
    const r: Revise = { ...startRevise(today(), on), done: rev?.done ?? 0, skipped: rev?.skipped ?? 0 };
    const first = dueOf(sch, r);
    const before = rev;
    changeNotes((db) => setRevise(db, noteId, r))
      .then(() => {
        clearShownRevision();
        toast(`Revising: ${label}${first ? ` · first: ${fmtDay(first)}` : ''}`, () => {
          void changeNotes((db) => setRevise(db, noteId, before));
        });
        onClose();
      })
      .catch(fail('Starting a revision'));
  };
  const mark = (how: 'done' | 'skip') => {
    const before = rev;
    changeNotes(async (db) => {
      await markRevision(db, noteId, how);
      return getRevise(db, noteId);
    })
      .then((after) => {
        clearShownRevision();
        const next = after && schedule ? dueOf(schedule, after) : null;
        toast(`${how === 'done' ? 'Done' : 'Skipped'} · ${next ? `next ${fmtDay(next)}` : 'that was the last one'}`, () => {
          void changeNotes((db) => setRevise(db, noteId, before));
        });
        onClose();
      })
      .catch(fail('Marking a revision'));
  };
  const stop = () => {
    const before = rev;
    changeNotes((db) => setRevise(db, noteId, null))
      .then(() => {
        clearShownRevision();
        toast('Not revising this note now', () => {
          void changeNotes((db) => setRevise(db, noteId, before));
        });
        onClose();
      })
      .catch(fail('Stopping a revision'));
  };

  const title =
    mode.kind === 'plan'
      ? 'New plan'
      : mode.kind === 'own'
        ? 'This note’s own schedule'
        : mode.kind === 'pick'
          ? rev
            ? 'Change plan'
            : 'Revise this note'
          : (head?.title ?? 'Revision');

  return (
    <>
      <Title>{title}</Title>
      {mode.kind === 'status' && rev && head ? (
        <T v="foot" c={color.ink2} style={s.under}>
          {[head.folder, rev.start ? `started ${startedWord(rev.start)}` : ''].filter(Boolean).join(' · ')}
        </T>
      ) : null}
      {!plans ? null : mode.kind === 'plan' ? (
        <PlanForm
          plan={null}
          uses={0}
          onDone={(p) => (p ? start({ plan: p.id }, p.name, p) : setMode({ kind: 'pick' }))}
          onCancel={() => setMode({ kind: 'pick' })}
        />
      ) : mode.kind === 'own' ? (
        <ScrollView style={s.scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
          <ScheduleFields draft={own} set={setOwn} />
          <View style={s.buttons}>
            <Button label="Back" kind="secondary" onPress={() => setMode({ kind: rev ? 'status' : 'pick' })} style={s.flex} />
            <Button
              label="Start"
              disabled={'error' in scheduleOfDraft(own)}
              onPress={() => {
                const sch = scheduleOfDraft(own);
                if (!('error' in sch)) start({ own: sch }, describe(sch), sch);
              }}
              style={s.flex}
            />
          </View>
        </ScrollView>
      ) : mode.kind === 'pick' || !rev ? (
        <ScrollView style={s.scroll} contentContainerStyle={s.body}>
          {plans.length ? (
            <T v="foot" c={color.ink2}>
              {rev ? 'The new plan starts from today.' : 'Pick a plan; the first revision counts from today.'}
            </T>
          ) : (
            <T v="sub" c={color.ink2}>
              You have no plans yet. Make one (you can use it for other notes too), or give this note its own schedule.
            </T>
          )}
          {plans.map((p) => (
            <PlanLine key={p.id} plan={p} picked={rev?.plan === p.id} onPress={() => start({ plan: p.id }, p.name, p)} />
          ))}
          <Button label="New plan" icon="plus" kind="secondary" onPress={() => setMode({ kind: 'plan' })} />
          <Button label="Its own schedule" kind="plain" onPress={() => setMode({ kind: 'own' })} />
        </ScrollView>
      ) : (
        <ScrollView style={s.scroll} contentContainerStyle={s.body}>
          <View style={s.planBox}>
            <View style={s.flex}>
              <T v="body">
                <T v="body" style={s.strong}>
                  {schedule ? gapsParts(schedule).numbers : ''}
                </T>
                {schedule ? ` ${gapsParts(schedule).rest}` : 'Its plan is gone'}
              </T>
              <T v="foot" c={color.ink2}>
                {byId.get(rev.plan ?? '') ? `Plan “${byId.get(rev.plan ?? '')?.name}”` : 'Its own schedule'} · {rev.done} done · {rev.skipped} skipped
              </T>
            </View>
            <Pressable onPress={() => setMode({ kind: 'pick' })} hitSlop={8} accessibilityRole="button">
              <T v="sub" c="#8A6400" style={s.medium}>
                {due ? 'Change' : 'Revise again'}
              </T>
            </Pressable>
          </View>
          <DateList dates={revisionDates(rev, schedule, new Date(), 3)} at={new Date()}>
            <Chip label="Done" icon="check" small selected onPress={() => mark('done')} />
            <Chip label="Skip" small onPress={() => mark('skip')} />
          </DateList>
          {due ? null : (
            <T v="sub" c={color.ink2}>
              Finished: no more revisions on this schedule.
            </T>
          )}
          <Button label="Stop revising this note" kind="danger" onPress={stop} />
        </ScrollView>
      )}
    </>
  );
}

// ── Reminder times ─────────────────────────────────────────────────────────────────

const MAX_TIMES = 8;

export function TimesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      <TimesBody />
    </Sheet>
  );
}

function TimesBody() {
  const [times, setTimes] = useState<number[]>(reminderTimes);
  const [adding, setAdding] = useState<number | null>(null);

  const save = (next: number[]) => {
    const sorted = [...new Set(next)].sort((a, b) => a - b);
    setTimes(sorted);
    setReminderTimes(sorted);
  };

  return (
    <>
      <Title>Revision reminder times</Title>
      <ScrollView style={s.scroll} contentContainerStyle={s.body}>
        <T v="foot" c={color.ink2}>
          On a day with notes due (or late), one notification at each of these times lists them all.
        </T>
        {times.map((m) => (
          <View key={m} style={s.timeLine}>
            <T v="body" style={s.flex}>
              {fmtTime(m)}
            </T>
            {times.length > 1 ? (
              <Pressable onPress={() => save(times.filter((x) => x !== m))} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Remove ${fmtTime(m)}`}>
                <Icon name="close" size={22} c={color.ink2} />
              </Pressable>
            ) : null}
          </View>
        ))}
        {adding !== null ? (
          <>
            <TimeWheel minutes={adding} onChange={(update) => setAdding((a) => update(a ?? 720))} band={ALARM_ACCENT.soft} />
            <View style={s.buttons}>
              <Button label="Cancel" kind="secondary" onPress={() => setAdding(null)} style={s.flex} />
              <Button
                label="Add"
                onPress={() => {
                  save([...times, adding]);
                  setAdding(null);
                }}
                style={s.flex}
              />
            </View>
          </>
        ) : times.length < MAX_TIMES ? (
          <Button label="Add a time" icon="plus" kind="secondary" onPress={() => setAdding(720)} />
        ) : null}
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  scroll: { maxHeight: 560 },
  body: { gap: 12, paddingBottom: 8 },
  fields: { gap: 10 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  input: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 14,
    backgroundColor: color.fill,
    color: color.ink,
    fontSize: 16,
  },
  number: { textAlign: 'center', paddingHorizontal: 6 },
  preview: { gap: 2, paddingVertical: 4 },
  switchLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  buttons: { flexDirection: 'row', gap: 10 },
  confirm: { gap: 10 },
  planLine: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52 },
  pressed: { opacity: 0.6 },
  planBox: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 14, backgroundColor: color.fill },
  strong: { fontWeight: '600' },
  medium: { fontWeight: '500' },
  under: { marginTop: -8, marginBottom: 8 },
  timeLine: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
});
