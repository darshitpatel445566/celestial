#!/usr/bin/env bash
# Opens an APK on the emulator as a fresh install would, and fails if the app doesn't stay open.
# Used by ship.yml before an APK is published (builds 23 and 26 closed on open and nobody knew).
# Prints the crash log and the app's own lines either way.
set -u
APK="$1"
PKG=com.darshit.celestial
mkdir -p out
adb install -r "$APK" > out/install.txt 2>&1
cat out/install.txt
if ! grep -q Success out/install.txt; then echo "::error title=APK won't install::$(tail -n 1 out/install.txt)"; exit 1; fi
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity"
sleep 25
adb exec-out screencap -p > out/screen.png
pid=$(adb shell pidof "$PKG" | tr -d '\r')
adb logcat -d -b crash > out/crash.txt 2>&1
adb logcat -d -v time > out/all.txt 2>&1
echo "===== CRASH BUFFER ====="
cat out/crash.txt
echo "===== APP LINES ====="
grep -E "AndroidRuntime|ReactNativeJS|FATAL" out/all.txt | tail -n 200
if [ -z "$pid" ] || grep -q "FATAL EXCEPTION" out/crash.txt; then
  reason=$(grep -m1 -E "Caused by|Exception" out/crash.txt | sed 's/^.*AndroidRuntime: //')
  echo "::error title=The app closes on open::${reason:-not running 25 s after opening}"
  exit 1
fi
echo "The app opened and is still running after 25 s (pid $pid)."
