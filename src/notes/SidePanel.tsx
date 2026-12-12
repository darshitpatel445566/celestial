import { router, usePathname } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture, type PanGestureActiveEvent } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { create } from 'zustand';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { NewFolderSheet } from './FolderSheet';
import { displayTitle, favouriteFolders, folderTree, uuid } from './model';
import { folderIcon, folderTint, GOLD_TEXT } from './rows';
import { createFolder, listFolders, listPinnedHome, listTags, type Folder } from './sql';
import { changeNotes, useNotesQuery } from './store';

type Panel = { open: boolean; show: () => void; hide: () => void };

const usePanel = create<Panel>()((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));

export function openSidePanel() {
  tick();
  usePanel.getState().show();
}

/**
 * Where the left-edge swipe opens the panel: Notes home, folders, tags and Recently deleted. Not
 * inside a note, where that strip would catch taps meant for the start of a line (its header has
 * the button).
 */
const edgeOpens = (path: string) => path === '/notes' || path.startsWith('/notes/');

/** The panel's button, for the headers of Notes pages (`before`: e.g. a note puts its keyboard away). */
export function SidePanelButton({ before }: { before?: () => void }) {
  return (
    <Pressable
      onPress={() => {
        before?.();
        openSidePanel();
      }}
      style={({ pressed }) => [s.button, pressed && s.pressed]}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel="Open the side panel: pinned notes, folders and tags">
      <Icon name="dock-left" size={24} c={color.ink} />
    </Pressable>
  );
}

/**
 * A strip along the left edge of Notes pages: swiping right from it opens the panel. Android keeps
 * the left edge for Back when swipe navigation is on, so there it is the button that opens it.
 */
export function SidePanelEdge() {
  const path = usePathname();
  const config = useMemo(
    () => ({
      activeOffsetX: [-100000, 12] as [number, number],
      failOffsetY: [-24, 24] as [number, number],
      onActivate: () => {
        'worklet';
        scheduleOnRN(openSidePanel);
      },
    }),
    []
  );
  const pan = usePanGesture(config);
  if (!edgeOpens(path)) return null;
  return (
    <GestureDetector gesture={pan}>
      <View style={s.edge} />
    </GestureDetector>
  );
}

/** Over every screen (in the root layout): the panel, while it is open. */
export function SidePanelHost() {
  const open = usePanel((p) => p.open);
  const hide = usePanel((p) => p.hide);
  if (!open) return null;
  return <SidePanel onClose={hide} />;
}

type Go = { kind: 'folder'; id: string } | { kind: 'note'; id: string } | { kind: 'tag'; tag: string } | { kind: 'deleted' } | { kind: 'settings' };

/** Opens a place from the panel. From inside a note, the note closes first (it saves as it goes). */
function go(to: Go, path: string) {
  const open = () => {
    if (to.kind === 'folder') router.push({ pathname: '/notes/folder', params: { id: to.id, from: 'Notes' } });
    else if (to.kind === 'note') router.push({ pathname: '/note', params: { id: to.id, from: 'Notes' } });
    else if (to.kind === 'tag') router.push({ pathname: '/notes/tag', params: { tag: to.tag, from: 'Notes' } });
    else if (to.kind === 'deleted') router.push({ pathname: '/notes/deleted', params: { from: 'Notes' } });
    else router.push('/setup');
  };
  if (path === '/note' && to.kind !== 'note' && to.kind !== 'settings' && router.canGoBack()) {
    router.back();
    setTimeout(open, 60);
  } else open();
}

/**
 * The Notes side panel, from the left: pinned notes, favourite folders, every folder, tags,
 * Recently deleted, a New folder button and Settings. Tap outside, Back, or swipe it left to close.
 */
function SidePanel({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panelW = Math.min(330, Math.round(width * 0.84));
  const path = usePathname();
  const showToast = useUi((u) => u.showToast);
  const [naming, setNaming] = useState(false);

  const { data } = useNotesQuery('side-panel', async (db) => ({
    folders: await listFolders(db),
    pinned: await listPinnedHome(db),
    tags: await listTags(db),
  }));
  const folders = useMemo(() => data?.folders ?? [], [data]);
  const favourites = useMemo(() => favouriteFolders(folders), [folders]);
  const tree = useMemo(() => folderTree(folders), [folders]);

  const x = useSharedValue(-panelW);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  const finish = useCallback(() => closeRef.current(), []);
  const leave = useCallback(() => {
    x.set(
      withTiming(-panelW, { duration: 180, easing: Easing.in(Easing.cubic) }, (done) => {
        if (done) scheduleOnRN(finish);
      })
    );
  }, [x, panelW, finish]);

  useEffect(() => {
    x.set(withTiming(0, { duration: 230, easing: Easing.out(Easing.cubic) }));
  }, [x]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      leave();
      return true;
    });
    return () => sub.remove();
  }, [leave]);

  // Drag the panel to the left to close it.
  const dragConfig = useMemo(
    () => ({
      activeOffsetX: [-12, 100000] as [number, number],
      failOffsetY: [-14, 14] as [number, number],
      onUpdate: (e: PanGestureActiveEvent) => {
        'worklet';
        x.set(Math.min(0, e.translationX));
      },
      onDeactivate: (e: PanGestureActiveEvent & { canceled: boolean }) => {
        'worklet';
        if (!e.canceled && (x.get() < -panelW * 0.3 || e.velocityX < -700)) scheduleOnRN(leave);
        else x.set(withTiming(0, { duration: 180, easing: Easing.out(Easing.cubic) }));
      },
    }),
    [leave, panelW, x]
  );
  const drag = usePanGesture(dragConfig);

  const dimStyle = useAnimatedStyle(() => ({ opacity: 1 + x.get() / panelW }));
  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  const pick = (to: Go) => {
    tick();
    onClose();
    go(to, path);
  };

  const makeFolder = async (name: string, _parent: string | null, folderColor: string) => {
    setNaming(false);
    try {
      const f = await changeNotes((db) => createFolder(db, name, null, uuid(), { color: folderColor }));
      showToast(`Folder “${f.name}” made`, undefined, 'folder-outline');
    } catch (e) {
      logProblem('Making a folder', e);
    }
  };

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, s.dim, dimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={leave} accessibilityLabel="Close the side panel" />
      </Animated.View>
      <GestureDetector gesture={drag}>
        <Animated.View
          style={[s.panel, { width: panelW, paddingTop: insets.top + 6 }, panelStyle]}
          accessibilityViewIsModal>
          <View style={s.head}>
            <T v="title">Notes</T>
            <Pressable onPress={leave} style={s.button} hitSlop={6} accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="close" size={24} c={color.ink2} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 12 }}>
            {data && data.pinned.length ? (
              <>
                <Label title="Pinned" />
                {data.pinned.map((n) => (
                  <Line
                    key={n.id}
                    icon="pin-outline"
                    tint={color.ink2}
                    label={displayTitle(n)}
                    onPress={() => pick({ kind: 'note', id: n.id })}
                  />
                ))}
              </>
            ) : null}

            {favourites.length ? (
              <>
                <Label title="Favourites" />
                {favourites.map((f) => (
                  <FolderLine key={f.id} folder={f} depth={0} onPress={() => pick({ kind: 'folder', id: f.id })} />
                ))}
              </>
            ) : null}

            <Label title="Folders" action="New folder" onAction={() => setNaming(true)} />
            {tree.map((l) => (
              <FolderLine
                key={l.folder.id}
                folder={l.folder}
                depth={l.depth}
                onPress={() => pick({ kind: 'folder', id: l.folder.id })}
              />
            ))}

            {data && data.tags.length ? (
              <>
                <Label title="Tags" />
                <View style={s.tags}>
                  {data.tags.map((t) => (
                    <Pressable
                      key={t}
                      onPress={() => pick({ kind: 'tag', tag: t })}
                      style={({ pressed }) => [s.tag, pressed && s.pressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`Notes tagged ${t}`}>
                      <T v="subMedium" c={GOLD_TEXT}>
                        #{t}
                      </T>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : null}

            <View style={s.rule} />
            <Line icon="trash-can-outline" label="Recently deleted" onPress={() => pick({ kind: 'deleted' })} />
          </ScrollView>
          <View style={[s.foot, { paddingBottom: insets.bottom + 6 }]}>
            <Line icon="cog-outline" label="Settings" onPress={() => pick({ kind: 'settings' })} />
          </View>
        </Animated.View>
      </GestureDetector>
      <NewFolderSheet visible={naming} folders={folders} onCreate={makeFolder} onClose={() => setNaming(false)} />
    </View>
  );
}

function Label({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.label}>
      <T v="footMedium" c={color.ink2}>
        {title}
      </T>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8} style={s.labelAction} accessibilityRole="button">
          <T v="subMedium" c={GOLD_TEXT}>
            {action}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

function Line({
  icon,
  tint = color.ink,
  label,
  indent = 0,
  onPress,
}: {
  icon: IconName;
  tint?: string;
  label: string;
  indent?: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.line, { paddingLeft: SIDE + indent }, pressed && s.linePressed]}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <Icon name={icon} size={20} c={tint} />
      <T v="body" numberOfLines={1} style={s.flex}>
        {label}
      </T>
    </Pressable>
  );
}

function FolderLine({ folder, depth, onPress }: { folder: Folder; depth: number; onPress: () => void }) {
  return (
    <Line icon={folderIcon(folder)} tint={folderTint(folder)} label={folder.name} indent={depth * 22} onPress={onPress} />
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  edge: { position: 'absolute', left: 0, top: 120, bottom: 120, width: 18 },
  dim: { backgroundColor: 'rgba(29,27,58,0.32)' },
  panel: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: color.bg,
    borderTopRightRadius: 20,
    borderBottomRightRadius: 20,
    shadowColor: color.ink,
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 4, height: 0 },
    elevation: 12,
  },
  head: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: SIDE,
    paddingRight: 8,
  },
  label: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 16,
    paddingBottom: 2,
    paddingLeft: SIDE,
    paddingRight: SIDE - 8,
    minHeight: 40,
  },
  labelAction: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 8 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingRight: SIDE },
  linePressed: { backgroundColor: color.fill },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: SIDE, paddingTop: 4 },
  tag: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: color.yellowSoft },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginTop: 16 },
  foot: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
});
