/**
 * FYAISA: homebrew hub for Amazon Vega OS Fire TV devices.
 *
 * Fetches the hub catalog from GitHub and renders it as a 10-foot-friendly app
 * browser. Apps can't install packages on Vega OS, so installs get handed back
 * to the `fyaisa` CLI / ElevSH bridge in this repository.
 */
import * as React from 'react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Easing,
  Image,
  ScrollView,
  Text,
  View,
} from 'react-native';
import {
  Pressable,
  useHideSplashScreenCallback,
  usePreventHideSplashScreen,
} from '@amazon-devices/react-native-kepler';
import {Backdrop} from './Backdrop';
import {AppIcon, Badge, DebloatRow, SwatchGrid, ToolRow} from './components/Common';
import {
  APP_CATEGORIES,
  APP_ICONS,
  BRIDGE_PORT,
  CATALOG_URL,
  CMD_KEYS,
  CMD_MAX,
  CMD_PRESETS,
  DEBLOAT_KEEP,
  DEBLOAT_PRESET,
  DEBLOAT_PRESET_MAP,
  FALLBACK_CATALOG,
  HOST_KEYS,
  HOST_PREFIX,
  HUB_APP_ID,
  HUB_URL,
  HUB_VERSION,
  PAIR_POLL_MS,
  REMOTE_BUTTON_TARGETS,
  SEARCH_KEYS,
  SEARCH_MAX,
  SORT_MODES,
  TOOL_SCREENS,
} from './constants';
import {Fyaisa, FyaisaError} from './fyaisaClient';
import {Intro} from './Intro';
import {
  clearPair,
  loadCachedCatalog,
  loadFavorites,
  loadOnboardingSeen,
  loadPair,
  saveCachedCatalog,
  saveFavorites,
  saveOnboardingSeen,
  savePair,
} from './storage';
import {makeStyles} from './styles';
import {
  ACCENT_SWATCHES,
  BACKGROUNDS,
  BG_SWATCHES,
  BUTTON_EFFECTS,
  ENERGIES,
  FOCUS_SWATCHES,
  PRESET_LIST,
  ResolvedTheme,
  SURFACE_SWATCHES,
  ThemeProvider,
  useAppTheme,
} from './theme';
import {Tutorial} from './Tutorial';
import {
  AppCategory,
  Catalog,
  HubApp,
  PairState,
  QueuedInstall,
  RemapEntry,
  SortMode,
} from './types';
import {
  describePc,
  hostFilled,
  matchesCategory,
  normalizeHost,
  remapDisplay,
  statusColor,
  vegaText,
  versionCmp,
} from './utils';

const useFocusable = () => {
  const {styles} = useAppTheme();
  return useCallback(
    (base: any, opts?: {active?: boolean; disabled?: boolean}) =>
      ({focused, pressed}: {focused: boolean; pressed: boolean}) => [
        base,
        opts?.active && !opts.disabled && styles.controlActive,
        opts?.disabled && styles.controlDisabled,
        focused && !opts?.disabled && styles.focused,
        pressed && !opts?.disabled && styles.controlPressed,
      ],
    [styles],
  );
};

const Hub = ({
  introDone,
  onIntroDone,
}: {
  introDone: boolean;
  onIntroDone: () => void;
}) => {
  const {styles, resolved, theme, applyPreset, patch, resetTheme} = useAppTheme();
  const focusable = useFocusable();
  usePreventHideSplashScreen();
  const hideSplashScreenCallback = useHideSplashScreenCallback();

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [usingCache, setUsingCache] = useState(false);

  const pageOpacity = useRef(new Animated.Value(1)).current;
  const screenKeyRef = useRef<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showFirstRun, setShowFirstRun] = useState(false);
  useEffect(() => {
    let alive = true;
    (async () => {
      const seen = await loadOnboardingSeen();
      if (alive) setShowFirstRun(!seen);
    })();
    return () => {
      alive = false;
    };
  }, []);
  const dismissFirstRun = useCallback(() => {
    setShowFirstRun(false);
    saveOnboardingSeen();
  }, []);

  const [menuReady, setMenuReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    const key = selectedId ?? 'root';
    if (screenKeyRef.current !== null && screenKeyRef.current !== key) {
      Animated.sequence([
        Animated.timing(pageOpacity, {
          toValue: 0,
          duration: 120,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pageOpacity, {
          toValue: 1,
          duration: 200,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start();
    }
    screenKeyRef.current = key;
  }, [selectedId, pageOpacity]);

  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [pressedMenuId, setPressedMenuId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [category, setCategory] = useState<AppCategory>('all');
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [favorites, setFavorites] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    loadFavorites().then(ids => {
      if (alive && ids.length) setFavorites(new Set(ids));
    });
    return () => {
      alive = false;
    };
  }, []);

  const toggleFavorite = useCallback((appId: string) => {
    setFavorites(prev => {
      const next = new Set(prev);
      if (next.has(appId)) next.delete(appId);
      else next.add(appId);
      void saveFavorites([...next]);
      return next;
    });
  }, []);

  const [pair, setPair] = useState<PairState>({
    host: HOST_PREFIX,
    token: null,
    code: null,
    status: 'idle',
    message: 'Not connected',
  });
  const [jobError, setJobError] = useState<string | null>(null);
  const [installQueue, setInstallQueue] = useState<QueuedInstall[]>([]);
  const [pcInfo, setPcInfo] = useState<string | null>(null);
  const [access, setAccess] = useState<{appId: string; status: string}[] | null>(null);
  const [pairReqs, setPairReqs] = useState<{code: string; appId: string; expiresIn: number}[] | null>(null);
  const [installed, setInstalled] = useState<Set<string>>(new Set());
  const [versions, setVersions] = useState<Record<string, string>>({});
  const [versionsTick, setVersionsTick] = useState(0);
  const [installedLoaded, setInstalledLoaded] = useState(false);
  const [statusKnown, setStatusKnown] = useState(false);
  const [updateAll, setUpdateAll] = useState<{done: number; total: number; current: string} | null>(null);
  const [hubUpdateAvailable, setHubUpdateAvailable] = useState(false);
  const [hubUpdateVersion, setHubUpdateVersion] = useState<string | null>(null);
  const [appBusy, setAppBusy] = useState<string | null>(null);
  const [appNote, setAppNote] = useState<{text: string; ok: boolean} | null>(null);
  const [uninstallArm, setUninstallArm] = useState<string | null>(null);
  const [toolBusy, setToolBusy] = useState<string | null>(null);
  const [toolOut, setToolOut] = useState<{title: string; text: string; ok: boolean} | null>(null);
  const [sysApps, setSysApps] = useState<string[] | null>(null);
  const [sysRunning, setSysRunning] = useState<Set<string>>(new Set());
  const [runningApps, setRunningApps] = useState<string[] | null>(null);
  const [rebootArmed, setRebootArmed] = useState(false);
  const [cmdText, setCmdText] = useState(CMD_PRESETS[0]);
  const [cmdOut, setCmdOut] = useState<string | null>(null);
  const [cmdBusy, setCmdBusy] = useState(false);
  const [debloatSel, setDebloatSel] = useState<Set<string>>(new Set());
  const [debloatShowAll, setDebloatShowAll] = useState(false);
  const [debloatArmed, setDebloatArmed] = useState(false);
  const [debloatBusy, setDebloatBusy] = useState(false);
  const [remapButtonId, setRemapButtonId] = useState<string>(REMOTE_BUTTON_TARGETS[0].id);
  const [remapAppId, setRemapAppId] = useState<string>('app.vegatube.main');
  const [activeRemaps, setActiveRemaps] = useState<Record<string, RemapEntry>>({});

  const base = pair.host ? `http://${pair.host}:${BRIDGE_PORT}` : null;

  const mountedRef = useRef(true);
  const pairStatusRef = useRef(pair.status);
  pairStatusRef.current = pair.status;
  const pairGenRef = useRef(0);
  const installGenRef = useRef(0);
  const hubGenRef = useRef(0);
  const updateAllGenRef = useRef(0);
  const intervalsRef = useRef<Set<ReturnType<typeof setInterval>>>(new Set());
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const activityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const updateAllDoneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sleepResolversRef = useRef<Set<() => void>>(new Set());
  const pairPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const installPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hubPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const trackInterval = useCallback((fn: () => void, ms: number) => {
    const id = setInterval(fn, ms);
    intervalsRef.current.add(id);
    return id;
  }, []);
  const stopInterval = useCallback((id: ReturnType<typeof setInterval> | null | undefined) => {
    if (id == null) return;
    clearInterval(id);
    intervalsRef.current.delete(id);
  }, []);
  const trackTimeout = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timeoutsRef.current.delete(id);
      fn();
    }, ms);
    timeoutsRef.current.add(id);
    return id;
  }, []);
  const stopTimeout = useCallback((id: ReturnType<typeof setTimeout> | null | undefined) => {
    if (id == null) return;
    clearTimeout(id);
    timeoutsRef.current.delete(id);
  }, []);

  useEffect(() => {
    if (!introDone || menuReady) return;
    const id = trackTimeout(() => setMenuReady(true), 48);
    return () => stopTimeout(id);
  }, [introDone, menuReady, trackTimeout, stopTimeout]);

  const sleep = useCallback(
    (ms: number) =>
      new Promise<void>(resolve => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          sleepResolversRef.current.delete(done);
          if (timer !== null) stopTimeout(timer);
          resolve();
        };
        sleepResolversRef.current.add(done);
        timer = trackTimeout(done, ms);
      }),
    [stopTimeout, trackTimeout],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sleepResolversRef.current.forEach(done => done());
      sleepResolversRef.current.clear();
      intervalsRef.current.forEach(clearInterval);
      intervalsRef.current.clear();
      timeoutsRef.current.forEach(clearTimeout);
      timeoutsRef.current.clear();
    };
  }, []);

  const apps = useMemo(() => {
    const all = catalog?.apps ?? [];
    return [...all].sort((a, b) => {
      if (a.id === HUB_APP_ID) return 1;
      if (b.id === HUB_APP_ID) return -1;
      return 0;
    });
  }, [catalog]);

  const selected = useMemo(
    () => apps.find(a => a.id === selectedId) ?? null,
    [apps, selectedId],
  );

  const appState = useCallback(
    (a: HubApp): 'install' | 'update' | 'current' => {
      if (!installed.has(a.id)) {
        return 'install';
      }
      const v = versions[a.id];
      return v !== undefined && versionCmp(v, a.version ?? '') === 0 ? 'current' : 'update';
    },
    [installed, versions],
  );

  const updatable = useMemo(() => apps.filter(a => appState(a) === 'update'), [apps, appState]);
  const syncing = pair.status === 'paired' && !statusKnown;

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = apps.filter(a => {
      if (!matchesCategory(a, category, installed, favorites, appState(a) === 'update')) {
        return false;
      }
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q) ||
        (a.summary ?? '').toLowerCase().includes(q) ||
        (a.description ?? '').toLowerCase().includes(q) ||
        (a.tags ?? []).some(t => t.toLowerCase().includes(q))
      );
    });
    if (sortMode === 'name') {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sortMode === 'updated') {
      return [...list].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
    }
    if (sortMode === 'installed') {
      const rank = (a: HubApp) => {
        const st = appState(a);
        return st === 'update' ? 0 : st === 'current' ? 1 : 2;
      };
      return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
    }
    return list;
  }, [apps, query, category, installed, favorites, appState, sortMode]);

  const cycleSortMode = useCallback(() => {
    setSortMode(prev => {
      const idx = SORT_MODES.findIndex(m => m.id === prev);
      return SORT_MODES[(idx + 1) % SORT_MODES.length].id;
    });
  }, []);

  const bridgeFetch = useCallback(
    async (p: string, opts: RequestInit = {}) => {
      if (!base) throw new Error('no bridge host');
      const res = await fetch(`${base}${p}`, {
        ...opts,
        headers: {
          'Content-Type': 'application/json',
          ...(pair.token ? {'X-FYAISA-Token': pair.token} : {}),
          'X-FYAISA-App': HUB_APP_ID,
          ...(opts.headers || {}),
        },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      return body;
    },
    [base, pair.token],
  );

  const pairFetch = useCallback(
    async (host: string, p: string, opts: RequestInit = {}) => {
      const res = await fetch(`http://${host}:${BRIDGE_PORT}${p}`, {
        ...opts,
        headers: {
          'Content-Type': 'application/json',
          ...(pair.token ? {'X-FYAISA-Token': pair.token} : {}),
          'X-FYAISA-App': HUB_APP_ID,
          ...(opts.headers || {}),
        },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      return body;
    },
    [pair.token],
  );

  const pairWithHost = useCallback(
    async (rawHost: string) => {
      const gen = ++pairGenRef.current;
      const live = () => mountedRef.current && gen === pairGenRef.current;
      if (pairPollRef.current) stopInterval(pairPollRef.current);
      pairPollRef.current = null;
      const host = normalizeHost(rawHost);
      if (!hostFilled(host)) {
        if (live()) {
          setPair(p => ({...p, status: 'error', message: 'Enter your computer’s address first'}));
        }
        return;
      }
      const url = `http://${host}:${BRIDGE_PORT}`;
      try {
        if (live()) {
          setPair(p => ({...p, host, status: 'requesting', message: 'Requesting code…'}));
        }
        try {
          const res = await fetch(`${url}/ping`);
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
        } catch (e: any) {
          if (live()) {
            setPair(p => ({
              ...p,
              status: 'error',
              message: `ElevSH unreachable at ${url} (${e?.message || e}). Start \`fyaisa connect --lan\` on the PC.`,
            }));
          }
          return;
        }
        if (!live()) return;
        const reqRes = await pairFetch(host, '/pair/request', {method: 'POST'});
        const {code, autoApproved} = reqRes;
        if (!live()) return;
        if (autoApproved) {
          const ok = await pairFetch(host, '/pair/approve', {
            method: 'POST',
            body: JSON.stringify({code, device: 'fyaisa-app', appId: HUB_APP_ID}),
          });
          if (!live()) return;
          await savePair({host, token: ok.token});
          setJobError(null);
          setPair(p => ({
            ...p,
            host,
            token: ok.token,
            status: 'paired',
            message: 'Connected automatically',
          }));
          const info = await describePc(new Fyaisa(host, ok.token, BRIDGE_PORT, HUB_APP_ID));
          if (live()) setPcInfo(info);
          return;
        }
        setPair(p => ({...p, host, code, status: 'awaiting', message: `On the PC: fyaisa approve ${code}`}));
        let polling = false;
        const iv = trackInterval(async () => {
          if (!live() || polling) return;
          polling = true;
          try {
            const st = await pairFetch(host, `/pair/status?code=${code}`);
            if (!live()) return;
            if (st.approved) {
              stopInterval(iv);
              pairPollRef.current = null;
              const ok = await pairFetch(host, '/pair/approve', {
                method: 'POST',
                body: JSON.stringify({code, device: 'fyaisa-app', appId: HUB_APP_ID}),
              });
              if (!live()) return;
              await savePair({host, token: ok.token});
              setJobError(null);
              setPair(p => ({
                ...p,
                host,
                token: ok.token,
                status: 'paired',
                message: 'Connected',
              }));
              console.info('[FYAISA] paired with bridge');
              const info = await describePc(new Fyaisa(host, ok.token, BRIDGE_PORT, HUB_APP_ID));
              if (live()) setPcInfo(info);
            }
          } catch (e: any) {
            if (!live()) return;
            stopInterval(iv);
            pairPollRef.current = null;
            setPair(p => ({...p, status: 'error', message: e.message}));
          } finally {
            polling = false;
          }
        }, PAIR_POLL_MS);
        pairPollRef.current = iv;
      } catch (e: any) {
        if (live()) {
          setPair(p => ({...p, status: 'error', message: e.message}));
        }
      }
    },
    [pairFetch, stopInterval, trackInterval],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await loadPair();
      if (cancelled) return;
      if (!saved) {
        console.info('[FYAISA] no saved pairing');
        try {
          const res = await fetch(`http://127.0.0.1:${BRIDGE_PORT}/ping`);
          if (res.ok && !cancelled) {
            console.info('[FYAISA] discovered ElevSH on 127.0.0.1 — auto-pairing');
            setPair(p => ({...p, host: '127.0.0.1', message: 'ElevSH found on this PC — pairing…'}));
            void pairWithHost('127.0.0.1');
          }
        } catch {
          // No tunnel; the manual address box is the fallback.
        }
        return;
      }
      console.info('[FYAISA] restoring saved pairing');
      setPair(p => ({
        ...p,
        host: saved.host,
        token: saved.token,
        status: 'paired',
        message: 'Connected',
      }));
      try {
        const fy = new Fyaisa(saved.host, saved.token, BRIDGE_PORT, HUB_APP_ID);
        await fy.catalog();
        if (!cancelled) {
          setPcInfo(await describePc(fy));
        }
      } catch (e: any) {
        if (e instanceof FyaisaError && e.status === 401) {
          console.warn('[FYAISA] saved token rejected by bridge — clearing pairing');
          await clearPair();
          if (!cancelled) {
            setPair(p => ({
              ...p,
              token: null,
              status: 'idle',
              message: 'Pairing expired — pair again',
            }));
          }
        } else {
          console.info('[FYAISA] bridge unreachable during restore check (ElevSH offline?)');
          if (!cancelled) {
            setPcInfo('ElevSH offline right now');
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pairWithHost]);

  useEffect(() => {
    if (pair.status !== 'paired') {
      setAccess(null);
      setPairReqs(null);
      setActiveRemaps({});
      return;
    }
    let dead = false;
    const refresh = async () => {
      try {
        const [a, pr, st] = await Promise.all([
          bridgeFetch('/access'),
          bridgeFetch('/pair/pending'),
          bridgeFetch('/status').catch(() => null),
        ]);
        if (!dead) {
          setAccess(a.apps || []);
          setPairReqs(pr.pairings || []);
          if (st && st.remaps && typeof st.remaps === 'object') {
            setActiveRemaps(st.remaps);
          }
        }
      } catch {
        // Bridge offline; keep last snapshot.
      }
    };
    refresh();
    const iv = setInterval(refresh, 6000);
    return () => {
      dead = true;
      clearInterval(iv);
    };
  }, [pair.status, bridgeFetch]);

  const refreshInstalled = useCallback(async () => {
    if (pair.status !== 'paired') {
      return;
    }
    try {
      const r = await bridgeFetch('/vega', {
        method: 'POST',
        body: JSON.stringify({args: ['device', 'installed-apps'], timeoutMs: 30000}),
      });
      const out = String(r.stdout || '').trim();
      if (!r.ok || !out) {
        return;
      }
      if (!mountedRef.current || pairStatusRef.current !== 'paired') return;
      setInstalled(
        new Set(
          out
            .split('\n')
            .map((l: string) => l.trim())
            .filter((l: string) => l.length > 0),
        ),
      );
    } catch {
      // Bridge offline; buttons keep the last state.
    } finally {
      if (mountedRef.current && pairStatusRef.current === 'paired') {
        setInstalledLoaded(true);
      }
    }
  }, [pair.status, bridgeFetch]);

  const activePollingRef = useRef(false);
  const bumpActivity = useCallback(() => {
    if (!mountedRef.current) return;
    activePollingRef.current = true;
    if (activityTimerRef.current !== null) stopTimeout(activityTimerRef.current);
    activityTimerRef.current = trackTimeout(() => {
      activityTimerRef.current = null;
      activePollingRef.current = false;
    }, 60000);
  }, [stopTimeout, trackTimeout]);

  useEffect(() => {
    setInstalledLoaded(false);
    setStatusKnown(false);
    if (pair.status !== 'paired') {
      return;
    }
    refreshInstalled();
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const schedule = () => {
      if (intervalId) stopInterval(intervalId);
      intervalId = trackInterval(() => {
        if (mountedRef.current) refreshInstalled();
      }, activePollingRef.current ? 30000 : 120000);
    };
    schedule();
    const activityWatcher = trackInterval(() => {
      if (mountedRef.current) schedule();
    }, 60000);
    return () => {
      if (intervalId) stopInterval(intervalId);
      stopInterval(activityWatcher);
    };
  }, [pair.status, refreshInstalled, stopInterval, trackInterval]);

  const refreshVersions = useCallback(
    async (ids: string[]) => {
      if (pair.status !== 'paired' || !ids.length) {
        return;
      }
      const found: Record<string, string> = {};
      for (let i = 0; i < ids.length; i += 3) {
        const batch = ids.slice(i, i + 3);
        const got = await Promise.all(
          batch.map(async (id): Promise<[string, string | null]> => {
            try {
              const r = await bridgeFetch('/vega', {
                method: 'POST',
                body: JSON.stringify({
                  args: ['device', 'run-cmd', '--command', `vpm info ${id} --package`],
                  timeoutMs: 30000,
                }),
              });
              const m = /^\s*version:\s*(\S+)/m.exec(`${r.stdout || ''}\n${r.stderr || ''}`);
              return [id, m ? m[1] : null];
            } catch {
              return [id, null];
            }
          }),
        );
        for (const [id, v] of got) {
          if (v) {
            found[id] = v;
          }
        }
      }
      if (!mountedRef.current || pairStatusRef.current !== 'paired') return;
      setVersions(prev => {
        const next = {...prev};
        for (const id of ids) {
          delete next[id];
        }
        return {...next, ...found};
      });
    },
    [pair.status, bridgeFetch],
  );

  const installedKey = useMemo(
    () => apps.filter(a => installed.has(a.id)).map(a => a.id).join(','),
    [apps, installed],
  );
  useEffect(() => {
    if (pair.status !== 'paired') {
      setVersions({});
      setStatusKnown(false);
      return;
    }
    if (!installedLoaded) {
      return;
    }
    if (!installedKey) {
      setVersions({});
      setStatusKnown(true);
      return;
    }
    let cancelled = false;
    refreshVersions(installedKey.split(',')).finally(() => {
      if (!cancelled && mountedRef.current) {
        setStatusKnown(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [installedKey, versionsTick, pair.status, installedLoaded, refreshVersions]);

  useEffect(() => {
    const iv = trackInterval(() => setVersionsTick(t => t + 1), 5 * 60 * 1000);
    return () => stopInterval(iv);
  }, [trackInterval, stopInterval]);

  const startPairing = useCallback(() => pairWithHost(pair.host || ''), [pairWithHost, pair.host]);

  const discoverBridge = useCallback(async () => {
    setPair(p => ({...p, status: 'requesting', message: 'Looking for ElevSH…'}));
    const candidates = ['127.0.0.1'];
    try {
      const saved = await loadPair();
      const remembered = normalizeHost(saved?.host || '');
      if (remembered && remembered !== candidates[0]) candidates.push(remembered);
    } catch {
      // ignore
    }

    for (const host of candidates) {
      if (!mountedRef.current) return;
      let deadlineId: ReturnType<typeof setTimeout> | null = null;
      const ok = await Promise.race([
        fetch(`http://${host}:${BRIDGE_PORT}/ping`)
          .then(r => r.ok)
          .catch(() => false),
        new Promise<boolean>(resolve => {
          deadlineId = trackTimeout(() => resolve(false), 2500);
        }),
      ]);
      stopTimeout(deadlineId);
      if (!mountedRef.current) return;
      if (!ok) continue;
      console.info(`[FYAISA] discovered ElevSH on ${host}`);
      await pairWithHost(host);
      return;
    }

    if (mountedRef.current) {
      setPair(p => ({
        ...p,
        status: 'error',
        message:
          'No ElevSH found. On the PC run `fyaisa connect --lan`; if the TV is not linked to the Vega CLI, type the "reachable http://..." address it prints below.',
      }));
    }
  }, [pairWithHost, stopTimeout, trackTimeout]);

  const startInstallJob = useCallback(
    async (item: QueuedInstall, onDone?: () => void) => {
      const gen = ++installGenRef.current;
      const live = () => mountedRef.current && gen === installGenRef.current;
      if (installPollRef.current) stopInterval(installPollRef.current);
      installPollRef.current = null;
      bumpActivity();
      setJobError(null);
      try {
        const bodyPayload: Record<string, any> = {appId: item.appId};
        if (item.patch) bodyPayload.patch = true;
        if (item.remapTarget) bodyPayload.remapTarget = item.remapTarget;
        const {jobId} = await bridgeFetch('/install', {
          method: 'POST',
          body: JSON.stringify(bodyPayload),
        });
        if (!live()) return;
        setPair(p => ({
          ...p,
          job: {id: jobId, appId: item.appId, status: 'queued', log: []},
          message: item.label,
        }));
        let polling = false;
        const iv = trackInterval(async () => {
          if (!live() || polling) return;
          polling = true;
          try {
            const job = await bridgeFetch(`/job?id=${jobId}`);
            if (!live()) return;
            setPair(p => ({...p, job}));
            if (['done', 'error'].includes(job.status)) {
              stopInterval(iv);
              installPollRef.current = null;
              if (job.status === 'done') {
                setStatusKnown(false);
                refreshInstalled();
                setVersionsTick(t => t + 1);
                bridgeFetch('/status')
                  .then(st => {
                    if (live() && st?.remaps) setActiveRemaps(st.remaps);
                  })
                  .catch(() => {});
              } else {
                setJobError(`Install failed for ${item.appId}`);
              }
              onDone?.();
            }
          } catch (e: any) {
            if (!live()) return;
            stopInterval(iv);
            installPollRef.current = null;
            setJobError(e?.message || String(e));
            onDone?.();
          } finally {
            polling = false;
          }
        }, PAIR_POLL_MS);
        installPollRef.current = iv;
      } catch (e: any) {
        if (live()) {
          setJobError(e?.message || String(e));
          onDone?.();
        }
      }
    },
    [bridgeFetch, refreshInstalled, bumpActivity, stopInterval, trackInterval],
  );

  const activeJobRunning =
    !!pair.job && ['queued', 'building', 'installing'].includes(pair.job.status);

  const requestInstall = useCallback(
    (
      appId: string,
      opts: {patch?: boolean; remapTarget?: {for: string; name?: string}} = {},
    ) => {
      if (pair.status !== 'paired') {
        setJobError('Not paired with ElevSH — set it up in FYAISA → ElevSH first');
        return;
      }
      const label = opts.remapTarget
        ? `Remapping ${opts.remapTarget.name || opts.remapTarget.for} -> ${appId}…`
        : `Installing ${appId}…`;
      const item: QueuedInstall = {appId, label, ...opts};
      if (activeJobRunning) {
        setInstallQueue(q => {
          if (q.some(x => x.appId === appId && !opts.remapTarget)) return q;
          return [...q, item];
        });
        return;
      }
      void startInstallJob(item);
    },
    [pair.status, activeJobRunning, startInstallJob],
  );

  // Drain sequential install queue when the current job finishes.
  useEffect(() => {
    if (activeJobRunning || installQueue.length === 0 || pair.status !== 'paired') {
      return;
    }
    const [next, ...rest] = installQueue;
    setInstallQueue(rest);
    void startInstallJob(next);
  }, [activeJobRunning, installQueue, pair.status, startInstallJob]);

  const updateHub = useCallback(async () => {
    const gen = ++hubGenRef.current;
    const live = () => mountedRef.current && gen === hubGenRef.current;
    if (hubPollRef.current) stopInterval(hubPollRef.current);
    hubPollRef.current = null;
    bumpActivity();
    setJobError(null);
    try {
      const {jobId} = await bridgeFetch('/install', {
        method: 'POST',
        body: JSON.stringify({appId: HUB_APP_ID}),
      });
      if (!live()) return;
      setPair(p => ({
        ...p,
        job: {id: jobId, appId: HUB_APP_ID, status: 'queued', log: []},
        message: `Updating FYAISA hub to v${hubUpdateVersion}…`,
      }));
      let polling = false;
      const iv = trackInterval(async () => {
        if (!live() || polling) return;
        polling = true;
        try {
          const job = await bridgeFetch(`/job?id=${jobId}`);
          if (!live()) return;
          setPair(p => ({...p, job}));
          if (job.status === 'done') {
            stopInterval(iv);
            hubPollRef.current = null;
            setHubUpdateAvailable(false);
            setHubUpdateVersion(null);
            setPair(p => ({...p, message: 'FYAISA hub updated — relaunch to apply.'}));
          } else if (job.status === 'error') {
            stopInterval(iv);
            hubPollRef.current = null;
            setJobError('Hub update failed.');
          }
        } catch (e: any) {
          if (!live()) return;
          stopInterval(iv);
          hubPollRef.current = null;
          setJobError(e?.message || String(e));
        } finally {
          polling = false;
        }
      }, PAIR_POLL_MS);
      hubPollRef.current = iv;
    } catch (e: any) {
      if (live()) {
        setJobError(e?.message || String(e));
      }
    }
  }, [bridgeFetch, hubUpdateVersion, bumpActivity, stopInterval, trackInterval]);

  const runUpdateAll = useCallback(async () => {
    if (pair.status !== 'paired') {
      setJobError('Not paired with ElevSH — set it up in FYAISA → ElevSH first');
      return;
    }
    if (updateAll || !updatable.length) {
      return;
    }
    const gen = ++updateAllGenRef.current;
    const live = () => mountedRef.current && gen === updateAllGenRef.current;
    bumpActivity();
    setJobError(null);
    setUpdateAll({done: 0, total: updatable.length, current: ''});
    try {
      for (let i = 0; i < updatable.length; i++) {
        if (!live()) return;
        const a = updatable[i];
        setUpdateAll({done: i, total: updatable.length, current: a.name});
        const {jobId} = await bridgeFetch('/install', {
          method: 'POST',
          body: JSON.stringify({appId: a.id}),
        });
        if (!live()) return;
        setPair(p => ({
          ...p,
          job: {id: jobId, appId: a.id, status: 'queued', log: []},
          message: `Updating ${a.name}…`,
        }));
        for (;;) {
          await sleep(PAIR_POLL_MS);
          if (!live()) return;
          const job = await bridgeFetch(`/job?id=${jobId}`);
          if (!live()) return;
          setPair(p => ({...p, job}));
          if (job.status === 'done') {
            break;
          }
          if (job.status === 'error') {
            setJobError(`Update failed for ${a.name} (continuing with the rest)`);
            break;
          }
        }
      }
      if (live()) {
        setUpdateAll({done: updatable.length, total: updatable.length, current: ''});
      }
    } catch (e: any) {
      if (live()) {
        setJobError(e?.message || String(e));
      }
    } finally {
      if (live()) {
        if (updateAllDoneTimerRef.current !== null) stopTimeout(updateAllDoneTimerRef.current);
        updateAllDoneTimerRef.current = trackTimeout(() => {
          updateAllDoneTimerRef.current = null;
          if (mountedRef.current) setUpdateAll(null);
        }, 4000);
        setStatusKnown(false);
        refreshInstalled();
        setVersionsTick(t => t + 1);
      }
    }
  }, [
    pair.status,
    updatable,
    bridgeFetch,
    refreshInstalled,
    updateAll,
    bumpActivity,
    sleep,
    stopTimeout,
    trackTimeout,
  ]);

  const openApp = useCallback(
    async (appId: string) => {
      if (pair.status !== 'paired') return;
      setAppBusy(`Opening ${appId}…`);
      setAppNote(null);
      try {
        const r = await bridgeFetch('/launch', {
          method: 'POST',
          body: JSON.stringify({appId}),
        });
        setAppNote({
          text: r.ok ? `Opened ${appId} on the Fire TV.` : `Could not open ${appId}.`,
          ok: !!r.ok,
        });
      } catch (e: any) {
        setAppNote({text: e?.message || String(e), ok: false});
      } finally {
        setAppBusy(null);
      }
    },
    [pair.status, bridgeFetch],
  );

  const uninstallApp = useCallback(
    async (appId: string) => {
      if (pair.status !== 'paired') return;
      if (uninstallArm !== appId) {
        setUninstallArm(appId);
        setAppNote({text: `Tap Uninstall again to remove ${appId} from the Fire TV.`, ok: true});
        return;
      }
      setUninstallArm(null);
      bumpActivity();
      setAppBusy(`Removing ${appId}…`);
      setAppNote(null);
      try {
        const r = await bridgeFetch('/uninstall', {
          method: 'POST',
          body: JSON.stringify({appId}),
        });
        setAppNote({
          text: r.ok ? `Removed ${appId}.` : `Could not remove ${appId}.`,
          ok: !!r.ok,
        });
        if (r.ok) {
          setStatusKnown(false);
          refreshInstalled();
          setVersionsTick(t => t + 1);
        }
      } catch (e: any) {
        setAppNote({text: e?.message || String(e), ok: false});
      } finally {
        setAppBusy(null);
      }
    },
    [pair.status, uninstallArm, bridgeFetch, refreshInstalled, bumpActivity],
  );

  const decideAccess = useCallback(
    async (appId: string, decision: 'allow' | 'deny' | 'revoke') => {
      try {
        await bridgeFetch('/access', {
          method: 'POST',
          body: JSON.stringify({appId, decision}),
        });
        console.info(`[FYAISA] ElevSH access ${decision}: ${appId}`);
      } catch (e: any) {
        console.error(`[FYAISA] access update failed: ${e.message}`);
      }
    },
    [bridgeFetch],
  );

  const approvePairing = useCallback(
    async (code: string) => {
      try {
        await bridgeFetch('/pair/approve', {
          method: 'POST',
          body: JSON.stringify({code, device: 'fyaisa-app'}),
        });
        console.info('[FYAISA] ElevSH pairing approved from the TV');
      } catch (e: any) {
        console.error(`[FYAISA] approve failed: ${e.message}`);
      }
    },
    [bridgeFetch],
  );

  const runVega = useCallback(
    (args: string[], timeoutMs: number = 30000) =>
      bridgeFetch('/vega', {method: 'POST', body: JSON.stringify({args, timeoutMs})}),
    [bridgeFetch],
  );

  const showDeviceInfo = useCallback(async () => {
    setToolBusy('Reading device info…');
    try {
      const r = await runVega(['device', 'info']);
      setToolOut({title: 'Device info', text: vegaText(r), ok: !!r.ok});
    } catch (e: any) {
      setToolOut({title: 'Device info', text: e?.message || String(e), ok: false});
    } finally {
      setToolBusy(null);
    }
  }, [runVega]);

  const rebootDevice = useCallback(async () => {
    if (!rebootArmed) {
      setRebootArmed(true);
      setToolOut({
        title: 'Reboot',
        text: 'Tap “Reboot Fire TV” once more to confirm. The stick drops off for a minute or so.',
        ok: true,
      });
      return;
    }
    setRebootArmed(false);
    setToolBusy('Rebooting…');
    try {
      const r = await runVega(['device', 'reboot'], 20000);
      setToolOut({title: 'Reboot', text: vegaText(r), ok: !!r.ok});
    } catch (e: any) {
      setToolOut({
        title: 'Reboot',
        text: `Sent. The Fire TV is restarting (${e?.message || e}).`,
        ok: true,
      });
    } finally {
      setToolBusy(null);
    }
  }, [rebootArmed, runVega]);

  const loadSystemApps = useCallback(async () => {
    setSysApps(null);
    setSysRunning(new Set());
    setToolBusy('Reading installed apps…');
    try {
      const [inst, run] = await Promise.all([
        runVega(['device', 'installed-apps']),
        runVega(['device', 'running-apps']).catch(() => null),
      ]);
      const ids = (s: string) =>
        String(s || '')
          .split('\n')
          .map(l => l.trim())
          .filter(Boolean)
          .sort();
      setSysApps(ids(inst.stdout));
      if (run) setSysRunning(new Set(ids(run.stdout)));
    } catch (e: any) {
      setSysApps([]);
      setToolOut({title: 'Installed apps', text: e?.message || String(e), ok: false});
    } finally {
      setToolBusy(null);
    }
  }, [runVega]);

  const launchApp = useCallback(
    async (appId: string) => {
      setToolBusy(`Opening ${appId}…`);
      try {
        const r = await runVega(['device', 'launch-app', '--appName', appId]);
        setToolOut({title: `Open ${appId}`, text: vegaText(r), ok: !!r.ok});
        if (r.ok) setSysRunning(prev => new Set(prev).add(appId));
      } catch (e: any) {
        setToolOut({title: `Open ${appId}`, text: e?.message || String(e), ok: false});
      } finally {
        setToolBusy(null);
      }
    },
    [runVega],
  );

  const loadRunningApps = useCallback(async () => {
    setRunningApps(null);
    setToolBusy('Reading running apps…');
    try {
      const r = await runVega(['device', 'running-apps']);
      setRunningApps(
        String(r.stdout || '')
          .split('\n')
          .map((l: string) => l.trim())
          .filter(Boolean)
          .sort(),
      );
    } catch (e: any) {
      setRunningApps([]);
      setToolOut({title: 'Running apps', text: e?.message || String(e), ok: false});
    } finally {
      setToolBusy(null);
    }
  }, [runVega]);

  const terminateApp = useCallback(
    async (appId: string) => {
      setToolBusy(`Stopping ${appId}…`);
      try {
        const r = await runVega(['device', 'terminate-app', '--appName', appId]);
        setToolOut({title: `Stop ${appId}`, text: vegaText(r), ok: !!r.ok});
        if (r.ok) setRunningApps(prev => (prev ? prev.filter(a => a !== appId) : prev));
      } catch (e: any) {
        setToolOut({title: `Stop ${appId}`, text: e?.message || String(e), ok: false});
      } finally {
        setToolBusy(null);
      }
    },
    [runVega],
  );

  const runTerminal = useCallback(async () => {
    const cmd = cmdText.trim();
    if (!cmd) return;
    setCmdBusy(true);
    setCmdOut(null);
    try {
      const r = await runVega(['device', 'run-cmd', '--command', cmd]);
      setCmdOut(vegaText(r));
    } catch (e: any) {
      setCmdOut(e?.message || String(e));
    } finally {
      setCmdBusy(false);
    }
  }, [cmdText, runVega]);

  const loadDebloat = useCallback(
    async (selectPreset = false) => {
      setSysApps(null);
      setToolBusy('Reading installed apps…');
      try {
        const r = await runVega(['device', 'installed-apps']);
        const ids = String(r.stdout || '')
          .split('\n')
          .map((l: string) => l.trim())
          .filter(Boolean)
          .sort();
        setSysApps(ids);
        if (selectPreset) {
          const present = new Set(ids);
          setDebloatSel(
            new Set(DEBLOAT_PRESET.filter(p => present.has(p.id)).map(p => p.id)),
          );
        }
      } catch (e: any) {
        setSysApps([]);
        setToolOut({title: 'Installed apps', text: e?.message || String(e), ok: false});
      } finally {
        setToolBusy(null);
      }
    },
    [runVega],
  );

  const toggleDebloat = useCallback((id: string) => {
    setDebloatArmed(false);
    setDebloatSel(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const applyDebloatPreset = useCallback(() => {
    setDebloatArmed(false);
    const present = new Set(sysApps ?? []);
    setDebloatSel(new Set(DEBLOAT_PRESET.filter(p => present.has(p.id)).map(p => p.id)));
  }, [sysApps]);

  const clearDebloat = useCallback(() => {
    setDebloatArmed(false);
    setDebloatSel(new Set());
  }, []);

  const removeDebloatSelected = useCallback(async () => {
    if (debloatBusy) return;
    const ids = [...debloatSel];
    if (!ids.length) return;
    if (!debloatArmed) {
      setDebloatArmed(true);
      setToolOut({
        title: 'De-bloat',
        text:
          `Tap “Remove” again to uninstall ${ids.length} ` +
          `app${ids.length === 1 ? '' : 's'}. The stick keeps working, and ` +
          `anything here can be reinstalled from the Appstore.`,
        ok: true,
      });
      return;
    }
    setDebloatArmed(false);
    setDebloatBusy(true);
    bumpActivity();
    const removed: string[] = [];
    const failed: string[] = [];
    for (const id of ids) {
      setToolBusy(`Removing ${DEBLOAT_PRESET_MAP.get(id) || id}…`);
      try {
        const r = await bridgeFetch('/uninstall', {
          method: 'POST',
          body: JSON.stringify({appId: id}),
        });
        (r.ok ? removed : failed).push(id);
      } catch {
        failed.push(id);
      }
    }
    setToolBusy(null);
    setDebloatBusy(false);
    setToolOut({
      title: 'De-bloat',
      text:
        `Removed ${removed.length} app${removed.length === 1 ? '' : 's'}` +
        (failed.length
          ? ` · ${failed.length} still there: ${failed.join(', ')}`
          : '.'),
      ok: failed.length === 0,
    });
    await loadDebloat(false);
    setDebloatSel(new Set(failed));
    refreshInstalled();
    setVersionsTick(t => t + 1);
  }, [debloatBusy, debloatSel, debloatArmed, bridgeFetch, loadDebloat, refreshInstalled, bumpActivity]);

  useEffect(() => {
    if (selectedId === '__systemapps__') loadSystemApps();
    else if (selectedId === '__runningapps__') loadRunningApps();
    else if (selectedId === '__debloat__') loadDebloat(true);
    else if (selectedId === '__terminal__') setCmdOut(null);
  }, [selectedId, loadSystemApps, loadRunningApps, loadDebloat]);

  useEffect(() => {
    setUninstallArm(null);
    setAppNote(null);
  }, [selectedId]);

  const splashHiddenRef = useRef(false);
  const hideSplash = useCallback(() => {
    if (splashHiddenRef.current) {
      return;
    }
    splashHiddenRef.current = true;
    hideSplashScreenCallback();
  }, [hideSplashScreenCallback]);

  const loadCatalog = useCallback(
    async (quiet = false) => {
      if (!quiet && mountedRef.current) {
        setLoading(true);
        setError(null);
      }
      let abortTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        const controller = new AbortController();
        abortTimer = trackTimeout(() => controller.abort(), 15000);
        const res = await fetch(CATALOG_URL, {signal: controller.signal});
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = (await res.json()) as Catalog;
        if (!data || !Array.isArray(data.apps)) {
          throw new Error('malformed catalog');
        }
        if (!mountedRef.current) return;
        setCatalog(data);
        setUsingCache(false);
        setError(null);
        void saveCachedCatalog(data);
        console.info(`[FYAISA] catalog loaded: ${data.apps.length} app(s)`);
      } catch (e: any) {
        const msg = (e && e.message) || String(e);
        console.error(`[FYAISA] catalog fetch failed: ${msg}`);
        if (!quiet && mountedRef.current) {
          setError(msg);
          const cached = await loadCachedCatalog();
          if (mountedRef.current) {
            if (cached) {
              setCatalog(cached);
              setUsingCache(true);
            } else {
              setCatalog(FALLBACK_CATALOG);
              setUsingCache(false);
            }
          }
        }
      } finally {
        stopTimeout(abortTimer);
        if (mountedRef.current) {
          if (!quiet) setLoading(false);
          hideSplash();
        }
      }
    },
    [hideSplash, stopTimeout, trackTimeout],
  );

  useEffect(() => {
    const hubEntry = (catalog?.apps ?? []).find(a => a.id === HUB_APP_ID);
    const version = hubEntry?.version;
    const available = !!version && versionCmp(version, HUB_VERSION) > 0;
    setHubUpdateAvailable(available);
    setHubUpdateVersion(available ? version! : null);
  }, [catalog]);

  useEffect(() => {
    loadCatalog();
    const iv = trackInterval(() => {
      if (mountedRef.current) loadCatalog(true);
    }, 10 * 60 * 1000);
    return () => stopInterval(iv);
  }, [loadCatalog, stopInterval, trackInterval]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screenshotPreview) {
        setScreenshotPreview(null);
        return true;
      }
      if (!introDone) {
        onIntroDone();
        return true;
      }
      if (!menuReady) {
        return true;
      }
      if (keyboardOpen) {
        setKeyboardOpen(false);
        return true;
      }
      if (selectedId === null) return false;
      if (TOOL_SCREENS.has(selectedId)) {
        setSelectedId('__connect__');
      } else if (selectedId.startsWith('__')) {
        setSelectedId(null);
      } else {
        setSelectedId('__apps__');
      }
      return true;
    });
    return () => sub.remove();
  }, [selectedId, keyboardOpen, introDone, menuReady, onIntroDone, screenshotPreview]);

  if (!introDone) {
    return <Intro onFirstFrame={hideSplash} onDone={onIntroDone} />;
  }
  if (!menuReady) {
    return null;
  }

  if (showFirstRun) {
    return (
      <Tutorial
        onFinish={dismissFirstRun}
        onOpenElevsh={() => {
          dismissFirstRun();
          setSelectedId('__connect__');
        }}
      />
    );
  }

  if (screenshotPreview) {
    return (
      <View style={styles.previewOverlay}>
        <Image
          source={{uri: screenshotPreview}}
          style={styles.previewImage}
          onError={() => setScreenshotPreview(null)}
        />
        <View style={styles.previewCaption}>
          <Text style={styles.previewTitle}>Screenshot preview</Text>
          <Pressable
            hasTVPreferredFocus
            focusable
            style={focusable(styles.previewCloseBtn)}
            onPress={() => setScreenshotPreview(null)}>
            <Text style={styles.previewCloseText}>Close preview</Text>
          </Pressable>
          <Text style={styles.previewHint}>OK or Back → return</Text>
        </View>
      </View>
    );
  }

  if (selectedId === null) {
    const remapCount = Object.keys(activeRemaps).length;
    const submenus = [
      {
        id: '__apps__',
        title: 'Apps & Games',
        summary: `Browse ${apps.length} homebrew apps & offline games${
          updatable.length > 0 ? ` · ${updatable.length} update${updatable.length === 1 ? '' : 's'} ready` : ''
        }${loading ? ' (refreshing…)' : ''}`,
      },
      {
        id: '__remap__',
        title: 'Remote Buttons',
        summary:
          remapCount > 0
            ? `${remapCount} remote button${remapCount === 1 ? '' : 's'} remapped — make YouTube/Netflix open VegaTube or any app`
            : 'Remap your Fire TV remote shortcut buttons (e.g. YouTube button -> VegaTube)',
      },
      {
        id: '__connect__',
        title: 'ElevSH',
        summary:
          pair.status === 'paired'
            ? `Connected to ${pair.host} — installs, permissions & power tools`
            : `Pair once with your PC (or run fyaisa service install) — ${pair.message}`,
      },
      {
        id: '__themes__',
        title: 'Themes',
        summary: `${theme.name} — ${
          theme.background === 'none' ? 'static' : `${theme.background} background`
        }, ${theme.buttonEffect} buttons`,
      },
      {
        id: '__about__',
        title: 'About & Tutorial',
        summary: `FYAISA v${HUB_VERSION} · Replay walkthrough, credits & license`,
      },
      ...(hubUpdateAvailable
        ? [
            {
              id: '__hubupdate__',
              title: 'Update FYAISA hub',
              summary: `New version v${hubUpdateVersion} available — install over ElevSH`,
            },
          ]
        : []),
    ];
    return (
      <Animated.View style={[styles.wrap, {opacity: pageOpacity}]}>
        <View style={styles.header}>
          <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}}>
            <Text style={styles.brand}>{catalog?.hub?.name ?? 'FYAISA'}</Text>
            <View
              style={[
                styles.badge,
                {
                  borderColor: pair.status === 'paired' ? resolved.success : resolved.border,
                },
              ]}>
              <Text
                style={[
                  styles.badgeText,
                  {
                    color: pair.status === 'paired' ? resolved.success : resolved.textMuted,
                  },
                ]}>
                {pair.status === 'paired' ? `ElevSH · ${pair.host}` : 'ElevSH offline'}
              </Text>
            </View>
          </View>
          {catalog?.hub?.tagline ? <Text style={styles.tagline}>{catalog.hub.tagline}</Text> : null}
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          {submenus.map((m, i) => (
            <Pressable
              key={m.id}
              hasTVPreferredFocus={i === 0}
              focusable
              style={({focused, pressed}) => [
                styles.row,
                focused && styles.rowFocused,
                focused && styles.focused,
                pressedMenuId === m.id && {transform: [{scale: 0.96}]},
                pressed && styles.controlPressed,
              ]}
              onPressIn={() => setPressedMenuId(m.id)}
              onPressOut={() => setPressedMenuId(prev => (prev === m.id ? null : prev))}
              onPress={() => {
                if (m.id === '__hubupdate__') {
                  updateHub();
                } else {
                  setSelectedId(m.id);
                }
              }}>
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>{m.title}</Text>
                <Text style={styles.rowSummary} numberOfLines={2}>
                  {m.summary}
                </Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          ))}
        </ScrollView>
      </Animated.View>
    );
  }

  if (selectedId === '__remap__') {
    const selectedTarget =
      REMOTE_BUTTON_TARGETS.find(t => t.id === remapButtonId) ?? REMOTE_BUTTON_TARGETS[0];
    const remapCandidates = apps.filter(a => a.id !== HUB_APP_ID);
    const chosenApp = remapCandidates.find(a => a.id === remapAppId) ?? remapCandidates[0] ?? null;
    const currentMapping = remapDisplay(activeRemaps[selectedTarget.id]);

    return (
      <Animated.View style={[styles.wrap, {opacity: pageOpacity}]}>
        <View style={styles.header}>
          <Text style={styles.brand}>Remote Buttons</Text>
          <Text style={styles.tagline}>
            Remap the app shortcut buttons on your Fire TV remote (like YouTube or
            Netflix) so pressing them launches VegaTube, Cinevega, or any FYAISA app.
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>1. Pick a Remote Button to Remap</Text>
            <Text style={styles.howtoBody}>
              Fire TV remote buttons launch hardwired package IDs. ElevSH rebuilds your
              chosen homebrew app under that package ID (version 99.99.99) so the physical
              remote button opens your homebrew app directly.
            </Text>
            <View style={[styles.chipRow, {marginTop: 14}]}>
              {REMOTE_BUTTON_TARGETS.map((t, i) => {
                const active = t.id === selectedTarget.id;
                const mapped = remapDisplay(activeRemaps[t.id]);
                return (
                  <Pressable
                    key={t.id}
                    hasTVPreferredFocus={i === 0}
                    focusable
                    style={({focused, pressed}) => [
                      styles.chip,
                      active && styles.chipOn,
                      focused && styles.focused,
                      pressed && styles.controlPressed,
                    ]}
                    onPress={() => {
                      setRemapButtonId(t.id);
                      if (t.recommendedAppId) setRemapAppId(t.recommendedAppId);
                    }}>
                    <Text style={[styles.chipText, active && styles.chipOnText]}>
                      {t.label}
                      {mapped ? ` -> ${mapped.appName}` : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.meta}>
              Target package: {selectedTarget.id} · {selectedTarget.hint}
            </Text>
            {currentMapping ? (
              <Text style={styles.successNote}>
                Currently remapped to {currentMapping.appName} ({currentMapping.appId}).
              </Text>
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              2. Pick the FYAISA App to Open When You Press {selectedTarget.label}
            </Text>
            <View style={[styles.chipRow, {marginTop: 10}]}>
              {remapCandidates.map(a => {
                const active = chosenApp?.id === a.id;
                const rec = selectedTarget.recommendedAppId === a.id;
                return (
                  <Pressable
                    key={a.id}
                    focusable
                    style={({focused, pressed}) => [
                      styles.chip,
                      active && styles.chipOn,
                      focused && styles.focused,
                      pressed && styles.controlPressed,
                    ]}
                    onPress={() => setRemapAppId(a.id)}>
                    <Text style={[styles.chipText, active && styles.chipOnText]}>
                      {a.name}
                      {rec ? ' ★' : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>3. Apply or Restore</Text>
            {pair.status === 'paired' && chosenApp ? (
              <>
                <Text style={styles.howtoBody}>
                  Ready to map the {selectedTarget.label} button ({selectedTarget.id}) to{' '}
                  {chosenApp.name}. Building takes about a minute on your PC.
                </Text>
                <View style={styles.detailActions}>
                  <Pressable
                    focusable
                    disabled={activeJobRunning}
                    style={focusable([styles.installBtn, activeJobRunning && styles.idleBtn])}
                    onPress={() =>
                      requestInstall(chosenApp.id, {
                        remapTarget: {
                          for: selectedTarget.id,
                          name: selectedTarget.label,
                        },
                      })
                    }>
                    <Text style={[styles.primaryButtonText, activeJobRunning && styles.idleText]}>
                      {activeJobRunning
                        ? `Building (${pair.job?.status})…`
                        : `Remap ${selectedTarget.label} -> ${chosenApp.name}`}
                    </Text>
                  </Pressable>

                  {(currentMapping || installed.has(selectedTarget.id)) && (
                    <>
                      <Pressable
                        focusable
                        disabled={!!appBusy}
                        style={focusable([styles.detailOpenBtn])}
                        onPress={() => openApp(selectedTarget.id)}>
                        <Text style={styles.detailOpenText}>
                          {appBusy?.startsWith('Opening ')
                            ? 'Launching…'
                            : `Test Launch ${selectedTarget.label}`}
                        </Text>
                      </Pressable>

                      <Pressable
                        focusable
                        disabled={!!appBusy}
                        style={focusable([
                          styles.detailRemoveBtn,
                          uninstallArm === selectedTarget.id && styles.detailRemoveArmed,
                        ])}
                        onPress={() => uninstallApp(selectedTarget.id)}>
                        <Text
                          style={[
                            styles.forgetText,
                            uninstallArm === selectedTarget.id && styles.detailRemoveArmedText,
                          ]}>
                          {uninstallArm === selectedTarget.id
                            ? `Tap again to remove ${selectedTarget.label} remap`
                            : `Restore stock ${selectedTarget.label}`}
                        </Text>
                      </Pressable>
                    </>
                  )}
                </View>

                {pair.job ? (
                  <View style={styles.job}>
                    <Text style={styles.jobStatus}>Job {pair.job.status}</Text>
                    {pair.job.log.slice(-4).map((l, i) => (
                      <Text key={i} style={styles.jobLine} numberOfLines={2}>
                        {l}
                      </Text>
                    ))}
                  </View>
                ) : null}
                {jobError ? <Text style={styles.errorNote}>{jobError}</Text> : null}
                {appBusy ? <Text style={styles.pcInfo}>{appBusy}</Text> : null}
                {appNote ? (
                  <Text style={appNote.ok ? styles.successNote : styles.errorNote}>
                    {appNote.text}
                  </Text>
                ) : null}
              </>
            ) : (
              <>
                <Text style={styles.howtoBody}>
                  Pair with ElevSH first to apply button remaps from the couch, or run this
                  command on your computer:
                </Text>
                <Text style={styles.code}>
                  fyaisa remap {chosenApp?.id ?? 'app.vegatube.main'} --to{' '}
                  {selectedTarget.label.toLowerCase().replace(/[^a-z0-9]/g, '')}
                </Text>
                <Pressable
                  focusable
                  style={focusable(styles.installBtn)}
                  onPress={() => setSelectedId('__connect__')}>
                  <Text style={styles.primaryButtonText}>Open ElevSH Setup</Text>
                </Pressable>
              </>
            )}
          </View>

          <Pressable style={focusable(styles.backBtn)} onPress={() => setSelectedId(null)}>
            <Text style={styles.dangerButtonText}>Back</Text>
          </Pressable>
        </ScrollView>
      </Animated.View>
    );
  }

  if (selectedId === '__connect__') {
    return (
      <Animated.View style={[styles.wrap, {opacity: pageOpacity}]}>
        <ScrollView contentContainerStyle={styles.list}>
          <Text style={styles.brand}>ElevSH</Text>
          <Text style={styles.tagline}>
            ElevSH pairs this Fire TV with your computer. Pair once here, then
            allow apps from this screen — they connect automatically.
          </Text>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>What is ElevSH?</Text>
            <Text style={styles.howtoBody}>
              Fire TV apps cannot install other apps by themselves. ElevSH runs on
              your computer, builds the app there, and sends it to the stick. You
              approve it once; after that, installs and updates start from this
              hub with the remote.
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Step 1 — on your computer (one-time or manual)</Text>
            <Text style={styles.code}>fyaisa service install</Text>
            <Text style={styles.howtoBody}>
              Recommended: installs ElevSH as a background login service on Linux or macOS
              so you never have to open a terminal again. Or run manually for one session:
            </Text>
            <Text style={styles.code}>fyaisa connect --lan</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Step 2 — computer address</Text>
            <Pressable style={focusable(styles.installBtn)} onPress={discoverBridge}>
              <Text style={styles.primaryButtonText}>Discover ElevSH on this PC</Text>
            </Pressable>
            <Text style={styles.howtoBody}>
              With fyaisa connect --lan running on the computer, Discover finds it
              through the tunnel — no address to type. Or enter the PC's address
              manually below.
            </Text>
            <Text style={styles.code}>
              {hostFilled(pair.host || '')
                ? `http://${normalizeHost(pair.host || '')}:${BRIDGE_PORT}`
                : pair.host || 'not set'}
            </Text>

            <View style={styles.keypad}>
              {HOST_KEYS.map((k, i) => (
                <Pressable
                  key={i}
                  style={({focused, pressed}) => [
                    styles.key,
                    focused && styles.keyFocused,
                    focused && styles.focused,
                    pressed && styles.controlPressed,
                  ]}
                  onPress={() => {
                    if (k === 'C') {
                      setPair(p => ({...p, host: ''}));
                    } else if (k === '⌫') {
                      setPair(p => ({...p, host: (p.host || '').slice(0, -1)}));
                    } else {
                      setPair(p => ({...p, host: (p.host || '') + k}));
                    }
                  }}>
                  <Text style={styles.keyText}>{k}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Step 3 — pair</Text>
            <View
              style={[
                styles.statusBanner,
                pair.status === 'paired'
                  ? styles.statusBannerOk
                  : pair.status === 'error'
                  ? styles.statusBannerError
                  : styles.statusBannerIdle,
              ]}>
              <Text style={styles.statusBannerTitle}>
                {pair.status === 'paired'
                  ? 'Connected'
                  : pair.status === 'error'
                  ? 'Needs attention'
                  : 'Not connected'}
              </Text>
              <Text style={styles.statusBannerBody}>{pair.message}</Text>
              {pair.status === 'paired' ? (
                <Text style={styles.successNote}>
                  Ready — go back to Apps to install or update.
                </Text>
              ) : null}
              {pair.status === 'error' ? (
                <Text style={styles.keyHint}>Next: OK = try again · Back = menu</Text>
              ) : null}
            </View>
            {pcInfo ? <Text style={styles.pcInfo}>{pcInfo}</Text> : null}
            {pair.code ? <Text style={styles.code}>Code: {pair.code}</Text> : null}
            <Pressable
              hasTVPreferredFocus
              style={focusable(styles.installBtn)}
              onPress={startPairing}>
              <Text style={styles.primaryButtonText}>
                {pair.status === 'paired' ? 'Re-pair' : 'Get pairing code'}
              </Text>
            </Pressable>

            {pair.status === 'paired' ? (
              <Pressable
                style={focusable(styles.forgetBtn)}
                onPress={() => {
                  clearPair();
                  setPcInfo(null);
                  setJobError(null);
                  setPair(p => ({
                    ...p,
                    token: null,
                    code: null,
                    status: 'idle',
                    message: 'Pairing forgotten',
                  }));
                  console.info('[FYAISA] pairing cleared');
                }}>
                <Text style={styles.forgetText}>Forget ElevSH pairing</Text>
              </Pressable>
            ) : null}
          </View>

          {pair.status === 'paired' ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>ElevSH access</Text>
              <Text style={styles.howtoBody}>
                Apps that asked to reach your computer through ElevSH. Allow lets
                them pair automatically from this Fire TV; Deny blocks them.
              </Text>

              {(pairReqs || []).map(r => (
                <View key={r.code} style={styles.accessRow}>
                  <View style={styles.accessMain}>
                    <Text style={styles.accessApp}>{r.appId}</Text>
                    <Text style={styles.accessMeta}>
                      wants to pair · code {r.code} · {r.expiresIn}s left
                    </Text>
                  </View>
                  <Pressable
                    style={focusable(styles.allowBtn)}
                    onPress={() => approvePairing(r.code)}>
                    <Text style={styles.accessBtnText}>Allow</Text>
                  </Pressable>
                </View>
              ))}

              {(access || [])
                .filter(
                  a =>
                    !(
                      a.status === 'pending' &&
                      (pairReqs || []).some(r => r.appId === a.appId)
                    ),
                )
                .map(a => (
                  <View key={a.appId} style={styles.accessRow}>
                    <View style={styles.accessMain}>
                      <Text style={styles.accessApp}>{a.appId}</Text>
                      <Text
                        style={[
                          styles.accessMeta,
                          a.status === 'allow' && styles.accessAllow,
                          a.status === 'deny' && styles.accessDeny,
                        ]}>
                        {a.status === 'allow'
                          ? 'allowed — pairs automatically'
                          : a.status === 'deny'
                          ? 'denied'
                          : 'waiting for a decision'}
                      </Text>
                    </View>
                    {a.status === 'allow' ? (
                      <Pressable
                        style={focusable(styles.denyBtn)}
                        onPress={() => decideAccess(a.appId, 'deny')}>
                        <Text style={[styles.accessBtnText, styles.denyBtnText]}>Deny</Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        style={focusable(styles.allowBtn)}
                        onPress={() => decideAccess(a.appId, 'allow')}>
                        <Text style={styles.accessBtnText}>Allow</Text>
                      </Pressable>
                    )}
                    {a.status !== 'allow' ? (
                      <Pressable
                        style={focusable(styles.denyBtn)}
                        onPress={() => decideAccess(a.appId, 'deny')}>
                        <Text style={[styles.accessBtnText, styles.denyBtnText]}>Deny</Text>
                      </Pressable>
                    ) : null}
                  </View>
                ))}

              {!(pairReqs || []).length && !(access || []).length ? (
                <Text style={styles.dim}>No apps have asked for ElevSH access yet.</Text>
              ) : null}
            </View>
          ) : null}

          {pair.status === 'paired' ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Power tools</Text>
              <Text style={styles.howtoBody}>
                Poke at the Fire TV over ElevSH: open hidden and system apps, see
                what's running, run a command on the stick, or reboot it. These
                ride the same paired link as installs.
              </Text>

              <ToolRow
                title="Open any app"
                summary={`Everything installed${
                  sysApps ? ` (${sysApps.length})` : ''
                } — system and hidden apps included`}
                action="Open"
                onPress={() => setSelectedId('__systemapps__')}
              />
              <ToolRow
                title="Running apps"
                summary="See what's live right now, and stop an app"
                action="Open"
                onPress={() => setSelectedId('__runningapps__')}
              />
              <ToolRow
                title="De-bloat"
                summary="Tick preinstalled apps and remove them — preset included"
                action="Open"
                onPress={() => setSelectedId('__debloat__')}
              />
              <ToolRow
                title="Run a command"
                summary="A tiny terminal — `vega device run-cmd` on the stick"
                action="Open"
                onPress={() => setSelectedId('__terminal__')}
              />
              <ToolRow
                title="Device info"
                summary="Model, OS build, hostname, developer mode"
                action="Run"
                onPress={showDeviceInfo}
              />
              <ToolRow
                title={rebootArmed ? 'Reboot Fire TV — tap again to confirm' : 'Reboot Fire TV'}
                summary="Restart the stick; it drops off for a minute or so"
                action="Reboot"
                danger
                onPress={rebootDevice}
              />

              {toolBusy ? <Text style={styles.pcInfo}>{toolBusy}</Text> : null}
              {toolOut ? (
                <View style={styles.toolOut}>
                  <Text style={styles.toolOutTitle}>
                    {toolOut.title}
                    {toolOut.ok ? '' : ' — failed'}
                  </Text>
                  <Text style={styles.toolOutText} numberOfLines={12}>
                    {toolOut.text}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          <Pressable style={focusable(styles.backBtn)} onPress={() => setSelectedId(null)}>
            <Text style={styles.dangerButtonText}>Back</Text>
          </Pressable>
        </ScrollView>
      </Animated.View>
    );
  }

  if (selectedId === '__debloat__') {
    const removable = (sysApps ?? []).filter(id => !DEBLOAT_KEEP.has(id));
    const shown = debloatShowAll
      ? removable
      : removable.filter(id => DEBLOAT_PRESET_MAP.has(id));
    const selCount = debloatSel.size;
    const disabled = !selCount || debloatBusy;
    return (
      <View style={styles.wrap}>
        <View style={styles.header}>
          <Text style={styles.brand}>De-bloat</Text>
          <Text style={styles.tagline}>
            Remove preinstalled apps you never use. The preset ticks the usual
            suspects: streaming apps that ship on the stick, plus Amazon's ad,
            recommendation and telemetry services. Everything here can come
            back from the Appstore, so nothing is permanent.
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          {toolBusy ? <Text style={styles.pcInfo}>{toolBusy}</Text> : null}

          <View style={styles.bar}>
            <Pressable
              style={focusable([styles.refreshBtn, styles.barBtn])}
              onPress={applyDebloatPreset}>
              <Text style={styles.refreshText}>Use preset</Text>
            </Pressable>
            <Pressable
              style={focusable([styles.refreshBtn, styles.barBtn])}
              onPress={clearDebloat}>
              <Text style={styles.refreshText}>Clear</Text>
            </Pressable>
            <Pressable
              style={focusable([styles.refreshBtn, styles.barBtn])}
              onPress={() => setDebloatShowAll(v => !v)}>
              <Text style={styles.refreshText}>
                {debloatShowAll ? 'Preset only' : 'Show all apps'}
              </Text>
            </Pressable>
          </View>

          <Text style={styles.dim}>
            {selCount} selected · {shown.length} shown
            {debloatShowAll ? '' : ' (the preset)'}
          </Text>

          {sysApps == null ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={theme.palette.text} />
            </View>
          ) : shown.length === 0 ? (
            <Text style={styles.dim}>Nothing to remove here.</Text>
          ) : (
            shown.map((id, i) => {
              const name = DEBLOAT_PRESET_MAP.get(id);
              return (
                <DebloatRow
                  key={id}
                  first={i === 0}
                  checked={debloatSel.has(id)}
                  title={name || id}
                  subtitle={name ? id : undefined}
                  onPress={() => toggleDebloat(id)}
                />
              );
            })
          )}

          <Pressable
            disabled={disabled}
            style={focusable([styles.removeBtn, disabled && styles.idleBtn])}
            onPress={removeDebloatSelected}>
            <Text style={[styles.removeBtnText, disabled && styles.idleText]}>
              {debloatBusy
                ? 'Removing…'
                : debloatArmed
                ? `Tap again to remove ${selCount}`
                : `Remove selected (${selCount})`}
            </Text>
          </Pressable>

          {toolOut ? (
            <View style={styles.toolOut}>
              <Text style={styles.toolOutTitle}>
                {toolOut.title}
                {toolOut.ok ? '' : ' — failed'}
              </Text>
              <Text style={styles.toolOutText} numberOfLines={12}>
                {toolOut.text}
              </Text>
            </View>
          ) : null}

          <Pressable style={focusable(styles.backBtn)} onPress={() => setSelectedId('__connect__')}>
            <Text style={styles.dangerButtonText}>Back</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  if (selectedId === '__systemapps__') {
    return (
      <View style={styles.wrap}>
        <View style={styles.header}>
          <Text style={styles.brand}>Open any app</Text>
          <Text style={styles.tagline}>
            Everything installed on this Fire TV, straight from ElevSH. Most of
            these are background services and will refuse to start — the ones
            that open are the hidden apps.
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          {toolBusy ? <Text style={styles.pcInfo}>{toolBusy}</Text> : null}
          {sysApps == null ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={theme.palette.text} />
            </View>
          ) : sysApps.length === 0 ? (
            <Text style={styles.dim}>Nothing to show.</Text>
          ) : (
            sysApps.map((id, i) => (
              <Pressable
                key={id}
                hasTVPreferredFocus={i === 0}
                focusable
                style={({focused, pressed}) => [
                  styles.toolRow,
                  focused && styles.rowFocused,
                  focused && styles.focused,
                  pressed && styles.controlPressed,
                ]}
                onPress={() => launchApp(id)}>
                <View style={styles.toolMain}>
                  <Text style={styles.toolTitle}>{id}</Text>
                  <Text style={styles.toolSummary}>
                    {APP_ICONS[id] ? 'FYAISA app' : 'system / hidden'}
                    {sysRunning.has(id) ? ' · running' : ''}
                  </Text>
                </View>
                <Text style={styles.toolOpen}>Open ›</Text>
              </Pressable>
            ))
          )}
          {toolOut ? (
            <View style={styles.toolOut}>
              <Text style={styles.toolOutTitle}>
                {toolOut.title}
                {toolOut.ok ? '' : ' — failed'}
              </Text>
              <Text style={styles.toolOutText} numberOfLines={8}>
                {toolOut.text}
              </Text>
            </View>
          ) : null}
          <Pressable style={focusable(styles.backBtn)} onPress={() => setSelectedId('__connect__')}>
            <Text style={styles.dangerButtonText}>Back</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  if (selectedId === '__runningapps__') {
    return (
      <View style={styles.wrap}>
        <View style={styles.header}>
          <Text style={styles.brand}>Running apps</Text>
          <Text style={styles.tagline}>Live on the stick right now. Select one to stop it.</Text>
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          {toolBusy ? <Text style={styles.pcInfo}>{toolBusy}</Text> : null}
          {runningApps == null ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={theme.palette.text} />
            </View>
          ) : runningApps.length === 0 ? (
            <Text style={styles.dim}>Nothing is running.</Text>
          ) : (
            runningApps.map((id, i) => (
              <Pressable
                key={id}
                hasTVPreferredFocus={i === 0}
                focusable
                style={({focused, pressed}) => [
                  styles.toolRow,
                  focused && styles.rowFocused,
                  focused && styles.focused,
                  pressed && styles.controlPressed,
                ]}
                onPress={() => terminateApp(id)}>
                <View style={styles.toolMain}>
                  <Text style={styles.toolTitle}>{id}</Text>
                </View>
                <Text style={styles.toolOpen}>Stop</Text>
              </Pressable>
            ))
          )}
          {toolOut ? (
            <View style={styles.toolOut}>
              <Text style={styles.toolOutTitle}>
                {toolOut.title}
                {toolOut.ok ? '' : ' — failed'}
              </Text>
              <Text style={styles.toolOutText} numberOfLines={6}>
                {toolOut.text}
              </Text>
            </View>
          ) : null}
          <Pressable style={focusable(styles.backBtn)} onPress={() => setSelectedId('__connect__')}>
            <Text style={styles.dangerButtonText}>Back</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  if (selectedId === '__terminal__') {
    return (
      <View style={styles.wrap}>
        <View style={styles.header}>
          <Text style={styles.brand}>Run a command</Text>
          <Text style={styles.tagline}>
            Runs as `vega device run-cmd` over ElevSH. Letters, digits and the
            punctuation on the keypad only — no quotes, pipes or globs.
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          <Text style={styles.code}>{cmdText || ' '}</Text>

          <View style={styles.keypad}>
            {CMD_PRESETS.map(p => (
              <Pressable
                key={p}
                focusable
                style={({focused, pressed}) => [
                  styles.ctrlKey,
                  focused && styles.keyFocused,
                  focused && styles.focused,
                  pressed && styles.controlPressed,
                ]}
                onPress={() => setCmdText(p)}>
                <Text style={styles.ctrlKeyText}>{p}</Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.keypad}>
            {CMD_KEYS.map((k, i) => (
              <Pressable
                key={`${k}-${i}`}
                hasTVPreferredFocus={i === 0}
                focusable
                style={({focused, pressed}) => [
                  styles.key,
                  focused && styles.keyFocused,
                  pressed && styles.controlPressed,
                ]}
                onPress={() => setCmdText(c => (c.length >= CMD_MAX ? c : c + k))}>
                <Text style={styles.keyText}>{k === ' ' ? '␣' : k}</Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.keypad}>
            <Pressable
              focusable
              style={({focused, pressed}) => [
                styles.ctrlKey,
                focused && styles.keyFocused,
                pressed && styles.controlPressed,
              ]}
              onPress={() => setCmdText(c => c.slice(0, -1))}>
              <Text style={styles.ctrlKeyText}>⌫ Delete</Text>
            </Pressable>
            <Pressable
              focusable
              style={({focused, pressed}) => [
                styles.ctrlKey,
                focused && styles.keyFocused,
                pressed && styles.controlPressed,
              ]}
              onPress={() => setCmdText('')}>
              <Text style={styles.ctrlKeyText}>Clear</Text>
            </Pressable>
            <Pressable
              focusable
              style={({focused, pressed}) => [
                styles.ctrlKey,
                focused && styles.keyFocused,
                focused && styles.focused,
                pressed && styles.controlPressed,
              ]}
              onPress={runTerminal}>
              <Text style={styles.ctrlKeyText}>{cmdBusy ? 'Running…' : '▶ Run'}</Text>
            </Pressable>
          </View>

          {cmdOut != null ? (
            <View style={styles.toolOut}>
              <Text style={styles.toolOutTitle}>{cmdText}</Text>
              <Text style={styles.toolOutText} numberOfLines={16}>
                {cmdOut}
              </Text>
            </View>
          ) : null}

          <Pressable style={focusable(styles.backBtn)} onPress={() => setSelectedId('__connect__')}>
            <Text style={styles.dangerButtonText}>Back</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  if (selectedId === '__themes__') {
    return (
      <View style={styles.wrap}>
        <View style={styles.header}>
          <Text style={styles.brand}>Themes</Text>
          <Text style={styles.tagline}>
            Make the hub yours: pick a preset, or dial in your own colours and
            effects. App logos are never restyled.
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          <Text style={styles.sectionTitle}>Presets</Text>
          <View style={styles.presetGrid}>
            {PRESET_LIST.map((p, i) => (
              <Pressable
                key={p.preset}
                hasTVPreferredFocus={i === 0}
                focusable
                style={({focused, pressed}) => [
                  styles.presetCard,
                  theme.preset === p.preset && styles.presetCardOn,
                  focused && styles.focused,
                  pressed && styles.controlPressed,
                ]}
                onPress={() => applyPreset(p.preset)}>
                <View style={styles.presetSwatches}>
                  <View style={[styles.presetDot, {backgroundColor: p.palette.bg}]} />
                  <View style={[styles.presetDot, {backgroundColor: p.palette.surface}]} />
                  <View style={[styles.presetDot, {backgroundColor: p.palette.accent}]} />
                  <View style={[styles.presetDot, {backgroundColor: p.palette.focus}]} />
                </View>
                <Text style={styles.presetName}>{p.name}</Text>
                <Text style={styles.presetState}>
                  {theme.preset === p.preset ? 'Active' : 'Select'} · {p.background} ·{' '}
                  {p.buttonEffect}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.sectionTitle}>Accent color</Text>
          <Text style={styles.sectionHint}>Buttons and highlights.</Text>
          <SwatchGrid
            colors={ACCENT_SWATCHES}
            value={theme.palette.accent}
            onPick={c => patch({palette: {accent: c}})}
          />

          <Text style={styles.sectionTitle}>Background color</Text>
          <SwatchGrid
            colors={BG_SWATCHES}
            value={theme.palette.bg}
            onPick={c => patch({palette: {bg: c}})}
          />

          <Text style={styles.sectionTitle}>Panel color</Text>
          <Text style={styles.sectionHint}>Cards, rows and the search box.</Text>
          <SwatchGrid
            colors={SURFACE_SWATCHES}
            value={theme.palette.surface}
            onPick={c => patch({palette: {surface: c}})}
          />

          <Text style={styles.sectionTitle}>Ring color</Text>
          <Text style={styles.sectionHint}>Focus ring around the selected control.</Text>
          <SwatchGrid
            colors={FOCUS_SWATCHES}
            value={theme.palette.focus}
            onPick={c => patch({palette: {focus: c}})}
          />

          <Text style={styles.sectionTitle}>Button style</Text>
          <View style={styles.chipRow}>
            {BUTTON_EFFECTS.map(e => (
              <Pressable
                key={e.id}
                focusable
                style={({focused, pressed}) => [
                  styles.chip,
                  theme.buttonEffect === e.id && styles.chipOn,
                  focused && styles.focused,
                  pressed && styles.controlPressed,
                ]}
                onPress={() => patch({buttonEffect: e.id})}>
                <Text
                  style={[styles.chipText, theme.buttonEffect === e.id && styles.chipOnText]}>
                  {e.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.sectionTitle}>Background effect</Text>
          <View style={styles.chipRow}>
            {BACKGROUNDS.map(b => (
              <Pressable
                key={b.id}
                focusable
                style={({focused, pressed}) => [
                  styles.chip,
                  theme.background === b.id && styles.chipOn,
                  focused && styles.focused,
                  pressed && styles.controlPressed,
                ]}
                onPress={() => patch({background: b.id})}>
                <Text
                  style={[styles.chipText, theme.background === b.id && styles.chipOnText]}>
                  {b.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {theme.background !== 'none' ? (
            <>
              <Text style={styles.sectionTitle}>Motion</Text>
              <View style={styles.chipRow}>
                {ENERGIES.map(e => (
                  <Pressable
                    key={e.id}
                    focusable
                    style={({focused, pressed}) => [
                      styles.chip,
                      theme.energy === e.id && styles.chipOn,
                      focused && styles.focused,
                      pressed && styles.controlPressed,
                    ]}
                    onPress={() => patch({energy: e.id})}>
                    <Text
                      style={[styles.chipText, theme.energy === e.id && styles.chipOnText]}>
                      {e.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </>
          ) : null}

          <View style={styles.themeActions}>
            <Pressable style={focusable(styles.forgetBtn)} onPress={resetTheme}>
              <Text style={styles.forgetText}>Reset to Classic</Text>
            </Pressable>
            <Pressable style={focusable(styles.backBtn)} onPress={() => setSelectedId(null)}>
              <Text style={styles.dangerButtonText}>Back</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  if (selectedId === '__about__') {
    return (
      <View style={styles.wrap}>
        <ScrollView contentContainerStyle={styles.list}>
          <View style={styles.card}>
            <Text style={styles.brand}>FYAISA</Text>
            <Text style={styles.tagline}>
              {catalog?.hub?.tagline ??
                'A community hub for sideloaded homebrew on Vega OS Fire TV devices.'}
            </Text>
            <Text style={styles.meta}>Version {HUB_VERSION}</Text>
            <Text style={styles.meta}>License: GPL-3.0-only</Text>
            <Text style={styles.meta}>
              {apps.length} app{apps.length === 1 ? '' : 's'} in the catalog
              {usingCache ? ' (cached)' : catalog?.apps ? '' : ' (offline list)'}
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>First-Time Tutorial</Text>
            <Text style={styles.note}>
              Want a quick refresher on ElevSH auto-connect, category filters, and
              remapping your Fire TV remote buttons?
            </Text>
            <Pressable
              focusable
              style={focusable(styles.installBtn)}
              onPress={() => setShowFirstRun(true)}>
              <Text style={styles.primaryButtonText}>Replay Tutorial</Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Credits</Text>
            <Text style={styles.note}>Designed by aaronYTDev. Oh, and Madrinth.</Text>
            <Text style={styles.sectionTitle}>Source</Text>
            <Text style={styles.code}>{HUB_URL}</Text>
            <Text style={styles.note}>
              FYAISA is not affiliated with Amazon or Google. It uses Amazon's
              official Vega developer tools. Installing software onto your own
              device is your call — respect Amazon's and Google's terms, and the
              licenses of the apps you install.
            </Text>
          </View>

          <Pressable style={focusable(styles.backBtn)} onPress={() => setSelectedId(null)}>
            <Text style={styles.dangerButtonText}>Back</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  if (selected) {
    const isFav = favorites.has(selected.id);
    const isQueued = installQueue.some(q => q.appId === selected.id);
    const state = appState(selected);
    return (
      <View style={styles.detailWrap}>
        <ScrollView contentContainerStyle={styles.detail}>
          <View style={styles.detailTopRow}>
            <AppIcon app={selected} style={styles.detailIcon} />
            <Pressable
              focusable
              style={focusable([styles.favBtn, isFav && styles.favBtnOn])}
              onPress={() => toggleFavorite(selected.id)}>
              <Text style={[styles.favBtnText, isFav && styles.favBtnOnText]}>
                {isFav ? '★ Favorited' : '☆ Favorite'}
              </Text>
            </Pressable>
          </View>
          <Text style={styles.detailTitle}>{selected.name}</Text>
          <Text style={styles.detailId}>{selected.id}</Text>
          {selected.summary ? (
            <Text style={styles.detailSummary}>{selected.summary}</Text>
          ) : null}

          {selected.screenshots?.length ? (
            <View style={styles.screenshotsSection}>
              <Text style={styles.screenshotsTitle}>Screenshots</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.screenshotsRow}>
                {selected.screenshots.map((url, i) => (
                  <Pressable
                    key={`screenshot-${i}`}
                    focusable
                    style={({focused, pressed}) => [
                      styles.screenshotCard,
                      focused && styles.screenshotCardFocused,
                      pressed && styles.controlPressed,
                    ]}
                    onPress={() => setScreenshotPreview(url)}>
                    <Image
                      source={{uri: url}}
                      style={styles.screenshotImage}
                      onError={() => {}}
                    />
                    <Text style={styles.screenshotLabel}>{`Shot ${i + 1}`}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              {selected.screenshots.length > 1 && (
                <Text style={styles.screenshotHint}>
                  D-pad left/right to browse, OK to preview full screen.
                </Text>
              )}
            </View>
          ) : null}

          {selected.description ? (
            <Text style={styles.detailBody}>{selected.description}</Text>
          ) : null}

          <View style={styles.badges}>
            {selected.status ? (
              <Badge label={selected.status} color={statusColor(resolved, selected.status)} />
            ) : null}
            {installed.has(selected.id) ? (
              <Badge label="installed" color={resolved.success} />
            ) : null}
            {selected.requiresNetwork === false ? (
              <Badge label="offline" color={resolved.success} />
            ) : selected.requiresNetwork === true ? (
              <Badge label="internet" color={resolved.textMuted} />
            ) : null}
            {selected.license ? <Badge label={selected.license} color={resolved.link} /> : null}
            {selected.containsAds === false ? (
              <Badge label="no ads" color={resolved.success} />
            ) : null}
            {selected.minOsVersion ? (
              <Badge label={`OS ${selected.minOsVersion}+`} color={resolved.accent} />
            ) : null}
          </View>

          {selected.tags?.length ? (
            <Text style={styles.meta}>Tags: {selected.tags.join(', ')}</Text>
          ) : null}
          {selected.architectures?.length ? (
            <Text style={styles.meta}>Architectures: {selected.architectures.join(', ')}</Text>
          ) : null}
          {selected.author ? <Text style={styles.meta}>Author: {selected.author}</Text> : null}
          {selected.homepage ? (
            <Text style={styles.meta}>Homepage: {selected.homepage}</Text>
          ) : null}
          {selected.version ? (
            <Text style={styles.meta}>
              Version: {selected.version}
              {installed.has(selected.id) && versions[selected.id]
                ? ` (installed ${versions[selected.id]})`
                : ''}
            </Text>
          ) : null}
          {selected.updated ? <Text style={styles.meta}>Updated: {selected.updated}</Text> : null}

          {selected.notes?.length ? (
            <View style={styles.notes}>
              {selected.notes.map((n, i) => (
                <Text key={i} style={styles.note}>
                  • {n}
                </Text>
              ))}
            </View>
          ) : null}

          <View style={styles.howto}>
            <Text style={styles.howtoTitle}>How to install</Text>
            <Text style={styles.howtoBody}>
              Vega OS apps cannot install packages themselves. Either run this on
              the computer connected to your Fire TV:
            </Text>
            <Text style={styles.code}>fyaisa install {selected.id}</Text>
            {pair.status === 'paired' && pair.host ? (
              <>
                <Text style={styles.howtoBody}>
                  …or install from right here over ElevSH ({pair.host}):
                </Text>
                {syncing ? (
                  <Pressable disabled style={[styles.installBtn, styles.idleBtn]}>
                    <Text style={[styles.primaryButtonText, styles.idleText]}>Syncing…</Text>
                  </Pressable>
                ) : state === 'current' ? (
                  <Text style={styles.upToDate}>
                    Installed and up to date — nothing to update.
                  </Text>
                ) : isQueued ? (
                  <Pressable disabled style={[styles.installBtn, styles.idleBtn]}>
                    <Text style={[styles.primaryButtonText, styles.idleText]}>
                      Queued for install…
                    </Text>
                  </Pressable>
                ) : (
                  <Pressable
                    style={focusable(styles.installBtn)}
                    onPress={() => requestInstall(selected.id)}>
                    <Text style={styles.primaryButtonText}>
                      {activeJobRunning
                        ? `Queue ${state === 'update' ? 'Update' : 'Install'}`
                        : `${state === 'update' ? 'Update' : 'Install'} via ElevSH (${pair.host})`}
                    </Text>
                  </Pressable>
                )}
                {pair.job ? (
                  <View style={styles.job}>
                    <Text style={styles.jobStatus}>Job {pair.job.status}</Text>
                    {pair.job.log.slice(-4).map((l, i) => (
                      <Text key={i} style={styles.jobLine} numberOfLines={2}>
                        {l}
                      </Text>
                    ))}
                  </View>
                ) : null}
                {jobError ? <Text style={styles.errorNote}>{jobError}</Text> : null}

                <View style={styles.detailActions}>
                  {installed.has(selected.id) && selected.id !== HUB_APP_ID ? (
                    <>
                      <Pressable
                        focusable
                        disabled={!!appBusy}
                        style={focusable(styles.detailOpenBtn)}
                        onPress={() => openApp(selected.id)}>
                        <Text style={styles.primaryButtonText}>Open on Fire TV</Text>
                      </Pressable>
                      <Pressable
                        focusable
                        disabled={!!appBusy}
                        style={focusable([
                          styles.detailRemoveBtn,
                          uninstallArm === selected.id && styles.detailRemoveArmed,
                        ])}
                        onPress={() => uninstallApp(selected.id)}>
                        <Text
                          style={[
                            styles.forgetText,
                            uninstallArm === selected.id && styles.detailRemoveArmedText,
                          ]}>
                          {uninstallArm === selected.id ? 'Tap again to uninstall' : 'Uninstall'}
                        </Text>
                      </Pressable>
                    </>
                  ) : null}
                  {selected.id !== HUB_APP_ID ? (
                    <Pressable
                      focusable
                      style={focusable(styles.detailRemapBtn)}
                      onPress={() => {
                        setRemapAppId(selected.id);
                        setSelectedId('__remap__');
                      }}>
                      <Text style={styles.detailRemapText}>Map to Remote Button</Text>
                    </Pressable>
                  ) : null}
                </View>
                {appBusy ? <Text style={styles.pcInfo}>{appBusy}</Text> : null}
                {appNote ? (
                  <Text style={appNote.ok ? styles.successNote : styles.errorNote}>
                    {appNote.text}
                  </Text>
                ) : null}
              </>
            ) : (
              <>
                <Text style={styles.howtoBody}>
                  Set up ElevSH (FYAISA → ElevSH) to install from the couch.
                </Text>
                {installed.has(selected.id) ? (
                  <Text style={styles.code}>fyaisa uninstall {selected.id}</Text>
                ) : null}
              </>
            )}
            <Text style={styles.howtoBody}>Hub: {HUB_URL}</Text>
          </View>

          <Pressable
            hasTVPreferredFocus={
              pair.status !== 'paired' || !pair.host || syncing || state === 'current'
            }
            style={focusable(styles.backBtn)}
            onPress={() => setSelectedId('__apps__')}>
            <Text style={styles.dangerButtonText}>Back to catalog</Text>
          </Pressable>
        </ScrollView>
      </View>
    );
  }

  if (selectedId === '__apps__' && keyboardOpen) {
    return (
      <View style={styles.wrap}>
        <View style={styles.header}>
          <Text style={styles.brand}>Search apps</Text>
          <Text style={styles.searchQuery}>{query || ' '}</Text>
          <Text style={styles.searchCount}>
            {filteredApps.length} of {apps.length} app{apps.length === 1 ? '' : 's'} match
          </Text>
        </View>
        <ScrollView contentContainerStyle={styles.list}>
          <View style={styles.keypad}>
            {SEARCH_KEYS.map((k, i) => (
              <Pressable
                key={k}
                hasTVPreferredFocus={i === 0}
                focusable
                style={({focused, pressed}) => [
                  styles.key,
                  focused && styles.keyFocused,
                  pressed && styles.controlPressed,
                ]}
                onPress={() => setQuery(q => (q.length >= SEARCH_MAX ? q : q + k))}>
                <Text style={styles.keyText}>{k === ' ' ? '␣' : k}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.keypad}>
            <Pressable
              focusable
              style={({focused, pressed}) => [
                styles.ctrlKey,
                focused && styles.keyFocused,
                pressed && styles.controlPressed,
              ]}
              onPress={() => setQuery(q => q.slice(0, -1))}>
              <Text style={styles.ctrlKeyText}>⌫ Delete</Text>
            </Pressable>
            <Pressable
              focusable
              style={({focused, pressed}) => [
                styles.ctrlKey,
                focused && styles.keyFocused,
                pressed && styles.controlPressed,
              ]}
              onPress={() => setQuery('')}>
              <Text style={styles.ctrlKeyText}>Clear</Text>
            </Pressable>
            <Pressable
              focusable
              style={({focused, pressed}) => [
                styles.ctrlKey,
                focused && styles.keyFocused,
                pressed && styles.controlPressed,
              ]}
              onPress={() => setKeyboardOpen(false)}>
              <Text style={styles.ctrlKeyText}>Done</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    );
  }

  const sortLabel = SORT_MODES.find(m => m.id === sortMode)?.label ?? 'Sort';

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.brand}>{catalog?.hub?.name ?? 'FYAISA'}</Text>
        {catalog?.hub?.tagline ? <Text style={styles.tagline}>{catalog.hub.tagline}</Text> : null}
      </View>

      <View style={styles.toolbar}>
        <Pressable
          focusable
          style={({focused, pressed}) => [
            styles.searchBox,
            focused && styles.focused,
            pressed && styles.controlPressed,
          ]}
          onPress={() => setKeyboardOpen(true)}>
          <Text style={[styles.searchText, !query && styles.searchPlaceholder]} numberOfLines={1}>
            {query ? `"${query}"` : 'Search apps'}
          </Text>
        </Pressable>
        <Pressable
          focusable
          style={({focused, pressed}) => [
            styles.sortBtn,
            focused && styles.focused,
            pressed && styles.controlPressed,
          ]}
          onPress={cycleSortMode}>
          <Text style={styles.refreshText}>{sortLabel}</Text>
        </Pressable>
        {syncing || updatable.length > 0 || updateAll ? (
          <Pressable
            focusable={!syncing}
            disabled={syncing}
            style={({focused, pressed}) => [
              styles.updateAllBtn,
              syncing && styles.idleBtn,
              focused && styles.focused,
              pressed && styles.controlPressed,
            ]}
            onPress={runUpdateAll}>
            <Text style={[styles.accentButtonText, syncing && styles.idleText]}>
              {syncing
                ? 'Syncing…'
                : updateAll
                ? `Updating ${updateAll.done}/${updateAll.total}…`
                : `Update all (${updatable.length})`}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          focusable
          style={({focused, pressed}) => [
            styles.refreshBtn,
            focused && styles.focused,
            pressed && styles.controlPressed,
          ]}
          onPress={() => loadCatalog()}>
          <Text style={styles.refreshText}>{loading ? 'Refreshing…' : 'Refresh'}</Text>
        </Pressable>
      </View>

      <View style={[styles.chipRow, {paddingHorizontal: 40, paddingBottom: 8}]}>
        {APP_CATEGORIES.map(cat => {
          const active = category === cat.id;
          let countSuffix = '';
          if (cat.id === 'favorites' && favorites.size > 0) {
            countSuffix = ` (${favorites.size})`;
          } else if (cat.id === 'installed' && installed.size > 0) {
            const count = apps.filter(a => installed.has(a.id)).length;
            if (count > 0) countSuffix = ` (${count})`;
          } else if (cat.id === 'updates' && updatable.length > 0) {
            countSuffix = ` (${updatable.length})`;
          }
          return (
            <Pressable
              key={cat.id}
              focusable
              style={({focused, pressed}) => [
                styles.chip,
                active && styles.chipOn,
                focused && styles.focused,
                pressed && styles.controlPressed,
              ]}
              onPress={() => setCategory(cat.id)}>
              <Text style={[styles.chipText, active && styles.chipOnText]}>
                {cat.label}
                {countSuffix}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {updateAll ? (
        <Text style={styles.jobStrip}>
          {updateAll.current
            ? `Updating ${updateAll.current} (${updateAll.done + 1} of ${updateAll.total})`
            : `Update all: ${updateAll.done} of ${updateAll.total} done`}
        </Text>
      ) : activeJobRunning && pair.job ? (
        <Text style={styles.jobStrip}>
          {pair.job.status}: {pair.job.log.slice(-1)[0] ?? ''}
          {installQueue.length > 0 ? ` (+${installQueue.length} queued)` : ''}
        </Text>
      ) : jobError ? (
        <Text style={styles.jobStripWarn}>{jobError}</Text>
      ) : pair.status === 'error' && pair.message ? (
        <Text style={styles.jobStripWarn}>{pair.message}</Text>
      ) : null}

      {catalog == null ? (
        <View style={styles.loadingCard}>
          <ActivityIndicator size="large" color={theme.palette.text} style={{marginBottom: 12}} />
          <Text style={styles.emptyTitle}>Loading catalog…</Text>
          <Text style={styles.emptyBody}>
            Fetching the app list from GitHub. This only happens once per launch.
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {error ? (
            <Text style={styles.warn}>
              Could not reach GitHub ({error}).{' '}
              {usingCache ? 'Showing cached catalog.' : 'Showing the built-in list.'}
            </Text>
          ) : null}
          {loading ? <Text style={styles.dim}>Refreshing catalog…</Text> : null}

          {apps.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyIcon}>📦</Text>
              <Text style={styles.emptyTitle}>No apps in the catalog yet.</Text>
              <Text style={styles.emptyBody}>
                The hub catalog is empty. Check your network connection and
                refresh, or add apps via the FYAISA repo.
              </Text>
            </View>
          ) : filteredApps.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyIcon}>🔍</Text>
              <Text style={styles.emptyTitle}>
                {query
                  ? `No apps match "${query}".`
                  : category === 'favorites'
                  ? 'No favorite apps yet.'
                  : category === 'updates'
                  ? 'All installed apps are up to date.'
                  : 'No apps in this category.'}
              </Text>
              {query || category !== 'all' ? (
                <Pressable
                  focusable
                  style={({focused, pressed}) => [
                    styles.refreshBtn,
                    focused && styles.focused,
                    pressed && styles.controlPressed,
                  ]}
                  onPress={() => {
                    setQuery('');
                    setCategory('all');
                  }}>
                  <Text style={styles.refreshText}>Show all apps</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {filteredApps.map((a, i) => {
            const state = appState(a);
            const isFav = favorites.has(a.id);
            const isQueued = installQueue.some(q => q.appId === a.id);
            return (
              <View key={a.id} style={[styles.rowCard, state === 'current' && styles.rowCardActive]}>
                <Pressable
                  hasTVPreferredFocus={i === 0}
                  focusable
                  style={({focused, pressed}) => [
                    styles.rowBody,
                    focused && styles.rowFocused,
                    focused && styles.focused,
                    pressed && styles.controlPressed,
                  ]}
                  onPress={() => setSelectedId(a.id)}>
                  <AppIcon app={a} style={styles.rowIcon} />
                  <View style={styles.rowMain}>
                    <View style={styles.rowTitleRow}>
                      <Text style={styles.rowTitle}>{a.name}</Text>
                      {isFav ? <Text style={styles.rowStar}>★</Text> : null}
                    </View>
                    <Text style={styles.rowId}>
                      {a.id}
                      {a.version ? ` · v${a.version}` : ''}
                      {a.requiresNetwork === false ? ' · offline' : ''}
                    </Text>
                    {a.summary ? (
                      <Text style={styles.rowSummary} numberOfLines={2}>
                        {a.summary}
                      </Text>
                    ) : null}
                  </View>
                  <View style={[styles.dot, {backgroundColor: statusColor(resolved, a.status)}]} />
                </Pressable>
                {syncing ? (
                  <Pressable disabled style={[styles.rowActionBtn, styles.idleBtn]}>
                    <Text style={[styles.rowActionText, styles.idleText]}>Syncing…</Text>
                  </Pressable>
                ) : state === 'current' ? (
                  <View style={[styles.rowActionBtn, styles.rowActionCurrent]}>
                    <Text style={[styles.rowActionText, styles.rowActionMutedText]}>Up to date</Text>
                  </View>
                ) : isQueued ? (
                  <View style={[styles.rowActionBtn, styles.rowActionCurrent]}>
                    <Text style={[styles.rowActionText, styles.rowActionMutedText]}>Queued</Text>
                  </View>
                ) : (
                  <Pressable
                    focusable
                    style={({focused, pressed}) => [
                      styles.rowActionBtn,
                      focused && styles.focused,
                      pressed && styles.controlPressed,
                    ]}
                    onPress={() => requestInstall(a.id)}>
                    <Text style={styles.rowActionText}>
                      {activeJobRunning
                        ? 'Queue'
                        : state === 'update'
                        ? 'Update'
                        : 'Install'}
                    </Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
};

const Shell = () => {
  const {styles} = useAppTheme();
  const [introDone, setIntroDone] = useState(false);
  const onIntroDone = useCallback(() => setIntroDone(true), []);
  return (
    <View style={styles.root}>
      {introDone ? <Backdrop /> : null}
      <Hub introDone={introDone} onIntroDone={onIntroDone} />
    </View>
  );
};

export const App = () => {
  const stylesForTheme = useCallback((t: ResolvedTheme) => makeStyles(t), []);
  return (
    <ThemeProvider makeStyles={stylesForTheme}>
      <Shell />
    </ThemeProvider>
  );
};

export default App;
