/**
 * TV Timer for Vega OS.
 *
 * Stopwatch (with lap splits) and countdown timer (with quick presets + fine
 * 10-second adjustments) driven entirely by the Fire TV remote. Pure React
 * Native, works completely offline.
 */
import React, {useCallback, useEffect, useState} from 'react';
import {BackHandler, StyleSheet, Text, View} from 'react-native';
import {
  useHideSplashScreenCallback,
  usePreventHideSplashScreen,
  useTVEventHandler,
  type HWEvent,
} from '@amazon-devices/react-native-kepler';

type Mode = 'stopwatch' | 'countdown';

const TICK_MS = 100;
const PRESET_MINUTES = [1, 3, 5, 10, 15, 30];

export const App = () => {
  usePreventHideSplashScreen();
  const hideSplashScreenCallback = useHideSplashScreenCallback();

  const [mode, setMode] = useState<Mode>('stopwatch');
  const [stopwatchTenths, setStopwatchTenths] = useState(0);
  const [countdownTenths, setCountdownTenths] = useState(5 * 600); // default 5:00
  const [countdownTotal, setCountdownTotal] = useState(5 * 600);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [laps, setLaps] = useState<number[]>([]);

  const format = useCallback((t: number): string => {
    const totalSecs = Math.floor(t / 10);
    const h = Math.floor(totalSecs / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    const s = totalSecs % 60;
    const h10 = t % 10;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${h10}`;
    }
    return `${m}:${String(s).padStart(2, '0')}.${h10}`;
  }, []);

  const activeTenths = mode === 'countdown' ? countdownTenths : stopwatchTenths;

  const start = useCallback(() => {
    if (running) return;
    if (mode === 'countdown' && countdownTenths <= 0) {
      if (countdownTotal > 0) {
        setCountdownTenths(countdownTotal);
        setFinished(false);
        setRunning(true);
      }
      return;
    }
    setFinished(false);
    setRunning(true);
  }, [running, mode, countdownTenths, countdownTotal]);

  const stop = useCallback(() => {
    setRunning(false);
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      if (mode === 'countdown') {
        setCountdownTenths(t => Math.max(0, t - 1));
      } else {
        setStopwatchTenths(t => t + 1);
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [running, mode]);

  useEffect(() => {
    if (running && mode === 'countdown' && countdownTenths <= 0) {
      setRunning(false);
      setFinished(true);
    }
  }, [running, mode, countdownTenths]);

  const reset = useCallback(() => {
    setRunning(false);
    setFinished(false);
    if (mode === 'countdown') {
      setCountdownTenths(countdownTotal);
    } else {
      setStopwatchTenths(0);
      setLaps([]);
    }
  }, [mode, countdownTotal]);

  const toggleMode = useCallback(() => {
    setRunning(false);
    setFinished(false);
    setMode(m => (m === 'stopwatch' ? 'countdown' : 'stopwatch'));
  }, []);

  const adjustCountdown = useCallback(
    (deltaTenths: number) => {
      if (mode !== 'countdown' || running) return;
      setFinished(false);
      const next = Math.max(0, Math.min(99 * 600, countdownTotal + deltaTenths));
      setCountdownTotal(next);
      setCountdownTenths(next);
    },
    [mode, running, countdownTotal],
  );

  const cyclePreset = useCallback(() => {
    if (mode !== 'countdown' || running) return;
    setFinished(false);
    const curMin = Math.round(countdownTotal / 600);
    const nextMin =
      PRESET_MINUTES.find(m => m > curMin) ?? PRESET_MINUTES[0];
    const next = nextMin * 600;
    setCountdownTotal(next);
    setCountdownTenths(next);
  }, [mode, running, countdownTotal]);

  const recordLap = useCallback(() => {
    if (mode !== 'stopwatch' || stopwatchTenths <= 0) return;
    setLaps(prev => [stopwatchTenths, ...prev].slice(0, 5));
  }, [mode, stopwatchTenths]);

  useTVEventHandler(
    useCallback(
      (event: HWEvent) => {
        if (event.eventKeyAction !== 0) return;
        const type = event.eventType;
        if (type === 'dpadLeft' || type === 'dpadRight') {
          toggleMode();
        } else if (type === 'dpadUp') {
          adjustCountdown(600);
        } else if (type === 'dpadDown') {
          adjustCountdown(-600);
        } else if (type === 'fastForward') {
          adjustCountdown(100);
        } else if (type === 'rewind') {
          adjustCountdown(-100);
        } else if (type === 'playPause' || type === 'playpause') {
          if (mode === 'stopwatch') recordLap();
          else cyclePreset();
        } else if (type === 'select') {
          running ? stop() : start();
        } else if (type === 'menu') {
          reset();
        }
      },
      [
        mode,
        running,
        toggleMode,
        adjustCountdown,
        cyclePreset,
        recordLap,
        start,
        stop,
        reset,
      ],
    ),
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => false);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    hideSplashScreenCallback();
  }, [hideSplashScreenCallback]);

  const isCountdown = mode === 'countdown';
  const activeMin = Math.round(countdownTotal / 600);

  return (
    <View style={styles.container}>
      <View style={[styles.card, finished && styles.cardFinished]}>
        <View style={styles.modeRow}>
          <View style={[styles.modePill, !isCountdown && styles.modePillActive]}>
            <Text style={[styles.modeText, !isCountdown && styles.modeTextActive]}>
              STOPWATCH
            </Text>
          </View>
          <View style={[styles.modePill, isCountdown && styles.modePillActive]}>
            <Text style={[styles.modeText, isCountdown && styles.modeTextActive]}>
              COUNTDOWN
            </Text>
          </View>
        </View>

        <Text style={[styles.time, finished && styles.timeFinished]}>
          {format(activeTenths)}
        </Text>

        {finished ? (
          <View style={styles.alertBanner}>
            <Text style={styles.alertText}>TIME'S UP! Press OK to restart or Menu to reset</Text>
          </View>
        ) : null}

        {isCountdown ? (
          <View style={styles.presetRow}>
            {PRESET_MINUTES.map(min => {
              const active = !running && countdownTotal === min * 600;
              return (
                <View
                  key={min}
                  style={[styles.presetChip, active && styles.presetChipActive]}>
                  <Text style={[styles.presetText, active && styles.presetTextActive]}>
                    {min}m
                  </Text>
                </View>
              );
            })}
          </View>
        ) : laps.length > 0 ? (
          <View style={styles.lapsWrap}>
            {laps.map((lap, idx) => (
              <View key={`${lap}-${idx}`} style={styles.lapRow}>
                <Text style={styles.lapIdx}>LAP {laps.length - idx}</Text>
                <Text style={styles.lapVal}>{format(lap)}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <Text style={styles.hint}>
          {isCountdown
            ? `Up/Down +/-1m   RW/FF +/-10s   Play/Pause preset (${activeMin}m)   Left/Right mode   OK ${running ? 'pause' : 'start'}   Menu reset`
            : `OK ${running ? 'pause' : 'start'}   Play/Pause lap   Left/Right mode   Menu reset`}
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0e1118',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 36,
  },
  card: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 56,
    backgroundColor: '#181d29',
    borderRadius: 24,
    borderWidth: 2,
    borderColor: '#273046',
    minWidth: 780,
  },
  cardFinished: {
    borderColor: '#ff5252',
    backgroundColor: '#25161a',
  },
  modeRow: {
    flexDirection: 'row',
    gap: 14,
    marginBottom: 14,
  },
  modePill: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#212838',
  },
  modePillActive: {
    backgroundColor: '#42a5f5',
  },
  modeText: {
    color: '#8c99b2',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 2,
  },
  modeTextActive: {
    color: '#0b1220',
  },
  time: {
    color: '#ffffff',
    fontSize: 104,
    fontWeight: '800',
    fontFamily: 'monospace',
    marginVertical: 14,
  },
  timeFinished: {
    color: '#ff6b6b',
  },
  alertBanner: {
    backgroundColor: '#ff5252',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 10,
    marginBottom: 14,
  },
  alertText: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#222a3a',
  },
  presetChipActive: {
    backgroundColor: '#ffb02e',
  },
  presetText: {
    color: '#9aa7c0',
    fontSize: 16,
    fontWeight: '700',
  },
  presetTextActive: {
    color: '#111622',
  },
  lapsWrap: {
    width: '100%',
    maxWidth: 420,
    marginBottom: 14,
    gap: 6,
  },
  lapRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: '#212838',
    borderRadius: 8,
  },
  lapIdx: {color: '#8c99b2', fontSize: 16, fontWeight: '700'},
  lapVal: {color: '#f0f4ff', fontSize: 16, fontWeight: '700', fontFamily: 'monospace'},
  hint: {
    color: '#95a1b8',
    fontSize: 16,
    textAlign: 'center',
    marginTop: 8,
  },
});
