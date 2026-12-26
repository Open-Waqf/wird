package org.openwaqf.wird;

import android.app.UiModeManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.appcompat.app.AppCompatDelegate;

/**
 * Makes Android's launch screen use the look chosen in Wird. Android draws that screen before
 * the app runs, in the phone's look: a dark Wird on a light phone opened with a bright flash.
 */
final class LaunchTheme {
    static final String PREFS = "CapacitorStorage";

    enum Look {SYSTEM, LIGHT, DARK}

    private LaunchTheme() {}

    /** Same rule as themeChoice() in src/script.js. A user who never chose follows the phone. */
    static Look look(String followSystemTheme, String darkMode) {
        if ("true".equals(followSystemTheme)) return Look.SYSTEM;
        if (followSystemTheme == null && darkMode == null) return Look.SYSTEM;
        return "true".equals(darkMode) ? Look.DARK : Look.LIGHT;
    }

    static boolean isThemeKey(String key) {
        return key == null || "followSystemTheme".equals(key) || "darkMode".equals(key);
    }

    static void apply(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        Look look = look(prefs.getString("followSystemTheme", null), prefs.getString("darkMode", null));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Android keeps this for the next start, launch screen included. AUTO = follow the phone.
            UiModeManager manager = context.getSystemService(UiModeManager.class);
            if (manager == null) return;
            manager.setApplicationNightMode(look == Look.DARK ? UiModeManager.MODE_NIGHT_YES
                    : look == Look.LIGHT ? UiModeManager.MODE_NIGHT_NO : UiModeManager.MODE_NIGHT_AUTO);
        } else {
            // Before Android 12 only the window behind the page can follow, not the launch screen.
            AppCompatDelegate.setDefaultNightMode(look == Look.DARK ? AppCompatDelegate.MODE_NIGHT_YES
                    : look == Look.LIGHT ? AppCompatDelegate.MODE_NIGHT_NO : AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM);
        }
    }
}
