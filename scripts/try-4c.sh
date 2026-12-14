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
  B=$(grep -o '<node [^>]*text="celestial-test.pdf"[^>]*>' out/3-opened-pdf.xml | head -1 | grep -o 'bounds="[^"]*"' | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]')
  echo "card bounds: $B"
  if [ -n "$B" ]; then
    read X1 Y1 X2 Y2 <<< "$(echo "$B" | tr -d '[]' | tr ',' ' ' | awk '{print $1, $2, $3, $4}')"
    adb shell input tap $(( (X1 + X2) / 2 )) $(( (Y1 + Y2) / 2 ))
    sleep 10
    screen 4-viewer
    # Find a word in the PDF: the magnifier, type, the count.
    F=$(grep -o '<node [^>]*content-desc="Find words in this PDF"[^>]*>' out/4-viewer.xml | head -1 | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]')
    if [ -n "$F" ]; then
      read X1 Y1 X2 Y2 <<< "$(echo "$F" | tr -d '[]' | tr ',' ' ' | awk '{print $1, $2, $3, $4}')"
      adb shell input tap $(( (X1 + X2) / 2 )) $(( (Y1 + Y2) / 2 ))
      sleep 2
      adb shell input text discipline
      sleep 4
      screen 5-find
    fi
  fi
fi
echo "pid at the end: $(adb shell pidof $PKG)"
adb logcat -d -b crash > out/crash.txt 2>&1
adb logcat -d -v time > out/all.txt 2>&1
echo "===== CRASH BUFFER ====="; cat out/crash.txt
echo "===== APP LINES ====="
grep -E "AndroidRuntime|ReactNativeJS|CelestialShare|chromium|FATAL|Exception" out/all.txt | grep -v "Choreographer" | tail -n 150
exit 0
