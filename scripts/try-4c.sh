#!/usr/bin/env bash
# Build 30 (4c) on an emulator: Share to Celestial (text while open, a PDF with Open with), the new
# note opening, and the PDF opening in Celestial's viewer. Prints what is on screen at each step.
set -x
APK="$1"
PKG=com.darshit.celestial
mkdir -p out
screen() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  adb shell cat /sdcard/ui.xml > "out/$1.xml" 2>/dev/null
  adb exec-out screencap -p > "out/$1.png"
  echo "===== ON SCREEN: $1 ====="
  grep -o '\(text\|content-desc\)="[^"]\+"' "out/$1.xml" | head -80
}
adb install -r "$APK" > out/install.txt 2>&1; cat out/install.txt
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity"
sleep 22
screen 1-home

# 1. Text and a link shared while Celestial is open.
adb shell "am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT 'Paddy prices today https://example.com/paddy' --es android.intent.extra.SUBJECT 'Paddy page' -n $PKG/.MainActivity"
sleep 14
screen 2-shared-text

# 2. A PDF opened with Celestial (content:// from the media store).
adb push test-assets/celestial-test.pdf /sdcard/Download/celestial-test.pdf
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/celestial-test.pdf
sleep 4
adb shell "content query --uri content://media/external/file --projection _id:_data --where \"_data LIKE '%celestial-test.pdf'\"" | tee out/query.txt
ID=$(sed -n 's/.*_id=\([0-9]\+\).*/\1/p' out/query.txt | head -1)
echo "media id: $ID"
if [ -n "$ID" ]; then
  adb shell "am start -W -a android.intent.action.VIEW -d content://media/external/file/$ID -t application/pdf --grant-read-uri-permission -n $PKG/.MainActivity"
  sleep 8
  screen 3-opened-pdf
  # Tap the PDF card: it opens in Celestial's viewer.
  tapnode() { # file, attribute match → taps the middle of that node
    local B
    B=$(grep -o "<node [^>]*$2[^>]*>" "out/$1.xml" | head -1 | grep -o 'bounds="[^"]*"' | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]')
    echo "tap $2 at $B"
    [ -z "$B" ] && return 1
    read X1 Y1 X2 Y2 <<< "$(echo "$B" | tr -d '[]' | tr ',' ' ' | awk '{print $1, $2, $3, $4}')"
    adb shell input tap $(( (X1 + X2) / 2 )) $(( (Y1 + Y2) / 2 ))
  }
  sleep 4
  tapnode 3-opened-pdf 'text="celestial-test.pdf"'
  sleep 2
  screen 4a-after-tap
  sleep 8
  screen 4b-after-tap
  if ! grep -q 'Find words in this PDF' out/4b-after-tap.xml; then
    adb shell input keyevent KEYCODE_BACK; sleep 2
    adb shell am start -W -n "$PKG/.MainActivity"; sleep 3
    screen 5-note-again
    tapnode 5-note-again 'text="More for this file"'
    sleep 3
    screen 6-sheet
    tapnode 6-sheet 'text="Open"'
    sleep 10
    screen 7-viewer
  fi
  V=out/4b-after-tap.xml; [ -f out/7-viewer.xml ] && V=out/7-viewer.xml
  if grep -q 'Find words in this PDF' "$V"; then
    tapnode "$(basename "$V" .xml)" 'content-desc="Find words in this PDF"'
    sleep 2
    adb shell input text discipline
    sleep 4
    screen 8-find
  fi
fi
echo "pid at the end: $(adb shell pidof $PKG)"
adb logcat -d -b crash > out/crash.txt 2>&1
adb logcat -d -v time > out/all.txt 2>&1
echo "===== CRASH BUFFER ====="; cat out/crash.txt
echo "===== APP LINES ====="
grep -E "AndroidRuntime|ReactNativeJS|CelestialShare|chromium|FATAL|Exception" out/all.txt | grep -v "Choreographer" | tail -n 150
exit 0
