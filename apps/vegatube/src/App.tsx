/**
 * VegaTube for Vega OS (formerly TizenTube Vega)
 * ---------------------------------------------
 * A minimal React Native for Vega shell that loads the official YouTube for
 * TVs web app (https://www.youtube.com/tv) in a Vega WebView and injects the
 * upstream TizenTube userscript (ad block, SponsorBlock, DeArrow, speed
 * controls, theming) via a staggered native-bridge shim.
 *
 * VegaTube is the FYAISA example app: it proved out the Vega OS WebView
 * injection technique the hub is built on. It deliberately does not ship the
 * FYAISA (ElevSH) pairing client - ElevSH Files (apps/fileexplorer) is the
 * reference app for that. See docs/HOMEBREW.md.
 */
import {WebView} from '@amazon-devices/webview';
import * as React from 'react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  BackHandler,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  useHideSplashScreenCallback,
  usePreventHideSplashScreen,
  useTVEventHandler,
  Pressable as KeplerPressable,
  type HWEvent,
} from '@amazon-devices/react-native-kepler';
import {
  WebViewErrorEvent,
  WebViewHttpErrorEvent,
  WebViewNavigationEvent,
} from '@amazon-devices/webview/dist/types/WebViewTypes';

import {
  APP_VERSION,
  INJECTION_JS,
  TIZENTUBE_COMMIT,
  TIZENTUBE_VERSION,
} from './injection/injectionBundle.generated';

const TV_USER_AGENT =
  'Mozilla/5.0 (Linux arm64-v8a; Android 10) Cobalt/25.lts.30.1034958-gold ' +
  '(unlike Gecko) v8/8.8.278.17-jit gles Starboard/15, ' +
  'Google_ATV_sabrina_2020/UTTC.250917.004 (google, Chromecast) ' +
  'com.google.android.youtube.tv/5.30.301';

const YOUTUBE_TV_URL = 'https://www.youtube.com/tv';

const MAX_AUTO_RETRIES = 4;
const RETRY_BASE_DELAY_MS = 1500;
const BACK_EXIT_WINDOW_MS = 1800;
const CONTROL_BAR_TIMEOUT_MS = 6000;
const OSD_TIMEOUT_MS = 1800;

const MAIN_FRAME_PATHS = ['/', '/tv'];

// Stagger chunks in small batches so initial page hydration never freezes.
const INJECTION_CHUNK_SIZE = 16 * 1024;
const CHUNKS_PER_BATCH = 4;
const BATCH_DELAY_MS = 15;

const INJECTION_CHUNKS: string[] = (() => {
  const chunks: string[] = [];
  for (let i = 0; i < INJECTION_JS.length; i += INJECTION_CHUNK_SIZE) {
    chunks.push(INJECTION_JS.slice(i, i + INJECTION_CHUNK_SIZE));
  }
  return chunks;
})();

const INJECTION_CHUNK_COUNT = INJECTION_CHUNKS.length;

const buildChunkScript = (index: number): string =>
  'window.__TTV__=window.__TTV__||{n:0};' +
  `window.__TTV__[${index}]=${JSON.stringify(INJECTION_CHUNKS[index])};` +
  'window.__TTV__.n++;';

const buildTriggerScript = (total: number): string => `
(function () {
  var P = function (m) {
    try {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({type: 'TT_LOG', message: m}));
      }
    } catch (_) {}
  };

  var run = function () {
    var T = window.__TTV__;
    if (!T) { P('[diag] trigger: nothing stored'); return; }
    var s = '';
    for (var k = 0; k < ${total}; k++) { s += T[k]; }
    delete window.__TTV__;
    P('[diag] assembled len=' + s.length + ' TT=' + (!!window.trustedTypes));

    var ran = false;
    var pol = null;
    if (window.trustedTypes && window.trustedTypes.createPolicy) {
      try {
        pol = window.trustedTypes.createPolicy('vegatube_' + Date.now(), {
          createScript: function (x) { return x; },
          createScriptURL: function (u) { return u; }
        });
      } catch (_) {}
    }

    if (!ran && pol) {
      try {
        (0, eval)(pol.createScript(s));
        ran = true;
        P('[diag] ran via TT-aware eval');
      } catch (e) { P('[diag] TT eval failed: ' + e); }
    }
    if (!ran) {
      try {
        (0, eval)(s);
        ran = true;
        P('[diag] ran via plain eval');
      } catch (e) { P('[diag] plain eval failed: ' + e); }
    }
    if (!ran) {
      try {
        var sc = document.createElement('script');
        sc.textContent = pol ? pol.createScript(s) : s;
        (document.head || document.documentElement).appendChild(sc);
        ran = true;
        P('[diag] ran via inline script');
      } catch (e) { P('[diag] inline script failed: ' + e); }
    }
    P('[diag] execution done ran=' + ran +
      ' sentinel=' + (!!window.__VEGATUBE__));
  };

  var tries = 0;
  var iv = setInterval(function () {
    if (window.__TTV__ && window.__TTV__.n >= ${total}) {
      clearInterval(iv);
      run();
    } else if (++tries > 40) {
      clearInterval(iv);
      P('[diag] trigger timed out waiting for chunks (' +
        (window.__TTV__ ? window.__TTV__.n : 0) + '/' + ${total} + ')');
    }
  }, 200);
})();
`;

/**
 * Synthesized Back press. Sends a single Escape keydown/keyup (what YouTube TV
 * maps to Back across player, overlays, Shorts, and menus) instead of firing
 * POPUP_BACK + 2x Escape (which used to jump 2-3 screens at once).
 */
const BACK_SCRIPT = `
(function () {
  try {
    var target = document.activeElement || document.body || document;
    ['keydown', 'keyup'].forEach(function (type) {
      var ev = new KeyboardEvent(type, {
        key: 'Escape', code: 'Escape', keyCode: 27, which: 27,
        bubbles: true, cancelable: true
      });
      target.dispatchEvent(ev);
    });
  } catch (e) {
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(
        JSON.stringify({type: 'TT_LOG', message: '[diag] back escape failed: ' + e}));
    } catch (_) {}
  }
})();
`;

export type PlayerAction =
  | 'toggle'
  | 'back10'
  | 'fwd10'
  | 'speed'
  | 'next'
  | 'settings';

const buildControlScript = (action: PlayerAction): string => `
(function () {
  var post = function (obj) {
    try {
      window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(obj));
    } catch (e) {}
  };
  var osd = function (text) { post({type: 'TT_OSD', text: text}); };
  var v = null;
  var bestScore = -1;
  var allVideos = document.querySelectorAll('video');
  for (var vi = 0; vi < allVideos.length; vi++) {
    var candidate = allVideos[vi];
    var rect = candidate.getBoundingClientRect ? candidate.getBoundingClientRect() : {width: 0, height: 0};
    var score = rect.width * rect.height + (candidate.paused ? 0 : 1000000);
    if (rect.width > 80 && rect.height > 45 && score > bestScore) {
      bestScore = score;
      v = candidate;
    }
  }
  var app = document.querySelector('ytm-app, ytd-app, #app, [id="app"]');
  var exec = function (req) {
    try {
      if (app && app.commandExecutor && app.commandExecutor.executeCommandAction) {
        app.commandExecutor.executeCommandAction(req);
        return true;
      }
    } catch (e) {}
    return false;
  };
  var key = function (k, code, vk) {
    var target = document.activeElement || document.body || document;
    ['keydown', 'keyup'].forEach(function (type) {
      try {
        target.dispatchEvent(new KeyboardEvent(type, {
          key: k, code: code, keyCode: vk, which: vk,
          bubbles: true, cancelable: true
        }));
      } catch (e) {}
    });
  };
  switch ('${action}') {
    case 'toggle':
      if (v) {
        if (v.paused) {
          var p = v.play();
          if (p && p.catch) p.catch(function () {});
          osd('Playing');
        } else {
          v.pause();
          osd('Paused');
        }
      } else {
        key('k', 'KeyK', 75);
        osd('Play / Pause');
      }
      break;
    case 'back10':
      if (v) {
        v.currentTime = Math.max(0, v.currentTime - 10);
        osd('-10s');
      } else {
        key('j', 'KeyJ', 74);
        osd('-10s');
      }
      break;
    case 'fwd10':
      if (v) {
        var maxT = isFinite(v.duration) && v.duration > 0 ? v.duration : 1e9;
        v.currentTime = Math.min(maxT, v.currentTime + 10);
        osd('+10s');
      } else {
        key('l', 'KeyL', 76);
        osd('+10s');
      }
      break;
    case 'speed':
      if (v) {
        var rates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
        var cur = v.playbackRate || 1;
        var next = rates[0];
        for (var i = 0; i < rates.length; i++) {
          if (rates[i] > cur + 0.01) { next = rates[i]; break; }
        }
        v.playbackRate = next;
        osd('Speed ' + next + 'x');
      } else {
        osd('No active video');
      }
      break;
    case 'next':
      if (!exec({signalAction: {signal: 'PLAYER_PLAY_NEXT'}})) key('n', 'KeyN', 78);
      osd('Next video');
      break;
    case 'settings':
      if (!exec({customAction: {action: 'TT_SETTINGS_SHOW'}})) key('s', 'KeyS', 83);
      osd('TizenTube Settings');
      break;
    default:
      break;
  }
})();
`;

/**
 * Zero-reflow preview video guard.
 * Previous versions ran setInterval(..., 1500) calling getBoundingClientRect()
 * on every <video>, forcing layout reflows during playback on Fire TV Stick.
 * Here we use IntersectionObserver + a capture-phase 'play' listener so hidden
 * thumbnail previews pause automatically with zero periodic polling.
 */
const PERF_SCRIPT = `
(function () {
  if (window.__VEGATUBE_PERF__) return;
  window.__VEGATUBE_PERF__ = true;

  var pauseIfPreview = function (v) {
    if (!v || v.paused) return;
    var w = v.offsetWidth || 0;
    var h = v.offsetHeight || 0;
    if ((w > 0 && w < 220) || (h > 0 && h < 120)) {
      try { v.pause(); } catch (_) {}
    }
  };

  document.addEventListener('play', function (ev) {
    var t = ev && ev.target;
    if (t && t.tagName === 'VIDEO') pauseIfPreview(t);
  }, true);

  if (typeof IntersectionObserver === 'function') {
    var io = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i++) {
        var e = entries[i];
        var v = e.target;
        if (!v || v.paused) continue;
        if (!e.isIntersecting || e.intersectionRatio < 0.1) {
          try { v.pause(); } catch (_) {}
        }
      }
    }, {threshold: [0, 0.1]});

    var watchVideo = function (v) {
      if (!v || v.__vtWatched) return;
      v.__vtWatched = true;
      try { io.observe(v); } catch (_) {}
      pauseIfPreview(v);
    };

    var existing = document.querySelectorAll('video');
    for (var i = 0; i < existing.length; i++) watchVideo(existing[i]);

    if (typeof MutationObserver === 'function') {
      var mo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var added = muts[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var n = added[j];
            if (!n || n.nodeType !== 1) continue;
            if (n.tagName === 'VIDEO') watchVideo(n);
            else if (n.querySelectorAll) {
              var inner = n.querySelectorAll('video');
              for (var k = 0; k < inner.length; k++) watchVideo(inner[k]);
            }
          }
        }
      });
      mo.observe(document.documentElement || document, {childList: true, subtree: true});
      window.addEventListener('pagehide', function () {
        try { mo.disconnect(); } catch (_) {}
        try { io.disconnect(); } catch (_) {}
      }, {once: true});
    }
  }
})();
`;

const isMainFrameUrl = (url?: string): boolean => {
  if (!url) return true;
  try {
    const {pathname} = new URL(url) as any;
    return MAIN_FRAME_PATHS.includes(pathname);
  } catch {
    return true;
  }
};

const focusRing = ({focused}: {focused: boolean}) => [
  styles.focusBase,
  focused && styles.focusedRing,
];

export const App = () => {
  const webRef = useRef(null);
  usePreventHideSplashScreen();
  const hideSplashScreenCallback = useHideSplashScreenCallback();

  const [loadError, setLoadError] = useState<string | null>(null);
  const [pageLoaded, setPageLoaded] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(false);
  const [osdText, setOsdText] = useState<string | null>(null);

  const initialLoadDoneRef = useRef(false);
  const controlsVisibleRef = useRef(false);
  const injectedRef = useRef(false);
  const injectionReadyRef = useRef(false);
  const injectionAttemptRef = useRef(0);
  const injectionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const batchTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const controlBarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const osdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const autoRetryRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastBackRef = useRef(0);

  const clearBatchTimers = useCallback(() => {
    batchTimersRef.current.forEach(t => clearTimeout(t));
    batchTimersRef.current = [];
  }, []);

  const showOsd = useCallback((text: string) => {
    setOsdText(text);
    if (osdTimerRef.current) clearTimeout(osdTimerRef.current);
    osdTimerRef.current = setTimeout(() => {
      setOsdText(null);
      osdTimerRef.current = null;
    }, OSD_TIMEOUT_MS);
  }, []);

  const bumpControlBarTimer = useCallback(() => {
    if (controlBarTimerRef.current) clearTimeout(controlBarTimerRef.current);
    controlBarTimerRef.current = setTimeout(() => {
      controlsVisibleRef.current = false;
      setControlsVisible(false);
      controlBarTimerRef.current = null;
    }, CONTROL_BAR_TIMEOUT_MS);
  }, []);

  const setControls = useCallback(
    (visible: boolean) => {
      controlsVisibleRef.current = visible;
      setControlsVisible(visible);
      if (controlBarTimerRef.current) {
        clearTimeout(controlBarTimerRef.current);
        controlBarTimerRef.current = null;
      }
      if (visible) bumpControlBarTimer();
    },
    [bumpControlBarTimer],
  );

  useEffect(() => {
    console.info(
      `[VegaTube] v${APP_VERSION} (TizenTube v${TIZENTUBE_VERSION} @ ${TIZENTUBE_COMMIT.slice(0, 12)})`,
    );
    return () => {
      clearBatchTimers();
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      if (injectionTimerRef.current) clearTimeout(injectionTimerRef.current);
      if (controlBarTimerRef.current) clearTimeout(controlBarTimerRef.current);
      if (osdTimerRef.current) clearTimeout(osdTimerRef.current);
    };
  }, [clearBatchTimers]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // Close native control strip first without leaking Back to YouTube.
      if (controlsVisibleRef.current) {
        setControls(false);
        return true;
      }
      const web = webRef.current as any;
      if (!web?.injectJavaScript) {
        return false;
      }
      const now = Date.now();
      if (now - lastBackRef.current < BACK_EXIT_WINDOW_MS) {
        console.info('[VegaTube] second Back -> exit');
        return false;
      }
      lastBackRef.current = now;
      web.injectJavaScript(BACK_SCRIPT);
      return true;
    });
    return () => sub.remove();
  }, [setControls]);

  const runControl = useCallback(
    (action: PlayerAction) => {
      const web = webRef.current as any;
      if (!web?.injectJavaScript) return;
      try {
        web.injectJavaScript(buildControlScript(action));
        if (controlsVisibleRef.current) bumpControlBarTimer();
      } catch (err) {
        console.warn('[VegaTube] control inject failed:', err);
      }
    },
    [bumpControlBarTimer],
  );

  useTVEventHandler(
    useCallback(
      (event: HWEvent) => {
        if (event.eventKeyAction !== 0) return;
        if (!pageLoaded || loadError) return;
        const type = event.eventType;
        if (type === 'menu') {
          setControls(!controlsVisibleRef.current);
        } else if (type === 'playPause' || type === 'playpause') {
          runControl('toggle');
        } else if (type === 'fastForward') {
          runControl('fwd10');
        } else if (type === 'rewind') {
          runControl('back10');
        } else if (type === 'next') {
          runControl('next');
        } else if (
          controlsVisibleRef.current &&
          (type === 'dpadLeft' ||
            type === 'dpadRight' ||
            type === 'dpadUp' ||
            type === 'dpadDown' ||
            type === 'select')
        ) {
          bumpControlBarTimer();
        }
      },
      [pageLoaded, loadError, setControls, runControl, bumpControlBarTimer],
    ),
  );

  const onMessage = useCallback(
    (event: any) => {
      const raw = event?.nativeEvent?.data;
      if (!raw) return;
      try {
        const msg = JSON.parse(raw);
        switch (msg.type) {
          case 'TT_READY':
            injectionReadyRef.current = true;
            injectionAttemptRef.current = 0;
            if (injectionTimerRef.current) {
              clearTimeout(injectionTimerRef.current);
              injectionTimerRef.current = null;
            }
            console.info(
              `[VegaTube] injection ready (app v${msg.appVersion}, ` +
                `TizenTube v${msg.ttVersion}, phase=${msg.phase ?? 'start'})`,
            );
            break;
          case 'TT_OSD':
            if (typeof msg.text === 'string' && msg.text) {
              showOsd(msg.text);
            }
            break;
          case 'TT_LOG':
            console.log(`[TizenTubeVega:web] ${msg.message}`);
            break;
          default:
            break;
        }
      } catch (_) {}
    },
    [showOsd],
  );

  const injectTizenTube = useCallback(() => {
    if (injectionReadyRef.current || injectedRef.current) return;
    const web = webRef.current as any;
    if (!web?.injectJavaScript) {
      console.warn('[VegaTube] injectJavaScript unavailable on this WebView');
      return;
    }
    try {
      clearBatchTimers();
      web.injectJavaScript('window.__TTV__=undefined;true;');
      web.injectJavaScript(PERF_SCRIPT);

      // Dispatch chunks in staggered micro-batches so YouTube UI stays responsive.
      const totalBatches = Math.ceil(INJECTION_CHUNK_COUNT / CHUNKS_PER_BATCH);
      for (let b = 0; b < totalBatches; b++) {
        const start = b * CHUNKS_PER_BATCH;
        const end = Math.min(start + CHUNKS_PER_BATCH, INJECTION_CHUNK_COUNT);
        const timer = setTimeout(() => {
          const w = webRef.current as any;
          if (!w?.injectJavaScript || injectionReadyRef.current) return;
          for (let idx = start; idx < end; idx++) {
            w.injectJavaScript(buildChunkScript(idx));
          }
          if (b === totalBatches - 1) {
            w.injectJavaScript(buildTriggerScript(INJECTION_CHUNK_COUNT));
          }
        }, b * BATCH_DELAY_MS);
        batchTimersRef.current.push(timer);
      }

      injectedRef.current = true;
      const attempt = injectionAttemptRef.current + 1;
      injectionAttemptRef.current = attempt;
      console.info(
        `[VegaTube] queued ${(INJECTION_JS.length / 1024).toFixed(0)} KB ` +
          `in ${INJECTION_CHUNK_COUNT} staggered chunks, attempt ${attempt}`,
      );

      if (injectionTimerRef.current) clearTimeout(injectionTimerRef.current);
      if (attempt <= 2) {
        injectionTimerRef.current = setTimeout(() => {
          if (injectionReadyRef.current) return;
          console.warn(
            `[VegaTube] no TT_READY after attempt ${attempt}; resending bundle`,
          );
          injectedRef.current = false;
          injectTizenTube();
        }, 9000);
      } else {
        console.warn('[VegaTube] injection did not report ready after 3 attempts');
      }
    } catch (err) {
      console.error('[VegaTube] injectJavaScript failed:', err);
    }
  }, [clearBatchTimers]);

  const onLoad = useCallback(
    (_event: WebViewNavigationEvent) => {
      console.info('[VegaTube] Page loading completed');
      autoRetryRef.current = 0;
      initialLoadDoneRef.current = true;
      setLoadError(null);
      setPageLoaded(true);
      injectedRef.current = false;
      injectionReadyRef.current = false;
      injectionAttemptRef.current = 0;
      clearBatchTimers();
      if (injectionTimerRef.current) {
        clearTimeout(injectionTimerRef.current);
        injectionTimerRef.current = null;
      }
      lastBackRef.current = 0;
      setControls(false);
      hideSplashScreenCallback();
      injectTizenTube();
    },
    [clearBatchTimers, hideSplashScreenCallback, injectTizenTube, setControls],
  );

  const onLoadStart = useCallback((_event: WebViewNavigationEvent) => {
    console.info('[VegaTube] Page loading started');
    // Only show the fullscreen black loading overlay on cold boot / manual retry,
    // never on in-app SPA navigations.
    if (!initialLoadDoneRef.current) {
      setPageLoaded(false);
    }
  }, []);

  const handleFailure = useCallback(
    (reason: string) => {
      console.error(`[VegaTube] ${reason}`);
      hideSplashScreenCallback();
      clearBatchTimers();
      injectedRef.current = false;
      injectionReadyRef.current = false;
      injectionAttemptRef.current = 0;
      if (injectionTimerRef.current) {
        clearTimeout(injectionTimerRef.current);
        injectionTimerRef.current = null;
      }
      lastBackRef.current = 0;
      setControls(false);

      if (autoRetryRef.current < MAX_AUTO_RETRIES) {
        const attempt = autoRetryRef.current + 1;
        const delay = RETRY_BASE_DELAY_MS * attempt;
        console.info(
          `[VegaTube] load failed (${reason}); auto-retry ${attempt}/${MAX_AUTO_RETRIES} in ${delay}ms`,
        );
        autoRetryRef.current = attempt;
        if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
        retryTimerRef.current = setTimeout(() => {
          (webRef.current as any)?.reload();
        }, delay);
        return;
      }
      setLoadError(reason);
    },
    [clearBatchTimers, hideSplashScreenCallback, setControls],
  );

  const onError = useCallback(
    ({nativeEvent: {code, url, description}}: WebViewErrorEvent) => {
      if (!isMainFrameUrl(url)) {
        return;
      }
      handleFailure(`onError: (${code}: ${url}) ${description}`);
    },
    [handleFailure],
  );

  const onHttpError = useCallback(
    ({
      nativeEvent: {url, statusCode: code, description, isMainFrame},
    }: WebViewHttpErrorEvent) => {
      if (isMainFrame) {
        handleFailure(`onHttpError: (${code}: ${url}) ${description}`);
      }
    },
    [handleFailure],
  );

  const retry = useCallback(() => {
    autoRetryRef.current = 0;
    initialLoadDoneRef.current = false;
    clearBatchTimers();
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    setLoadError(null);
    setPageLoaded(false);
    setControls(false);
    injectedRef.current = false;
    injectionReadyRef.current = false;
    injectionAttemptRef.current = 0;
    if (injectionTimerRef.current) {
      clearTimeout(injectionTimerRef.current);
      injectionTimerRef.current = null;
    }
    lastBackRef.current = 0;
    (webRef.current as any)?.reload();
  }, [clearBatchTimers, setControls]);

  return (
    <View style={styles.container}>
      <WebView
        ref={webRef}
        style={styles.webview}
        source={{uri: YOUTUBE_TV_URL}}
        hasTVPreferredFocus
        userAgent={TV_USER_AGENT}
        javaScriptEnabled
        domStorageEnabled
        allowSystemKeyEvents={false}
        allowsDefaultMediaControl={false}
        mixedContentMode="compatibility"
        mediaPlaybackRequiresUserAction={false}
        thirdPartyCookiesEnabled
        onLoad={onLoad}
        onLoadStart={onLoadStart}
        onError={onError}
        onHttpError={onHttpError}
        onMessage={onMessage}
      />

      {osdText && !loadError ? (
        <View style={styles.osdWrap} pointerEvents="none">
          <View style={styles.osdPill}>
            <Text style={styles.osdText}>{osdText}</Text>
          </View>
        </View>
      ) : null}

      {controlsVisible && !loadError ? (
        <View style={styles.controlBar}>
          <View style={styles.controlRow}>
            {(
              [
                ['toggle', 'Play / Pause'],
                ['back10', '-10s'],
                ['fwd10', '+10s'],
                ['speed', 'Speed'],
                ['next', 'Next'],
                ['settings', 'TT Settings'],
              ] as Array<[PlayerAction, string]>
            ).map(([action, label], index) => (
              <KeplerPressable
                key={action}
                hasTVPreferredFocus={index === 0}
                onPress={() => runControl(action)}
                style={state => [styles.controlButton, focusRing(state)]}>
                <Text style={styles.controlButtonText}>{label}</Text>
              </KeplerPressable>
            ))}
            <KeplerPressable
              onPress={() => setControls(false)}
              style={state => [styles.controlButton, styles.closeButton, focusRing(state)]}>
              <Text style={styles.controlButtonText}>Close</Text>
            </KeplerPressable>
          </View>
          <Text style={styles.controlHint}>
            Tip: Remote Play/Pause, Rewind (-10s), and Fast-Forward (+10s) work directly anytime
          </Text>
        </View>
      ) : null}

      {loadError && (
        <View style={styles.overlay}>
          <Text style={styles.errorTitle}>Couldn't load YouTube</Text>
          <Text style={styles.errorText}>{loadError}</Text>
          <Text style={styles.errorHint}>
            Check the Fire TV's network connection, then retry.
          </Text>
          <KeplerPressable
            hasTVPreferredFocus
            onPress={retry}
            style={state => [styles.retryButton, focusRing(state)]}>
            <Text style={styles.retryText}>Retry</Text>
          </KeplerPressable>
        </View>
      )}

      {!loadError && !pageLoaded && (
        <View style={styles.loadingOverlay} pointerEvents="none">
          <ActivityIndicator size="large" color="#ffffff" />
          <Text style={styles.loadingText}>Loading VegaTube...</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {flex: 1, backgroundColor: '#000000'},
  webview: {flex: 1, backgroundColor: '#000000'},
  osdWrap: {
    position: 'absolute',
    top: 32,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  osdPill: {
    backgroundColor: 'rgba(12, 16, 24, 0.88)',
    borderColor: 'rgba(255, 176, 46, 0.65)',
    borderWidth: 1.5,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 10,
  },
  osdText: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  controlBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingTop: 18,
    paddingBottom: 22,
    backgroundColor: 'rgba(10, 12, 18, 0.88)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  controlButton: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: '#1f2430',
    borderRadius: 8,
  },
  closeButton: {
    backgroundColor: '#2d2024',
  },
  controlButtonText: {color: '#fff', fontSize: 17, fontWeight: '600'},
  controlHint: {
    marginTop: 10,
    color: '#9aa4b8',
    fontSize: 14,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 16,
    color: '#aaaaaa',
    fontSize: 18,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 48,
  },
  errorTitle: {
    color: '#ffffff',
    fontSize: 24,
    marginBottom: 12,
  },
  errorText: {
    color: '#cccccc',
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 8,
  },
  errorHint: {
    color: '#888888',
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24,
  },
  retryButton: {
    paddingHorizontal: 32,
    paddingVertical: 12,
    backgroundColor: '#cc0000',
    borderRadius: 6,
  },
  retryText: {
    color: '#ffffff',
    fontSize: 18,
  },
  focusBase: {
    alignSelf: 'flex-start',
    borderWidth: 3,
    borderColor: 'transparent',
    borderRadius: 8,
  },
  focusedRing: {
    borderColor: '#ffb02e',
    shadowColor: '#ffb02e',
    shadowOpacity: 0.85,
    shadowRadius: 10,
    shadowOffset: {width: 0, height: 0},
    elevation: 10,
  },
});
