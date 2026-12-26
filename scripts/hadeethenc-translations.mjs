// Fills Indonesian and Turkish translations in www/data.json from HadeethEnc.com.
// Run by hand before a release: node scripts/hadeethenc-translations.mjs
//
// HadeethEnc allows showing only the words of the dhikr, unchanged, with "HadeethEnc.com" and
// a link to the full hadith. So each text is cut out of the hadith between its first and last
// words below, and nothing inside is touched. If HadeethEnc changes a text so that these words
// are gone, the script stops: read the new text and choose again.
//
// Left out on purpose: hadiths with another wording than our card, texts that miss a sentence,
// and texts that give only the sound of the Arabic, not its meaning.
import {readFileSync, writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

const API = "https://hadeethenc.com/api/v1/hadeeths/one/";
const DATA = fileURLToPath(new URL("../www/data.json", import.meta.url));

// card, hadith number, language, first words, last words (`last: true`: the last place they appear)
const TEXTS = [
    ["sleep-0", 6034, "id", "Dengan nama-Mu, wahai", "yang saleh."],
    ["sleep-0", 6034, "tr", "Rabbim senin adınla", "kötülüklerden koru!"],
    ["sleep-tasbih-1", 5475, "id", "Mahasuci Allah", "Mahasuci Allah"],
    ["sleep-tasbih-2", 5475, "id", "segala puji bagi Allah", "segala puji bagi Allah"],
    ["sleep-tasbih-3", 5475, "id", "Allah Mahabesar", "Allah Mahabesar"],
    ["sleep-rabb-samawat", 6335, "id", "Ya Allah! Tuhan langit", "dari kefakiran."],
    ["sleep-food-shelter", 5882, "id", "Segala puji bagi Allah yang", "dan perlindungan.", {last: true}],
    ["sleep-food-shelter", 5882, "tr", "Bize yedirip", "kimseler var."],
    ["tawheed-1", 5503, "id", "Ya Allah! Engkau adalah", "selain Engkau"],
    ["tawheed-1", 5503, "tr", "Allah’ım! Sen benim", "affedecek yoktur."],
    ["protect-1", 6093, "id", "Dengan nama Allah yang", "Maha Mengetahui"],
    ["protect-1", 6093, "tr", "Yerde de gökte", "ve bilendir."],
    ["protect-evening", 5932, "id", "Aku berlindung pada", "Dia ciptakan"],
    ["protect-evening", 5932, "tr", "Allah’ın yarattığı", "kelimelerine sığınırım."],
    ["dua-afiyah", 5485, "id", "Ya Allah! Aku memohon", "dari bawahku."],
    ["dua-afiyah", 5485, "tr", "Allah'ım! Senden dünya", "azametine sığınırım."],
    ["dua-alim-ghayb", 3006, "id", "ya Allah Pencipta", "muslim lainnya."],
    ["dua-bika-asbahna", 5490, "id", "Ya Allah! Dengan pertolongan", "kebangkitan semua makhluk"],
    ["dua-bika-asbahna", 5490, "tr", "Allah'ım! Senin lütfunla sabaha", "olan da Sensin."],
    ["count-1", 5508, "id", "Mahasuci Allah, dan", "kalimat-Nya"],
    ["count-1", 5508, "tr", "Allah’ı; yarattıklarının", "(tesbih ederim)."],
    ["count-2", 5516, "tr", "Allah'a hamt", "tenzih ederim"],
    ["count-la-ilaha", 65905, "tr", "Allah'tan başka hak", "gücü yeter."],
    ["tawheed-la-ilaha-evening", 65905, "tr", "Allah'tan başka hak", "gücü yeter."],
];

const cache = new Map();
const hadith = (id, lang) => {
    const key = `${id}/${lang}`;
    if (!cache.has(key)) cache.set(key, (async () => {
        const res = await fetch(`${API}?language=${lang}&id=${id}`);
        if (!res.ok) throw new Error(`${key}: HTTP ${res.status}`);
        return (await res.json()).hadeeth.replace(/\s+/g, " ");
    })());
    return cache.get(key);
};

const texts = await Promise.all(TEXTS.map(async ([card, id, lang, first, last, opts]) => {
    const full = await hadith(id, lang);
    const from = full.indexOf(first);
    const to = opts?.last ? full.lastIndexOf(last) : full.indexOf(last, from);
    if (from < 0 || to < from) throw new Error(`${card} ${lang}: the words are no longer in hadith ${id}`);
    return {card, id, lang, text: full.slice(from, to + last.length)};
}));

const data = JSON.parse(readFileSync(DATA, "utf8"));
for (const {card, id, lang, text} of texts) {
    const item = data.find((x) => x.id === card);
    if (!item) throw new Error(`${card}: not in data.json`);
    item.translation[lang] = text;
    item.hadeethenc = {...item.hadeethenc, [lang]: id};
}
writeFileSync(DATA, `${JSON.stringify(data, null, 2)}\n`);
console.log(`${texts.length} texts from HadeethEnc.com`);
