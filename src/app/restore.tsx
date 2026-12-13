import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { countsLine, parseBackup } from '../lib/backup';
import { applyBackup, currentData, readBackupFile, restoreFiles, undoRestore, type PickedBackup } from '../lib/dataActions';
import { success } from '../lib/haptics';
import { fmtStamp, logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { Button } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';

/** Choose a backup file (or paste an older text backup), see what's in it, then replace everything (with undo). */
export default function Restore() {
  const insets = useSafeAreaInsets();
  const showToast = useUi((s) => s.showToast);
  const [text, setText] = useState('');
  const [file, setFile] = useState<(PickedBackup & { name: string }) | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const source = file ? file.text : text;
  const parsed = useMemo(() => (source.trim() ? parseBackup(source) : null), [source]);

  const choose = async () => {
    setProblem('');
    try {
      const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (r.canceled || !r.assets.length) return;
      setBusy('Reading the backup…');
      const picked = await readBackupFile(r.assets[0].uri);
      setFile({ ...picked, name: r.assets[0].name });
    } catch (e) {
      logProblem('Reading a backup file', e);
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const replace = () => {
    if (!parsed?.ok) return;
    const now = currentData().items.length;
    const next = parsed.data.items.length;
    const hasNotes = !!parsed.data.notes?.notes.length;
    Alert.alert(
      'Replace alarms and reminders?',
      `Your ${now} alarms and reminders will be replaced by the ${next} in this backup. You can undo this from Settings.` +
        (hasNotes ? '\n\nNotes in the backup are added to yours. None of your notes is removed.' : ''),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Replace',
          style: 'destructive',
          onPress: async () => {
            const notes = await applyBackup(parsed.data);
            if (file?.zip) {
              try {
                await restoreFiles(file.zip, setBusy);
              } catch (e) {
                logProblem('Bringing back notes’ files', e);
                showToast(`Notes are back, but some files couldn’t be: ${e instanceof Error ? e.message : String(e)}`);
              }
              setBusy(null);
            }
            success();
            showToast(
              `Restored ${next} alarms and reminders${notes ? ` and ${notes} ${notes === 1 ? 'note' : 'notes'}` : ''}`,
              () => undoRestore()
            );
            router.back();
          },
        },
      ],
    );
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <T v="title">Restore</T>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="Close">
          <Icon name="close" size={26} c={color.ink2} />
        </Pressable>
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 32 }]}>
        <T v="sub" c={color.ink2}>
          Choose the backup file you saved (a .zip from Celestial, with notes’ photos, scans and voice notes).
        </T>
        <Button label="Choose backup file" kind="secondary" icon="folder-open-outline" onPress={choose} disabled={!!busy} />
        {busy ? (
          <T v="foot" c={color.ink2}>
            {busy}
          </T>
        ) : null}
        {problem ? (
          <View style={[s.card, s.cardBad]}>
            <Icon name="alert-circle-outline" size={22} c={color.red} />
            <T v="sub" style={s.cardText}>
              {problem}
            </T>
          </View>
        ) : null}
        {file ? (
          <View style={s.fileRow}>
            <Icon name="zip-box-outline" size={22} c={color.ink2} />
            <T v="sub" style={s.cardText} numberOfLines={2}>
              {file.name}
            </T>
            <Pressable onPress={() => setFile(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Use another backup">
              <Icon name="close" size={20} c={color.ink2} />
            </Pressable>
          </View>
        ) : (
          <>
            <T v="sub" c={color.ink2} style={s.or}>
              Or paste an older backup saved as a message: long-press the box below and tap Paste.
            </T>
            <TextInput
          value={text}
          onChangeText={setText}
          multiline
          autoCorrect={false}
          autoCapitalize="none"
          spellCheck={false}
          placeholder="Paste your backup here"
          placeholderTextColor={color.ink3}
          style={s.input}
          textAlignVertical="top"
          accessibilityLabel="Backup text"
            />
          </>
        )}

        {parsed && !parsed.ok ? (
          <View style={[s.card, s.cardBad]}>
            <Icon name="alert-circle-outline" size={22} c={color.red} />
            <T v="sub" style={s.cardText}>
              {parsed.reason}
            </T>
          </View>
        ) : null}

        {parsed?.ok ? (
          <View style={s.card}>
            <Icon name="check-circle" size={22} c="#27A567" />
            <View style={s.cardText}>
              <T v="subMedium">{parsed.madeAt ? `Backup from ${fmtStamp(parsed.madeAt.getTime())}` : 'Backup found'}</T>
              <T v="foot" c={color.ink2}>
                {countsLine(parsed.data)}
              </T>
              {file?.zip ? (
                <T v="foot" c={color.ink2}>
                  {file.files === 1 ? '1 file (photo, scan or voice note)' : `${file.files} files (photos, scans, voice notes)`}
                </T>
              ) : null}
              {parsed.skipped > 0 ? (
                <T v="foot" c={color.red}>
                  {parsed.skipped === 1 ? '1 item was damaged and will be left out.' : `${parsed.skipped} items were damaged and will be left out.`}
                </T>
              ) : null}
            </View>
          </View>
        ) : null}

        <Button
          label="Replace with this backup"
          kind="primary"
          icon="backup-restore"
          disabled={!parsed?.ok || !!busy}
          onPress={replace}
          style={s.button}
        />
        <T v="foot" c={color.ink2} style={s.note}>
          Nothing changes until you tap Replace and confirm.
        </T>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  header: {
    height: 60,
    paddingHorizontal: SIDE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  content: { paddingHorizontal: SIDE, paddingTop: 4, gap: 14 },
  input: {
    minHeight: 160,
    maxHeight: 260,
    borderRadius: 14,
    backgroundColor: color.fill,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    fontFamily: font.regular,
    fontSize: 13,
    lineHeight: 18,
    color: color.ink,
  },
  card: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
    padding: 14,
    borderRadius: 14,
    backgroundColor: color.fill,
  },
  cardBad: { backgroundColor: color.redSoft },
  cardText: { flex: 1, gap: 2 },
  button: { marginTop: 4 },
  note: { textAlign: 'center' },
  fileRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  or: { marginTop: 12 },
});
