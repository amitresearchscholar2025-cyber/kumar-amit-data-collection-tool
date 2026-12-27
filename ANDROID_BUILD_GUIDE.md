# Android APK Build & Installation Guide

**Application:** KumarAmit Data Collection Tool  
**Package ID:** `com.kumaramit.datacollection`  
**Stack:** Capacitor 8+ · Android SDK 36 (minSdk 24 / Android 7.0+) · HTTPS Persistent WebView Origin (`IndexedDB` persists across restarts)

## Included Native Plugins (Already Configured)
- `@capacitor/filesystem` — reliable offline Excel (`.xlsx`), CSV, GeoJSON & Backup file saving on Android.
- `@capacitor/share` — native Android Save/Share sheet for exported files.
- `@capacitor/geolocation` — high-accuracy offline GPS coordinate capture (`ACCESS_FINE_LOCATION` & `ACCESS_COARSE_LOCATION` declared in `AndroidManifest.xml`).

## Launcher Icons
All mipmap densities (`mdpi`, `hdpi`, `xhdpi`, `xxhdpi`, `xxxhdpi`) are already generated (`ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png`).

---

## Option 1: Build Automatically for FREE via GitHub Actions (No Local Setup)
A ready-to-run workflow is included at `.github/workflows/build-android-apk.yml`.
1. Push this project to a GitHub repository.
2. Open the **Actions** tab → **Build Android APK (Zero-Cost)** → **Run workflow**.
3. When it finishes (~2 minutes), download the **`KumarAmit-Data-Collection-Tool-APK`** artifact (`app-debug.apk`).

## Option 2: Build Locally in Android Studio
```bash
npm install
npm run build
npx cap sync android
npx cap open android
```
Then inside Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

## Option 3: Build via Command Line (Gradle)
```bash
npm install
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```
Output APK: `android/app/build/outputs/apk/debug/app-debug.apk`

---

## Installing on an Android Phone
1. Transfer `app-debug.apk` to your Android phone.
2. Tap the APK file → allow **Install unknown apps** for your File Manager/Browser when prompted.
3. Tap **Install**, then open **KumarAmit Data Collection Tool**.
4. Grant **Location** permission when capturing GPS coordinates in the field.
5. All projects, forms, geo units, multi-category livestock records, and surveys are stored persistently inside the app's HTTPS-scoped IndexedDB database and remain safe offline and across app restarts.
