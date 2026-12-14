# Celestial build plan (agreed 5 Dec 2026)

Android first, for **any Android phone** (Android 7.0 / API 24 and newer, all processor types),
tested on Darshit's Nothing CMF Phone 2 Pro (Android 16). iPhone and web come later.

## Stages

| Stage | What it adds | What Darshit checks on the phone | New APK? |
|---|---|---|---|
| 0. Safety net | Backup and restore, problem log with "Send report", error screen that can still stop a ringing alarm, build/update info in Settings, shipping moved to GitHub | Make a backup; install a GitHub-built APK over the old app (must not ask to uninstall) | 1 test install |
| 1. Alarms finished | Everything in `docs/next-build.md` (wheels, timeline taps, keyboard, ringing screens, ⋯ menu, custom repeat) and the bottom bar: Alarms, Tasks, Notes, Claude | 2–3 days of the real routine, plus a checklist | Yes |
| 2. Two quick tests | Two note editors to type in; voice recording with live Hinglish text (Roman script) | 15 minutes: which editor feels right; is the voice text usable | Own APK, after 1a is proven |
| 3. Notes core | Notes home, folders, Inbox, new note from +, move, pin, delete, Recently deleted, search | Make, find, move and delete notes for a few days | Yes |
| 4. Voice and files | Voice notes (recording + text, live and after), photos, scans, PDFs, thumbnails, Shrink photos | Record a long thought; photograph a bill | Yes |
| 5. Connections | Alarm/reminder from a note and back, links between notes, templates, Journal, WhatsApp option | Bill photo → reminder → open note from reminder → Back | Maybe |
| 6. Sync and login | Notes saved online (Supabase), Google login, ready for tablet/PC | Log in; notes survive a reinstall | Yes |
| 7. Claude | Claude tab with pages made from notes (connector on Supabase); links open notes | Ask for a "last 3 days" page | Maybe |

### Stage 1 in four deliveries

| Part | What | How it arrives |
|---|---|---|
| 1a | Ringing screens (all of `next-build.md` → Ringing screens), pre-alarm snooze, reminder notification opens the editor; keyboard library installed for 1c | APK (native alarm changes) |
| 1b | Wheels, timeline taps, bottom bar (Alarms, Tasks; more tabs once they have content) | Quick update |
| 1c | Keyboard, Enter = next point, Date refresh, custom repeat wheel | Quick update |
| 1d | ⋯ menu (skip, duplicate, delete), swipe left to delete; ringing screens v2 (agreed 6 Dec) | Quick update |

Everything 1b–1d needs natively is already in the 1a APK, so those stay quick updates.
Status 8 Dec: 1a–1c shipped and checked; description editor fixes in quick updates 7–11; 1d and
ringing screens v2 in quick update 12, timeline change in quick update 13, all checked by Darshit.
Stage 2 APK built 8 Dec (see `next-build.md` → Stage 2 tests); it also carries the hanging indent for
wrapped point lines in the description. Darshit picked the web editor; voice is fine in English.

### Stage 3 in three quick updates (agreed 8 Dec; everything native is already in the Stage 2 APK)

| Part | What |
|---|---|
| 3a Write | Notes tab, + card on every page, Notes home, folders, Inbox, new and full note with our own editor page, Format panel, Recently deleted, notes in backups |
| 3b Organise | Swipe to move, hold for a menu, select several, pin (folder / Notes home), favourite tiles, side panel |
| 3c Find | Search (words, word starts) with Folder, Date, Has and Tags filters |

Status 12 Dec: 3a shipped (Update 15) and checked; fixes and editor additions from that check (quotes,
selection menu, folding, tags, quick write, reading bar, deleted-note view) shipped as Update 16. The note editor page is built from
`editor-web/` (`npm --prefix editor-web run build`); its output is committed, CI does not build it.
Update 17 (12 Dec, his 8 points on Update 16): real tabs that remember their place, the quick card on
the real editor, no + inside notes, a floating Share, lists that always refresh, folder colours and
New folder inside folders, and Search the web. Update 18 (12 Dec): colours on one line, quote /
move left-right / table in the bar, the quick note's ⤢ and growth fix, the note's blue + with
reminders and alarms linked to the note, and holding a folder for its options. Update 19: one header
on every tab. The APK of 12 Dec carries the rest of the selection menu (Android's bar hidden, Cut /
Paste with formatting / Select all, Ask AI apps, Read aloud) and Stage 4's native parts (pickers,
scanner, voice recording, PDFs); see `next-build.md`. 3b (organise: swipes, hold menu, select
several, pins, favourite tiles, side panel) followed as a quick update the same day. 13 Dec: his
check of those (text menu icons, Read aloud v2 with highlight and bottom bar, pins in folders above,
panel search and folding, New folder "where", the scanner fixed, Scan to PDF) as one APK. Next: 3c.

Later, not designed yet: home-screen widgets, energy check-ins and zones, revision cards,
Google Calendar, iPhone and web.

Scope set 14 Dec (after build 30): Stage 5 goes ahead (fixes from the build-30 test first, then
link boxes / in-app browser / highlights to notes, then templates and linking), then Tasks of their
own, energy (the existing 4 levels, also on notes), revision of whole notes, export (one zip +
Markdown/PDF), phone home-screen widgets last. Dropped: the 29 energy zones, weekly goals and the
progress dashboard.

Remaining design questions are asked when their stage starts: quick-note panel (Stage 3),
tab name and Journal privacy for Claude (Stage 7).

## Decisions (and the best argument against each)

- **Builds on GitHub, quick updates through Expo.** Expo Free gives 15 Android builds and 60
  workflow minutes a month; GitHub Actions is free for this public repository. *Against:* more
  setup, and the first switch could need a reinstall. *Covered by:* Stage 0 backup; both build
  paths sign with the same template debug key (checked 5 Dec: SHA-256 FA:C6:17:45:…:3B:9C).
- **Alarms before Notes.** Notes needs the bottom bar and Back behaviour from Stage 1, and the
  new pipeline is proven on known code first.
- **Test editors and voice before building Notes on them.** Changing the editor later means
  redoing every note screen. Continuous voice recognition needs Android 13+; older phones get a
  fallback (record, then transcribe).
- **Notes stay on the phone until Stage 6, with backups.** Agreed by Darshit. The notes
  database choice (PowerSync's on-phone database vs expo-sqlite) is settled before Stage 3.

## How each stage runs

1. Build it; check it here (type check, tests, lint, full bundle, browser preview of screens).
2. Push to `main`. GitHub ships it (see below).
3. Darshit gets a short checklist and replies ✓ or what he did / expected / saw (screen recording
   helps). Crashes: Settings → Problems → Send report.
4. Fix and repeat. Small fixes arrive as quick updates, no reinstall.

Safety: while alarm code changes (Stage 1), keep important alarms also in the phone's own Clock
app. Never ship while unsure an alarm still rings.

## Shipping (`.github/workflows/ship.yml`)

- Every push to `main` (except docs) runs: type check, all `tests/*.test.ts`, lint, Android
  bundle, native fingerprint.
- **Fingerprint unchanged** (an APK release `apk-<first 12 of hash>` exists, or the hash is listed
  in `.github/known-apks.txt`, e.g. the APK installed from Expo on 22 Nov) → quick update via
  `eas update --channel preview --environment preview`. The app checks 3 s after launch; Home
  shows "Restart" when ready.
- **Fingerprint changed** → APK built on GitHub with `eas build --local --profile preview`,
  published as a GitHub Release (latest: `https://github.com/darshitpatel445566/celestial/releases/latest`).
- `[apk]` in a commit message forces an APK build.
- Needs the GitHub secret `EXPO_TOKEN` (added by Darshit, never shared in chat).
- Failures print the end of the log as a GitHub error annotation.
- Expo's own workflow (`.eas/workflows/ship-android.yml`) only runs from branch `eas-fallback`.

**What changes the fingerprint (= needs a new APK):** package.json dependencies or `scripts`,
`app.json`, `.gitignore`, assets referenced in app.json (icons, splash, fonts), anything in
`modules/*/android`, config plugins (`plugins/`), and the native patches in `patches/` (applied by
`patch-package` after every install). Plain app code in `src/` does not. Check
before pushing: `npx expo-updates fingerprint:generate --platform android`.

## Build labels

`EXPO_PUBLIC_BUILD_LABEL` is set by CI ("Build N" inside an APK, "Update N" for a quick update)
and shown in Settings → App, with the short fingerprint as "build".
