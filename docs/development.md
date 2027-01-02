# Build, test and release Wird

## Prerequisites

* **Node.js** (v24+, required by the Capacitor 9 CLI)
* **Android SDK** (Platform 37 + Build-Tools; e.g. via Android Studio or the command-line tools)
* **JDK 17 or 21** (Android Studio bundles one; a standalone Temurin JDK also works)

## Clone & Install Dependencies

```bash
git clone https://github.com/open-waqf/wird.git
cd wird
npm install

```

## Build the Web App

```bash
# Build everything (JS bundle, Tailwind CSS, service worker)
npm run build

# Build, then serve the app at http://localhost:3000
npm run dev

# (Optional) Rebuild JS or CSS on every change during development
npm run watch:js
npm run watch:css

```

Search engines: `www/sitemap.xml` lists one page per language (`/`, `/?lang=ar`, `/?lang=fr`,
`/?lang=es`, `/?lang=it`, `/?lang=id`, `/?lang=tr`). The app gives each one its own title, description and canonical address
(`updateMetaTags` in `src/js/ui.js`). When a language is added, add it to the sitemap and to the
`hreflang` links in `www/index.html`.

## Run E2E Tests (Playwright)

```bash
# Download the test browser (once, and again after every Playwright upgrade)
npx playwright install chromium

# Run tests silently in the background
npm run test

# Run tests visually in the Playwright UI dashboard
npm run test:ui

```

> **Newer Linux distros (e.g. Ubuntu 26.04):** if Playwright says your OS is not
> supported, use the Ubuntu 24.04 build. Set the variable on the install **and** on
> every test run:
>
> ```bash
> PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 npx playwright install chromium
> PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 npm run test
> ```

## Build the Android App

First tell Gradle where your SDK is (once): create `android/local.properties` with

```properties
sdk.dir=/absolute/path/to/Android/Sdk
```

This file is git-ignored. On Linux the SDK is usually at `~/Android/Sdk`.

### Run on a device (one command)

```bash
# Build, install and open the app on your plugged-in phone
npm run android:run

# Live mode: the device loads the app from your computer and reloads on every
# change in src/ or www/ (Ctrl+C to stop)
npm run android:live
```

If several devices are available, you are asked which one to use. To pick one
directly: `npm run android:run -- --target <id>` (see `npx cap run android --list`).

Set up your phone (once):

1. **Settings ▸ About phone**: tap **Build number** 7 times to turn on Developer options.
2. **Developer options**: turn on **USB debugging**.
3. Plug in the cable and tap **Allow** on the phone.

An emulator from Android Studio ▸ Device Manager also works.

**Oldest WebView:** 111 (`android.minWebViewVersion` in `capacitor.config.json`). Below that, the app
shows `www/webview-too-old.html`, which asks to update Android System WebView. To see it, run the app on
an Android 10 emulator that was never updated (WebView 74).

> After a live session, the installed app still loads from your computer. Run
> `npm run android:run` once to install the normal build again.

Tip: `scrcpy` mirrors the phone screen on your desktop.

To regenerate the Android app icon and splash screen after changing `assets/logo.png`
or `assets/splash.png` (rarely needed, so the tool is not installed with the project):

```bash
npx @capacitor/assets generate --android
```

### Signed release bundle (`.aab` for Google Play)

One command builds the web files, runs `cap sync`, makes a **signed** App Bundle and prints its path:

```bash
npm run android:release
```

**Signing** is read from a git-ignored `android/keystore.properties`:

```properties
storeFile=/absolute/path/to/upload-key.jks
storePassword=your-keystore-password
keyAlias=your-key-alias
keyPassword=your-key-password
```

> Use an **absolute, unquoted** path for `storeFile` (spaces are fine without quotes).

If `android/keystore.properties` is absent, the script instead reads the
`WIRD_KEYSTORE`, `WIRD_KS_PASS`, `WIRD_KEY_ALIAS`, and `WIRD_KEY_PASS` environment
variables (useful for CI); and if neither is present in an interactive terminal, it
**prompts** you for the path, alias, and passwords (used once, not stored).

The signed bundle is written to
`android/app/build/outputs/bundle/release/app-release.aab`. Upload that to the Play Console.

> **Note:** without any signing config, `./gradlew bundleRelease` still succeeds but
> produces an **unsigned** bundle.

## Release (web + Android)

One command, when your work is committed:

```bash
npm run release              # next version: 1.73 -> 1.74
npm run release -- 2.0       # or an exact version
npm run release -- --dry-run # only show what would happen
```

It checks that you are on `develop` with nothing uncommitted, shows the commits since
the last release, and opens your editor for an optional "What's new" note kept in the
repo (max 500 characters; leave it empty to skip. The Google Play text itself is entered
in the Play Console). After you confirm, it:

1. sets the version everywhere (`package.json`, `versionName`, `versionCode` + 1,
   service worker cache name) and saves the note, if any, under `fastlane/.../changelogs/`,
2. runs the tests (if they fail, everything is put back),
3. commits "Release 1.74", tags it `v1.74` and pushes both. GitHub tests again and
   **deploys the website**,
4. builds the signed `.aab`: upload it to the Play Console.

One version, one tag, both platforms: the commit tagged `v1.74` is version 1.74 on the
website and on Google Play. Pushing to `develop` without a tag only runs the tests; the
website is not updated.
