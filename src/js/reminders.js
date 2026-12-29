// ==========================================
// REMINDERS — Capacitor LocalNotifications wrapper
// Books one reminder per day for the next DAYS_AHEAD days (morning + evening), skipping
// today's if that category is already done. Re-booked on every app open / resume.
// Counting in a list moves its reminder away (postpone), so it never rings in the middle.
// (A single repeating reminder cannot skip a day: the plugin's "at + repeats" turns the
// interval into "time until the first reminder", so it drifted earlier every day.)
// ==========================================
import { REMINDERS_WANTED } from './backup.js';

const DAYS_AHEAD = 30;
const MINUTE = 60 * 1000;
const MOVED = "wird_reminders_moved"; // {morning: time in ms, evening: ...}: today's moved reminders
const REMINDERS = [
    {category: "morning", idBase: 1000, timeKey: "wird_reminder_morning_time", defaultTime: "07:00",
        titleKey: "reminder_morning_title", title: "🌅 Morning Adhkar",
        bodyKey: "reminder_morning_body", body: "Start your day with remembrance of Allah."},
    {category: "evening", idBase: 2000, timeKey: "wird_reminder_evening_time", defaultTime: "17:00",
        titleKey: "reminder_evening_title", title: "🌙 Evening Adhkar",
        bodyKey: "reminder_evening_body", body: "End your day with remembrance of Allah."},
];

export function createReminders(getDeps) {
    const movedTimes = () => {
        try {
            return JSON.parse(getDeps().Prefs.get(MOVED) || "{}") || {};
        } catch {
            return {};
        }
    };

    // Today's reminder of a list: its set time, or the later time it was moved to.
    const timeToday = (r, now) => {
        const { Prefs, Storage } = getDeps();
        const [hour, minute] = (Prefs.get(r.timeKey) || r.defaultTime).split(":").map(Number);
        const at = new Date(now);
        at.setHours(hour, minute, 0, 0);
        const moved = new Date(Number(movedTimes()[r.category]) || 0);
        const isMoved = moved > at && Storage.getDayKey(moved) === Storage.getDayKey(now);
        return {at: isMoved ? moved : at, isMoved};
    };

    const notificationFor = (r, day, at) => {
        const { App } = getDeps();
        const t = (key, fallback) => App.uiStrings[App.currentLang]?.[key] || fallback;
        const dir = (str) => App.currentLang === "ar" ? str : `\u200E${str}`;
        return {
            id: r.idBase + day,
            title: dir(t(r.titleKey, r.title)),
            body: dir(t(r.bodyKey, r.body)),
            schedule: {at, allowWhileIdle: true},
            // Not exact: an exact alarm makes Android open its "Alarms &
            // reminders" settings screen on every booking when the phone does
            // not allow them. A reminder may come a few minutes late instead.
            isExactNotification: false,
            extra: {category: r.category},
        };
    };

    return {
        async init() {
            this.toggleEl      = document.getElementById("remindersToggle");
            this.timesContainer = document.getElementById("remindersTimes");
            this.morningEl     = document.getElementById("timeMorning");
            this.eveningEl     = document.getElementById("timeEvening");
            this.webWarning    = document.getElementById("remindersWebWarning");

            if (!this.toggleEl) return;

            const { App, Prefs, UI } = getDeps();

            // 1. Load Saved State
            const isEnabled  = Prefs.get("wird_reminders_enabled") === "true";
            const timeMorning = Prefs.get("wird_reminder_morning_time") || "07:00";
            const timeEvening = Prefs.get("wird_reminder_evening_time") || "17:00";

            this.toggleEl.checked = isEnabled;
            if (this.morningEl) this.morningEl.value = timeMorning;
            if (this.eveningEl) this.eveningEl.value = timeEvening;

            this.updateUI();

            // 2. Web Fallback & Validation
            const LN = window.Capacitor?.Plugins?.LocalNotifications;
            if (!LN) {
                // Not running in Capacitor with the plugin installed
                this.toggleEl.disabled = true;
                this.toggleEl.parentElement.style.opacity = "0.5";
                if (this.webWarning) {
                    this.webWarning.classList.remove("hidden");
                    this.webWarning.innerText = App.uiStrings[App.currentLang]?.notification_app_only || "Reminders are only available in the app.";
                }
            } else if (this.webWarning) {
                // Valid Native Platform - Hide warning completely
                this.webWarning.classList.add("hidden");
            }

            // 3. Listeners
            this.toggleEl.addEventListener("change", (e) => this.handleToggle(e.target.checked));
            if (this.morningEl) this.morningEl.addEventListener("change", (e) => this.handleTimeChange("morning", e.target.value));
            if (this.eveningEl) this.eveningEl.addEventListener("change", (e) => this.handleTimeChange("evening", e.target.value));

            // 4. Keep the next DAYS_AHEAD days booked: on every open, and when the app comes
            // back from the background (it can stay in memory for days). Not awaited: never
            // slows startup.
            if (LN && isEnabled) this.refresh().catch((e) => console.warn("Reminder refresh failed", e));
            window.Capacitor?.Plugins?.App?.addListener?.("resume", () => {
                this.onResume().catch((e) => console.warn("Reminder refresh failed", e));
            });

            // A backup with reminders on was just imported: turn them on here too. The times came
            // with the settings. Asks for the permission if this phone has not given it.
            if (Prefs.get(REMINDERS_WANTED) === "true") {
                await Prefs.remove(REMINDERS_WANTED); // once, also if the user refuses
                if (LN && !isEnabled) {
                    this.toggleEl.checked = true;
                    this.handleToggle(true).catch((e) => console.warn("Reminders after import failed", e));
                }
            }

            // 5. Handle Deep Linking (App opens via Notification Tap)
            if (LN) {
                try {
                    LN.addListener('localNotificationActionPerformed', (notificationAction) => {
                        const { App, UI, BigCard } = getDeps();
                        const payload = notificationAction.notification.extra;
                        if (payload && payload.category) {
                            App.currentCategory = payload.category;

                            // Let the app finish rendering before forcing scroll
                            setTimeout(() => {
                                UI.updateCategoryUI();
                                UI.render(true);
                                UI.scrollToActiveCategory();
                                if (BigCard.isOpen()) BigCard.refresh();
                                else BigCard.openIfWanted();
                            }, 500);
                        }
                    });
                } catch (e) {
                    console.error("LocalNotifications listener error", e);
                }
            }
        },

        // Back from the background. If the user went to Android settings from our
        // "Settings" button and allowed notifications there, turn reminders on for them.
        async onResume() {
            if (this._enableOnReturn) {
                this._enableOnReturn = false;
                const LN = window.Capacitor?.Plugins?.LocalNotifications;
                let granted = false;
                try {
                    granted = (await LN?.checkPermissions())?.display === "granted";
                } catch {
                    granted = false;
                }
                if (granted) {
                    const { App, Prefs, UI } = getDeps();
                    await Prefs.set("wird_reminders_enabled", "true");
                    if (this.toggleEl) this.toggleEl.checked = true;
                    this.updateUI();
                    await this.scheduleAll();
                    UI.toast(App.uiStrings[App.currentLang]?.toast_reminders_set || "Reminders enabled.", "success");
                    return;
                }
            }
            await this.refresh();
        },

        // Re-books the coming days if reminders are on. If notifications are blocked (a
        // phone restored from a backup, or blocked in Android settings), nothing could
        // fire: show the switch off instead of a reminder that never comes. Turning it on
        // again asks for the permission. Never asks at startup.
        async refresh() {
            const { Prefs } = getDeps();
            const LN = window.Capacitor?.Plugins?.LocalNotifications;
            if (!LN || Prefs.get("wird_reminders_enabled") !== "true") return;

            let granted = true;
            try {
                granted = (await LN.checkPermissions()).display === "granted";
            } catch {
                granted = true; // cannot tell: keep the user's choice
            }
            if (!granted) {
                await Prefs.set("wird_reminders_enabled", "false");
                if (this.toggleEl) this.toggleEl.checked = false;
                this.updateUI();
                await this.cancelAll();
                return;
            }
            await this.scheduleAll();
        },

        updateUI() {
            if (this.toggleEl.checked) {
                this.timesContainer?.classList.remove("hidden");
                this.timesContainer?.classList.add("flex");
            } else {
                this.timesContainer?.classList.add("hidden");
                this.timesContainer?.classList.remove("flex");
            }
        },

        async handleToggle(enabled) {
            const { App, Prefs, UI } = getDeps();
            const LN = window.Capacitor?.Plugins?.LocalNotifications;
            if (!LN) return;

            if (enabled) {
                // Request Permission securely
                let permStatus = await LN.checkPermissions();
                if (permStatus.display !== 'granted') {
                    permStatus = await LN.requestPermissions();
                }

                if (permStatus.display !== 'granted') {
                    // Revert UI if denied
                    this.toggleEl.checked = false;
                    this.updateUI();
                    this.explainBlocked();
                    return;
                }

                await Prefs.set("wird_reminders_enabled", "true");
                this.updateUI();
                await this.scheduleAll();
                UI.toast(App.uiStrings[App.currentLang]?.toast_reminders_set || "Reminders enabled.", "success");
            } else {
                // Turn off
                await Prefs.set("wird_reminders_enabled", "false");
                this.updateUI();
                await this.cancelAll();
                UI.toast(App.uiStrings[App.currentLang]?.toast_reminders_off || "Reminders disabled.", "info");
            }
        },

        // Notifications refused. After two refusals Android stops asking, so say where to
        // turn them on, with a button to Wird's notification settings (Android app only).
        explainBlocked() {
            const { App, UI } = getDeps();
            const t = (key, fallback) => App.uiStrings[App.currentLang]?.[key] || fallback;
            const settings = window.Capacitor?.Plugins?.AppSettings;
            if (typeof settings?.openNotificationSettings !== "function") {
                UI.toast(t("notifications_denied", "Permission denied."), "error");
                return;
            }
            UI.toastAction(
                t("notifications_blocked", "Notifications are off for Wird. You can turn them on in Android settings."),
                t("btn_settings", "Settings"),
                () => {
                    this._enableOnReturn = true; // see onResume
                    settings.openNotificationSettings().catch((e) => {
                        this._enableOnReturn = false;
                        console.warn("Could not open settings", e);
                    });
                },
                "error",
            );
        },

        async handleTimeChange(type, timeVal) {
            const { App, Prefs, UI } = getDeps();
            if (!timeVal) return;
            await Prefs.set(`wird_reminder_${type}_time`, timeVal);
            await Prefs.set(MOVED, JSON.stringify({...movedTimes(), [type]: 0})); // the new time counts
            if (this.toggleEl.checked) {
                await this.scheduleAll();
                UI.toast(App.uiStrings[App.currentLang]?.toast_time_updated || "Time updated.", "success");
            }
        },

        async scheduleAll() {
            const { Prefs, Storage } = getDeps();
            const LN = window.Capacitor?.Plugins?.LocalNotifications;
            if (!LN) return;

            // Clear old schedules first (including the old repeating ones, ids 1 and 2)
            await this.cancelAll();
            // Finishing a list also comes here: with reminders off, nothing is booked
            if (Prefs.get("wird_reminders_enabled") !== "true") return;

            const state = Storage.getSavedState();
            const now = new Date();
            const notifications = [];

            for (const r of REMINDERS) {
                const [hour, minute] = (Prefs.get(r.timeKey) || r.defaultTime).split(":").map(Number);
                if (isNaN(hour) || isNaN(minute)) continue;
                const doneToday = state.categoriesDone?.[r.category] === true;
                if (doneToday) this.removeShown(r).catch((e) => console.warn("Reminder not removed", e));

                for (let day = 0; day < DAYS_AHEAD; day++) {
                    let at = new Date(now);
                    at.setDate(now.getDate() + day);
                    at.setHours(hour, minute, 0, 0);
                    if (day === 0) at = timeToday(r, now).at;
                    if (at <= now) continue;
                    // Already done today (same 3 AM-adjusted day): no reminder for it
                    if (doneToday && Storage.getDayKey(at) === Storage.getTodayKey()) continue;

                    notifications.push(notificationFor(r, day, at));
                }
            }

            if (notifications.length > 0) {
                try {
                    await LN.schedule({ notifications });
                } catch (e) {
                    console.error("Failed to schedule notifications", e);
                }
            }
        },

        // Called on every count. A list that is under way gets its reminder an hour later; if
        // it is still under way then, later again. Finishing the list cancels it (scheduleAll).
        async postpone(category) {
            const { Prefs } = getDeps();
            const LN = window.Capacitor?.Plugins?.LocalNotifications;
            const r = REMINDERS.find((it) => it.category === category);
            if (!LN || !r || Prefs.get("wird_reminders_enabled") !== "true") return;
            const now = new Date();
            const {at, isMoved} = timeToday(r, now);
            const left = at - now;
            if (!(left > 0) || left >= (isMoved ? 30 : 60) * MINUTE) return; // rang already, or far away
            const later = new Date(now.getTime() + 60 * MINUTE);
            const saving = Prefs.set(MOVED, JSON.stringify({...movedTimes(), [category]: later.getTime()}));
            await LN.schedule({notifications: [notificationFor(r, 0, later)]}); // same id: replaces today's
            await saving;
        },

        // Takes a reminder of a finished list off the phone's notification screen.
        async removeShown(r) {
            const LN = window.Capacitor?.Plugins?.LocalNotifications;
            if (!LN?.getDeliveredNotifications) return;
            const { notifications } = await LN.getDeliveredNotifications();
            const mine = (notifications || []).filter((n) => n.id >= r.idBase && n.id < r.idBase + DAYS_AHEAD);
            if (mine.length) await LN.removeDeliveredNotifications({notifications: mine.map((n) => ({id: n.id}))});
        },

        // Cancels every pending reminder this app booked (the app books nothing else).
        async cancelAll() {
            const LN = window.Capacitor?.Plugins?.LocalNotifications;
            if (!LN) return;
            try {
                const { notifications } = await LN.getPending();
                if (notifications?.length) {
                    await LN.cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
                }
            } catch (e) {
                // Fallback: at least the old repeating reminders
                try {
                    await LN.cancel({ notifications: [{ id: 1 }, { id: 2 }] });
                } catch {
                }
            }
        }
    };
}
