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

1. [~] Build 23 APK: keep rules + `-dontobfuscate`; new Read aloud bar; stop reading on delete.
   Code done and checked (13 Dec): tests, page test9, web walkthrough web21, prebuild shows the rules.
   Push, wait for CI (~25 min), download the APK (`gh api -H "Accept: application/octet-stream"
   repos/darshitpatel445566/celestial/releases/assets/<id>`), confirm `CommonComponentRegistrar`
   has `<init>` and implements `ComponentRegistrar`, then send him the link.
2. [~] Highlights in notes → quick update on build 23. Code done and checked (page test10 all pass);
   push after build 23's release exists (pushing earlier just queues behind it, which is fine).
3. [ ] 3c + Stage 4: write the plan, ask questions, then build.
