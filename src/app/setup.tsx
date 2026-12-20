import { router, useFocusEffect } from 'expo-router';
import type { File } from 'expo-file-system';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Permissions } from '../../modules/celestial-alarm';
import {
  lastSharedAt,
  makeBackupFile,
  restoreUndoAt,
  saveBackupToPhone,
  shareBackupFile,
  undoRestore,
} from '../lib/dataActions';
import { ClaudeSettings } from '../claude/ClaudeSettings';
import { CaptureSettings } from '../notes/CaptureSettings';
import { wallClock } from '../lib/dates';
import { getPermissions, hasEngine, openSettings, requestNotifications, testRing } from '../lib/engine';
import { success } from '../lib/haptics';
import { clearProblems, fmtStamp, logProblem, problemReport, useProblems, versionInfo } from '../lib/problems';
import { isCancel } from '../lib/phoneFolder';
import { appStorage } from '../lib/storage';
import { useUi } from '../lib/store';
import { sizeText } from '../notes/AttachmentUi';
import { KEEP_ORIGINALS_KEY, keepOriginals } from '../notes/files';
import { scanWordsOn, scanWordsSpace, setScanWordsOn } from '../notes/pdf/scanWords';
import { Button, Divider, Sheet, Switch } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';

type Check = {
  key: keyof Pick<Permissions, 'notifications' | 'fullScreen' | 'exactAlarms' | 'battery'>;
  title: string;
  why: string;
  optional?: boolean;
};

const CHECKS: Check[] = [
  { key: 'notifications', title: 'Notifications', why: 'Shows reminders and the ringing alarm.' },
  { key: 'fullScreen', title: 'Full-screen alarms', why: 'Opens the ringing screen over the lock screen.' },
  { key: 'exactAlarms', title: 'Exact alarms', why: 'Rings at the exact minute, even in battery saver.' },
  {
    key: 'battery',
    title: 'No battery limits',
    why: 'Optional. Helps on phones that close apps aggressively.',
    optional: true,
  },
];

/** Permissions alarms need, a test ring, backup and restore, the problem log, and app version / updates. */
export default function Setup() {
  const insets = useSafeAreaInsets();
  const [perms, setPerms] = useState<Permissions | null>(() => getPermissions());
  const [tested, setTested] = useState('');
  const [updateText, setUpdateText] = useState('');
  const [lastShared, setLastShared] = useState<number | null>(() => lastSharedAt());
  const [undoAt, setUndoAt] = useState<number | null>(() => restoreUndoAt());
  const setUpdateReady = useUi((s) => s.setUpdateReady);
  const showToast = useUi((s) => s.showToast);
  const problems = useProblems();
  const [keepOriginal, setKeepOriginal] = useState(keepOriginals);
  const [scanWords, setScanWords] = useState(scanWordsOn);
  // The space the read words take inside scans now.
  const [wordsSpace, setWordsSpace] = useState<{ bytes: number; scans: number } | null>(null);
  useEffect(() => {
    let alive = true;
    scanWordsSpace()
      .then((x) => alive && setWordsSpace(x))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [scanWords]);
  // Backing up: what is happening while the file is made, then the file waiting for Share or Save.
  const [backing, setBacking] = useState<string | null>(null);
  const [made, setMade] = useState<File | null>(null);

  const refresh = useCallback(() => {
    setPerms(getPermissions());
    setLastShared(lastSharedAt());
    setUndoAt(restoreUndoAt());
  }, []);
  useFocusEffect(refresh);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  const fix = async (key: Check['key']) => {
    if (key === 'notifications') {
      const ok = await requestNotifications();
      if (!ok) openSettings('notifications');
    } else {
      openSettings(key);
    }
    setTimeout(refresh, 600);
  };

  const test = (style: 'ring' | 'pre') => {
    const at = Date.now() + 5000;
    const ok = testRing(
      {
        alarmId: 'test',
        kind: style === 'pre' ? 'pre' : 'main',
        style,
        title: style === 'pre' ? 'Test pre-alarm' : 'Test alarm',
        body: 'Celestial test',
        wall: wallClock(new Date(at)),
        sound: style === 'pre' ? 'raw:chime' : 'raw:beacon',
        rising: false,
        vibrate: true,
        ringMinutes: 1,
        snoozeMinutes: 1,
        snoozeLimit: 1,
        occurrence: '',
      },
      5,
    );
    if (ok) {
      success();
      setTested(`Rings in 5 seconds. Lock the phone to see it on the lock screen.`);
    } else setTested('The alarm engine is not available in this build.');
  };

  const checkUpdate = async () => {
    if (!Updates.isEnabled) {
      setUpdateText('Updates are off in this build.');
      return;
    }
    setUpdateText('Checking…');
    try {
      const r = await Updates.checkForUpdateAsync();
      if (!r.isAvailable) {
        setUpdateText('You have the latest version.');
        return;
      }
      setUpdateText('Downloading…');
      await Updates.fetchUpdateAsync();
      setUpdateReady(true);
      setUpdateText('Ready. Restart to use it.');
    } catch {
      setUpdateText('Could not check right now.');
    }
  };

  const backUp = async () => {
    if (backing) return;
    setBacking('Making the backup…');
    try {
      setMade(await makeBackupFile(setBacking));
    } catch (e) {
      logProblem('Making the backup', e);
      showToast(`Couldn’t make the backup: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBacking(null);
    }
  };

  const shareMade = async () => {
    if (!made) return;
    try {
      await shareBackupFile(made);
      setLastShared(lastSharedAt());
      setMade(null);
    } catch (e) {
      logProblem('Sharing the backup', e);
      showToast('Could not open sharing. Try again.');
    }
  };

  const saveMade = async (choose: boolean) => {
    if (!made) return;
    try {
      const where = await saveBackupToPhone(made, choose);
      setLastShared(lastSharedAt());
      setMade(null);
      success();
      showToast(`Backup saved in ${where}`, undefined, 'check');
    } catch (e) {
      if (isCancel(e)) return;
      logProblem('Saving the backup to the phone', e);
      showToast(`Couldn’t save there: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const undo = () => {
    Alert.alert('Undo the last restore?', 'This puts back the alarms and reminders you had before restoring.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Undo restore',
        onPress: () => {
          if (undoRestore()) {
            success();
            showToast('Restore undone');
          }
          setUndoAt(restoreUndoAt());
        },
      },
    ]);
  };

  const shareReport = () => {
    Share.share({ message: problemReport(), title: 'Celestial problem report' }).catch((e: unknown) =>
      logProblem('Sharing the problem report', e),
    );
  };

  const clear = () => {
    Alert.alert('Clear the problem list?', 'Only do this after you’ve sent the report.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: clearProblems },
    ]);
  };

  const v = versionInfo();
  const codeLine = v.builtIn
    ? `${v.label} · came with the app file`
    : `${v.label}${v.published ? ` · ${fmtStamp(v.published.getTime())}` : ''}`;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <T v="title">Settings</T>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="Close">
          <Icon name="close" size={26} c={color.ink2} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
        <T v="footMedium" c={color.ink2} style={s.sectionFirst}>
          Ringing
        </T>
        {!hasEngine ? (
          <T v="sub" c={color.ink2} style={s.pad}>
            This preview has no alarm engine. Install the Android app to test ringing.
          </T>
        ) : null}
        {CHECKS.map((c, i) => {
          const ok = perms ? !!perms[c.key] : false;
          return (
            <View key={c.key}>
              <View style={s.check}>
                <Icon
                  name={ok ? 'check-circle' : 'alert-circle-outline'}
                  size={24}
                  c={ok ? '#27A567' : c.optional ? color.ink3 : color.red}
                />
                <View style={s.checkText}>
                  <T v="body">{c.title}</T>
                  <T v="foot" c={color.ink2}>
                    {c.why}
                  </T>
                </View>
                {ok ? (
                  <T v="foot" c={color.ink2}>
                    On
                  </T>
                ) : (
                  <Button
                    label="Allow"
                    kind="primary"
                    style={s.allow}
                    onPress={() => fix(c.key)}
                    disabled={!hasEngine}
                  />
                )}
              </View>
              {i < CHECKS.length - 1 ? <Divider /> : null}
            </View>
          );
        })}

        <T v="footMedium" c={color.ink2} style={s.section}>
          Test
        </T>
        <View style={s.tests}>
          <Button label="Test alarm" icon="alarm" onPress={() => test('ring')} style={s.flex} />
          <Button
            label="Pre-alarm"
            icon="bell-ring-outline"
            kind="secondary"
            onPress={() => test('pre')}
            style={s.flex}
          />
        </View>
        {tested ? (
          <T v="foot" c={color.ink2} style={s.pad}>
            {tested}
          </T>
        ) : null}

        <T v="footMedium" c={color.ink2} style={s.section}>
          Tests
        </T>
        <T v="foot" c={color.ink2} style={s.pad}>
          The two editors you compared (Notes uses the web one), voice to text, and the phone features notes will use
          next: scanning, photos, files, voice recording, PDFs, AI apps and reading aloud.
        </T>
        <View style={[s.tests, s.rowGap]}>
          <Button
            label="Try editors"
            icon="text-box-edit-outline"
            kind="secondary"
            onPress={() => router.push('/lab/editors')}
            style={s.flex}
          />
          <Button
            label="Try voice"
            icon="microphone"
            kind="secondary"
            onPress={() => router.push('/lab/voice')}
            style={s.flex}
          />
        </View>
        <View style={[s.tests, s.rowGap]}>
          <Button
            label="Try phone features"
            icon="cellphone-check"
            kind="secondary"
            onPress={() => router.push('/lab/phone')}
            style={s.flex}
          />
        </View>

        <T v="footMedium" c={color.ink2} style={s.section}>
          Notes
        </T>
        <View style={s.switchRow}>
          <View style={s.flex}>
            <T v="body">Keep original photos</T>
            <T v="foot" c={color.ink2}>
              {keepOriginal
                ? 'Photos are kept exactly as taken (often 3–8 MB each).'
                : 'Photos are made smaller (2000 pixels on the long side, still sharp to read), about a tenth of the space.'}
            </T>
          </View>
          <Switch
            value={keepOriginal}
            label="Keep original photos"
            onChange={(v) => {
              appStorage.setItem(KEEP_ORIGINALS_KEY, v ? '1' : '0');
              setKeepOriginal(v);
            }}
          />
        </View>
        <View style={s.switchRow}>
          <View style={s.flex}>
            <T v="body">Put read words into scanned PDFs</T>
            <T v="foot" c={color.ink2}>
              {scanWords
                ? `A scan’s words can then be selected, highlighted and searched in the PDF, here and in other apps. ${
                    wordsSpace?.scans
                      ? `Uses ${sizeText(wordsSpace.bytes)} in ${wordsSpace.scans} scan${wordsSpace.scans === 1 ? '' : 's'}.`
                      : 'Uses no space yet.'
                  }`
                : `Scans keep only their pictures; Celestial’s search still finds their words.${
                    wordsSpace?.scans ? ` Taking the words out of ${wordsSpace.scans} scan${wordsSpace.scans === 1 ? '' : 's'}…` : ''
                  }`}
            </T>
          </View>
          <Switch
            value={scanWords}
            label="Put read words into scanned PDFs"
            onChange={(v) => {
              setScanWordsOn(v);
              setScanWords(v);
            }}
          />
        </View>

        <CaptureSettings />

        <ClaudeSettings />

        <T v="footMedium" c={color.ink2} style={s.section}>
          Your data
        </T>
        <T v="foot" c={color.ink2} style={s.pad}>
          Back up makes one file with all your alarms, reminders, tags and notes, and the notes’ photos, scans, files and
          voice notes. Share it to Google Drive or WhatsApp yourself, or save it in a folder on the phone. Restore brings
          everything back from that file (older backups saved as a message work too). Notes live only on this phone for
          now, so back up after writing ones you want to keep.
        </T>
        <View style={[s.tests, s.rowGap]}>
          <Button
            label={backing ? 'Backing up…' : 'Back up'}
            icon="export-variant"
            onPress={backUp}
            disabled={!!backing}
            style={s.flex}
          />
          <Button
            label="Restore"
            icon="backup-restore"
            kind="secondary"
            onPress={() => router.push('/restore')}
            style={s.flex}
          />
        </View>
        <T v="foot" c={color.ink2} style={s.pad}>
          {backing ?? (lastShared ? `Last backup shared ${fmtStamp(lastShared)}` : 'No backup shared yet')}
        </T>
        {undoAt ? (
          <View style={s.undoRow}>
            <T v="foot" c={color.ink2} style={s.flex}>
              {`Restored from a backup ${fmtStamp(undoAt)}`}
            </T>
            <Button label="Undo" kind="secondary" icon="undo" onPress={undo} style={s.allow} />
          </View>
        ) : null}

        <T v="footMedium" c={color.ink2} style={s.section}>
          Problems
        </T>
        {problems.length === 0 ? (
          <T v="foot" c={color.ink2} style={s.pad}>
            No problems recorded. If something goes wrong, it shows up here so you can send it.
          </T>
        ) : (
          <>
            {problems.slice(0, 3).map((p) => (
              <View key={p.id} style={s.problem}>
                <Icon name={p.fatal ? 'alert-octagon-outline' : 'alert-circle-outline'} size={20} c={color.red} />
                <View style={s.checkText}>
                  <T v="subMedium" numberOfLines={1}>
                    {p.where}
                    {p.count > 1 ? ` (${p.count}×)` : ''}
                  </T>
                  <T v="foot" c={color.ink2} numberOfLines={2} selectable>
                    {fmtStamp(p.at)} · {p.message}
                  </T>
                </View>
              </View>
            ))}
            {problems.length > 3 ? (
              <T v="foot" c={color.ink2} style={s.pad}>
                {`…and ${problems.length - 3} more in the report`}
              </T>
            ) : null}
            <View style={[s.tests, s.rowGap]}>
              <Button label="Send report" icon="share-variant-outline" onPress={shareReport} style={s.flex} />
              <Button label="Clear" icon="delete-outline" kind="secondary" onPress={clear} style={s.flex} />
            </View>
          </>
        )}

        <T v="footMedium" c={color.ink2} style={s.section}>
          App
        </T>
        <View style={s.pad}>
          <T v="sub">
            Celestial {v.version} · build {v.build}
          </T>
          <T v="foot" c={color.ink2}>
            {codeLine}
          </T>
          {perms ? (
            <T v="foot" c={color.ink2}>
              {perms.manufacturer} {perms.model} · Android SDK {perms.sdk}
            </T>
          ) : null}
        </View>
        <View style={s.pad}>
          <Button label="Check for update" kind="secondary" icon="refresh" onPress={checkUpdate} />
          {updateText ? (
            <T v="foot" c={color.ink2} style={s.updateText}>
              {updateText}
            </T>
          ) : null}
        </View>
      </ScrollView>
      <Sheet visible={!!made} onClose={() => setMade(null)} title="Backup ready">
        <T v="foot" c={color.ink2} style={s.sheetText}>
          {made ? `${made.name} · ${sizeText(made.size ?? 0)}` : ''}
        </T>
        <View style={[s.tests, s.rowGap]}>
          <Button label="Share" icon="share-variant-outline" onPress={shareMade} style={s.flex} />
          <Button label="Save to phone" icon="folder-download-outline" kind="secondary" onPress={() => saveMade(false)} style={s.flex} />
        </View>
        <Pressable onPress={() => saveMade(true)} style={s.changeFolder} accessibilityRole="button">
          <T v="subMedium" c={color.ink2}>
            Save in another folder
          </T>
        </Pressable>
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  header: {
    height: 60,
    paddingHorizontal: SIDE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pad: { paddingHorizontal: SIDE, paddingTop: 8 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: SIDE, paddingVertical: 14 },
  checkText: { flex: 1, gap: 2 },
  allow: { height: 38, paddingHorizontal: 16 },
  section: { paddingHorizontal: SIDE, paddingTop: 28, paddingBottom: 8 },
  sectionFirst: { paddingHorizontal: SIDE, paddingTop: 4, paddingBottom: 2 },
  rowGap: { marginTop: 12 },
  undoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: SIDE, paddingTop: 10 },
  problem: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: SIDE, paddingVertical: 10 },
  tests: { flexDirection: 'row', gap: 12, paddingHorizontal: SIDE },
  updateText: { marginTop: 8, textAlign: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: SIDE, paddingVertical: 8 },
  sheetText: { paddingHorizontal: SIDE },
  changeFolder: { alignSelf: 'center', paddingVertical: 12, marginTop: 4 },
});
