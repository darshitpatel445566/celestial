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
import { addressOf } from './address';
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
 * All the tabs of a group as cards, as in Safari: the last looked at first; tap one to show it, × to
 * close it, hold it to move it to another group. The group's name at the top opens the groups (switch,
 * new, rename, delete); + opens a new tab. Up to 400 tabs a group.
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
  const tabs = useMemo(() => [...(group?.tabs ?? [])].sort((a, b) => b.at - a.at), [group]);
  const [groupsOpen, setGroupsOpen] = useState(false);
  const [groupMenu, setGroupMenu] = useState<TabGroup | null>(null);
  const [naming, setNaming] = useState<{ id: string | null; name: string } | null>(null);
  const [holding, setHolding] = useState<WebTab | null>(null);
  const [moving, setMoving] = useState(false);
  const [newTab, setNewTab] = useState(false);
  const [typed, setTyped] = useState('');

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

  const openNew = () => {
    const url = addressOf(typed);
    if (!url) return;
    const id = useBrowser.getState().openTab(url);
    setNewTab(false);
    setTyped('');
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
    else useBrowser.getState().addGroup(name);
    setNaming(null);
  };

  const card = ({ item: t }: { item: WebTab }) => {
    const on = t.id === currentId;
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
        <View style={s.cardHead}>
          <SiteIcon url={t.url} size={18} />
          <T v="cap" c={color.ink2} numberOfLines={1} style={s.flex}>
            {hostOf(t.url)}
          </T>
          <Pressable onPress={() => closeOne(t)} hitSlop={10} style={s.x} accessibilityRole="button" accessibilityLabel="Close this tab">
            <Icon name="close" size={18} c={color.ink2} />
          </Pressable>
        </View>
        <T v="sub" numberOfLines={3}>
          {t.title || t.url}
        </T>
      </Pressable>
    );
  };

  const others = groups.filter((g) => g.id !== group?.id);
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[s.root, { paddingTop: insets.top }]}>
        <Pressable
          onPress={() => {
            tick();
            setGroupsOpen(true);
          }}
          style={({ pressed }) => [s.head, pressed && s.pressed]}
          accessibilityRole="button"
          accessibilityHint="Your tab groups: switch, make a new one, rename or delete">
          <Icon name="tab" size={22} c={color.ink} />
          <View style={s.flex}>
            <T v="headline" numberOfLines={1}>
              {group?.name ?? 'Tabs'}
            </T>
            <T v="foot" c={color.ink2}>
              {tabs.length} {tabs.length === 1 ? 'tab' : 'tabs'}
              {groups.length > 1 ? ` · ${groups.length} groups` : ''}
            </T>
          </View>
          <Icon name="chevron-down" size={24} c={color.ink2} />
        </Pressable>
        {tabs.length ? (
          <FlatList
            data={tabs}
            keyExtractor={(t) => t.id}
            renderItem={card}
            numColumns={2}
            columnWrapperStyle={s.colGap}
            contentContainerStyle={s.grid}
            initialNumToRender={16}
            windowSize={7}
          />
        ) : (
          <View style={s.empty}>
            <T v="sub" c={color.ink2}>
              No tabs in this group.
            </T>
          </View>
        )}
        <View style={[s.bottom, { paddingBottom: insets.bottom + 8 }]}>
          <Pressable onPress={closeAll} disabled={!tabs.length} style={({ pressed }) => [s.bottomBtn, pressed && s.pressed]} accessibilityRole="button">
            <T v="body" c={tabs.length ? color.red : color.ink3}>
              Close all
            </T>
          </Pressable>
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
          <Pressable onPress={onClose} style={({ pressed }) => [s.bottomBtn, s.right, pressed && s.pressed]} accessibilityRole="button">
            <T v="headline">Done</T>
          </Pressable>
        </View>
      </View>

      <Sheet visible={groupsOpen} onClose={() => setGroupsOpen(false)} title="Tab groups">
        {groups.map((g) => (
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
            style={({ pressed }) => [s.row, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityState={{ selected: g.id === group?.id }}
            accessibilityHint="Hold to rename or delete">
            <Icon name={g.id === group?.id ? 'check' : 'tab'} size={22} c={color.ink} />
            <T v="body" numberOfLines={1} style={s.flex}>
              {g.name}
            </T>
            <T v="foot" c={color.ink2}>
              {g.tabs.length}
            </T>
          </Pressable>
        ))}
        <Pressable
          onPress={() => {
            setGroupsOpen(false);
            setNaming({ id: null, name: '' });
          }}
          style={({ pressed }) => [s.row, pressed && s.pressed]}
          accessibilityRole="button">
          <Icon name="plus" size={22} c={color.ink} />
          <T v="body">New group</T>
        </Pressable>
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
            const toast = undoable(`Group deleted (${g.tabs.length} ${g.tabs.length === 1 ? 'tab' : 'tabs'})`, 'folder-outline');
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

      <Sheet visible={!!naming} onClose={() => setNaming(null)} title={naming?.id ? 'Rename the group' : 'New group'}>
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
        <Pressable onPress={saveName} style={({ pressed }) => [s.save, pressed && s.pressed]} accessibilityRole="button">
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
              No other group yet: make one from the groups at the top.
            </T>
          )
        ) : (
          <>
            <Pressable onPress={() => setMoving(true)} style={({ pressed }) => [s.row, pressed && s.pressed]} accessibilityRole="button">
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

      <Sheet visible={newTab} onClose={() => setNewTab(false)} title="New tab">
        <View style={s.box}>
          <Icon name="magnify" size={22} c={color.ink2} />
          <TextInput
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={openNew}
            placeholder="Search or type an address"
            placeholderTextColor={color.ink3}
            returnKeyType="go"
            keyboardType="web-search"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            style={s.boxInput}
            accessibilityLabel="Search or type an address"
          />
        </View>
      </Sheet>
    </Modal>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.fill },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: SIDE, paddingVertical: 12 },
  grid: { paddingHorizontal: 12, paddingBottom: 16, gap: 10 },
  colGap: { gap: 10 },
  card: {
    flex: 1,
    minHeight: 112,
    maxWidth: '50%',
    borderRadius: 16,
    padding: 10,
    gap: 6,
    backgroundColor: color.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  cardOn: { borderWidth: 2, borderColor: color.blue },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  x: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', marginRight: -4 },
  pressed: { opacity: 0.6 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bottom: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingTop: 8, backgroundColor: color.bg },
  bottomBtn: { flex: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 },
  right: { alignItems: 'flex-end' },
  plus: { width: 56, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52 },
  input: { fontSize: 17, color: color.ink, borderBottomWidth: 1, borderBottomColor: color.line, paddingVertical: 10, marginBottom: 12 },
  save: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: color.yellow },
  note: { paddingVertical: 12 },
  box: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 24, backgroundColor: color.fill, paddingHorizontal: 14, minHeight: 48 },
  boxInput: { flex: 1, fontSize: 17, color: color.ink },
  count: { minWidth: 22, height: 22, paddingHorizontal: 3, borderRadius: 6, borderWidth: 2, borderColor: color.ink, alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: 11, lineHeight: 13, fontFamily: font.semibold },
  flex: { flex: 1 },
});
