import { Directory, File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import CelestialScan, { type ScanResult } from '../../modules/celestial-scan';
import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { appStorage } from '../lib/storage';
import { useUi } from '../lib/store';
import { Button } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';

const FOLDER_KEY = 'pdf.folder';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

function defaultName(d = new Date()) {
  return `Scan ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** A name a phone folder accepts: no slashes, colons or other marks file names can't have. */
function fileName(name: string) {
  const clean = name.replace(/[\\/:*?"<>|\n\r\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return clean || 'Scan';
}

/** "content://…/tree/primary%3ADocuments%2FScans" → "Scans". */
function folderLabel(uri: string) {
  const last = decodeURIComponent(uri.split('/').pop() ?? '');
  return last.split(/[:/]/).filter(Boolean).pop() || 'your folder';
}

/**
 * Scan to PDF (from the + menu): Google's scanner takes the pages (camera or photos) and lets you
 * reorder, delete, crop, rotate and filter them; then name the PDF, save it to a folder on the
 * phone, share it, or open it. Keeping it inside a note comes with attachments.
 */
export default function ScanToPdf() {
  const insets = useSafeAreaInsets();
  const showToast = useUi((u) => u.showToast);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [name, setName] = useState(defaultName);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [folder, setFolder] = useState<string | null>(() => {
    const v = appStorage.getItem(FOLDER_KEY);
    return typeof v === 'string' && v ? v : null;
  });
  const [savedIn, setSavedIn] = useState<string | null>(null);
  const started = useRef(false);

  const doScan = async (first: boolean) => {
    setProblem('');
    if (!CelestialScan) {
      setProblem('Scanning works in the app on an Android phone.');
      return;
    }
    try {
      const r = await CelestialScan.scan(30, true);
      if (!r || !r.pdf) {
        // Backed out before any page: nothing to show here.
        if (first) router.back();
        return;
      }
      setScan(r);
      setSavedIn(null);
    } catch (e) {
      logProblem('Scanning to PDF', e);
      setProblem(`The scanner didn’t work: ${why(e)}`);
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Once, when the page opens.
    void doScan(true);
  }, []);

  const pdfFile = () => (scan?.pdf ? new File(scan.pdf) : null);

  /** Saves into the phone folder chosen once (asked the first time, or when changing it). */
  const save = async (choose: boolean) => {
    const src = pdfFile();
    if (!src || busy) return;
    setBusy(true);
    try {
      let dirUri = choose ? null : folder;
      if (!dirUri) {
        const picked = await Directory.pickDirectoryAsync();
        dirUri = picked.uri;
        appStorage.setItem(FOLDER_KEY, dirUri);
        setFolder(dirUri);
      }
      const target = new Directory(dirUri).createFile(`${fileName(name)}.pdf`, 'application/pdf');
      await target.write(await src.bytes());
      const where = folderLabel(dirUri);
      setSavedIn(where);
      tick();
      showToast(`Saved in ${where}`, undefined, 'check');
    } catch (e) {
      const msg = why(e);
      // Backing out of the folder picker isn't a problem.
      if (!/cancel/i.test(msg)) {
        logProblem('Saving a PDF', e);
        setProblem(`Couldn’t save there: ${msg}. Try “Change folder”.`);
      }
    } finally {
      setBusy(false);
    }
  };

  /** Shares a copy named as typed, so the other app shows that name. */
  const share = async () => {
    const src = pdfFile();
    if (!src || busy) return;
    setBusy(true);
    try {
      const named = new File(Paths.cache, `${fileName(name)}.pdf`);
      if (named.exists) named.delete();
      src.copySync(named);
      await Sharing.shareAsync(named.uri, { mimeType: 'application/pdf', dialogTitle: fileName(name) });
    } catch (e) {
      logProblem('Sharing a PDF', e);
      setProblem(`Couldn’t share: ${why(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    const src = pdfFile();
    if (!src) return;
    try {
      await src.preview({ mimeType: 'application/pdf' });
    } catch (e) {
      logProblem('Opening a PDF', e);
      setProblem(`No app on this phone opens PDFs: ${why(e)}`);
    }
  };

  const pages = scan?.pages ?? [];
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <T v="title">Scan to PDF</T>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="close" size={26} c={color.ink2} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: insets.bottom + 32 }]} keyboardShouldPersistTaps="handled">
        {scan ? (
          <>
            <T v="footMedium" c={color.ink2}>
              Name
            </T>
            <View style={s.nameBox}>
              <TextInput
                value={name}
                onChangeText={(t) => {
                  setName(t);
                  setSavedIn(null);
                }}
                style={s.input}
                placeholder="Name of the PDF"
                placeholderTextColor={color.ink3}
                selectTextOnFocus
                accessibilityLabel="Name of the PDF"
              />
              <T v="sub" c={color.ink2}>
                .pdf
              </T>
            </View>

            <T v="footMedium" c={color.ink2} style={s.gap}>
              {scan.pageCount} page{scan.pageCount === 1 ? '' : 's'}
            </T>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.pages}>
              {pages.map((p, i) => (
                <Pressable key={p} onPress={open} accessibilityRole="button" accessibilityLabel={`Page ${i + 1}. Open the PDF`}>
                  <Image source={{ uri: p }} style={s.page} resizeMode="cover" />
                  <T v="cap" c={color.ink2} style={s.pageNo}>
                    {i + 1}
                  </T>
                </Pressable>
              ))}
            </ScrollView>

            <Button label="Save to phone" icon="folder-download-outline" onPress={() => save(false)} disabled={busy} style={s.gap} />
            {folder ? (
              <View style={s.folderRow}>
                <T v="foot" c={color.ink2} style={s.flex} numberOfLines={1}>
                  {savedIn ? `Saved in ${savedIn}` : `Saves in ${folderLabel(folder)}`}
                </T>
                <Pressable onPress={() => save(true)} hitSlop={8} accessibilityRole="button">
                  <T v="subMedium" c={color.ink}>
                    Change folder
                  </T>
                </Pressable>
              </View>
            ) : (
              <T v="foot" c={color.ink2} style={s.hint}>
                The first time, choose a folder (for example Documents); PDFs save there after that.
              </T>
            )}
            <View style={s.pair}>
              <Button label="Share" kind="secondary" icon="share-variant-outline" onPress={share} disabled={busy} style={s.flex} />
              <Button label="Open" kind="secondary" icon="file-eye-outline" onPress={open} style={s.flex} />
            </View>
            <Button label="Scan again" kind="plain" icon="scanner" onPress={() => doScan(false)} disabled={busy} />
            <T v="foot" c={color.ink2} style={s.hint}>
              The scanner’s last screen is where pages are reordered, deleted, cropped, turned or given a filter,
              before Done. Missed something? Scan again. Keeping a PDF inside a note comes with attachments.
            </T>
          </>
        ) : !problem ? (
          <T v="sub" c={color.ink2}>
            Opening the scanner…
          </T>
        ) : null}
        {problem ? (
          <View style={s.problem}>
            <T v="sub" c={color.red}>
              {problem}
            </T>
            {!scan && CelestialScan ? <Button label="Try again" kind="secondary" onPress={() => doScan(false)} /> : null}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SIDE,
  },
  body: { paddingHorizontal: SIDE, paddingTop: 8, gap: 8 },
  gap: { marginTop: 12 },
  nameBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: color.fill,
  },
  input: { flex: 1, fontFamily: font.regular, fontSize: 17, color: color.ink, paddingVertical: 0 },
  pages: { gap: 10, paddingVertical: 4 },
  page: {
    width: 96,
    height: 128,
    borderRadius: 8,
    backgroundColor: color.fill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  pageNo: { textAlign: 'center', marginTop: 4 },
  folderRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32 },
  hint: { marginTop: 2 },
  pair: { flexDirection: 'row', gap: 10, marginTop: 8 },
  problem: { gap: 10, marginTop: 12 },
});
