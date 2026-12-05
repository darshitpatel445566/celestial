# Celestial

A personal productivity app, rebuilt from zero. Part 1: **alarms and reminders with pre-alarms**.
Android first (Expo / React Native), iPhone and web later.

## What's in it

- **Editor** (`src/app/edit.tsx`): one page. iPhone-style time wheel (always open; a time already
  passed today rings tomorrow), date calendar popup, the timeline slider (drag ◆ for the time, pull ◀
  left for pre-alarms counted back in gap steps, tap further left to pin one), gap wheel, name,
  description with checklists (`- ` task, `-- ` subtask), tags, energy, repeat (popup list + custom),
  end repeat, "Remind every day" (from/until around the event day), ring-like-an-alarm for reminders,
  mission, snooze wheels and sound lists. Reminders wear blue where alarms wear yellow.
- **Home** (`src/app/index.tsx`): Alarms | Tasks switch, + button for a new alarm or reminder.
  Alarms: Not done / Today / Tomorrow / Later / Off, filters by type and tag. Tasks: every task from
  every item, grouped Overdue / Today / Tomorrow / Later, ticked ones under Done.
- **Ring screen** (`src/app/ring.tsx`): shows over the lock screen; snooze, slide to stop (through a
  mission: maths, tiles, typing), "View tasks" quiets the alarm for a minute, then the item's tasks.
- **Reusable controls** (`src/ui`): `Wheel` (iPhone-style picker with a click per step), popup lists,
  popovers, slide-to-confirm, segmented switch.
- **Alarm engine** (`modules/celestial-alarm`, Kotlin): exact alarms (`setAlarmClock`), a foreground
  service that rings on the alarm stream with rising volume and vibration, full-screen notification,
  snooze and auto-snooze with a live countdown, reminders as notifications with a tickable checklist
  and Mark done / Snooze buttons, re-arming after restart / update / clock change.
- **Schedule logic** (`src/lib/schedule.ts`, `src/lib/repeat.ts`): JavaScript computes every upcoming
  ring and hands the list to the engine. Tested in `tests/schedule.test.ts`.

## Shipping to the phone

Every push to `main` runs `.github/workflows/ship.yml` on GitHub (free for this public repo):

- checks first: type check, all tests, lint, a full Android bundle;
- native code unchanged → a quick update (EAS Update, channel `preview`) the installed app downloads;
- native code changed → a new APK is built on GitHub and published as a Release:
  https://github.com/darshitpatel445566/celestial/releases/latest

Open that page on the phone and tap the `.apk` to install. Updates download in the background; Home
offers a Restart when one is ready (Settings → Check for update also works). See `docs/build-plan.md`
for the stages, what changes the native fingerprint, and the Expo fallback.

## Safety

- Settings → Your data: **Back up** shares all alarms, reminders and tags as one message; **Restore**
  pastes it back (with undo).
- Settings → Problems: errors and crashes are kept on the phone; **Send report** shares them.
- If a screen crashes, an error screen appears; if an alarm is ringing it shows Stop and Snooze first.

## Commands

```bash
for f in tests/*.test.ts; do npx tsx $f; done   # all tests (npm test runs the schedule tests)
npm run typecheck   # TypeScript
npx eslint src      # lint
npm run sounds      # regenerate the bundled alarm sounds (needs ffmpeg)
```
