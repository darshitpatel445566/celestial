import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { BAR_HEIGHT } from '../ui/BottomBar';
import { Sheet } from '../ui/controls';
import { readingNow, stopReading } from '../ui/ReadAloud';
import { Icon, type IconName } from '../ui/Icon';
import { PopupMenu, useAnchor, type MenuOption } from '../ui/popups';
import { SwipeRow } from '../ui/SwipeRow';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { FolderSheet, NewFolderSheet, rememberFolder } from './FolderSheet';
import { displayTitle, previewOf, rowDate, uuid } from './model';
import { folderTint, GOLD_TEXT, NoteRow } from './rows';
import { createFolder, INBOX_ID, isClaudePage, moveNotes, pinNotes, recoverNotes, trashNotes, type Folder, type NoteItem } from './sql';
import { changeNotes } from './store';

/** Where a list of notes is: a folder (Inbox too), the pinned notes on Notes home, or a #tag. */
export type NoteScope =
  | { kind: 'folder'; folderId: string }
  | { kind: 'home' }
  | { kind: 'tag'; tag: string }
  /** Search results: notes from anywhere (like a tag's list) */
  | { kind: 'search' };

type Action = 'pin' | 'pinHome' | 'move' | 'share' | 'select' | 'delete';

const plural = (n: number) => `${n} ${n === 1 ? 'note' : 'notes'}`;

/** True while notes are being picked on any screen: the tab bar, + and the quick note make way. */
export const usePickingNotes = create<{ active: boolean }>()(() => ({ active: false }));

/**
 * What can be done to notes in a list: from holding a row (a menu), swiping it (left deletes,
 * right moves), or picking several (a bar at the bottom: Move, Pin, Delete). Render `sheets`
 * once on the screen and `bar` last, over the tab bar.
 */
export function useNoteActions({ notes, folders, scope }: { notes: NoteItem[]; folders: Folder[]; scope: NoteScope }) {
  const showToast = useUi((s) => s.showToast);
  const hold = useAnchor<string>();
  const [moving, setMoving] = useState<NoteItem[] | null>(null);
  const [naming, setNaming] = useState(false);
  const [picked, setPicked] = useState<Set<string> | null>(null);
  // The note whose folder pins are being chosen (a note inside a subfolder).
  const [pinning, setPinning] = useState<string | null>(null);

  const byId = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const held = hold.openKey ? byId.get(hold.openKey) : undefined;
  const nameOf = (id: string) => folders.find((f) => f.id === id)?.name ?? 'Inbox';
  /** A folder and every folder above it, nearest first. */
  const chainOf = (folderId: string): Folder[] => {
    const chain: Folder[] = [];
    let at = folders.find((f) => f.id === folderId);
    while (at && !chain.includes(at)) {
      chain.push(at);
      const parent: string | null = at.parentId;
      at = parent ? folders.find((f) => f.id === parent) : undefined;
    }
    return chain;
  };
  // Picked notes that still exist (one deleted elsewhere drops out).
  const pickedNotes = picked ? [...picked].map((id) => byId.get(id)).filter((n): n is NoteItem => !!n) : [];

  // Back ends picking before it leaves the screen; the tab bar steps aside meanwhile.
  const picking = picked !== null;
  useEffect(() => {
    if (!picking) return;
    usePickingNotes.setState({ active: true });
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPicked(null);
      return true;
    });
    return () => {
      sub.remove();
      usePickingNotes.setState({ active: false });
    };
  }, [picking]);

  const fail = (what: string) => (e: unknown) => {
    logProblem(what, e);
    showToast('That didn’t work. Try again.', undefined, 'alert-circle-outline');
  };

  /** Pins in a folder (by id) or on Notes home ('home'), or unpins. */
  const pin = (list: NoteItem[], where: string, on: boolean) => {
    const ids = list.map((n) => n.id);
    changeNotes((db) => pinNotes(db, ids, where, on))
      .then(() => {
        tick();
        const what = list.length === 1 ? 'Pinned' : `${plural(list.length)} pinned`;
        if (where === 'home') showToast(on ? `${what} to Notes home` : 'Unpinned from Notes home', undefined, 'pin-outline');
        else showToast(on ? `${what} in ${nameOf(where)}` : `Unpinned from ${nameOf(where)}`, undefined, on ? 'pin-outline' : 'pin-off-outline');
      })
      .catch(fail('Pinning notes'));
  };

  /** Pins each note in its own folder (from a tag's list). */
  const pinOwn = (list: NoteItem[], on: boolean) => {
    const groups = new Map<string, string[]>();
    for (const n of list) groups.set(n.folderId, [...(groups.get(n.folderId) ?? []), n.id]);
    changeNotes(async (db) => {
      for (const [folderId, ids] of groups) await pinNotes(db, ids, folderId, on);
    })
      .then(() => {
        tick();
        showToast(on ? `${plural(list.length)} pinned in their folders` : 'Unpinned', undefined, 'pin-outline');
      })
      .catch(fail('Pinning notes'));
  };

  const remove = (list: NoteItem[]) => {
    const ids = list.map((n) => n.id);
    // A note that goes to Recently deleted stops being read.
    const reading = readingNow()?.noteId;
    if (reading && ids.includes(reading)) stopReading();
    changeNotes((db) => trashNotes(db, ids))
      .then(() =>
        showToast(
          list.length === 1 ? `“${displayTitle(list[0])}” deleted` : `${plural(list.length)} deleted`,
          () => {
            changeNotes((db) => recoverNotes(db, ids)).catch(fail('Undoing a delete'));
          },
          'delete-outline'
        )
      )
      .catch(fail('Deleting notes'));
  };

  const moveTo = (folderId: string) => {
    const list = moving ?? [];
    setMoving(null);
    const from = new Map(list.map((n) => [n.id, n.folderId]));
    const ids = list.filter((n) => n.folderId !== folderId).map((n) => n.id);
    if (ids.length === 0) return;
    rememberFolder(folderId);
    changeNotes((db) => moveNotes(db, ids, folderId))
      .then(() =>
        showToast(
          `${list.length === 1 ? 'Moved' : `${plural(ids.length)} moved`} to ${nameOf(folderId)}`,
          () => {
            const back = new Map<string, string[]>();
            for (const id of ids) {
              const f = from.get(id) ?? INBOX_ID;
              back.set(f, [...(back.get(f) ?? []), id]);
            }
            changeNotes(async (db) => {
              for (const [f, group] of back) await moveNotes(db, group, f);
            }).catch(fail('Undoing a move'));
          },
          'folder-move-outline'
        )
      )
      .catch(fail('Moving notes'));
  };

  const share = (list: NoteItem[]) => {
    const message = list.map((n) => [n.title, n.text].filter(Boolean).join('\n\n')).join('\n\n———\n\n');
    if (message.trim()) Share.share({ message }).catch(() => {});
  };

  // A note in a top-level folder pins with one tap; one inside a subfolder picks where.
  const ownPinned = (n: NoteItem) => n.pinnedIn.includes(n.folderId);
  const options = (n: NoteItem): MenuOption<Action>[] => [
    chainOf(n.folderId).length > 1
      ? { key: 'pin', label: 'Pin in folder…', icon: 'pin-outline' }
      : {
          key: 'pin',
          label: ownPinned(n) ? 'Unpin in folder' : 'Pin in folder',
          icon: ownPinned(n) ? 'pin-off-outline' : 'pin-outline',
        },
    {
      key: 'pinHome',
      label: n.pinHome ? 'Unpin from Notes home' : 'Pin to Notes home',
      icon: n.pinHome ? 'home-remove-outline' : 'home-plus-outline',
    },
    { key: 'move', label: 'Move to folder', icon: 'folder-move-outline' },
    { key: 'share', label: 'Share', icon: 'share-variant-outline' },
    { key: 'select', label: 'Select several', icon: 'checkbox-multiple-marked-circle-outline' },
    { key: 'delete', label: 'Delete', icon: 'delete-outline', danger: true, dividerBefore: true },
  ];

  const run = (n: NoteItem, action: Action) => {
    if (action === 'pin') {
      if (chainOf(n.folderId).length > 1) setPinning(n.id);
      else pin([n], n.folderId, !ownPinned(n));
    }
    else if (action === 'pinHome') pin([n], 'home', !n.pinHome);
    else if (action === 'move') setMoving([n]);
    else if (action === 'share') share([n]);
    else if (action === 'select') setPicked(new Set([n.id]));
    else remove([n]);
  };

  const toggle = (id: string) => {
    tick();
    setPicked((p) => {
      const next = new Set(p ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const endPicking = () => setPicked(null);
  const allPicked = notes.length > 0 && pickedNotes.length === notes.length;
  const pickAll = () => setPicked(allPicked ? new Set() : new Set(notes.map((n) => n.id)));

  // Pin in the bar: in the folder being viewed (from a tag: their own folders; on Notes home it
  // unpins from there). Unpin when all of them are pinned already.
  const here = scope.kind === 'folder' ? scope.folderId : null;
  const allPinned =
    pickedNotes.length > 0 && pickedNotes.every((n) => (here ? n.pinnedIn.includes(here) : ownPinned(n)));
  const barPin =
    scope.kind === 'home'
      ? { label: 'Unpin', icon: 'pin-off-outline' as IconName, run: () => pin(pickedNotes, 'home', false) }
      : {
          label: allPinned ? 'Unpin' : 'Pin',
          icon: (allPinned ? 'pin-off-outline' : 'pin-outline') as IconName,
          run: () => (here ? pin(pickedNotes, here, !allPinned) : pinOwn(pickedNotes, !allPinned)),
        };

  const sameFolder = moving && moving.every((n) => n.folderId === moving[0]?.folderId) ? moving[0]?.folderId : undefined;

  const pinningNote = pinning ? byId.get(pinning) : undefined;
  const sheets = (
    <>
      <PinSheet
        note={pinningNote}
        chain={pinningNote ? chainOf(pinningNote.folderId) : []}
        onToggle={(folderId, on) => pinningNote && pin([pinningNote], folderId, on)}
        onClose={() => setPinning(null)}
      />
      <PopupMenu
        anchor={held ? hold.rectFor(held.id) : null}
        plain
        width={250}
        options={held ? options(held) : []}
        onSelect={(k: Action) => held && run(held, k)}
        onClose={hold.close}
      />
      <FolderSheet
        visible={moving !== null}
        title={moving && moving.length > 1 ? `Move ${plural(moving.length)}` : 'Move this note'}
        folders={folders}
        current={sameFolder}
        onPick={moveTo}
        onNewFolder={() => setNaming(true)}
        onClose={() => setMoving(null)}
      />
      <NewFolderSheet
        visible={naming}
        folders={folders}
        onCreate={async (name, parent, folderColor) => {
          setNaming(false);
          try {
            const f = await changeNotes((db) => createFolder(db, name, parent, uuid(), { color: folderColor }));
            moveTo(f.id);
          } catch (e) {
            fail('Making a folder')(e);
          }
        }}
        onClose={() => {
          setNaming(false);
          setMoving(null);
        }}
      />
    </>
  );

  const bar = picked ? (
    <PickBar
      count={pickedNotes.length}
      actions={[
        { label: 'Move', icon: 'folder-move-outline', run: () => setMoving(pickedNotes) },
        { label: barPin.label, icon: barPin.icon, run: barPin.run },
        { label: 'Delete', icon: 'delete-outline', danger: true, run: () => remove(pickedNotes) },
      ]}
      onDone={endPicking}
    />
  ) : null;

  return {
    picking,
    pickedCount: pickedNotes.length,
    allPicked,
    pickAll,
    endPicking,
    isPicked: (id: string) => !!picked?.has(id),
    toggle,
    showMenu: (id: string) => hold.show(id),
    rowRef: (id: string) => hold.ref(id),
    remove,
    move: (list: NoteItem[]) => setMoving(list),
    sheets,
    bar,
  };
}

export type NoteActions = ReturnType<typeof useNoteActions>;

/**
 * A note in a list with everything organising needs: tap opens it (or ticks it while picking),
 * hold opens its menu, swipe left deletes, swipe right moves.
 */
export function NoteListRow({
  note,
  path,
  from,
  actions,
  snippet,
  find,
  onOpen,
  bg,
}: {
  note: NoteItem;
  /** Its folder, when the list shows notes from more than one */
  path?: string;
  /** Where the note's Back goes, e.g. "Inbox" */
  from: string;
  actions: NoteActions;
  /** Search: words around the match (marked with HIT_START/HIT_END) instead of the usual preview */
  snippet?: string | null;
  /** Search: the note opens with Find showing these words */
  find?: string;
  /** Just before the note opens (Search remembers what was searched) */
  onOpen?: () => void;
  /** Inside a card (see Group): the card's colour */
  bg?: string;
}) {
  const swiping = useRef(false);
  const picking = actions.picking;
  return (
    <SwipeRow
      enabled={!picking}
      left={{ label: 'Delete', icon: 'delete-outline', bg: color.red, away: true, onAction: () => actions.remove([note]) }}
      right={{ label: 'Move', icon: 'folder-move-outline', bg: color.blue, onAction: () => actions.move([note]) }}
      onSwiping={(active) => {
        swiping.current = active;
      }}>
      <NoteRow
        title={displayTitle(note)}
        date={rowDate(note.updatedAt)}
        preview={snippet ? snippet.replace(/[\u0001\u0002]/g, '') : previewOf(note)}
        previewNode={snippet ? <Snippet text={snippet} /> : undefined}
        path={path}
        bg={bg}
        thumb={note.thumb}
        ticked={picking ? actions.isPicked(note.id) : undefined}
        rowRef={actions.rowRef(note.id)}
        onPress={() => {
          if (swiping.current) return;
          if (picking) actions.toggle(note.id);
          else {
            onOpen?.();
            // A page from Claude opens as the page; its note (and the file) stays a tap away in Notes.
            if (isClaudePage(note.id)) router.push({ pathname: '/htmlview', params: { note: note.id, from } });
            else router.push({ pathname: '/note', params: { id: note.id, from, ...(find ? { find } : {}) } });
          }
        }}
        onLongPress={picking ? () => actions.toggle(note.id) : () => actions.showMenu(note.id)}
      />
    </SwipeRow>
  );
}

/** Search words in a snippet, the matched ones in bold. */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/g).filter(Boolean);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('\u0001') ? (
          <T key={i} v="subMedium" c={color.ink}>
            {p.slice(1, -1)}
          </T>
        ) : (
          p
        )
      )}
    </>
  );
}

/**
 * Where a note inside a subfolder is pinned: its own folder and every folder above it, each with
 * its own pin (tap to pin or unpin there). The top folder comes first.
 */
function PinSheet({
  note,
  chain,
  onToggle,
  onClose,
}: {
  note: NoteItem | undefined;
  chain: Folder[];
  onToggle: (folderId: string, on: boolean) => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible={!!note} onClose={onClose} title="Pin in folder">
      <T v="foot" c={color.ink2} style={s.sheetNote}>
        “{note ? displayTitle(note) : ''}” shows at the top of each folder you pin it in.
      </T>
      {[...chain].reverse().map((f, i) => {
        const on = !!note?.pinnedIn.includes(f.id);
        const own = f.id === note?.folderId;
        return (
          <Pressable
            key={f.id}
            onPress={() => onToggle(f.id, !on)}
            style={({ pressed }) => [s.pinRow, { paddingLeft: SIDE + i * 18 }, pressed && s.pinPressed]}
            accessibilityRole="switch"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`Pin in ${f.name}${own ? ', its folder' : ''}`}>
            <Icon name="folder-outline" size={22} c={folderTint(f)} />
            <View style={s.flex}>
              <T v="body">{f.name}</T>
              {own ? (
                <T v="foot" c={color.ink2}>
                  Its folder
                </T>
              ) : null}
            </View>
            <Icon name={on ? 'pin' : 'pin-outline'} size={24} c={on ? GOLD_TEXT : color.ink3} />
          </Pressable>
        );
      })}
    </Sheet>
  );
}

/** The header while picking several: Done, how many, Select all. */
export function PickHeader({ actions }: { actions: NoteActions }) {
  return (
    <View style={s.pickHeader}>
      <Pressable onPress={actions.endPicking} style={s.pickSide} hitSlop={6} accessibilityRole="button">
        <T v="headline" c={GOLD_TEXT}>
          Done
        </T>
      </Pressable>
      <T v="headline" style={s.pickTitle} numberOfLines={1}>
        {actions.pickedCount === 0 ? 'Select notes' : `${actions.pickedCount} selected`}
      </T>
      <Pressable onPress={actions.pickAll} style={[s.pickSide, s.pickRight]} hitSlop={6} accessibilityRole="button">
        <T v="subMedium" c={GOLD_TEXT}>
          {actions.allPicked ? 'Select none' : 'Select all'}
        </T>
      </Pressable>
    </View>
  );
}

type BarAction = { label: string; icon: IconName; danger?: boolean; run: () => void };

/** Over the tab bar while picking several notes. */
function PickBar({ count, actions, onDone }: { count: number; actions: BarAction[]; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.bar, { height: BAR_HEIGHT + insets.bottom, paddingBottom: insets.bottom }]}>
      {actions.map((a) => {
        const off = count === 0;
        const c = off ? color.ink3 : a.danger ? color.red : color.ink;
        return (
          <Pressable
            key={a.label}
            disabled={off}
            onPress={() => {
              a.run();
              onDone();
            }}
            style={({ pressed }) => [s.barButton, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`${a.label} ${plural(count)}`}>
            <Icon name={a.icon} size={24} c={c} />
            <T v="cap" c={c}>
              {a.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  sheetNote: { marginBottom: 6 },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, marginHorizontal: -SIDE, paddingRight: SIDE },
  pinPressed: { backgroundColor: color.fill },
  pickHeader: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: SIDE - 8 },
  pickSide: { minWidth: 96, minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  pickRight: { alignItems: 'flex-end' },
  pickTitle: { flex: 1, textAlign: 'center' },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    backgroundColor: color.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  barButton: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  pressed: { opacity: 0.6 },
});
