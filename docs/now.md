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
4. [ ] Stage 4 (build 24 APK + quick updates). Decided 13 Dec: files sit inside the text at the
   caret; voice both Record (audio, screen can be off) and Dictate (live words + recording kept);
   backups become one .zip with notes and files; text recognition of scans if small (ML Kit via
   Play services, a few hundred KB) — English and Hindi; NO video at all (no video thumbnails).
   Defaults stated, not objected: photos shrunk to ~2000 px (Settings switch keeps originals),
   files erased with the note after 30 days, + menu gets Voice note and Photo note, Home gets a
   Notes card (search box, last 3 notes, voice/photo/scan buttons). Unclear: whether he wants
   photo thumbnails in note lists ("Dont need to create thumbnail feature or all") — treat as no,
   and say so. Native for build 24: expo-image-manipulator (shrink), ML Kit text recognition
   (Latin + Devanagari, Play services versions, keep rules!), the note page showing phone files.
