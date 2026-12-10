import {AppCategory, Catalog, SortMode} from './types';

export const CATALOG_URL = 'https://raw.githubusercontent.com/AaronYTDev/FYAISA/main/catalog.json';
export const HUB_URL = 'https://github.com/AaronYTDev/FYAISA';
export const RAW_BASE = 'https://raw.githubusercontent.com/AaronYTDev/FYAISA/main';
/** Hub version, kept in step with installer/manifest.toml. */
export const HUB_VERSION = '2.1.0';

export const BRIDGE_PORT = 47821;
export const PAIR_POLL_MS = 2000;
/** This app's id, sent as X-FYAISA-App; the bridge treats us as the owner. */
export const HUB_APP_ID = 'app.fyaisa.hub.main';

export const HOST_PREFIX = '192.168.';

/**
 * Row icons: the same artwork the launcher tiles use, bundled with the hub
 * so the list shows them with no network. Catalog ids without an entry here
 * render their row via remoteIcon or without an icon.
 */
export const APP_ICONS: Record<string, any> = {
  'app.snake.main': require('../assets/image/snake.png'),
  'app.doom.main': require('../assets/image/doom.png'),
  'app.smb.main': require('../assets/image/smb.png'),
  'app.vegatube.main': require('../assets/image/vegatube.png'),
  'app.fyaisa.files.main': require('../assets/image/fileexplorer.png'),
  'app.cinevega.main': require('../assets/image/cinevega.png'),
  'app.fyaisa.hub.main': require('../assets/image/fyaisa.png'),
  'app.tvtimer.main': require('../assets/image/tvtimer.png'),
  'app.fyaisa.g2048.main': require('../assets/image/g2048.png'),
  'app.fyaisa.blockdrop.main': require('../assets/image/blockdrop.png'),
  'app.fyaisa.neonbreak.main': require('../assets/image/neonbreak.png'),
  'app.fyaisa.ambient.main': require('../assets/image/ambient.png'),
};

export const FALLBACK_CATALOG: Catalog = {
  hub: {name: 'FYAISA', tagline: 'Catalog unavailable — showing built-in list'},
  apps: [
    {
      id: 'app.fyaisa.hub.main',
      name: 'FYAISA',
      summary: 'The homebrew hub itself. Update it from here when a new build ships.',
      path: 'installer',
      version: '2.1.0',
      license: 'GPL-3.0-only',
      tags: ['fyaisa', 'hub', 'installer', 'offline'],
      containsAds: false,
      requiresNetwork: true,
      status: 'stable',
    },
    {
      id: 'app.vegatube.main',
      name: 'VegaTube',
      summary: 'Ad-free, sponsor-free YouTube for Vega OS Fire TV Sticks.',
      path: 'apps/vegatube',
      version: '1.4.0',
      license: 'GPL-3.0-only',
      tags: ['youtube', 'adblock', 'sponsorblock', 'media'],
      containsAds: false,
      requiresNetwork: true,
      status: 'stable',
    },
    {
      id: 'app.cinevega.main',
      name: 'Cinevega',
      summary: 'Movies and TV streaming with TMDB metadata and VidSrc playback.',
      path: 'apps/cinevega',
      version: '1.0.5',
      license: 'GPL-3.0-only',
      tags: ['movies', 'tv', 'streaming', 'vidsrc', 'media'],
      containsAds: false,
      requiresNetwork: true,
      status: 'stable',
    },
    {
      id: 'app.fyaisa.blockdrop.main',
      name: 'BlockDrop',
      summary: 'Offline falling-block puzzle with ghost piece, hold slot, and wall-kick rotation.',
      path: 'apps/blockdrop',
      version: '1.0.0',
      license: 'GPL-3.0-only',
      tags: ['game', 'puzzle', 'arcade', 'offline', 'native'],
      containsAds: false,
      requiresNetwork: false,
      status: 'stable',
    },
    {
      id: 'app.fyaisa.neonbreak.main',
      name: 'NeonBreak',
      summary: 'Offline 60fps retro brick breaker with 5 stages, armored bricks, and power-ups.',
      path: 'apps/neonbreak',
      version: '1.0.0',
      license: 'GPL-3.0-only',
      tags: ['game', 'arcade', 'brick-breaker', 'offline', 'native'],
      containsAds: false,
      requiresNetwork: false,
      status: 'stable',
    },
    {
      id: 'app.fyaisa.g2048.main',
      name: '2048',
      summary: 'The sliding-tile puzzle, fully offline and driven by the D-pad.',
      path: 'apps/g2048',
      version: '1.1.0',
      license: 'GPL-3.0-only',
      tags: ['2048', 'puzzle', 'game', 'offline', 'native'],
      containsAds: false,
      requiresNetwork: false,
      status: 'stable',
    },
    {
      id: 'app.doom.main',
      name: 'DOOM (Shareware)',
      summary:
        "id Software's DOOM Episode One, compiled to WebAssembly, running fully offline on your Fire TV.",
      path: 'apps/doom',
      version: '1.1.1',
      license: 'GPL-3.0-only',
      tags: ['game', 'doom', 'wasm', 'offline'],
      containsAds: false,
      requiresNetwork: false,
      status: 'stable',
    },
    {
      id: 'app.snake.main',
      name: 'Google Snake',
      summary: "Google's snake arcade game in a TV app. Needs internet, no account.",
      path: 'apps/snake',
      version: '1.1.5',
      license: 'GPL-3.0-only',
      tags: ['game', 'snake'],
      containsAds: false,
      requiresNetwork: true,
      status: 'stable',
    },
    {
      id: 'app.smb.main',
      name: 'Super Mario Bros',
      summary: 'NES SMB emulator (jsnes). Downloads the ROM on first launch.',
      path: 'apps/smb',
      version: '1.0.1',
      license: 'GPL-3.0-only',
      tags: ['game', 'nes', 'smb', 'emulator'],
      containsAds: false,
      requiresNetwork: true,
      status: 'beta',
    },
    {
      id: 'app.fyaisa.ambient.main',
      name: 'VegaClock',
      summary: 'Living-room TV clock and ambient focus dashboard with 4 themes and OLED pixel shift.',
      path: 'apps/ambient',
      version: '1.0.0',
      license: 'GPL-3.0-only',
      tags: ['clock', 'ambient', 'utility', 'offline', 'native'],
      containsAds: false,
      requiresNetwork: false,
      status: 'stable',
    },
    {
      id: 'app.tvtimer.main',
      name: 'TV Timer',
      summary: 'Stopwatch with lap splits and countdown timer with presets. Works fully offline.',
      path: 'apps/tvtimer',
      version: '1.1.0',
      license: 'GPL-3.0-only',
      tags: ['timer', 'stopwatch', 'countdown', 'utility', 'offline', 'native'],
      containsAds: false,
      requiresNetwork: false,
      status: 'stable',
    },
    {
      id: 'app.fyaisa.files.main',
      name: 'ElevSH Files',
      summary: 'D-pad file explorer for your Fire TV, driven over the ElevSH bridge.',
      path: 'apps/fileexplorer',
      version: '1.2.4',
      license: 'GPL-3.0-only',
      tags: ['files', 'explorer', 'elevsh', 'utility'],
      containsAds: false,
      requiresNetwork: true,
      status: 'stable',
    },
  ],
};

export const HOST_KEYS = [
  '1', '2', '3', '4', '5', '6', '7', '8', '9', '0',
  '.', '⌫', 'C',
];

export const SEARCH_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-. '.split('');
export const SEARCH_MAX = 32;

export const CMD_KEYS = [
  ...'abcdefghijklmnopqrstuvwxyz',
  ...'0123456789',
  ' ', '.', '/', '_', '-', ':', '=', ',', '@', '+',
];
export const CMD_MAX = 80;
export const CMD_PRESETS = ['ls /data', 'ls -la /data', 'ls /'];

export const TOOL_SCREENS = new Set([
  '__systemapps__',
  '__runningapps__',
  '__terminal__',
  '__debloat__',
]);

export const DEBLOAT_PRESET: {id: string; name: string}[] = [
  {id: 'com.netflix.kepler.main', name: 'Netflix'},
  {id: 'com.disney.disneyplus.main', name: 'Disney+'},
  {id: 'com.cbs.ott.main', name: 'CBS / Paramount+'},
  {id: 'com.skill.spotify.main', name: 'Spotify'},
  {id: 'com.amazon.music.kepler.main', name: 'Amazon Music'},
  {id: 'com.amazon.recommendation.service.main', name: 'Recommendations'},
  {id: 'com.amazon.admanager.service.main', name: 'Ad manager'},
  {id: 'com.amazon.adep.analyzer', name: 'Ad platform (adep)'},
  {id: 'com.amazon.minerva', name: 'Minerva telemetry'},
  {id: 'com.amazon.mediametrics.service', name: 'Media metrics'},
];
export const DEBLOAT_PRESET_MAP = new Map(DEBLOAT_PRESET.map(e => [e.id, e.name]));

export const DEBLOAT_KEEP = new Set([
  'app.fyaisa.hub.main',
  'com.amazon.smplighthouse.launcher.main',
  'com.amazon.vegatvsettings.main',
  'com.amazon.dev.shell.service',
  'com.amazon.vegaoobe.main',
]);

export const REMOTE_BUTTON_TARGETS: {
  id: string;
  label: string;
  buttonName: string;
  recommendedAppId: string;
  hint: string;
}[] = [
  {
    id: 'com.amazon.firetv.youtube.main',
    label: 'YouTube',
    buttonName: 'YouTube button / tile',
    recommendedAppId: 'app.vegatube.main',
    hint: 'Most popular: maps the YouTube shortcut directly to ad-free VegaTube.',
  },
  {
    id: 'com.netflix.kepler.main',
    label: 'Netflix',
    buttonName: 'Netflix button',
    recommendedAppId: 'app.cinevega.main',
    hint: 'Physical Netflix button on the Fire TV remote.',
  },
  {
    id: 'com.disney.disneyplus.main',
    label: 'Disney+',
    buttonName: 'Disney+ button',
    recommendedAppId: 'app.cinevega.main',
    hint: 'Physical Disney+ button on the Fire TV remote.',
  },
  {
    id: 'com.cbs.ott.main',
    label: 'Paramount+',
    buttonName: 'Paramount+ / CBS button',
    recommendedAppId: 'app.vegatube.main',
    hint: 'Physical Paramount+ shortcut button.',
  },
  {
    id: 'com.skill.spotify.main',
    label: 'Spotify',
    buttonName: 'Spotify shortcut',
    recommendedAppId: 'app.fyaisa.ambient.main',
    hint: 'Replaces the Spotify shortcut tile.',
  },
  {
    id: 'com.amazon.music.kepler.main',
    label: 'Amazon Music',
    buttonName: 'Amazon Music button',
    recommendedAppId: 'app.fyaisa.blockdrop.main',
    hint: 'Physical Amazon Music shortcut button.',
  },
];

export const APP_CATEGORIES: {id: AppCategory; label: string}[] = [
  {id: 'all', label: 'All'},
  {id: 'favorites', label: '★ Favorites'},
  {id: 'media', label: 'Media'},
  {id: 'games', label: 'Games'},
  {id: 'tools', label: 'Tools'},
  {id: 'installed', label: 'Installed'},
  {id: 'updates', label: 'Updates'},
];

export const SORT_MODES: {id: SortMode; label: string}[] = [
  {id: 'default', label: 'Sort: Default'},
  {id: 'name', label: 'Sort: A–Z'},
  {id: 'updated', label: 'Sort: Recent'},
  {id: 'installed', label: 'Sort: Installed'},
];
