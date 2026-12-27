# Wird (وِرد)

A free app for your daily adhkar: waking, morning, evening and sleep. No ads, no account, no tracking. It works
without internet.

* **Android:** [Wird on Google Play](https://play.google.com/store/apps/details?id=org.openwaqf.wird) (Android 8 or newer)
* **Website:** [wird.open-waqf.org](https://wird.open-waqf.org) (iPhone, computer, any browser)

To keep the website as an app: on iPhone, open it in Safari, tap Share, then **Add to Home Screen**. On a computer,
click the install icon in the address bar of Chrome, Edge or Brave.

## What it does

* **Read and count.** Tap a card to count. Read the list, or one dhikr at a time on the full screen.
* **Sources.** Each dhikr shows where it comes from, with a link to the hadith or the verse.
* **7 languages.** Arabic, English, French, Spanish, Italian, Indonesian and Turkish. In Indonesian and Turkish, some
  translations are still in English.
* **Reminders** for the morning and the evening, on Android.
* **Kids Mode:** a short list for children.
* **Search** in Arabic, transliteration, translation or source.
* **Your look:** light, dark or black, four main colours, text size.
* **Accessible:** works with a screen reader and a keyboard.
* **Private.** Your progress stays on your device, and nothing is sent to us. You can save it to a file and bring it
  back. On Android it is also in your own Google backup, if you have turned that on.

## For developers

You need Node.js 24 or newer.

```bash
git clone https://github.com/open-waqf/wird.git
cd wird
npm install
npm run dev      # the app at http://localhost:3000
npm run test     # the browser tests
```

* [Build, test and release](docs/development.md): Android build, signing, tests, release command.
* [Data format](docs/data-format.md): how the adhkar, their sources and their translations are stored.

Corrections to the adhkar, translations and ideas are welcome: open an issue or a pull request. Please run the tests
first.

## Licence

[Polyform Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0). You may use, change and share
Wird for any noncommercial purpose. You may not sell it or use it for a business.

An [Open Waqf](https://open-waqf.org) project.
