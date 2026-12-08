# YT Music Desktop Remote

An Expo Android remote for controlling a YT Music Desktop instance on your local network.
While connected on Android, the phone's hardware volume keys control desktop volume.
Android's notification playback controls provide previous, play/pause, and next actions,
along with track artwork and a progress indicator while duration data is available.
Playback state syncs over the Companion Server's realtime connection, with polling as a
fallback. The player includes an optimistic song timeline, repeat/shuffle controls, and
double-tap seeking on the left or right side of the artwork. Player commands update the UI
optimistically and are sent to the desktop one at a time in input order; failed commands
roll back immediately and reconcile with desktop state.

## Install and run

Install Node.js 24 LTS, then from this folder run:

```powershell
npm install
npm start
```

For Android development, run `npm run android` or generate the native project with:

```powershell
npm run prebuild:android
```

## Build a release APK

On a Linux build machine, install the Android SDK and a supported JDK. Run:

```powershell
npm run android:release
```

The command runs Expo prebuild and then `assembleRelease`. The APK is written to `android/app/build/outputs/apk/release/app-release.apk`.
