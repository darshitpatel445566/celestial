/**
 * A link box's ⋯: open it in the phone's browser, copy or share the link, show it as a plain link
 * again, read its page again, or take the box out. Over every screen (a note's page and the quick
 * card both have boxes), so it lives in the root layout.
 */
import { setStringAsync } from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, View } from 'react-native';
import { create } from 'zustand';

import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { Sheet } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import type { CelCommand } from './editor/protocol';
import { hostOf } from './linkMeta';
import { boxPreview, previewFor } from './linkPreview';
import { getLinkPreview, type LinkPreview } from './sql';
import { notesDb } from './store';

type Box = { url: string; pos: number; send: (c: CelCommand) => void };

const useBox = create<{ box: Box | null }>(() => ({ box: null }));

export function openLinkBoxSheet(box: Box) {
  useBox.setState({ box });
}

type Row = { key: 'phone' | 'copy' | 'share' | 'link' | 'refresh' | 'delete'; label: string; icon: IconName; danger?: boolean };

const ROWS: Row[] = [
  { key: 'phone', label: 'Open in phone’s browser', icon: 'open-in-new' },
  { key: 'copy', label: 'Copy link', icon: 'content-copy' },
  { key: 'share', label: 'Share', icon: 'share-variant-outline' },
  { key: 'link', label: 'Show as link', icon: 'link-variant' },
  { key: 'refresh', label: 'Refresh preview', icon: 'refresh' },
  { key: 'delete', label: 'Delete', icon: 'trash-can-outline', danger: true },
];

export function LinkBoxSheetHost() {
  const box = useBox((s) => s.box);
  const showToast = useUi((u) => u.showToast);
  const [p, setP] = useState<LinkPreview | null>(null);

  useEffect(() => {
    if (!box) return;
    let alive = true;
    notesDb()
      .then((db) => getLinkPreview(db, box.url))
      .then((x) => alive && setP(x))
      .catch(() => {});
    return () => {
      alive = false;
      setP(null);
    };
  }, [box]);

  const close = () => useBox.setState({ box: null });

  const act = (key: Row['key']) => {
    if (!box) return;
    const { url, pos, send } = box;
    close();
    switch (key) {
      case 'phone':
        Linking.openURL(url).catch(() => showToast('No app on this phone opens this link', undefined, 'alert-circle-outline'));
        return;
      case 'copy':
        setStringAsync(url)
          .then(() => showToast('Link copied', undefined, 'content-copy'))
          .catch((e) => logProblem('Copying a link', e));
        return;
      case 'share':
        Share.share({ message: url }).catch(() => {});
        return;
      case 'link':
        send({ cmd: 'lbToLink', url, pos });
        return;
      case 'refresh':
        showToast('Reading the page again…', undefined, 'refresh');
        void previewFor(url, true)
          .then(boxPreview)
          .then((preview) => {
            send({ cmd: 'lbData', url, preview });
            if (preview.state === 'failed') showToast('Couldn’t read this page', undefined, 'alert-circle-outline');
          });
        return;
      case 'delete':
        send({ cmd: 'lbRemove', url, pos });
        return;
    }
  };

  const title = p?.ok && p.title ? p.title : box ? hostOf(box.url) : '';
  return (
    <Sheet visible={!!box} onClose={close}>
      {box ? (
        <View style={s.head}>
          <T v="headline" numberOfLines={2}>
            {title}
          </T>
          <T v="foot" c={color.ink2} numberOfLines={1}>
            {box.url}
          </T>
        </View>
      ) : null}
      {ROWS.map((x) => (
        <Pressable
          key={x.key}
          onPress={() => act(x.key)}
          style={({ pressed }) => [s.row, pressed && s.pressed]}
          accessibilityRole="button">
          <Icon name={x.icon} size={22} c={x.danger ? color.red : color.ink} />
          <T v="body" c={x.danger ? color.red : color.ink}>
            {x.label}
          </T>
        </Pressable>
      ))}
    </Sheet>
  );
}

const s = StyleSheet.create({
  head: { paddingHorizontal: SIDE, paddingVertical: 8, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: SIDE },
  pressed: { backgroundColor: color.fill },
});
