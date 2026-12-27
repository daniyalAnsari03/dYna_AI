# Builds the signed app: bash build-apk.sh  (Java and Gradle live in D:/dyna-android-tools, the key in D:/dyna-app-key)
set -e
cd "$(dirname "$0")"
export JAVA_HOME='D:\dyna-android-tools\jdk\jdk-21.0.13.1+2' GRADLE_USER_HOME='D:\dyna-android-tools\gradle' ANDROID_HOME="$LOCALAPPDATA\\Android\\Sdk"
npx cap sync android
cd android
./gradlew assembleRelease --no-daemon --max-workers=2
cp app/build/outputs/apk/release/app-release.apk ../dyna-ai.apk
"$LOCALAPPDATA/Android/Sdk/build-tools/35.0.0/apksigner.bat" verify --print-certs "$(cygpath -w ../dyna-ai.apk)"
"$LOCALAPPDATA/Android/Sdk/build-tools/35.0.0/aapt2.exe" dump badging "$(cygpath -w ../dyna-ai.apk)" | head -12
ls -l ../dyna-ai.apk
