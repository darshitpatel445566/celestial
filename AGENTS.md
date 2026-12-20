This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md
- This app: the bottom bar is real tabs in `src/app/(tabs)/` (Alarms = `index`, Tasks, Notes with its
  own stack: home → `folder` → `deleted`, `revision`), drawn by our `BottomBar` via the tab bar adapter in
  `(tabs)/_layout.tsx`. A note, the alarm editor, Settings, Scan to PDF (`pdf`), the photo viewer (`photo`) and the ring screen are
  root routes that open over the tabs. The quick note card, the web search sheet, Read aloud, Ask AI and the Notes
  side panel live over every screen in the root layout (`QuickNoteHost`, `WebSearchHost`,
  `ReadAloudHost`, `AskAiHost`, `SidePanelEdge`/`SidePanelHost`). The PDF viewer (`pdfview`) is a root
  route too; `ScanWordsHost` (the hidden PDF tools page) and `PdfReaderHost` (the viewer page run out of
  sight to read PDFs' words) live in the root layout.

## Building and shipping (this project)

Shipping runs on GitHub, not on Expo's servers: `.github/workflows/ship.yml` checks every push to
`main`, publishes an EAS Update when the native fingerprint is unchanged, and builds the APK on
GitHub (`eas build --local`) when it changed. **Do not start Expo cloud builds** (`eas build`
without `--local`) or push to `eas-fallback` unless the user asks: the Expo Free plan has only
15 Android builds and 60 workflow minutes a month. Read `docs/build-plan.md` before changing
anything that affects the fingerprint (dependencies, package.json scripts, app.json, .gitignore,
config assets, `modules/*/android`). Run EAS CLI as `npx eas-cli@latest <command>`.
Release builds shrink code with R8: anything a library builds by name (from the manifest or by
reflection) needs a keep rule in `plugins/withKeepRules.js` (ML Kit's scanner broke without one).
Never add `-dontobfuscate`: unrenamed classes can clash with copies Android itself ships (builds 23 and 26 crashed on open that way).
Docs: https://docs.expo.dev/eas/index.md

## The note editor page (this project)

Notes are edited in a web page inside a WebView (TenTap + TipTap). Its source is `editor-web/`
(own package.json, not part of the app's dependencies); the built page is committed as
`src/notes/editor/editorHtml.js`. After changing `editor-web/src` or the shared
`src/notes/editor/protocol.ts`, run `npm --prefix editor-web ci --legacy-peer-deps` (once) and
`npm --prefix editor-web run build`, and type-check it with `npx tsc -p editor-web`. The page must
build against the app's own TipTap and ProseMirror: a plain `npm install` there adds its own copies
(newer prosemirror-view) and the page then differs from what shipped. Check: building `main`'s page
gives a byte-identical `editorHtml.js`.

The editor's web views get `menuItems={QUIET_MENU}` on Android: our patched react-native-webview
(`patches/`, applied by `patch-package` on every install) then shows no Android text bar and calls
`window.celNativeMenu(true|false)` in the page, which draws its own menus (`editor-web/src/extras.ts`).
A patch is native code: changing it changes the fingerprint and needs a new APK. Local native
modules live in `modules/` (celestial-alarm, celestial-text, celestial-scan, celestial-ocr,
celestial-audio (any recording → 16 kHz WAV for Make text), celestial-share (Share / Open with),
celestial-assist (Celestial as the digital assistant: holding the power button sends the screen's link
and screenshot to the quick note card, `src/notes/captureIn.ts`; its speech service is a stand-in, so
dictation passes `speechOptions()` to name the real one)).

## The PDF pages (this project)

The PDF viewer (`/pdfview`) and the hidden tools page that writes a scan's read words into its PDF
are web pages too. The viewer page also runs hidden (`src/notes/pdf/pdfReader.tsx`, command
`words`) to give a PDF's own words and pictures of its scanned pages, which `files.ts` reads like
a scan's; browser test: `python3 tests/page/test55.py`. Their source is `pdf-web/` (own package.json: PDF.js, pdf-lib, fontkit, the
Devanagari font); the built pages are committed as `src/notes/pdf/pdfViewerHtml.js` and
`pdfToolsHtml.js`. After changing `pdf-web/src` or `src/notes/pdf/protocol.ts`, run
`npm --prefix pdf-web install` (once), `npx tsc -p pdf-web` and `npm --prefix pdf-web run build`.

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
