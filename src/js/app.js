import { Prefs } from './prefs.js';

// Today's Hijri month (1-12) and day, from the Umm al-Qura calendar built into the
// browser. Where the browser has no Hijri calendar, an arithmetic estimate (can be
// 1-2 days off). Null if neither works.
export function hijriToday(date = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", {month: "numeric", day: "numeric"})
            .formatToParts(date);
        const month = Number(parts.find((p) => p.type === "month")?.value);
        const day = Number(parts.find((p) => p.type === "day")?.value);
        if (month >= 1 && month <= 12 && day >= 1 && day <= 30) return {month, day};
    } catch {
        // no Hijri calendar here: estimate below
    }
    return hijriEstimate(date);
}

// Arithmetic (tabular) Hijri date. Only a fallback for old browsers.
function hijriEstimate(date) {
    const year = date.getFullYear();
    if (year < 1700) return null;
    let m = date.getMonth() + 1;
    let y = year;
    if (m < 3) {
        y -= 1;
        m += 12;
    }
    const a = Math.floor(y / 100);
    const b = 2 - a + Math.floor(a / 4);
    const jd = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + date.getDate() + b - 1524;
    let day = ((jd + 1 - 1948440) % 10631) % 354;
    for (let i = 0; i < 12; i++) {
        const length = (i % 2 === 0) ? 30 : 29;
        if (day <= length) return {month: i + 1, day};
        day -= length;
    }
    return null;
}

export const App = {
    adhkarData: [],
    uiStrings: {},
    currentLang: "en",
    showDetails: true,
    currentCategory: "morning",
    isKidsMode: false,
    isHapticEnabled: true,
    currentUtterance: null,
    currentAudioId: null, // Unified tracker for highlights and toggles
    deferredPrompt: null,
    favorites: [],
    focusState: {currentVal: 0, targetVal: 0, cardId: null},
    searchQuery: "",
    checkFestivals() {
        const bBody = document.body;
        bBody.classList.remove('fest-ramadan', 'fest-eid-fitr', 'fest-eid-adha', 'fest-hajj');
        if (Prefs.get("wird_show_decorations") === "false") return;

        const hijri = hijriToday();
        if (!hijri) return;
        const {month: hMonth, day: hDay} = hijri;
        if (hMonth === 9) bBody.classList.add('fest-ramadan');
        else if (hMonth === 10 && hDay <= 3) bBody.classList.add('fest-eid-fitr');
        else if (hMonth === 12) {
            if (hDay <= 9) bBody.classList.add('fest-hajj');
            else if (hDay <= 13) bBody.classList.add('fest-eid-adha');
        }
    },
};
