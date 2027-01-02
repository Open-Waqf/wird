import { App } from './app.js';

export const MAIN_CATEGORIES = ["waking", "morning", "evening", "sleep"];

export const el  = (id) => document.getElementById(id);
export const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// Injected after Storage is created in script.js
let _Storage = null;
export function connectStorage(s) { _Storage = s; }

export function normalizeText(str) {
    if (!str) return "";
    return str
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "") // Remove Latin diacritics
        .replace(/[\u0617-\u061A\u064B-\u0652]/g, "") // Remove Arabic harakat
        .toLowerCase();
}

export function escapeHTML(str) {
    if (!str) return "";
    return str.replace(/[&<>'"]/g, tag => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[tag] || tag));
}

export function highlightText(text, query) {
    if (!query || !text) return escapeHTML(text);
    const escapedText = escapeHTML(text);
    const escapedQuery = escapeHTML(query).replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    const regex = new RegExp(`(${escapedQuery})`, 'gi');
    return escapedText.replace(regex, '<mark class="search-highlight">$1</mark>');
}

export function formatShortDate(dStr) {
    try {
        const d = new Date(dStr);
        if (Number.isNaN(d.getTime())) return dStr;
        return d.toLocaleDateString(App.currentLang || "en", {year: "numeric", month: "short", day: "numeric"});
    } catch {
        return dStr;
    }
}

export function isItemDoneInCategory(state, category, itemId) {
    const key = _Storage.getStorageKeyForCategory(category, itemId);
    return state.completedIds.includes(key);
}

// Guidance (a Sunnah act described, e.g. "if you see a bad dream") has no counter
// and does not count for a category's completion or the streak.
export function countsForCompletion(item) {
    return item?.type !== "guidance";
}

// Surahs a card asks you to read (for example As-Sajdah and Al-Mulk at night), on quran.com.
export function readLinks(item) {
    const t = (key) => App.uiStrings?.[App.currentLang]?.[key] || App.uiStrings?.en?.[key];
    const surahs = Array.isArray(item?.read) ? item.read.filter((r) => Number.isInteger(r?.surah)) : [];
    return surahs.map((r) => {
        const name = t(`qname_${r.surah}`) || String(r.surah);
        const label = r.ayah ? `${name} ${r.ayah}` : name;
        return {
            label,
            href: `https://quran.com/${r.surah}${r.ayah ? `/${encodeURIComponent(r.ayah)}` : ""}`,
            aria: (t("aria_read_quran") || "Read {name} on Quran.com").replace("{name}", label),
        };
    });
}

export function isCategoryCompleteDynamic(state, category) {
    if (category === "favorites") {
        const favs = (App.favorites || [])
            .map((id) => App.adhkarData.find((x) => x.id === id))
            .filter(Boolean)
            .filter(countsForCompletion);
        if (favs.length === 0) return false;
        return favs.every((it) => isItemDoneInCategory(state, "favorites", it.id));
    }

    const target = App.adhkarData.filter((item) => {
        const cats = Array.isArray(item.category) ? item.category : [item.category];
        if (!cats.includes(category)) return false;
        if (App.isKidsMode && !item.is_kids) return false;
        return countsForCompletion(item);
    });

    if (target.length === 0) return false;
    return target.every((it) => isItemDoneInCategory(state, category, it.id));
}

export function syncNavEffects() {
    const nav = document.querySelector('nav');
    if (!nav) return;

    const state = _Storage.getSavedState();

    // Dynamic completion (respects Kids Mode)
    const allDone = MAIN_CATEGORIES.every(cat => isCategoryCompleteDynamic(state, cat));

    if (allDone) {
        nav.classList.add('nav-reward-all-done');
    } else {
        nav.classList.remove('nav-reward-all-done');
    }
}

// A dhikr's source in the app's language, e.g. "Al-Bukhari 6312; Muslim 2711" or
// "صحيح البخاري 6312؛ صحيح مسلم 2711". Book names come from strings.json (src_*);
// numbers stay in Western digits in every language. Data without a structured
// source (older data.json) falls back to its English "reference".
// The language a card's translation is shown in: the user's, or English when the card has none.
export function translationLang(item, lang = App.currentLang) {
    return item?.translation?.[lang] ? lang : "en";
}

// "Translation: Rowwad Translation Center · QuranEnc.com v1.0.22" for a text taken from
// QuranEnc, which asks for its name and the version to be shown. Empty for every other card.
export function translationCredit(item, lang = App.currentLang) {
    const shown = translationLang(item, lang);
    const credit = item?.translation_credit?.[shown];
    if (!credit?.by || !credit?.version) return "";
    const pattern = App.uiStrings?.[lang]?.translation_credit ?? App.uiStrings?.en?.translation_credit ?? "";
    return pattern.replace("{by}", credit.by).replace("{version}", credit.version);
}

// The full hadith on HadeethEnc.com, for a translation taken from there. HadeethEnc asks for
// its name and this link wherever the text is shown. Empty for every other card.
export function hadeethEncUrl(item, lang = App.currentLang) {
    const shown = translationLang(item, lang);
    const id = item?.hadeethenc?.[shown];
    return id ? `https://hadeethenc.com/${shown}/browse/hadith/${id}` : "";
}

// Where a translation taken from HadeethEnc.com or IslamHouse.com can be read: {name, url}.
// Both ask for their name and a link, IslamHouse also for the translator or the book. Null for every other card.
export function translationLink(item, lang = App.currentLang) {
    const hadeethEnc = hadeethEncUrl(item, lang);
    if (hadeethEnc) return {name: "HadeethEnc.com", url: hadeethEnc};
    const book = item?.islamhouse?.[translationLang(item, lang)];
    return book ? {name: `${book.by} · IslamHouse.com`, url: book.url} : null;
}

// The line that goes with a translation when it is copied or shared.
export function translationAttribution(item, lang = App.currentLang) {
    const link = translationLink(item, lang);
    return link ? `${link.name}: ${link.url}` : translationCredit(item, lang);
}

export function formatSource(item, lang = App.currentLang) {
    const sources = Array.isArray(item?.source) ? item.source : [];
    if (sources.length === 0) return item?.reference || "";
    const t = (key) => App.uiStrings?.[lang]?.[key] ?? App.uiStrings?.en?.[key] ?? "";
    const parts = sources.map((s) => {
        if (s.book === "quran") {
            const name = App.uiStrings?.[lang]?.[`surah_${s.surah}`]; // Arabic only
            const label = `${t("src_quran")} ${name || s.surah}`;
            if (!s.ayah) return label;
            return name ? `${label}: ${s.ayah}` : `${label}:${s.ayah}`;
        }
        const book = t(`src_${s.book}`) || s.book;
        return s.number ? `${book} ${s.number}` : book;
    });
    return parts.join(t("src_separator") || "; ");
}
