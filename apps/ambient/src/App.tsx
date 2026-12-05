/**
 * VegaClock & Ambient for Vega OS.
 *
 * Clean living-room TV clock and ambient focus dashboard. Features 4 curated
 * visual themes, 12h/24h format toggle, an optional focus/sleep countdown
 * timer, minimal screensaver mode, and gentle OLED burn-in pixel shift.
 *
 * Remote controls:
 *   Left / Right  Switch color theme
 *   Up / Down     Adjust ambient focus timer (+/-5 min)
 *   OK            Toggle 12h / 24h clock format
 *   Play/Pause    Start / Pause ambient focus timer
 *   Menu          Toggle minimal screensaver HUD
 *   Back          Exit to launcher
 */
import React, {useCallback, useEffect, useState} from 'react';
import {BackHandler, StyleSheet, Text, View} from 'react-native';
import {
  useHideSplashScreenCallback,
  usePreventHideSplashScreen,
  useTVEventHandler,
  type HWEvent,
} from '@amazon-devices/react-native-kepler';

type Theme = {
  name: string;
  bg: string;
  surface: string;
  accent: string;
  fg: string;
  muted: string;
};

const THEMES: Theme[] = [
  {
    name: 'Midnight Amber',
    bg: '#0b0e15',
    surface: '#141a27',
    accent: '#ffb02e',
    fg: '#f8fafc',
    muted: '#8d9bb5',
  },
  {
    name: 'Nordic Slate',
    bg: '#111827',
    surface: '#1b263b',
    accent: '#38bdf8',
    fg: '#f1f5f9',
    muted: '#94a3b8',
  },
  {
    name: 'Emerald Studio',
    bg: '#071412',
    surface: '#102420',
    accent: '#34d399',
    fg: '#ecfdf5',
    muted: '#86b5aa',
  },
  {
    name: 'OLED Pure Black',
    bg: '#000000',
    surface: '#0d0d0d',
    accent: '#e2e8f0',
    fg: '#ffffff',
    muted: '#6b7280',
  },
];

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHIFT_OFFSETS = [
  {x: 0, y: 0},
  {x: 10, y: 6},
  {x: -8, y: 8},
  {x: -10, y: -6},
  {x: 8, y: -8},
];

export const App = () => {
  usePreventHideSplashScreen();
  const hideSplashScreenCallback = useHideSplashScreenCallback();

  const [now, setNow] = useState(() => new Date());
  const [themeIdx, setThemeIdx] = useState(0);
  const [use24h, setUse24h] = useState(false);
  const [minimal, setMinimal] = useState(false);
  const [focusSecs, setFocusSecs] = useState(0);
  const [focusRunning, setFocusRunning] = useState(false);
  const [shiftIdx, setShiftIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setNow(new Date());
      setFocusSecs(s => {
        if (!focusRunning || s <= 0) return s;
        if (s === 1) setFocusRunning(false);
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [focusRunning]);

  // Subtle pixel shift every 45 seconds to reduce burn-in risk on OLED TVs.
  useEffect(() => {
    const id = setInterval(() => {
      setShiftIdx(i => (i + 1) % SHIFT_OFFSETS.length);
    }, 45000);
    return () => clearInterval(id);
  }, []);

  useTVEventHandler(
    useCallback((event: HWEvent) => {
      if (event.eventKeyAction !== 0) return;
      const type = event.eventType;
      if (type === 'dpadRight') {
        setThemeIdx(i => (i + 1) % THEMES.length);
      } else if (type === 'dpadLeft') {
        setThemeIdx(i => (i - 1 + THEMES.length) % THEMES.length);
      } else if (type === 'dpadUp') {
        setFocusRunning(false);
        setFocusSecs(s => Math.min(180 * 60, s + 5 * 60));
      } else if (type === 'dpadDown') {
        setFocusRunning(false);
        setFocusSecs(s => Math.max(0, s - 5 * 60));
      } else if (type === 'select') {
        setUse24h(v => !v);
      } else if (type === 'playPause' || type === 'playpause') {
        setFocusRunning(r => (focusSecs > 0 ? !r : false));
      } else if (type === 'menu') {
        setMinimal(m => !m);
      }
    }, [focusSecs]),
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => false);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    hideSplashScreenCallback();
  }, [hideSplashScreenCallback]);

  const theme = THEMES[themeIdx];
  const shift = SHIFT_OFFSETS[shiftIdx];
  const rawHours = now.getHours();
  const displayHours = use24h ? rawHours : rawHours % 12 || 12;
  const mins = String(now.getMinutes()).padStart(2, '0');
  const secs = String(now.getSeconds()).padStart(2, '0');
  const ampm = use24h ? '' : rawHours >= 12 ? 'PM' : 'AM';
  const dateLabel = `${DAYS[now.getDay()]}, ${MONTHS[now.getMonth()]} ${now.getDate()}`;

  const focusM = Math.floor(focusSecs / 60);
  const focusS = String(focusSecs % 60).padStart(2, '0');

  return (
    <View style={[styles.container, {backgroundColor: theme.bg}]}>
      <View
        style={[
          styles.content,
          {transform: [{translateX: shift.x}, {translateY: shift.y}]},
        ]}>
        <Text style={[styles.date, {color: theme.muted}]}>{dateLabel}</Text>

        <View style={styles.clockRow}>
          <Text style={[styles.clock, {color: theme.fg}]}>
            {use24h ? String(displayHours).padStart(2, '0') : displayHours}:{mins}
          </Text>
          <View style={styles.clockSide}>
            <Text style={[styles.secs, {color: theme.accent}]}>{secs}</Text>
            {ampm ? (
              <Text style={[styles.ampm, {color: theme.muted}]}>{ampm}</Text>
            ) : null}
          </View>
        </View>

        {focusSecs > 0 ? (
          <View style={[styles.focusBadge, {backgroundColor: theme.surface, borderColor: theme.accent}]}>
            <Text style={[styles.focusLabel, {color: theme.muted}]}>
              {focusRunning ? 'FOCUS TIMER' : 'FOCUS TIMER (PAUSED)'}
            </Text>
            <Text style={[styles.focusTime, {color: theme.accent}]}>
              {focusM}:{focusS}
            </Text>
          </View>
        ) : null}
      </View>

      {!minimal ? (
        <View style={[styles.footer, {backgroundColor: theme.surface}]}>
          <Text style={[styles.themeName, {color: theme.accent}]}>
            {theme.name}
          </Text>
          <Text style={[styles.hint, {color: theme.muted}]}>
            Left/Right theme   OK 12h/24h   Up/Down timer (+/-5m)   Play/Pause run timer   Menu clean view
          </Text>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 48,
  },
  content: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  date: {
    fontSize: 30,
    fontWeight: '600',
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  clockRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  clock: {
    fontSize: 184,
    fontWeight: '800',
    lineHeight: 196,
    letterSpacing: -4,
  },
  clockSide: {
    marginLeft: 18,
    marginBottom: 26,
    gap: 6,
  },
  secs: {
    fontSize: 48,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
  ampm: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: 2,
  },
  focusBadge: {
    marginTop: 28,
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  focusLabel: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 2.5,
  },
  focusTime: {
    fontSize: 34,
    fontWeight: '800',
    fontFamily: 'monospace',
    marginTop: 2,
  },
  footer: {
    position: 'absolute',
    bottom: 28,
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    gap: 4,
  },
  themeName: {
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  hint: {
    fontSize: 15,
  },
});
