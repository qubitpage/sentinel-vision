#!/usr/bin/env bash
set -euo pipefail

export HOME=/home/msrusu
export ANDROID_HOME=/usr/lib/android-sdk
export ANDROID_SDK_ROOT=/usr/lib/android-sdk
export PATH=/usr/lib/android-sdk/emulator:/usr/lib/android-sdk/platform-tools:/usr/lib/android-sdk/cmdline-tools/13.0/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export DISPLAY=:98

cleanup() {
  jobs -pr | xargs -r kill || true
}
trap cleanup EXIT INT TERM

rm -f /tmp/.X98-lock
Xvfb :98 -screen 0 900x1450x24 -ac +extension RANDR +render -noreset &
sleep 1
openbox >/tmp/sentinel-openbox.log 2>&1 &

x11vnc -display :98 -forever -shared -nopw -listen 127.0.0.1 -rfbport 5901 -xkb -noxdamage >/tmp/sentinel-x11vnc.log 2>&1 &
websockify --web=/usr/share/novnc 127.0.0.1:6080 127.0.0.1:5901 >/tmp/sentinel-websockify.log 2>&1 &

emulator -avd sentinel_phone \
  -accel on \
  -gpu swiftshader_indirect \
  -skin 720x1280 \
  -dpi-device 420 \
  -scale 1 \
  -fixed-scale \
  -no-nested-warnings \
  -no-snapshot \
  -no-audio \
  -no-boot-anim \
  -camera-back emulated \
  -camera-front none \
  -ports 5554,5555 \
  >/tmp/sentinel-emulator.log 2>&1 &

for i in $(seq 1 180); do
  if adb devices | grep -q 'emulator-5554[[:space:]]\+device'; then
    booted=$(adb -s emulator-5554 shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
    if [ "$booted" = "1" ]; then
      break
    fi
  fi
  sleep 2
done

adb -s emulator-5554 shell settings put system screen_off_timeout 2147483647 || true
adb -s emulator-5554 shell svc power stayon true || true
adb -s emulator-5554 shell input keyevent 82 || true
if [ -f /opt/sentinel-emulator/sentinel-vision-debug.apk ]; then
  adb -s emulator-5554 install -r -g /opt/sentinel-emulator/sentinel-vision-debug.apk || true
  adb -s emulator-5554 shell monkey -p com.qubitdev.sentinelvision -c android.intent.category.LAUNCHER 1 || true
else
  adb -s emulator-5554 shell am start -a android.intent.action.VIEW -d 'https://amdvision.qubitpage.com/?android_guest=1' || true
fi

wait -n
