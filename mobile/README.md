# dYna AI for Android

The app opens https://dyna-ai.vercel.app, so a change of the website needs no new app.

**Download:** https://dyna-ai.vercel.app/download/dyna-ai.apk

## Build it again

1. Install Node.js, Java 21 and the Android SDK (platform 35, build-tools 35.0.0).
2. `npm install`
3. Put the signing key and its `key.properties` in `D:/dyna-app-key`, or set `DYNA_APP_KEY` to the path of `key.properties`. It has `storeFile`, `storePassword` and `keyAlias`.
4. For a new version, raise `versionCode` and `versionName` in `android/app/build.gradle`.
5. `bash build-apk.sh` makes `dyna-ai.apk`. Check the tool paths at the top of the script first.
6. Copy the file to `frontend/public/download/dyna-ai.apk` and push.

## The signing key is not here

This repository is public. Anyone with the key could make a false update of the app, so it never belongs here.
An update can only be installed over the app when it is signed with the same key.
