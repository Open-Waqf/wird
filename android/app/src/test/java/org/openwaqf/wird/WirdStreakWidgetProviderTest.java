package org.openwaqf.wird;

import static org.junit.Assert.assertEquals;

import java.util.Calendar;
import java.util.TimeZone;

import org.junit.Test;

/** Date logic of the home-screen streak widget (pure functions, no Android needed). */
public class WirdStreakWidgetProviderTest {

    private static Calendar at(int year, int month, int day, int hour, int minute) {
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone("Europe/Paris"));
        c.clear();
        c.set(year, month - 1, day, hour, minute, 0);
        return c;
    }

    // --- Same date text as the app's JavaScript toDateString() ---

    @Test
    public void jsDateStringMatchesTheApp() {
        assertEquals("Tue Feb 03 2026", WirdStreakWidgetProvider.jsDateString(at(2026, 2, 3, 12, 0)));
        assertEquals("Mon Oct 26 2026", WirdStreakWidgetProvider.jsDateString(at(2026, 10, 26, 9, 30)));
    }

    // --- Streak: live only if the last active day is today or yesterday (3 AM-adjusted) ---

    @Test
    public void streakIsKeptWhenActiveToday() {
        assertEquals(12, WirdStreakWidgetProvider.currentStreak("12", "Mon Oct 26 2026", at(2026, 10, 26, 20, 0)));
    }

    @Test
    public void streakIsKeptWhenActiveYesterday() {
        assertEquals(12, WirdStreakWidgetProvider.currentStreak("12", "Sun Oct 25 2026", at(2026, 10, 26, 20, 0)));
    }

    @Test
    public void streakShowsZeroAfterAMissedDay() {
        assertEquals(0, WirdStreakWidgetProvider.currentStreak("12", "Sat Oct 24 2026", at(2026, 10, 26, 20, 0)));
    }

    @Test
    public void beforeThreeAmStillCountsAsThePreviousDay() {
        // 01:00 on Oct 27 is still "Oct 26" for the app, so Oct 25 is "yesterday": kept.
        assertEquals(5, WirdStreakWidgetProvider.currentStreak("5", "Sun Oct 25 2026", at(2026, 10, 27, 1, 0)));
        // At 04:00 on Oct 27 the day has changed: Oct 25 is now two days ago.
        assertEquals(0, WirdStreakWidgetProvider.currentStreak("5", "Sun Oct 25 2026", at(2026, 10, 27, 4, 0)));
    }

    @Test
    public void streakAcrossAMonthBoundary() {
        assertEquals(3, WirdStreakWidgetProvider.currentStreak("3", "Sat Oct 31 2026", at(2026, 11, 1, 10, 0)));
    }

    @Test
    public void unreadableOrMissingValuesAreSafe() {
        assertEquals(0, WirdStreakWidgetProvider.currentStreak("abc", "Mon Oct 26 2026", at(2026, 10, 26, 10, 0)));
        assertEquals(0, WirdStreakWidgetProvider.currentStreak(null, null, at(2026, 10, 26, 10, 0)));
        // No last-active date yet: show the stored value, like the app
        assertEquals(4, WirdStreakWidgetProvider.currentStreak("4", null, at(2026, 10, 26, 10, 0)));
    }

    // --- Next self-refresh: 03:00 day change or a category switch hour (04, 13, 20) ---

    @Test
    public void nextRefreshIsTheNextChangeTime() {
        assertEquals(at(2026, 10, 26, 13, 0).getTimeInMillis() + 5000,
                WirdStreakWidgetProvider.nextRefreshAt(at(2026, 10, 26, 9, 15)));
        assertEquals(at(2026, 10, 26, 20, 0).getTimeInMillis() + 5000,
                WirdStreakWidgetProvider.nextRefreshAt(at(2026, 10, 26, 13, 1)));
    }

    // --- Category by hour: the same hours as the app (morning 4-13, evening 13-20, else sleep) ---

    @Test
    public void categoryFollowsTheAppHours() {
        assertEquals(3, WirdStreakWidgetProvider.categoryIndexAt(at(2026, 10, 26, 3, 59)));  // sleep
        assertEquals(0, WirdStreakWidgetProvider.categoryIndexAt(at(2026, 10, 26, 4, 0)));   // morning
        assertEquals(0, WirdStreakWidgetProvider.categoryIndexAt(at(2026, 10, 26, 12, 30))); // morning
        assertEquals(1, WirdStreakWidgetProvider.categoryIndexAt(at(2026, 10, 26, 13, 0)));  // evening
        assertEquals(1, WirdStreakWidgetProvider.categoryIndexAt(at(2026, 10, 26, 19, 59))); // evening
        assertEquals(3, WirdStreakWidgetProvider.categoryIndexAt(at(2026, 10, 26, 20, 0)));  // sleep
        assertEquals(3, WirdStreakWidgetProvider.categoryIndexAt(at(2026, 10, 26, 23, 30))); // sleep
    }

    // --- Arrows: same order as the app bar (waking, morning, evening, sleep); saved indexes keep their meaning ---

    @Test
    public void arrowsFollowTheAppOrder() {
        // saved index: 0 morning, 1 evening, 2 waking, 3 sleep
        assertEquals(1, WirdStreakWidgetProvider.stepCategory(0, 1));  // morning -> evening
        assertEquals(3, WirdStreakWidgetProvider.stepCategory(1, 1));  // evening -> sleep
        assertEquals(2, WirdStreakWidgetProvider.stepCategory(3, 1));  // sleep -> waking
        assertEquals(0, WirdStreakWidgetProvider.stepCategory(2, 1));  // waking -> morning
        assertEquals(2, WirdStreakWidgetProvider.stepCategory(0, -1)); // morning -> waking
        assertEquals(3, WirdStreakWidgetProvider.stepCategory(2, -1)); // waking -> sleep
    }

    @Test
    public void lateEveningRefreshesAtTheThreeAmDayChange() {
        assertEquals(at(2026, 10, 27, 3, 0).getTimeInMillis() + 5000,
                WirdStreakWidgetProvider.nextRefreshAt(at(2026, 10, 26, 23, 30)));
    }
}
