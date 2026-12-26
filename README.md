# Wird (وِرد)

**Free, Offline-First Islamic Adhkar**

**Wird** is a privacy-focused Progressive Web App (PWA) and Android application designed to help you read your daily
Adhkar (supplications) without distractions. It works 100% offline, contains zero ads, tracks no personal data, and
features deep accessibility support.

🔗 **Use the Web App:** [wird.open-waqf.org](https://wird.open-waqf.org)

📱 **Get it on Google Play:** [Wird Android App](https://play.google.com/store/apps/details?id=org.openwaqf.wird)

---

## 🌟 Key Features

* 🌍 **Multilingual:** Fully translated UI with Arabic, English, French, Spanish, and Italian support (including
  transliterations and translations for every Dua). On first launch it opens in your phone's language, or in the
  next supported language from your phone's list (English if none).
  The menus are also in Indonesian and Turkish; there the translation is given for the Qur'an
  cards and for the Duas that HadeethEnc.com has published, and is in English for the others.
* 📵 **100% Offline & Private:** Works in Airplane mode. No analytics and no servers: nothing is ever sent to us.
  Your progress stays on your device. On Android, it is included in your own Google backup if you have turned
  that on, so it comes back on a new phone.
* 🧱 **Safer Web Storage:** On supported browsers, Wird requests persistent storage to reduce the chance of browser
  eviction under low-disk conditions.
* 🔍 **Smart Search:** Instantly find specific Adhkar by searching across Arabic, transliteration, translation, or
  source, in every category. Each result shows its category; tap it to open that list.
* 🔔 **Local Reminders:** Set custom daily push notifications for Morning and Evening Adhkar (fully offline via
  Capacitor).
* 🎯 **Focus Mode:** A distraction-free, full-screen Tasbih counter featuring smart haptic vibration feedback.
* 📖 **One Big Card:** Read a list full screen, one dhikr at a time. Tap anywhere to count; swipe to go back. When the
  count is full it waits for your tap, or goes on by itself (your choice in Settings).
* 🎨 **Main Colour:** Green, blue, violet or copper.
* 🌙 **Appearance:** follows your phone's light or dark setting, or pick Light, Dark, or Black (true black for OLED
  screens and battery saving).
* ♿ **Highly Accessible:** Built for everyone. Includes keyboard navigation, per-count `aria-live` screen-reader
  announcements, `prefers-reduced-motion` support, `lang="ar"` on Arabic text for correct voice, visible focus rings,
  and skip-to-content links.
* 💾 **Data Portability:** Export and import your completion streaks, favorites, and settings as a simple JSON file.

---

## 📱 How to Install (Standard Users)

1. **Android:** Download from [Google Play](https://play.google.com/store/apps/details?id=org.openwaqf.wird). Needs Android 8 or newer.
2. **iOS / iPhone:** Open the website in Safari, tap the Share icon ⍗, and select **Add to Home Screen ⊞**.
3. **Desktop:** Click the "Install App" icon in the address bar of Chrome, Edge, or Brave.

---

## 🛠️ Build from Source (Developers)

If you want to contribute to the code, run the tests, or build your own APK, follow these steps:

### Prerequisites

* **Node.js** (v24+, required by the Capacitor 9 CLI)
* **Android SDK** (Platform 37 + Build-Tools; e.g. via Android Studio or the command-line tools)
* **JDK 17 or 21** (Android Studio bundles one; a standalone Temurin JDK also works)

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/open-waqf/wird.git
cd wird
npm install

```

### 2. Build the Web App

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

### 3. Run E2E Tests (Playwright)

We use Playwright to ensure the app remains bug-free across browser updates.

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

### 4. Build the Android App

First tell Gradle where your SDK is (once): create `android/local.properties` with

```properties
sdk.dir=/absolute/path/to/Android/Sdk
```

This file is git-ignored. On Linux the SDK is usually at `~/Android/Sdk`.

#### Run on a device (one command)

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

> After a live session, the installed app still loads from your computer. Run
> `npm run android:run` once to install the normal build again.

Tip: `scrcpy` mirrors the phone screen on your desktop.

To regenerate the Android app icon and splash screen after changing `assets/logo.png`
or `assets/splash.png` (rarely needed, so the tool is not installed with the project):

```bash
npx @capacitor/assets generate --android
```

#### Signed release bundle (`.aab` for Google Play)

Use the one-command release script — it builds the web assets, runs `cap sync`, and produces a **signed** App Bundle, then prints its path:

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
`android/app/build/outputs/bundle/release/app-release.aab` — upload that to the Play Console.

> **Note:** without any signing config, `./gradlew bundleRelease` still succeeds but
> produces an **unsigned** bundle.

### 5. Release (web + Android)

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

---

## 🤝 Contributing

This is an **Open Waqf** project. Contributions, translations, corrections to the Adhkar, and feature suggestions are
highly welcome. Please ensure that all Playwright tests pass (`npm run test`) before submitting a Pull Request!

### Data format: sources

Each Dhikr in `www/data.json` has a `source` list. The app shows it in the user's language:

```json
"source": [
  {"book": "quran", "surah": 2, "ayah": "255"},
  {"book": "bukhari", "number": "2311"}
],
"verify_url": "https://sunnah.com/bukhari:2311"
```

* `book` is one of `quran`, `bukhari`, `muslim`, `abudawud`, `tirmidhi`, `ibnmajah`, `ahmad`, `hakim`, `adab` (al-Adab al-Mufrad), `hisn`. Each has a
  `src_<book>` name in `www/strings.json`, in every language.
* Numbers are the sunnah.com numbers, always written with Western digits.
* `verify_url` opens the exact page of the first hadith source.
* The old `reference` text is kept for older app versions; the app shows `source` when it is there.
* `"read": [{"surah": 32}, {"surah": 3, "ayah": "190-200"}]` (optional) lists the surahs or verses a card asks you
  to read. Each shows as a button that opens it on quran.com. The surah's name is `qname_<number>` in
  `www/strings.json`, in every language.
* The translation of the six Qur'an cards (Ayat al-Kursi, the end of al-Baqarah, al-Ikhlas, al-Falaq, an-Nas,
  al-Kafirun) comes from [QuranEnc.com](https://quranenc.com), one named translation per language: Rowwad
  Translation Center (English, Italian, Turkish), Rachid Maach (French), Muhammad Isa García (Spanish), Sabiq
  Company (Indonesian). The text is copied as it is; only the verse numbers and the footnote marks are left out.
  `translation_credit` holds the translator, the QuranEnc key and the version for each language, and the card
  shows them under the translation. Never edit these texts by hand: run `node scripts/quran-translations.mjs`,
  which fetches the latest version and rewrites them. Settings links to the translation on QuranEnc.com, where the
  notes and verse numbers are.
* Some Indonesian and Turkish translations come from [HadeethEnc.com](https://hadeethenc.com): only the words of the
  dhikr, unchanged. `hadeethenc` holds the hadith number for each language, and the card links to that hadith. Never
  edit these texts by hand: run `node scripts/hadeethenc-translations.mjs`.
* The Spanish text of the thanks dhikr (Hisn al-Muslim 81), and its Italian text in the morning, come from books on
  [IslamHouse.com](https://islamhouse.com), word for word. `islamhouse` holds the translator or book and the link for
  each language; the card and a shared text show both. IslamHouse asks that its texts are not changed. The Italian
  evening text is not theirs: the book gives only its first words.
* Cards show in the order of `www/data.json`: Qur'an, tawhid, protection, du'as, then the long counts. Sleep
  follows the order of Hisn al-Muslim (chapter "Adhkar an-nawm"), with Surat al-Kafirun last ("then sleep at its
  end", Abu Dawud 5055). A card in several categories has one place in the file, so move shared cards with care.
* `"type": "guidance"` marks a Sunnah act described rather than words to recite (for example, what to do after a
  bad dream). It shows with a "Sunnah" label and no counter, and does not count for completing a category or the
  streak.

---

## ⚖️ License & Legal

This project is licensed under the *
*[Polyform Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/)**.

Unlike standard open-source licenses, this license prevents commercial exploitation of the code while keeping it
entirely free for the community.

### ✅ You Are Free To:

* **Use** this software for personal or community purposes.
* **Modify** the source code.
* **Distribute** your own versions (forks), even if you keep the source code closed.

### ❌ You May NOT:

* **Sell** this software or any derivative works.
* **Place Advertisements** inside the app.
* **Use** this software for any commercial or business purpose.

*Built with ❤️ for the Ummah.*
