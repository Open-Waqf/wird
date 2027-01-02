// ==========================================
// ONE BIG CARD: the open list full screen, one dhikr at a time.
// A tap anywhere counts. When the count is full, the next tap opens the next unfinished
// dhikr, or the app goes on by itself (Settings, "wird_big_card_next"). The end screen always
// comes by itself. It shows the Sunnah cards of the list that ask to read a surah, if any.
// Counting goes through UI.countItem, the same code as a tap on a card in the list.
// ==========================================
import { countsForCompletion, escapeHTML, formatSource, readLinks, translationLink } from './utils.js';

const FULL_PAUSE_MS = 500; // taps right after the last count are ignored: fast counting must not skip
const AUTO_NEXT_MS = 700;
const END_CLOSE_MS = 2000; // the end screen closes by itself; a tap closes it sooner
const SWIPE_PX = 60;
const GROW = 1.35; // a short text grows up to this much over the size chosen in Settings
const GROW_FROM_PX = 300; // less on a narrow phone: no growth at this width
const FILL = 0.7; // and never past this part of the card
const MAX_STARS = 10; // Kids Mode: one star per dhikr; a longer list (Favorites) keeps the bar
const STAR = '<svg viewBox="0 0 24 24"><path stroke-linejoin="round" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z"/></svg>';

export function createBigCard(getDeps) {
    const byId = (id) => document.getElementById(id);
    let items = [];
    let sunnah = []; // cards without a counter, shown on the end screen
    let index = 0;
    let ended = false;
    let lockedUntil = 0;
    let autoTimer = null;
    let lastFocus = null;
    let start = null;
    let wired = false;

    const t = (key, fallback) => {
        const { App } = getDeps();
        return App.uiStrings?.[App.currentLang]?.[key] ?? App.uiStrings?.en?.[key] ?? fallback;
    };
    const isRtl = () => document.documentElement.dir === "rtl";
    const isFull = (item) => getDeps().UI.savedCount(item) >= item.repeat;
    // Also after the last count of the list: the end screen needs no extra tap.
    const goesOnByItself = () => getDeps().Prefs.get("wird_big_card_next") === "auto" || items.every(isFull);
    const list = () => getDeps().UI.getFilteredData().filtered.filter(countsForCompletion);

    const api = {
        isOpen: () => byId("bigCard")?.classList.contains("hidden") === false,

        // Opens at the first unfinished dhikr, or at the start of a finished list.
        open() {
            const modal = byId("bigCard");
            items = list();
            sunnah = getDeps().UI.getFilteredData().filtered.filter((item) => !countsForCompletion(item) && readLinks(item).length);
            if (!modal || items.length === 0) return;
            this.wire(modal);
            const wasOpen = this.isOpen();
            clearTimeout(autoTimer);
            index = Math.max(0, items.findIndex((item) => !isFull(item)));
            ended = false;
            lockedUntil = 0;
            if (!wasOpen) lastFocus = document.activeElement;
            modal.classList.remove("hidden");
            document.body.classList.add("modal-open");
            this.draw(true);
            modal.focus();
        },

        // For "One big card" in Settings: a list that is already finished stays a list.
        openIfWanted() {
            const { App, Prefs } = getDeps();
            if (Prefs.get("wird_big_card") !== "true" || App.searchQuery) return;
            if (list().some((item) => !isFull(item))) this.open();
        },

        // The list under the card changed (new day, reminder tapped).
        refresh() {
            if (this.isOpen()) this.open();
        },

        close() {
            const { UI } = getDeps();
            clearTimeout(autoTimer);
            byId("bigCard")?.classList.add("hidden");
            document.body.classList.remove("modal-open");
            UI.updateCategoryUI();
            UI.render(false); // the list shows the new counts
            if (lastFocus?.isConnected) lastFocus.focus();
        },

        draw(moved = false) {
            const { App } = getDeps();
            const modal = byId("bigCard");
            const isAr = App.currentLang === "ar";
            const category = t(App.currentCategory, App.currentCategory);
            const done = items.filter(isFull).length;
            const position = `${index + 1} / ${items.length}`;
            const item = items[index];
            const count = getDeps().UI.savedCount(item);
            const full = count >= item.repeat;
            const show = (id, text) => {
                byId(id).textContent = text;
                byId(id).classList.toggle("hidden", !text);
            };

            modal.classList.toggle("is-full", ended || full);
            modal.classList.toggle("is-ended", ended);
            modal.classList.toggle("has-sunnah", ended && sunnah.length > 0);
            this.drawSunnah(!isAr && App.showDetails);
            byId("bigCardTitle").textContent = ended ? category : `${category} · ${isAr ? `\u2066${position}\u2069` : position}`; // left to right, like the counter
            byId("bigCardProgress").style.width = `${(done / items.length) * 100}%`;
            this.drawStars(App.isKidsMode && items.length <= MAX_STARS);
            byId("bigCardPrev").disabled = ended || index === 0;
            byId("bigCardNext").disabled = ended || index === items.length - 1;

            show("bigCardPre", ended ? "" : item.pre_text || "");
            show("bigCardArabic", ended ? "" : item.arabic);
            const details = !ended && !isAr && App.showDetails;
            show("bigCardTranslit", details ? item.transliteration || "" : "");
            show("bigCardTranslation", details ? item.translation?.[App.currentLang] || item.translation?.en || "" : "");
            show("bigCardSource", ended ? "" : formatSource(item));
            const from = details ? translationLink(item) : null;
            const link = byId("bigCardTranslationLink");
            link.classList.toggle("hidden", !from);
            if (from) {
                link.href = from.url;
                link.textContent = from.name;
            }

            const fill = byId("bigCardFill");
            fill.style.transition = moved ? "none" : ""; // another dhikr: no sliding back
            fill.style.width = ended ? "0" : `${(count / item.repeat) * 100}%`;
            byId("bigCardCount").textContent = ended ? "✓" : String(count);
            byId("bigCardTarget").textContent = ended ? "" : `/ ${item.repeat}`;
            byId("bigCardTap").setAttribute("aria-label", ended ? t("big_card_close", "Tap to close")
                : t("aria_count", "Count, {current} of {total}").replace("{current}", count).replace("{total}", item.repeat));
            byId("bigCardHint").textContent = ended ? t("big_card_close", "Tap to close")
                : !full ? t("tap_anywhere", "Tap Anywhere")
                    : goesOnByItself() ? "✓" : t("big_card_tap_next", "Tap for the next dhikr");

            if (moved) {
                this.fitText();
                byId("bigCardBody").scrollTop = 0;
                const content = byId("bigCardContent");
                content.classList.remove("big-card-in");
                void content.offsetWidth; // restart the animation
                content.classList.add("big-card-in");
            }
        },

        // Only this part scrolls: the title and the ✓ bar stay in place.
        drawSunnah(details) {
            const { App } = getDeps();
            byId("bigCardSunnah").innerHTML = !ended || !sunnah.length ? "" : `
                <p class="big-card-sunnah-label">${escapeHTML(t("label_guidance", "Sunnah"))}</p>
                ${sunnah.map((item) => `<section>
                    <p class="big-card-arabic" dir="rtl" lang="ar">${escapeHTML(item.arabic)}</p>
                    ${details ? `<p class="big-card-translation">${escapeHTML(item.translation?.[App.currentLang] || item.translation?.en || "")}</p>` : ""}
                    <p class="big-card-source">${escapeHTML(formatSource(item))}</p>
                    ${readLinks(item).map(({label, href, aria}) => `<a class="big-card-read" href="${href}" target="_blank" rel="noopener" aria-label="${escapeHTML(aria)}"><span dir="auto">${escapeHTML(label)}</span> <span aria-hidden="true">↗</span></a>`).join("")}
                </section>`).join("")}`;
        },

        // A short text grows into the empty card. A long one keeps the size chosen in Settings
        // and scrolls. Done before the first paint, so the size never jumps.
        fitText() {
            const body = byId("bigCardBody");
            const content = byId("bigCardContent");
            const arabic = byId("bigCardArabic");
            arabic.style.removeProperty("--grow");
            if (ended) return;
            const room = (body.clientHeight - 2 * parseFloat(getComputedStyle(body).paddingTop)) * FILL;
            // A factor, never a size read from the page: with large text on the phone that size
            // already holds the phone's zoom, and writing it back would apply the zoom twice.
            const fits = (grow) => {
                arabic.style.setProperty("--grow", grow);
                return content.offsetHeight <= room;
            };
            let low = 1;
            let high = Math.min(GROW, Math.max(1, body.clientWidth / GROW_FROM_PX));
            if (content.offsetHeight > room || fits(high)) return;
            for (let i = 0; i < 6; i++) {
                const middle = (low + high) / 2;
                if (fits(middle)) low = middle;
                else high = middle;
            }
            fits(low);
        },

        // A count that can be seen with the finger on the number and vibration off: a wave from
        // the finger over the whole card. From the middle for a keyboard or a screen reader.
        showTap(e) {
            if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
            const modal = byId("bigCard");
            const wave = document.createElement("i");
            wave.className = "big-card-wave";
            wave.style.left = `${e?.detail ? e.clientX : modal.clientWidth / 2}px`;
            wave.style.top = `${e?.detail ? e.clientY : modal.clientHeight / 2}px`;
            wave.onanimationend = () => wave.remove();
            modal.append(wave);
            const number = byId("bigCardCount");
            number.classList.remove("bump");
            void number.offsetWidth; // restart the animation
            number.classList.add("bump");
        },

        // Kids Mode: a star turns gold when its dhikr is done.
        drawStars(wanted) {
            const stars = byId("bigCardStars");
            stars.classList.toggle("hidden", !wanted);
            byId("bigCard").classList.toggle("has-stars", wanted);
            if (!wanted) return;
            if (stars.children.length !== items.length) stars.innerHTML = STAR.repeat(items.length);
            [...stars.children].forEach((star, i) => {
                star.classList.toggle("is-on", isFull(items[i]));
                star.classList.toggle("is-now", !ended && i === index);
            });
        },

        // The next unfinished dhikr, also one skipped before. None left: the end screen.
        next() {
            clearTimeout(autoTimer);
            for (let step = 1; step <= items.length; step++) {
                const at = (index + step) % items.length;
                if (!isFull(items[at])) {
                    index = at;
                    this.draw(true);
                    return;
                }
            }
            ended = true;
            this.draw(true);
            if (sunnah.length) { // time to read: it stays open, and a fast extra tap does not close it
                lockedUntil = performance.now() + FULL_PAUSE_MS;
                return;
            }
            autoTimer = setTimeout(() => {
                if (this.isOpen() && ended) this.close();
            }, END_CLOSE_MS);
        },

        // Moves without counting. Nothing is ever uncounted by moving.
        go(step) {
            const at = index + step;
            if (ended || at < 0 || at >= items.length) return;
            clearTimeout(autoTimer);
            index = at;
            lockedUntil = 0;
            this.draw(true);
        },

        async tap(e) {
            if (ended && !sunnah.length) {
                this.close();
                return;
            }
            if (performance.now() < lockedUntil) return;
            if (ended) {
                // A tap on the text, or next to a surah button, must not close it: only the ✓ bar
                if (!e || e.target.closest("#bigCardTap")) this.close();
                return;
            }
            const item = items[index];
            if (isFull(item)) {
                this.next();
                return;
            }
            await getDeps().UI.countItem(item, (count) => {
                if (count >= item.repeat) {
                    lockedUntil = performance.now() + FULL_PAUSE_MS;
                    if (goesOnByItself()) {
                        lockedUntil = performance.now() + AUTO_NEXT_MS + FULL_PAUSE_MS;
                        autoTimer = setTimeout(() => {
                            lockedUntil = 0;
                            if (this.isOpen()) this.next();
                        }, AUTO_NEXT_MS);
                    }
                }
                this.draw();
                this.showTap(e);
            });
        },

        wire(modal) {
            if (wired) return;
            wired = true;
            byId("bigCardClose").onclick = () => this.close();
            byId("bigCardPrev").onclick = () => this.go(-1);
            byId("bigCardNext").onclick = () => this.go(1);
            byId("bigCardContent").addEventListener("click", (e) => {
                const { isNativeCapacitor, openExternal } = getDeps();
                const link = e.target.closest("a[href]");
                if (!link || !isNativeCapacitor()) return;
                e.preventDefault();
                openExternal(link.href);
            });

            modal.addEventListener("pointerdown", (e) => {
                start = {x: e.clientX, y: e.clientY};
            });
            // A browser sends no click after a scroll, so reading a long text never counts.
            modal.addEventListener("click", (e) => {
                const from = start;
                start = null;
                if (e.target.closest("a, .big-card-top button")) return;
                const dx = from && e.detail ? e.clientX - from.x : 0;
                const dy = from && e.detail ? e.clientY - from.y : 0;
                if (Math.hypot(dx, dy) < 12) this.tap(e);
            });
            modal.addEventListener("pointerup", (e) => {
                if (!start) return;
                const dx = e.clientX - start.x;
                const dy = e.clientY - start.y;
                if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) this.go((dx < 0) === isRtl() ? -1 : 1);
            });

            window.addEventListener("resize", () => { // the phone was turned
                if (this.isOpen()) this.fitText();
            });

            document.addEventListener("keydown", (e) => {
                if (!this.isOpen()) return;
                const body = byId("bigCardBody");
                const actions = {
                    Escape: () => this.close(),
                    ArrowLeft: () => this.go(isRtl() ? 1 : -1),
                    ArrowRight: () => this.go(isRtl() ? -1 : 1),
                    ArrowUp: () => body.scrollBy({top: -120}),
                    ArrowDown: () => body.scrollBy({top: 120}),
                };
                if (e.key === "Tab") {
                    const stops = [...modal.querySelectorAll("button, a[href]")].filter((n) => !n.disabled && n.offsetParent !== null);
                    const at = stops.indexOf(document.activeElement);
                    e.preventDefault();
                    stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
                } else if ((e.key === "Enter" || e.key === " ") && document.activeElement === modal) {
                    e.preventDefault();
                    if (!e.repeat) this.tap();
                } else if (actions[e.key]) {
                    e.preventDefault();
                    actions[e.key]();
                } else return;
                e.stopPropagation();
            }, true);
        },
    };
    return api;
}
