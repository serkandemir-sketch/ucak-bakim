#!/usr/bin/env bash
# Emülatörde gerçek APK'yı dener: açılış, Chrome'da portal, indirilen PDF'in kendiliğinden açılması, referanstan geçiş
set -euo pipefail
P=com.ucakbakim.app; mkdir -p shots
shot(){ adb exec-out screencap -p > "shots/$1.png"; }
dump(){ adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 || true; adb shell cat /sdcard/ui.xml 2>/dev/null || true; }
waitfor(){ for _ in $(seq 25); do if dump | grep -q -- "$1"; then echo "TAMAM: $1"; return 0; fi; sleep 2; done; shot hata; dump > shots/hata.xml; adb logcat -d | grep -iE "I chromium|ucakbakim|E AndroidRuntime" | tail -60; echo "BULUNAMADI: $1"; exit 1; }
tap(){ local b; b=$(dump | grep -oP "(text|content-desc)=\"[^\"]*$1[^\"]*\"[^>]*bounds=\"\K[^\"]+" | head -1); [ -n "$b" ] || { shot hata; dump > shots/hata.xml; echo "DOKUNULAMADI: $1"; exit 1; }; read -r a c d e <<< "$(echo "$b" | grep -oE '[0-9]+' | tr '\n' ' ')"; adb shell input tap $(((a+d)/2)) $(((c+e)/2)); }
back_to_app(){ for _ in 1 2 3; do adb shell input keyevent HOME; sleep 2; adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 3; [[ "$(adb shell dumpsys activity activities | grep ResumedActivity)" == *$P* ]] && return 0; done; shot hata; echo "UYGULAMAYA DONULEMEDI"; adb shell dumpsys activity activities | grep -E "Task\{|Hist|Resumed" | head -20; exit 1; }
# Emülatördeki Chrome'un ilk kurulum ekranını atla
adb shell am set-debug-app --persistent com.android.chrome
adb shell "echo 'chrome --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line"
adb install -r "$1"
adb shell appops set $P MANAGE_EXTERNAL_STORAGE allow
adb shell am start -W -n $P/.MainActivity
waitfor "Henüz doküman yok"; shot 1-bos
tap "Portallar"; waitfor "w3.airbus.com"; shot 2-portallar
tap "Chrome’da aç"; sleep 6; shot 3-chrome
TOP=$(adb shell dumpsys activity activities | grep ResumedActivity || true); echo "$TOP"; [[ "$TOP" == *com.android.chrome* ]]
node scripts/sample-pdf.mjs a.pdf 54-10-01 "ALLOWABLE DAMAGE 1" "54-10-02"
node scripts/sample-pdf.mjs b.pdf 54-10-02 "IDENTIFICATION 1" "54-10-01"
adb push a.pdf /sdcard/Download/lya.pdf; adb shell touch /sdcard/Download/lya.pdf
back_to_app
waitfor "Sayfa 1 / 1"; waitfor "737-9 · SRM · Rev 1"; shot 4-otomatik-acildi
adb push b.pdf /sdcard/Download/b.pdf; adb shell touch /sdcard/Download/b.pdf
waitfor "54-10-02  *IDENTIFICATION 1"; shot 5-ikinci
tap "54-10-01"
waitfor "54-10-01  *ALLOWABLE DAMAGE 1"; shot 6-referanstan
adb shell input keyevent BACK; waitfor "54-10-02  *IDENTIFICATION 1"
echo "HEPSI GECTI"
