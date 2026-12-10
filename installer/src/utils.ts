import {RAW_BASE} from './constants';
import {Fyaisa} from './fyaisaClient';
import {ResolvedTheme} from './theme';
import {AppCategory, HubApp, RemapEntry} from './types';

export const normalizeHost = (raw: string): string =>
  String(raw || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .trim();

export const hostFilled = (h: string): boolean => {
  const host = normalizeHost(h);
  if (host === 'localhost') return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return host.split('.').every(part => parseInt(part, 10) <= 255);
  }
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host);
};

export const vegaText = (r: any): string => {
  const out = [r?.stdout, r?.stderr]
    .filter((s: any) => typeof s === 'string' && s.trim())
    .join('\n')
    .trim();
  return out || `(no output — exit ${r?.exitCode ?? '?'})`;
};

/**
 * Compare two dotted version strings: -1, 0, or 1. Numeric core parts and
 * numeric pre-release identifiers compare as numbers, so 2.0.0-10 is newer
 * than 2.0.0-2. Build metadata after '+' is ignored, per semver.
 */
export const versionCmp = (a: string, b: string): number => {
  const parse = (raw: string) => {
    const main = String(raw || '').trim().split('+')[0];
    const dash = main.indexOf('-');
    const core = dash < 0 ? main : main.slice(0, dash);
    const pre = dash < 0 ? '' : main.slice(dash + 1);
    return {
      nums: core.split('.').map(part => {
        const n = parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      }),
      pre: pre ? pre.split('.') : [],
      hasPre: pre.length > 0,
    };
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.nums.length, pb.nums.length); i++) {
    const da = pa.nums[i] ?? 0;
    const db = pb.nums[i] ?? 0;
    if (da < db) return -1;
    if (da > db) return 1;
  }
  if (!pa.hasPre && !pb.hasPre) return 0;
  if (!pa.hasPre) return 1;
  if (!pb.hasPre) return -1;
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i++) {
    const ia = pa.pre[i];
    const ib = pb.pre[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    const na = /^\d+$/.test(ia);
    const nb = /^\d+$/.test(ib);
    if (na && nb) {
      const da = ia.replace(/^0+/, '') || '0';
      const db = ib.replace(/^0+/, '') || '0';
      if (da.length !== db.length) return da.length < db.length ? -1 : 1;
      if (da !== db) return da < db ? -1 : 1;
    } else if (na !== nb) {
      return na ? -1 : 1;
    } else {
      if (ia < ib) return -1;
      if (ia > ib) return 1;
    }
  }
  return 0;
};

export const statusColor = (t: ResolvedTheme, s?: string) =>
  s === 'stable' ? t.success : s === 'beta' ? t.warn : t.textMuted;

export const describePc = async (fy: Fyaisa): Promise<string> => {
  try {
    const [ver, devs] = await Promise.all([
      fy.vega(['--version'], 15000),
      fy.vega(['device', 'list'], 25000),
    ]);
    const m = /Vega CLI Version:\s*([\d.]+)/.exec(ver.stdout);
    const n = (devs.stdout.match(/\d+\.\d+\.\d+\.\d+:\d+/g) || []).length;
    return `Vega CLI ${m ? m[1] : 'ok'} · ${n} device${n === 1 ? '' : 's'} connected`;
  } catch (e: any) {
    return `ElevSH reachable, but the Vega CLI failed (${e?.message || e})`;
  }
};

export const remoteIcon = (app: HubApp): {uri: string} | null => {
  if (app.icon) {
    return {uri: app.icon};
  }
  const p = (app.path ?? '').replace(/\/+$/, '');
  const dir = p.split('/').pop();
  return p && dir ? {uri: `${RAW_BASE}/${p}/assets/image/${dir}.png`} : null;
};

export const remapDisplay = (entry?: RemapEntry) => {
  if (!entry) return null;
  return {
    appId: entry.appId || entry.sourceAppId || '',
    appName: entry.appName || entry.sourceName || 'App',
    targetName: entry.targetName || '',
  };
};

export const matchesCategory = (
  a: HubApp,
  category: AppCategory,
  installed: Set<string>,
  favorites: Set<string>,
  isUpdatable: boolean,
): boolean => {
  if (category === 'all') return true;
  if (category === 'favorites') return favorites.has(a.id);
  if (category === 'installed') return installed.has(a.id);
  if (category === 'updates') return isUpdatable;
  const tags = (a.tags ?? []).map(t => t.toLowerCase());
  if (category === 'games') {
    return tags.some(t => ['game', 'puzzle', 'arcade', 'nes', 'doom', 'snake', '2048'].includes(t));
  }
  if (category === 'media') {
    return tags.some(t => ['media', 'youtube', 'movies', 'tv', 'streaming', 'vidsrc'].includes(t));
  }
  if (category === 'tools') {
    return tags.some(t =>
      ['utility', 'timer', 'clock', 'ambient', 'files', 'explorer', 'hub', 'fyaisa'].includes(t),
    );
  }
  return true;
};
