# Now: where the work stands (checkpoint)

Updated after every step, so "continue" can pick up from here in a fresh conversation. The newest
agreed plan is at the top; `next-build.md` keeps the full record of what each build contains.

## Agreed 13 Dec (after Darshit checked build 22)

- Scanner: still failing in build 22 (NullPointerException). Cause found in the APK: Android's code
  shrinker (R8, on by default in Expo 58) stripped ML Kit's `CommonComponentRegistrar` of its
  constructor and its `ComponentRegistrar` interface, so ML Kit registered nothing and the scanner's
  logger got a null `SharedPrefManager`. Fix: keep rules (`plugins/withKeepRules.js`) for ML Kit,
  Firebase components and Google's datatransport; `-dontobfuscate` for readable error names.
  Check the built APK with `/tmp/apk22/look.py`-style dex inspection before telling him to install.
- Read aloud bar: ⏯, the note's title (tap → back to that note, scrolled to the sentence; in that
  note, it scrolls back), the speed as one chip (tap → list 0.75× to 2×), ✕. Deleting the note
  being read stops reading.
- Highlights in notes: highlighter in the text menu; yellow first, tap a highlight to switch to
  green, blue, pink or purple, write a note on it (a small note mark after it, tap to read or edit),
  or remove it. As a quick update on build 23.
- Highlights in PDFs: saved inside the PDF file itself; come with Stage 4's in-app PDF viewer.
- Next: 3c (search with filters) and Stage 4 (voice notes, photos, scans, PDFs in notes, PDF viewer
  with highlights) together. Plan and ask his questions first (his rule: plan everything, test the
  plan with a thought experiment, ask doubts, then build in one pass).

## Steps

1. [x] Build 23 APK (release apk-33e9c1dd35a7), checked: in the APK `CommonComponentRegistrar` has
   `<init>` and implements `ComponentRegistrar`; sent to Darshit 13 Dec ~13:50 IST. Waiting for his
   check of Scan (85% sure) and the new Read aloud bar.
   Push, wait for CI (~25 min), download the APK (`gh api -H "Accept: application/octet-stream"
   repos/darshitpatel445566/celestial/releases/assets/<id>`), confirm `CommonComponentRegistrar`
   has `<init>` and implements `ComponentRegistrar`, then send him the link.
2. [x] Highlights in notes: pushed (40797c7), publishing as a quick update on build 23.
3. [x] 3c Search (quick update), pushed 13 Dec: search box at the top of Notes home and the side panel's
   "Search with filters" open a Search screen (`(tabs)/notes/search`): results as you type; chips
   Folder (with subfolders), Date edited (today / 7 / 30 days / this year / pick dates), Has
   (checklist, link, highlight, table, reminder or alarm; photo, PDF, voice later), Tags (all of
   them); sort best match / newest; bold matched words in a snippet; recent searches. Searches
   titles, text, tags and highlight notes (FTS `extra` column, database version 3). Find in note
   (⋯) with next/previous; opening a note from Search opens Find with the query.
4. [ ] Stage 4. Decided 13 Dec: files sit inside the text at the caret; voice both Record (audio,
   screen can be off) and Dictate (live words + recording kept); backups become one .zip with notes
   and files; text recognition (English + Hindi, Play-services models, ~260 KB each); NO video at
   all; no thumbnails in note lists (his "Dont need to create thumbnail feature"). Home-screen
   widgets stay in the later Widgets stage (build-plan); the + menu gets Voice note and Photo note.
   a. [~] Build 24 APK = native parts only: `modules/celestial-ocr` (ML Kit text recognition, Latin +
      Devanagari, unbundled) and `expo-image-manipulator` (shrink photos), plus a lab test
      "Read words in a picture". Pushed 13 Dec ~17:15 IST; verify in the APK that
      `com.google.mlkit.vision.text` classes and `TextRegistrar`-like registrars keep <init>.
   b. [ ] Attachments core (quick updates on build 24):
      - notes.db version 4: table `attachments(id, note_id, kind photo|pdf|file|voice, name, mime,
        size, width, height, duration, pages, text, created_at)`; files in
        `Paths.document/notes-files/<id>.<ext>` (+ `<id>.view.jpg` 1200 px for photos).
      - Editor page: an `attachment` block node (atom) `<div data-att data-kind data-name ...>`;
        photos show from data URLs the app sends (`cel-att-need` → `{cmd:'attData'}`), cards for
        PDF/file/voice; tap → `cel-att-open` (photo viewer, PDF → phone app until 4c, voice plays
        inline with progress `{cmd:'attPlayback'}`).
      - Note's + menu: Photo (take / choose one, crop / choose several, no crop), Scan (one PDF card,
        words read for search), File or PDF, Voice note (Record), Dictate (live words at the caret,
        recording kept, English (India) or Hindi in Roman letters).
      - Picture viewer (`/photo`): swipe, pinch zoom, share, remove from the note.
      - Search: Has photo / PDF / voice / file; file names and read words in `extra`.
      - Files are removed when a note is erased for good, and when leaving a note that no longer
        uses them (undo keeps working until then).
      - Backups: one .zip (backup JSON + files) via the share sheet; restore takes .zip or old text.
      - + menu (capture panel): Voice note, Photo note. Scan to PDF page: "Add to a new note".
   c. [ ] PDF viewer in Celestial (pdf.js in a WebView) with highlights saved inside the PDF
      (pdf-lib Highlight annotations with colour and note); scanned PDFs get their read words as an
      invisible text layer so they can be selected, highlighted and searched in any app.
