import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { useUi } from '../lib/store';
import { displayTitle, previewOf } from '../notes/model';
import { NoteRow } from '../notes/rows';
import { daysLeft, INBOX_ID, KEEP_DELETED_DAYS, listAllFolders, listDeleted, purgeNotes, recoverNotes, type NoteItem } from '../notes/sql';
import { changeNotes, useNotesQuery } from '../notes/store';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { MONTHS_SHORT } from '../lib/format';

/** Deleted notes wait here 30 days: recover one to its folder, or delete it for good. */
export default function DeletedScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const insets = useSafeAreaInsets();
  const showToast = useUi((s) => s.showToast);
  const { data } = useNotesQuery('deleted', async (db) => ({
    notes: await listDeleted(db),
    folders: await listAllFolders(db),
    now: Date.now(),
  }));
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const now = data?.now ?? 0;

  const folderOf = useMemo(() => {
    const all = data?.folders ?? [];
    const path = (id: string): string => {
      const names: string[] = [];
      let cur = all.find((f) => f.id === id);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        names.unshift(cur.name);
        const parentId = cur.parentId;
        cur = parentId ? all.find((f) => f.id === parentId) : undefined;
      }
      return names.join(' › ');
    };
    return (n: NoteItem) => {
      const f = all.find((x) => x.id === n.folderId);
      const gone = !f || f.deleted;
      return { from: f ? path(f.id) : 'a folder', gone, backTo: gone ? 'Inbox' : path(n.folderId) || 'Inbox' };
    };
  }, [data]);

  const notes = data?.notes ?? [];
  const open = openId ? notes.find((n) => n.id === openId) : undefined;

  const recover = async (n: NoteItem) => {
    setOpenId(null);
    const where = await changeNotes((db) => recoverNotes(db, [n.id]));
    const to = where[n.id] === INBOX_ID ? 'Inbox' : folderOf(n).backTo;
    showToast(`Recovered to ${to}`, undefined, 'restore');
  };

  const eraseNow = async (n: NoteItem) => {
    setConfirm(false);
    setOpenId(null);
    await changeNotes((db) => purgeNotes(db, [n.id]));
    showToast('Deleted for good', undefined, 'delete-outline');
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable
          onPress={() => router.back()}
          style={s.back}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Back to ${from || 'Notes'}`}>
          <Icon name="chevron-left" size={30} c={color.ink} />
          <T v="body" numberOfLines={1}>
            {from || 'Notes'}
          </T>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <View style={s.titleBox}>
          <T v="title">Recently deleted</T>
          {notes.length ? (
            <T v="foot" c={color.ink2}>
              Notes stay here for {KEEP_DELETED_DAYS} days, then they’re gone for good.
            </T>
          ) : null}
        </View>
        <View style={s.gap} />
        {notes.map((n) => {
          const left = daysLeft(n.deletedAt ?? now, now);
          const f = folderOf(n);
          return (
            <NoteRow
              key={n.id}
              title={displayTitle(n)}
              date={`${left} ${left === 1 ? 'day' : 'days'} left`}
              dateColor={left <= 3 ? color.red : color.ink}
              preview={previewOf(n)}
              path={`From ${f.from}${f.gone ? ' (deleted)' : ''}`}
              onPress={() => {
                tick();
                setOpenId(n.id);
              }}
            />
          );
        })}
        {data && notes.length === 0 ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            Nothing here. Notes you delete wait here for {KEEP_DELETED_DAYS} days.
          </T>
        ) : null}
      </ScrollView>

      <Modal visible={!!open} transparent animationType="slide" onRequestClose={() => setOpenId(null)} statusBarTranslucent>
        <Pressable style={s.backdrop} onPress={() => setOpenId(null)} accessibilityLabel="Close" />
        {open ? (
          <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.grabber} />
            <T v="headline" numberOfLines={2}>
              {displayTitle(open)}
            </T>
            <T v="foot" c={color.ink2}>
              From {folderOf(open).from}
              {folderOf(open).gone ? ' (deleted)' : ''}
            </T>
            {previewOf(open) ? (
              <T v="sub" numberOfLines={4} style={s.body}>
                {previewOf(open)}
              </T>
            ) : null}
            <T v="foot" c={daysLeft(open.deletedAt ?? now, now) <= 3 ? color.red : color.ink2} style={s.when}>
              {deletedWhen(open.deletedAt ?? now, now)} Gone for good in {daysLeft(open.deletedAt ?? now, now)}{' '}
              {daysLeft(open.deletedAt ?? now, now) === 1 ? 'day' : 'days'}.
            </T>
            {confirm ? (
              <>
                <T v="sub" style={s.ask}>
                  Delete this note for good? This can’t be undone.
                </T>
                <Pressable onPress={() => eraseNow(open)} style={[s.btn, s.danger]} accessibilityRole="button">
                  <T v="headline" c={color.white}>
                    Delete for good
                  </T>
                </Pressable>
                <Pressable onPress={() => setConfirm(false)} style={[s.btn, s.plain]} accessibilityRole="button">
                  <T v="headline">Keep it</T>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable onPress={() => recover(open)} style={[s.btn, s.gold]} accessibilityRole="button">
                  <Icon name="restore" size={20} c={color.ink} />
                  <T v="headline">Recover to {folderOf(open).backTo}</T>
                </Pressable>
                <Pressable onPress={() => setConfirm(true)} style={[s.btn, s.plain]} accessibilityRole="button">
                  <T v="headline" c={color.red}>
                    Delete now
                  </T>
                </Pressable>
              </>
            )}
          </View>
        ) : null}
      </Modal>
    </View>
  );
}

/** "Deleted today." / "Deleted yesterday." / "Deleted on 23 Nov." */
function deletedWhen(at: number, now: number): string {
  const d = new Date(at);
  const n = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(n) - day(d)) / 86_400_000);
  if (diff <= 0) return 'Deleted today.';
  if (diff === 1) return 'Deleted yesterday.';
  return `Deleted on ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}.`;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingLeft: 2 },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: 8 },
  titleBox: { paddingHorizontal: SIDE, gap: 2 },
  gap: { height: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  empty: { paddingHorizontal: SIDE, paddingTop: 24 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(29,27,58,0.32)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: color.bg,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: SIDE,
    paddingTop: 10,
    gap: 4,
  },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: color.fillStrong, marginBottom: 10 },
  body: { marginTop: 8 },
  when: { marginTop: 10, marginBottom: 6 },
  ask: { marginTop: 6, marginBottom: 2 },
  btn: {
    height: 52,
    borderRadius: 26,
    marginTop: 8,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gold: { backgroundColor: color.yellow },
  plain: { backgroundColor: color.fill },
  danger: { backgroundColor: color.red },
});

