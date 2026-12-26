package org.openwaqf.wird;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

/** The launch screen uses the look chosen in the app, not the phone's. */
public class LaunchThemeTest {
    @Test
    public void neverChosenFollowsThePhone() {
        assertEquals(LaunchTheme.Look.SYSTEM, LaunchTheme.look(null, null));
    }

    @Test
    public void followThePhoneWinsOverTheLastLook() {
        assertEquals(LaunchTheme.Look.SYSTEM, LaunchTheme.look("true", "true"));
        assertEquals(LaunchTheme.Look.SYSTEM, LaunchTheme.look("true", "false"));
    }

    @Test
    public void chosenLookIsKept() {
        assertEquals(LaunchTheme.Look.DARK, LaunchTheme.look("false", "true"));
        assertEquals(LaunchTheme.Look.LIGHT, LaunchTheme.look("false", "false"));
    }

    @Test
    public void choiceFromAnOlderVersionIsKept() {
        assertEquals(LaunchTheme.Look.DARK, LaunchTheme.look(null, "true"));
        assertEquals(LaunchTheme.Look.LIGHT, LaunchTheme.look(null, "false"));
    }
}
