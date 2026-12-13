#!/usr/bin/env bash
# Installs an APK on the emulator, opens it as a fresh install would, and saves what happened:
# the crash log, every error line, the app's own lines, and a screenshot. Used by try-apk.yml.
set -x
APK="$1"
PKG=com.darshit.celestial
mkdir -p out
adb install -r "$APK" > out/install.txt 2>&1; cat out/install.txt
adb logcat -c
adb shell am start -W -n "$PKG/.MainActivity" > out/start.txt 2>&1; cat out/start.txt
sleep 25
adb exec-out screencap -p > out/screen-25s.png
adb shell pidof "$PKG" > out/pid.txt 2>&1; echo "pid after 25 s: $(cat out/pid.txt)"
# Open it a second time (expo-updates may recover on a second launch).
adb shell am start -W -n "$PKG/.MainActivity" > out/start2.txt 2>&1; cat out/start2.txt
sleep 15
adb exec-out screencap -p > out/screen-40s.png
adb shell pidof "$PKG" > out/pid2.txt 2>&1; echo "pid after second open: $(cat out/pid2.txt)"
adb logcat -d -b crash > out/crash.txt 2>&1
adb logcat -d -v time '*:E' > out/errors.txt 2>&1
adb logcat -d -v time > out/all.txt 2>&1
echo "===== CRASH BUFFER ====="; cat out/crash.txt
echo "===== APP LINES ====="
grep -E "AndroidRuntime|ReactNativeJS|ReactNative|expo|Expo|Celestial|celestial|FATAL|mlkit|MlKit|Hermes|libc" out/all.txt | tail -n 400
exit 0
