/**
 * Persistent storage helpers using Amazon's KeplerFileSystem (/data).
 * Note: encoding must always be uppercase 'UTF-8'.
 */
import {KeplerFileSystem} from '@amazon-devices/kepler-file-system';
import {Catalog, SavedPair} from './types';

const STORE_PATH = '/data/bridge.json';
const ONBOARD_PATH = '/data/onboarding.json';
const FAVORITES_PATH = '/data/favorites.json';
const CATALOG_CACHE_PATH = '/data/catalog_cache.json';

const writeJson = async (path: string, data: unknown) => {
  await KeplerFileSystem.removeFile(path).catch(() => {});
  await KeplerFileSystem.writeStringToFile(path, JSON.stringify(data), 'UTF-8');
};

const readJson = async <T>(path: string): Promise<T | null> => {
  if (!(await KeplerFileSystem.exists(path))) {
    return null;
  }
  const raw = await KeplerFileSystem.readFileAsString(path, 'UTF-8');
  return JSON.parse(raw) as T;
};

export const savePair = async (p: SavedPair) => {
  try {
    await writeJson(STORE_PATH, p);
    console.info(`[FYAISA] pairing saved to ${STORE_PATH}`);
  } catch (e: any) {
    console.error(`[FYAISA] could not save pairing: ${e?.message || e}`);
  }
};

export const loadPair = async (): Promise<SavedPair | null> => {
  try {
    const p = await readJson<SavedPair>(STORE_PATH);
    if (p && p.host && p.token) {
      console.info(`[FYAISA] pairing restored from ${STORE_PATH}`);
      return p;
    }
    return null;
  } catch (e: any) {
    console.error(`[FYAISA] could not read saved pairing: ${e?.message || e}`);
    return null;
  }
};

export const clearPair = async () => {
  try {
    await KeplerFileSystem.removeFile(STORE_PATH);
    console.info(`[FYAISA] pairing cleared (${STORE_PATH})`);
  } catch {
    // Missing file is fine; nothing to forget.
  }
};

export const loadOnboardingSeen = async (): Promise<boolean> => {
  try {
    const data = await readJson<{seen?: boolean}>(ONBOARD_PATH);
    return data?.seen === true;
  } catch {
    return false;
  }
};

export const saveOnboardingSeen = async () => {
  try {
    await writeJson(ONBOARD_PATH, {seen: true});
  } catch (e: any) {
    console.warn(`[FYAISA] could not save onboarding state: ${e?.message || e}`);
  }
};

export const loadFavorites = async (): Promise<string[]> => {
  try {
    const data = await readJson<{ids?: string[]}>(FAVORITES_PATH);
    return Array.isArray(data?.ids) ? data!.ids.filter(id => typeof id === 'string') : [];
  } catch {
    return [];
  }
};

export const saveFavorites = async (ids: string[]) => {
  try {
    await writeJson(FAVORITES_PATH, {ids});
  } catch (e: any) {
    console.warn(`[FYAISA] could not save favorites: ${e?.message || e}`);
  }
};

export const loadCachedCatalog = async (): Promise<Catalog | null> => {
  try {
    const data = await readJson<Catalog>(CATALOG_CACHE_PATH);
    if (data && Array.isArray(data.apps) && data.apps.length > 0) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
};

export const saveCachedCatalog = async (catalog: Catalog) => {
  try {
    await writeJson(CATALOG_CACHE_PATH, catalog);
  } catch (e: any) {
    console.warn(`[FYAISA] could not cache catalog: ${e?.message || e}`);
  }
};
