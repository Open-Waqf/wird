package org.openwaqf.wird;

import android.content.SharedPreferences;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // Kept in a field: Android holds this listener only weakly.
    private final SharedPreferences.OnSharedPreferenceChangeListener themeListener = (prefs, key) -> {
        if (LaunchTheme.isThemeKey(key)) runOnUiThread(() -> LaunchTheme.apply(this));
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        LaunchTheme.apply(this);
        registerPlugin(WidgetUpdaterPlugin.class);
        registerPlugin(AppSettingsPlugin.class);
        registerPlugin(SaveFilePlugin.class);
        super.onCreate(savedInstanceState);
        getSharedPreferences(LaunchTheme.PREFS, MODE_PRIVATE).registerOnSharedPreferenceChangeListener(themeListener);
    }

    @Override
    public void onDestroy() {
        getSharedPreferences(LaunchTheme.PREFS, MODE_PRIVATE).unregisterOnSharedPreferenceChangeListener(themeListener);
        super.onDestroy();
    }
}
