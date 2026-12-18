# Agreed for the next build (23 Nov 2026)

Agreed in chat; not built yet. Ships in one APK together with the next phase (native changes).

## Update 38 (APK, 18 Dec): the Claude tab and the Celestial connector
Asked for (18 Dec): Claude on his Claude Pro pushes HTML pages into the app; a notification; auto
refresh; view; delete → Recently deleted (recoverable).
- Connector (supabase/functions/celestial): Claude's custom connector talks MCP to /mcp (tools
  push_page {title, html ≤ 2 MB} and list_pages); the app reads /pages and the phone's background
  check reads /latest. One key (CELESTIAL_KEY) for Claude and the app. Deployed by connector.yml.
- Phone: a check about every 15 min while closed → "New from Claude: <title>" → opens the Claude tab.
- App: Claude tab (4th): pages newest first by day; tap opens the page; swipe/hold = delete, move,
  pin (same as notes); pull down or come back = check; every minute while the tab is open.
  A page = note `claude-<id>` in the fixed Claude folder (shown with Templates) with the page as an
  .html file whose words are searchable. Viewer: share, delete (Undo), links open in Celestial's
  browser; the page's own storage works. Any .html file in a note opens in the same viewer.
- Settings → Claude → connector key (stays on the phone).
Not yet live: CONNECTOR_URL / PROJECT_REF wait for his Supabase project ref (quick update).

## Wheels (all of them) — built in 1b (6 Dec)
- Numbers must land exactly in the centre band. Cause: Android truncates `snapToInterval` to whole
  pixels while rows are fractional pixels tall; looping wheels sit ~1,200 rows deep, so the snap grid
  drifts. Fix: own wheel physics instead of list snapping.
- Momentum like iPhone: keeps spinning after release and slows by friction; fast/long flick spins
  longer; always lands exactly on a row; click per row while coasting.

## Timeline — built in 1b (6 Dec)
- Tap anywhere (not the grey past) moves ◆ there, rounded to 5 min; the wheel follows.
- Hold before ◆ adds a pre-alarm there (ring fills while holding, buzz when done). Hold time
  0.375 s (was 1 s; halved on 6 Dec, then 25% less the same day after testing). Presses between
  0.22 and 0.375 s do nothing.
- Hold an added pre-alarm (0.375 s) to remove it.
- Dragging ◆ and pulling ◀ unchanged. Added pre-alarms keep their distance from ◆.
- A hold after ◆ does nothing.
- Built details: tapping ◆ or ◀ themselves does nothing (they are dragged); holding a spot that is
  already a pre-alarm does nothing; the hint under the timeline explains tap, drag, pull and hold.
- Wheels: a finger on a wheel never scrolls the editor page (the page's scroll waits for the wheel).
- Changed after testing (8 Dec, quick update 13): the timeline opens with ◆ near the left edge (or
  ◀ and the pre-alarms, when there are any), so most of the strip shows the time after it and a new
  alarm can be set later without scrolling. It was centred at 62%, which mostly showed the grey past
  for a new alarm. When the time changes on the wheel or calendar and ◆ leaves the view, it slides
  back to the same place.

## Keyboard and description — built in 1c (6 Dec)
- react-native-keyboard-controller (KeyboardAwareScrollView): focused field scrolls above the
  keyboard, extra bottom space while the keyboard is open, any tapped field or row scrolled into view.
- Enter in a list makes the next point right below at normal spacing, focused, no jump to the top
  (don't insert a line break; handle Enter as "next point").
- Editor refreshes while open, so Date flips from Today to Tomorrow when the chosen time passes.
- Built with React Native's own keyboard events (the page lays out under the keyboard on Android,
  so the editor adds room below and scrolls the field with the cursor above the keyboard); a row
  that opens near the bottom scrolls its panel into view. react-native-keyboard-controller stays
  installed but unused for now. Enter splits a point at the cursor (the moved text starts with the
  next word).
- Changed after testing (6 Dec, quick update 7): plain text became one box per stretch of text
  (Enter a normal new line, Backspace runs back over lines). Text lines 22 px apart (was 38, ~40%
  less); points 30 px.
- Changed after testing (7 Dec, quick update 9): Enter didn't make points, swipes didn't work and
  the keyboard flickered. Now a plain text box (like update 7's, which typed smoothly) holds the
  whole description; the ticks and the ticked look (faded, struck through) are drawn on top, placed
  from a hidden copy of the text. Deleting never makes the editor change the text: Backspace at the
  start of a point takes the tick and leaves an indent, the next takes the indent, so a held
  Backspace runs on with nothing touching the text under the keyboard. When the editor does change
  the text (Enter in a point, "- "), the cursor position goes with the new text in one step.
  Swipe on the tick circle (a swipe that starts on the text can't work on Android: the text box
  claims every touch that starts on it). All lines 24 px apart (one plain text box has one line
  height); ticks 18 px. Indent left by a removed tick isn't saved.
- Changed after testing (8 Dec, quick update 11): swiping only on the tick put the finger at the
  screen edge, where Android's back gesture wins. Now a quick sideways swipe anywhere on a point's
  line (its words or its tick) makes it a subpoint / point. The swipe can't be a gesture-library
  swipe over the words (on Android the text box claims every touch that starts on it, which
  cancels those), so the description just watches the finger's touch events while the text box
  keeps the touch. Only quick swipes count (moving sideways within 0.35 s); press-hold-drag still
  selects text, up/down still scrolls. When the description isn't being edited, the text box is
  switched off for the moment of the swipe, so lifting the finger doesn't open the keyboard; when
  it is being edited, the cursor stays where it was.
- Changed after testing (8 Dec, quick update 10): Enter after a point didn't make the next point
  on the phone (typing "- " did). The keyboard's own line break followed by the editor adding the
  point's marker in front of the cursor didn't stick. Now the Enter key doesn't add a line break
  itself: the description uses the "submit" Enter (like the name field), and the editor makes the
  new line or next point in one step, cursor included. Side effect: the keyboard's Enter key shows
  an arrow (→) in the description. Line breaking set to "simple" on both the text box and its
  hidden copy (text set from the app switches Android to it anyway).
- (Quick update 8, replaced by 9:) the whole description, text and points, is ONE text box,
  so a held Backspace runs through paragraphs and points without stopping and the keyboard never
  closes (it closed for a moment whenever the cursor moved to another box). A point is a line
  starting with an invisible marker of two wide spaces (their order = ticked or not; two figure
  spaces in front = subpoint); the tick circle is drawn over the marker, placed from a hidden copy
  of the text that reports where each line is. Same rules as before: "- " starts a point ("-- " a
  subpoint under a point), Enter makes the next point, Enter on an empty point ends the list (a
  subpoint steps out first), Backspace at the start of a point turns it into text (a subpoint steps
  out), tap a tick to tick it, quick sideways swipe on a point for subpoint / point. The cursor
  never sits in front of a tick. Copied out of the app, points read as indented lines. Logic in
  `src/editor/descriptionText.ts`, tested in `tests/descriptionText.test.ts` (including a held
  Backspace from the end to the start).
- The scroll that keeps the cursor above the keyboard skips boxes that aren't laid out yet (that
  measured as 0 and caused the jump to the top), and in a long text follows the cursor's line.
- Long names wrap onto more lines in the editor (Enter goes on to the description) and show on two
  lines on Home.

## Ringing screens (alarm, reminder, pre-alarm) — built in 1a (6 Dec)
- Slide to stop and Snooze exactly double height.
- Handle returns without bouncing, never leaves the bar.
- Pre-alarms and pre-reminders get Snooze: same length as the alarm's snooze, doesn't use up the
  alarm's snoozes, other pre-alarms still ring at their own set times, and the snoozed pre-alarm rings
  even if that falls after the main alarm.
- Done screen deleted: slide to stop or finishing the mission closes the screen.
- Reminders that come back until done get a Mark done button on the ringing screen.
- Tapping a reminder notification (not its buttons) opens that reminder in the editor.
- "View N tasks" opens the list in place, centred, smooth; tap again (Hide tasks) folds it; long
  lists scroll in the middle while title and buttons stay.
- Title biggest, then the full description (all of it), time small and shown once.
- Only the ringing screens change; Home rows keep the time big.

Also in 1a (found while building it):
- Mark done with a mission: the mission is solved first, then it is marked done. Mark done also
  cancels a snoozed pre-alarm of that item.
- An alarm that came due while another rang now rings right after that one is snoozed (it used to
  wait for the snooze to ring and be stopped, up to 30 min late or dropped).
- Each snoozed pre-alarm has its own "Pre-alarm again at …" notification; a snoozed alarm's
  notification is no longer removed when a different alarm starts, is turned off or deleted.
- A snoozed pre-alarm that lands while its own alarm is ringing is skipped (no extra notification).
- Screens shorter than 720 dp use 96 dp buttons instead of 128 so the text above still fits.

## Ringing screens v2 (agreed 6 Dec) — built in 1d (8 Dec, quick update 12), WhatsApp parts in Stage 5
Design canvas "Celestial ringing screens redesign", row "A + B combined" (and "WhatsApp and linked
notes" beside it).
- Top (from A): Celestial logo centred (replaces the sun/moon icon), under it a tag with an icon:
  solid yellow "Alarm" with a clock; solid white "Reminder" with a bell; pre-alarms and
  pre-reminders get the same tag as an outline only.
- Alarm vs reminder: alarms on near-black night (#17163A) with yellow; reminders on royal blue
  (#1A47B0) with white. Time line, slide handle and Mark done follow that colour.
- Middle left-aligned (from B): time of the alarm/reminder above the title, description size
  (17), bold, never bigger (pre: "7:00 AM, in 15 min"); title (48 short, 40 long); full
  description; outlined "3 tasks" pill; tasks open as a left-aligned list.
- Bottom (from A): Snooze 80 dp capsule ("Snooze 10 min" / "3 left"; pre-alarms no count),
  Mark done as a white capsule beside it on reminders, Slide to stop 80 dp, label centred.
  1.25× the old size, not 2×.
- Stage 5: a WhatsApp card (green circle, "WhatsApp <name>", first line of the message) and a
  linked-note card under the description; tapping WhatsApp stops the ringing and opens that chat
  with the message typed (he presses Send); reminders shown as notifications get a
  "WhatsApp <name>" button next to Mark done and Snooze.
- Tapping WhatsApp never marks it done (agreed 6 Dec). For anything that can be marked done, a
  notification stays behind ("WhatsApp opened. Mark done once it's sent.") with Mark done,
  WhatsApp <name> and Snooze; done from that notification or from the app. Plain alarms (nothing
  to mark done) just stop.
- Built details: the logo is a light version of the app logo (white planet) made for the dark
  screens; under the tag a small line says "Snoozed 2×" and, while the tasks are open, "Quiet while
  you read" (alarms and reminders). Reminder days show "Due Fri 11 Dec, in 3 days" or "Was due Mon
  7 Dec, last reminder" (light red) in the time line. Titles: 48 up to 18 letters, 40 up to 60,
  then 34; a step smaller on screens shorter than 720 dp; with the tasks open the title keeps to
  two lines so the list has room. Alarms that keep reminding until done get Mark done too (yellow).

## Custom repeat — built in 1c (6 Dec)
- One wheel with two columns, number and unit (days / weeks / months / years), replacing the separate
  Frequency field. The "On" part (weekdays, dates, months) follows the unit.

## Navigation — built in 1b (6 Dec)
- Pages are chosen from a bottom bar (Alarms, Tasks, and Notes next) instead of the top switch.
- Back on Tasks returns to Alarms; Back on Alarms leaves the app. The + button sits above the bar.

## Home — built in 1d (8 Dec, quick update 12)
- ⋯ button (horizontal dots) on each row: Skip next alarm, Skip next pre-alarm, Skip all pre-alarms
  (next ring only). Reminder wording: reminder / pre-reminder.
- After a skip the row says e.g. "Skipping Tue 7:00 AM"; undo from the same ⋯ menu.
- "Skip next" hidden for one-time items. For "Remind every day" reminders it skips only the next day.
- "Skip next alarm" also skips that ring's pre-alarms (no alarm, no pre).
- The ⋯ menu also has Duplicate and Delete.
- Agreed 8 Dec: Delete (menu or swipe) happens at once with an Undo bar for 5 s; Duplicate opens the
  copy in the editor ("Copy of alarm") and it only exists once saved.
- Built details:
  - The ⋯ sits under the switch. Swipe a row left to delete it (red underneath; let go early and
    it slides back; a quick flick also deletes). Start the swipe away from the screen's right edge,
    where Android's back gesture lives.
  - A skip is kept with the day it belongs to, not the clock time, so moving the alarm's time
    keeps it skipped. Home counts down to the next ring that will really happen and sorts the row
    by it (skip tomorrow's alarm and it moves to Later).
  - "Skip next" is offered whenever another ring follows, so a one-time reminder with "Remind
    every day" can skip its next day; it is hidden when skipping would leave nothing to ring.
  - With a skip coming up the menu offers Undo skip (not a second skip). The bar after a skip
    says what was skipped ("Skipping Tue 7:00 AM and its 2 pre-alarms") and has Undo too.
  - Skipping an alarm whose pre-alarms have started also cancels a snoozed pre-alarm of it.
  - A skipped day of a plain repeating reminder never shows up as "Not done"; a skipped day of
    "Remind every day" still counts (the other days keep reminding until it is done).
  - Logic in `src/lib/skip.ts`, tested in `tests/skip.test.ts`.

## Stage 2 tests — built 8 Dec (own APK)
Settings → Stage 2 tests: Try editors and Try voice. Darshit tries both for ~15 minutes and says which
editor feels right and whether the voice text is usable; Notes (Stage 3) is built on the answer.
- Editors (assumed: the question was left unanswered, so the recommended pair): Software Mansion's
  native editor (react-native-enriched-html 1.3: the phone's own text box, rich text, one list level,
  no undo) and TipTap in a web view (@10play/tentap-editor 1.1: nested checklists, indent, undo; the
  phone's default font for now). Same sample note (a plant visit: heading, checklist, numbered list,
  quote, long paragraph) and the same toolbar under both; switching starts both fresh. Not in the
  browser preview (placeholders there).
- Voice (Darshit chose: phone only, no account): the phone's own recognizer (expo-speech-recognition),
  live text while speaking, continuous (Android 13+). Hindi → Roman letters by the app's own rules
  (`src/lib/roman.ts`, tested: drops the unsaid "a", common words spelled as in chats, English words
  written in Hindi letters back in English), with what the phone wrote shown underneath for
  comparison. "English words in English" switch (Android 14+: the phone switches language
  mid-sentence) and an English (India) choice. The recording is kept (Android 13+) and can be played
  back. Download buttons for using it without internet; a small line lists the phone's recognizers.
- Description hanging indent: a small native module (`modules/celestial-text`) puts an indent on the
  wrapped lines of every point (they start under the point's words) and reports where each line of
  the text box is; ticks, the ticked look and swipes use those lines on the phone (the hidden copy of
  the text is only used until the first report, and in the browser preview). If the text box needs
  more height than React Native measured, it is kept tall enough. Off switch: `NATIVE_POINTS` in
  `src/editor/Checklist.tsx`.
- Results (8 Dec): the web editor won ("much better", with fixes listed under Stage 3). Voice is good
  in English (India); in Hindi + English mode, English words come out as Roman Hindi (the phone's
  language switching doesn't seem to work on his phone). Parked for Stage 4 (voice notes).

## Notes, Stage 3a "Write" — built 8 Dec (quick update, no new APK)
Follows the finalized "Celestial Notes wireframe" (v2 UI page). Agreed 8 Dec: + → Note starts in
the folder it was made in (Inbox elsewhere), changeable from the folder chip; undo and redo sit in
the editor bar; the Format panel's font is for the whole note; three quick updates (Write,
Organise, Find).
- Bottom bar: Alarms | Tasks | Notes. The + on every page (and in a note's editor bar) opens the
  designed card: Note ("Lands in Inbox" or the folder), Reminder, Alarm.
- Notes home: Folders (Inbox, then A–Z; the arrow opens subfolders in place), New folder, Recently
  deleted, counts include notes in subfolders.
- Folder screen (Inbox too): subfolders, then notes grouped Pinned / Today / Yesterday / Previous 7
  days (Inbox: weekday names) / Previous 30 days / months / years, newest edit first; notes in
  subfolders show with their path. ⋯: New subfolder (3 levels at most), Rename, Delete folder (asks;
  notes go to Recently deleted; Undo). The bottom bar stays.
- Note screen: date of the last change, Title (the first line of the editor), the folder chip, the
  text. Saves 0.4 s after typing stops and before leaving; an empty note is never kept; a new note
  says "Saved in …" on the way out. ⋯: Move to folder, Share, Delete (Recently deleted, Undo).
  Done appears while typing.
- Editor (our own page for TenTap, built from `editor-web/`, output committed as
  `src/notes/editor/editorHtml.js`; rebuild with `npm --prefix editor-web run build`):
  fits the screen width; Title / Heading / Subheading / Body; B I U S; bullets, numbers, dashes,
  checklists, nested (1. → a. → i., • → ◦ → ▪); swipe a point right / left to indent / outdent
  (Tab / Shift+Tab on a keyboard); list lines spaced like normal lines; typing shortcuts ("- ", "* ",
  "1. ", "[] ", "# ", "## ", "### "); ticking a box never opens the keyboard; links open when
  tapped while not typing; Inter, Serif or Mono for the whole note.
- Editor bar: Aa · checklist · undo · redo · +. Aa puts the Format panel where the keyboard was (same
  height; the selected words stay highlighted); a tap in the text brings the keyboard back.
- Recently deleted: days left (red from 3), from which folder; tap → Recover to its folder (Inbox if
  the folder is gone) or Delete now (asks). Erased for good after 30 days.
- Database: `notes.db` (expo-sqlite): folders, notes (HTML + plain text), a search index (FTS5),
  tombstones for erased notes; random ids, timestamps and soft deletes for Stage 6 sync. Logic in
  `src/notes/sql.ts` and `src/notes/model.ts`, tested with Node's SQLite in `tests/notes.test.ts`.
- Backups (version 2) carry notes and folders. Restore replaces alarms and reminders (with undo) and
  adds notes: none of yours is removed, and a note edited since the backup keeps your text.
- Later: 3b Organise (swipe to move, hold menu, select several, pin, favourites, side panel), 3c Find
  (search with filters and tags). Table, templates, attachments, voice, links and reminders from
  notes come with Stages 4–5.

## Notes fixes and editor additions — built 9 Dec (quick update 16)
From Darshit's check of Update 15. Agreed 9 Dec: quick write on Notes home and in folders (lands in
Inbox or that folder); the selection menu is ours, like Copy/Paste, with copy and paste without
formatting; folded headings stay folded.
- Bottom bar inside a folder: any tab, including Notes, goes to that page's home.
- Sub-points: the same space above and below every point at every level; checklist sub-points
  start under their parent's words (one box in).
- After Done: no formatting bar. A reading bar has Share (text to WhatsApp, Telegram, email…) and
  +. Tap the text to type again.
- Recently deleted: tapping a note opens it whole, read only, with Recover and Delete now.
- Quotes: "> " starts one; ❝ in the Format panel (with the lists) and in the selection menu.
- Selection menu: under selected words while typing (Android's own Copy / Paste bar stays above
  them; it can't be hidden without native code): bold, italic, underline, strikethrough, quote,
  copy, paste without formatting. Near the bottom of the screen it sits at the bottom.
  Paste with formatting stays in Android's bar for now; one merged menu needs the Stage 4 APK
  (a clipboard that keeps formatting).
- Folding: ▾ at the right end of a heading with text under it folds everything down to the next
  heading of the same size or bigger; ▸ unfolds. Moving the caret into a folded part unfolds it.
  Saved with the note, not an edit (no jump in the list, not in undo).
- #tags: gold in the text and as chips beside the folder chip. Searching by tag comes with 3c.
- Quick write: "Write a quick note…" beside the + on Notes home and in folders. Title and text,
  folder chip, Save; "Saved in …" with Undo.
- Later (noted): attachments (photo, video with a size limit, PDF/files, scans, links) and export
  as PDF or Markdown come with the Stage 4 APK.

## Notes round 3 — built 12 Dec (quick update 17)
From Darshit's check of Update 16 (8 points). Agreed 12 Dec: Ask AI opens the app with the words
ready (he taps send there); Read aloud reads from the selected words to the end of the note, with
speed choices; both, plus hiding Android's own Copy/Paste bar, come in the next APK, built soon
after this update and before Stage 4.
- Tabs remember where you were: the bottom bar is real tabs now (`src/app/(tabs)/`), and Notes keeps
  its own pages (Notes home → folder → folder → Recently deleted). Leaving Notes for Alarms and
  coming back finds the folder you left; tapping the tab you are on goes back to its first page.
  Back on another tab goes to Alarms first, as before. Notes, the alarm editor and Settings still
  open over the tabs.
- Quick note: the card uses the real note editor (title, chip, text; Aa, checklist, undo, redo; Send).
  It is made when Notes first opens and kept ready over every screen, so it opens at once with the
  keyboard up and the caret in the title (or at the end of an unsent draft). The draft stays when the
  card closes and when the app closes; the pill shows its first words. Send → "Saved in …" with Undo
  (Undo also brings the words back to the card). Voice comes with Stage 4.
- Inside a note: no + (a note's own + for a reminder about it, attachments, voice and links comes with
  Stages 4–5). After Done: no bar, just a round Share button at the bottom right.
- Lists always show a note's latest title and text: every list loads again when it comes back into
  view, and when a note's page closes.
- Folders: a Folders section with "New folder" in every folder that can hold more (three levels).
  Colours: ten ready ones plus a colour wheel with a brightness bar, picked when making a folder and
  under ⋯ → Name and colour. Folder icons wear their colour (a very pale one is darkened to be seen).
  The naming sheet now raises the keyboard by itself.
- Search the web: 🔍 in the selection menu opens Google for the selected words in a sheet from the
  bottom (drag the top up to read more, down to close; results open inside it; "Open in browser"
  takes the page to the phone's browser; Back goes back a page, then closes).

## Next APK (agreed 12 Dec) — after quick update 17
- Hide Android's own Copy / Paste bar in notes, so only our menu shows; our menu gains Cut, Paste
  with formatting and Select all (needs a clipboard module that keeps formatting).
- Ask Claude / ChatGPT / Gemini / Perplexity: hands the selected words to that app's message box
  (Android share to the app); he taps send there. None of these apps can be sent to directly.
- Read aloud: from the selected words to the end of the note, with speed choices (0.75× to 2×) and
  stop; needs the phone's speech engine.

## Notes round 4 — built 12 Dec (quick update 18)
From Darshit's check of Update 17 ("everything is functional"). Agreed 12 Dec: the note's + shows
everything, attachments greyed until they work; the next APK also carries Stage 4's native parts
(photo/video and file pickers, page scanner, voice recording) so attachments arrive as quick
updates; six ready colours: Gold, Red, Green, Blue, Purple, Navy.
- Folder colours on one line: the six, then the colour wheel.
- Bar under a note while typing: Aa · checklist · quote · move left · move right · table · undo ·
  redo · blue +. Move left/right shifts whole paragraphs (24 px a step, six at most; Tab and
  Shift+Tab on a keyboard); in a list it makes or undoes a sub-point; in a table it goes cell to
  cell. Table: 3 × 3 with a heading row; while the caret is in it, + Row, + Column, − Row,
  − Column and a bin sit above it; never wider than the page. The quick note has the same bar with
  Send. Templates come with Journal (Stage 5).
- Quick note: ⤢ at the top right opens it as a full note (saved where the chip says, caret at the
  end; an empty card opens a new note there). It grows up to the top of the screen before the
  writing scrolls inside it (the page no longer scrolls itself while the card can still grow).
- The note's blue + (typing bar, and floating beside Share after Done): Reminder about this note
  and Alarm about this note open the usual editor with the note's title and keep a link
  (`Item.noteId`, kept in backups): the note shows a blue chip with the next time (tap to change
  it), and the editor shows the note (tap opens it, unless the editor was opened from that note).
  Link adds a web address to the selected words or at the caret. Photo or video, Scan a page,
  File or PDF and Voice note are listed greyed ("Coming soon").
- Hold a folder on Notes home or inside its parent folder: New folder inside, Name and colour,
  Delete folder (the same as ⋯, which stays).

## Tab headers — built 12 Dec (quick update 19)
Darshit: the headers differed (Celestial on Alarms and Tasks, Notes on Notes, no Settings on Notes);
the app's name isn't needed. Now every tab has the same header: its own name on the left, Settings
(⚙) on the right; a page's own buttons go just left of ⚙ when it has any. The logo and "Celestial"
are gone from the top; Notes lost its ⋯ (its only item, New folder, is in the Folders line).

## Selection menu, Read aloud, Ask AI and Stage 4's native parts — built 12 Dec (APK)
The APK agreed on 12 Dec (one install). Android's own Copy / Paste bar no longer shows in notes:
`patches/react-native-webview+14.0.1.patch` gives the editor's web view an action mode that draws
nothing when its menu items are `QUIET_MENU` (protocol.ts), and tells the page instead
(`window.celNativeMenu`). Other web views (the search sheet) keep Android's bar.
- Selected words: our menu, above them when there is room (else below, else at the bottom), in two
  rows — Cut · Copy · Paste · Paste plain · Select all, then B · I · U · S · quote | Search ·
  Read aloud · Ask AI. In the title the formatting is greyed out.
- A caret alone (hold an empty spot, or tap the caret's handle — where Android offered Paste):
  Paste · Paste plain · Select all | Read aloud.
- Copy and Cut keep formatting (the page copies itself; if that fails the app puts HTML on the
  clipboard with expo-clipboard). Paste keeps formatting when the clipboard has it (bold, lists,
  links, tables, from a note or from Chrome/Gmail); Paste plain never does; the title always takes
  plain text. Android 12+ shows its own "Celestial pasted from your clipboard" note on Paste, and
  13+ its own "Copied" (ours shows only on older phones).
- Read aloud: from the selection or caret to the end of the note, line by line; Hindi lines in a
  Hindi voice, the rest (English, Hinglish) in Indian English, offline voices first. A pill under
  the header: pause / go on (from the word it stopped on), line n of N, speed 0.75× – 2× (tap to
  change, remembered), stop. It keeps reading after leaving the note. Web addresses are read as
  the site's name.
- Ask AI: a sheet with the words and Claude, ChatGPT, Gemini and Perplexity (installed first, with
  their own icons; the one used last leads). Tap one: it opens with the words ready (Android share
  to that app); not installed → Play Store. The apps are listed in app.json (`withAppQueries`) so
  Android lets Celestial see them; `CelestialText.sendText` hands the words over.
- Stage 4's native parts, used by notes in later quick updates: photo/camera picker, file picker,
  Google's page scanner (`modules/celestial-scan`, ML Kit from Play services: edges, straightening,
  several pages, JPEGs + one PDF), voice recording (also with the screen off, with a notification),
  PDFs from pages (expo-print) and the share sheet for files (expo-sharing).
- Settings → Tests → Try phone features: one button for each of these, to check them on the phone.

## Notes 3b "Organise" — built 12 Dec (quick update on the APK of 12 Dec)
Agreed 12 Dec: swipe left deletes and right moves; holding a note opens a menu; favourite folders
as two tiles a row (with note counts); keep the side panel, opened by a button and by a left-edge
swipe, listing pinned notes, folders, tags and Recently deleted without counts, plus New folder and
Settings.
- Note rows (Inbox, folders, a tag's list, pinned on Notes home): swipe left → Recently deleted
  with Undo; swipe right → the folder picker, "Moved to …" with Undo (`src/ui/SwipeRow.tsx`).
- Hold a note: Pin in folder / Unpin, Pin to Notes home / Unpin, Move to folder, Share, Select
  several, Delete (`src/notes/noteActions.tsx`).
- Select several: ticks on the rows; the header shows Done, "n selected" and Select all; Move,
  Pin (Unpin when all are pinned; on Notes home it unpins from there) and Delete take the tab bar's
  place; Back ends it.
- Pins: a Pinned section at the top of a folder (notes pinned in it) and of Notes home.
- Favourites: Add to / Remove from favourites in a folder's hold menu and ⋯; tiles in the order
  added, above Folders on Notes home; tap opens, hold gives the folder's options. Inbox is never a
  tile (it was marked favourite in the database from 3a; that is ignored).
- Side panel (`src/notes/SidePanel.tsx`): the panel button sits left of "Notes" on Notes home and
  at the top right of folders, a tag's list, Recently deleted and notes. Pinned notes, Favourites,
  Folders (with New folder), Tags (tap → that tag's notes, `notes/tag`), Recently deleted,
  Settings. Tap outside, Back or a swipe to the left closes it. From inside a note, a folder, tag
  or Recently deleted closes the note first (it saves). The left-edge swipe works on Notes home,
  folders, tags and Recently deleted (not inside a note, where it would catch taps at the start of
  lines); with Android's swipe navigation the system keeps that edge for Back, so the button is the
  way in there.

## His check of build 20 + Update 21 — built 13 Dec (APK, build 22 or later)
Agreed 13 Dec (Read aloud keeps going when you leave the note; PDFs save to a phone folder or are
shared, saving inside a note comes with attachments; Scan to PDF in the + menu; nested pins pick
their folders from a list).
- Text menu: Cut, Copy, Paste, Paste without formatting (clipboard with a T) and Select all (dashed
  box) are icons now. The quick card's menus leave out Read aloud.
- Read aloud v2: ⋯ → Read aloud reads the whole note (title first); the menu's speaker reads from the
  words or caret to the end. One sentence at a time, the next handed over as one starts (no gaps).
  The sentence being said is lit softly and the word strongly; the page keeps them about a third down
  the screen. Touching or scrolling the note stops that; 4 quiet seconds later it goes back. The note
  can't be edited while it is read; ✕ ends it. Leaving the note keeps it reading; opening the note
  again shows the highlight where it is. A bar at the bottom (above the Alarms/Tasks/Notes bar on
  those pages, which lifts the + and the quick-note pill): ⏯, speeds 0.75 1 1.25 1.5 2, ✕. It
  steps aside while typing or with the keyboard up; an alarm ringing stops reading.
  Page: `editor-web/src/read.ts` (commands `read`, `readMark`, `readResume`, `readEnd`; message
  `cel-read {start, blocks}`). App: `src/lib/readAloud.ts` (sentences, and where each spoken
  character is in its line), `src/ui/ReadAloud.tsx` (engine and bar).
- Pins: a note in a subfolder can be pinned in its own folder and/or any folder above it (hold →
  "Pin in folder…" lists them with a pin each; top-level notes still pin with one tap). Stored in
  `note_pins` (database version 2; old pins carry over; moving a note drops pins in folders that no
  longer hold it). Backups carry `pinnedIn`; older backups' `pinFolder` still restores.
- Side panel: folders start closed every time the app starts and stay as you leave them while it
  runs (the same on Notes home); Tags is a closed section; a search box at the top finds notes (word
  starts in title, words and tags), folders and tags (attachments join in Stage 4; filters in 3c).
- New folder asks where: "In Notes (top level)" or any folder with room for one more level; it
  starts at the folder you are in.
- Scanner rewritten the way Expo's own camera module opens Google's scanner (activity-result
  registry); a failure now says what failed and where. Build 20's scan failed with a bare
  NullPointerException when opening.
- Scan to PDF (+ menu → Scan to PDF, `src/app/pdf.tsx`): the scanner takes pages from the camera or
  photos; its last screen reorders, deletes, crops, turns and filters them. Then a name, Save to
  phone (a folder chosen once, e.g. Documents; Change folder), Share (named copy) and Open.
- Try phone features: crop after picking or taking a photo; Open for a picked file; Scan to PDF.

## His check of build 22 — built 13 Dec (APK, build 23)
- Scanner: build 22 still failed with a NullPointerException; the error now named the code, and the
  APK itself showed why. Release builds shrink code with R8 (on by default in Expo 58), which had
  stripped ML Kit's `CommonComponentRegistrar` (listed in the manifest, built by reflection) of its
  constructor and its `ComponentRegistrar` interface; ML Kit registered nothing and the scanner's
  logger got a null `SharedPrefManager`. `plugins/withKeepRules.js` keeps ML Kit, Firebase
  components and Google's datatransport, and turns off renaming (`-dontobfuscate`) so error reports
  keep real names. Build 20's failure was the same.
- Read aloud bar: ⏯, the note's title ("Reading aloud · tap to see"), the speed as one chip (tap →
  a list from 2× down to 0.75×, current ticked), ✕. Tapping the title goes back to that note at the
  words being read: from a tab or another note it opens the note (another note closes first and its
  Back is kept); inside the note it scrolls back and follows again (`readFollow`). Deleting the note
  being read (⋯, swipe, hold or select several) stops the reading.

## Highlights in notes — built 13 Dec (quick update on build 23)
Agreed 13 Dec: yellow first, four more to switch to; a note on a highlight shows as a small mark
after it, tap to read or edit. PDF highlights come with Stage 4's PDF viewer, saved inside the PDF.
- The text menu's first row starts with a highlighter (greyed in the title; not in the quick card).
  Tapping it marks the words yellow, puts the caret after them, and opens the highlight's menu:
  five colour dots (yellow, green, blue, pink, purple), Note, Remove.
- Tapping a highlight opens that menu. While reading (not typing) the tap doesn't raise the keyboard;
  while typing the caret goes there first. A deleted note's highlights don't open a menu.
- A highlight with a note gets a small round mark in its colour after its last word; tapping it (or
  Note in the menu) opens a sheet with the highlighted words and the note to write, edit or delete
  (read-only in a deleted note). An empty note removes it.
- A highlight across several lines is one highlight (its parts share an id); pasted highlights get
  new ids. Saved in the note's HTML as `<mark class="hl" data-hl data-color data-note>`
  (`editor-web/src/highlight.ts`; sheet `src/notes/HighlightNoteSheet.tsx`).

## 3c Search and Find in note — built 13 Dec (quick update on build 23)
- Notes home has a Search box at the top; it opens the Search screen (`(tabs)/notes/search`, in the
  Notes tab so the bottom bar stays). The side panel's search ends with "Search with filters",
  which opens the same screen with its words.
- Results update as you type: notes whose titles, text, tags or notes on highlights have words
  starting with what you typed (`searchNotes` in sql.ts: the FTS index, now with an `extra` column
  for highlight notes — database version 3 adds it and rebuilds the index; a scan when there's no
  index). The matched words are bold in a snippet; the folder is shown under each note.
- Filter chips (each clears with its ✕): Folder (with the folders inside it; the folder picker
  without New folder), Date edited (today, last 7 or 30 days, this year, or two days picked on the
  calendar), Has (checklist, link, highlight, table, reminder or alarm made from the note), Tags
  (all chosen tags). Order: best match (with words), newest or oldest edit. Without words, the
  filters list every note they allow. Recent searches (last 8) show when nothing is typed;
  a search is remembered when you open one of its results.
- Opening a result opens Find in note with the words. Find in note is also in a note's ⋯ menu:
  a bar under the header with the words, "2 of 7", up and down, Done; every match lit softly, the
  current one strongly and scrolled into view; the whole phrase, or each word when the phrase isn't
  there (`editor-web/src/find.ts`, commands `find` / `findStep` / `findEnd`, message `cel-find`).
- Saving: recolouring a highlight or folding a heading isn't an edit (the note doesn't jump to the
  top); writing a note on a highlight is.

## Stage 4's native parts — built 13 Dec (APK, GitHub release "Celestial build 26", apk-d7704852cfd4)
- `modules/celestial-ocr`: Google's text recognition on the phone (ML Kit, the Google Play services
  versions: the Latin and Devanagari readers download through Play services on first use, about
  260 KB each in the app). `read(uri, 'latin' | 'devanagari')` gives the text and every line and
  word with its box; while Play services is still fetching a reader it rejects with
  `ERR_OCR_UNAVAILABLE` (try again later). Kept from the code shrinker by `com.google.mlkit.**`.
- `expo-image-manipulator` (~58.0.16): photos in notes are shrunk to about 2000 px.
- Try phone features → "Read words in a picture": picks a picture, shrinks it (sizes before and
  after) and reads it with both readers (time and the first words of each).

## Stage 4b: photos, scans, files and voice in notes — built 13 Dec (quick update on build 26)
- The note's blue + has "Add at the caret": Take a photo (camera, then crop), Choose a photo
  (gallery, then crop), Choose several photos (no crop: the picker can't crop several; in the order
  picked), Scan pages (Google's scanner → one PDF card; its words are read for search), File or
  PDF (several at once), Record a voice note, Dictate.
- Where they go: at the caret; mid-line the line splits there; at the end of a line, after it with
  an empty line to keep writing; on an empty line they stack above it; from the title, just under
  it; in a note never tapped into (opened to read, or a voice/photo note just made), at the end.
- Photos show in the note (a 1200 px copy, asked for only when near the screen); tap → the photo
  viewer (`/photo`: swipe sideways, pinch or double-tap to zoom, share, remove). A photo whose file
  isn't on the phone says so. PDFs and files are cards (tap opens the phone's app for them; the
  in-app PDF viewer is 4c). Voice notes play inside the note with a moving bar; Read aloud pauses.
- Each card's ⋯: View/Open/Play, Share, Save to phone (not photos), Rename (not photos), Remove
  from note (Undo in the toast; the file goes when the note is closed). It also says whether search
  can find the words in a scan or photo yet.
- Record: a card with the time, a moving level, Pause, Done and Discard (asks if over 3 s); keeps
  recording with the screen off; Back = Done. Mono AAC 64 kbit/s (about 0.5 MB a minute).
- Dictate: a bar in place of the bottom buttons: Hindi/English chip (remembered; Hindi comes out in
  Roman letters, with English words in English where the phone can), the mic (tap to stop or go
  on), Done. The words being heard show grey at the caret, each finished phrase is typed with a
  space before it and a capital to start a sentence (page `dictate.ts`). The recording becomes a
  voice note after that line (Android 13+).
- Yellow +: Voice note (recorder first) and Photo note (camera first), landing where Note lands;
  backing out with nothing kept leaves no empty note. Scan to PDF: "Add to a new note" (Inbox).
- Search's Has filter: Photo, PDF or scan, Voice note, Other file. A note's plain text names its
  attachments ("Photo", "Voice note 0:42", a file's name), so lists show them.
- Files live in the app's storage (`notes-files/`); removed from a note → gone when the note
  closes; note erased for good → its attachments and files go; 5 s after start, stray files and
  attachments of vanished notes are cleared, restored photos get their shown copy, and waiting
  scans/photos are read.
- Settings → Notes → Keep original photos (off: 2000 px, about a tenth of the space).
- Backups are one .zip (`src/lib/zip.ts`, our own small writer/reader, stored not compressed):
  `backup.json` (the same text as before) + `files/<id>.<ext>`. Back up → Share or Save to phone
  (folder chosen once, shared with Scan to PDF; `src/lib/phoneFolder.ts`). Restore → Choose backup
  file (.zip, or an older text backup) or paste; notes' files come back with it.

## Stage 4c: PDF viewer, words in scans, Share to Celestial, Make text — built 14 Dec (APK, build 29)
Agreed 14 Dec: one APK with all of it, then one test pass.
- PDF viewer in Celestial (`/pdfview`, PDF.js 6.5 in a web view; page source `pdf-web/`, built into
  `src/notes/pdf/pdfViewerHtml.js`). Opens from a PDF card (the ⋯ sheet also has "Open in another
  app") and from Scan to PDF's Open. Top bar: back, name, page chip (tap: all pages as a grid, tap
  one to go there), Find (shared Find bar: count, next/previous, Hindi too), ⋯ (Read aloud from this
  page, Find words, Pages, Share, Save to phone, Open in another app). Pinch to zoom, links open in
  the browser. Back closes the grid or Find first.
- Highlights: select words → our menu (Android's text bar hidden): five colour dots (yellow, green,
  blue, pink, purple), Note, Copy, Read aloud. Tap a highlight → its colour dots (current marked),
  Note / Read note, Remove. A note on a highlight shows a small mark; tap the mark to read or edit
  it (the same note sheet as in notes). Saved inside the PDF itself (standard Highlight with its
  note, so other PDF apps show them) 1.5 s after each change and before leaving; the file is
  checked to reopen with every page before it replaces the old one. The note's search finds the
  highlighted words and their notes; Search → Has → Highlight includes notes whose PDFs have
  highlights; the ⋯ sheet says how many.
- Read aloud from a page or a selection: the same reading bar; the words being said are marked on
  the page and followed; the bar's title brings you back to the PDF.
- Scans get their read words written into the PDF as invisible text over the picture (English and
  Hindi, Noto Sans Devanagari, letters kept in typing order so copying gives the same words), so
  the words can be selected, highlighted, found and searched — here and in other apps. Done in the
  background by a hidden tools page (`pdf-web/src/scanWords.ts`, pdf-lib) after the words are
  read, at start for older scans, and right before a fresh scan opens in the viewer. About 5 KB a
  scan. Settings → Notes → "Put read words into scanned PDFs" (on; shows the space used); off takes
  them out again (to within a few bytes of the original). Database version 5: attachments get
  `marks` (a PDF's highlights) and `words_added` (bytes the words added).
- Share to Celestial / Open with Celestial (`modules/celestial-share`, intent filters in app.json):
  PDFs, photos, voice messages and other audio, text and links → a new note in Inbox, which opens.
  Files are copied in at once (content:// only, up to 300 MB each); a link's page title becomes the
  note's title; shared audio becomes a voice note card.
- Make text (voice card ⋯ → Make text): the recording is turned into 16 kHz mono WAV
  (`modules/celestial-audio`, any audio the phone plays) and read by the phone's speech recognition
  from the file (Android 13+; on the phone when the language is downloaded, else online), in the
  Dictate language (Hindi in Roman letters). The words go right under the card: a small heading
  "Text" (folds just this text, open by default) and plain paragraphs (`data-of` marks them; new
  lines typed inside belong to it; making it again replaces it). Keeps going if the note is closed;
  the text goes in when it next opens. A pill shows "Making text… 40%".

## Round A: his check of build 30 — built 14 Dec (quick update on build 30)
- Words in photos and scans: when reading fails, the ⋯ sheet now says "Couldn’t read its words
  (Settings → Problems says why)" instead of "No words found" (new `failed` read state, kept in
  backups), and photos and scans get "Read its words again" (a scan only while its page pictures
  are kept; else it says to scan again). The cause of his "No words found" is still unknown: the
  emulator has no Play-services text reader to test with (module version 0), so his phone has to
  tell us (Try phone features → Read words in a picture, and Problems → Send report).
- New alarm: the timeline opens with now at the left edge (future to the right); editing an
  existing alarm or a copy is unchanged (`TimelineSlider fromNow`).
- A note always has an empty line under a last photo, file, PDF, voice card or table to type on
  (`editor-web/src/trailing.ts`; also when an old note opens). That line doesn't count as an edit.
- Make text: two rows, "Make text (English)" and "Make text (Hinglish)"; the heading is "Text from
  voice note"; in Hinglish about 250 common English words that come back in Devanagari are written
  in English letters (`src/lib/roman.ts`).
- Note's +: one "Photo" row (tap = gallery, one or many; camera button on the row = take a photo).
  Both + menus: no second lines, blue = alarm/reminder, yellow = notes, a thin line between groups,
  the most used at the bottom. Outside +: Alarm, Reminder | Note, Voice note, Photo note, Scan to
  PDF (bottom up). Note's +: Photo, Voice note | Alarm, Reminder | Dictate, Scan, File or PDF, Web
  link (bottom up).
- Note lists (Notes home and folders): bold section titles; each section in a rounded card;
  Pinned on soft yellow with a pin icon; a small square on the right of a note's row: its first
  photo, else a PDF, voice or file tile (only attachments still in the note; never crashes the
  list, falls back to the full photo, then a tile).
- Photo ⋯ → "Show as small card" / "Show as photo" (the card shows the picture small with its name
  and size; saved in the note as `data-display="card"`, not counted as an edit).

## His check of Update 31 — built 14 Dec (quick update 32 on build 30)
- PDFs coming back from the PDF pages in more than one piece (over ~1.2 MB) were written with a
  piece missing ("[write] Cannot convert 'undefined' to a Kotlin type", 22 times in his report):
  `Pieces` used `every()`, which skips the empty slots of `new Array(n)`, so one piece of three
  looked like all of them. Now pieces are counted (`src/notes/pdf/pieces.ts`, tests/pieces.test.ts)
  and `writeOver` refuses a missing piece before writing. Fixes putting read words into bigger
  scans and saving highlights in PDFs over 1.2 MB. That error only happens after words WERE read,
  so the reader works on his phone, at least for scans.
- Make text never replaces: every Make text adds a new heading + text after the voice note's
  earlier text; the heading says the language ("Text from voice note (English)" / "(Hinglish)";
  `textTitle` in makeText.ts). Each heading folds only its own text. (His choice, 14 Dec: "Never
  replace, add a new block".)
- Selection (editor-web extras.ts + menuPlace.ts): a quick tap while words are selected clears them
  and puts the caret where the finger was (Android keeps words selected on a tap and only toggles
  its bar; no Paste bar pops up from that tap). The menu never covers the first/last line of the
  words or the 38 px under them (the handles): above, else below under the handle, else top or
  bottom of the screen, else the gap between the handles. Selection changes with no finger on the
  page (a handle being dragged) keep the menu hidden until they settle (600 ms; 220 ms after a
  touch). Page test /tmp/harness/test16.py.
- Still open: "No words found". Asked him for Try phone features → Read words in a picture, and
  where he saw it (photo ⋯, scan ⋯ or Search) + Read its words again on that item.

## Round B part 1: link boxes and PDF quotes — built 14 Dec (quick update 33 on build 30)
- Link boxes (`editor-web/src/linkbox.ts`, node `linkBox`, `<div class="lb" data-link-box
  data-url>`): a link pasted alone on an empty top-level line becomes a box (also when the
  keyboard's clipboard types it in at once: handleTextInput ≥ 10 characters); a link inside words
  stays a link. Box: picture left (56 px), title (2 lines), one line about it, the site; tap opens
  it (phone's browser until Celestial's browser comes), ⋯ → sheet (`LinkBoxSheet.tsx`, root
  layout): Open in phone's browser, Copy link, Share, Show as link (title as the link's words),
  Refresh preview, Delete. Caret in a link → bar Open · Show as box · Copy (a link that is the whole
  line becomes a box in its place; inside words, the box goes on the line after). The note keeps
  only the address; its plain-text line is the site (never changes, so a preview arriving isn't an
  edit). Shared text: a link alone on a line arrives as a box (`shareText.ts`).
- Previews (`src/notes/linkPreview.ts`, parser `linkMeta.ts` + tests/linkMeta.test.ts): on the
  phone; asked as WhatsApp first, then as a phone browser (XHR, stops at the headers for anything
  that isn't a web page or is over 4 MB), YouTube via oEmbed, last a hidden web view
  (`LinkPeek.tsx`, 15 s, http(s) only, waits past "Just a moment…" pages). Open Graph → Twitter →
  JSON-LD → Amazon's product title/picture → <title>/description → site icon; site names cut from
  titles. Picture kept small (320 px JPEG) in `link-previews/`; preview kept in the notes database
  v6 table `link_previews` (search finds a note by its boxes' titles, words and sites; the notes'
  `extra` is refreshed when a preview arrives, without moving them). Failed pages retried after 30
  minutes or on Refresh.
- PDF quotes: the viewer's selection menu and a highlight's menu get "Add to note" (only for a PDF
  kept with a note; selection: highlighted in yellow and added); ⋯ → "Add all highlights to note"
  (saved first, page order). Quote = blockquote (`data-of=<pdf id>`) with the words + a small
  source line "— Rates.pdf, page 4" (`data-qsrc="pdf:<id>:<page>"`) + a line for thoughts (the
  highlight's note, if any); under the PDF's card after what is already there; no card → at the
  end. Tapping the source line while reading opens the PDF at that page (`pdfview?page=`). Into
  the note now if it is open, else when it next opens (`src/notes/noteInbox.ts`, shared with Make
  text). Page tests: /tmp/harness/test17.py; viewer test /tmp/pdfh/t4.py.

## Round B part 2: Celestial's own browser — built 14 Dec (quick update 34 on build 30)
- `/browse` (src/app/browse.tsx, root route): ✕ and the page's title + site on top, a thin
  progress line, ⋯ = Highlights on this page (n) / Open in phone's browser / Copy link / Share /
  Reload; Android Back = the page before. Other apps' links (mailto, tel, WhatsApp, Play Store)
  go to their apps. Opens from link boxes, links tapped in a note (while reading), Look up's "Open
  in browser", and web quotes' source lines (scrolls to the highlight).
- In the page (`src/notes/web/pageScript.ts`, injected; Android's text bar off via QUIET_MENU):
  selected words → our menu (5 colours = highlight; Add to note; Copy; Look up; Share); tapping a
  highlight → colours / Add to note / Remove; the page's own text boxes get Cut / Copy / Paste /
  Select all (Paste from the app's clipboard). Highlights are drawn with the browser's highlight
  layer (the page isn't changed) and kept in the notes database v7 `web_highlights` (words + 32
  letters before/after; found again by them, the right one when the words repeat; re-found when
  the page changes under them); in backups (`webHighlights`). Not found → listed as "Not found on
  the page now".
- Add to note: a quote ("— Page title · site", tap = the page at that highlight) into the note the
  page was opened from, under its link box (`lb:<address>`) or the line with its link
  (`link:<address>`), after earlier quotes; opened without a note (Look up) → "Add to which note?"
  (New note — named after the page, the quote in it — or the 8 last edited); later quotes from that
  browser go to the same note. Tests: /tmp/web/t1.py (page script), /tmp/harness/test18.py.

## His check of 33/34 + templates — built 15 Dec (quick update 35 on build 30)
- Links in done mode: a tap on a link, a quote's source line or a highlight opens it while the
  keyboard is down (the app tells the page: `kb` command, `editor-web/src/typing.ts`); with the
  keyboard up and the caret in the note it places the caret. Link taps are caught by our own
  touchend listener (ProseMirror's is passive, so cancelling never worked and the tap also focused
  the note). Coming back to a note with the keyboard down, it goes back to reading (blur).
- Tap rule (notes, PDFs, web pages, Look up): a tap on the selected words keeps them and shows
  their menu (the tap is cancelled: no caret, no link followed); a tap elsewhere lets them go (in a
  note the caret goes there; on a highlight in a PDF/web page its menu opens). While the words keep
  changing with no finger on the page (a handle dragged), the menu waits until they settle (600 ms).
- A handle dragged into the last 56 px of an edge scrolls (notes and web: up/down; PDFs: also
  sideways when zoomed), 3–18 px a frame by depth; each change keeps it going 450 ms
  (`editor-web/src/edgeScroll.ts`, shared by the PDF viewer; plain-JS copy in the page script).
- PDF pinch keeps the selection: saved (page + place in its words) when the first finger lands, put
  back after the zoom redraws the pages (and its menu shown).
- Same menus in PDFs and web pages: colours / Note · Copy · Look up / Add to note · Share (PDF:
  + Read aloud; Add to note only for a PDF in a note); a highlight: colours / Note|Read note ·
  Remove / Add to note. PDF Look up → the Look up sheet (Add to note there goes under the PDF's
  card); Share → "“words” — Name.pdf, page N". Menus are measured with the full width free (they
  were squeezed onto two lines near the right edge).
- Web highlights have notes (DB v8 `web_highlights.note`, backups too): Note on selected words =
  yellow highlight + the note sheet; a highlight with a note gets a small mark at its end (tap =
  read it); Add to note puts the note as the thought line under the quote.
- Look up sheet = the browser's page menus (shared hook `src/notes/web/useWebPage.tsx`; store in
  `src/ui/webSearchStore.ts`, `openWebSearch(query, target)`). Add to note goes: from a note →
  under the line the words were looked up from (`quotes` with `of: 'lookup'`; the page remembers
  that line, mapped through edits, `quotes.ts`), from a PDF → under its card, from the browser →
  its note; else "Add to which note?". Open in browser keeps the same target.
- Templates: Templates folder (kind `templates`, id `templates`, last in every folder list, no
  folder actions, no folders inside), made once with starters Meeting, Call, Daily review, Book
  (`src/notes/templates.ts` STARTERS, `ensureTemplates` on opening the DB). Templates are ordinary
  notes, kept out of search (unless searching in Templates), tags and recent notes. A new empty
  note shows "Start from" chips (most used first, `templateUse.ts`) until something is written;
  yellow + → From template opens the list first. Note's + → Template: each template (All of it) and
  its parts (top-level headings with what is under them) go in at the cursor (in place of an empty
  line, else after the caret's line; from the title or a note only being read: at the end).
  {date} {time} {day} filled in when used; files left out, boxes unticked, highlight ids renewed.
  ⋯ → Save as template copies the note into Templates. The caret goes to the first line to fill (an
  open title like "Book: ", a "With: " line, an empty line). Tests: tests/templates.test.ts,
  notes.test.ts, /tmp/harness/test19.py, /tmp/pdfh/t5.py, /tmp/web/t2.py.


## His check of Update 35 + linking — built 18 Dec (quick update 36 on build 30)
(The first pass, 15 Dec, was lost when the workspace reset before it was pushed; redone 18 Dec on
branch `wip/update-36` from the plan, then merged.)
- Folder lists: Templates and Recently deleted sit in their own card under the folders (Notes
  home); in the side panel Templates moved below the line with Recently deleted; in the Move to /
  Save in list Templates is under a grey band after New folder. Inbox stays first among folders.
- "Start from" template chips show whenever a note is completely empty, in the full note and now
  the quick card (top of the card): gone with the first letter, back when everything is cleared.
  Empty = no title, no words, nothing else (photo, file, link box, table, list, note link or
  checkbox all count) — `isEmptyDoc` in `editor-web/src/kit.ts`.
- Quick card bar: a Template button (between table and undo) → "Add from a template" → the part
  goes in at the cursor. Bar buttons can be 34 px so the 9 fit.
- Template sheets: search box (shared `src/ui/SearchField.tsx`, also the folder list's); "Add from
  a template" has Most used on top (the 4 parts or whole templates put in most, then last used;
  appStorage `notes.templatePartUse`, `mostUsedParts` in templates.ts). Templates below in order of
  use (a part's use counts for its template).
- Dictate = text only (no recording kept, no voice note added).
- Bug found by the new page tests: link boxes were the first kind of block (priority 1001), so
  ProseMirror made an empty link box wherever it needed a blank line (select all → delete). The
  node has no priority now; its paste/tap plugins go first through `LinkBoxPlugins`.
- Linking notes: note's + → Link to a note (yellow, just above Reminder/Alarm) → `LinkNoteSheet`:
  search + edited last (not this note, not templates); › shows a note's parts (top-level headings,
  `sectionsOf` in `src/notes/links.ts`), a part can be linked. A part linked for the first time
  gets a link id written into its heading in the DB (`setSectionId`, no edit time change).
  - The link = an inline chip `<span class="nl" data-note-link="id" data-section="sid">words</span>`
    (`editor-web/src/noteLink.ts`): shows the note's current name (page asks `cel-nl-need`, app
    answers `nlData`; also re-sent when the note comes back into view); grey if the note is in
    Recently deleted (opens read-only) or gone ("That note was deleted for good.").
  - Keyboard down: a tap opens the note (`cel-nl-open`) at the part (`goTo`: unfolds, scrolls near
    the top, flashes; link: a third down). While typing: caret goes after the chip and a bar shows
    Open · Remove (same look and rule as web links). Inserted at the caret with a space each side;
    from the title or a note only being read: at the end.
  - Every top-level heading gets a link id `data-sid` (`editor-web/src/sections.ts`) on opening and
    when headings appear; not an undo step; `saveNote` ignores it when deciding whether the note
    changed. `forNewNote` strips them (templates).
  - "Linked from" under the note (`editor-web/src/backlinks.ts`, mode note only, hidden while
    typing): notes linking here (not deleted, not templates; `backlinksOf`, newest first) with the
    line the link is in (`linkContext`); tap → that note at the link.
  - Opening a note that is already open further back goes back to it (`openNoteLink` in
    `src/notes/openNote.ts`: note screens register their route key → note id; jump store for the
    spot) — two open copies of one note could overwrite each other's edits.
- Tests: tests/links.test.ts (new), templates.test.ts (+4), notes.test.ts (+1); page tests now in
  the repo: `npx tsx tests/page/make.ts && python3 tests/page/test36.py` (75 checks; the old
  /tmp harness tests 1–19 were lost with the workspace).

## His check of Update 36 (all working) — built 18 Dec (quick update 37 on build 30)
- Every number wheel can be typed (`src/ui/wheelTyping.ts`, `WheelGroup typing`): a tap on the
  band brings up the number keyboard; digits fill the group's numbers in order, like the iPhone —
  time: hour then minutes ("730" = 7:30, "1030", "155" = 1:55; AM/PM stays); snooze: minutes then
  times; Repeat every, How many (lead), Rounds, Gap: one number. Values outside a list snap to the
  nearest allowed one (snooze 40 → 45). The band gets an outline and a line marks the number the
  next digit goes to; turning a wheel or closing the keyboard ends typing; Done also closes the
  panel (what a tap on the centre value used to do).
- Timeline on a new alarm/reminder: now sits 64 dp in from the left edge (was 14).
