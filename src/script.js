import { createHapticsEngine } from './js/haptics.js';
import { Prefs } from './js/prefs.js';
import { createStorage } from './js/storage.js';
import { createStreak } from './js/streak.js';
import { createFavorites } from './js/favorites.js';
import { createReminders } from './js/reminders.js';
import { createAudioController } from './js/audio.js';
import { createUI } from './js/ui.js';
import { createFocus } from './js/focus.js';
import { createBigCard } from './js/bigcard.js';
import { createBackup } from './js/backup.js';
import { App } from './js/app.js';
import { MAIN_CATEGORIES, el, connectStorage, syncNavEffects, isCategoryCompleteDynamic, normalizeText, escapeHTML, highlightText, formatShortDate, formatSource } from './js/utils.js';
import { initServiceWorker } from './js/sw-init.js';
import { closeSettings, initSettingsUI, isSettingsOpen } from './js/settings.js';
import { initHomeWidgets } from './js/widgets.js';
import { wireGlobalListeners } from './js/listeners.js';

(() => {
    // ==========================================
    // 0. CONSTANTS
    // ==========================================
    const SUPPORTED_LANGS = new Set(["en", "ar", "fr", "it", "es", "id", "tr"]);

    // ==========================================
    // 0b. SMALL DOM HELPERS
    // ==========================================
    const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

    async function fetchWithTimeout(resource, options = {}) {
        const { timeout = 5000 } = options;
        const controller = new AbortController();
        const id = setTimeout(() => controller.abort(), timeout);
        try {
            const response = await fetch(resource, {
                ...options,
                signal: controller.signal
            });
            clearTimeout(id);
            return response;
        } catch (e) {
            clearTimeout(id);
            throw e;
        }
    }

    async function requestPersistentWebStorage() {
        // Web-only: native app data uses Capacitor Preferences.
        const cap = window.Capacitor;
        if (cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform()) return;

        const storageApi = navigator.storage;
        if (!storageApi || typeof storageApi.persist !== "function") return;

        try {
            if (typeof storageApi.persisted === "function") {
                const alreadyPersistent = await storageApi.persisted();
                if (alreadyPersistent) return;
            }
            await storageApi.persist();
        } catch {
            // Best-effort only; ignore unsupported/denied cases.
        }
    }

    // ==========================================
    // 0d. FIRST-RUN LANGUAGE DETECTION (strictly first run)
    // ==========================================
    // The phone's languages in order of preference: the first one Wird supports wins
    // (a German phone with French second opens in French). English if none.
    function detectSystemLang() {
        const list = (navigator.languages && navigator.languages.length)
            ? navigator.languages
            : [navigator.language || "en"];
        for (const raw of list) {
            // "it-IT" -> "it". "in" is the old code for Indonesian that some Android versions still give.
            const primary = String(raw || "").toLowerCase().split("-")[0].replace(/^in$/, "id");
            if (SUPPORTED_LANGS.has(primary)) return primary;
        }
        return "en";
    }

    async function initFirstRunLanguage() {
        const saved = Prefs.get("userLang");
        if (saved && SUPPORTED_LANGS.has(saved)) return saved;

        // Only detect if missing
        if (!saved) {
            const detected = detectSystemLang();
            await Prefs.set("userLang", detected);
            return detected;
        }

        // If saved is unsupported, fall back to English (safe)
        await Prefs.set("userLang", "en");
        return "en";
    }

    // ==========================================
    // 2. HAPTICS ENGINE (Capacitor first, Web fallback, never throws)
    // ==========================================
    const HapticsEngine = createHapticsEngine(() => App.isHapticEnabled);

    // ==========================================
    // 2b. STATUS BAR ENGINE (Safe Native Access)
    // ==========================================
    const StatusBarHelper = (() => {
        async function setStyle(isDark) {
            // 1. Safety Check: Are we native?
            const cap = window.Capacitor;
            if (!cap || !cap.isNativePlatform()) return;

            // 2. Access Plugin via Global (No Import needed)
            const SB = cap.Plugins?.StatusBar;
            if (!SB) return;

            // 3. Set Style safely using Strings
            try {
                // 'DARK' style = White Text (for Dark backgrounds)
                // 'LIGHT' style = Black Text (for Light backgrounds)
                await SB.setStyle({style: isDark ? 'DARK' : 'LIGHT'});
            } catch (e) {
                // Fail silently if plugin missing
            }
        }

        return {setStyle};
    })();

    // ==========================================
    // 3. STORAGE (behavior-preserving)
    // ==========================================
    const Storage = createStorage(() => ({
        App, Prefs, MAIN_CATEGORIES, UI, Streak, Reminders, HapticsEngine, syncNavEffects, isCategoryCompleteDynamic
    }));

    // Wire Storage into utils — MUST happen before init() runs,
    // as syncNavEffects / isItemDoneInCategory use _Storage at call time.
    connectStorage(Storage);

    // ==========================================
    // 4. FAVORITES
    // ==========================================
    const Favorites = createFavorites(() => ({ App, Prefs, HapticsEngine, UI }));

    // ==========================================
    // 5. BACKUP
    // ==========================================
    const Backup = createBackup(() => ({ App, Prefs, Storage, UI }));

    // ==========================================
    // 6. STREAK
    // ==========================================
    const Streak = createStreak(() => ({ App, Prefs, WidgetSync, formatShortDate }));

    // ==========================================
    // 7. FOCUS MODE
    // ==========================================
    const Focus = createFocus(() => ({ App, Storage, UI }));
    const BigCard = createBigCard(() => ({ App, Prefs, UI, isNativeCapacitor, openExternal }));

    // ==========================================
    // 7.5. AUDIO CONTROLLER (Human Recitations)
    // ==========================================
    const AudioController = createAudioController(() => ({ App, UI, CFG, projectUrl }));

    function isNativeCapacitor() {
        const cap = window.Capacitor;
        if (!cap) return false;
        if (typeof cap.isNativePlatform === "function") return cap.isNativePlatform();
        const p = typeof cap.getPlatform === "function" ? cap.getPlatform() : "web";
        return p !== "web";
    }

    async function openExternal(url) {
        const Browser = window.Capacitor?.Plugins?.Browser;
        if (Browser?.open) {
            try {
                await Browser.open({url});
                return;
            } catch {
            }
        }
        window.open(url, "_blank", "noopener");
    }

    const WidgetSync = {
        async requestUpdate() {
            if (!isNativeCapacitor()) return;
            const updater = window.Capacitor?.Plugins?.WidgetUpdater;
            if (!updater?.update) return;
            try {
                await updater.update();
            } catch (e) {
                console.warn("Widget update failed", e);
            }
        }
    };

    function CFG(key, fallback = "") {
        // config lives in merged language dict because you spread defaults into each language
        return App.uiStrings?.[App.currentLang]?.[key] ?? App.uiStrings?.en?.[key] ?? fallback;
    }

    function projectUrl() {
        return String(CFG("website", "https://wird.open-waqf.org/")).replace(/\/+$/, "");
    }

    function apkUrl() {
        // prefer apk_url; fallback to website + /app/wird.apk
        const direct = CFG("apk_url", "");
        if (direct) return direct;
        return `${projectUrl()}/app/wird.apk`;
    }

    function contactEmail() {
        return CFG("contact_email", "wird-app@proton.me");
    }

    // ==========================================
    // 8. UI
    // ==========================================
    const UI = createUI(() => ({
        App, Prefs, Storage, HapticsEngine, AudioController, Favorites, Focus,
        MAIN_CATEGORIES, isCategoryCompleteDynamic, normalizeText, escapeHTML,
        highlightText, formatSource, isNativeCapacitor, openExternal, projectUrl, syncNavEffects
    }));

    // ==========================================
    // 8.5. REMINDERS & NOTIFICATIONS
    // ==========================================
    const Reminders = createReminders(() => ({ App, Prefs, Storage, UI, BigCard }));

    // getDeps factory — passed to extracted modules that need runtime instances
    function getDeps() {
        return {
            BigCard,
            App, Prefs, Storage, UI, Reminders, Focus, Backup,
            HapticsEngine, AudioController, Favorites, Streak,
            projectUrl
        };
    }

    // The category that fits the time of day: 04:00-12:59 morning,
    // 13:00-19:59 evening, 20:00-03:59 sleep.
    function categoryForNow() {
        const hour = new Date().getHours();
        if (hour >= 4 && hour < 13) return "morning";
        if (hour >= 13 && hour < 20) return "evening";
        return "sleep";
    }

    // The list to open when nothing else chose one. The clock alone cannot tell "just woke up"
    // from "awake since Fajr", so what was done decides: Waking comes first on the first opening
    // of the day, for a user who finished it in the last 7 days. Opened once and left without a
    // count, it does not come back that day.
    function categoryToOpen() {
        const now = categoryForNow();
        const hour = new Date().getHours();
        if (hour < 3 || hour >= 13) return now;
        if (Storage.getSavedState().categoriesDone.waking || Storage.isStarted("morning")) return now;
        if (!Storage.isStarted("waking")) {
            const today = Storage.getTodayKey();
            if (Prefs.get("wird_waking_shown") === today || !Storage.usedLately("waking")) return now;
            Prefs.set("wird_waking_shown", today).catch((e) => console.warn("Not saved", e)); // no wait at startup
        }
        return "waking";
    }

    // Back to the front after the 3 AM day change (the app can stay in memory
    // overnight): show the new day instead of yesterday's ticks and counts.
    function showNewDayIfChanged() {
        if (document.visibilityState === "hidden") return;
        if (!App.renderedDayKey || Storage.getTodayKey() === App.renderedDayKey) return;
        if (!App.searchQuery) App.currentCategory = categoryToOpen();
        UI.updateCategoryUI();
        UI.render(false);
        BigCard.refresh();
        Streak.refreshUI();
        syncNavEffects();
        setTimeout(() => UI.scrollToActiveCategory(), 300);
    }

    // ==========================================
    // 10. INIT (Updated for SEO & Capacitor Safety)
    // ==========================================
    async function init() {
        try {
            // --- 0. PREFERENCES & MIGRATION ---
            await Prefs.migrate();
            await Prefs.loadAll();
            await requestPersistentWebStorage();

            // --- 1. SETTINGS SYNC ---
            App.currentLang = await initFirstRunLanguage();
            App.showDetails = Prefs.get("showDetails") !== "false";
            App.isKidsMode = Prefs.get("isKidsMode") === "true";
            App.isHapticEnabled = Prefs.get("isHapticEnabled") !== "false";
            try {
                App.favorites = JSON.parse(Prefs.get("wird_favorites") || "[]");
            } catch {
                App.favorites = [];
            }

            document.documentElement.lang = App.currentLang;
            document.documentElement.dir = App.currentLang === "ar" ? "rtl" : "ltr";

            // --- 2. Version (written into the bundle at build time, see scripts/build-js.js) ---
            console.log(`✅ Wird App Script [v${__APP_VERSION__}] Loaded`);
            const versionEl = el("appVersion");
            if (versionEl) versionEl.innerText = `v${__APP_VERSION__}`;

            // --- 2. SEO: Handle URL Language Param ---
            // This allows links like wird.open-waqf.org/?lang=fr to work for Google
            const urlParams = new URLSearchParams(window.location.search);
            const urlLang = urlParams.get('lang');
            if (urlLang && SUPPORTED_LANGS.has(urlLang)) {
                // A shared dhikr opens in the sender's language, but the reader's own choice is kept.
                if (!urlParams.has("adhkar")) await Prefs.set("userLang", urlLang);
                App.currentLang = urlLang;
            }

            // --- 3. Capacitor Native Bridge (Safe Mode) ---
            const capApp = window.Capacitor?.Plugins?.App; // Safe access

            if (capApp) {
                // Only attach this listener if we are actually in the Native App
                capApp.addListener('backButton', ({canGoBack}) => {
                    const focusModal = el('focusModal');

                    // Priority 1: Close Focus Modal
                    if (focusModal && !focusModal.classList.contains('hidden')) {
                        Focus.close();
                    }
                    else if (BigCard.isOpen()) {
                        BigCard.close();
                    }
                    // Priority 2: Close Settings Modal
                    else if (isSettingsOpen()) {
                        closeSettings();
                    }
                    // Priority 3: Go back in history (if any)
                    else if (canGoBack) {
                        window.history.back();
                    }
                    // Priority 4: Exit App
                    else {
                        capApp.exitApp();
                    }
                });
            }

            // --- 4. Load Data & Strings ---
            let adhkarRes, stringsRes;
            try {
                [adhkarRes, stringsRes] = await Promise.all([
                    fetchWithTimeout("data.json"),
                    fetchWithTimeout("strings.json")
                ]);
            } catch (e) {
                console.error("Data load failed, using empty defaults", e);
                adhkarRes = null;
                stringsRes = null;
            }

            if (adhkarRes) App.adhkarData = await adhkarRes.json(); else App.adhkarData = [];

            let rawStrings = null;
            try {
                rawStrings = stringsRes ? await stringsRes.json() : null;
            } catch {
                rawStrings = null;
            }

            App.uiStrings = {};
            if (rawStrings) {
                const defaults = rawStrings.default || {};
                Object.keys(rawStrings).forEach((lang) => {
                    if (lang !== "default") App.uiStrings[lang] = {...defaults, ...rawStrings[lang]};
                });
            } else {
                App.uiStrings.en = {};
            }

            if (!App.uiStrings[App.currentLang]) {
                App.currentLang = "en";
                await Prefs.set("userLang", "en");
            }

            // --- 5. Handle "Verify" Redirects ---
            const verifyId = urlParams.get("verify");
            if (verifyId) {
                const it = App.adhkarData.find((x) => x.id === verifyId);
                if (it?.verify_url) {
                    if (isNativeCapacitor()) {
                        await openExternal(it.verify_url);
                    } else {
                        window.location.href = it.verify_url;
                    }
                    return;
                }
            }

            // --- 5.5. Handle "Adhkar" Deep Links (Share URLs) ---
            const validCats = ["morning", "evening", "waking", "sleep", "favorites"];
            const adhkarId = urlParams.get("adhkar");
            let sharedCat = null;

            if (adhkarId) {
                const it = App.adhkarData.find((x) => x.id === adhkarId);
                if (it) {
                    // If Kids Mode would hide the shared item, disable it so the link works
                    if (App.isKidsMode && !it.is_kids) {
                        App.isKidsMode = false;
                        await Prefs.set("isKidsMode", "false");
                        await Storage.kidsModeChanged();
                        UI.toast(App.uiStrings[App.currentLang]?.kids_mode_disabled_link || "Kids Mode was turned off to show this link.", "info", 3500);
                    }

                    // Set category based on the shared item (so it appears in the list)
                    const itemCats = Array.isArray(it.category) ? it.category : [it.category];
                    const now = categoryForNow();
                    sharedCat = itemCats.includes(now) ? now : itemCats.find((c) => validCats.includes(c));

                    // Remember the item to scroll to after render
                    App.pendingScrollToAdhkarId = adhkarId;

                    // Clean URL so refresh doesn't stick
                    window.history.replaceState({}, document.title, window.location.pathname);
                }
            }

            // --- 6. Category Shortcut ---
            const shortcutCat = urlParams.get("category");

            if (shortcutCat && validCats.includes(shortcutCat)) {
                App.currentCategory = shortcutCat;
                window.history.replaceState({}, document.title, window.location.pathname);
            } else {
                App.currentCategory = sharedCat || categoryToOpen();
            }

            // --- 7. Setup External Links (Native vs Web) ---
            const contactBtn = el("contactBtn");
            if (contactBtn) {
                const email = contactEmail();
                contactBtn.href = `mailto:${email}`;
                contactBtn.addEventListener("click", (e) => {
                    if (!isNativeCapacitor()) return;
                    e.preventDefault();
                    openExternal(`mailto:${email}`);
                });
            }

            const apkLink = el("apkDownloadLink");
            if (apkLink) {
                if (isNativeCapacitor()) {
                    // HIDE IT IN ANDROID APP
                    apkLink.closest('div').style.display = 'none';
                } else {
                    const url = apkUrl();
                    apkLink.href = url;
                    apkLink.addEventListener("click", (e) => {
                        if (!isNativeCapacitor()) return;
                        e.preventDefault();
                        openExternal(url);
                    });
                }
            }

            // --- 8. Theme Init ---
            // Four looks: follow the phone, Light, Dark, Black (OLED). The saved values stay
            // darkMode + oledMode (older versions and backups read them), plus followSystemTheme.
            // A user who never chose follows the phone.
            const themeToggle = el("themeToggle");
            const themePicker = el("themePicker");
            const systemDark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
            let isDark = false;

            function themeChoice() {
                const follow = Prefs.get("followSystemTheme");
                if (follow === "true" || (follow === null && Prefs.get("darkMode") === null)) return "system";
                if (Prefs.get("darkMode") !== "true") return "light";
                return Prefs.get("oledMode") === "true" ? "black" : "dark";
            }

            function updateWebMetaTheme(isDark) {
                let meta = document.querySelector('meta[name="theme-color"]');
                if (!meta) {
                    meta = document.createElement('meta');
                    meta.name = "theme-color";
                    document.head.appendChild(meta);
                }
                meta.content = isDark ? "#0f172a" : "#ffffff";
            }

            function applyTheme() {
                const choice = themeChoice();
                const look = choice === "system" ? (systemDark?.matches ? "dark" : "light") : choice;
                isDark = look !== "light";
                const isOled = look === "black";
                document.body.classList.toggle("dark", isDark);
                document.body.classList.toggle("oled", isOled);
                if (themeToggle) themeToggle.innerText = isDark ? "☀️" : "🌙";
                themePicker?.querySelectorAll(".theme-opt").forEach((btn) => {
                    btn.setAttribute("aria-checked", String(btn.dataset.theme === choice));
                    btn.tabIndex = btn.dataset.theme === choice ? 0 : -1;
                });
                updateWebMetaTheme(isDark);
                StatusBarHelper.setStyle(isDark);
                // Mirror to localStorage so the inline head script can suppress the
                // white flash on next launch (needed on Android where Prefs is async).
                try {
                    localStorage.setItem("followSystemTheme", String(choice === "system"));
                    localStorage.setItem("darkMode", String(isDark));
                    localStorage.setItem("oledMode", String(isOled));
                } catch (_) {}
            }

            async function setTheme(choice) {
                await Prefs.set("followSystemTheme", String(choice === "system"));
                if (choice !== "system") await Prefs.set("darkMode", String(choice !== "light"));
                // Light keeps the OLED choice, so the moon button goes back to Black.
                if (choice === "dark" || choice === "black") await Prefs.set("oledMode", String(choice === "black"));
                applyTheme();
            }

            if (themeToggle) {
                // Quick flip between light and dark; it leaves "follow the phone".
                themeToggle.onclick = () => setTheme(isDark ? "light" : (Prefs.get("oledMode") === "true" ? "black" : "dark"));
            }

            // Tap, or arrow keys, to choose in a row of role="radio" buttons.
            function wireRadioGroup(group, choose) {
                group.onclick = (e) => {
                    const btn = e.target.closest('[role="radio"]');
                    if (btn) choose(btn);
                };
                group.onkeydown = (e) => {
                    const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
                    if (!step) return;
                    e.preventDefault();
                    const list = [...group.querySelectorAll('[role="radio"]')];
                    const rtl = getComputedStyle(group).direction === "rtl" && (e.key === "ArrowLeft" || e.key === "ArrowRight");
                    const at = list.findIndex((b) => b.getAttribute("aria-checked") === "true");
                    const next = list[(at + (rtl ? -step : step) + list.length) % list.length];
                    choose(next).then(() => next.focus());
                };
            }

            // --- 8b. Main colour (green is the default; the colours are in www/style.css) ---
            const accentPicker = el("accentPicker");
            const ACCENTS = ["green", "blue", "violet", "copper"];

            function applyAccent() {
                const saved = Prefs.get("accentColour");
                const accent = ACCENTS.includes(saved) ? saved : "green";
                if (accent === "green") delete document.documentElement.dataset.accent;
                else document.documentElement.dataset.accent = accent;
                accentPicker?.querySelectorAll(".accent-opt").forEach((btn) => {
                    const on = btn.dataset.accentChoice === accent;
                    btn.setAttribute("aria-checked", String(on));
                    btn.tabIndex = on ? 0 : -1;
                });
                // Read by the inline head script, so the next start has the right colour at once.
                try {
                    localStorage.setItem("accentColour", accent);
                } catch (_) {}
            }

            async function setAccent(accent) {
                await Prefs.set("accentColour", accent);
                applyAccent();
            }

            if (accentPicker) wireRadioGroup(accentPicker, (btn) => setAccent(btn.dataset.accentChoice));
            applyAccent();

            if (themePicker) wireRadioGroup(themePicker, (btn) => setTheme(btn.dataset.theme));

            // --- 8c. One big card ---
            const bigCardBtn = el("bigCardBtn");
            if (bigCardBtn) bigCardBtn.onclick = () => BigCard.open();
            const bigCardToggle = el("bigCardToggle");
            if (bigCardToggle) {
                bigCardToggle.checked = Prefs.get("wird_big_card") === "true";
                bigCardToggle.onchange = async (e) => {
                    const on = e.target.checked;
                    await Prefs.set("wird_big_card", String(on));
                    // Show it at once, on the open list, instead of at the next category.
                    // Not over a search or an empty list: there it starts with the next list.
                    if (on && !bigCardBtn?.classList.contains("hidden")) {
                        closeSettings();
                        BigCard.open();
                    }
                };
            }
            const bigCardNextPicker = el("bigCardNextPicker");
            const paintBigCardNext = () => {
                const saved = Prefs.get("wird_big_card_next") === "auto" ? "auto" : "tap";
                bigCardNextPicker?.querySelectorAll("[data-next]").forEach((btn) => {
                    btn.setAttribute("aria-checked", String(btn.dataset.next === saved));
                    btn.tabIndex = btn.dataset.next === saved ? 0 : -1;
                });
            };
            if (bigCardNextPicker) wireRadioGroup(bigCardNextPicker, async (btn) => {
                await Prefs.set("wird_big_card_next", btn.dataset.next);
                paintBigCardNext();
            });
            paintBigCardNext();

            const quranEncLink = el("quranEncLink");
            if (quranEncLink) quranEncLink.onclick = (e) => {
                if (!isNativeCapacitor()) return;
                e.preventDefault();
                openExternal(quranEncLink.href);
            };

            systemDark?.addEventListener?.("change", () => {
                if (themeChoice() === "system") applyTheme();
            });

            // --- 9. Final Render & UI ---
            const langSelect = el("langSelect");
            if (langSelect) langSelect.value = App.currentLang;

            // Apply Dynamic Meta Title for SEO (e.g. "Wird - Morning")
            if (App.uiStrings[App.currentLang]?.app_name) {
                document.title = App.uiStrings[App.currentLang].app_name + " - " + (App.uiStrings[App.currentLang][App.currentCategory] || "Adhkar");
            }

            applyTheme();
            UI.applyUITranslations();
            UI.render(false);
            UI.updateCategoryUI();
            // Before the page shows, so the list is not seen first. A shared dhikr opens in the list.
            if (!App.pendingScrollToAdhkarId) BigCard.openIfWanted();
            // Reveal content now that translations + render are done (no language flash).
            document.body.classList.add("app-ready");
            // Seasonal decorations right after the first screen: the Hijri calendar costs
            // ~60 ms on its first use on a phone, which must not delay startup.
            setTimeout(() => App.checkFestivals(), 0);

            // Scroll to shared adhkar card (if any)
            if (App.pendingScrollToAdhkarId) {
                setTimeout(() => {
                    const id = App.pendingScrollToAdhkarId;

                    // Favorite button exists on every card and carries data-id
                    const anyEl = document.querySelector(`[data-id="${CSS.escape(id)}"]`);
                    const card = anyEl?.closest(".adhkar-card");

                    if (card) {
                        card.scrollIntoView({behavior: "smooth", block: "start"});

                        // Optional: temporary highlight so user sees it immediately
                        card.classList.add(
                            "ring-2",
                            "ring-emerald-400",
                            "ring-offset-2",
                            "ring-offset-white",
                            "dark:ring-offset-slate-900"
                        );
                        setTimeout(() => {
                            card.classList.remove(
                                "ring-2",
                                "ring-emerald-400",
                                "ring-offset-2",
                                "ring-offset-white",
                                "dark:ring-offset-slate-900"
                            );
                        }, 2000);
                    }

                    App.pendingScrollToAdhkarId = null;
                }, 300);
            }

            // Safe Scroll
            setTimeout(() => {
                UI.scrollToActiveCategory();
            }, 300);

            syncNavEffects();
            UI.initFontSize();
            UI.initVoiceSpeed();
            initSettingsUI();
            initHomeWidgets({ App, UI, isNativeCapacitor });
            AudioController.init();
            await Reminders.init();
            // Launch must NOT award a streak — a streak/active-day is earned only by
            // completing a main category (Storage.saveCategoryComplete → awardForToday).
            // Here we only refresh the streak/visualizer display (read-only).
            Streak.refreshUI();

            // Housekeeping after the UI is ready: never blocks or breaks startup.
            Storage.compactOldDays().catch((e) => console.warn("History compaction skipped", e));

        } catch (e) {
            console.error("Init error:", e);
        }
    }

    // ==========================================
    // 13. BOOT
    // ==========================================
    (async () => {
        await init();
        wireGlobalListeners(getDeps);
        initServiceWorker(getDeps);
        window.Capacitor?.Plugins?.App?.addListener?.("resume", showNewDayIfChanged); // Android app
        document.addEventListener("visibilitychange", showNewDayIfChanged);            // website
    })();

})();
