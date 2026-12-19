import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { useUi } from '../lib/store';
import { hostOf } from '../notes/linkMeta';
import { Sheet } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';
import { AddressTyping } from './AddressTyping';
import { findTabs, siteTint } from './lists';
import { SiteIcon } from './SiteIcon';
import { MAX_TABS, useBrowser, type TabGroup, type WebTab } from './store';

/** The small square with the number of tabs (on the page, and on the Browser tab). */
export function TabsCount({ count }: { count: number }) {
  return (
    <View style={s.count}>
      <T v="cap" style={s.countText}>
        {count > 99 ? '∞' : count}
      </T>
    </View>
  );
}

/**
 * All the tabs of a group as cards, as in Safari: the last looked at first; search them at the top,
 * tap one to show it, × to close it, hold it to move it to another group. At the bottom: + for a new
 * tab, the group's name for the groups (switch, new, rename, delete, close all), Done. Up to 400 tabs a group.
 */
export function TabSwitcher({
  visible,
  currentId,
  onPick,
  onClose,
}: {
  visible: boolean;
  /** The tab on screen behind the list */
  currentId: string | null;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const showToast = useUi((u) => u.showToast);
  const groups = useBrowser((st) => st.groups);
  const active = useBrowser((st) => st.active);
  const group = groups.find((g) => g.id === active) ?? groups[0];
  const [query, setQuery] = useState('');
  const tabs = useMemo(
    () =>
      findTabs(
        [...(group?.tabs ?? [])].sort((a, b) => b.at - a.at),
        query,
      ),
    [group, query],
  );
  const all = group?.tabs.length ?? 0;
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [groupMenu, setGroupMenu] = useState<TabGroup | null>(null);
  const [naming, setNaming] = useState<{ id: string | null; name: string; withTabs?: boolean } | null>(null);
  const [holding, setHolding] = useState<WebTab | null>(null);
  const [moving, setMoving] = useState(false);
  const [newTab, setNewTab] = useState(false);

  /** Undo puts the tabs and groups back as they were. */
  const undoable = (text: string, icon: 'close' | 'tab' | 'folder-outline') => {
    const before = useBrowser.getState().groups;
    const beforeActive = useBrowser.getState().active;
    return () => showToast(text, () => useBrowser.setState({ groups: before, active: beforeActive }), icon);
  };

  const closeOne = (t: WebTab) => {
    tick();
    const toast = undoable('Tab closed', 'close');
    useBrowser.getState().closeTab(t.id);
    toast();
  };

  const closeAll = () => {
    if (!group || !group.tabs.length) return;
    tick();
    const toast = undoable(`Closed ${group.tabs.length} ${group.tabs.length === 1 ? 'tab' : 'tabs'}`, 'close');
    useBrowser.getState().closeAllTabs(group.id);
    toast();
  };

  const openNew = (url: string) => {
    setNewTab(false);
    const id = useBrowser.getState().openTab(url);
    if (!id) {
      showToast(`This group has ${MAX_TABS} tabs. Close some, or start a new group.`, undefined, 'tab');
      return;
    }
    onPick(id);
  };

  const saveName = () => {
    if (!naming) return;
    const name = naming.name.trim();
    if (naming.id) useBrowser.getState().renameGroup(naming.id, name);
    else if (naming.withTabs && group) useBrowser.getState().addGroupWith(name, group.id);
    else useBrowser.getState().addGroup(name);
    setNaming(null);
  };

  const card = ({ item: t }: { item: WebTab }) => {
    const on = t.id === currentId;
    const tone = siteTint(t.url);
    return (
      <Pressable
        onPress={() => {
          tick();
          onPick(t.id);
        }}
        onLongPress={() => {
          tick();
          setHolding(t);
        }}
        style={({ pressed }) => [s.card, on && s.cardOn, pressed && s.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${t.title || hostOf(t.url)}${on ? ', on screen now' : ''}`}
        accessibilityHint="Shows this tab. Hold to move it to another group">
        <View style={[s.preview, { backgroundColor: tone.bg }]}>
          <SiteIcon url={t.url} size={34} />
          <T v="cap" c={color.ink2} numberOfLines={1} style={s.previewHost}>
            {hostOf(t.url)}
          </T>
        </View>
        <T v="footMedium" numberOfLines={2} style={s.cardTitle}>
          {t.title || t.url}
        </T>
        <Pressable
          onPress={() => closeOne(t)}
          hitSlop={8}
          style={s.x}
          accessibilityRole="button"
          accessibilityLabel="Close this tab">
          <Icon name="close" size={16} c={color.ink2} />
        </Pressable>
      </Pressable>
    );
  };

  const others = groups.filter((g) => g.id !== group?.id);
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[s.root, { paddingTop: insets.top }]}>
        <View style={s.search}>
          <Icon name="magnify" size={20} c={color.ink2} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search tabs"
            placeholderTextColor={color.ink3}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            style={s.searchInput}
            accessibilityLabel="Search tabs"
          />
          {query ? (
            <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear">
              <Icon name="close-circle" size={18} c={color.ink3} />
            </Pressable>
          ) : null}
        </View>
        {tabs.length ? (
          <FlatList
            data={tabs}
            keyExtractor={(t) => t.id}
            renderItem={card}
            numColumns={2}
            columnWrapperStyle={s.colGap}
            contentContainerStyle={s.grid}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={12}
            windowSize={7}
          />
        ) : (
          <View style={s.empty}>
            <T v="sub" c={color.ink2}>
              {query.trim() ? 'No tab has these words.' : 'No tabs here. Tap + to open one.'}
            </T>
          </View>
        )}
        <View style={[s.bottom, { paddingBottom: insets.bottom + 8 }]}>
          <Pressable
            onPress={() => {
              tick();
              setNewTab(true);
            }}
            style={({ pressed }) => [s.plus, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel="New tab">
            <Icon name="plus" size={28} c={color.ink} />
          </Pressable>
          <View style={s.middle}>
            <Pressable
              onPress={() => {
                tick();
                setGroupsOpen(true);
              }}
              style={({ pressed }) => [s.groupBtn, pressed && s.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Tab group: ${group?.name ?? 'Tabs'}, ${all} ${all === 1 ? 'tab' : 'tabs'}`}
              accessibilityHint="Your tab groups: switch, make a new one, rename, delete, close all">
              <T v="headline" numberOfLines={1} style={s.groupName}>
                {group?.name ?? 'Tabs'}
              </T>
              <T v="sub" c={color.ink2}>
                {all}
              </T>
              <Icon name="chevron-down" size={18} c={color.ink2} />
            </Pressable>
          </View>
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [s.done, pressed && s.pressed]}
            accessibilityRole="button">
            <T v="headline">Done</T>
          </Pressable>
        </View>
      </View>

      <Sheet visible={groupsOpen} onClose={() => setGroupsOpen(false)} title="Tab groups">
        {groups.map((g) => {
          const on = g.id === group?.id;
          return (
            <Pressable
              key={g.id}
              onPress={() => {
                tick();
                useBrowser.getState().switchGroup(g.id);
                setGroupsOpen(false);
              }}
              onLongPress={() => {
                tick();
                setGroupsOpen(false);
                setGroupMenu(g);
              }}
              style={({ pressed }) => [s.row, on && s.rowOn, pressed && s.pressed]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityHint="Hold to rename or delete">
              <Icon name="tab" size={22} c={color.ink} />
              <T v={on ? 'headline' : 'body'} numberOfLines={1} style={s.flex}>
                {g.name}
              </T>
              <T v="foot" c={color.ink2}>
                {g.tabs.length} {g.tabs.length === 1 ? 'tab' : 'tabs'}
              </T>
              {on ? <Icon name="check" size={22} c={color.ink} /> : null}
            </Pressable>
          );
        })}
        <View style={s.rule} />
        <Pressable
          onPress={() => {
            setGroupsOpen(false);
            setNaming({ id: null, name: '' });
          }}
          style={({ pressed }) => [s.row, pressed && s.pressed]}
          accessibilityRole="button">
          <Icon name="plus" size={22} c={color.ink} />
          <T v="body">New empty group</T>
        </Pressable>
        {all ? (
          <Pressable
            onPress={() => {
              setGroupsOpen(false);
              setNaming({ id: null, name: '', withTabs: true });
            }}
            style={({ pressed }) => [s.row, pressed && s.pressed]}
            accessibilityRole="button">
            <Icon name="tab-plus" size={22} c={color.ink} />
            <T v="body">
              New group with these {all} {all === 1 ? 'tab' : 'tabs'}
            </T>
          </Pressable>
        ) : null}
        {all ? (
          <Pressable
            onPress={() => {
              setGroupsOpen(false);
              closeAll();
            }}
            style={({ pressed }) => [s.row, pressed && s.pressed]}
            accessibilityRole="button">
            <Icon name="close" size={22} c={color.red} />
            <T v="body" c={color.red}>
              Close all {all} {all === 1 ? 'tab' : 'tabs'}
            </T>
          </Pressable>
        ) : null}
        <T v="foot" c={color.ink2} style={s.note}>
          Hold a group to rename or delete it. Up to {MAX_TABS} tabs in each.
        </T>
      </Sheet>

      <Sheet visible={!!groupMenu} onClose={() => setGroupMenu(null)} title={groupMenu?.name}>
        <Pressable
          onPress={() => {
            const g = groupMenu;
            setGroupMenu(null);
            if (g) setNaming({ id: g.id, name: g.name });
          }}
          style={({ pressed }) => [s.row, pressed && s.pressed]}
          accessibilityRole="button">
          <Icon name="pencil-outline" size={22} c={color.ink} />
          <T v="body">Rename</T>
        </Pressable>
        <Pressable
          onPress={() => {
            const g = groupMenu;
            setGroupMenu(null);
            if (!g) return;
            const toast = undoable(
              `Group deleted (${g.tabs.length} ${g.tabs.length === 1 ? 'tab' : 'tabs'})`,
              'folder-outline',
            );
            useBrowser.getState().deleteGroup(g.id);
            toast();
          }}
          style={({ pressed }) => [s.row, pressed && s.pressed]}
          accessibilityRole="button">
          <Icon name="trash-can-outline" size={22} c={color.red} />
          <T v="body" c={color.red}>
            Delete the group and its tabs
          </T>
        </Pressable>
      </Sheet>

      <Sheet
        visible={!!naming}
        onClose={() => setNaming(null)}
        title={
          naming?.id
            ? 'Rename the group'
            : naming?.withTabs
              ? `New group with these ${all} ${all === 1 ? 'tab' : 'tabs'}`
              : 'New group'
        }>
        <TextInput
          value={naming?.name ?? ''}
          onChangeText={(name) => setNaming((n) => (n ? { ...n, name } : n))}
          onSubmitEditing={saveName}
          placeholder="Name, like Mill research"
          placeholderTextColor={color.ink3}
          autoFocus
          returnKeyType="done"
          style={s.input}
          accessibilityLabel="Group name"
        />
        <Pressable
          onPress={saveName}
          style={({ pressed }) => [s.save, pressed && s.pressed]}
          accessibilityRole="button">
          <T v="headline">{naming?.id ? 'Rename' : 'Make the group'}</T>
        </Pressable>
      </Sheet>

      <Sheet
        visible={!!holding}
        onClose={() => {
          setHolding(null);
          setMoving(false);
        }}
        title={holding ? holding.title || hostOf(holding.url) : undefined}>
        {moving ? (
          others.length ? (
            others.map((g) => (
              <Pressable
                key={g.id}
                onPress={() => {
                  const t = holding;
                  setHolding(null);
                  setMoving(false);
                  if (!t) return;
                  if (useBrowser.getState().moveTab(t.id, g.id)) showToast(`Moved to ${g.name}`, undefined, 'tab');
                  else showToast(`${g.name} already has ${MAX_TABS} tabs.`, undefined, 'tab');
                }}
                style={({ pressed }) => [s.row, pressed && s.pressed]}
                accessibilityRole="button">
                <Icon name="tab" size={22} c={color.ink} />
                <T v="body" numberOfLines={1} style={s.flex}>
                  {g.name}
                </T>
                <T v="foot" c={color.ink2}>
                  {g.tabs.length}
                </T>
              </Pressable>
            ))
          ) : (
            <T v="foot" c={color.ink2} style={s.note}>
              No other group yet: make one from the group button at the bottom.
            </T>
          )
        ) : (
          <>
            <Pressable
              onPress={() => setMoving(true)}
              style={({ pressed }) => [s.row, pressed && s.pressed]}
              accessibilityRole="button">
              <Icon name="tab-plus" size={22} c={color.ink} />
              <T v="body">Move to another group</T>
            </Pressable>
            <Pressable
              onPress={() => {
                const t = holding;
                setHolding(null);
                if (t) closeOne(t);
              }}
              style={({ pressed }) => [s.row, pressed && s.pressed]}
              accessibilityRole="button">
              <Icon name="close" size={22} c={color.red} />
              <T v="body" c={color.red}>
                Close the tab
              </T>
            </Pressable>
          </>
        )}
      </Sheet>

      {newTab ? <AddressTyping initial="" onGo={openNew} onClose={() => setNewTab(false)} /> : null}
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.fill },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 10,
    paddingHorizontal: 12,
    height: 42,
    borderRadius: 21,
    backgroundColor: color.bg,
  },
  searchInput: { flex: 1, minWidth: 0, fontFamily: font.regular, fontSize: 15, color: color.ink, paddingVertical: 0 },
  grid: { paddingHorizontal: 12, paddingBottom: 16, gap: 12 },
  colGap: { gap: 12 },
  card: {
    flex: 1,
    maxWidth: '50%',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: color.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  // The tab on screen: the yellow edge.
  cardOn: { borderWidth: 2.5, borderColor: color.yellow },
  preview: { height: 104, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 10 },
  previewHost: { maxWidth: '100%' },
  cardTitle: { paddingHorizontal: 10, paddingTop: 8, paddingBottom: 10, minHeight: 54 },
  x: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.92)',
  },
  pressed: { opacity: 0.6 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SIDE },
  bottom: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingTop: 8,
    backgroundColor: color.bg,
  },
  plus: { width: 64, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  middle: { flex: 1, alignItems: 'center' },
  groupBtn: {
    maxWidth: '100%',
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: color.fill,
  },
  groupName: { flexShrink: 1 },
  done: { width: 72, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52 },
  rowOn: { backgroundColor: color.yellowSoft, marginHorizontal: -SIDE, paddingHorizontal: SIDE },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginVertical: 6 },
  input: {
    fontSize: 17,
    color: color.ink,
    borderBottomWidth: 1,
    borderBottomColor: color.line,
    paddingVertical: 10,
    marginBottom: 12,
  },
  save: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    backgroundColor: color.yellow,
  },
  note: { paddingVertical: 12 },
  count: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 3,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: color.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { fontSize: 11, lineHeight: 13, fontFamily: font.semibold },
  flex: { flex: 1 },
});
