// Fills the Qur'an cards of www/data.json with a named translation from QuranEnc.com.
// Run by hand when QuranEnc issues a new version: node scripts/quran-translations.mjs
//
// QuranEnc's terms: no change to the text, name the source, show the version, stay up to date.
// So the text is copied as it is. Only two things are left out, because a card has no place
// for them: the verse number at the start of a verse ("255. ") and the footnote marks ("[1]").
import {readFileSync, writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

const API = "https://quranenc.com/api/v1";
const DATA = fileURLToPath(new URL("../www/data.json", import.meta.url));

// One translation per language. `version` is used only when the list API does not give one.
const TRANSLATIONS = {
    en: {key: "english_rwwad", by: "Rowwad Translation Center"},
    fr: {key: "french_rashid", by: "Rachid Maach"},
    it: {key: "italian_rwwad", by: "Rowwad Translation Center", version: "1.0.2"},
    es: {key: "spanish_garcia", by: "Muhammad Isa García"},
    id: {key: "indonesian_sabiq", by: "Sabiq Company"},
    tr: {key: "turkish_rwwad", by: "Rowwad Translation Center"},
};

// The verses of each card. `basmala` puts the translation of 1:1 on a first line of its own,
// because the Arabic of these cards starts with the basmala.
const CARDS = {
    "quran-1": {surah: 2, from: 255, to: 255},
    "quran-baqarah": {surah: 2, from: 285, to: 286},
    "quran-2": {surah: 112, basmala: true},
    "quran-3": {surah: 113, basmala: true},
    "quran-4": {surah: 114, basmala: true},
    "sleep-kafirun": {surah: 109, basmala: true},
};

const getJson = async (path) => {
    const res = await fetch(`${API}${path}`);
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.json();
};

export const clean = (text) => text
    .replace(/^\s*\d+\.\s*/, "") // verse number at the start
    .replace(/\[\d+\]/g, "") // footnote marks
    .replace(/\s+/g, " ")
    .trim();

const suraCache = new Map();
const sura = async (key, n) => {
    const id = `${key}/${n}`;
    if (!suraCache.has(id)) suraCache.set(id, (await getJson(`/translation/sura/${id}`)).result);
    return suraCache.get(id);
};

const list = (await getJson("/translations/list")).translations;
const data = JSON.parse(readFileSync(DATA, "utf8"));

for (const [lang, tr] of Object.entries(TRANSLATIONS)) {
    const version = list.find((t) => t.key === tr.key)?.version || tr.version;
    if (!version) throw new Error(`${tr.key}: no version number`);
    for (const [id, card] of Object.entries(CARDS)) {
        const item = data.find((x) => x.id === id);
        if (!item) throw new Error(`${id}: not in data.json`);
        const verses = (await sura(tr.key, card.surah))
            .filter((v) => !card.from || (Number(v.aya) >= card.from && Number(v.aya) <= card.to))
            .map((v) => clean(v.translation));
        if (verses.length === 0 || verses.some((v) => !v)) throw new Error(`${id} ${lang}: empty verse`);
        let text = verses.join(" ");
        if (card.basmala) {
            const first = (await sura(tr.key, 1)).find((v) => Number(v.aya) === 1);
            text = `${clean(first.translation)}\n${text}`;
        }
        item.translation[lang] = text;
        item.translation_credit = {...item.translation_credit, [lang]: {by: tr.by, key: tr.key, version}};
    }
    console.log(`${lang}: ${tr.key} v${version}`);
}

writeFileSync(DATA, `${JSON.stringify(data, null, 2)}\n`);
