# Data format: texts and sources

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
* The thanks dhikr (Hisn al-Muslim 81) in English, French and Spanish, and in Italian in the morning, comes from books
  on [IslamHouse.com](https://islamhouse.com), word for word. `islamhouse` holds the translator or book and the link
  for each language; the card and a shared text show both. IslamHouse asks that its texts are not changed. The
  Italian evening text is not theirs: the book gives only its first words.
* Cards show in the order of `www/data.json`: Qur'an, tawhid, protection, du'as, then the long counts. Sleep
  follows the order of Hisn al-Muslim (chapter "Adhkar an-nawm"), with Surat al-Kafirun last ("then sleep at its
  end", Abu Dawud 5055). A card in several categories has one place in the file, so move shared cards with care.
* `"type": "guidance"` marks a Sunnah act described rather than words to recite (for example, what to do after a
  bad dream). It shows with a "Sunnah" label and no counter, and does not count for completing a category or the
  streak.
