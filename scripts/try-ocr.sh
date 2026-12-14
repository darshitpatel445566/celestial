#!/usr/bin/env bash
# Build 30 on an emulator: does reading words in a photo work? A photo with printed words is shared
# into Celestial (a new note), then Search looks for one of its words, and Settings shows Problems.
set -x
APK="$1"
PKG=com.darshit.celestial
mkdir -p out
screen() {
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  adb shell cat /sdcard/ui.xml > "out/$1.xml" 2>/dev/null
  echo "===== ON SCREEN: $1 ====="
  grep -o '\(text\|content-desc\)="[^"]\+"' "out/$1.xml" | head -90
}
adb install -r "$APK" > out/install.txt 2>&1; cat out/install.txt
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity"
sleep 20
adb push test-assets/ocr-test.png /sdcard/Download/ocr-test.png
adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Download/ocr-test.png
sleep 4
adb shell "content query --uri content://media/external/file --projection _id:_data --where \"_data LIKE '%ocr-test.png'\"" | tee out/query.txt
ID=$(sed -n 's/.*_id=\([0-9]\+\).*/\1/p' out/query.txt | head -1)
echo "media id: $ID"
adb shell "am start -W -a android.intent.action.SEND -t image/png --eu android.intent.extra.STREAM content://media/external/file/$ID --grant-read-uri-permission -n $PKG/.MainActivity"
sleep 12
screen 1-photo-note
for wait in 60 200; do
  sleep $wait
  adb shell "am start -W -a android.intent.action.VIEW -d 'celestial://notes/search?q=paddy' -n $PKG/.MainActivity"
  sleep 6
  screen "2-search-after-$wait"
done
adb shell "am start -W -a android.intent.action.VIEW -d 'celestial://setup' -n $PKG/.MainActivity"
sleep 5
for i in 1 2 3 4 5 6; do adb shell input swipe 160 560 160 120 300; sleep 1; done
screen 3-settings-bottom
echo "pid at the end: $(adb shell pidof $PKG)"
adb logcat -d -v time > out/all.txt 2>&1
echo "===== ML KIT / VISION LINES ====="
grep -iE "mlkit|vision|TextRecognizer|dynamite|ocr" out/all.txt | tail -n 80
exit 0
