# Agreed for the next build (23 Nov 2026)

Agreed in chat; not built yet. Ships in one APK together with the next phase (native changes).

## Wheels (all of them)
- Numbers must land exactly in the centre band. Cause: Android truncates `snapToInterval` to whole
  pixels while rows are fractional pixels tall; looping wheels sit ~1,200 rows deep, so the snap grid
  drifts. Fix: own wheel physics instead of list snapping.
- Momentum like iPhone: keeps spinning after release and slows by friction; fast/long flick spins
  longer; always lands exactly on a row; click per row while coasting.

## Timeline
- Tap anywhere (not the grey past) moves ◆ there, rounded to 5 min; the wheel follows.
- Hold 1 s before ◆ adds a pre-alarm there (ring fills while holding, buzz at 1 s).
- Hold 1 s on an added pre-alarm removes it.
- Dragging ◆ and pulling ◀ unchanged. Added pre-alarms keep their distance from ◆.
- A 1 s hold after ◆ does nothing.

## Keyboard and description
- react-native-keyboard-controller (KeyboardAwareScrollView): focused field scrolls above the
  keyboard, extra bottom space while the keyboard is open, any tapped field or row scrolled into view.
- Enter in a list makes the next point right below at normal spacing, focused, no jump to the top
  (don't insert a line break; handle Enter as "next point").
- Editor refreshes while open, so Date flips from Today to Tomorrow when the chosen time passes.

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

## Ringing screens v2 (agreed 6 Dec, build later, quick update)
- Slide to stop, Snooze and Mark done 1.25× the old size (80 dp), not 2×.
- The Celestial logo replaces the sun/moon icon at the top.
- Cleaner, more elegant layout: three directions on the design canvas "Celestial ringing screens
  redesign" (A calm night, centred; B editorial, left-aligned; C daylight). Darshit picks one;
  built when convenient, as a quick update (app code only).

## Custom repeat
- One wheel with two columns, number and unit (days / weeks / months / years), replacing the separate
  Frequency field. The "On" part (weekdays, dates, months) follows the unit.

## Navigation
- Pages are chosen from a bottom bar (Alarms, Tasks, and Notes next) instead of the top switch.

## Home
- ⋯ button (horizontal dots) on each row: Skip next alarm, Skip next pre-alarm, Skip all pre-alarms
  (next ring only). Reminder wording: reminder / pre-reminder.
- After a skip the row says e.g. "Skipping Tue 7:00 AM"; undo from the same ⋯ menu.
- "Skip next" hidden for one-time items. For "Remind every day" reminders it skips only the next day.
- "Skip next alarm" also skips that ring's pre-alarms (no alarm, no pre).
- The ⋯ menu also has Duplicate and Delete.
