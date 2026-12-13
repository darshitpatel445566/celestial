import { setStringAsync, StringFormat } from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useState, type ReactNode } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import CelestialOcr from '../../../modules/celestial-ocr';
import CelestialScan from '../../../modules/celestial-scan';
import CelestialText from '../../../modules/celestial-text';
import { AI_APPS } from '../../lib/aiApps';
import { logProblem } from '../../lib/problems';
import { openAskAi } from '../../ui/AskAi';
import { Button } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { readAloud } from '../../ui/ReadAloud';
import { T } from '../../ui/Text';
import { color, SIDE } from '../../ui/theme';

const SAMPLE_READ =
  'This is Celestial reading aloud. Each sentence is read on its own.\nKal subah milte hain, phir baat karte hain.\nमुझे कल ऑफिस जाना है।\nPick a speed on the bar below, or pause and go on.';

const SAMPLE_HTML =
  '<p><b>Bold words</b>, <i>slanted words</i> and a <a href="https://example.com">link</a>.</p><ul><li>First point</li><li>Second point</li></ul>';

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Settings → Try phone features: one button per new part of the app file, to check each works on
 * this phone before notes use it (scans, photos, files, voice recording, PDFs, AI apps, reading).
 */
export default function PhoneFeatures() {
  const insets = useSafeAreaInsets();
  const [scan, setScan] = useState('');
  const [scanPage, setScanPage] = useState<string | null>(null);
  const [photo, setPhoto] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [file, setFile] = useState('');
  const [picked, setPicked] = useState<{ uri: string; type: string } | null>(null);
  const [pdf, setPdf] = useState('');
  const [copied, setCopied] = useState('');

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recording = useAudioRecorderState(recorder, 500);
  const [voiceUri, setVoiceUri] = useState<string | null>(null);
  const [voice, setVoice] = useState('');
  const player = useAudioPlayer(voiceUri ? { uri: voiceUri } : null);

  const doScan = async () => {
    if (!CelestialScan) {
      setScan('Not in this app file (Android only).');
      return;
    }
    try {
      const r = await CelestialScan.scan(10, true);
      if (!r) {
        setScan('Closed without scanning.');
        return;
      }
      setScan(`${r.pageCount} page${r.pageCount === 1 ? '' : 's'}${r.pdf ? ', PDF made' : ''}.`);
      setScanPage(r.pages[0] ?? null);
    } catch (e) {
      logProblem('Trying the scanner', e);
      setScan(`Didn’t work: ${why(e)}`);
    }
  };

  /**
   * Build 24: reads the words in a picture (English, then Hindi) and shrinks it the way photos in
   * notes will be (2000 px on the long side).
   */
  const [words, setWords] = useState('');
  const doWords = async () => {
    setWords('');
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (r.canceled || !r.assets[0]) return;
      const a = r.assets[0];
      const lines: string[] = [];
      const before = new File(a.uri).size ?? 0;
      const img = await ImageManipulator.manipulate(a.uri)
        .resize(a.width >= a.height ? { width: Math.min(2000, a.width) } : { height: Math.min(2000, a.height) })
        .renderAsync();
      const saved = await img.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
      const after = new File(saved.uri).size ?? 0;
      lines.push(
        `Shrunk: ${a.width}×${a.height}, ${Math.round(before / 1024)} KB → ${saved.width}×${saved.height}, ${Math.round(after / 1024)} KB.`
      );
      if (!CelestialOcr) {
        setWords(`${lines.join('\n')}\nReading words needs the app file from build 24.`);
        return;
      }
      for (const script of ['latin', 'devanagari'] as const) {
        const t0 = Date.now();
        try {
          const o = await CelestialOcr.read(saved.uri, script);
          const said = o.text.replace(/\s+/g, ' ').trim();
          lines.push(
            `${script === 'latin' ? 'English' : 'Hindi'} reader (${((Date.now() - t0) / 1000).toFixed(1)} s, ${o.lines.length} lines): ${said ? said.slice(0, 300) : '(no words)'}`
          );
        } catch (e) {
          const code = (e as { code?: string }).code;
          lines.push(
            `${script === 'latin' ? 'English' : 'Hindi'} reader: ${
              code === 'ERR_OCR_UNAVAILABLE'
                ? 'Google Play services is still fetching it; try again in a minute.'
                : `didn’t work: ${why(e)}`
            }`
          );
          if (code !== 'ERR_OCR_UNAVAILABLE') logProblem('Reading words in a picture', e);
        }
      }
      setWords(lines.join('\n'));
    } catch (e) {
      logProblem('Reading words in a picture', e);
      setWords(`Didn’t work: ${why(e)}`);
    }
  };

  const doPhoto = async (camera: boolean) => {
    try {
      if (camera) {
        const p = await ImagePicker.requestCameraPermissionsAsync();
        if (!p.granted) {
          setPhoto('Camera not allowed.');
          return;
        }
      }
      // After choosing, the phone's crop screen opens (free shape; rotate too).
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, allowsEditing: true };
      const r = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (r.canceled || !r.assets[0]) {
        setPhoto('Closed without a photo.');
        return;
      }
      const a = r.assets[0];
      setPhoto(`${camera ? 'Photo taken' : 'Photo picked'}: ${a.width} × ${a.height}.`);
      setPhotoUri(a.uri);
    } catch (e) {
      logProblem('Trying photos', e);
      setPhoto(`Didn’t work: ${why(e)}`);
    }
  };

  const doFile = async () => {
    try {
      const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (r.canceled || !r.assets[0]) {
        setFile('Closed without a file.');
        return;
      }
      const a = r.assets[0];
      setFile(`${a.name}${a.size ? `, ${Math.round(a.size / 1024)} KB` : ''}.`);
      setPicked({ uri: a.uri, type: a.mimeType ?? 'application/octet-stream' });
    } catch (e) {
      logProblem('Trying files', e);
      setFile(`Didn’t work: ${why(e)}`);
    }
  };

  /** Opens the picked file in the phone's own app for it (a PDF viewer, Photos, Docs…). */
  const openFile = async () => {
    if (!picked) return;
    try {
      await new File(picked.uri).preview({ mimeType: picked.type });
    } catch (e) {
      logProblem('Opening a picked file', e);
      setFile(`Couldn’t open it: ${why(e)}`);
    }
  };

  const toggleRecording = async () => {
    try {
      if (recording.isRecording) {
        await recorder.stop();
        setVoiceUri(recorder.uri);
        setVoice(`Recorded ${Math.round(recording.durationMillis / 1000)} s.`);
        return;
      }
      const p = await requestRecordingPermissionsAsync();
      if (!p.granted) {
        setVoice('Microphone not allowed.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, allowsBackgroundRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setVoice('Recording… lock the phone for a few seconds, then stop.');
    } catch (e) {
      logProblem('Trying voice recording', e);
      setVoice(`Didn’t work: ${why(e)}`);
    }
  };

  const doPdf = async () => {
    try {
      const { uri } = await Print.printToFileAsync({
        html: `<h1 style="font-family:sans-serif">Celestial</h1><p style="font-family:sans-serif">A note as a PDF, made on this phone.</p>${SAMPLE_HTML}`,
      });
      setPdf('PDF made. Opening the share sheet…');
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf' });
    } catch (e) {
      logProblem('Trying PDF', e);
      setPdf(`Didn’t work: ${why(e)}`);
    }
  };

  const doCopy = async () => {
    try {
      await setStringAsync(SAMPLE_HTML, { inputFormat: StringFormat.HTML });
      setCopied('Copied. Open a note, hold where the caret is, and tap Paste: it should keep bold, italic, the link and the points.');
    } catch (e) {
      setCopied(`Didn’t work: ${why(e)}`);
    }
  };

  const found = AI_APPS.map((a) => {
    let has = false;
    try {
      has = CelestialText?.appInstalled(a.pkg) ?? false;
    } catch {
      has = false;
    }
    return `${a.name} ${has ? '✓' : '—'}`;
  }).join('   ');

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <T v="title">Try phone features</T>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
          <Icon name="close" size={26} c={color.ink2} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={[s.list, { paddingBottom: insets.bottom + 32 }]}>
        <T v="foot" c={color.ink2}>
          New in this app file and used by notes soon. Try each once; if one says “Didn’t work”, send a report from
          Settings → Problems.
        </T>

        <Part icon="scanner" title="Scan a page" note="Google’s scanner: finds the edges, straightens and cleans the page.">
          <Button label="Scan" kind="secondary" onPress={doScan} />
          <Result text={scan} />
          {scanPage ? <Image source={{ uri: scanPage }} style={s.thumb} resizeMode="contain" /> : null}
        </Part>

        <Part
          icon="text-recognition"
          title="Read words in a picture"
          note="Build 24: English and Hindi words read on the phone; the picture is also shrunk like note photos.">
          <Button label="Pick a picture" kind="secondary" onPress={doWords} />
          <Result text={words} />
        </Part>

        <Part icon="image-outline" title="Photos" note="From the gallery, or straight from the camera.">
          <View style={s.pair}>
            <Button label="Gallery" kind="secondary" onPress={() => doPhoto(false)} style={s.flex} />
            <Button label="Camera" kind="secondary" onPress={() => doPhoto(true)} style={s.flex} />
          </View>
          <Result text={photo} />
          {photoUri ? <Image source={{ uri: photoUri }} style={s.thumb} resizeMode="contain" /> : null}
        </Part>

        <Part icon="file-outline" title="Files and PDFs" note="Pick any file from the phone or Google Drive.">
          <View style={s.pair}>
            <Button label="Pick a file" kind="secondary" onPress={doFile} style={s.flex} />
            <Button label="Open it" kind="secondary" disabled={!picked} onPress={openFile} style={s.flex} />
          </View>
          <Result text={file} />
        </Part>

        <Part
          icon="microphone-outline"
          title="Voice recording"
          note="Keeps recording with the screen off (a notification shows while it records).">
          <View style={s.pair}>
            <Button
              label={recording.isRecording ? `Stop (${Math.round(recording.durationMillis / 1000)} s)` : 'Record'}
              kind={recording.isRecording ? 'primary' : 'secondary'}
              onPress={toggleRecording}
              style={s.flex}
            />
            <Button
              label="Play"
              kind="secondary"
              disabled={!voiceUri || recording.isRecording}
              onPress={() => {
                player.seekTo(0);
                player.play();
              }}
              style={s.flex}
            />
          </View>
          <Result text={voice} />
        </Part>

        <Part
          icon="file-pdf-box"
          title="Scan to PDF"
          note="Pages from the camera or photos; reorder, delete, filter, then name, save, share. Also in the + menu.">
          <Button label="Scan to PDF" kind="secondary" onPress={() => router.push('/pdf')} />
        </Part>

        <Part icon="file-document-outline" title="A note as a PDF" note="Turns text into a PDF and opens the share sheet.">
          <Button label="Make a PDF" kind="secondary" onPress={doPdf} />
          <Result text={pdf} />
        </Part>

        <Part icon="creation-outline" title="AI apps" note="Which ones Celestial can see on this phone.">
          <Result text={found} />
          <Button label="Try Ask AI" kind="secondary" onPress={() => openAskAi('Explain spaced repetition in two lines.')} />
        </Part>

        <Part icon="volume-high" title="Read aloud" note="English, Hinglish and Hindi lines, each in its own voice.">
          <Button
            label="Read a sample"
            kind="secondary"
            onPress={() => readAloud({ noteId: null, start: 0, blocks: SAMPLE_READ.split('\n') })}
          />
        </Part>

        <Part icon="content-paste" title="Paste with formatting" note="Copies formatted words to try Paste in a note.">
          <Button label="Copy a sample" kind="secondary" onPress={doCopy} />
          <Result text={copied} />
        </Part>

        {Platform.OS !== 'android' ? (
          <T v="foot" c={color.ink3}>
            These work only in the Android app.
          </T>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Part({ icon, title, note, children }: { icon: IconName; title: string; note: string; children: ReactNode }) {
  return (
    <View style={s.part}>
      <View style={s.partHead}>
        <Icon name={icon} size={22} c={color.ink} />
        <T v="headline">{title}</T>
      </View>
      <T v="foot" c={color.ink2}>
        {note}
      </T>
      {children}
    </View>
  );
}

function Result({ text }: { text: string }) {
  if (!text) return null;
  return (
    <T v="sub" c={text.startsWith('Didn’t') ? color.red : color.ink}>
      {text}
    </T>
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
  list: { paddingHorizontal: SIDE, gap: 14 },
  part: { gap: 8, padding: 14, borderRadius: 16, backgroundColor: color.fill },
  partHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pair: { flexDirection: 'row', gap: 10 },
  thumb: { width: '100%', height: 180, borderRadius: 10, backgroundColor: color.white },
});
