# YT Music Desktop Remote

An Expo Android remote for controlling a YT Music Desktop instance on your local network.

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
