const {test, expect} = require('@playwright/test');

test.describe('Wird App E2E Tests', () => {
    test.beforeEach(async ({page}) => {
        // Freeze time so "today key" and any date-based logic is deterministic.
        const now = new Date('2026-02-24T10:00:00.000+01:00').getTime();

        await page.addInitScript(({now}) => {
            // Mock Capacitor Preferences globally for tests
            // Use sessionStorage so it survives reloads but is separate from localStorage
            window.Capacitor = {
                isNativePlatform: () => false,
                Plugins: {
                    Preferences: {
                        get: async ({key}) => {
                            const val = sessionStorage.getItem('_cap_' + key);
                            return { value: val };
                        },
                        set: async ({key, value}) => {
                            sessionStorage.setItem('_cap_' + key, String(value));
                        },
                        remove: async ({key}) => {
                            sessionStorage.removeItem('_cap_' + key);
                        },
                        keys: async () => {
                            const keys = [];
                            for (let i = 0; i < sessionStorage.length; i++) {
                                const k = sessionStorage.key(i);
                                if (k && k.startsWith('_cap_')) keys.push(k.substring(5));
                            }
                            return { keys };
                        }
                    }
                }
            };

            // Freeze Date
            const OriginalDate = Date;
            class MockDate extends OriginalDate {
                constructor(...args) {
                    if (args.length === 0) super(now);
                    else super(...args);
                }
                static now() { return now; }
            }
            MockDate.UTC = OriginalDate.UTC;
            MockDate.parse = OriginalDate.parse;
            MockDate.prototype = OriginalDate.prototype;
            window.Date = MockDate;

            // Deterministic audio/speech mocks for audio UX tests.
            window.__mockAudioErrorMode = false;
            const mediaProto = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
            if (mediaProto) {
                mediaProto.load = function () {};
                mediaProto.play = function () {
                    return new Promise((resolve, reject) => {
                        setTimeout(() => {
                            if (window.__mockAudioErrorMode) {
                                this.dispatchEvent(new Event('error'));
                                reject(new DOMException('Mock audio failure', 'NotAllowedError'));
                                return;
                            }
                            resolve();
                        }, 0);
                    });
                };
                mediaProto.pause = function () {};
            }

            const synth = {
                speaking: false,
                getVoices() {
                    return [{lang: 'ar-SA', name: 'Arabic (test)'}];
                },
                addEventListener() {},
                cancel() {
                    this.speaking = false;
                },
                speak(utterance) {
                    this.speaking = true;
                    setTimeout(() => {
                        if (utterance && typeof utterance.onstart === 'function') utterance.onstart();
                        setTimeout(() => {
                            this.speaking = false;
                            if (utterance && typeof utterance.onend === 'function') utterance.onend();
                        }, 1500);
                    }, 0);
                }
            };
            Object.defineProperty(window, 'speechSynthesis', {
                configurable: true,
                value: synth
            });
            // Plain stand-in: the real one only accepts genuine browser voice objects.
            window.SpeechSynthesisUtterance = class {
                constructor(text) {
                    this.text = text;
                }
            };

            window.__persistCalls = 0;
            Object.defineProperty(navigator, 'storage', {
                configurable: true,
                value: {
                    persisted: async () => false,
                    persist: async () => {
                        window.__persistCalls += 1;
                        return true;
                    }
                }
            });
        }, {now});

        await page.goto('/');
        await page.evaluate(() => {
            localStorage.clear();
            sessionStorage.clear();
        });
        await page.reload();
        // Wait for dynamically-rendered cards — guarantees init() has progressed
        // past UI.render() and initSettingsUI(), not just that static HTML exists.
        await page.waitForSelector('.adhkar-card');
    });

    // ==========================================
    // ORIGINAL TESTS (1–11)
    // ==========================================

    test('1. App loads successfully and displays categories', async ({page}) => {
        await expect(page).toHaveTitle(/Wird/);
        const cards = page.locator('.adhkar-card');
        await expect(cards.first()).toBeVisible();
        const title = page.locator('#stickyCategoryTitle');
        await expect(title).toHaveText('Morning');
    });

    test('2. Tapping a card increments the counter and saves state', async ({page}) => {
        const firstCard = page.locator('.adhkar-card').first();
        const counter = firstCard.locator('.counter');
        await expect(counter).toHaveText('0');

        await firstCard.click();
        await expect(counter).toHaveText('1');

        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('.adhkar-card').first().locator('.counter')).toHaveText('1');
    });

    test('3. Resetting a card clears its progress', async ({page}) => {
        const firstCard = page.locator('.adhkar-card').first();
        const counter = firstCard.locator('.counter');
        const resetBtn = firstCard.locator('.reset-btn');

        await firstCard.click();
        await expect(counter).toHaveText('1');

        await resetBtn.click();
        await expect(counter).toHaveText('0');
    });

    test('4. Favorites toggle and persist across tabs', async ({page}) => {
        const firstCard = page.locator('.adhkar-card').first();
        const heartBtn = firstCard.locator('.btn-heart');

        await heartBtn.click();
        await expect(heartBtn).toHaveClass(/active/);

        await page.locator('#btn-favorites').click();
        await page.waitForTimeout(300);

        const favCards = page.locator('.adhkar-card');
        await expect(favCards.first()).toBeVisible();
    });

    test('5. Search shows the matching cards, and none when nothing matches', async ({page}) => {
        await page.locator('#searchToggleBtn').click();
        const searchInput = page.locator('#searchInput');
        await expect(searchInput).toBeVisible();
        await searchInput.fill('Allah');
        await page.waitForTimeout(300);
        await expect(page.locator('.adhkar-card').first()).toBeVisible();
        await searchInput.fill('xyzzy_no_such_adhkar_99999');
        await page.waitForTimeout(300);
        expect(await page.locator('.adhkar-card').count()).toBe(0);
    });

    // Themes are covered by tests 111-114.
    test('6. Settings opens and closes', async ({page}) => {
        // Settings modal opens via button click
        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)', {timeout: 5000});

        // Settings modal closes on Escape
        await page.keyboard.press('Escape');
        await page.waitForFunction(
            () => document.getElementById('settingsModal').classList.contains('hidden'),
            {timeout: 5000}
        );
    });

    test('7. Migrates legacy localStorage data to Preferences', async ({page}) => {
        await page.evaluate(() => {
            localStorage.clear();
            sessionStorage.clear();
            localStorage.setItem('userLang', 'it');
            localStorage.setItem('wird_favorites', JSON.stringify(['morning_1']));
        });

        await page.addInitScript(() => {
            window.Capacitor.isNativePlatform = () => true;
        });

        await page.reload();
        await page.waitForSelector('.adhkar-card');

        const langSelect = page.locator('#langSelect');
        await expect(langSelect).toHaveValue('it');

        await page.locator('#btn-favorites').click();
        const favCards = page.locator('.adhkar-card');
        await expect(favCards.first()).toBeVisible();

        const lsLang = await page.evaluate(() => localStorage.getItem('userLang'));
        expect(lsLang).toBeNull();

        const prefLang = await page.evaluate(() => sessionStorage.getItem('_cap_userLang'));
        expect(prefLang).toBe('it');
    });

    // FIX: Use page.evaluate to open settings — same Mobile Chrome fix as test 6.
    test('8. Weekly habit visualizer displays correctly', async ({page}) => {
        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)', {timeout: 5000});

        const visualizer = page.locator('#habitVisualizer');
        await expect(visualizer).toBeVisible();

        const circles = visualizer.locator('.w-7.h-7');
        await expect(circles).toHaveCount(7);

        await expect(circles.nth(6)).toHaveClass(/ring-2/);
    });

    test('11. Requests persistent web storage on startup (best effort)', async ({page}) => {
        const persistCalls = await page.evaluate(() => window.__persistCalls);
        expect(persistCalls).toBe(1);
    });

    // ==========================================
    // NEW TESTS (12–22) — Coverage Gaps
    // ==========================================

    test('12. Language switching updates category title and html lang attribute', async ({page}) => {
        await page.locator('#langSelect').selectOption('fr');
        await page.waitForTimeout(400);
        // "morning" in French is "Matin"
        await expect(page.locator('#stickyCategoryTitle')).toHaveText('Matin');
        await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    });

    test('15. Focus Mode opens, counter increments on tap, and closes', async ({page}) => {
        // .btn-focus only appears on cards with repeat > 10
        const focusBtn = page.locator('.btn-focus').first();
        await focusBtn.click({force: true});

        const focusModal = page.locator('#focusModal');
        await expect(focusModal).not.toHaveClass(/hidden/);
        await expect(page.locator('#focusCounter')).toHaveText('0');

        // Tap the modal background to increment the counter
        await page.evaluate(() => document.getElementById('focusModal').click());
        await expect(page.locator('#focusCounter')).toHaveText('1');

        // Close focus mode
        await page.evaluate(() => document.getElementById('closeFocusBtn').click());
        await expect(focusModal).toHaveClass(/hidden/);
    });

    test('18. Arabic language sets RTL direction, other languages set LTR', async ({page}) => {
        await page.locator('#langSelect').selectOption('ar');
        await page.waitForTimeout(300);
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

        await page.locator('#langSelect').selectOption('en');
        await page.waitForTimeout(300);
        await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    });

    test('19. Completing all items in a category shows checkmark on tab', async ({page}) => {
        // Fetch data.json to get the real waking item IDs (waking has only ~3 items)
        await page.evaluate(async () => {
            const resp = await fetch('/data.json');
            const data = await resp.json();
            const wakingIds = data
                .filter(item => {
                    const cats = Array.isArray(item.category) ? item.category : [item.category];
                    return cats.includes('waking');
                })
                .map(item => `waking_${item.id}`);

            const d = new Date();
            d.setHours(d.getHours() - 3);
            const key = `wird_data_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
            const state = {completedIds: wakingIds, categoriesDone: {}, cardCounts: {}};
            sessionStorage.setItem('_cap_' + key, JSON.stringify(state));
        });

        await page.reload();
        await page.waitForSelector('.adhkar-card');

        // Waking tab should show the check mark
        await expect(page.locator('#btn-waking')).toContainText('✓');
    });

    test('20. Streak value stored in preferences is displayed in settings', async ({page}) => {
        await page.evaluate(() => {
            sessionStorage.setItem('_cap_wird_streak', '7');
        });

        await page.reload();
        await page.waitForSelector('.adhkar-card');

        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)', {timeout: 5000});

        await expect(page.locator('#streakValue')).toHaveText('7');
    });

    test('21. Reset category FAB resets all card progress after confirmation', async ({page}) => {
        // Complete a card first
        await page.locator('.adhkar-card').first().click();
        await expect(page.locator('.adhkar-card').first().locator('.counter')).toHaveText('1');

        // Trigger FAB reset directly (bypasses scroll-based visibility requirement)
        await page.evaluate(() => document.getElementById('resetFabBtn').click());

        // Wait for the confirm dialog and click OK
        await page.waitForSelector('.dialog-btn.ok', {timeout: 3000});
        await page.evaluate(() => document.querySelector('.dialog-btn.ok').click());
        await page.waitForTimeout(300);

        // Card progress should be cleared
        await expect(page.locator('.adhkar-card').first().locator('.counter')).toHaveText('0');
    });

    // ==========================================
    // TIER-1 REGRESSION TESTS (23–32) — Batch A fixes
    // ==========================================

    // FIX #2: Opening the app must NOT award a streak / active day. A streak is
    // earned only by completing a main category.
    test('23. Launch alone does not award a streak', async ({page}) => {
        // beforeEach already loaded the app fresh with zero completions.
        const vals = await page.evaluate(() => ({
            streak: sessionStorage.getItem('_cap_wird_streak'),
            lastActive: sessionStorage.getItem('_cap_wird_last_active_date'),
            activeDates: sessionStorage.getItem('_cap_wird_active_dates'),
        }));
        expect(vals.streak).toBeNull();
        expect(vals.lastActive).toBeNull();
        expect(vals.activeDates).toBeNull();
    });

    // FIX #2 (guard): Completing a whole category still awards the streak.
    test('24. Completing a category awards the streak', async ({page}) => {
        await page.evaluate(async () => {
            const data = await (await fetch('/data.json')).json();
            const ids = data
                .filter((it) => (Array.isArray(it.category) ? it.category : [it.category]).includes('morning'))
                .map((it) => `morning_${it.id}`);
            const d = new Date();
            d.setHours(d.getHours() - 3);
            const key = `wird_data_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
            sessionStorage.setItem('_cap_' + key, JSON.stringify({completedIds: ids, categoriesDone: {}, cardCounts: {}}));
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');

        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)', {timeout: 5000});
        await expect(page.locator('#streakValue')).toHaveText('1');
    });

    // FIX #5: The "Kids Mode was turned off" toast must appear ONLY when Kids Mode
    // was actually on (and the shared item is not a kids item).
    test('25. Kids-Mode-off toast only fires when Kids Mode was on', async ({page}) => {
        const nonKidsId = await page.evaluate(async () => {
            const data = await (await fetch('/data.json')).json();
            return (data.find((x) => !x.is_kids) || data[0]).id;
        });

        // Kids Mode OFF (default) → deep link must NOT show the toast.
        // NOTE: use a one-shot count() — toasts auto-remove after a few seconds, so
        // an auto-retrying toHaveCount(0) would pass simply by waiting the toast out.
        await page.goto('/?adhkar=' + encodeURIComponent(nonKidsId));
        await page.waitForSelector('.adhkar-card');
        await page.waitForTimeout(500);
        expect(await page.locator('#toast-container .toast', {hasText: 'Kids Mode'}).count()).toBe(0);

        // Kids Mode ON + non-kids shared item → toast SHOULD show
        await page.evaluate(() => sessionStorage.setItem('_cap_isKidsMode', 'true'));
        await page.goto('/?adhkar=' + encodeURIComponent(nonKidsId));
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('#toast-container .toast', {hasText: 'Kids Mode'})).toHaveCount(1);
    });

    // FIX #6: A streak whose last active day is stale (older than yesterday) must
    // display as 0; a last active day of yesterday keeps the streak.
    test('26. Stale streak decays to 0; yesterday keeps it', async ({page}) => {
        // Frozen "today" (3 AM-adjusted) = Tue Feb 24 2026. Seed a 3-days-ago date.
        await page.evaluate(() => {
            sessionStorage.setItem('_cap_wird_streak', '10');
            sessionStorage.setItem('_cap_wird_last_active_date', new Date('2026-02-21T10:00:00.000+01:00').toDateString());
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)', {timeout: 5000});
        await expect(page.locator('#streakValue')).toHaveText('0');

        // Now set last active = yesterday → streak should be shown intact
        await page.evaluate(() => {
            sessionStorage.setItem('_cap_wird_streak', '10');
            sessionStorage.setItem('_cap_wird_last_active_date', new Date('2026-02-23T10:00:00.000+01:00').toDateString());
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)', {timeout: 5000});
        await expect(page.locator('#streakValue')).toHaveText('10');
    });

    // FIX #8: A text selection OUTSIDE a card must not block tapping it to count.
    test('27. Selection outside a card does not block counting', async ({page}) => {
        const firstCard = page.locator('.adhkar-card').first();
        await expect(firstCard.locator('.counter')).toHaveText('0');

        await page.evaluate(() => {
            // Select text in the nav title (outside any card), then programmatically
            // click the first card so the selection persists into the click handler.
            const titleEl = document.getElementById('stickyCategoryTitle');
            const range = document.createRange();
            range.selectNodeContents(titleEl);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
            document.querySelector('.adhkar-card').click();
        });

        await expect(firstCard.locator('.counter')).toHaveText('1');
    });

    // Mock LocalNotifications (+ App for "resume"): records what gets booked/cancelled.
    const mockNotifications = (page, pending = []) => page.addInitScript((pending) => {
        window.__scheduled = [];
        window.__cancelled = [];
        window.__pending = pending.slice();
        window.Capacitor.Plugins.LocalNotifications = {
            checkPermissions: async () => ({display: 'granted'}),
            requestPermissions: async () => ({display: 'granted'}),
            schedule: async (opts) => {
                window.__scheduled.push(...opts.notifications);
                window.__pending.push(...opts.notifications.map((n) => ({id: n.id})));
            },
            getPending: async () => ({notifications: window.__pending.slice()}),
            cancel: async (opts) => {
                const ids = opts.notifications.map((n) => n.id);
                window.__cancelled.push(...ids);
                window.__pending = window.__pending.filter((n) => !ids.includes(n.id));
            },
            addListener: () => ({remove() {}}),
        };
        // Like Capacitor: every "resume" listener runs (reminders and the new-day check).
        const resumeListeners = [];
        window.__resume = async () => { for (const fn of resumeListeners) await fn(); };
        window.Capacitor.Plugins.App = {
            addListener: (event, fn) => { if (event === 'resume') resumeListeners.push(fn); return {remove() {}}; },
        };
    }, pending);

    // A completed category skips only TODAY's reminder; every following day keeps its
    // exact time. (The old repeating schedule drifted earlier every day: plugin quirk.)
    test('28. A completed category skips only today; the next 29 days keep the exact time', async ({page}) => {
        await mockNotifications(page);
        // Test clock: 2026-02-24 10:00. Evening (17:00) is still ahead today, and done.
        await page.evaluate(() => {
            sessionStorage.setItem('_cap_wird_data_2026-2-24', JSON.stringify({completedIds: [], categoriesDone: {evening: true}, cardCounts: {}}));
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.evaluate(() => document.getElementById('remindersToggle').click());
        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBeGreaterThan(0);

        const scheduled = await page.evaluate(() => window.__scheduled.map((n) => ({
            id: n.id, category: n.extra.category, at: new Date(n.schedule.at).toString(),
            repeats: n.schedule.repeats, every: n.schedule.every, on: n.schedule.on,
        })));
        const evening = scheduled.filter((n) => n.category === 'evening');
        const morning = scheduled.filter((n) => n.category === 'morning');

        expect(evening).toHaveLength(29);              // today skipped (done)
        expect(evening[0].at).toContain('Wed Feb 25 2026 17:00:00');
        expect(evening[28].at).toContain('Wed Mar 25 2026 17:00:00');
        expect(morning).toHaveLength(29);              // today's 07:00 already passed
        expect(morning[0].at).toContain('Wed Feb 25 2026 07:00:00');
        for (const n of scheduled) {
            expect(n.at).toMatch(/ (07|17):00:00 /);    // never drifts
            expect(n.repeats).toBeUndefined();
            expect(n.every).toBeUndefined();
            expect(n.on).toBeUndefined();
        }
    });

    // FIX #7: Cancelling the native Share sheet must NOT show an "Export failed" error.
    test('29. Cancelling native share is not treated as an export error', async ({page}) => {
        await page.addInitScript(() => {
            window.Capacitor.isNativePlatform = () => true;
            window.Capacitor.Plugins.Filesystem = {writeFile: async () => ({uri: 'file:///tmp/wird-backup.json'})};
            window.Capacitor.Plugins.Share = {share: async () => { throw new Error('Share canceled'); }};
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');

        await page.evaluate(() => document.getElementById('exportBtn').click());
        await page.waitForTimeout(500);

        // One-shot count — an auto-retrying toHaveCount(0) would pass by simply
        // waiting out the transient error toast.
        expect(await page.locator('#toast-container .toast.error').count()).toBe(0);
    });

    // FIX #4: Focus-mode completion must be data-driven. Completing one card while a
    // filter hides the rest must NOT falsely mark the whole category complete
    // (which would wrongly award a streak).
    test('30. Focus completion does not falsely complete a filtered category', async ({page}) => {
        const focusBtn = page.locator('.btn-focus').first();
        const dataId = await focusBtn.getAttribute('data-id');
        await focusBtn.click({force: true});
        await expect(page.locator('#focusModal')).not.toHaveClass(/hidden/);

        // Simulate a search filter that left only the focused card in the DOM
        await page.evaluate((id) => {
            document.querySelectorAll('.adhkar-card').forEach((card) => {
                if (!card.querySelector(`.btn-focus[data-id="${id}"]`)) card.remove();
            });
        }, dataId);

        const target = await page.evaluate(() => parseInt(document.getElementById('focusTarget').innerText.replace(/[^0-9]/g, ''), 10));
        for (let i = 0; i < target; i++) {
            await page.evaluate(() => document.getElementById('focusModal').click());
        }
        await page.waitForTimeout(700);

        // The category is NOT actually complete → no streak awarded
        const streak = await page.evaluate(() => sessionStorage.getItem('_cap_wird_streak'));
        expect(streak).toBeNull();
    });

    // FIX #12: Focus completion + auto-close must run even if the underlying card was
    // removed from the DOM (e.g. filtered) mid-session.
    test('31. Focus auto-closes on completion even if the card was removed', async ({page}) => {
        const focusBtn = page.locator('.btn-focus').first();
        const dataId = await focusBtn.getAttribute('data-id');
        await focusBtn.click({force: true});
        await expect(page.locator('#focusModal')).not.toHaveClass(/hidden/);

        // Remove the focused card itself (simulate it being filtered out mid-session)
        await page.evaluate((id) => {
            document.querySelectorAll('.adhkar-card').forEach((card) => {
                if (card.querySelector(`.btn-focus[data-id="${id}"]`)) card.remove();
            });
        }, dataId);

        const target = await page.evaluate(() => parseInt(document.getElementById('focusTarget').innerText.replace(/[^0-9]/g, ''), 10));
        for (let i = 0; i < target; i++) {
            await page.evaluate(() => document.getElementById('focusModal').click());
        }

        // Completion must still auto-close the modal
        await expect(page.locator('#focusModal')).toHaveClass(/hidden/, {timeout: 3000});
    });

    // FIX #3: Offline navigation carrying a query string must still serve the app
    // shell (not a network-error / blank page).
    test('32. Offline navigation with a query string serves the app shell', async ({page, context}) => {
        // Let the service worker install and take control (needs a reload without clients.claim).
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.waitForFunction(() => !!navigator.serviceWorker && !!navigator.serviceWorker.controller, null, {timeout: 15000});

        await context.setOffline(true);
        await page.goto('/?category=evening');
        await page.waitForSelector('.adhkar-card', {timeout: 15000});
        await expect(page.locator('.adhkar-card').first()).toBeVisible();
        await context.setOffline(false);
    });

    // ==========================================
    // TIER-1 REGRESSION TESTS (33–35) — Batch B fixes
    // ==========================================

    // FIX #9: An already-complete category must not re-fire saveCategoryComplete
    // (which re-runs Reminders.scheduleAll) on every incidental re-render.
    test('33. Completed category does not reschedule reminders on re-render', async ({page}) => {
        await page.addInitScript(() => {
            window.__scheduleCount = 0;
            window.Capacitor.Plugins.LocalNotifications = {
                checkPermissions: async () => ({display: 'granted'}),
                requestPermissions: async () => ({display: 'granted'}),
                schedule: async () => { window.__scheduleCount++; },
                cancel: async () => {},
                addListener: () => ({remove() {}}),
            };
        });
        // Seed morning fully complete
        await page.evaluate(async () => {
            const data = await (await fetch('/data.json')).json();
            const ids = data
                .filter((it) => (Array.isArray(it.category) ? it.category : [it.category]).includes('morning'))
                .map((it) => `morning_${it.id}`);
            const d = new Date();
            d.setHours(d.getHours() - 3);
            const key = `wird_data_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
            sessionStorage.setItem('_cap_' + key, JSON.stringify({completedIds: ids, categoriesDone: {}, cardCounts: {}}));
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.waitForTimeout(400);

        const before = await page.evaluate(() => window.__scheduleCount);
        // Trigger several incidental re-renders (like toggling a setting / typing)
        for (let i = 0; i < 3; i++) {
            await page.evaluate(() => document.getElementById('transliterationToggle').click());
            await page.waitForTimeout(150);
        }
        const after = await page.evaluate(() => window.__scheduleCount);
        expect(after).toBe(before);
    });

    // FIX #11: A FileReader error while importing must surface an error toast rather
    // than failing silently.
    test('35. Import shows an error toast when the file cannot be read', async ({page}) => {
        await page.addInitScript(() => {
            // Force FileReader to fail on read.
            class MockFileReader {
                readAsText() {
                    setTimeout(() => { if (typeof this.onerror === 'function') this.onerror(new Error('read fail')); }, 0);
                }
            }
            window.FileReader = MockFileReader;
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');

        await page.locator('#importInput').setInputFiles({name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from('{}')});

        await expect(page.locator('#toast-container .toast.error')).toHaveCount(1);
    });

    // ==========================================
    // TIER-2 REGRESSION TESTS (36–40) — Batch C1 (a11y / interaction)
    // ==========================================

    // FIX #14: With OS "Reduce Motion" on, no confetti fires and animated durations
    // collapse to ~0.
    test('36. Reduced motion suppresses confetti and animation', async ({page}) => {
        await page.emulateMedia({reducedMotion: 'reduce'});
        // Seed a state where finishing the current category completes ALL categories,
        // which is what triggers the celebratory confetti on load.
        await page.evaluate(async () => {
            const data = await (await fetch('/data.json')).json();
            const morningIds = data
                .filter((it) => (Array.isArray(it.category) ? it.category : [it.category]).includes('morning'))
                .map((it) => `morning_${it.id}`);
            const d = new Date();
            d.setHours(d.getHours() - 3);
            const key = `wird_data_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
            sessionStorage.setItem('_cap_' + key, JSON.stringify({
                completedIds: morningIds,
                categoriesDone: {evening: true, waking: true, sleep: true},
                cardCounts: {},
            }));
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.waitForTimeout(400);

        expect(await page.locator('.confetti-particle').count()).toBe(0);

        const dur = await page.evaluate(() => getComputedStyle(document.querySelector('.counter-display')).transitionDuration);
        expect(parseFloat(dur)).toBeLessThan(0.01);
    });

    // FIX #15: The screen-reader announcer updates on EVERY count, not just decades.
    test('37. Announcer updates on every count', async ({page}) => {
        // Use a repeat>10 card (has a focus button) so a single tap is BELOW target
        // and exercises the per-count path, not the completion branch.
        const card = page.locator('.adhkar-card', {has: page.locator('.btn-focus')}).first();
        await card.locator('.arabic-text').click();
        await expect(card.locator('.counter')).toHaveText('1');
        await expect(page.locator('#a11y-announcer')).toHaveText('1');
    });

    // FIX #16: Arabic scripture carries lang="ar" so assistive tech uses the Arabic voice.
    test('38. Arabic text has lang="ar"', async ({page}) => {
        await expect(page.locator('.adhkar-card .arabic-text').first()).toHaveAttribute('lang', 'ar');
    });

    // FIX #17: The focus-mode close button activates via keyboard (Enter).
    test('39. Focus-mode close button works with the keyboard', async ({page}) => {
        await page.locator('.btn-focus').first().click({force: true});
        const modal = page.locator('#focusModal');
        await expect(modal).not.toHaveClass(/hidden/);

        await page.evaluate(() => document.getElementById('closeFocusBtn').focus());
        await page.keyboard.press('Enter');
        await expect(modal).toHaveClass(/hidden/);
    });

    // FIX #23: Closing search returns focus to the search toggle (not an orphaned hidden input).
    test('40. Closing search restores focus to the toggle', async ({page}) => {
        await page.locator('#searchToggleBtn').click();
        const searchInput = page.locator('#searchInput');
        await expect(searchInput).toBeVisible();
        await searchInput.press('Escape');
        await expect(page.locator('#searchToggleBtn')).toBeFocused();
    });

    // ==========================================
    // TIER-2 REGRESSION TESTS (41–42) — Batch C2 (structural)
    // ==========================================

    // FIX #18: While search is closed, its input must be out of the tab order (inert)
    // so keyboard users don't land on an invisible field.
    test('41. Hidden search bar is inert', async ({page}) => {
        // Search closed by default → focusing its input is a no-op (inert).
        await page.locator('#searchInput').evaluate((el) => el.focus());
        const focused = await page.evaluate(() => document.activeElement && document.activeElement.id);
        expect(focused).not.toBe('searchInput');

        // Opening search makes the default nav inert instead.
        await page.locator('#searchToggleBtn').click();
        await expect(page.locator('#searchInput')).toBeVisible();
        await page.waitForTimeout(100);
        expect(await page.locator('#defaultNavContent').getAttribute('inert')).not.toBeNull();
    });

    // FIX #21: The share menu must be a sibling of the share button, not nested inside
    // it (interactive elements inside a <button> is invalid and unreliable).
    test('42. Share menu is not nested inside the share button', async ({page}) => {
        await page.addInitScript(() => {
            // Force the fallback menu path (no Web Share API).
            Object.defineProperty(navigator, 'share', {configurable: true, value: undefined});
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');

        await page.locator('.adhkar-card .btn-share').first().click();
        await expect(page.locator('.share-menu')).toBeVisible();

        const nestedInButton = await page.evaluate(() => {
            const menu = document.querySelector('.share-menu');
            return !!(menu && menu.closest('.btn-share'));
        });
        expect(nestedInButton).toBe(false);
    });

    // ==========================================
    // STORAGE COMPACTION (43–45): old days -> one wird_history summary
    // Test clock: 2026-02-24, so "older than 7 days" means before 2026-02-17.
    // ==========================================
    // The setup's first page load already compacted "today": forget that, like a new day.
    const newDay = (page) => page.evaluate(() => sessionStorage.removeItem('_cap_wird_history_compacted'));
    const waitForCompaction = (page) => expect.poll(
        () => page.evaluate(() => sessionStorage.getItem('_cap_wird_history_compacted'))
    ).toBe('wird_data_2026-2-24');

    test('43. Old days are summarised into wird_history; recent days and other data are kept', async ({page}) => {
        await newDay(page);
        await page.evaluate(() => {
            const set = (k, v) => sessionStorage.setItem('_cap_' + k, typeof v === 'string' ? v : JSON.stringify(v));
            set('wird_data_2026-2-24', {completedIds: ['morning_x'], categoriesDone: {}, cardCounts: {morning_y: 2}});
            set('wird_data_2026-2-17', {completedIds: ['sleep_a'], categoriesDone: {}, cardCounts: {}});
            set('wird_data_2026-2-16', {completedIds: ['morning_a', 'morning_b', 'evening_c'], categoriesDone: {morning: true, evening: false}, cardCounts: {evening_d: 4}});
            set('wird_data_2025-1-5', {completedIds: [], categoriesDone: {}, cardCounts: {morning_z: 1}});
            set('wird_data_2025-1-6', 'not json{');
            set('reward_played_wird_data_2026-2-24', 'true');
            set('reward_played_wird_data_2026-2-10', 'true');
            set('wird_streak', '5');
            set('wird_favorites', ['morning-1']);
            // A long-time user: 400 more old days
            const d = new Date(2023, 0, 1);
            for (let i = 0; i < 400; i++) {
                set(`wird_data_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`, {completedIds: ['waking_w'], categoriesDone: {waking: true}, cardCounts: {}});
                d.setDate(d.getDate() + 1);
            }
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await waitForCompaction(page);

        const r = await page.evaluate(() => {
            const get = (k) => sessionStorage.getItem('_cap_' + k);
            const dayKeys = Object.keys(sessionStorage).filter((k) => k.startsWith('_cap_wird_data_')).map((k) => k.slice(5)).sort();
            return {history: JSON.parse(get('wird_history')), dayKeys, today: get('wird_data_2026-2-24'),
                rewardToday: get('reward_played_wird_data_2026-2-24'), rewardOld: get('reward_played_wird_data_2026-2-10'),
                streak: get('wird_streak'), favorites: get('wird_favorites')};
        });

        expect(r.history['2026-02-16']).toEqual({done: ['morning'], cards: 3});
        expect(r.history['2025-01-05']).toEqual({done: [], cards: 0});
        expect(r.history['2023-01-01']).toEqual({done: ['waking'], cards: 1});
        expect(Object.keys(r.history)).toHaveLength(402);
        // Only today, the 7-day boundary and the unreadable day are left as raw keys
        expect(r.dayKeys).toEqual(['wird_data_2025-1-6', 'wird_data_2026-2-17', 'wird_data_2026-2-24']);
        expect(JSON.parse(r.today).cardCounts.morning_y).toBe(2);
        expect(r.rewardToday).toBe('true');
        expect(r.rewardOld).toBeNull();
        expect(r.streak).toBe('5');
        expect(r.favorites).toBe('["morning-1"]');
    });

    test('44. Compaction adds to an existing history instead of replacing it', async ({page}) => {
        await newDay(page);
        await page.evaluate(() => {
            sessionStorage.setItem('_cap_wird_history', JSON.stringify({'2024-05-01': {done: ['sleep'], cards: 9}}));
            sessionStorage.setItem('_cap_wird_data_2026-1-2', JSON.stringify({completedIds: ['morning_a'], categoriesDone: {morning: true}, cardCounts: {}}));
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await waitForCompaction(page);

        const history = await page.evaluate(() => JSON.parse(sessionStorage.getItem('_cap_wird_history')));
        expect(history).toEqual({
            '2024-05-01': {done: ['sleep'], cards: 9},
            '2026-01-02': {done: ['morning'], cards: 1},
        });
    });

    test('45. An unreadable history is never overwritten and nothing is deleted', async ({page}) => {
        await newDay(page);
        await page.evaluate(() => {
            sessionStorage.setItem('_cap_wird_history', 'broken{');
            sessionStorage.setItem('_cap_wird_data_2026-1-2', JSON.stringify({completedIds: ['morning_a'], categoriesDone: {}, cardCounts: {}}));
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.waitForTimeout(500);

        const r = await page.evaluate(() => ({
            history: sessionStorage.getItem('_cap_wird_history'),
            oldDay: sessionStorage.getItem('_cap_wird_data_2026-1-2'),
        }));
        expect(r.history).toBe('broken{');
        expect(r.oldDay).not.toBeNull();
    });

    // ==========================================
    // BACKUP v2 (46–50): everything exported, safe merge on import, old backups still work
    // ==========================================
    const seed = (page, entries) => page.evaluate((entries) => {
        for (const [k, v] of Object.entries(entries)) sessionStorage.setItem('_cap_' + k, typeof v === 'string' ? v : JSON.stringify(v));
    }, entries);
    const stored = (page) => page.evaluate(() => Object.fromEntries(
        Object.keys(sessionStorage).filter((k) => k.startsWith('_cap_')).map((k) => [k.slice(5), sessionStorage.getItem(k)])
    ));
    const exportBackup = async (page) => {
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.evaluate(() => document.getElementById('exportBtn').click()),
        ]);
        return JSON.parse(require('fs').readFileSync(await download.path(), 'utf8'));
    };
    const importBackup = async (page, data) => {
        await page.locator('#importInput').setInputFiles({name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data))});
        await page.waitForSelector('.dialog-btn.ok', {timeout: 3000});
        await Promise.all([page.waitForEvent('load'), page.evaluate(() => document.querySelector('.dialog-btn.ok').click())]);
        await page.waitForSelector('.adhkar-card');
    };
    const day = (ids, done = {}) => ({completedIds: ids, categoriesDone: done, cardCounts: {}});

    test('46. Export includes all days, history, settings, streak and favorites', async ({page}) => {
        await seed(page, {
            'wird_data_2026-2-24': day(['morning_a']),
            'wird_data_2026-2-20': day(['sleep_b'], {sleep: true}),
            'wird_history': {'2025-01-01': {done: ['morning'], cards: 5}},
            'wird_favorites': ['morning-1'],
            'fontScale': '1.3', 'showDetails': 'false', 'wird_reminder_morning_time': '06:30',
            'wird_reminders_enabled': 'true', 'wird_streak': '9', 'wird_last_active_date': 'Tue Feb 24 2026',
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');

        const b = await exportBackup(page);
        expect(b.key).toBe('wird_backup');
        expect(b.version).toBe(2);
        expect(Object.keys(b.days).sort()).toEqual(['wird_data_2026-2-20', 'wird_data_2026-2-24']);
        expect(b.days['wird_data_2026-2-20'].categoriesDone).toEqual({sleep: true});
        expect(b.history).toEqual({'2025-01-01': {done: ['morning'], cards: 5}});
        expect(b.favorites).toEqual(['morning-1']);
        expect(b.settings).toMatchObject({fontScale: '1.3', showDetails: 'false', wird_reminder_morning_time: '06:30'});
        expect(b.settings.wird_reminders_enabled).toBeUndefined();
        expect(b.reminders).toBe(true);
        expect(b.streak).toMatchObject({wird_streak: '9', wird_last_active_date: 'Tue Feb 24 2026'});
        expect(b.state.completedIds).toEqual(['morning_a']); // kept for app versions before 1.74
    });

    test('47. Import v2 restores days under their own dates and merges instead of wiping', async ({page}) => {
        await seed(page, {
            'wird_data_2026-2-24': day(['morning_today']),
            'wird_history': {'2024-01-01': {done: ['sleep'], cards: 2}},
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');

        await importBackup(page, {
            key: 'wird_backup', version: 2, date: '2026-02-21T09:00:00.000Z',
            days: {'wird_data_2026-2-21': day(['evening_x'], {evening: true}), 'not_a_day': day(['x']), 'wird_data_2026-2-22': 'junk'},
            history: {'2025-03-03': {done: ['morning'], cards: 7}, 'bad-date': {done: [], cards: 1}},
            settings: {fontScale: '1.2', wird_reminders_enabled: 'true', somethingElse: 'x', isKidsMode: 5},
            streak: {wird_streak: '12'},
            favorites: ['morning-1', 42],
        });

        const s = await stored(page);
        expect(JSON.parse(s['wird_data_2026-2-21']).categoriesDone).toEqual({evening: true});
        expect(JSON.parse(s['wird_data_2026-2-24']).completedIds).toEqual(['morning_today']); // today kept
        expect(JSON.parse(s['wird_history'])).toEqual({
            '2024-01-01': {done: ['sleep'], cards: 2},
            '2025-03-03': {done: ['morning'], cards: 7},
        });
        expect(s['fontScale']).toBe('1.2');
        expect(s['wird_streak']).toBe('12');
        expect(s['wird_favorites']).toBe('["morning-1"]');
        for (const k of ['not_a_day', 'wird_data_2026-2-22', 'somethingElse', 'wird_reminders_enabled', 'isKidsMode']) {
            expect(s[k]).toBeUndefined();
        }
    });

    test('48. An old (v1) backup restores its progress under the day it was saved, not today', async ({page}) => {
        await importBackup(page, {
            key: 'wird_backup', date: '2026-02-10T12:00:00.000Z',
            state: day(['morning_a']), favorites: ['morning-2'],
            settings: {lang: 'fr', fontSize: '1.2', streak: '4'},
        });

        const s = await stored(page);
        expect(s['wird_data_2026-2-24']).toBeUndefined();
        // Feb 10 is older than 7 days, so the restart already folded it into the history
        await expect.poll(async () => JSON.parse((await stored(page))['wird_history'] || '{}')['2026-02-10'])
            .toEqual({done: [], cards: 1});
        expect(s['userLang']).toBe('fr');
        expect(s['fontScale']).toBe('1.2');
        expect(s['wird_streak']).toBe('4');
        expect(s['wird_favorites']).toBe('["morning-2"]');
    });

    test('49. A file that is not a usable backup is rejected before anything changes', async ({page}) => {
        await seed(page, {'wird_streak': '3'});
        for (const bad of [{hello: 1}, {key: 'wird_backup', version: 99}]) {
            await page.locator('#importInput').setInputFiles({name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad))});
            await expect(page.locator('#toast-container .toast.error').last()).toBeVisible();
            expect(await page.locator('.dialog-btn.ok').count()).toBe(0);
        }
        expect((await stored(page))['wird_streak']).toBe('3');
    });

    test('50. Export, wipe, import gives back the same data', async ({page}) => {
        const original = {
            'wird_data_2026-2-24': day(['morning_a', 'morning_b'], {morning: true}),
            'wird_data_2026-2-19': day(['sleep_c']),
            'wird_history': {'2025-06-01': {done: ['evening'], cards: 4}},
            'wird_favorites': ['sleep-1'],
            'fontScale': '1.1', 'wird_streak': '6', 'wird_active_dates': '["Tue Feb 24 2026"]',
        };
        await seed(page, original);
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        const backup = await exportBackup(page);

        await page.evaluate(() => sessionStorage.clear());
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await importBackup(page, backup);

        const s = await stored(page);
        for (const [k, v] of Object.entries(original)) {
            const expected = typeof v === 'string' ? v : JSON.stringify(v);
            expect(JSON.parse(s[k] ?? 'null'), k).toEqual(JSON.parse(expected));
        }
    });

    // ==========================================
    // FOCUS MODE RING (51–52): shows the dhikr (Arabic only) and a filling ring
    // ==========================================
    test('51. Focus mode shows the dhikr in Arabic only, in every language', async ({page}) => {
        await page.selectOption('#langSelect', 'fr');
        const focusBtn = page.locator('.btn-focus').first();
        const id = await focusBtn.getAttribute('data-id');
        await focusBtn.click({force: true});

        const expected = await page.evaluate(async (id) => (await (await fetch('data.json')).json()).find((x) => x.id === id).arabic, id);
        await expect(page.locator('#focusText')).toHaveText(expected);
        await expect(page.locator('#focusText')).toHaveAttribute('lang', 'ar');
        // No transliteration or translation anywhere in the focus screen
        const hint = await page.locator('.focus-hint').innerText();
        const modalText = (await page.locator('#focusModal').innerText()).replace(hint, '');
        expect(modalText).not.toMatch(/[A-Za-z]/);
    });

    test('52. The ring fills with each tap and turns gold when complete', async ({page}) => {
        await page.goto('/?category=sleep');
        await page.waitForSelector('.adhkar-card');
        await page.locator('.btn-focus').first().click({force: true});

        const offset = () => page.evaluate(() => parseFloat(document.getElementById('focusRingFill').style.strokeDashoffset));
        const full = await offset();
        await page.evaluate(() => document.getElementById('focusModal').click());
        const afterOne = await offset();
        expect(afterOne).toBeLessThan(full);
        await expect(page.locator('#focusModal')).not.toHaveClass(/focus-done/);

        const target = await page.evaluate(() => parseInt(document.getElementById('focusTarget').innerText.replace(/[^0-9]/g, ''), 10));
        for (let i = 1; i < target; i++) await page.evaluate(() => document.getElementById('focusModal').click());
        await expect(page.locator('#focusModal')).toHaveClass(/focus-done/);
        expect(await offset()).toBeCloseTo(0, 1);
    });

    test('53. In OLED mode the focus screen background is pure black', async ({page}) => {
        const bg = () => page.evaluate(() => getComputedStyle(document.getElementById('focusModal')).backgroundImage + ' ' +
            getComputedStyle(document.getElementById('focusModal')).backgroundColor);
        await page.locator('.btn-focus').first().click({force: true});
        expect(await bg()).toContain('radial-gradient'); // normal: deep green gradient
        await page.evaluate(() => document.getElementById('closeFocusBtn').click());

        await page.evaluate(() => { sessionStorage.setItem('_cap_darkMode', 'true'); sessionStorage.setItem('_cap_oledMode', 'true'); });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.locator('.btn-focus').first().click({force: true});
        expect(await bg()).toBe('none rgb(0, 0, 0)');
    });

    // ==========================================
    // COUNTER FROM SAVED DATA (54–55): the number on screen is display only
    // ==========================================
    test('54. Counting and Focus mode use saved progress even when the number on screen is wrong', async ({page}) => {
        const card = page.locator('.adhkar-card', {has: page.locator('.btn-focus')}).first();
        const counter = card.locator('.counter');
        // Screen text that is not a number, then one that wrongly looks "complete"
        await counter.evaluate((el) => (el.innerText = ''));
        await card.click({position: {x: 30, y: 30}});
        await expect(counter).toHaveText('1');

        const target = await card.evaluate((c) => c.querySelector('.counter').nextElementSibling.innerText.replace(/[^0-9]/g, ''));
        await counter.evaluate((el, t) => (el.innerText = t), target);
        await card.click({position: {x: 30, y: 30}});
        await expect(counter).toHaveText('2');

        // Focus mode also opens from the saved count, and corrects the card
        await counter.evaluate((el) => (el.innerText = 'abc'));
        await card.locator('.btn-focus').click({force: true});
        await expect(page.locator('#focusModal')).not.toHaveClass(/hidden/);
        await expect(page.locator('#focusCounter')).toHaveText('2');
        await expect(counter).toHaveText('2');
    });

    // ==========================================
    // KEYBOARD / SCREEN-READER COUNTER (56–58)
    // ==========================================
    test('56. The counter can be used with the keyboard and has a spoken label, translated', async ({page}) => {
        const card = page.locator('.adhkar-card', {has: page.locator('.btn-focus')}).first();
        const btn = card.locator('button.counter-display');
        const total = await card.evaluate((c) => c.querySelector('.counter').nextElementSibling.innerText.replace(/[^0-9]/g, ''));
        await expect(btn).toHaveAttribute('aria-label', `Count, 0 of ${total}`);

        await btn.focus();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Space');
        await expect(card.locator('.counter')).toHaveText('2');
        await expect(btn).toHaveAttribute('aria-label', `Count, 2 of ${total}`);

        await page.selectOption('#langSelect', 'ar');
        await expect(page.locator('.adhkar-card button.counter-display').first()).toHaveAttribute('aria-label', /^عدّ، \d+ من \d+$/);
    });

    test('57. Tapping the counter counts once, like a tap elsewhere; reset updates the label', async ({page}) => {
        const card = page.locator('.adhkar-card', {has: page.locator('.btn-focus')}).first();
        const btn = card.locator('button.counter-display');
        await btn.click();
        await expect(card.locator('.counter')).toHaveText('1'); // not 2: the card must not count it again
        await card.click({position: {x: 30, y: 30}});
        await expect(card.locator('.counter')).toHaveText('2');

        await card.locator('.reset-btn').click();
        await expect(card.locator('.counter')).toHaveText('0');
        await expect(btn).toHaveAttribute('aria-label', /^Count, 0 of /);
    });

    // ==========================================
    // READ ALOUD (60)
    // ==========================================
    const watchMp3 = (page) => {
        const urls = [];
        page.on('request', (r) => { if (r.url().toLowerCase().endsWith('.mp3')) urls.push(r.url()); });
        return urls;
    };

    test('60. A dhikr that has a recording still plays the recording', async ({page}) => {
        // The service worker would serve its cached data.json and bypass the route below.
        await page.evaluate(async () => {
            for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        });
        await page.route('**/data.json', async (route) => {
            const data = await (await route.fetch()).json();
            const first = data.find((x) => [].concat(x.category).includes('morning'));
            first.audio_url = 'https://example.org/rec/test.mp3';
            await route.fulfill({json: data});
        });
        await page.goto('/?category=morning');
        await page.waitForSelector('.adhkar-card');
        const mp3 = watchMp3(page);
        await page.evaluate(() => {
            // Record which source the (mocked) player was given
            const proto = HTMLMediaElement.prototype, play = proto.play;
            proto.play = function () { window.__playedSrc = this.src; return play.call(this); };
        });

        await page.locator('.adhkar-card .btn-speak').first().click();
        await expect.poll(() => page.evaluate(() => window.__playedSrc)).toBe('https://example.org/rec/test.mp3');
        expect(mp3.every((u) => !u.includes('/audio/'))).toBe(true);
    });

    // ==========================================
    // READ ALOUD VISIBILITY (64)
    // ==========================================
    test('64. A dhikr with a real recording keeps its speaker icon without a speech engine', async ({page}) => {
        await page.evaluate(async () => {
            for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        });
        await page.route('**/data.json', async (route) => {
            const data = await (await route.fetch()).json();
            data.find((x) => [].concat(x.category).includes('morning')).audio_url = 'https://example.org/rec/test.mp3';
            await route.fulfill({json: data});
        });
        await page.addInitScript(() => { delete window.speechSynthesis; });
        await page.goto('/?category=morning');
        await page.waitForSelector('.adhkar-card');

        const speakers = page.locator('.adhkar-card .btn-speak');
        await expect(speakers.nth(0)).toBeVisible(); // has a recording
        await expect(speakers.nth(1)).toBeHidden();  // no recording, no voice
    });

    // ==========================================
    // CLEANUPS (65–66)
    // ==========================================
    test('65. Settings shows the version from package.json without downloading sw.js', async ({page}) => {
        const fetched = [];
        page.on('request', (r) => { if (r.resourceType() === 'fetch' && r.url().endsWith('/sw.js')) fetched.push(r.url()); });
        await page.reload();
        await page.waitForSelector('.adhkar-card');

        const {version} = require('../package.json');
        await expect(page.locator('#appVersion')).toHaveText(`v${version}`);
        expect(fetched).toEqual([]);
    });

    test('66. Text from data.json is shown as text, never run as HTML', async ({page}) => {
        await page.evaluate(async () => {
            for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        });
        await page.route('**/data.json', async (route) => {
            const data = await (await route.fetch()).json();
            const first = data.find((x) => [].concat(x.category).includes('morning'));
            first.pre_text = '<img src=x onerror="window.__ran=1">pre';
            first.source = [{book: '<b>ref</b>', number: '1'}];
            first.arabic = '<i>ar</i>';
            first.benefit = {...first.benefit, en: '<u>benefit</u>'};
            await route.fulfill({json: data});
        });
        await page.goto('/?category=morning');
        await page.waitForSelector('.adhkar-card');

        const card = page.locator('.adhkar-card').first();
        await expect(card).toContainText('<b>ref</b>');
        await expect(card).toContainText('<i>ar</i>');
        expect(await card.locator('img, b, i, u').count()).toBe(0);
        expect(await page.evaluate(() => window.__ran)).toBeUndefined();
    });

    // ==========================================
    // REMINDERS BOOKED AHEAD (67–69)
    // ==========================================
    test('67. Opening the app re-books reminders and removes the old repeating ones', async ({page}) => {
        await mockNotifications(page, [{id: 1}, {id: 2}]); // left by the previous version
        await page.evaluate(() => sessionStorage.setItem('_cap_wird_reminders_enabled', 'true'));
        await page.reload();
        await page.waitForSelector('.adhkar-card');

        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(59); // 29 morning + 30 evening
        const cancelled = await page.evaluate(() => window.__cancelled);
        expect(cancelled).toEqual(expect.arrayContaining([1, 2]));
    });

    test('68. Coming back to the app re-books; turning reminders off cancels all of them', async ({page}) => {
        await mockNotifications(page);
        await page.evaluate(() => sessionStorage.setItem('_cap_wird_reminders_enabled', 'true'));
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(59);

        await page.evaluate(() => window.__resume());
        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(118);
        expect(await page.evaluate(() => window.__pending.length)).toBe(59); // old set replaced, not doubled

        await page.locator('#settingsBtn').click();
        await page.evaluate(() => document.getElementById('remindersToggle').click());
        await expect.poll(() => page.evaluate(() => window.__pending.length)).toBe(0);
    });

    test('69. Reminders are not booked when they are turned off', async ({page}) => {
        await mockNotifications(page);
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.evaluate(() => window.__resume?.());
        await page.waitForTimeout(300);
        expect(await page.evaluate(() => window.__scheduled.length)).toBe(0);
    });

    // ==========================================
    // HOME-SCREEN WIDGET BUTTONS (70–72): Android app only
    // ==========================================
    const asAndroidApp = (page, pinResult) => page.addInitScript((pinResult) => {
        window.Capacitor.isNativePlatform = () => true;
        window.__pinCalls = [];
        window.Capacitor.Plugins.WidgetUpdater = {
            update: async () => {},
            pin: async (opts) => { window.__pinCalls.push(opts.type); return pinResult; },
        };
    }, pinResult);

    test('70. The widget section is hidden on the website', async ({page}) => {
        await page.locator('#settingsBtn').click();
        await expect(page.locator('#widgetsSection')).toBeHidden();
    });

    test('71. In the Android app, each button asks Android to add that widget', async ({page}) => {
        await asAndroidApp(page, {requested: true});
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.locator('#settingsBtn').click();
        await expect(page.locator('#widgetsSection')).toBeVisible();

        await page.locator('#addTasbeehWidgetBtn').click();
        await page.locator('#addStreakWidgetBtn').click();
        await expect.poll(() => page.evaluate(() => window.__pinCalls)).toEqual(['tasbeeh', 'streak']);
        expect(await page.locator('#toast-container .toast').count()).toBe(0);
    });

    test('72. When the launcher cannot add widgets, a tip explains how', async ({page}) => {
        await asAndroidApp(page, {requested: false});
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.locator('#settingsBtn').click();
        await page.locator('#addTasbeehWidgetBtn').click();
        await expect(page.locator('#toast-container .toast.info')).toContainText('Long-press your home screen');
    });

    // ==========================================
    // REMINDERS NEVER ASK FOR EXACT ALARMS (73)
    // ==========================================
    // An "exact" reminder makes Android open its "Alarms & reminders" settings screen
    // on phones that do not allow exact alarms, again on every return to the app.
    test('73. Reminders are booked as normal alarms, never exact ones', async ({page}) => {
        await mockNotifications(page);
        await page.evaluate(() => sessionStorage.setItem('_cap_wird_reminders_enabled', 'true'));
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(59);

        const exact = await page.evaluate(() => window.__scheduled.map((n) => n.isExactNotification));
        expect(exact.every((v) => v === false)).toBe(true);
    });

    // ==========================================
    // FIRST-RUN LANGUAGE FROM THE PHONE'S LIST (74–75)
    // ==========================================
    // A first run (no saved language) on a phone with these languages, in this order.
    const firstRunWithPhoneLanguages = async (page, languages) => {
        await page.addInitScript((languages) => {
            Object.defineProperty(navigator, 'languages', {get: () => languages, configurable: true});
            Object.defineProperty(navigator, 'language', {get: () => languages[0], configurable: true});
        }, languages);
        await page.evaluate(() => sessionStorage.removeItem('_cap_userLang'));
        await page.reload();
        await page.waitForSelector('.adhkar-card');
    };

    test('74. The phone\'s next supported language is used, or English if there is none', async ({page}) => {
        for (const [languages, expected] of [[['de-DE', 'fr-FR', 'en-US'], 'fr'], [['de-DE', 'nl-NL'], 'en']]) {
            await firstRunWithPhoneLanguages(page, languages);
            await expect(page.locator('html')).toHaveAttribute('lang', expected);
            expect(await page.evaluate(() => sessionStorage.getItem('_cap_userLang'))).toBe(expected);
        }
    });

    // ==========================================
    // SEASONAL DECORATIONS FOLLOW THE UMM AL-QURA CALENDAR (76–77)
    // ==========================================
    // Opens the app with the test clock at noon on this day.
    const openOnDay = async (page, isoDay) => {
        await page.addInitScript((iso) => {
            const fixed = new window.Date(`${iso}T12:00:00`).getTime();
            const Base = window.Date;
            class DayDate extends Base {
                constructor(...args) {
                    if (args.length === 0) super(fixed);
                    else super(...args);
                }
                static now() { return fixed; }
            }
            window.Date = DayDate;
        }, isoDay);
        await page.reload();
        await page.waitForSelector('.adhkar-card');
    };

    test('76. 29 Ramadan 1447 (18 March 2026) shows Ramadan, 2 Shawwal (21 March) shows Eid al-Fitr', async ({page}) => {
        await openOnDay(page, '2026-03-18');
        await expect(page.locator('body')).toHaveClass(/fest-ramadan/);
        await expect(page.locator('body')).not.toHaveClass(/fest-eid-fitr/);
        await openOnDay(page, '2026-03-21');
        await expect(page.locator('body')).toHaveClass(/fest-eid-fitr/);
    });

    // ==========================================
    // REMINDERS SWITCH FOLLOWS THE NOTIFICATION PERMISSION (78–79)
    // ==========================================
    // Reminders saved as on, and the app's notification permission is `display`.
    const remindersOnWithPermission = async (page, display) => {
        await mockNotifications(page);
        await page.addInitScript((display) => {
            window.__permissionAsked = 0;
            window.Capacitor.Plugins.LocalNotifications.checkPermissions = async () => ({display});
            window.Capacitor.Plugins.LocalNotifications.requestPermissions = async () => {
                window.__permissionAsked += 1;
                return {display};
            };
        }, display);
        await page.evaluate(() => sessionStorage.setItem('_cap_wird_reminders_enabled', 'true'));
        await page.reload();
        await page.waitForSelector('.adhkar-card');
    };

    test('78. Blocked notifications: the switch shows off, nothing is booked, nothing is asked', async ({page}) => {
        await remindersOnWithPermission(page, 'denied');
        await expect(page.locator('#remindersToggle')).not.toBeChecked();
        await expect.poll(() => page.evaluate(() => sessionStorage.getItem('_cap_wird_reminders_enabled'))).toBe('false');
        expect(await page.evaluate(() => window.__scheduled.length)).toBe(0);
        expect(await page.evaluate(() => window.__permissionAsked)).toBe(0);

        // Blocked while the app was in the background: same result on return.
        await page.evaluate(() => window.__resume());
        expect(await page.evaluate(() => window.__scheduled.length)).toBe(0);
    });

    // ==========================================
    // A REFUSAL POINTS TO ANDROID SETTINGS (80–81)
    // ==========================================
    // The user turns reminders on and refuses notifications.
    const refuseNotifications = async (page, withSettingsPlugin) => {
        await mockNotifications(page);
        await page.addInitScript((withSettingsPlugin) => {
            const LN = window.Capacitor.Plugins.LocalNotifications;
            LN.checkPermissions = async () => ({display: 'prompt'});
            LN.requestPermissions = async () => ({display: 'denied'});
            window.__settingsOpened = 0;
            if (withSettingsPlugin) {
                window.Capacitor.Plugins.AppSettings = {
                    openNotificationSettings: async () => { window.__settingsOpened += 1; },
                };
            }
        }, withSettingsPlugin);
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.evaluate(() => document.getElementById('remindersToggle').click());
    };

    test('80. Refused notifications: a message with a Settings button opens Android settings', async ({page}) => {
        await refuseNotifications(page, true);
        const toast = page.locator('#toast-container .toast').filter({hasText: 'Android settings'});
        await expect(toast).toBeVisible();
        await expect(page.locator('#remindersToggle')).not.toBeChecked();
        await toast.locator('.toast-action').click();
        expect(await page.evaluate(() => window.__settingsOpened)).toBe(1);
    });

    test('81. Without the settings plugin, a refusal shows the plain message, no button', async ({page}) => {
        await refuseNotifications(page, false);
        await expect(page.locator('#toast-container .toast.error')).toContainText('Notification permission denied');
        expect(await page.locator('#toast-container .toast-action').count()).toBe(0);
    });

    test('82. Back from the Settings button with notifications allowed: reminders turn on', async ({page}) => {
        await refuseNotifications(page, true);
        await page.locator('#toast-container .toast-action').click();
        // The user allows notifications in Android settings, then comes back.
        await page.evaluate(() => {
            window.Capacitor.Plugins.LocalNotifications.checkPermissions = async () => ({display: 'granted'});
            window.__resume();
        });
        await expect(page.locator('#remindersToggle')).toBeChecked();
        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(59);
        expect(await page.evaluate(() => sessionStorage.getItem('_cap_wird_reminders_enabled'))).toBe('true');
    });

    test('83. Back from settings without allowing, or without the button: reminders stay off', async ({page}) => {
        await refuseNotifications(page, true);
        await page.locator('#toast-container .toast-action').click();
        await page.evaluate(() => window.__resume()); // still not allowed
        await page.evaluate(() => {
            // Allowed later, but not via the button: no automatic switch-on.
            window.Capacitor.Plugins.LocalNotifications.checkPermissions = async () => ({display: 'granted'});
            window.__resume();
        });
        await page.waitForTimeout(200);
        await expect(page.locator('#remindersToggle')).not.toBeChecked();
        expect(await page.evaluate(() => window.__scheduled.length)).toBe(0);
    });

    // ==========================================
    // THE NEW DAY SHOWS WHEN THE APP COMES BACK (84–85)
    // ==========================================
    // A clock the test can move: window.__setNow(iso).
    const openWithMovableClock = async (page, iso) => {
        await page.addInitScript((iso) => {
            const Base = window.Date;
            window.__now = new Base(iso).getTime();
            window.__setNow = (next) => { window.__now = new Base(next).getTime(); };
            class MovableDate extends Base {
                constructor(...args) {
                    if (args.length === 0) super(window.__now);
                    else super(...args);
                }
                static now() { return window.__now; }
            }
            window.Date = MovableDate;
        }, iso);
        await page.reload();
        await page.waitForSelector('.adhkar-card');
    };
    const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

    test('84. Back before 3 AM nothing changes; back in the morning shows today, counts at 0', async ({page}) => {
        await openWithMovableClock(page, '2026-02-24T23:30:00');
        await expect(page.locator('#btn-sleep')).toHaveClass(/bg-emerald-700/);
        const firstCounter = page.locator('.adhkar-card .counter').first();
        await page.locator('.adhkar-card .counter-display').first().click();
        await expect(firstCounter).toHaveText('1');

        await page.evaluate(() => window.__setNow('2026-02-25T02:30:00')); // before 3 AM: same day
        await comeBack(page);
        await page.waitForTimeout(200);
        await expect(page.locator('#btn-sleep')).toHaveClass(/bg-emerald-700/);
        await expect(firstCounter).toHaveText('1');

        await page.evaluate(() => window.__setNow('2026-02-25T08:00:00'));
        await comeBack(page);
        await expect(page.locator('#btn-morning')).toHaveClass(/bg-emerald-700/);
        await expect(firstCounter).toHaveText('0');
    });

    // Dec 2026: at Fajr the app opened Morning, never Waking.
    test.describe('158. Waking comes first on the first opening of the day, for a user who reads it', () => {
        const DAY = (d) => `_cap_wird_data_2026-2-${d}`;
        const seed = (page, days) => page.evaluate((days) => {
            for (const [key, state] of Object.entries(days)) sessionStorage.setItem(key, JSON.stringify(state));
        }, days);
        const state = (over = {}) => ({completedIds: [], categoriesDone: {}, cardCounts: {}, ...over});
        const usedWaking = (d) => ({[DAY(d)]: state({categoriesDone: {waking: true}})});
        const isOpen = (page, list) => expect(page.locator(`#btn-${list}`)).toHaveClass(/bg-emerald-700/);

        for (const [name, time, days, list] of [
            ['at Fajr', '05:30', usedWaking(23), 'waking'],
            ['at 03:10', '03:10', usedWaking(23), 'waking'],
            ['late, 12:50', '12:50', usedWaking(17), 'waking'],
            ['after 13:00', '13:05', usedWaking(23), 'evening'],
            ['before the day change', '02:30', usedWaking(22), 'sleep'],
            ['never used', '05:30', {}, 'morning'],
            ['used 8 days ago', '05:30', usedWaking(16), 'morning'],
            ['an unreadable day', '05:30', {[DAY(23)]: 'broken', ...usedWaking(22)}, 'waking'],
            ['Waking done today', '06:00', {...usedWaking(23), [DAY(24)]: state({categoriesDone: {waking: true}})}, 'morning'],
            ['Morning started today', '06:00', {...usedWaking(23), [DAY(24)]: state({cardCounts: {'morning_dua-1': 1}})}, 'morning'],
        ]) {
            test(`${name}: ${list}`, async ({page}) => {
                await seed(page, days);
                await openWithMovableClock(page, `2026-02-24T${time}:00`);
                await isOpen(page, list);
            });
        }

        test('left without a count: not again today, but a started Waking comes back', async ({page}) => {
            await seed(page, usedWaking(23));
            await openWithMovableClock(page, '2026-02-24T05:30:00');
            await isOpen(page, 'waking');
            await page.reload();
            await isOpen(page, 'morning');
            await page.locator('#btn-waking').click();
            await isOpen(page, 'waking');
            await page.locator('.adhkar-card .counter-display').first().click();
            await expect(page.locator('.adhkar-card .counter').first()).toHaveText('1');
            await page.reload();
            await isOpen(page, 'waking');
        });

        test('the app stayed open overnight: it comes back on Waking', async ({page}) => {
            await seed(page, usedWaking(23));
            await openWithMovableClock(page, '2026-02-24T23:30:00');
            await isOpen(page, 'sleep');
            await seed(page, usedWaking(24));
            await page.evaluate(() => window.__setNow('2026-02-25T05:30:00'));
            await comeBack(page);
            await isOpen(page, 'waking');
        });

        test('a link or shortcut to a list still wins', async ({page}) => {
            await seed(page, usedWaking(23));
            await page.goto('/?category=morning');
            await isOpen(page, 'morning');
        });
    });

    // ==========================================
    // FAVORITES IS ITS OWN LIST (86–87)
    // ==========================================
    // Today: every Morning dhikr done except dua-1 (Morning only, said once), a favorite.
    const morningAlmostDone = async (page, extraDone = []) => {
        await page.evaluate(async (extraDone) => {
            const data = await (await fetch('data.json')).json();
            const done = data.filter((x) => x.category.includes('morning') && x.id !== 'dua-1').map((x) => `morning_${x.id}`);
            sessionStorage.setItem('_cap_wird_data_2026-2-24', JSON.stringify({completedIds: [...done, ...extraDone], categoriesDone: {}, cardCounts: {}}));
            sessionStorage.setItem('_cap_wird_favorites', JSON.stringify(['dua-1']));
        }, extraDone);
        await page.reload();
        await page.waitForSelector('.adhkar-card');
    };
    const savedToday = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('_cap_wird_data_2026-2-24')));

    test('86. A count in Favorites stays in Favorites: no Morning progress, no streak', async ({page}) => {
        await morningAlmostDone(page);
        await page.locator('#btn-favorites').click();
        await expect(page.locator('.adhkar-card')).toHaveCount(1);
        await page.locator('.adhkar-card .counter-display').click();
        await expect(page.locator('.adhkar-card .counter')).toHaveText('1');

        await expect.poll(async () => (await savedToday(page)).completedIds).toContain('favorites_dua-1');
        const state = await savedToday(page);
        expect(state.completedIds).not.toContain('morning_dua-1');
        expect(state.categoriesDone.morning).toBeUndefined();
        expect(await page.evaluate(() => sessionStorage.getItem('_cap_wird_streak'))).toBeNull();

        await page.locator('#btn-morning').click();
        await expect(page.locator('#btn-morning')).not.toContainText('✓');
        const dua1 = page.locator('.adhkar-card', {has: page.locator('[data-id="dua-1"]')});
        await expect(dua1.locator('.counter')).toHaveText('0');
    });

    test('87. Progress saved from Favorites by an older version still shows in its category', async ({page}) => {
        await morningAlmostDone(page, ['morning_dua-1']); // how older versions saved a Favorites count
        await page.locator('#btn-morning').click();
        const dua1 = page.locator('.adhkar-card', {has: page.locator('[data-id="dua-1"]')});
        await expect(dua1.locator('.counter')).toHaveText('1');
        await expect(page.locator('#btn-morning')).toContainText('✓');
    });

    // ==========================================
    // COPY (88)
    // ==========================================
    test('88. Copy gives the three parts one blank line apart, with no stray spaces', async ({page}) => {
        await page.evaluate(() => {
            window.__copied = null;
            Object.defineProperty(navigator, 'clipboard', {
                configurable: true,
                value: {writeText: async (t) => { window.__copied = t; }},
            });
        });
        const copyOf = async (id) => {
            await page.evaluate(() => { window.__copied = null; });
            await page.locator('.adhkar-card', {has: page.locator(`[data-id="${id}"]`)}).locator('.btn-copy').click();
            await expect.poll(() => page.evaluate(() => window.__copied)).not.toBeNull();
            return (await page.evaluate(() => window.__copied)).split('\n\n');
        };
        const lines = await copyOf('tawheed-1');
        expect(lines).toHaveLength(3);
        for (const line of lines) expect(line).toBe(line.trim());

        // A Qur'an card adds a fourth part: whose translation it is.
        const quran = await copyOf('quran-1');
        expect(quran).toHaveLength(4);
        expect(quran[3]).toMatch(/^Translation: Rowwad Translation Center · QuranEnc\.com v\d+\.\d+\.\d+$/);
        for (const line of quran) expect(line).toBe(line.trim());
    });
    // ==========================================
    // SOURCES IN THE APP'S LANGUAGE (89–92)
    // ==========================================
    const sourceOf = (page, id) => page.locator('.adhkar-card', {has: page.locator(`[data-id="${id}"]`)}).locator('.source-text');

    test('89. Each language shows its own book names, Qur\'an included; Arabic reads right to left with Western digits', async ({page}) => {
        const expected = {
            en: ['Al-Bukhari 6312; Muslim 2711', "Qur'an 2:255; Al-Bukhari 2311"],
            fr: ['Al-Bukhari 6312; Muslim 2711', 'Coran 2:255; Al-Bukhari 2311'],
            es: ['Al-Bujari 6312; Muslim 2711', 'Corán 2:255; Al-Bujari 2311'],
            ar: ['صحيح البخاري 6312؛ صحيح مسلم 2711', 'سورة البقرة: 255؛ صحيح البخاري 2311'],
        };
        for (const [lang, [waking, kursi]] of Object.entries(expected)) {
            await page.goto(`/?lang=${lang}&category=waking`);
            await page.waitForSelector('.adhkar-card');
            await expect(sourceOf(page, 'waking-1')).toHaveText(waking);
            await expect(sourceOf(page, 'waking-1')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
            await page.goto(`/?lang=${lang}&category=morning`);
            await page.waitForSelector('.adhkar-card');
            await expect(sourceOf(page, 'quran-1')).toHaveText(kursi);
        }
    });

    test('91. Every dhikr has a numbered source and a link to that exact hadith', async ({page}) => {
        const data = await page.evaluate(async () => (await fetch('data.json')).json());
        const strings = await page.evaluate(async () => (await fetch('strings.json')).json());
        for (const item of data) {
            expect(Array.isArray(item.source) && item.source.length > 0, item.id).toBe(true);
            for (const s of item.source) {
                if (s.book === 'quran') {
                    expect(Number.isInteger(s.surah), item.id).toBe(true);
                    expect(strings.ar[`surah_${s.surah}`], `${item.id}: Arabic name of surah ${s.surah}`).toBeTruthy();
                } else {
                    expect(String(s.number || ''), `${item.id}: number`).toMatch(/^\d+(\/\d+)?$/);
                    for (const lang of ['en', 'ar', 'fr', 'es', 'it', 'id', 'tr']) {
                        expect(strings[lang][`src_${s.book}`], `${item.id}: ${lang} name of ${s.book}`).toBeTruthy();
                    }
                }
            }
            expect(item.verify_url, item.id).toMatch(/^https:\/\/sunnah\.com\/[a-z]+[:\/][0-9a-z]+$/);
        }
    });

    test('92. Search finds a dhikr by its source in the app\'s language or in English', async ({page}) => {
        await page.goto('/?lang=ar&category=morning');
        await page.waitForSelector('.adhkar-card');
        await page.locator('#searchToggleBtn').click();
        await page.locator('#searchInput').fill('البخاري 2311');
        await expect(page.locator('.adhkar-card')).toHaveCount(1);
        await page.locator('#searchInput').fill('bukhari 2311');
        await expect(page.locator('.adhkar-card')).toHaveCount(1);
    });

    // ==========================================
    // TEXTS (94)
    // ==========================================
    test('94. No text has stray characters: no Arabic letters in a translation, no two choices with a slash', async ({page}) => {
        const data = await page.evaluate(async () => (await fetch('data.json')).json());
        for (const item of data) {
            expect(item.arabic, item.id).not.toMatch(/:ِ/);
            for (const text of Object.values(item.translation || {})) {
                expect(text, item.id).not.toMatch(/[؀-ۿ]/);
                expect(text, item.id).not.toContain(' / ');
            }
        }
    });

    // ==========================================
    // GUIDANCE CARDS (95–96)
    // ==========================================
    const GUIDANCE = ['sleep-rec', 'sleep-isra-zumar', 'sleep-bad-dream'];
    const cardOf = (page, id) => page.locator('.adhkar-card', {has: page.locator(`[data-id="${id}"]`)});

    test('95. A Sunnah act described (e.g. a bad dream) shows as guidance: a label, no counter', async ({page}) => {
        await page.goto('/?lang=en&category=sleep');
        await page.waitForSelector('.adhkar-card');
        for (const id of GUIDANCE) {
            const card = cardOf(page, id);
            await expect(card.locator('.guidance-label')).toHaveText(/Sunnah/i);
            await expect(card.locator('.counter-display')).toHaveCount(0);
            await expect(card.locator('.reset-btn')).toHaveCount(0);
        }
        await cardOf(page, 'sleep-bad-dream').locator('.arabic-text').click();
        await expect(cardOf(page, 'sleep-bad-dream')).not.toHaveClass(/card-done/);
    });

    test('96. Sleep is done without the guidance cards', async ({page}) => {
        await page.evaluate(async (guidance) => {
            const data = await (await fetch('data.json')).json();
            const done = data.filter((x) => x.category.includes('sleep') && x.id !== 'sleep-1' && !guidance.includes(x.id))
                .map((x) => `sleep_${x.id}`);
            sessionStorage.setItem('_cap_wird_data_2026-2-24', JSON.stringify({completedIds: done, categoriesDone: {}, cardCounts: {}}));
        }, GUIDANCE);
        await page.goto('/?lang=en&category=sleep');
        await page.waitForSelector('.adhkar-card');
        await cardOf(page, 'sleep-1').locator('.counter-display').click();
        await expect(page.locator('#btn-sleep')).toContainText('✓');
    });

    // ==========================================
    // CATEGORY BAR DIRECTION (97–98)
    // ==========================================
    test('97. In Arabic the category bar starts from the right', async ({page}) => {
        await page.goto('/?lang=ar&category=morning');
        await page.waitForSelector('.adhkar-card');
        const x = async (id) => (await page.locator(id).boundingBox()).x;
        expect(await x('#btn-favorites')).toBeGreaterThan(await x('#btn-morning'));
        expect(await x('#btn-morning')).toBeGreaterThan(await x('#btn-evening'));
    });

    test('98. On a narrow screen the chosen category is scrolled into view, in Arabic and English', async ({page}) => {
        await page.setViewportSize({width: 320, height: 700});
        for (const lang of ['ar', 'en']) {
            await page.goto(`/?lang=${lang}&category=sleep`);
            await page.waitForSelector('.adhkar-card');
            await expect.poll(async () => {
                const bar = await page.locator('#category-nav-container').boundingBox();
                const btn = await page.locator('#btn-sleep').boundingBox();
                return btn.x >= bar.x - 1 && btn.x + btn.width <= bar.x + bar.width + 1;
            }, {message: lang}).toBe(true);
        }
    });

    // ==========================================
    // NATIVE SHARE SHEET (99–100)
    // ==========================================
    const asAndroidAppWithShare = async (page) => {
        await page.addInitScript(() => {
            window.Capacitor.isNativePlatform = () => true;
            window.__shared = [];
            window.Capacitor.Plugins.Share = {share: async (opts) => { window.__shared.push(opts); }};
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
    };

    test('99. In the Android app, sharing a dhikr or the app opens the phone\'s share sheet, not our menu', async ({page}) => {
        await asAndroidAppWithShare(page);
        await page.locator('.adhkar-card .btn-share').first().click();
        await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
        const shared = (await page.evaluate(() => window.__shared))[0];
        expect(shared.text).toContain('?adhkar=');
        expect(shared.url).toBeUndefined(); // the link is in the text once, not twice
        await expect(page.locator('.share-menu')).toHaveCount(0);

        await page.evaluate(() => document.getElementById('shareAppBtn').click());
        await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(2);
        expect((await page.evaluate(() => window.__shared))[1].url).toMatch(/^https?:\/\//);
    });

    // ==========================================
    // READ ALOUD ONLY WITH A REAL RECORDING (101)
    // ==========================================
    test('101. Read aloud is hidden even with an Arabic phone voice, unless the dhikr has a recording', async ({page}) => {
        await page.evaluate(async () => {
            for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
        });
        await page.addInitScript(() => {
            window.__wirdDeviceVoice = false; // as in the app
            window.speechSynthesis.getVoices = () => [{lang: 'ar-SA', name: 'Arabic'}];
        });
        await page.route('**/data.json', async (route) => {
            const data = await (await route.fetch()).json();
            data.find((x) => x.id === 'quran-1').audio_url = 'https://example.com/kursi.mp3';
            await route.fulfill({json: data});
        });
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await page.waitForTimeout(1100); // past the voice re-check at 1 s
        await expect(page.locator('body')).not.toHaveClass(/tts-ready/);
        const kursi = page.locator('.adhkar-card', {has: page.locator('[data-id="quran-1"]')});
        await expect(kursi.locator('.btn-speak')).toBeVisible();
        const other = page.locator('.adhkar-card', {has: page.locator('[data-id="protect-1"]')});
        await expect(other.locator('.btn-speak')).toBeHidden();
        await expect(page.locator('#voiceSpeedRow')).toBeHidden();
    });

    // ==========================================
    // SEARCH IN EVERY CATEGORY (102–104)
    // ==========================================
    const searchFor = async (page, text) => {
        await page.locator('#searchToggleBtn').click();
        await page.locator('#searchInput').fill(text);
    };

    test('102. Search from Morning finds a Sleep dhikr, and shows its category', async ({page}) => {
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await searchFor(page, 'bismika allahumma');
        const result = cardOf(page, 'sleep-1');
        await expect(result).toBeVisible();
        await expect(result.locator('.category-chip')).toHaveText(['Sleep']);
    });

    test('103. Tapping the category on a result opens that list at the dhikr, search closed', async ({page}) => {
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await searchFor(page, 'bismika allahumma');
        await cardOf(page, 'sleep-1').locator('.category-chip').click();
        await expect(page.locator('#btn-sleep')).toHaveClass(/bg-emerald-700/);
        await expect(page.locator('#searchInput')).toHaveValue('');
        await expect(page.locator('.category-chip')).toHaveCount(0);
        await expect(cardOf(page, 'sleep-0')).toBeVisible(); // the whole Sleep list is back
        await expect(cardOf(page, 'sleep-1')).toBeInViewport();
    });

    test('104. Counting a result from another category saves it in that category, not the open one', async ({page}) => {
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await searchFor(page, 'bikalimati');
        const result = cardOf(page, 'protect-evening');
        await result.locator('.counter-display').click();
        await expect(result.locator('.counter')).toHaveText('1');
        const state = await page.evaluate(() => JSON.parse(sessionStorage.getItem('_cap_wird_data_2026-2-24')));
        expect(state.cardCounts['evening_protect-evening']).toBe(1);
        expect(Object.keys(state.cardCounts).some((k) => k.startsWith('morning_protect-evening'))).toBe(false);

        await result.locator('.reset-btn').click();
        await expect(result.locator('.counter')).toHaveText('0');
        const after = await page.evaluate(() => JSON.parse(sessionStorage.getItem('_cap_wird_data_2026-2-24')));
        expect(after.cardCounts['evening_protect-evening']).toBeUndefined();
    });

    // ==========================================
    // CARD ORDER (106-108)
    // ==========================================
    const cardIds = (page) => page.locator('#card-wrapper .adhkar-card [data-id]').evaluateAll(
        (els) => [...new Set(els.map((e) => e.getAttribute('data-id')))]);

    test('106. Sleep follows the Hisn al-Muslim order, al-Kafirun last before the Sunnah cards', async ({page}) => {
        await page.goto('/?lang=en&category=sleep');
        await page.waitForSelector('.adhkar-card');
        expect(await cardIds(page)).toEqual([
            'sleep-wipe-body', 'quran-1', 'quran-baqarah', 'sleep-0', 'sleep-3', 'sleep-qini-adhabaka', 'sleep-1',
            'sleep-tasbih-1', 'sleep-tasbih-2', 'sleep-tasbih-3', 'sleep-rabb-samawat', 'sleep-food-shelter',
            'dua-alim-ghayb', 'sleep-2', 'sleep-kafirun', 'sleep-rec', 'sleep-isra-zumar', 'sleep-bad-dream']);
    });

    test('107. Evening opens from its button, with its own cards', async ({page}) => {
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await page.evaluate(() => document.getElementById('btn-evening').click());
        await expect(page.locator('#stickyCategoryTitle')).toHaveText('Evening');
        await expect.poll(async () => (await cardIds(page)).includes('protect-evening')).toBe(true);
        expect(await cardIds(page)).not.toContain('dua-bika-asbahna');
    });

    test('108. Kids Mode shows only the kids cards, and a saved count stays on its card', async ({page}) => {
        await page.goto('/?lang=en&category=sleep');
        const kids = await page.evaluate(async () => {
            sessionStorage.setItem('_cap_isKidsMode', 'true');
            sessionStorage.setItem('_cap_wird_data_2026-2-24', JSON.stringify({cardCounts: {'sleep_sleep-qini-adhabaka': 2}, categoriesDone: {}}));
            const data = await (await fetch('/data.json')).json();
            return data.filter((x) => x.is_kids && [].concat(x.category).includes('sleep')).map((x) => x.id);
        });
        await page.goto('/?lang=en&category=sleep'); // the app drops ?category from the address, so open it again
        await page.waitForSelector('.adhkar-card');
        expect(kids.length).toBeGreaterThan(0);
        expect(await cardIds(page)).toEqual(kids);
        const qini = page.locator('.adhkar-card', {has: page.locator('[data-id="sleep-qini-adhabaka"]')});
        await expect(qini.locator('.counter')).toHaveText('2');
    });

    // ==========================================
    // QUR'AN LINKS (109-110)
    // ==========================================
    test('109. Cards that ask to read a surah link to it on quran.com, with its name', async ({page}) => {
        const links = async (id) => page.locator('.adhkar-card', {has: page.locator(`[data-id="${id}"]`)}).locator('.read-link')
            .evaluateAll((els) => els.map((e) => [e.textContent.trim(), e.getAttribute('href'), e.getAttribute('target')]));
        await page.goto('/?lang=en&category=sleep');
        await page.waitForSelector('.adhkar-card');
        expect(await links('sleep-rec')).toEqual([['As-Sajdah', 'https://quran.com/32', '_blank'], ['Al-Mulk', 'https://quran.com/67', '_blank']]);
        expect(await links('sleep-isra-zumar')).toEqual([['Al-Isra', 'https://quran.com/17', '_blank'], ['Az-Zumar', 'https://quran.com/39', '_blank']]);
        expect(await page.locator('#card-wrapper .read-link').count()).toBe(4);
        await page.goto('/?lang=ar&category=waking');
        await page.waitForSelector('.adhkar-card');
        expect(await links('waking-al-imran')).toEqual([['آل عمران 190-200', 'https://quran.com/3/190-200', '_blank']]);
    });

    test('110. In the Android app a Qur\'an link opens the browser and does not count', async ({page}) => {
        await page.addInitScript(() => {
            window.__opened = [];
            window.Capacitor = {isNativePlatform: () => true, getPlatform: () => 'android',
                Plugins: {Browser: {open: async ({url}) => { window.__opened.push(url); }}}};
        });
        await page.goto('/?lang=en&category=sleep');
        await page.waitForSelector('.adhkar-card');
        const card = page.locator('.adhkar-card', {has: page.locator('[data-id="sleep-rec"]')});
        await card.locator('.read-link').first().click();
        await expect.poll(() => page.evaluate(() => window.__opened)).toEqual(['https://quran.com/32']);
        await expect(card).not.toHaveClass(/card-done/);
    });

    // ==========================================
    // APPEARANCE (111-114)
    // ==========================================
    const checkedTheme = (page) => page.locator('#themePicker [aria-checked="true"]').getAttribute('data-theme');

    test('111. A new user follows the phone: dark phone, dark app; light phone, light app', async ({page}) => {
        await page.emulateMedia({colorScheme: 'dark'});
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('body')).toHaveClass(/dark/);
        expect(await checkedTheme(page)).toBe('system');
        await page.emulateMedia({colorScheme: 'light'}); // the phone switches while the app is open
        await expect(page.locator('body')).not.toHaveClass(/dark/);
    });

    test('112. A saved choice from before is kept, whatever the phone does', async ({page}) => {
        await page.emulateMedia({colorScheme: 'dark'});
        await page.evaluate(() => sessionStorage.setItem('_cap_darkMode', 'false'));
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('body')).not.toHaveClass(/dark/);
        expect(await checkedTheme(page)).toBe('light');

        await page.evaluate(() => { sessionStorage.setItem('_cap_darkMode', 'true'); sessionStorage.setItem('_cap_oledMode', 'true'); });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('body')).toHaveClass(/oled/);
        expect(await checkedTheme(page)).toBe('black');
    });

    test('113. The picker saves each look, and the moon button leaves "Phone"', async ({page}) => {
        const prefs = () => page.evaluate(() => ['followSystemTheme', 'darkMode', 'oledMode'].map((k) => sessionStorage.getItem('_cap_' + k)));
        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)');
        await page.locator('#themePicker [data-theme="black"]').click();
        await expect(page.locator('body')).toHaveClass(/oled/);
        expect(await prefs()).toEqual(['false', 'true', 'true']);
        await page.locator('#themePicker [data-theme="light"]').click();
        await expect(page.locator('body')).not.toHaveClass(/dark/);
        await page.locator('#themePicker [data-theme="system"]').click();
        expect((await prefs())[0]).toBe('true');
        await page.keyboard.press('Escape');

        await page.evaluate(() => document.getElementById('themeToggle').click()); // phone is light: flips to dark
        await expect(page.locator('body')).toHaveClass(/oled/); // Black was the last dark look chosen
        expect(await checkedTheme(page)).toBe('black');
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('body')).toHaveClass(/oled/);
    });

    test('114. A backup from before keeps its theme; a new backup carries "follow the phone"', async ({page}) => {
        await importBackup(page, {key: 'wird_backup', version: 2, date: '2026-02-20T09:00:00.000Z', settings: {darkMode: 'true'}});
        expect((await stored(page)).followSystemTheme).toBe('false');
        await expect(page.locator('body')).toHaveClass(/dark/);

        await importBackup(page, {key: 'wird_backup', version: 2, date: '2026-02-20T09:00:00.000Z', settings: {darkMode: 'true', followSystemTheme: 'true'}});
        expect((await stored(page)).followSystemTheme).toBe('true');
        await expect(page.locator('body')).not.toHaveClass(/dark/); // the test phone is light
    });

    // Dec 2026: Back from Settings hid the window itself and skipped the close steps, so the
    // page behind stayed locked (body.modal-open) and the adhkar could not be scrolled.
    test('115. Android Back closes Settings like the close button: the adhkar scroll again', async ({page}) => {
        await page.addInitScript(() => {
            const backListeners = [];
            window.__back = () => backListeners.forEach((fn) => fn({canGoBack: false}));
            window.__exited = 0;
            window.Capacitor.Plugins.App = {
                addListener: (event, fn) => { if (event === 'backButton') backListeners.push(fn); return {remove() {}}; },
                exitApp: () => { window.__exited += 1; },
            };
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');

        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await expect(page.locator('#settingsModal')).toBeVisible();
        await expect(page.locator('body')).toHaveClass(/modal-open/);

        await page.evaluate(() => window.__back());
        await expect(page.locator('#settingsModal')).toBeHidden();
        await expect(page.locator('body')).not.toHaveClass(/modal-open/);
        expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe('hidden');
        expect(await page.evaluate(() => window.__exited)).toBe(0); // Back closed Settings, not the app

        // The page really scrolls again.
        await page.mouse.wheel(0, 600);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

        // Settings opens and closes normally afterwards.
        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await expect(page.locator('#settingsModal')).toBeVisible();
        await page.evaluate(() => document.getElementById('settingsCloseBtn').click());
        await expect(page.locator('#settingsModal')).toBeHidden();
    });

    test('116. Each language is a page of its own for a search engine', async ({page, request}) => {
        // The sitemap lists one page per language, and each page names itself as the canonical one.
        const xml = await (await request.get('/sitemap.xml')).text();
        for (const loc of ['', '?lang=ar', '?lang=fr', '?lang=es', '?lang=it', '?lang=id', '?lang=tr'])
            expect(xml).toContain(`<loc>https://wird.open-waqf.org/${loc}</loc>`);

        for (const lang of ['ar', 'fr', 'es', 'it', 'id', 'tr']) {
            await page.goto(`/?lang=${lang}`);
            await page.waitForSelector('.adhkar-card');
            await expect(page.locator('html')).toHaveAttribute('lang', lang);
            await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', `https://wird.open-waqf.org/?lang=${lang}`);
            expect(xml).toContain(`hreflang="${lang}" href="https://wird.open-waqf.org/?lang=${lang}"`);
        }
        // English is the plain address, in the page and in the language links.
        await page.goto('/?lang=en');
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://wird.open-waqf.org/');
        await expect(page.locator('link[hreflang=en]')).toHaveAttribute('href', 'https://wird.open-waqf.org/');
    });

    // ==========================================
    // NAMED QUR'AN TRANSLATIONS (119)
    // ==========================================
    test('119. Qur\'an cards carry a named translation, with its source and version on the card', async ({page}) => {
        const data = await page.evaluate(async () => (await fetch('data.json')).json());
        const quranCards = ['quran-1', 'quran-baqarah', 'quran-2', 'quran-3', 'quran-4', 'sleep-kafirun'];
        const langs = ['en', 'fr', 'it', 'es', 'id', 'tr'];
        for (const item of data) {
            if (!quranCards.includes(item.id)) {
                expect(item.translation_credit, item.id).toBeUndefined();
                continue;
            }
            for (const lang of langs) {
                const text = item.translation[lang];
                const credit = item.translation_credit?.[lang];
                expect(credit?.by, `${item.id} ${lang}`).toBeTruthy();
                expect(credit?.key, `${item.id} ${lang}`).toMatch(/^[a-z]+_[a-z]+$/);
                expect(credit?.version, `${item.id} ${lang}`).toMatch(/^\d+\.\d+\.\d+$/);
                // No footnote mark and no verse number: a card has no place for the notes.
                expect(text, `${item.id} ${lang}`).not.toMatch(/\[\d+\]/);
                expect(text, `${item.id} ${lang}`).not.toMatch(/(^|\n)\s*\d+\./);
            }
        }
        const byId = Object.fromEntries(data.map((x) => [x.id, x]));
        const creditOf = (id) => page.locator('.adhkar-card', {has: page.locator(`[data-id="${id}"]`)}).locator('.translation-credit');
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await expect(creditOf('quran-1')).toHaveText('Translation: Rowwad Translation Center · QuranEnc.com v' + byId['quran-1'].translation_credit.en.version);
        // A hadith card has no such line.
        await expect(creditOf('tawheed-1')).toHaveCount(0);

        await page.goto('/?lang=fr&category=morning');
        await page.waitForSelector('.adhkar-card');
        await expect(creditOf('quran-1')).toHaveText('Traduction : Rachid Maach · QuranEnc.com v' + byId['quran-1'].translation_credit.fr.version);

        // Arabic shows no translation, so no credit line either.
        await page.goto('/?lang=ar&category=morning');
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('.translation-credit')).toHaveCount(0);
    });

    // Dec 2026: a finished category had a thick green ring and stood out more than the open one.
    test('122. A finished category has only a check mark; the open one is the only solid one', async ({page}) => {
        await page.evaluate(async () => {
            const data = await (await fetch('/data.json')).json();
            const ids = data.filter((it) => [].concat(it.category).includes('evening')).map((it) => `evening_${it.id}`);
            const d = new Date();
            d.setHours(d.getHours() - 3);
            sessionStorage.setItem(`_cap_wird_data_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
                JSON.stringify({completedIds: ids, categoriesDone: {}, cardCounts: {}}));
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.locator('#btn-morning').click();
        await expect(page.locator('#btn-evening')).toContainText('✓');
        await expect(page.locator('#btn-evening')).not.toHaveClass(/ring-|bg-emerald/);
        await expect(page.locator('#btn-morning')).toHaveClass(/bg-emerald-700/);
        await expect(page.locator('#category-nav-container .bg-emerald-700')).toHaveCount(1);
    });

    test('123. The main colour is saved, comes back at the next start and goes in the backup', async ({page}) => {
        const colour = () => page.locator('#btn-morning').evaluate((b) => { b.style.transition = 'none'; return getComputedStyle(b).backgroundColor; });
        await page.locator('#btn-morning').click();
        const green = await colour();
        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)');
        await expect(page.locator('[data-accent-choice="green"]')).toHaveAttribute('aria-checked', 'true');
        await page.locator('[data-accent-choice="blue"]').click();
        await expect(page.locator('html')).toHaveAttribute('data-accent', 'blue');
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('html')).toHaveAttribute('data-accent', 'violet');
        await expect(page.locator('[data-accent-choice="violet"]')).toBeFocused();
        expect(await page.evaluate(() => sessionStorage.getItem('_cap_accentColour'))).toBe('violet');
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('html')).toHaveAttribute('data-accent', 'violet');
        await page.locator('#btn-morning').click();
        expect(await colour()).not.toBe(green);
        await importBackup(page, {key: 'wird_backup', version: 2, date: '2026-02-20T09:00:00.000Z', settings: {accentColour: 'copper'}});
        await expect(page.locator('html')).toHaveAttribute('data-accent', 'copper');
        // An unknown value (a newer version, a damaged file) falls back to green.
        await page.evaluate(() => sessionStorage.setItem('_cap_accentColour', 'pink'));
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('html')).not.toHaveAttribute('data-accent', /./);
    });

    // ==========================================
    // ONE BIG CARD (124-128)
    // ==========================================
    const bigCount = (page) => page.locator('#bigCardCount');
    const openBig = async (page, url = '/?lang=en&category=morning') => {
        await page.goto(url);
        await page.waitForSelector('.adhkar-card');
        await page.locator('#bigCardBtn').click();
        await expect(page.locator('#bigCard')).toBeVisible();
    };
    const tapBig = (page) => page.locator('#bigCardTitle').click();

    test('124. One big card: a tap counts, a full count waits for a tap, fast taps never skip', async ({page}) => {
        await openBig(page);
        await expect(page.locator('#bigCardTitle')).toHaveText(/1 \/ \d+/);
        await tapBig(page); // Ayat al-Kursi: once
        await expect(bigCount(page)).toHaveText('1');
        await tapBig(page); // too fast: ignored
        await expect(page.locator('#bigCardTitle')).toHaveText(/· 1 \//);
        await expect(page.locator('#bigCardHint')).toHaveText('Tap for the next dhikr');
        await page.waitForTimeout(900);
        await expect(page.locator('#bigCardTitle')).toHaveText(/· 1 \//); // never by itself
        await tapBig(page);
        await expect(page.locator('#bigCardTitle')).toHaveText(/· 2 \//);
        await expect(bigCount(page)).toHaveText('0');
        await tapBig(page);
        await page.locator('#bigCardPrev').click(); // back: still full, nothing is uncounted
        await expect(bigCount(page)).toHaveText('1');

        // Closed: the list shows the same counts, and they are saved.
        await page.keyboard.press('Escape');
        await expect(page.locator('#bigCard')).toBeHidden();
        await expect(page.locator('.adhkar-card').nth(0)).toHaveClass(/card-done/);
        await expect(page.locator('.adhkar-card').nth(1).locator('.counter')).toHaveText('1');
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('.adhkar-card').nth(1).locator('.counter')).toHaveText('1');
        // It opens again where the user stopped.
        await page.locator('#bigCardBtn').click();
        await expect(page.locator('#bigCardTitle')).toHaveText(/· 2 \//);
        await expect(bigCount(page)).toHaveText('1');
    });

    test('125. One big card goes on by itself when Settings say so', async ({page}) => {
        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)');
        await expect(page.locator('[data-next="tap"]')).toHaveAttribute('aria-checked', 'true');
        await page.locator('[data-next="auto"]').click();
        await expect(page.locator('[data-next="auto"]')).toHaveAttribute('aria-checked', 'true');
        await openBig(page);
        await tapBig(page);
        await expect(page.locator('#bigCardTitle')).toHaveText(/· 2 \//);
        await expect(bigCount(page)).toHaveText('0');
        // Closing during the pause must not bring it back.
        for (let i = 0; i < 3; i++) await tapBig(page);
        await page.locator('#bigCardClose').click();
        await page.waitForTimeout(900);
        await expect(page.locator('#bigCard')).toBeHidden();
    });

    test('126. One big card finishes a category: check mark, streak and end screen; the Sunnah cards are not counted', async ({page}) => {
        const {ids, last} = await page.evaluate(async () => {
            const data = await (await fetch('/data.json')).json();
            const list = data.filter((it) => [].concat(it.category).includes('sleep') && it.type !== 'guidance');
            return {ids: list.map((it) => it.id), last: list[list.length - 1]};
        });
        await page.evaluate(({ids}) => {
            const d = new Date();
            d.setHours(d.getHours() - 3);
            sessionStorage.setItem(`_cap_wird_data_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
                JSON.stringify({completedIds: ids.slice(0, -1).map((id) => `sleep_${id}`), categoriesDone: {}, cardCounts: {}}));
        }, {ids});
        await openBig(page, '/?lang=en&category=sleep');
        await expect(page.locator('#bigCardTitle')).toHaveText(new RegExp(`${ids.length} / ${ids.length}`));
        for (let i = 0; i < last.repeat; i++) await tapBig(page);
        await expect(bigCount(page)).toHaveText(String(last.repeat));
        await page.waitForTimeout(550);
        await tapBig(page);
        await expect(bigCount(page)).toHaveText('✓');
        await page.waitForTimeout(550);
        await page.locator('#bigCardTap').click();
        await expect(page.locator('#bigCard')).toBeHidden();
        await expect(page.locator('#btn-sleep')).toContainText('✓');
        expect(await page.evaluate(() => sessionStorage.getItem('_cap_wird_streak'))).toBe('1');
    });

    test('127. "One big card" in Settings opens it at the start and on each category; a finished or searched list stays a list', async ({page}) => {
        await page.evaluate(() => sessionStorage.setItem('_cap_wird_big_card', 'true'));
        await page.goto('/?lang=en&category=morning');
        await expect(page.locator('#bigCard')).toBeVisible();
        await page.locator('#bigCardClose').click();
        await page.locator('#btn-evening').click();
        await expect(page.locator('#bigCard')).toBeVisible();
        await expect(page.locator('#bigCardTitle')).toHaveText(/^Evening · 1 \//);
        await page.locator('#bigCardClose').click();

        await page.evaluate(async () => {
            const data = await (await fetch('/data.json')).json();
            const ids = data.filter((it) => [].concat(it.category).includes('morning')).map((it) => `morning_${it.id}`);
            const d = new Date();
            d.setHours(d.getHours() - 3);
            sessionStorage.setItem(`_cap_wird_data_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
                JSON.stringify({completedIds: ids, categoriesDone: {}, cardCounts: {}}));
        });
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('#bigCard')).toBeHidden();
        await page.locator('#searchToggleBtn').click();
        await page.locator('#searchInput').fill('bukhari');
        await expect(page.locator('#bigCardBtn')).toBeHidden();
    });

    test('128. One big card: a real finger swipe moves, in the reading direction, and never counts', async ({page}) => {
        // Real touches through the browser: made-up pointer events passed while the swipe was
        // broken on a phone (the browser took the movement for a scroll).
        const cdp = await page.context().newCDPSession(page);
        const swipe = async (dx) => {
            const box = await page.locator('#bigCardArabic').boundingBox();
            const x = box.x + box.width / 2 - dx / 2;
            const y = Math.min(box.y + 40, 400);
            await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
            for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x: x + dx * i / 10, y}]});
            await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
        };
        await openBig(page);
        await swipe(-120);
        await expect(page.locator('#bigCardTitle')).toHaveText(/· 2 \//);
        await swipe(120);
        await expect(page.locator('#bigCardTitle')).toHaveText(/· 1 \//);
        await expect(bigCount(page)).toHaveText('0'); // a swipe is not a count
        await page.keyboard.press('ArrowRight');
        await expect(page.locator('#bigCardTitle')).toHaveText(/· 2 \//);
        await page.keyboard.press('Enter');
        await expect(bigCount(page)).toHaveText('1');

        await openBig(page, '/?lang=ar&category=evening');
        await swipe(120); // Arabic: forward is to the right
        await expect(page.locator('#bigCardTitle')).toHaveText(/· \u20662 \//);
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('#bigCardTitle')).toHaveText(/· \u20663 \//);
        await expect(page.locator('#bigCardTranslation')).toBeHidden();
    });

    test('129. Android Back closes the big card and stays in the app', async ({page}) => {
        await page.addInitScript(() => {
            window.Capacitor.isNativePlatform = () => true;
            window.Capacitor.Plugins.App = {
                addListener: (name, fn) => { if (name === 'backButton') window.__back = fn; },
                exitApp: () => { window.__exited = true; },
            };
        });
        await openBig(page);
        await page.evaluate(() => window.__back({canGoBack: false}));
        await expect(page.locator('#bigCard')).toBeHidden();
        expect(await page.evaluate(() => window.__exited)).toBeUndefined();
        await expect(page.locator('body')).not.toHaveClass(/modal-open/);
    });

    // IslamHouse, Dec 2026: the notes we leave out must be reachable somewhere.
    test('130. Settings link to the Qur\'an translation in use on QuranEnc.com; Arabic has no such row', async ({page}) => {
        for (const [lang, key] of [['en', 'english_rwwad'], ['fr', 'french_rashid'], ['id', 'indonesian_sabiq']]) {
            await page.goto(`/?lang=${lang}`);
            await page.waitForSelector('.adhkar-card');
            await expect(page.locator('#quranEncLink')).toHaveAttribute('href', `https://quranenc.com/${lang}/browse/${key}`);
            await expect(page.locator('#quranEncLink')).not.toHaveClass(/hidden/);
        }
        await page.goto('/?lang=ar');
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('#quranEncLink')).toHaveClass(/hidden/);
    });

    test('131. HadeethEnc texts: Indonesian and Turkish only, each with its link, in the list and the big card', async ({page}) => {
        const data = await page.evaluate(async () => (await fetch('data.json')).json());
        const from = data.filter((x) => x.hadeethenc);
        expect(from.length).toBeGreaterThan(0);
        for (const item of from) {
            for (const [lang, id] of Object.entries(item.hadeethenc)) {
                expect(['id', 'tr']).toContain(lang);
                expect(Number.isInteger(id)).toBe(true);
                expect(item.translation[lang].length, `${item.id} ${lang}`).toBeGreaterThan(8);
            }
        }
        // A text without its link must never slip in.
        for (const item of data) for (const lang of ['id', 'tr']) {
            if (item.translation?.[lang]) expect(!!(item.hadeethenc?.[lang] || item.translation_credit?.[lang]), `${item.id} ${lang}`).toBe(true);
        }

        const card = page.locator('.adhkar-card', {has: page.locator('[data-id="tawheed-1"]')});
        await page.goto('/?lang=id&category=morning');
        await page.waitForSelector('.adhkar-card');
        await expect(card.locator('.translation-link')).toHaveAttribute('href', 'https://hadeethenc.com/id/browse/hadith/5503');
        await expect(card.locator('.translation-text')).toContainText('Engkau adalah Tuhanku');
        await page.goto('/?lang=en&category=morning'); // the English text is not theirs
        await page.waitForSelector('.adhkar-card');
        await expect(card.locator('.translation-link')).toHaveCount(0);
        await expect(page.locator('.translation-link[href*="hadeethenc.com"]')).toHaveCount(0);

        await openBig(page, '/?lang=id&category=morning');
        for (let i = 0; i < 40 && !(await page.locator('#bigCardArabic').innerText()).startsWith('اللَّهُمَّ أَنْتَ رَبِّي'); i++) await page.locator('#bigCardNext').click();
        await expect(page.locator('#bigCardTranslationLink')).toHaveAttribute('href', 'https://hadeethenc.com/id/browse/hadith/5503');
    });

    test('132. Switching "One big card" on shows it at once, on the open list', async ({page}) => {
        await page.locator('#btn-evening').click();
        await page.evaluate(() => document.getElementById('settingsBtn').click());
        await page.waitForSelector('#settingsModal:not(.hidden)');
        await page.locator('label:has(#bigCardToggle)').click();
        await expect(page.locator('#bigCard')).toBeVisible();
        await expect(page.locator('#bigCardTitle')).toHaveText(/^Evening/);
        await page.locator('#bigCardClose').click();
        await expect(page.locator('#settingsModal')).toBeHidden();
        await expect(page.locator('body')).not.toHaveClass(/modal-open/);
        await page.locator('#btn-evening').click(); // the same category opens it again
        await expect(page.locator('#bigCard')).toBeVisible();
    });

    test('133. In Arabic a shared dhikr is Arabic only; in French it has its translation', async ({page}) => {
        await asAndroidAppWithShare(page);
        for (const lang of ['ar', 'fr']) {
            await page.goto(`/?lang=${lang}&category=morning`);
            await page.waitForSelector('.adhkar-card');
            await page.locator('.adhkar-card .btn-share').nth(1).click();
            await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
            const text = (await page.evaluate(() => window.__shared[0].text)).replace(/https?:\S+/g, '');
            if (lang === 'ar') expect(text).not.toMatch(/[A-Za-z]/);
            else expect(text).toMatch(/Dis :/);
        }
    });

    test('134. In the Android app a backup opens the "save" window; going back is not an error', async ({page}) => {
        await page.addInitScript(() => {
            window.Capacitor.isNativePlatform = () => true;
            window.__saves = [];
            window.__answer = {saved: true};
            window.Capacitor.Plugins.SaveFile = {save: async (o) => { window.__saves.push(o); if (window.__answer === 'fail') throw new Error('x'); return window.__answer; }};
            window.Capacitor.Plugins.Share = {share: async () => { window.__sheet = true; }};
        });
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        const save = () => page.evaluate(() => document.getElementById('exportBtn').click());
        await save();
        await expect(page.locator('#toast-container .toast.success')).toHaveCount(1);
        const file = await page.evaluate(() => window.__saves[0]);
        expect(file.name).toMatch(/^wird-backup-\d{4}-\d\d-\d\d\.json$/);
        expect(JSON.parse(file.data).version).toBe(2);
        await page.waitForTimeout(2600);
        await page.evaluate(() => { window.__answer = {saved: false}; });
        await save();
        await page.waitForTimeout(200);
        expect(await page.locator('#toast-container .toast').count()).toBe(0);
        await page.evaluate(() => { window.__answer = 'fail'; });
        await save();
        await expect(page.locator('#toast-container .toast.error')).toHaveCount(1);
        expect(await page.evaluate(() => window.__sheet)).toBeUndefined();
    });

    // Dec 2026: an import brought back the reminder times but left the reminders off.
    test('135. Importing a backup with reminders on turns them on, and asks once if notifications are not allowed', async ({page}) => {
        const get = (key) => page.evaluate((k) => sessionStorage.getItem('_cap_' + k), key);
        const off = () => page.evaluate(() => sessionStorage.setItem('_cap_wird_reminders_enabled', 'false'));
        const backup = {key: 'wird_backup', version: 2, date: '2026-02-20T09:00:00.000Z', settings: {wird_reminder_morning_time: '06:30'}};

        await remindersOnWithPermission(page, 'granted');
        await off();
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await importBackup(page, backup); // reminders were off in this one: they stay off
        await expect(page.locator('#remindersToggle')).not.toBeChecked();
        expect(await page.evaluate(() => window.__scheduled.length)).toBe(0);

        await importBackup(page, {...backup, reminders: true});
        await expect(page.locator('#remindersToggle')).toBeChecked();
        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(59);
        await expect(page.locator('#timeMorning')).toHaveValue('06:30');
        expect(await get('wird_reminders_enabled')).toBe('true');

        await remindersOnWithPermission(page, 'denied');
        await off();
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await importBackup(page, {...backup, reminders: true});
        await expect.poll(() => page.evaluate(() => window.__permissionAsked)).toBe(1);
        await expect(page.locator('#remindersToggle')).not.toBeChecked();
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await page.waitForTimeout(300);
        expect(await page.evaluate(() => window.__permissionAsked)).toBe(0); // not asked again
    });

    // Dec 2026: the Full screen button stood between the words "Kids Mode" and their toggle.
    test('136. The Kids Mode toggle is next to its words, and the row fits on one line on small phones', async ({page}) => {
        test.setTimeout(60000);
        for (const lang of ['en', 'ar', 'fr', 'it', 'es', 'id', 'tr']) {
            await page.evaluate((l) => sessionStorage.setItem('_cap_userLang', l), lang);
            await page.reload();
            await page.waitForSelector('.adhkar-card');
            await expect(page.locator('html')).toHaveAttribute('lang', lang);
            for (const width of [320, 360, 393]) {
                await page.setViewportSize({width, height: 700});
                const row = await page.evaluate(() => {
                    const box = (e) => e.getBoundingClientRect();
                    const btn = document.getElementById('bigCardBtn');
                    const knob = box(document.getElementById('kidsToggle').nextElementSibling);
                    const words = box(document.querySelector('[data-i18n="kids_mode"]'));
                    const full = box(btn);
                    const gap = (a, b) => Math.max(a.left - b.right, b.left - a.right);
                    const line = box(btn.parentElement);
                    return {
                        toggleToWords: gap(knob, words), wordsToButton: gap(words, full), height: line.height,
                        inside: Math.min(knob.left, full.left) >= 0 && Math.max(knob.right, full.right) <= innerWidth,
                        name: btn.innerText.trim().length,
                    };
                });
                const where = `${lang} ${width}`;
                expect(row.toggleToWords, where).toBeGreaterThanOrEqual(0);
                expect(row.toggleToWords, where).toBeLessThanOrEqual(12);
                expect(row.wordsToButton, where).toBeGreaterThanOrEqual(12);
                expect(row.height, where).toBeLessThan(36);
                expect(row.inside, where).toBe(true);
                expect(row.name, where).toBeGreaterThan(2); // the words stay for screen readers
            }
        }
        await page.locator('[data-i18n="kids_mode"]').click();
        await expect(page.locator('#kidsToggle')).toBeChecked();
    });

    // Dec 2026: the link carried no language and opened the list of the hour, often without the shared dhikr.
    test('137. A shared link opens in the sender\'s language, on the list with that dhikr, and keeps the reader\'s own language', async ({page}) => {
        const lang = () => page.evaluate(() => sessionStorage.getItem('_cap_userLang'));
        await asAndroidAppWithShare(page);
        for (const l of ['ar', 'fr', 'en']) {
            await page.goto(`/?lang=${l}&category=sleep`);
            await page.waitForSelector('.adhkar-card');
            await page.locator('[data-id="sleep-0"]').first().locator('xpath=ancestor::*[contains(@class,"adhkar-card")]').locator('.btn-share').click();
            await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
            expect((await page.evaluate(() => window.__shared[0].text)).split('\n').pop()).toBe(`https://wird.open-waqf.org/?adhkar=sleep-0&lang=${l}`);
        }
        for (const [id, cat] of [['shukr-morning', 'morning'], ['shukr-evening', 'evening'], ['sleep-0', 'sleep'], ['waking-1', 'waking']]) {
            await page.evaluate(() => sessionStorage.setItem('_cap_userLang', 'fr'));
            await page.goto(`/?adhkar=${id}&lang=ar`);
            await page.waitForSelector('.adhkar-card');
            await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
            await expect(page.locator(`#btn-${cat}`)).toHaveClass(/bg-emerald-700/);
            await expect(page.locator(`.adhkar-card:has([data-id="${id}"])`)).toBeInViewport();
            expect(await lang(), id).toBe('fr');
        }
        await page.goto('/?adhkar=shukr-evening'); // a link sent by an older version
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
        await expect(page.locator('.adhkar-card:has([data-id="shukr-evening"])')).toBeInViewport();
        await page.goto('/?adhkar=no-such-card&lang=ar'); // unknown: the usual list, no crash
        await page.waitForSelector('.adhkar-card');
    });

    test('138. IslamHouse texts carry the book or translator and a link, on the card, in the big card and when shared', async ({page}) => {
        const data = await page.evaluate(async () => (await fetch('data.json')).json());
        for (const item of data.filter((x) => x.islamhouse)) for (const [lang, source] of Object.entries(item.islamhouse)) {
            expect(item.translation[lang], `${item.id} ${lang}`).toBeTruthy();
            expect(source.by, `${item.id} ${lang}`).toBeTruthy();
            expect(source.url, `${item.id} ${lang}`).toMatch(/^https:\/\/([a-z0-9]+\.)?islamhouse\.com\//);
        }
        await asAndroidAppWithShare(page);
        for (const [lang, by] of [['es', 'Muhammad Isa García'], ['it', 'La fortezza del Musulmano'], ['en', 'Hisn Al-Muslim'], ['fr', 'La Citadelle du Musulman']]) {
            await page.goto(`/?lang=${lang}&category=morning`);
            await page.waitForSelector('.adhkar-card');
            const card = page.locator('.adhkar-card:has([data-id="shukr-morning"])');
            await expect(card.locator('.translation-link')).toHaveText(`${by} · IslamHouse.com`);
            const url = data.find((x) => x.id === 'shukr-morning').islamhouse[lang].url;
            await expect(card.locator('.translation-link')).toHaveAttribute('href', url);
            await card.locator('.btn-share').click();
            await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
            expect(await page.evaluate(() => window.__shared[0].text)).toContain(`${by} · IslamHouse.com: ${url}`);
        }
        await page.goto('/?lang=it&category=evening'); // the Italian evening text is not theirs
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('.translation-link')).toHaveCount(0);
        await openBig(page, '/?lang=es&category=morning');
        for (let i = 0; i < 40 && !(await page.locator('#bigCardArabic').innerText()).startsWith('اللَّهُمَّ مَا أَصْبَحَ'); i++) await page.locator('#bigCardNext').click();
        await expect(page.locator('#bigCardTranslationLink')).toHaveText('Muhammad Isa García · IslamHouse.com');
    });

    // Dec 2026 check: on the website no count ever vibrated (the plugin was returned from an async function).
    test('139. On the website a count makes the phone vibrate', async ({page}) => {
        await page.addInitScript(() => {
            window.__vibrated = [];
            navigator.vibrate = (ms) => { window.__vibrated.push(ms); return true; };
        });
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await page.locator('.adhkar-card .counter-display').nth(1).click();
        await expect.poll(() => page.evaluate(() => window.__vibrated.length)).toBeGreaterThan(0);
    });

    test('140. "One big card" switched on during a search or on an empty list waits for the next list', async ({page}) => {
        const switchOn = async () => {
            await page.evaluate(() => document.getElementById('settingsBtn').click());
            await page.waitForSelector('#settingsModal:not(.hidden)');
            await page.evaluate(() => document.getElementById('bigCardToggle').click());
            await page.waitForTimeout(300);
            await expect(page.locator('#bigCard')).toBeHidden();
            await expect(page.locator('#settingsModal')).toBeVisible();
            expect(await page.evaluate(() => sessionStorage.getItem('_cap_wird_big_card'))).toBe('true');
            await page.evaluate(() => document.getElementById('bigCardToggle').click()); // off again
        };
        await page.goto('/?lang=en&category=favorites'); // no favourites yet
        await page.waitForSelector('#btn-favorites');
        await switchOn();
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await page.locator('#searchToggleBtn').click();
        await page.locator('#searchInput').fill('allah');
        await page.waitForTimeout(400);
        await switchOn();
    });

    test('141. The translation source link hides with the translation; Telegram gets the link once; a damaged font size is ignored', async ({page}) => {
        await page.goto('/?lang=es&category=morning');
        await page.waitForSelector('.adhkar-card');
        const card = page.locator('.adhkar-card:has([data-id="shukr-morning"])');
        await expect(card.locator('.translation-link')).toBeVisible();
        await card.locator('.toggle-btn').click();
        await expect(card.locator('.translation-link')).toBeHidden();
        await card.locator('.toggle-btn').click();
        await expect(card.locator('.translation-link')).toBeVisible();
        await page.evaluate(() => sessionStorage.setItem('_cap_showDetails', 'false'));
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect(card.locator('.translation-link')).toBeHidden();

        await page.evaluate(() => { navigator.share = undefined; });
        await card.locator('.btn-share').click();
        const telegram = await page.locator('.share-menu a[href^="https://t.me/"]').getAttribute('href');
        expect(decodeURIComponent(telegram).split('adhkar=shukr-morning').length - 1).toBe(1);
        const whatsapp = await page.locator('.share-menu a[href^="https://wa.me/"]').getAttribute('href');
        expect(decodeURIComponent(whatsapp)).toContain('?adhkar=shukr-morning&lang=es');

        for (const [saved, shown] of [['abc', '1'], ['9', '1'], ['1.3', '1.3']]) {
            await page.evaluate((v) => sessionStorage.setItem('_cap_fontScale', v), saved);
            await page.reload();
            await page.waitForSelector('.adhkar-card');
            expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--arabic-scale'))).toBe(shown);
        }
    });

    // Dec 2026: the hide timer of the old close hid the window opened after it, and the page stayed locked.
    test('143. Settings opened again right after closing stay open, and the page scrolls after the last close', async ({page}) => {
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        await page.evaluate(async () => {
            document.getElementById('settingsBtn').click();
            await new Promise((r) => setTimeout(r, 50));
            document.getElementById('settingsCloseBtn').click();
            await new Promise((r) => setTimeout(r, 100));
            document.getElementById('settingsBtn').click();
        });
        await page.waitForTimeout(500);
        await expect(page.locator('#settingsModal')).toBeVisible();
        await page.locator('#settingsCloseBtn').click();
        await expect(page.locator('#settingsModal')).toBeHidden();
        await expect(page.locator('body')).not.toHaveClass(/modal-open/);
    });

    test('144. The end screen of the big card closes by itself, and never closes a card opened after it', async ({page}) => {
        const finishEvening = async () => {
            await page.evaluate(async () => {
                const data = await (await fetch('/data.json')).json();
                const ids = data.filter((it) => [].concat(it.category).includes('evening') && it.type !== 'guidance')
                    .sort((a, b) => b.repeat - a.repeat).map((it) => it.id); // the one left needs one tap
                const d = new Date();
                d.setHours(d.getHours() - 3);
                sessionStorage.setItem(`_cap_wird_data_${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
                    JSON.stringify({completedIds: ids.slice(0, -1).map((id) => `evening_${id}`), categoriesDone: {}, cardCounts: {}}));
            });
            await openBig(page, '/?lang=en&category=evening');
            await tapBig(page);
            await page.waitForTimeout(550);
            await tapBig(page);
            await expect(bigCount(page)).toHaveText('✓');
        };
        await finishEvening();
        await expect(page.locator('#bigCard')).toBeHidden({timeout: 3000});
        await expect(page.locator('body')).not.toHaveClass(/modal-open/);

        await finishEvening();
        await page.locator('#bigCardClose').click();
        await page.locator('#btn-morning').click();
        await page.locator('#bigCardBtn').click();
        await page.waitForTimeout(2300);
        await expect(page.locator('#bigCard')).toBeVisible();
    });

    // ==========================================
    // KIDS MODE: SWITCHING, REMINDERS, BIG CARD (145-150)
    // ==========================================
    const DAY_KEY = '_cap_wird_data_2026-2-24';
    const savedDay = (page) => page.evaluate((k) => JSON.parse(sessionStorage.getItem(k) || '{}'), DAY_KEY);
    // Every kids card of these lists is read; the rest of each list is not.
    const kidsCardsRead = async (page, categories, extra = {}) => {
        await page.evaluate(async ([key, cats, more]) => {
            const data = await (await fetch('/data.json')).json();
            const completedIds = cats.flatMap((c) => data
                .filter((it) => it.is_kids && [].concat(it.category).includes(c)).map((it) => `${c}_${it.id}`));
            sessionStorage.setItem(key, JSON.stringify({completedIds, cardCounts: {},
                categoriesDone: Object.fromEntries(cats.map((c) => [c, true]))}));
            sessionStorage.setItem('_cap_isKidsMode', 'true');
            for (const [k, v] of Object.entries(more)) sessionStorage.setItem(`_cap_${k}`, v);
        }, [DAY_KEY, categories, extra]);
    };
    const switchKids = (page) => page.evaluate(() => document.getElementById('kidsToggle').click());

    test('145. A list finished in Kids Mode is not finished for the full list: the check mark goes, and today\'s reminder comes back', async ({page}) => {
        await mockNotifications(page);
        await kidsCardsRead(page, ['evening'], {wird_reminders_enabled: 'true'});
        await page.goto('/?lang=en&category=evening');
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('#btn-evening')).toContainText('✓');
        const evening = () => page.evaluate(() => window.__pending.filter((n) => n.id >= 2000 && n.id < 3000).length);
        await expect.poll(evening).toBe(29); // done today: skipped

        await switchKids(page);
        await expect(page.locator('#btn-evening')).not.toContainText('✓');
        await expect.poll(evening).toBe(30);
        const day = await savedDay(page);
        expect(day.categoriesDone.evening).toBeUndefined();
        expect(day.completedIds).toHaveLength(9); // what was read stays read

        await switchKids(page);
        await expect(page.locator('#btn-evening')).toContainText('✓');
        await expect.poll(evening).toBe(29);
    });

    test('146. Reset in Kids Mode clears the cards on screen and keeps the counts of the hidden ones', async ({page}) => {
        await page.evaluate((key) => {
            sessionStorage.setItem('_cap_isKidsMode', 'true');
            sessionStorage.setItem(key, JSON.stringify({completedIds: ['waking_waking-1', 'waking_waking-2'],
                categoriesDone: {waking: true}, cardCounts: {'waking_waking-1': 1, 'waking_waking-2': 1}}));
        }, DAY_KEY);
        await page.goto('/?lang=en&category=waking');
        await page.waitForSelector('.adhkar-card');
        await page.evaluate(() => document.getElementById('resetFabBtn').click());
        await page.waitForSelector('.dialog-btn.ok');
        await page.evaluate(() => document.querySelector('.dialog-btn.ok').click());
        await expect(page.locator('.adhkar-card').first().locator('.counter')).toHaveText('0');
        expect(await savedDay(page)).toEqual({completedIds: ['waking_waking-2'], categoriesDone: {}, cardCounts: {'waking_waking-2': 1}});
    });

    test('147. A shared link that turns Kids Mode off also takes back the lists finished in Kids Mode', async ({page}) => {
        await kidsCardsRead(page, ['waking', 'morning', 'evening', 'sleep']);
        await page.goto('/?adhkar=sleep-3&lang=en');
        await page.waitForSelector('.adhkar-card');
        await expect(page.locator('#kidsToggle')).not.toBeChecked();
        await expect.poll(async () => (await savedDay(page)).categoriesDone).toEqual({});
        await expect(page.locator('nav').first()).not.toHaveClass(/nav-reward-all-done/);
    });

    test('148. Finishing a list books no reminder when reminders are off', async ({page}) => {
        await mockNotifications(page);
        await kidsCardsRead(page, ['evening'], {wird_reminders_enabled: 'false'});
        await page.evaluate((key) => { // read, but not marked finished yet: opening the list does it
            const day = JSON.parse(sessionStorage.getItem(key));
            sessionStorage.setItem(key, JSON.stringify({...day, categoriesDone: {}}));
        }, DAY_KEY);
        await page.goto('/?lang=en&category=evening');
        await page.waitForSelector('.adhkar-card');
        await expect.poll(async () => (await savedDay(page)).categoriesDone.evening).toBe(true);
        await page.waitForTimeout(300);
        expect(await page.evaluate(() => window.__scheduled.length)).toBe(0);
    });

    test('149. Big card in Kids Mode: one star per dhikr, gold when that dhikr is done; a long list and the normal mode keep the bar', async ({page}) => {
        const stars = page.locator('#bigCardStars svg');
        const gold = () => stars.evaluateAll((els) => els.flatMap((e, i) => (e.classList.contains('is-on') ? [i] : [])));
        await page.evaluate(() => sessionStorage.setItem('_cap_isKidsMode', 'true'));
        await openBig(page, '/?lang=en&category=evening');
        await expect(stars).toHaveCount(9);
        await expect(page.locator('.big-card-progress')).toBeHidden();
        expect(await gold()).toEqual([]);
        await page.locator('#bigCardNext').click(); // skip the first: the gold star is the second one
        for (let i = 0; i < 3; i++) await tapBig(page);
        await expect.poll(gold).toEqual([1]);
        await page.locator('#bigCardClose').click();

        await switchKids(page);
        await page.locator('#bigCardBtn').click();
        await expect(page.locator('#bigCardStars')).toBeHidden();
        await expect(page.locator('.big-card-progress')).toBeVisible();

        await page.evaluate(async () => { // 11 favorites
            const data = await (await fetch('/data.json')).json();
            sessionStorage.setItem('_cap_isKidsMode', 'true');
            sessionStorage.setItem('_cap_wird_favorites', JSON.stringify(data.filter((it) => it.type !== 'guidance').slice(0, 11).map((it) => it.id)));
        });
        await openBig(page, '/?lang=en&category=favorites');
        await expect(page.locator('#bigCardStars')).toBeHidden();
        await expect(page.locator('.big-card-progress')).toBeVisible();
    });

    test('150. After the last count of the list the end screen comes without another tap', async ({page}) => {
        await page.evaluate(() => sessionStorage.setItem('_cap_isKidsMode', 'true'));
        await openBig(page, '/?lang=en&category=waking'); // Kids Mode: one card, once
        await tapBig(page);
        await expect(bigCount(page)).toHaveText('1');
        await expect(page.locator('#bigCardHint')).toHaveText('✓');
        await expect(page.locator('#bigCard')).toHaveClass(/is-ended/, {timeout: 1500});
        await expect(page.locator('#bigCard')).toBeHidden({timeout: 3000});
    });

    // Dec 2026: the reminder came while the user was in the middle of the list, and stayed on
    // the phone after the list was finished. Test clock: 10:00.
    const remindersInAnHour = async (page, time, saved = {}) => {
        await mockNotifications(page);
        await page.addInitScript(() => {
            window.__shown = [{id: 1000}, {id: 2003}];
            const LN = window.Capacitor.Plugins.LocalNotifications;
            LN.getDeliveredNotifications = async () => ({notifications: window.__shown.slice()});
            LN.removeDeliveredNotifications = async ({notifications}) => {
                const ids = notifications.map((n) => n.id);
                window.__shown = window.__shown.filter((n) => !ids.includes(n.id));
            };
        });
        await page.evaluate(({time, saved}) => {
            sessionStorage.setItem('_cap_wird_reminders_enabled', 'true');
            sessionStorage.setItem('_cap_wird_reminder_evening_time', time);
            for (const [k, v] of Object.entries(saved)) sessionStorage.setItem('_cap_' + k, v);
        }, {time, saved});
        await page.goto('/?lang=en&category=evening');
        await page.waitForSelector('.adhkar-card');
        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(59);
    };
    // The last booking of today's evening reminder, as HH:MM.
    const eveningToday = (page) => page.evaluate(() => {
        const at = window.__scheduled.filter((n) => n.id === 2000).at(-1).schedule.at;
        return new Date(at).toTimeString().slice(0, 5);
    });

    test('151. Starting a list moves its reminder one hour away, also after the app is opened again', async ({page}) => {
        await remindersInAnHour(page, '10:05');
        expect(await eveningToday(page)).toBe('10:05');
        const count = page.locator('.adhkar-card .counter').first();
        await page.locator('.adhkar-card').first().click();
        await expect(count).toHaveText('1');
        await expect.poll(() => eveningToday(page)).toBe('11:00');
        await page.evaluate(() => window.__resume());
        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(119); // 59 + 1 moved + 59
        expect(await eveningToday(page)).toBe('11:00');
    });

    test('152. A reminder that is still far away stays at its time when a list is started', async ({page}) => {
        await remindersInAnHour(page, '17:00');
        await page.locator('.adhkar-card').first().click();
        await expect(page.locator('.adhkar-card .counter').first()).toHaveText('1');
        await page.evaluate(() => window.__resume());
        await expect.poll(() => page.evaluate(() => window.__scheduled.length)).toBe(118);
        expect(await eveningToday(page)).toBe('17:00');
    });

    test('153. A finished list takes its reminder off the phone and leaves the other one', async ({page}) => {
        const done = JSON.stringify({completedIds: [], categoriesDone: {evening: true}, cardCounts: {}});
        await remindersInAnHour(page, '10:05');
        expect(await page.evaluate(() => window.__shown.map((n) => n.id))).toEqual([1000, 2003]);
        await page.evaluate((done) => window.Capacitor.Plugins.Preferences.set({key: 'wird_data_2026-2-24', value: done}), done);
        await page.reload();
        await page.waitForSelector('.adhkar-card');
        await expect.poll(() => page.evaluate(() => window.__shown.map((n) => n.id))).toEqual([1000]);
    });

    // Dec 2026: the text of the big card showed in the phone's font first, then got smaller.
    test('154. The Arabic text never shows in another font while its own is loading', async ({page}) => {
        const order = [];
        page.on('request', (r) => order.push(new URL(r.url()).pathname));
        await page.goto('/?lang=en');
        await page.waitForSelector('.adhkar-card');
        const font = order.findIndex((u) => u.endsWith('arabic_latin-regular.woff2'));
        expect(font).toBeGreaterThan(-1);
        expect(font).toBeLessThan(order.indexOf('/data.json')); // asked for before any text exists
        expect(order.filter((u) => u.endsWith('arabic_latin-regular.woff2'))).toHaveLength(1); // not loaded twice
        const display = await page.evaluate(() => [...document.fonts].filter((f) => /Amiri/.test(f.family)).map((f) => f.display));
        expect(display).toEqual(['block', 'block']);
    });

    // Dec 2026: with the finger on the counter and vibration off, nothing showed that a tap counted.
    test('155. Big card: every count shows a wave at the finger and fills the counter; less motion keeps the fill', async ({page}) => {
        const filled = () => page.evaluate(() => {
            const fill = document.getElementById('bigCardFill');
            return Math.round(parseFloat(fill.style.width));
        });
        await openBig(page, '/?lang=en&category=morning');
        await page.locator('#bigCardNext').click(); // the second one counts to 3
        expect(await filled()).toBe(0);
        await page.evaluate(() => {
            window.__waves = [];
            new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => {
                if (n.classList?.contains('big-card-wave')) window.__waves.push([parseFloat(n.style.left), parseFloat(n.style.top)]);
            }))).observe(document.getElementById('bigCard'), {childList: true});
        });
        await page.mouse.click(120, 300);
        await expect(bigCount(page)).toHaveText('1');
        expect(await filled()).toBe(33);
        expect(await page.evaluate(() => window.__waves)).toEqual([[120, 300]]);
        await expect(page.locator('.big-card-wave')).toHaveCount(0); // gone by itself
        await page.locator('#bigCardNext').click();
        await page.locator('#bigCardPrev').click();
        expect(await page.evaluate(() => window.__waves.length)).toBe(1); // moving is not counting

        await page.emulateMedia({reducedMotion: 'reduce'});
        await page.mouse.click(120, 300);
        await expect(bigCount(page)).toHaveText('2');
        expect(await filled()).toBe(67);
        expect(await page.evaluate(() => window.__waves.length)).toBe(1);
    });

    // Dec 2026: a dhikr of two lines stayed small in an empty card.
    test('156. Big card: a short text grows a little, a long one keeps its size, and Settings always counts', async ({page}) => {
        const sizes = {};
        for (const [width, height] of [[320, 568], [412, 892]]) {
            await page.setViewportSize({width, height});
            for (const scale of [0.8, 1, 1.5]) {
                await page.evaluate((v) => sessionStorage.setItem('_cap_fontScale', String(v)), scale);
                await openBig(page, '/?lang=ar&category=morning');
                const total = Number((await page.locator('#bigCardTitle').innerText()).match(/\d+/g)[1]);
                for (let i = 0; i < total; i++) {
                    const it = await page.evaluate(() => {
                        const body = document.getElementById('bigCardBody');
                        const pad = parseFloat(getComputedStyle(body).paddingTop) * 2;
                        return {
                            px: parseFloat(getComputedStyle(document.getElementById('bigCardArabic')).fontSize),
                            share: document.getElementById('bigCardContent').offsetHeight / (body.clientHeight - pad),
                            text: document.getElementById('bigCardArabic').textContent,
                        };
                    });
                    const base = 30 * scale;
                    expect(it.px).toBeGreaterThanOrEqual(base);
                    expect(it.px).toBeLessThanOrEqual(base * 1.35 + 0.1);
                    if (it.px > base) expect(it.share).toBeLessThanOrEqual(0.705);
                    if (it.text.length < 30) sizes[`${width} ${scale}`] = it.px;
                    if (i < total - 1) await page.locator('#bigCardNext').click();
                }
            }
        }
        expect(sizes['320 1']).toBeGreaterThan(30);
        expect(sizes['412 1']).toBeGreaterThan(38);
        for (const w of [320, 412]) {
            expect(sizes[`${w} 0.8`]).toBeLessThan(sizes[`${w} 1`]);
            expect(sizes[`${w} 1`]).toBeLessThan(sizes[`${w} 1.5`]);
        }
    });

    // Jan 2027: the Sunnah cards have no counter, so full screen never showed them.
    test('157. Big card: the end screen shows the Sunnah cards, only their text scrolls, only the bar closes it', async ({page}) => {
        await page.setViewportSize({width: 360, height: 640});
        for (const lang of ['en', 'ar']) {
            await page.goto(`/?lang=${lang}&category=sleep`);
            await page.waitForSelector('.adhkar-card');
            await page.evaluate(async () => { // everything in Sleep is done, except the last dhikr
                const data = await (await fetch('data.json')).json();
                const ids = data.filter((x) => x.category.includes('sleep') && x.type !== 'guidance');
                const state = {completedIds: [], categoriesDone: {}, cardCounts: {}};
                ids.slice(0, -1).forEach((x) => {
                    state.completedIds.push(`sleep_${x.id}`);
                    state.cardCounts[`sleep_${x.id}`] = x.repeat;
                });
                sessionStorage.setItem('_cap_wird_data_2026-2-24', JSON.stringify(state));
                sessionStorage.setItem('_cap_fontScale', '1.5');
            });
            await openBig(page, `/?lang=${lang}&category=sleep`);
            await tapBig(page);
            await page.waitForTimeout(600);
            if (!await page.locator('#bigCard.is-ended').count()) await tapBig(page);
            await expect(page.locator('#bigCard')).toHaveClass(/has-sunnah/);
            await expect(page.locator('#bigCardSunnah section')).toHaveCount(2); // not the bad dream card
            await expect(page.locator('#bigCardSunnah a')).toHaveCount(4);
            await expect(page.locator('#bigCardSunnah a').first()).toHaveAttribute('href', 'https://quran.com/32');

            const places = () => page.evaluate(() => ({
                top: document.getElementById('bigCardTitle').getBoundingClientRect().top,
                bar: document.getElementById('bigCardTap').getBoundingClientRect().top,
                barEnd: document.getElementById('bigCardTap').getBoundingClientRect().bottom,
                page: window.scrollY,
                card: document.getElementById('bigCard').scrollTop,
            }));
            const before = await places();
            expect(before.barEnd).toBeLessThanOrEqual(640);
            await page.mouse.move(180, 300);
            await page.mouse.wheel(0, 3000);
            const body = page.locator('#bigCardBody');
            await expect.poll(() => body.evaluate((n) => n.scrollTop)).toBeGreaterThan(50);
            await page.mouse.wheel(0, 3000); // already at the end: the page behind must not move
            await page.waitForTimeout(200);
            expect(await places()).toEqual(before);
            const last = await page.locator('#bigCardSunnah a').last().boundingBox();
            expect(last.y + last.height).toBeLessThanOrEqual(before.bar); // the last button can be reached
            expect(await body.evaluate((n) => n.scrollWidth - n.clientWidth)).toBe(0);

            await page.waitForTimeout(2200); // it does not close by itself
            await page.locator('#bigCardSunnah .big-card-arabic').last().click();
            await expect(page.locator('#bigCard')).toBeVisible();
            await page.locator('#bigCardTap').click();
            await expect(page.locator('#bigCard')).toBeHidden();
        }
    });

    // Jan 2027: found with the phone's text size set larger.
    test('159. Large text: a long translation is never cut in the list', async ({page}) => {
        await page.setViewportSize({width: 360, height: 640});
        for (const category of ['morning', 'evening', 'sleep']) {
            await page.goto(`/?lang=fr&category=${category}`);
            await page.waitForSelector('.details-content.open');
            await page.addStyleTag({content: '.details-content * { font-size: 30px !important; line-height: 1.6 !important; }'});
            const cut = await page.locator('.details-content.open').evaluateAll((all) => all.filter((n) => n.scrollHeight > n.clientHeight + 1).length);
            expect(cut, category).toBe(0);
        }
    });

    test('160. Large text: the big card does not apply the phone\'s zoom twice', async ({page}) => {
        // Android's WebView reports sizes with the phone's text zoom already in them.
        await page.addInitScript(() => {
            const real = window.getComputedStyle.bind(window);
            window.getComputedStyle = (...args) => new Proxy(real(...args), {
                get(style, key) {
                    if (key === 'fontSize') return `${parseFloat(style.fontSize) * 2}px`;
                    const value = style[key];
                    return typeof value === 'function' ? value.bind(style) : value;
                },
            });
            window.__realSize = (n) => parseFloat(real(n).fontSize);
        });
        await page.setViewportSize({width: 412, height: 892});
        await openBig(page, '/?lang=ar&category=morning');
        const total = Number((await page.locator('#bigCardTitle').innerText()).match(/\d+/g)[1]);
        for (let i = 0; i < total; i++) {
            const px = await page.evaluate(() => window.__realSize(document.getElementById('bigCardArabic')));
            expect(px).toBeLessThanOrEqual(30 * 1.35 + 0.1);
            if (i < total - 1) await page.locator('#bigCardNext').click();
        }
    });

    test('161. Phone held sideways: the whole tasbeeh text shows, nothing overlaps, the big card keeps room for the text', async ({page}) => {
        const box = (sel) => page.locator(sel).boundingBox();
        const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        for (const [width, height] of [[915, 412], [640, 360], [412, 400]]) {
            await page.setViewportSize({width, height});
            for (const lang of ['en', 'ar']) {
                await page.goto(`/?lang=${lang}&category=morning`);
                await page.waitForSelector('.btn-focus');
                await page.evaluate(() => { // the longest text that has a tasbeeh button
                    const size = (b) => b.closest('.adhkar-card').querySelector('.arabic-text').textContent.length;
                    [...document.querySelectorAll('.btn-focus')].sort((a, b) => size(b) - size(a))[0].click();
                });
                await expect(page.locator('#focusModal')).toBeVisible();
                const where = `${width}x${height} ${lang}`;
                expect(await page.locator('#focusText').evaluate((n) => n.scrollHeight - n.clientHeight), where).toBeLessThanOrEqual(1);
                const parts = [await box('#focusText'), await box('.focus-ring'), await box('#closeFocusBtn'), await box('.focus-hint')];
                for (const p of parts) {
                    expect(p.y, where).toBeGreaterThanOrEqual(0);
                    expect(p.y + p.height, where).toBeLessThanOrEqual(height);
                }
                for (let i = 0; i < parts.length; i++) {
                    for (let j = i + 1; j < parts.length; j++) expect(apart(parts[i], parts[j]), `${where}: ${i} and ${j}`).toBe(true);
                }
                if (width === 412) continue;
                await openBig(page, `/?lang=${lang}&category=morning`);
                expect((await box('#bigCardBody')).height / height, where).toBeGreaterThan(0.8);
                expect(apart(await box('#bigCardBody'), await box('#bigCardTap')), where).toBe(true);
            }
        }
    });

    test('162. Text at 200% on a narrow phone: every button of the top bar stays on the screen', async ({page}) => {
        await page.setViewportSize({width: 360, height: 640});
        for (const lang of ['en', 'ar', 'id']) {
            await page.goto(`/?lang=${lang}&category=morning`);
            await page.waitForSelector('.adhkar-card');
            await page.evaluate(() => {
                const sizes = [...document.querySelectorAll('nav *')].map((n) => [n, parseFloat(getComputedStyle(n).fontSize)]);
                sizes.forEach(([n, px]) => n.style.setProperty('font-size', `${px * 2}px`, 'important'));
            });
            let end = 0;
            for (const id of ['searchToggleBtn', 'settingsBtn', 'themeToggle', 'langSelect']) {
                const b = await page.locator(`#${id}`).boundingBox();
                expect(b.x, `${lang} ${id}`).toBeGreaterThanOrEqual(end);
                expect(b.width, `${lang} ${id}`).toBeGreaterThan(30);
                end = b.x + b.width;
            }
            expect(end, lang).toBeLessThanOrEqual(360);
        }
    });

    // Jan 2027: one tap on a card's reset lost the count, with no way back.
    test('163. The reset of one card can be undone: the count, the done mark and the finished list come back', async ({page}) => {
        await page.evaluate(async () => {
            const data = await (await fetch('data.json')).json();
            const ids = data.filter((x) => x.category.includes('sleep') && x.type !== 'guidance').map((x) => x.id);
            sessionStorage.setItem('_cap_wird_data_2026-2-24', JSON.stringify({
                completedIds: ids.map((id) => `sleep_${id}`), categoriesDone: {sleep: true}, cardCounts: {'morning_dua-1': 1},
            }));
        });
        const saved = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('_cap_wird_data_2026-2-24')));
        await page.goto('/?lang=en&category=sleep');
        await page.waitForSelector('.adhkar-card');
        const before = await saved();
        const card = page.locator('.adhkar-card').first();
        await card.locator('.reset-btn').click();
        await expect(card.locator('.counter')).toHaveText('0');
        expect((await saved()).categoriesDone.sleep).toBeFalsy();
        await page.locator('.toast-action').click();
        await expect(card.locator('.counter')).toHaveText('3');
        await expect(page.locator('#btn-sleep')).toContainText('✓');
        const after = await saved();
        expect([...after.completedIds].sort()).toEqual([...before.completedIds].sort());
        expect(after.categoriesDone).toEqual(before.categoriesDone);

        await page.goto('/?lang=en&category=evening'); // a count in the middle
        await page.waitForSelector('.adhkar-card');
        const many = page.locator('.adhkar-card', {has: page.locator('.btn-focus')}).first();
        for (let i = 0; i < 3; i++) await many.locator('.counter-display').click();
        await expect(many.locator('.counter')).toHaveText('3');
        await many.locator('.reset-btn').click();
        await page.locator('.toast-action').click();
        await expect(many.locator('.counter')).toHaveText('3');

        await page.goto('/?lang=en&category=waking'); // nothing counted: nothing to undo
        await page.waitForSelector('.adhkar-card');
        await page.locator('.reset-btn').first().click();
        await page.waitForTimeout(300);
        await expect(page.locator('.toast-action')).toHaveCount(0);
    });

    test('164. Every switch and slider in Settings has a name; the sound bar off the screen is not read out', async ({page}) => {
        await page.goto('/?lang=en');
        await page.waitForSelector('.adhkar-card');
        await page.locator('#settingsBtn').click();
        for (const input of await page.locator('#settingsModal input:not([type=file])').all()) {
            if (await input.getAttribute('type') === 'time') continue;
            if (await input.evaluate((n) => !n.closest('label') && !n.offsetParent)) continue; // a hidden section has no name to read
            await expect(input).toHaveAccessibleName(/\S{3,}/);
        }
        expect(await page.locator('#audioPlayerBar').evaluate((n) => n.inert)).toBe(true);
    });

    test('165. Narrow phone: the reset arrow stays beside the counter on every card, in every language', async ({page}) => {
        await page.setViewportSize({width: 360, height: 640});
        for (const lang of ['en', 'fr', 'es', 'it', 'id', 'tr', 'ar']) {
            await page.goto(`/?lang=${lang}&category=morning`);
            await page.waitForSelector('.adhkar-card');
            const bad = await page.evaluate(() => [...document.querySelectorAll('.adhkar-card .reset-btn')].map((b) => b.parentElement).filter((n) => {
                const [a, b] = [...n.children].map((c) => c.getBoundingClientRect());
                const link = n.parentElement.querySelector('.toggle-btn');
                return Math.abs((a.top + a.bottom) - (b.top + b.bottom)) > 4 || (link && link.getBoundingClientRect().height > 40)
                    || n.getBoundingClientRect().right > window.innerWidth;
            }).length);
            expect(bad, lang).toBe(0);
        }
    });

    test('166. Arabic: switches go on towards the left, the full screen number reads like the counter', async ({page}) => {
        const knob = () => page.locator('#kidsToggle').evaluate((n) => {
            const s = getComputedStyle(n.nextElementSibling, '::after');
            return {right: s.right, move: s.translate};
        });
        await page.goto('/?lang=ar&category=morning');
        await page.waitForSelector('.adhkar-card');
        expect(await knob()).toEqual({right: '2px', move: 'none'});
        await page.locator('label', {has: page.locator('#kidsToggle')}).click();
        await expect.poll(async () => (await knob()).move).toMatch(/^-100%/);
        await page.locator('#bigCardBtn').click();
        const title = page.locator('#bigCardTitle');
        await expect(title).toBeVisible();
        const [one, total] = await title.evaluate((n) => { // where the two numbers are drawn
            const text = n.firstChild;
            return [...text.data.matchAll(/\d+/g)].map((m) => {
                const r = document.createRange();
                r.setStart(text, m.index);
                r.setEnd(text, m.index + m[0].length);
                return r.getBoundingClientRect().left;
            });
        });
        expect(one).toBeLessThan(total);
    });

    test('167. Top bar: a short language code opens the same list, and the title fits on a narrow phone', async ({page}) => {
        await page.setViewportSize({width: 360, height: 640});
        await page.goto('/?lang=en&category=morning');
        await page.waitForSelector('.adhkar-card');
        for (const [lang, code] of [['fr', 'FR'], ['id', 'ID'], ['ar', 'ع'], ['en', 'EN']]) {
            await page.locator('#langSelect').selectOption(lang);
            await expect(page.locator('#langCode')).toHaveText(code);
        }
        await page.evaluate(() => window.scrollTo(0, 600));
        const title = page.locator('.nav-title').filter({hasText: 'Morning'});
        await expect(title).toBeVisible();
        expect(await title.evaluate((n) => n.scrollWidth <= n.clientWidth + 1)).toBe(true);
        // A tap anywhere on the code lands on the list
        expect(await page.locator('#langCode').evaluate((n) => {
            const r = n.getBoundingClientRect();
            return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).id;
        })).toBe('langSelect');
    });

    test('168. Settings: four groups, every setting in one of them, nothing wider than its row', async ({page}) => {
        await page.setViewportSize({width: 320, height: 640});
        for (const lang of ['en', 'fr', 'es', 'it', 'id', 'tr', 'ar']) {
            await page.goto(`/?lang=${lang}`);
            await page.waitForSelector('.adhkar-card');
            await page.locator('#settingsBtn').click();
            await page.evaluate(() => document.getElementById('widgetsSection').classList.remove('hidden'));
            const seen = await page.evaluate(() => ({
                groups: [...document.querySelectorAll('.settings-group')].map((g) => [...g.querySelectorAll('[id$="Slider"], [id$="Toggle"], [role="radiogroup"], #widgetsSection, #streakValue, #exportBtn, #importBtn')].map((n) => n.id)),
                wide: [...document.querySelectorAll('.settings-group *')].filter((n) => n.offsetParent && !n.closest('.widget-preview') && n.scrollWidth > n.clientWidth + 1 && n.clientWidth > 1 && getComputedStyle(n).display !== 'inline').map((n) => n.outerHTML.slice(0, 80)),
                titles: [...document.querySelectorAll('.settings-group-title, #themePickerLabel, #settingsModal .settings-group [data-i18n$="_title"], [data-i18n="data_management"]')].map((n) => n.textContent.trim()),
                translation: !!document.getElementById('transliterationToggle').closest('.settings-row').offsetParent,
            }));
            expect(seen.groups, lang).toEqual([
                ['fontSizeSlider', 'transliterationToggle', 'voiceSpeedSlider', 'bigCardToggle', 'bigCardNextPicker', 'hapticToggle'],
                ['themePicker', 'accentPicker', 'decorationsToggle'],
                ['remindersToggle', 'widgetsSection'],
                ['streakValue', 'exportBtn', 'importBtn'],
            ]);
            expect(seen.wide, lang).toEqual([]);
            expect(new Set(seen.titles).size, lang).toBe(seen.titles.length); // no title twice
            expect(seen.translation, lang).toBe(lang !== 'ar');
        }
    });

    test('169. The small texts of a card can be read: 12px or more, and enough contrast in light and dark', async ({page}) => {
        for (const theme of ['light', 'dark']) {
            await page.goto('/?lang=en&category=morning');
            await page.waitForSelector('.adhkar-card');
            await page.evaluate((t) => document.body.classList.toggle('dark', t === 'dark'), theme);
            await page.waitForTimeout(400); // colours fade in
            const bad = await page.evaluate(() => {
                const ctx = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
                const light = (color) => {
                    ctx.fillStyle = color;
                    ctx.fillRect(0, 0, 1, 1);
                    const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
                    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
                };
                const card = [...document.querySelectorAll('.adhkar-card')].find((c) => c.querySelector('.translation-credit'));
                const back = light(getComputedStyle(card).backgroundColor);
                return ['.source-text', '.toggle-btn', '.translation-credit', '.details-content p'].filter((q) => {
                    const s = getComputedStyle(card.querySelector(q));
                    const [hi, lo] = [light(s.color), back].sort((a, b) => b - a);
                    return parseFloat(s.fontSize) < 12 || (hi + 0.05) / (lo + 0.05) < 4.5;
                });
            });
            expect(bad, theme).toEqual([]);
        }
    });

    test('170. A language change also changes the day names and the last active date in Settings', async ({page}) => {
        await page.addInitScript(() => sessionStorage.setItem('_cap_wird_last_active_date', new Date(2026, 1, 20).toDateString()));
        await page.goto('/?lang=ar');
        await page.waitForSelector('.adhkar-card');
        const days = () => page.locator('#habitVisualizer').evaluate((n) => n.textContent.replace(/\s+/g, ' '));
        expect(await days()).toMatch(/[\u0600-\u06ff]/);
        await expect(page.locator('#streakSub')).toHaveText(/[\u0600-\u06ff]/);
        await page.locator('#langSelect').selectOption('en');
        await expect.poll(days).toMatch(/Mon/i);
        expect(await days()).not.toMatch(/[\u0600-\u06ff]/);
        expect(await page.locator('#streakSub').textContent()).not.toMatch(/[\u0600-\u06ff]/);
    });
});
