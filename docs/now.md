# Now: where the work stands (checkpoint)

Updated after every step, so "continue" can pick up from here in a fresh conversation. The newest
agreed plan is at the top; `next-build.md` keeps the full record of what each build contains.

## 20 Dec 18:40: two space bars, notes counts, 15-day backups (quick update + server). Status: SHIPPED (ship 50628780954, connector 50628780955).
His asks (18:30): a bar per allowance; why 13 MB with most notes deleted; erased in Recently deleted → gone
from the server?; is there separate space for backups; keep 15 days and a place in Settings to restore them.
- Server: erasing for good deletes the note from the server at once; its files move to celestial.erased_files
  and stay in storage 15 days (KEEP_DAYS) so an old backup can bring them back, then the next sync removes
  them. /file-urls also looks there. /usage: notes {live, deleted}, backups {bytes, count}, keepDays.
  Backups: newest 15 kept (same 1 GB file space, text only).
- Settings → Claude: "Files space" bar (files + backups' size), "Notes space" bar (database: N notes, M in
  Recently deleted; ~10 MB is Postgres' own setup), "Daily backups" row → See backups → /restore?server=1
  (lists them at once). notesPg 63.

## 20 Dec 18:00: uploads fixed (quick update). He saw "No connection for uploading files" with internet on,
and Server space 0 MB / "1 file" (that was the self-test backup JSON in the same bucket). Fix: uploads now use
expo-file-system File.upload (PUT, BINARY_CONTENT, native streaming; errors logged to Problems) instead of
React Native's FormData; usage counts only `files/` objects (space still counts everything). notesPg 58.

## 20 Dec 17:50: backup round (quick update) — revision + browser in backups, daily server backup. Status: SHIPPED (ship 50623450890, connector 50623450886 with backup self-test).
His choice (17:34): gaps + daily server backup; the .zip export stays (Settings → Back up) and now holds it all.
- Backups (.zip / backup.json): notes.revisions [{id, revise, next}], notes.plans (revision_plans rows),
  revisionTimes, browser (the browser store minus functions; restore merges bookmarks/history by url,
  replaces the rest). parseBackup/normalizeNotes validate; importAll writes plans (one default) + schedules.
- Server: POST /backup (raw backup text → files bucket backups/<ISO>.json, newest 14 kept; ?selftest=1 →
  backups/selftest.json, never listed), GET /backups, GET /backup?name=, POST /file-urls {ids} → signed links.
- Phone: serverCopy backs up once a day after a copy (backedUpAt; Settings → Claude line); Restore →
  "From your server" lists them; picking one restores like a file, then fetchServerFiles downloads every
  attachment missing on the phone. tests: backup 16; all green.
NEXT (his order): one APK with the notification items (revision rows Done/Skip/Snooze, Dismiss/Done,
pre-alarm Mark done, ring screen linked items, tab pictures); WhatsApp; widgets last.

## 20 Dec 14:20: photo reading fixes (quick update) + Claude's view_photo. Status: SHIPPED (ship run 50603519387; connector run 50603519358, live check got an image back).
His answers (14:10): keep the capture as it is (switch to Celestial and back: "its working is more important");
do the photo fixes; NEXT USAGE WINDOW: backup (Settings → backup carrying revision plans etc., see below).
- Phone (files.ts, pdf/pageWords.ts): read lines in place (layoutLines: rows top→bottom, side by side
  left→right joined " · ", so a chat's time stays with its message); the Hindi reader adds only its Hindi
  words (hindiOnly: no English read twice); a photo bigger than 2000 px is read from its full-size original
  (`<id>.orig`, deleted once read); photos read before are read once more (appStorage
  notes.photosReadAgain.56; a photo whose file is missing keeps its words).
- Server: tool view_photo {id} → the photo itself (MCP image content, from storage; ≤4 MB; photos only);
  read_notes marks stored photos "(view_photo shows the picture)"; instructions mention it. Self-test
  uploads a tiny JPEG and checks view_photo returns an image. tests: pageWords 5, connector updated.
Known limits told to him: old photos are re-read from the 2000 px copy (originals weren't kept); two-column
pages read across both columns now.

## 20 Dec 12:40 (his clock): APK round 1 = capture from any app. Status: APK BUILT + published (run 50593527689; emulator start check passed). Waiting for his test.
His OK (12:09): the capture design ("everything's great") + "the keyboard should open automatically";
build the APK now, limited usage left: capture first; revision notification rows + older APK items NEXT round.
- modules/celestial-assist (native): AssistService (VoiceInteractionService, res/xml/celestial_assist.xml,
  supportsAssist), AssistSessionService → AssistSession (waits ≤1.5 s for AssistContent link: webUri →
  intent data → clipData → structuredData url; and the screenshot → cache/capture/shot-*.jpg; keeps
  them in SharedPreferences "celestial_assist" → startAssistantActivity(CaptureActivity), a trampoline
  that brings MainActivity forward), AssistRecognition (stand-in speech service: errors at once),
  module: take() (once, ≤2 min old), isAssistant(), speechService() (remembers the phone's speech
  service before; else Google tts / googlequicksearchbox / as), goBack() (moveTaskToBack), event 'capture'.
  Keep rule added (plugins/withKeepRules.js). Fingerprint 4836ffffe82b.
- JS: src/notes/captureIn.ts (receive → link box into the notes draft, page title via previewFor, card
  opens; captureExtras = Keep screenshot photo; leaveCapture = ToastAndroid "Saved in X" + goBack, also
  on close; speechOptions() for DictateBar/makeText while Celestial is the assistant). QuickNote: screen
  shot behind the dim, row "No link from Instagram · Paste link" (clipboard) + "Keep screenshot" toggle,
  focus again at 450 ms and on AppState active; chip sheet "Save this in" now has tabs A folder / A note
  (FolderSheet onPickNote; sendInto appends via appendToNote, moves voice notes). Settings → "Capture
  from any app" (CaptureSettings: Set up → android.settings.VOICE_INPUT_SETTINGS).
NEXT: watch the APK run; then tell him how to set it up and test (Chrome, YouTube, Instagram).
13:05 he: "App not update as package appears to be invalid". Checked: build 61 zip whole, same signing cert as
38 (v2 fac61745…), versionCode 1, arsc fine. Install check workflow (.github/workflows/install-check.yml,
by hand) on an Android 16 emulator: build 38 then 61 over it → Success (run 50597474892). So: his download.
Asked him to delete and download again (~121 MB), never uninstall. Note: an APK update may clear the
assistant choice (he re-picks Celestial in Settings → Capture from any app).

## 20 Dec 14:10: Update 55 — PDFs from elsewhere are read for search and Claude. Status: SHIPPED (run 50590656640, quick update; connector run 50590656614 passed).
Before: only scans made in the app and photos were read; a PDF added from the phone/Drive had no words.
- The viewer page runs hidden (src/notes/pdf/pdfReader.tsx, PdfReaderHost in the root layout; command
  'words' in pdf-web/src/viewer.ts): each page's own words (PDF.js), and a JPEG (2000 px long side) of
  each page that is a scan: fewer than 20 letters, or under 400 letters with a picture of 300k+ pixels
  (a scanned page with a "digitally signed" line). At most 100 pictures and 1M characters a PDF; over
  50 MB isn't read. A password PDF → failed ("This PDF has a password." in Problems).
- files.ts: PDFs added → 'waiting'; old ones at '' are read too (start-up pass). Own words wait in
  `<id>.own.json` while pictured pages are OCR'd like a scan's; joinPages (pdf/pageWords.ts) merges
  (a read picture wins, else the page's own words). A PDF from elsewhere is NOT changed (no words
  written into it: it may be signed). "Read its words again" now works for any PDF (no pictures
  needed: it is read afresh). Pages count saved (card shows "12 pages").
- Server copy: words capped at 400,000 characters a note/file (Postgres can't index ~1 MB+ of words a
  row: a 1.5M-character ledger failed in a test), NULs dropped; a note's `extra` (its files' words) no
  longer sent in info (files carry them).
- Tests: tests/page/test55.py (Chrome: 16), pageWords 3, serverCopy 37, notesPg 58 ×2; all green; export OK.
NEXT: tell him 54 + 55 (what to check: Settings → Claude bar; a PDF added → "Search finds its words";
Claude finds a note by a PDF's or photo's words). Capture canvas waiting for his OK → APK round.

## 20 Dec 13:00: Update 54 — files and their words on the server (his 11:20 answers). Status: SHIPPED (run 50589194905; connector self-test with a real upload passed, run 50589194956).
His answers (11:20): photos go up as the compressed copy the app already keeps (one copy); a bar showing
how full the server is, "and out of how much"; uploads on mobile data are fine (Wi-Fi switch optional, skipped:
no expo-network, would need native). Capture canvas redone as the SAME quick note card (his 11:20: "use the
same thing that we already have, just add ... keep the screenshot ... a simple toggle"): CaptureLayer.dc.html
= dim + the app's card + "📁 Inbox ▾" chip (sheet "Save this in": A folder / A note) + "Keep screenshot" chip +
link box + the EditorBar icons + ↑; CaptureSaveTo shows the sheet. NOT YET SHOWN TO HIM — tell him, get OK.
Built (JS + server, no APK):
- Server: celestial.files table (path, uploaded_at, search over name + words); /sync takes files (partial list) +
  files_removed (their stored copies deleted); erasing a note for good also erases its files; find_notes matches
  a note by its files' words; read_notes lists each file + its words (12,000 characters a file at most).
  Routes: POST /upload-url {id} (signed address, 2 h; 413 over 50 MB), POST /uploaded, GET /missing (≤200),
  GET /usage (all buckets' bytes vs FILES_LIMIT_BYTES or 1 GiB; notes DB vs DB_LIMIT_BYTES or 500 MiB).
  A changed size clears uploaded_at (goes up again).
- Phone (src/sync/serverCopy.ts): files rows sent like notes (fileStamp; 60 a request), then the bytes: GET
  /missing → upload-url → PUT multipart (the file from its place, nothing in memory) → /uploaded; 200 at a time
  until done; a file that won't go up is logged and skipped ("N files didn't upload"), never blocks the rest;
  re-checked every 30 min or when files change. Usage refreshed every 15 min and when Settings opens.
- Settings → Claude: under "Notes on your server", "Server space  45 MB of 1 GB" + bar (yellow, red over 80%)
  + "N files (photos, PDFs, voice notes) · the notes themselves take X of 500 MB"; "Uploading files… 3 of 12".
- connector.yml self-test now also: a file row → /missing → upload-url → curl PUT → /uploaded → /usage →
  find_notes by the file's words → read_notes shows it → erased.
- Tests: serverCopy 34, notesPg 58 (both local DBs), connector 11, all others green; tsc + eslint clean.
NEXT: Update 55 = read imported PDFs (today only scans and photos are OCR'd): PDF.js text layer in a hidden
viewer-page host; no text layer → render pages → readState 'waiting' → the OCR loop. Then the APK round.

## 20 Dec 12:10: capture UI on the canvas, waiting for his OK; then files + the APK round
Update 53 SHIPPED (run 50586666809, quick update). He OK'd the power-button long-press (10:58).
Canvas row "Capture from any app: hold the power button" (page v2, y 13888): CaptureLayer.dc.html (scene
prop video|web|reel|iphone; card: link block "From the video you were watching" / dashed "Instagram didn't
share a link" + Paste link, mic, checklist, @, #, folder chip, Keep the words on screen (reel), Keep the
screenshot (off), Cancel / Save → "Saved to Inbox. Back where you were."), CaptureWeb/Reel/Iphone (imports),
CaptureSetup.dc.html (Settings: 1 digital assistant app, 2 Use text from screen + Use screenshot, 3 power
button long-press → assistant, 4 Essential Key later).
APK round plan: celestial-assist module (VoiceInteractionService + session + RecognitionService stub;
AssistContent web URI, AssistStructure text, screenshot → cache → celestial://capture → CaptureHost card;
Save → note; move task back); revision notification rows (tap → that note, Done/Skip, Snooze to the next
time); older items (Dismiss/Done buttons, pre-alarm Mark done, ring screen linked items, tab pictures).
iPhone later: App Intent "Capture in Celestial" + Shortcut for the Action button / Back Tap.
Files + read text (asked 10:58; JS + server, no APK): read imported PDFs (PDF.js text layer in the hidden
tools page; OCR rendered pages when there is none); attachments rows + text → server table; read_notes and
find_notes include file text; files → Supabase Storage via signed upload URLs. Free plan: 1 GB storage,
50 MB per file. ASKED HIM: originals or phone-size photos; Wi-Fi only?

## 20 Dec 11:40: Update 53 — Revision by date (his OK 10:58: "it's perfect"). Status: SHIPPED.
Built as designed: revision.ts revisionDates/rowDates/gapsParts/stepLabel/previewDates/dayStrip (Revise gets
start + history {day, how, due}); RevisionDates.tsx (DateRow, DateList); revision page rewritten (strip,
date sections, rows: name → note, days → ReviseSheet); ReviseSheet status = plan box + DateList + Done/Skip;
plan editor preview in dates. tests revision 63. Not built: the Done/Skip bar in a due note (he didn't say).
NEXT (his 10:58 message): the capture UI on the canvas (Android power-button long-press + iPhone), then the
APK round plan; files: photos/PDFs + their read text to the server (imported PDFs are never read today —
only scans and photos are OCR'd; and no attachment text or files reach the server yet).

## 20 Dec 10:55: waiting on his OK for the date-first Revision design (nothing built yet)
Update 52 works (his words, 19 Dec 18:02). He asked for the Revision page to be about dates, not the plan's
name, and for a design before building. On the canvas (page v2, row "Revision, by date", y 12524):
Revision.dc.html (two-week strip with dots, red = late, tap a day to filter; sections by date; each note
shows its own revision days ✓ / – / ringed next / later ones, and its gaps as numbers "7 · 12 · 18"; name →
note, dates → all its dates) and RevisionNote.dc.html (every revision in order with "+12 days" between,
Done/Skip on the current one, plan + Change at the top). Building it needs Revise.history (each Done/Skip
day) and the plan editor's preview as dates. Offered: a Done/Skip bar at the bottom of a due note.
Capture layer (APK round), his question: links come automatically where the app shares them with the
assistant (AssistContent web URI): Chrome and YouTube very likely, Instagram reels likely not (screen text +
screenshot; link via Share → Copy link, read from the clipboard, or Share → Celestial which works today).
Still open from him: replacing Gemini on the power-button long-press; power button until the Essential Key
can be remapped.

## 19 Dec 18:30: Update 52 — revision in the app (+ Claude's revision_due). Status: PUSHED, checking both runs.
His answers (17:19): ONE notification per reminder time listing every due note; tapping a note in it should
open that note (needs the APK: for now a tap opens the note when one is due, else the Revision page). No
ready-made plans: he makes his own and marks one default. Unanswered → my defaults: Skip counts from the day
skipped; deleting a plan leaves its notes on their own copy; the first revision counts from the day it's set.
1. src/notes/revision.ts (pure): Schedule {gaps, after stop|double|every, every}, Plan, Revise {plan|own,
   step, from, done, skipped, last}; gapAt/dueOf/advance/describe/previewText/parseGaps/standingOf/dueLabel;
   reminderSlots(notes, times, now, ahead, carry). tests/revision.test.ts 44.
2. DB v11 (sql.ts): notes.revise (JSON), notes.revise_next (day), revision_plans. src/notes/revisionDb.ts:
   listPlans/savePlan (moves its notes)/deletePlan (notes keep own)/setRevise/markRevision/listRevising/
   dueNotes/revisionCounts. Revision is not an edit (updated_at stays). tests/revisionDb.test.ts 24.
3. Reminders (src/notes/revisionReminders.ts): alarmId 'revision', style notify, blue; one per time
   (DEFAULT_TIMES 7/10/13/16/20 h, changeable: appStorage revision.times) on days with due notes; 60 days
   ahead, late ones carried 7 days; engine.setExtraTriggers adds them to syncSchedule (never on Alarms).
   Snooze = native "Snooze N min" with N = minutes to the next time (counts from the press: can come back
   a little after the next reminder; the APK fixes). Tap: +native-intent → revisionTapPath (one due → note).
   Done/Skip/plan changes in the app → clearShownRevision (dismiss + cancel snooze).
4. UI: (tabs)/notes/revision.tsx (Late / Today / Coming up / Finished; Done, Skip; hold → menu; Plans and
   Reminder times chips). RevisionSheets.tsx: PlansSheet, ReviseSheet (note ⋯ → Revise…), TimesSheet.
   Notes home row "Revision · N due" (count = under revision), side panel line.
5. Server: notes carry revise (+ plan_name, text, next_label) and revise_next; plans list; tz → celestial.meta.
   MCP revision_due {days}; read_notes shows a revision line. tests: connector 11, serverCopy 28,
   notesPg 40 (both locales).
Not yet: backup carrying plans and schedules (backup stage); + menu button and Home widget (proposed).
APK round adds: tap one note inside the revision notification + Done / Skip / proper Snooze per note;
the capture layer (Celestial as digital assistant: power long-press → screenshot + quick-note card).

## 19 Dec 16:50: Update 51 — SHIPPED (quick update, ca725c9, run 50480733549). Notes on the server, Claude reads them.
Connector run 50480733539: deployed; self-test note saved (notes 1), found and read through MCP, erased
(notes 0). Claude's connector shows the new tools (list_folders, find_notes, read_notes); the server is
empty until his phone has Update 51 (open Celestial twice) and copies. Next: his check, then revision.
His plan (16:12–16:26): revision works on whole notes, no flip cards, no revision screens for Claude;
Claude finds its own way through notes (folders, links, connections, what is context). Everything is
kept on the server; a note goes from it only when erased from Recently deleted. Order: server now →
revision in the app → backup (photos, PDFs, voice files too) → WhatsApp + APK round → later full sync
and login → iPhone, PC.
1. Server (supabase/functions/celestial): notes.ts — schema `celestial` (folders, notes with Markdown
   and a generated search column, items, tasks, revision_plans), made on first use (ensureSchema),
   closed to anon/authenticated; applySync in one transaction (sent lists replace, notes upsert,
   `removed` deleted); makeNoteStore (folders / find / read). sync.ts parseSync checks every field.
   index.ts: POST /sync; Postgres through SUPABASE_DB_URL (npm:postgres, prepare:false); a 500 now
   carries `detail` (only key holders see it). mcp.ts: list_folders, find_notes, read_notes (links to
   and from, alarms and reminders, tasks).
2. Phone: notes/markdown.ts (htmlToMarkdown); sync/copyRows.ts (pure: toNote, toFolder, webLinks,
   stampOf); sync/serverCopy.ts (copies what changed: batches of 40 notes / 1.5M characters, progress
   kept per batch, tombstones → removed, folders/items/tasks when their hash changes, HTML over 3.9M
   characters goes as words only + a problem log). Started in _layout: 6 s after start, 10 s after
   changes (notes/store onNotesChanged, store items/tasks), 3 s after coming back, at once when leaving.
   Settings → Claude: "Notes on your server" line + Copy now.
3. Checks: connector 9, markdown 21, serverCopy 20 (+ all others); tests/server/notesPg.ts 31 on a local
   Postgres in C and C.UTF-8 (not in CI: needs PG_URL and the postgres package); connector.yml now
   posts a self-test note, finds and reads it through MCP, then erases it.
Gotchas: postgres.js wants raw values for ::jsonb (a JSON string becomes a jsonb string); \p{M} keeps
Hindi vowel signs; a C-locale database does not split Devanagari words, so find falls back to ILIKE.

### Next: revision in the app (agreed 16:26)
- Saved plans, a few ready-made, editable and deletable; a change reaches every note on the plan:
  N times every N days, or custom gaps (7, 14, 18…) then stop / keep doubling / every N days.
- Per note: pick a plan or set a custom one. Notes migration v9 (revise columns).
- Revision page (Notes side panel): Late / Today / Later; note, folder, a little content, its plan,
  the next date.
- Due-day reminders at 7, 10, 13, 16, 20 h (changeable), never on the Alarms screen. Snooze = quiet
  till the next slot (after 20 h → 7 h next day); Done = the next date counts from that day; Skip =
  this one does not happen, on to the next step. Not done → Late, and it keeps reminding.
- Buttons on the notification itself: next APK; till then a tap opens the Revision page.
- Server: plans and revise fields copied; a revision-due tool for Claude. Plus a + menu button and a
  Home widget design (his rule).

## 19 Dec 15:50: Update 50 — SHIPPED (quick update, 8e3258d, run 50475244366). Reading distances are finger distances.
pageScript rd: down 40 / up 150 are screen points: CSS px × visualViewport.scale (a zoomed-out desktop
site, scale ≈ 0.4, needs 375 of its px up). Headless Chrome: desktop page 5/5, mobile 11/11, find 9/9.

## 19 Dec 15:45: Update 49 — SHIPPED (quick update, 3e1e37e, run 50474722705). The bars while reading (his check of 48, 15:26).
He: the bars hid fine but popped back when he stopped scrolling, and swapped with no animation.
Wants: scroll down → a small animation into the site link; stay hidden after stopping; only a good
scroll up (not a little one) or a tap on the link brings everything back.
1. Cause: the app read the WebView's scroll position; the page shifting when it grew (bars gone) or
   its own scripts read as "scrolled up". Now pageScript decides (rd): only the finger and its fling
   count (touchstart…touchend + 160 ms per fling step), a resize quiets it 400 ms; down 40 CSS px in
   one stretch → `web-reading` on; up 150 in one gesture (reset on each touch) or the page's top → off.
   Tested in headless Chrome 11/11 (find still 9/9).
2. BrowserRow PageBar (replaces PageRow + ReadingChip): one shape that narrows, lowers and turns grey
   into the link (‹ and tabs fade and sink), BAR_SLIDE 240 ms inOut, the same as BottomBar's slide.
3. WebTabPage: no onScroll; `roomy` gives the page its room back only after the bars are in place.

## 19 Dec 15:05: Update 48 — SHIPPED (quick update, ab24384, run 50471083230). Browser, the Safari way; he approved the canvas (14:40 "build this").
Canvas "Celestial Notes wireframe", page v2, row "Browser, the Safari way" (y 11080).
1. Browser tab ((tabs)/browser.tsx) = StartPage or WebTabPage of `browserPage` (store, persisted;
   setBrowserPage shows a tab). The page stays mounted on other tabs. ‹/Back on a tab's first page
   or a re-tap of Browser (TabBar) → start page. Pages from notes etc. still push /browse (same
   WebTabPage, inTab=false, ‹ → router.back(); menu Close → back, `leaving` stops a fallback load).
2. BrowserRow.tsx: StartRow [address · tabs] and PageRow [‹ · pill ⋯/lock site/⟳ · tabs], floating
   ROW_GAP above the tab bar; swipe the pill = neighbourTab (opening order). ReadingChip.
3. Reading (onScroll, TURN 40, quiet 450 ms after a change): row → chip; in the Browser tab
   useUi.barHidden slides BottomBar away (TabBar: only on the browser route; blur/unmount reset).
   The WebView stops above the controls (and above the keyboard: useKeyboardOverlap), full when reading.
4. ⋯ menu: Forward/Bookmark/Save to note/Share on top (SavePageSheet part), then Highlights,
   Find on this page (pageScript `find` + CSS highlights, FindBar reused), Copy link, Open in
   phone's browser, Close this tab (Undo).
5. AddressTyping (full-screen, suggestions from lists.suggestionsFor): start page, the site name on
   a page (loads in the same tab), and + in the tabs view. TabSwitcher: Search tabs, tinted cards
   (siteTint), yellow edge on the current one, bottom + / group / Done; groups sheet adds New group
   with these N tabs (addGroupWith) and Close all.
6. ReadAloud's bar sits above the tab bar on Claude and Browser too.
Checks: tsc, eslint, all unit tests (new browserLists 16), find 9/9 in headless Chrome, Android
export. Not checkable here: swipe feel, reading toggle, keyboard spacing on his phone.
Next: his check of 48; then the APK round (Dismiss, pre-alarm Mark done, WhatsApp, ring screen
linked items, tab pictures) or revision/energy/export (asked, unanswered).

## 19 Dec 14:40: Update 47 — SHIPPED (quick update). Plan (his msg 13:53):
1. Tasks cards: in_tasks tri-state (1 shown, 0 default, -1 taken off): listTaskNotes = in_tasks=1 OR
   (folder tasks AND in_tasks<>-1); setInTasks(false) → -1; NoteRow.inTasks = effective; note.tsx
   onTasks = inTasks (Tasks-folder notes can be taken off too). Cards with checklist all done hidden.
2. Notes pill mic: quick.show(folder, from, {record:true}) → recordSoon → card skips focus, att.start.
3. Browser tabs + groups (Safari): store v2 {groups:[{id,name,tabs:[{id,url,title,at}],current}],
   active}; MAX 400/group; openBrowser → openTab → /browse?tab=; browse = container + TabPage(key=tab)
   (only current tab live); TabSwitcher (grid, ×, +, groups sheet, hold → move/close); Browser tab
   header tabs button (/browse?view=tabs).
4. ring.tsx: Mark done also on pre-alarms (canMarkDone || isPre).
APK round (later): notification Dismiss; pre-alarm notification Mark done; WhatsApp; ring screen links.
Built: sql onTasks()/setInTasks(-1)/listTaskNotes; TasksPage hides all-done cards; ring.tsx canMarkDone
|| pre; quick.ts recordSoon + QuickPill mic; browser/store.ts v2 (groups/active/openTab…, MAX_TABS 400),
browser/TabSwitcher.tsx (TabsCount, grid, groups sheet, hold → move/close, + new tab, Close all + Undo),
browse.tsx = container (shown tab = tab param, else group's current) + TabPage(key=tab).

## 19 Dec 11:45: Update 46 — SHIPPED (quick update). Plan (his answers 11:03):
1. Task box (TaskBar.tsx): Today chip on by default (tap off = no day; reset to Today after add);
   text wraps (multiline, submitBehavior submit, max ~6 lines); one back closes keyboard + box
   (keyboardDidHide → close unless we hid it: calendar, note picker); "Time" chip → two chips Alarm /
   Reminder (select, Enter saves and opens the editor AFTER the sheet closes — nav from an open Modal
   seemed to do nothing; empty text → toast "Write the task first").
2. EditorBar (shared: note, quick card, quick card on Tasks): Move left/right → ONE button + small
   popup (Move left / Move right; table: Previous / Next cell); freed slot = mic (onRecord). Full note:
   att.start('record'). No dictation button (he dropped it).
3. Quick card voice: reserved note id in QuickDraft.noteId; useNoteAttachments in the card; Send/⤢
   create the note with that id; Undo moves attachments to a fresh id first; sweepFiles keeps
   attachments of quick drafts' ids.
4. Tasks page mic (TaskBar): RecordSheet → transcribe automatically (savedLang) → a task (Today) with
   the words, toast + Undo; recording deleted. Fails → kept as a voice note in a new Tasks note.
5. Alarm editor: "Add to Tasks" beside Link (on Save: new task, alarm = its time; "✓ In Tasks" tap →
   take off). Repeating timed task: tick = done for that day only (comes back next ring).
Built: TaskBar.tsx (hold ref + keyboardDidHide; goAfterClose 320 ms), EditorBar Move row + onRecord,
QuickNote useNoteAttachments(noteId) + quick.draftNoteIds + sql.moveAttachments, makeText.wordsFrom
(split out of makeText), src/tasks/voiceTask.ts (VOICE_TASK job; fallback note "Voice task" in Tasks),
edit.tsx toTasks, tick rules in TasksPage.tickQuick + tasks/tick.ts. Page (editor-web) unchanged.
NOT verifiable here: the "nothing happens" on Alarm/Reminder — fixed two likely causes (empty text gave
no feedback; opening the editor while the box's window was still closing). Ask him to confirm.

## 19 Dec 10:40: Update 45 — SHIPPED (quick update). Plan as agreed 21:43:
His answers: paragraph stays normal text (small Task mark at its end); ring screen shows linked things
LATER with the WhatsApp APK round; don't change what exists (checklist "Show in Tasks" pill stays);
alarm editor: ONE "Link" button → sheet with Notes | Tasks (like the note's Link sheet), one "Linked" part.
1. Link sheet Alarms/Reminders: active only (schedule.listEntries group != 'off').
2. Note + menu row "Task" → TaskFromSheet: This paragraph (caret's paragraph or selected words) /
   This whole note / A task from Tasks (task card). Text menu: "Add to Tasks" (selected words).
   Paragraph/whole-note → TaskComposer prefilled (initial {text, noteId}, onAdded → markTask pos).
3. Page: global attr data-task on paragraph/heading (keepOnSplit false) + mark widget at its end
   (☐ Task / ✓ Done; tap → cel-task-mark → CardMenu task rows: done/not done, open, remove mark);
   linkCard kind 'task' (data-task-link; box ticks → cel-task-tick). cardData gets tasks (CardTask).
   Chip row skips tasks anchored in the doc. goTo {task}.
4. Item.taskIds (alarm editor "Linked": notes + tasks, one Link button, tabs note|task). Tasks page
   row: linked alarms line + note opens at its paragraph (param task).
5. src/tasks/tick.ts tickTask(id, done) (+ its time item's day, Undo).
Built: editor-web/src/taskMark.ts (attr + mark plugin + taskFrom/markTask/unmarkTask/tasksHere),
src/tasks/TaskFromSheet.tsx, CardMenu task rows (Mark done/not done, Open, remove card / take mark off),
LinkNoteSheet `tabs` + Tasks tab (taskWhen line) + alarms via listEntries; edit.tsx "Linked" + one Link.
Tests: test45 31/31, test44 36/36, test39 22/22, test36 76/76; unit: links 9, cards 3, backup 15.
Next (his week plan): revision, energy, export; WhatsApp + ring screen showing linked things = APK round.

## 18 Dec ~20:30: Update 44 — linking (round 2, approved plan)
Cards in a note's text (editor-web/src/linkCard.ts, node `linkCard`, atom block):
`<div data-link-card="note" data-note-link="ID" data-label>` (Linked from + chip names find it;
linkContext skips cards) or `data-link-card="alarm|reminder" data-item-link="ID"`. Page asks
`cel-card-need {notes, items}` (shared.ts answers: sql noteCards + cards.ts itemCards; note.tsx
refreshLinks also sends `cardData`). Note card = Tasks-page card look (tint colour, 3 open tasks to
tick → `cel-card-tick` → tickNoteTask + Undo toast; not while that note is open behind), + N more /
preview / All done. Alarm card: time, "Name · Daily|day|Off", yellow/blue edge. Tap → open
(openNoteLink / /edit fromNote); ⋯ → CardMenu (Open, Show as link, Remove). Chip bar has Card (whole
note chips). + menu row "Link" → LinkNoteSheet tabs Notes|Alarms|Reminders, "Add it as Link|Card"
(appStorage notes.linkAs); mode 'pick' = plain note picker (exclude, onUnlink).
Other side: Item.noteIds (editor "Linked notes": NoteTaskCard (extracted from TasksPage) for noteIds +
notes holding its card (notesWithItemCard); × unlinks on Save (stripItemCards/unlinkItemCards); notes
open behind = locked). Note's chip row (cards.ts linkedToNote): items with noteId or noteIds, and
QuickTask.noteId tasks (tap → TaskComposer over the note). Task box: Note chip (link/unlink), reset
after add; Tasks row shows "📄 note" (tap opens). Backups keep noteIds / task noteId.
Tests: test44 36/36, cards.test 2, links +3, backup +1 (run ALL: for f in tests/*.test.ts — npm test
runs only schedule).

## 18 Dec 19:40: Update 43 — his check of 42 (approved read-back, "More" with no number)
Tasks page: buckets overdue/today/tomorrow (whole) · week (first 4 rows, then "More"/"Less") ·
month + later (>31 days, new) folded, the heading itself is the toggle (chevron), no fold row. Week/
month/later rows sorted day → time → order, each shows its day (quick task: fmtDate under the words;
timed rows: the label). No-day tasks still after Tomorrow. Composer: after Enter, day/calendar/time
reset. Quick card: one draft per space (quick.ts QuickSpace 'notes'|'tasks', keys notes.quickDraft and
notes.quickDraft.tasks; show() from the other space → session+1 = fresh card with that draft; pill
previews per space). Note page: on Tasks → one "✓ In Tasks" under the title (after the folder chip),
whatever the note holds; not on Tasks → "Show in Tasks" above checklists; ⋯ menu Show in Tasks / Take
off Tasks (not in Templates/Tasks folders). test39 22/22.
Next: Update 44 = linking (round 2) — + → Link (note/alarm/reminder, live note card, alarm card with
time), "Linked notes" in the alarm/reminder editor, a task links a note from its box; both sides show.

## 18 Dec 19:16: Update 42 — his design fixes (he confirmed my read-back + 7 colours and a wheel)
Alarms: cards 4 px apart, time T title 25/30 semibold (was big 36 light), padding 9, gap 2, PartIcon 18
(aim: ~6 cards a screen). Tasks: section headings subMedium + semibold, no counts (fold row: names
only); task note cards tinted (tint(c, 0.14), border 0.3) by notes.task_color (migration v10, backups),
'' = CARD_SWATCHES[hash(id)%7]; hold a card → Sheet: ColorPicker (swatches prop = CARD_SWATCHES, wheel
after) + "Take it off Tasks". Composer: keyboard via onShow setTimeout 60 (autoFocus can't in a Modal),
chips ABOVE the typing line, send = quick card's (44, yellow, arrow-up ink). Task notes: template
{caret:'title'} (templates.ts applyTemplate) — caret in the title, Enter → first box (test39 19/19).
Quick note pill + task bar: white, 1 px line border, elevation 4 (were grey like the folder cards).

## 18 Dec 18:51: Update 41 — Alarms page by day (approved mockup) + single-line tasks with the task bar
Alarms (HomePage): day titles 20 px (Not done/Today/Tomorrow/Later/Off, Today+Tomorrow with date, others
a count; Off folded) and inside each day small Alarms / Reminders headings (count), soonest first; no
type label on cards (edge colour + heading); pre-alarms = one bell-plus icon; "Task" mark when
item.taskId; Due date on the Mark done line (right).
Tasks: QuickTask {id,text,day|null,done,doneAt,createdAt,order} in useStore.tasks (persisted, backups
v2 data.tasks optional, normalizeQuickTask; Item.taskId kept). TaskBar (bottom: "Add a task…" + note
button → quick card in Tasks folder) + TaskComposer (Sheet: text, Today/Tomorrow/Pick day (Calendar)/
Time → "Ring at a time as Alarm|Reminder" → saves task then /edit?kind&task&title&date — the SAME
alarm/reminder editor, item.taskId set; he insisted: reuse, nothing new). Tap a task = edit/delete
(delete removes its alarm/reminder too, Undo). Main list: timed tasks at their item's day/time with
the label; untimed by day; no-day tasks with NO heading after Tomorrow; drag (hold) reorders untimed
tasks (src/ui/DragList.tsx, reanimated get/set). Tick = done (+ its item's day marked done, so it
won't ring). Completed: "Your tasks" (untick; a once item comes back).
Next: round 2 linking cards.

## 18 Dec 18:26: his check of 39 → Update 40 (quick) + task-bar design proposed
Update 40: Alarms page headings back to the old size (footMedium) + count; each alarm its own card
with an 8 px gap (alarmCard); sections now Not done / Alarms / Reminders / Off, each soonest first (rows
keep "time left"). Tasks: + button back (new notes → Tasks folder); a new note in the Tasks folder (screen
or quick card from Tasks) starts as TASK_START (empty checklist), caret in the title; editor: Enter in
the title goes into a list's empty first line. test39 18/18, test36 76/76.
Proposed (mockup sent, waiting): bottom of Tasks = one bar, left "Add a task…" (single-line task, chips
Today/Tomorrow/Pick day/Time), right a note button (new task note). Question: does a task with a time
ring (becomes a reminder, also on the Alarms page) or not. Undated tasks under "Anytime".
Then round 2: linking cards.

## 18 Dec 18:05: Update 39 = Tasks round 1 (he approved: tick on card, tap card → note at its checklist; stages OK)
Built: notes.in_tasks (migration v9, backups, restore) + fixed folder Tasks (TASKS_ID 'tasks', kind
'tasks'); on Tasks = in_tasks OR folder Tasks. Editor page: tasksPill plugin (note mode) "Show in
Tasks"/"✓ In Tasks" above each checklist, hidden until command tasksFlag {show,on}; message
cel-tasks-toggle; goTo {tasks:true} scrolls+flashes the first checklist. note.tsx: toggleTasks (saves
a new note first; Tasks-folder notes always on), spot param tasks=1, bell (bell-plus-outline) beside ⋯ →
remindAbout('reminder'). Tasks tab = src/tasks/TasksPage.tsx: main card (Overdue/Today/Tomorrow open;
This week ≤7d / This month ≤31d folded) with alarm/reminder checklist lines (labels) + notes with a
reminder (item.noteId); note cards in 2 columns (3 open items with tick boxes → tickNoteTask; +N more;
hold = take off Tasks); QuickPill → folder Tasks. /completed: ticked items per note + done alarm/reminder
lines; untick. src/notes/noteTasks.ts (+tests). Page test tests/page/test39.py 15/15; test36 76/76.
Round 2 next: linking cards (note ↔ note/alarm/reminder, live cards both ways). Then revision, energy,
WhatsApp, export.

## 18 Dec 17:36: Alarms page redesign shipped (he approved the mockup); Tasks = brainstorm in text first
HomePage.tsx (alarms): filter row All / Alarms / Reminders / one "Tag" chip → sheet "Show one tag"
(same shared homeFilter 'tag:<id>'); group headings big (headline) + day date (Today/Tomorrow) + count
pill (red for Not done); each group's rows in one rounded card; Off folded (tap heading); row: 5 px
type edge (yellow alarm / blue reminder), type label chip before the name (Alarm yellow+navy text,
Reminder blue+white), tag shown by name with a dot, "2 of 4 tasks"; blue row background removed.
Tasks: he wants it designed from scratch — tasks from alarms/reminders + topic lists like Google Keep
(topic ≠ tag) + a calendar view; asked me to brainstorm in text first (sent 17:4x).
17:46 his answer: too complicated. NEW DIRECTION: Tasks tab = Google Keep-like lists (topics, undated),
add as many lists as he likes; the default list also shows alarm/reminder tasks with Alarm/Reminder
labels; a quick "add a task" bar (like the quick note) puts tasks in the default list unless a list is
picked. No Days/Calendar views for now. He asked for a simple UI mockup first (sent 17:5x).
17:53: main list sections Overdue/Today/Tomorrow/This week/This month (not overwhelming); a Completed page
from the top; everything links to everything (task↔note↔alarm/reminder) with cards on both sides; a bell
beside ⋯ on notes/topics (Keep-style reminder). Mockup 2 + questions sent 17:5x.
18:01 SETTLED: topic = a NOTE. In a note, a small tap on a checklist ("Show in Tasks") puts the whole note
on the Tasks page as a card (title + a couple of open items; tap opens the note). Notes made from the Tasks
page's quick note go to a new fixed folder "Tasks" and show there automatically. Reminder/revision = per
whole note (bell beside ⋯). Main list: Overdue/Today/Tomorrow open; This week/This month in a folded panel.
Plain notes never show on Tasks. Mockup 3 + last questions sent 18:0x. Waiting.

## 18 Dec 17:24: his round 2 — browser fixes shipped; Alarms/Tasks redesign proposed (mockup), waiting for his OK
Shipped (quick update run 50290606750): Recent = 5; bookmark folders (store folders[], bookmark.folder;
tab shows folder tiles then bar bookmarks; folder sheet: open / rename / delete → bookmarks back to the
bar; hold a bookmark → Open / Move to / Remove); browser ☆ → SavePageSheet: bookmark in bar/folder/new
folder, or add the page's link (link box) at the END of a note (sql appendToNote + linkBoxHtml; notes
open on screen are left out). Google sign-in inside the app's browser: Google blocks it in WebViews —
told him; use ⋯ → Open in phone's browser (Chrome) for signed-in Google.
His order after this: Alarms + Tasks redesign (design agreed first), then revision, energy, WhatsApp,
export; then sync. ~80% of his weekly usage left, ~5 build rounds: "this week I want to complete the app".
Proposal sent: sections Not done/Today/Tomorrow/Later/Off with big headers + counts; filter All/Alarms/
Reminders; card: big time + type chip (Alarm amber / Reminder blue), name, repeat + tag chip (name),
tasks progress; Tasks: standalone tasks (new: store tasks[] {id,text,due|null,done}) + lines from
alarms/reminders grouped under their parent; Next up; sections like Alarms + No date + Done.

## 18 Dec 16:38: Browser tab (quick update) — he: "works perfectly… add a bookmark bar, and all. You can start now."
Built: 5th tab `(tabs)/browser.tsx`: address/search box (src/browser/address.ts addressOf: address →
https, else Google; tests/address.test.ts), bookmark bar (tiles; hold = remove, Undo), Recent (15,
newest first; hold = forget; Clear with Undo), Highlighted pages (sql webHighlightPages). Store
src/browser/store.ts (zustand persist 'celestial-browser' in appStorage: bookmarks, history ≤150;
NOT in backups yet). browse.tsx: ☆ in the header toggles a bookmark; pages that finish loading with
a title go into Recent. He also asked: is all app data in Supabase now (no: only Claude pages), and
can we start iPhone/PC (not yet: Stage 6 sync/login first, build-plan.md).

## 18 Dec ~14:30: Update 38 (Claude) shipped as an APK — connector deploys once he sends the project ref
Main 7be869f, run 50256931337: Check ✓, APK ✓ (celestial-build-38.apk, release apk-de17caadba9a),
emulator: opened and still running after 25 s ✓. Connector run 50256931360 skipped (no PROJECT_REF yet).
Checks before push: tsc, eslint src, all unit tests (connector 5, pageText 3, notes 32, …), expo export ✓.
His answers (~13:50): Claude stays on his Claude Pro (no API). He writes the prompts/automations in
Claude himself; we only build the connector so Claude can push HTML pages into the app, with a
notification, auto refresh, view, delete → Recently deleted. Browser tab + WhatsApp: my call, cheap first.
Built (branch `wip/update-38`, then main):
- Server `supabase/functions/celestial/` (mcp.ts pure + index.ts Deno): MCP over plain HTTP POST
  (/mcp; tools push_page, list_pages), GET /pages?after&limit, GET /latest?after; key = Bearer
  CELESTIAL_KEY; pages = JSON files in private bucket `claude-pages`. Tests: tests/connector.test.ts.
- Deploy: `.github/workflows/connector.yml` (push to supabase/** or run by hand). Needs PROJECT_REF
  filled in that file + secrets SUPABASE_ACCESS_TOKEN and CELESTIAL_KEY; otherwise prints what's missing.
- Native (celestial-alarm): ClaudePages.kt — JobScheduler job every ~15 min (network, persisted)
  → /latest → notification "New from Claude" (channel celestial_claude_v1) → celestial://claude.
  Functions setClaudeConnection(url,key), getClaudeConnection(), setClaudeSeen(ms).
- App: src/claude/connector.ts (CONNECTOR_URL — EMPTY until the ref arrives; syncClaude on start,
  on resume, on the tab, pull to refresh; each page → note `claude-<id>` in fixed folder Claude
  (kind 'claude', like Templates) with the page as an .html attachment holding its words for search);
  Claude tab `(tabs)/claude.tsx` (4th tab); viewer `/htmlview` (share, delete → Recently deleted;
  links → Celestial browser); any .html attachment opens there; Settings → Claude → key.
18 Dec 16:03 ref received: mklgzamwxwlskxfjyxnf. PROJECT_REF set (644da6c; deploy run 50277180244
skipped: secret CELESTIAL_KEY missing — SUPABASE_ACCESS_TOKEN is there). CONNECTOR_URL shipped as a
quick update (run 50277427439 ✓). index.ts now uses SUPABASE_SECRET_KEYS.default, else service_role.
16:11 he added CELESTIAL_KEY. Deploy fixes: CLI from npm (setup-cli "latest" hit GitHub's rate
limit), `--yes` (CLI won't prompt in CI), `--remote=<ref>` (with =). Run 50278778175 ✓: secret set,
function deployed, check passed (401 without key, /latest with key, tools/list has push_page).
CONNECTOR LIVE: https://mklgzamwxwlskxfjyxnf.supabase.co/functions/v1/celestial/mcp
Sent him the last steps (Claude custom connector + header, Celestial key, a test push).
16:2x Claude's form: key goes in "API key" (Send as: Authorization: Bearer), no extra header.
16:28 his test page reached the connector ("Hello from Claude — connector test"; list_pages works
from Claude, so the connector handshake is proven). 16:31 he asked for a refresh button on the
Claude tab → quick update run 50281568071 ✓ (button in TabHeader actions; toast "No new pages." /
the error). 16:36 he confirmed: Claude pushes to Celestial — WORKS END TO END.
Still unchecked by him: notification with the app closed; delete → Recently deleted → recover.
Next: Browser tab (start page design question re-sent 16:36), then tasks from reminders/alarms.
Secrets explained to him 18 Dec 15:50: SUPABASE_ACCESS_TOKEN = Supabase → Account → Access Tokens
(scoped by default now: celestial project only, Edge Functions + Edge function secrets, Read and write);
CELESTIAL_KEY = a password he makes (40 letters/numbers), kept in his password manager.
At deploy, watch: a new project may lack the old service_role key (SUPABASE_SERVICE_ROLE_KEY in index.ts);
connector.yml's "Check it answers" step would fail on storage if so.
To finish when he sends the project ref: put it in connector.yml (PROJECT_REF) and CONNECTOR_URL
(`https://<ref>.supabase.co/functions/v1/celestial`), push (quick update + deploy), then send him:
Claude → Settings → Connectors → Add custom connector (name Celestial, URL …/celestial/mcp,
request header Authorization: Bearer <his key>) and Celestial → Settings → Claude → Add key.
Next: Browser as its own tab (quick update), then tasks gathered from reminders/alarms (ask first).

## 18 Dec 13:20: his check of Update 36 ("everything working perfectly") → Update 37 + new priorities
Update 37 published (ab0cad2, run 50252427511, group 7c30dfbc): wheel typing everywhere + now 64 dp in from the left (next-build.md).
**WhatsApp postponed.** His order now (tokens are limited, "like a startup: most result for least"):
1. Claude: a screen/tab, connected to Claude; brainstorm and design FIRST (a small test prototype
   only if needed). His idea: something running in the cloud with ~4 automations — reminders and a
   game-like plan/review for a week, a month, a year; "very data retrieval" (it must read his
   notes/alarms/tasks). Open questions sent 18 Dec ~13:45.
2. Browser as its own bottom-bar tab ("fully integrated").
3. Tasks gathered from other places (reminders, alarms, …).
Then WhatsApp, energy on notes, revision, export, sync/login, widgets.

## 18 Dec ~12:50: Update 36 published (488a67f, run 50247072341: Check code ✓, quick update ✓, APK skipped)
Runtime f00ac6391f15 (build 30), update group 948d55cb-19b9-4f72-a7f1-7bebbafb7dce. Test list sent; waiting for his check.
What it holds: next-build.md "His check of Update 35 + linking". Checks: tsc (app, editor-web),
eslint src, unit tests all pass (links 5, templates 10, notes 32, backup 14, …), page tests
`tests/page/test36.py` 75/75, `expo export --platform android` OK. Editor page builds identical to
main's when installed with `npm --prefix editor-web ci --legacy-peer-deps` (AGENTS.md).
Rule from now on: unfinished work is pushed to a `wip/...` branch after each step.
Next after he checks it: WhatsApp on reminders/alarms (designed 6 Dec; needs an APK), then energy
on notes (design first, one tap), Tasks, revision, export, Journal question, sync/login, Claude
(after Friday 18 Dec), widgets last.

## 15 Dec 13:09: his check of Update 35 ("everything's working great") → Update 36 planned
Plan sent ~13:25 (auto mode: building without waiting; he can redirect before it ships).
Fixes:
1. Folder lists: Templates + Recently deleted in their own card under the folders (Notes home);
   side panel: Templates moves below the rule with Recently deleted; FolderSheet: thin line, then
   Templates (after New folder). Inbox stays first among folders.
2. Template chips whenever the note is completely empty (kit.ts isEmptyDoc: only title/paragraph/
   heading/hardBreak/whitespace = empty; photos, boxes, tables, lists, checks count), in the full
   note AND the quick card (top of the card, `room` minus the row); gone on typing, back when emptied.
3. Quick card bar: Template button (between table and undo; EditorBar `onTemplate`, TOOLS counts
   it, min button 34) → TemplatePartSheet → insertBlocks at the cursor.
4. Template sheets: search box (shared SearchField, also used by FolderSheet and the link sheet);
   "Most used" parts (top 4, appStorage notes.templatePartUse) on top of the part sheet.
5. Dictate = text only (DictateBar: no recordingOptions/onRecorded; no keepVoice).
Linking (design sent; chip as agreed 14 Dec):
- + → "Link to a note" (top group, last row) → LinkNoteSheet: search + recent (not this note, not
  templates); › expands a note's headings (sectionsOf(html)); a part without data-sid gets one
  patched into the target's html (setSectionId, no updated_at change).
- Chip = inline atom `noteLink` {note, section, label}: `<span data-note-link data-section>label</span>`.
  Shows the live title (cel-nl-need → nlData), grey if deleted/gone. Keyboard down: tap → cel-nl-open
  → note opens at the part (goTo: unfold, scroll, flash); already open further back → pop to it
  (jump store) instead of a second copy. Keyboard up: caret after the chip + bar Open · Remove.
- Headings get `data-sid` (assigned by a plugin on load/changes, not in undo); saveNote's quiet
  compare ignores data-sid; forNewNote/fillTemplate/fillPart strip it.
- "Linked from" footer (page, mode note): backlinksOf (instr data-note-link="id"; not deleted, not
  templates) + the line around the link (linkContext); tap → that note at the link.
- Not now: [[ typing, link map, quick-card linking, same-note part links.
Remaining list sent: WhatsApp next (APK), energy (design first), Tasks, revision, export, Journal
question, sync/login, Claude (after Friday), widgets last.

## 13 Dec ~18:00: build 26 closed on open (also build 23, which he never installed)
- Reproduced on an emulator (branch `try-apk`, workflow try-apk.yml: downloads a release APK,
  opens it on an API 35 emulator, prints the crash; tag in `.github/try-apk-tag.txt`). Cause:
  `-dontobfuscate` in withKeepRules.js let a class R8 merged into the bundled TagSoup keep the name
  `org.ccil.cowan.tagsoup.Element`, which Android has in /system/framework/ext.jar; the phone used
  Android's copy → NoSuchMethodError in expo-updates' Room database → crash before any JS.
- Fix 354fd5a: removed `-dontobfuscate` (ML Kit keep rules stay) → new APK (fingerprint
  97a1b6c7b42a). Then 4f1033b: ship.yml now goes build → smoke (scripts/smoke-apk.sh on an
  emulator, must still run 25 s later) → release, so a broken APK is never published.
- Build 28 (release apk-97a1b6c7b42a, asset 874641125) opened on the emulator: still running 25 s
  later and after a second open, JS "Running main", no errors. Sent Darshit the link ~18:40 IST;
  it already contains 4b (attachments). Waiting for his check (test list in the 4b message). Job logs are readable
  with `gh api repos/.../actions/jobs/<id>/logs`; artifacts are NOT (blob host blocked).

## 15 Dec ~12:05: Update 35 published = his 6 fixes + templates (see next-build.md)
- 56b1604, run 49479982499: Check code ✓, Publish quick update ✓ (channel preview, runtime
  f00ac6391f15 = build 30, update group 3a77bbf3). Waiting for his check on the phone (test list
  sent with confidence scores). Branch wip/update-35 is squashed into 56b1604 (left on GitHub:
  deleting branches is blocked here; safe to delete, it runs nothing).
- Found while testing (likely the real cause of fix 4): ProseMirror listens to touchend passively,
  so the link tap's preventDefault never worked: a tap opened the link AND put the caret in the
  note; back from the browser the note still had focus → the next tap typed. Link taps now use
  our own non-passive listener (kit.ts linkTapPlugin), plus the keyboard rule and blur-on-return.
- Checks: tsc, eslint, unit tests (notes 31, templates 6, backup 14, …), page tests 1–19
  (/tmp/harness; 16 updated for the tap rule, 19 new), viewer t1–t5 (/tmp/pdfh; t5 new), web
  t1–t2 (/tmp/web; t2 new), Android bundle exports.
- Not testable here: real handle drags (Android keeps their touches; tests set the selection with
  no finger, the same thing the page sees), real pinch losing the selection (test removes it).
- Next after his check: Update 36 = linking notes (design below).

## 14 Dec ~22:10: his check of 33/34 ("everything's working great") + plan agreed for Update 35/36
Fixes (Update 35, with templates):
1. Dragging a selection handle to an edge scrolls (PDF both ways when zoomed; notes; web pages),
   faster nearer the edge (only selection changes are visible to pages: keeps going on finger
   jitter; stops ~0.45 s after the last change).
2. Tap rule everywhere (notes, PDF, web): tap ON the selected words → menu (if not showing); tap
   elsewhere → selection goes. Menu waits until a handle stops moving.
3. PDF pinch-zoom keeps the selection (saved before, put back after the text layer redraws).
4. Done mode: keyboard decides — keyboard down: links / source lines / boxes open, never edit;
   keyboard up: cursor. (Cause: focus comes back to the note's text after the browser.)
5. Look up sheet gets the same menu (highlight, Note, Add to note…). Add to note goes where that
   screen's quotes go: from a note → under the line looked up (HIS ANSWER); PDF → under its card;
   browser → its note.
6. Web highlights get notes like PDFs; PDF and web menus the same: colours / Note · Copy · Look up
   / Add to note · Share (+ Read aloud in PDFs); highlight: colours / Note · Remove / Add to note.
Templates (Update 35): Templates folder (ordinary notes; starters Meeting, Call log, Daily review,
Book notes); whole note: BOTH chips on a new empty note AND a "From template" row in the + menu
(HIS ANSWER); section: note's + → Template → template's headings → at the cursor; {date} {time}
{day} filled in; note ⋯ → Save as template.
Linking (Update 36): note's + → Link to a note (search + recent; sections) → chip "Note › Section"
(current title; keyboard down → opens at the section, unfolded; deleted → grey); "Linked from" at
the bottom (HIS ANSWER: yes). Later: [[ typing, a map.

## 14 Dec ~19:30: Update 34 published (1762995, run 49291708273, runtime f00ac6391f15 = build 30) = Round B part 2 (Celestial's browser) — see next-build.md
- Checks: tsc, eslint, all tests (notes 29 …), page tests 1–18, viewer t1–t4, browser page test
  /tmp/web/t1.py, Android bundle exports.
- Not testable here: the real phone WebView (native selection handles + celNativeMenu with
  QUIET_MENU on arbitrary sites, CSS highlight support); first check is his phone.
- After his test of 33/34: templates + linking notes/sections (design in text first).

## 14 Dec ~18:15: Update 33 published (a157d42, run 49288408275, runtime f00ac6391f15 = build 30) = Round B part 1 (link boxes + PDF quotes) — see next-build.md
- All checks: tsc, eslint, all tests (linkMeta 7, notes 28, share 3, pieces 5 …), page tests
  test1–17 (test17 = boxes + quotes; test9 selector now skips the link bar), viewer t1–t4.
- Not testable here: the phone's fetches (WhatsApp/phone UA, YouTube oEmbed, hidden page) and the
  picture download/shrink — first real check is his phone. Watch Settings → Problems for
  "Getting a link’s preview".
- Next: Update 34 = Celestial's own browser (highlights kept per page, Add to note → the note he
  came from; boxes and links open in it; Look up's "Open in browser" too).

## 14 Dec ~17:45: Round B agreed (after "Everything is working. Lets move forward")
Plan sent (link boxes; Celestial's own browser; PDF highlights → note; quote = quote block + small
tappable source line + empty line for thoughts). His answers:
- Web quotes → the note he came from (opened from its link/box); otherwise pick a note or new.
- PDF quotes → under the PDF's card, one after another (like voice text).
- Web highlights stay on the page (come back on reopen in Celestial; ⋯ lists them).
- Order: Update 33 = link boxes + PDF quotes; Update 34 = the browser.
Link boxes: paste a link alone on a line → box (thumb left, 2-line title, 1-line description,
site); link in a sentence stays a link; cursor in a link → bar Open · Show as box · Copy; box ⋯ =
Open in phone's browser, Copy link, Share, Show as link, Refresh, Delete; shared links arrive as
boxes; preview fetched on the phone: WhatsApp-style request first, then phone browser, YouTube
oEmbed, hidden page last; thumb saved small; title/description searchable.
"No words found": he says everything works; treat as gone unless it comes back.

## 14 Dec ~17:30: Update 32 published (commit 1a68a24, run 49278528961, runtime f00ac6391f15 = build 30) — see next-build.md "His check of Update 31"
- His report (16:48): 22× "[write] Cannot convert 'undefined'" = PDF pieces bug (fixed, 95%).
  Make text: his choice "Never replace, add a new block" (done). Selection: tap clears, menu off
  the handles, hidden while dragging (done, test16 ALL OK).
- Waiting on him for "No words found": Read words in a picture result + where he saw it + Read
  its words again. Scans DO get words (the pieces error needs added > 0), so suspect photos or Search.
- Left handle at the screen edge sits in Android's back-swipe zone; a real fix needs native
  `setSystemGestureExclusionRects` (APK) — only if he still finds it hard.
- Hinglish quality: hi-IN recognizer + romanizing English words is weak by design ("phor da
  thingsa"); a better approach (e.g. en-IN for mixed speech, or both + pick) is a later job.

## 14 Dec ~16:40: Round A = Update 31 (quick update on build 30, commit f57bba4, run 49270253070); waiting for his test
- All 8 items done (see next-build.md "Round A"). Checks: tsc, eslint, all tests/*.test.ts (notes
  27, roman 5 …), editor page tests /tmp/harness test1–15 (test15 = end line + photo card), web
  preview screenshots of Notes home / folder / + menu / new alarm (/tmp/ra/*.png).
- OCR "No words found": still open. try-ocr emulator run (try-apk f5861d0) shows the emulator's Play
  services has no text reader ("remote module com.google.android.gms.vision.ocr:0"), so it can't
  test reading. Asked Darshit for Try phone features → Read words in a picture (shows what the
  reader returns or the error) + Problems report. Then: fix the cause (likely a native change →
  APK); consider reading old scans again from the PDF's own page images (pdf-lib, JS) since their
  page pictures are deleted after reading.
- Next after his test: Round B (link boxes; Celestial's own browser with highlights → "Add to
  note"; PDF highlights → "Add to note"), then templates + linking (design in text first).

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
   a. [x] Build 24 APK (released as "Celestial build 26", apk-d7704852cfd4) = native parts only: `modules/celestial-ocr` (ML Kit text recognition, Latin +
      Devanagari, unbundled) and `expo-image-manipulator` (shrink photos), plus a lab test
      "Read words in a picture". Pushed 13 Dec ~17:15 IST; verify in the APK that
      `com.google.mlkit.vision.text` classes and `TextRegistrar`-like registrars keep <init>.
   b. [x] Attachments core (in build 28). 14 Dec 10:15: Darshit: "Everything is working as it
      should be." (build 28 + 4b checked). Done, not committed yet: database v4 +
      functions + test (`sql.ts`, notes tests 24 pass), `src/notes/files.ts` (storage, shrinking,
      text-recognition queue), page node + CSS (`editor-web/src/attachments.ts`, page test
      `/tmp/harness/test12.py` ALL OK; caret goes after them; on an empty line they stack above it).
      Done since (WIP on branch `wip-4b`): note.tsx wiring via `src/notes/useNoteAttachments.tsx`
      (+ menu, page messages, `AttachmentUi.tsx` player/⋯ sheet, `RecordSheet.tsx`,
      `DictateBar.tsx` + page `dictate.ts`, test13 ALL OK), `/photo` viewer, Search "Has" kinds,
      yellow + Voice note / Photo note (`attach` param), sweep at start, `lib/phoneFolder.ts`.
      Then: Settings switch, pdf.tsx (phoneFolder + "Add to a new note"), zip backups
      (`src/lib/zip.ts`, tests/zip.test.ts 6 pass), attachments named in a note's plain text,
      attach at the end when the caret was never placed. All checks pass; web walkthrough
      screenshots in /tmp/web4b. Pushed 74db4c0 13 Dec ~17:50 IST; quick update published on
      build 26. Sent Darshit the build 26 APK (release apk-d7704852cfd4, asset 874389191; checked:
      ML Kit text classes and registrars intact) with one test list. Waiting for his check.
      (Branch `wip-4b` couldn't be deleted through the proxy: harmless, ship.yml ignores it.) WIP commits go to branch `wip-4b`
      (ship.yml only runs on main), so nothing is lost if the conversation restarts.
      My defaults (not asked; say them in the update message):
      + menu rows after Reminder/Alarm/Link: Take a photo (crop), Choose a photo (crop), Choose
      several photos (no crop: the picker can't crop several), Scan pages (Google's scanner → PDF
      card), File or PDF (several at once), Record voice note, Dictate. Photos load in the page only
      when near the screen; a missing file says "not on this phone". ⋯ sheet: Open/Play, Share, Save
      to phone (not photos), Rename (not photos), Remove (toast with Undo). Voice plays inline and
      pauses Read aloud. Record = sheet with timer, level, Pause, Done (Back = Done, never loses
      audio), Discard (asks if over 3 s); mono AAC 64 kbps. Dictate = bar in place of the bottom
      buttons; grey live words at the caret, finished phrases typed with spaces and capitals;
      English (India) / Hindi in Roman (remembered); the recording becomes a voice card after the
      words (Android 13+). `/photo`: one photo at a time, swipe, pinch and double-tap zoom, share,
      remove. purgeNotes deletes attachment rows; `sweepFiles` 5 s after start and after erasing.
      Zip backups with our own small zip writer/reader (stored, not compressed; no new dependency,
      so no new APK): `backup.json` + `files/…`; Share or Save to phone; Restore takes a .zip, an
      old text file, or pasted text.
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
   c. [~] 4c, agreed 14 Dec (one APK, build 29, then one test pass). His answers:
      - PDF viewer in Celestial; highlights (5 colours) with notes saved inside the PDF; Find words;
        Read a PDF aloud; Jump to a page (page grid). No dark mode.
      - Scans: write the read words into each scanned PDF (invisible, English + Hindi) AND a
        Settings switch to turn it off if it takes space (show the space it uses).
      - Share to Celestial / Open with: PDFs, photos, voice messages and audio, text and links →
        a new note in Inbox, which opens. Not "any other file". (Native: intent filters + module.)
      - Make text on voice notes: words go UNDER the voice card, as normal text under a heading
        that can be folded (open by default). Not a card. Needs a converter to 16 kHz WAV (native).
      Order: APIs check → pdf-web page → viewer screen → scan words → share → Make text → checks →
      push (CI builds, opens it on the emulator, publishes) → message with test list.
      Progress (WIP on branch `wip-4c`, pushed to origin; main untouched until build 29 is ready):
      - [x] `pdf-web/` (own package.json, `npm --prefix pdf-web run build` → `src/notes/pdf/
        pdfViewerHtml.js` + `pdfToolsHtml.js`). Viewer page (PDF.js 6.5): highlights in 5 colours,
        notes (+ note marks), Copy, Read aloud from page/selection, find, page grid, pinch zoom,
        links, auto-save 1.5 s after a change as an incremental update (only real changes).
        Browser tests /tmp/pdfh/t1.py, t2.py ALL OK; qpdf clean.
      - [x] Scan words writer `pdf-web/src/scanWords.ts` (pdf-lib + fontkit, Noto Sans
        Devanagari, no Indic shaping so text comes back exactly; placed on the page's picture via
        its drawing matrix; `removeWords` takes them out to within a few bytes). Tools page
        `tools.ts` (`celTools` part/op add|remove → tools-part/tools-same/tools-failed). Tests
        /tmp/scanw/t-words.mjs (node) and t-tools.py (browser + pdftotext reads English & Hindi)
        ALL OK. ~5 KB per scan.
      - [x] App side: DB v5 (attachments.marks JSON, words_added bytes; notes tests 26 pass),
        viewer screen `src/app/pdfview.tsx` (saves before leaving, Back closes grid/Find, Read
        aloud marks, note sheet, Share/Save/Open in another app), `src/notes/pdf/scanWords.tsx`
        (hidden tools page + queue; a fresh scan gets its words right before it opens), Settings
        switch with space used, shared `src/ui/FindBar.tsx`, Read aloud bar goes back to PDFs too.
        Viewer page test /tmp/pdfh/t3.py (scan with words: find English + Hindi, highlight, remove
        after a save) ALL OK.
      - [x] Share / Open with: `modules/celestial-share` (copies content:// in, take() + "shared"
        event), intent filters in app.json, `+native-intent` ignores content:// links,
        `src/notes/shareIn.ts` (+ pure `shareText.ts`, tests/share.test.ts).
      - [x] Make text: `modules/celestial-audio` (toSpeechWav), `src/notes/makeText.ts`, voice card
        ⋯ → Make text, page command `voiceText` (heading + paragraphs with `data-of`, folding only
        that text; editor test /tmp/harness/test14.py ALL OK; tests 1–13 still OK).
      - [x] Pushed 109c845 (squash of wip-4c) 14 Dec ~11:30 IST → CI: check ✓, APK ✓ (Kotlin
        compiled), emulator smoke ✓ (alive 25 s, no crash), released as "Celestial build 30"
        (tag apk-f00ac6391f15, asset 878183346, 126 MB). The CI numbers builds by run, so it is
        build 30, not 29.
      - [x] Emulator tries (branch try-apk, scripts/try-4c.sh): text + link shared while open →
        new note "Paddy page" with the link, opened; a PDF opened with Celestial (content:// from
        the media store) → new note with the PDF card, opened; `celestial://pdfview?id=nope` →
        the viewer screen with "This PDF isn't on this phone". Taps into the note's web page
        don't register on that emulator (the folder chip didn't open either), so the card →
        viewer step is for Darshit's phone.
      - [ ] Sent Darshit build 30 + one test list; waiting for his check. Small fix to batch with
        his findings: the viewer's Back says "Back to Back" for screen readers when no `from`.
        Next stage after his check: his call (Stage 5 Connections per build-plan).
   (old note) PDF viewer in Celestial (pdf.js in a WebView) with highlights saved inside the PDF
      (pdf-lib Highlight annotations with colour and note); scanned PDFs get their read words as an
      invisible text layer so they can be selected, highlighted and searched in any app.

## 14 Dec 15:28 — Darshit's test of build 30 + new scope (plan sent, waiting for his answers)
Roadmap he set: go ahead with blocks 1–3 (fixes, Connections, Tasks of their own); energy = the
existing 4 levels, also settable on a note (no 29 zones); no weekly goals/dashboard; revision =
whole note with a "repeat when?" button (Claude page later pushes game-style revision); export =
one zip of everything + Markdown/PDF; phone home-screen widgets last. "Don't go ahead everything
all at once": fix what he raised first.
Proposed Round A (fixes, quick update unless OCR needs native):
1. BUG: words in photos/scans "No words found" — need his Problems report (Settings → Problems →
   Send report) or Settings → Try phone features → Read words in a picture. Builds ≥28 shrink
   names (R8 renaming); ML Kit thin client is a suspect. Also: sheet says "Couldn't read" + "Read
   again" when reading failed (distinct from nothing found).
2. New alarm: timeline opens with now at the left edge (future to the right); existing alarms
   unchanged (TimelineSlider anchorOn/firstX; pass a `fresh` flag from edit.tsx).
3. Always a typing line under the last block (photo/file/table) — TrailingNode in editor-web.
4. Make text: voice ⋯ rows "Make text (English)" / "Make text (Hinglish)"; heading "Text from
   voice note"; Hinglish: word list turning common English words in Devanagari back to English.
5. One "Photo" row in the note's +: tap = gallery (one or many; one gets crop), camera button on
   the row = take a photo.
6. + menus: no subtitles, colour by kind (blue = alarm/reminder, yellow = notes/attachments),
   thin line between groups, most used at the bottom.
7. Note lists: Apple Notes–style grouped cards with bold section titles (Pinned with pin icon,
   Today, Yesterday, …); thumbnail on the right of a row (first photo; PDF/voice/file tiles).
8. Photo ⋯ → "Show as small card" / "Show as photo".
Round B (after A): link boxes (paste → box; any site; og/JSON-LD), Celestial's own browser with
highlights → "Add to note" as quotes; PDF highlights → "Add to note" (quotes with page).
Then: templates (section + whole note) and linking notes/sections — design in text first.
