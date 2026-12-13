import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Calendar } from '../../../editor/pickers';
import { tick } from '../../../lib/haptics';
import { appStorage } from '../../../lib/storage';
import { useStore } from '../../../lib/store';
import { FolderSheet } from '../../../notes/FolderSheet';
import { folderAndInside, folderPath } from '../../../notes/model';
import { NoteListRow, PickHeader, useNoteActions } from '../../../notes/noteActions';
import { GOLD_TEXT } from '../../../notes/rows';
import { listFolders, listTags, searchNotes, type NoteHas, type SearchOptions } from '../../../notes/sql';
import { useNotesQuery, useRefreshOnFocus } from '../../../notes/store';
import { BAR_HEIGHT } from '../../../ui/BottomBar';
import { Sheet } from '../../../ui/controls';
import { Icon, type IconName } from '../../../ui/Icon';
import { T } from '../../../ui/Text';
import { color, font, SIDE } from '../../../ui/theme';

type DateRange = { label: string; from?: number; to?: number } | null;
type Sort = NonNullable<SearchOptions['sort']>;

const RECENT_KEY = 'search.recent';
const DAY = 86_400_000;

const HAS: { key: NoteHas; label: string; icon: IconName }[] = [
  { key: 'checklist', label: 'Checklist', icon: 'checkbox-marked-outline' },
  { key: 'link', label: 'Link', icon: 'link-variant' },
  { key: 'highlight', label: 'Highlight', icon: 'marker' },
  { key: 'table', label: 'Table', icon: 'table' },
  { key: 'linked', label: 'Reminder or alarm', icon: 'bell-outline' },
  { key: 'photo', label: 'Photo', icon: 'image-outline' },
  { key: 'pdf', label: 'PDF or scan', icon: 'file-pdf-box' },
  { key: 'voice', label: 'Voice note', icon: 'microphone-outline' },
  { key: 'file', label: 'Other file', icon: 'paperclip' },
];

const SORTS: { key: Sort; label: string }[] = [
  { key: 'best', label: 'Best match' },
  { key: 'newest', label: 'Newest edit' },
  { key: 'oldest', label: 'Oldest edit' },
];

function recentSearches(): string[] {
  try {
    const raw = appStorage.getItem(RECENT_KEY);
    const list = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

function remember(q: string) {
  const words = q.trim();
  if (!words) return;
  const next = [words, ...recentSearches().filter((x) => x.toLowerCase() !== words.toLowerCase())].slice(0, 8);
  appStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const ymdOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayStart = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};
const shortDay = (ymd: string) =>
  new Date(dayStart(ymd)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function preset(key: 'today' | '7' | '30' | 'year'): DateRange {
  const now = Date.now();
  if (key === 'today') return { label: 'Today', from: startOfDay(now) };
  if (key === '7') return { label: 'Last 7 days', from: startOfDay(now) - 6 * DAY };
  if (key === '30') return { label: 'Last 30 days', from: startOfDay(now) - 29 * DAY };
  return { label: 'This year', from: new Date(new Date(now).getFullYear(), 0, 1).getTime() };
}

/**
 * Search (from the box on Notes home or the side panel): notes whose titles, text, tags or notes on
 * highlights hold the words (word starts), narrowed by folder, date edited, what they have, and
 * tags. Opening a result shows the words inside the note (Find).
 */
export default function SearchScreen() {
  const params = useLocalSearchParams<{ q?: string }>();
  const insets = useSafeAreaInsets();
  useRefreshOnFocus();
  const [query, setQuery] = useState(params.q ?? '');
  const [asked, setAsked] = useState((params.q ?? '').trim());
  const [folderId, setFolderId] = useState<string | null>(null);
  const [range, setRange] = useState<DateRange>(null);
  const [has, setHas] = useState<NoteHas[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>('best');
  const [sheet, setSheet] = useState<'folder' | 'date' | 'has' | 'tags' | 'sort' | null>(null);
  const [recent, setRecent] = useState(recentSearches);

  useEffect(() => {
    const t = setTimeout(() => setAsked(query.trim()), 180);
    return () => clearTimeout(t);
  }, [query]);

  // Notes with a reminder or alarm made from them (the app's own store knows).
  const items = useStore((st) => st.items);
  const linkedIds = useMemo(() => [...new Set(items.map((i) => i.noteId).filter((x): x is string => !!x))], [items]);

  const { data: base } = useNotesQuery('search-base', async (db) => ({
    folders: await listFolders(db),
    tags: await listTags(db),
  }));
  const folders = useMemo(() => base?.folders ?? [], [base]);
  const filtered = !!(folderId || range || has.length || tags.length);
  const key = JSON.stringify([asked, folderId, range, has, tags, sort, linkedIds.length]);
  const { data: hits } = useNotesQuery(`search:${key}`, async (db) =>
    asked || filtered
      ? searchNotes(db, {
          query: asked,
          folderIds: folderId ? folderAndInside(folders, folderId) : undefined,
          editedFrom: range?.from,
          editedTo: range?.to,
          has,
          tags,
          linkedIds,
          sort: asked ? sort : sort === 'best' ? 'newest' : sort,
        })
      : []
  );
  const list = useMemo(() => hits ?? [], [hits]);
  const actions = useNoteActions({ notes: list, folders, scope: { kind: 'search' } });

  const open = (fn: () => void) => {
    tick();
    fn();
  };
  const chips: { key: NonNullable<typeof sheet>; label: string; on: boolean; clear: () => void }[] = [
    {
      key: 'folder',
      label: folderId ? folderPath(folders, folderId) : 'Folder',
      on: !!folderId,
      clear: () => setFolderId(null),
    },
    { key: 'date', label: range?.label ?? 'Date', on: !!range, clear: () => setRange(null) },
    {
      key: 'has',
      label: has.length ? has.map((h) => HAS.find((x) => x.key === h)?.label).join(', ') : 'Has',
      on: has.length > 0,
      clear: () => setHas([]),
    },
    {
      key: 'tags',
      label: tags.length ? tags.map((t) => `#${t}`).join(' ') : 'Tags',
      on: tags.length > 0,
      clear: () => setTags([]),
    },
  ];
  const sortLabel = SORTS.find((x) => x.key === (asked ? sort : sort === 'best' ? 'newest' : sort))?.label ?? '';

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {actions.picking ? (
        <PickHeader actions={actions} />
      ) : (
        <View style={s.header}>
          <Pressable
            onPress={() => router.back()}
            style={s.back}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Back to Notes">
            <Icon name="chevron-left" size={30} c={color.ink} />
          </Pressable>
          <View style={s.box}>
            <Icon name="magnify" size={20} c={color.ink2} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search notes"
              placeholderTextColor={color.ink2}
              style={s.input}
              autoFocus={!params.q}
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => remember(query)}
              accessibilityLabel="Search notes"
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear the search">
                <Icon name="close-circle" size={20} c={color.ink3} />
              </Pressable>
            ) : null}
          </View>
        </View>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.chipRow}
        contentContainerStyle={s.chips}
        keyboardShouldPersistTaps="handled">
        {chips.map((c) => (
          <View key={c.key} style={[s.chip, c.on && s.chipOn]}>
            <Pressable
              onPress={() => open(() => setSheet(c.key))}
              style={s.chipMain}
              accessibilityRole="button"
              accessibilityLabel={`${c.key === 'has' ? 'Has' : c.key}: ${c.on ? c.label : 'any'}. Change`}>
              <T v="subMedium" c={c.on ? color.ink : color.ink2} numberOfLines={1} style={s.chipText}>
                {c.label}
              </T>
              {c.on ? null : <Icon name="chevron-down" size={18} c={color.ink2} />}
            </Pressable>
            {c.on ? (
              <Pressable
                onPress={() => open(c.clear)}
                hitSlop={8}
                style={s.chipClear}
                accessibilityRole="button"
                accessibilityLabel={`Clear ${c.key}`}>
                <Icon name="close" size={16} c={color.ink} />
              </Pressable>
            ) : null}
          </View>
        ))}
        <Pressable
          onPress={() => open(() => setSheet('sort'))}
          style={[s.chip, s.chipMain]}
          accessibilityRole="button"
          accessibilityLabel={`Order: ${sortLabel}. Change`}>
          <Icon name="sort" size={18} c={color.ink2} />
          <T v="subMedium" c={color.ink2}>
            {sortLabel}
          </T>
        </Pressable>
      </ScrollView>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 40 }}>
        {asked || filtered ? (
          <>
            <T v="foot" c={color.ink2} style={s.count}>
              {hits === undefined ? ' ' : `${list.length} ${list.length === 1 ? 'note' : 'notes'}`}
            </T>
            <View style={s.topLine} />
            {list.map((n) => (
              <NoteListRow
                key={n.id}
                note={n}
                path={folderPath(folders, n.folderId)}
                from="Search"
                actions={actions}
                snippet={n.snippet}
                find={asked || undefined}
                onOpen={() => {
                  if (asked) {
                    remember(asked);
                    setRecent(recentSearches());
                  }
                }}
              />
            ))}
            {hits && list.length === 0 ? (
              <T v="sub" c={color.ink2} style={s.empty}>
                {asked ? `Nothing found for “${asked}”.` : 'No notes match these filters.'}
              </T>
            ) : null}
          </>
        ) : recent.length ? (
          <>
            <View style={s.recentHead}>
              <T v="footMedium" c={color.ink2}>
                Recent searches
              </T>
              <Pressable
                onPress={() => {
                  appStorage.setItem(RECENT_KEY, '[]');
                  setRecent([]);
                }}
                hitSlop={8}
                accessibilityRole="button">
                <T v="subMedium" c={GOLD_TEXT}>
                  Clear
                </T>
              </Pressable>
            </View>
            {recent.map((r) => (
              <Pressable
                key={r}
                onPress={() => open(() => setQuery(r))}
                style={({ pressed }) => [s.recent, pressed && s.pressed]}
                accessibilityRole="button">
                <Icon name="history" size={20} c={color.ink2} />
                <T v="body" numberOfLines={1} style={s.flex}>
                  {r}
                </T>
              </Pressable>
            ))}
          </>
        ) : (
          <T v="sub" c={color.ink2} style={s.empty}>
            Search titles, text, #tags and the notes on your highlights. Use the filters to narrow it down.
          </T>
        )}
      </ScrollView>

      <FolderSheet
        visible={sheet === 'folder'}
        title="Search in folder"
        folders={folders}
        current={folderId ?? undefined}
        onPick={(id) => {
          setFolderId(id);
          setSheet(null);
        }}
        onClose={() => setSheet(null)}
      />
      <DateSheet
        visible={sheet === 'date'}
        range={range}
        onPick={(r) => {
          setRange(r);
          setSheet(null);
        }}
        onClose={() => setSheet(null)}
      />
      <Sheet visible={sheet === 'has'} onClose={() => setSheet(null)} title="Notes that have">
        {HAS.map((h) => {
          const on = has.includes(h.key);
          return (
            <Pressable
              key={h.key}
              onPress={() => open(() => setHas(on ? has.filter((x) => x !== h.key) : [...has, h.key]))}
              style={({ pressed }) => [s.option, pressed && s.pressed]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}>
              <Icon name={h.icon} size={22} c={color.ink2} />
              <T v="body" style={s.flex}>
                {h.label}
              </T>
              <Icon name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={24} c={on ? GOLD_TEXT : color.ink3} />
            </Pressable>
          );
        })}
        <T v="foot" c={color.ink2} style={s.sheetFoot}>
          Photos, PDFs and voice notes join this list with Stage 4.
        </T>
      </Sheet>
      <Sheet visible={sheet === 'tags'} onClose={() => setSheet(null)} title="Notes with these tags">
        {base?.tags.length ? (
          <View style={s.tagWrap}>
            {base.tags.map((t) => {
              const on = tags.includes(t);
              return (
                <Pressable
                  key={t}
                  onPress={() => open(() => setTags(on ? tags.filter((x) => x !== t) : [...tags, t]))}
                  style={[s.tag, on && s.tagOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`#${t}`}>
                  <T v="subMedium" c={on ? color.ink : GOLD_TEXT}>
                    #{t}
                  </T>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <T v="sub" c={color.ink2}>
            No tags yet. Write #something in a note to tag it.
          </T>
        )}
        {tags.length > 1 ? (
          <T v="foot" c={color.ink2} style={s.sheetFoot}>
            Notes with all of the chosen tags.
          </T>
        ) : null}
      </Sheet>
      <Sheet visible={sheet === 'sort'} onClose={() => setSheet(null)} title="Order">
        {SORTS.filter((x) => asked || x.key !== 'best').map((x) => {
          const on = x.key === (asked ? sort : sort === 'best' ? 'newest' : sort);
          return (
            <Pressable
              key={x.key}
              onPress={() =>
                open(() => {
                  setSort(x.key);
                  setSheet(null);
                })
              }
              style={({ pressed }) => [s.option, pressed && s.pressed]}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}>
              <T v="body" style={s.flex}>
                {x.label}
              </T>
              {on ? <Icon name="check" size={22} c={GOLD_TEXT} /> : null}
            </Pressable>
          );
        })}
      </Sheet>
      {actions.sheets}
      {actions.bar}
    </View>
  );
}

/** Date edited: ready ranges, or two days picked on the calendar (from, then to). */
function DateSheet({
  visible,
  range,
  onPick,
  onClose,
}: {
  visible: boolean;
  range: DateRange;
  onPick: (r: DateRange) => void;
  onClose: () => void;
}) {
  const [picking, setPicking] = useState<'from' | 'to' | null>(null);
  const [from, setFrom] = useState(() => ymdOf(Date.now() - 6 * DAY));
  const [to, setTo] = useState(() => ymdOf(Date.now()));
  const [shown, setShown] = useState(visible);
  if (visible !== shown) {
    setShown(visible);
    if (visible) setPicking(null);
  }
  const presets: { key: 'today' | '7' | '30' | 'year'; label: string }[] = [
    { key: 'today', label: 'Today' },
    { key: '7', label: 'Last 7 days' },
    { key: '30', label: 'Last 30 days' },
    { key: 'year', label: 'This year' },
  ];
  return (
    <Sheet visible={visible} onClose={onClose} title={picking === 'from' ? 'From' : picking === 'to' ? 'To' : 'Last edited'}>
      {picking ? (
        <Calendar
          value={picking === 'from' ? from : to}
          min={picking === 'to' ? from : undefined}
          onChange={(day) => {
            tick();
            if (picking === 'from') {
              setFrom(day);
              if (to < day) setTo(day);
              setPicking('to');
            } else {
              setTo(day);
              const label = day === from ? shortDay(day) : `${shortDay(from)} – ${shortDay(day)}`;
              onPick({ label, from: dayStart(from), to: dayStart(day) + DAY });
            }
          }}
        />
      ) : (
        <>
          {presets.map((p) => {
            const on = range?.label === p.label;
            return (
              <Pressable
                key={p.key}
                onPress={() => {
                  tick();
                  onPick(preset(p.key));
                }}
                style={({ pressed }) => [s.option, pressed && s.pressed]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}>
                <T v="body" style={s.flex}>
                  {p.label}
                </T>
                {on ? <Icon name="check" size={22} c={GOLD_TEXT} /> : null}
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => {
              tick();
              setPicking('from');
            }}
            style={({ pressed }) => [s.option, pressed && s.pressed]}
            accessibilityRole="button">
            <T v="body" style={s.flex}>
              Pick dates…
            </T>
            <Icon name="calendar-range" size={22} c={color.ink2} />
          </Pressable>
        </>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  pressed: { backgroundColor: color.fill },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 2, paddingRight: SIDE },
  back: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  box: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: color.fill,
  },
  input: { flex: 1, minWidth: 0, fontFamily: font.regular, fontSize: 16, color: color.ink, paddingVertical: 0 },
  chipRow: { flexGrow: 0 },
  chips: { gap: 8, paddingHorizontal: SIDE, paddingVertical: 8 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 36,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    backgroundColor: color.bg,
  },
  chipOn: { backgroundColor: color.yellowSoft, borderColor: color.yellowSoft },
  chipMain: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingLeft: 14, paddingRight: 10 },
  chipText: { maxWidth: 180 },
  chipClear: { height: 36, paddingRight: 10, paddingLeft: 2, justifyContent: 'center' },
  count: { paddingHorizontal: SIDE, paddingTop: 6, paddingBottom: 6 },
  topLine: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  empty: { paddingHorizontal: SIDE, paddingTop: 24 },
  recentHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SIDE,
    paddingTop: 12,
    paddingBottom: 4,
  },
  recent: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: SIDE },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, marginHorizontal: -SIDE, paddingHorizontal: SIDE },
  sheetFoot: { paddingTop: 10 },
  tagWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4 },
  tag: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, backgroundColor: color.yellowSoft },
  tagOn: { backgroundColor: color.yellow },
});
