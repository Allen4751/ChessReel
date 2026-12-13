import type { CachedVideoEntry, SavedReelProject } from '../chess/types';
import { loadSavedProjects as loadLegacyLocalProjects } from './projects';

const DB_NAME = 'chessreel_offline_vault_v1';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_VIDEOS = 'videos';
const STORE_AUDIO = 'audio';
const STORE_GAMES = 'games';

const MAX_VIDEOS = 12;
const MAX_PROJECTS = 40;
const MAX_CACHED_URLS = 25;

let dbPromise: Promise<IDBDatabase> | null = null;
let migratedLegacy = false;

function openVaultDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_VIDEOS)) {
        db.createObjectStore(STORE_VIDEOS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_AUDIO)) {
        db.createObjectStore(STORE_AUDIO, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_GAMES)) {
        db.createObjectStore(STORE_GAMES, { keyPath: 'url' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Could not open offline vault.'));
    };
  });
  return dbPromise;
}

function idbGetAll<T>(storeName: string): Promise<T[]> {
  return openVaultDb().then(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve((req.result as T[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );
}

function idbPut<T>(storeName: string, value: T): Promise<void> {
  return openVaultDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

function idbDelete(storeName: string, key: string): Promise<void> {
  return openVaultDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  return openVaultDb().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error);
      }),
  );
}

/**
 * Loads saved projects from IndexedDB, seamlessly migrating any older localStorage projects.
 */
export async function loadVaultProjects(): Promise<SavedReelProject[]> {
  try {
    if (!migratedLegacy) {
      migratedLegacy = true;
      const legacy = loadLegacyLocalProjects();
      for (const proj of legacy) {
        await idbPut(STORE_PROJECTS, proj);
      }
    }
    const items = await idbGetAll<SavedReelProject>(STORE_PROJECTS);
    return items.sort(
      (a, b) => new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime(),
    );
  } catch {
    return loadLegacyLocalProjects();
  }
}

export async function saveVaultProject(project: SavedReelProject): Promise<SavedReelProject[]> {
  try {
    await idbPut(STORE_PROJECTS, project);
    const all = await loadVaultProjects();
    if (all.length > MAX_PROJECTS) {
      const extra = all.slice(MAX_PROJECTS);
      for (const item of extra) {
        await idbDelete(STORE_PROJECTS, item.id);
      }
      return all.slice(0, MAX_PROJECTS);
    }
    return all;
  } catch {
    return loadLegacyLocalProjects();
  }
}

export async function deleteVaultProject(id: string): Promise<SavedReelProject[]> {
  try {
    await idbDelete(STORE_PROJECTS, id);
    return await loadVaultProjects();
  } catch {
    return [];
  }
}

/**
 * Cached rendered MP4 reels stored offline in IndexedDB for instant replay & native sharing.
 */
export async function loadCachedVideos(): Promise<CachedVideoEntry[]> {
  try {
    const all = await idbGetAll<CachedVideoEntry>(STORE_VIDEOS);
    return all.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  } catch {
    return [];
  }
}

export async function saveCachedVideo(entry: CachedVideoEntry): Promise<CachedVideoEntry[]> {
  try {
    await idbPut(STORE_VIDEOS, entry);
    const all = await loadCachedVideos();
    if (all.length > MAX_VIDEOS) {
      const extra = all.slice(MAX_VIDEOS);
      for (const item of extra) {
        await idbDelete(STORE_VIDEOS, item.id);
      }
      return all.slice(0, MAX_VIDEOS);
    }
    return all;
  } catch {
    return [];
  }
}

export async function deleteCachedVideo(id: string): Promise<CachedVideoEntry[]> {
  try {
    await idbDelete(STORE_VIDEOS, id);
    return await loadCachedVideos();
  } catch {
    return [];
  }
}

interface StoredCustomAudio {
  id: string;
  name: string;
  sampleRate: number;
  samplesBuffer: ArrayBuffer;
}

export async function saveCustomAudioToVault(
  name: string,
  samples: Float32Array,
  sampleRate: number,
): Promise<void> {
  try {
    const copy = new Float32Array(samples);
    await idbPut<StoredCustomAudio>(STORE_AUDIO, {
      id: 'active_custom_music',
      name,
      sampleRate,
      samplesBuffer: copy.buffer,
    });
  } catch {
    // Ignore quota failures
  }
}

export async function loadCustomAudioFromVault(): Promise<{
  name: string;
  samples: Float32Array;
  sampleRate: number;
} | null> {
  try {
    const rec = await idbGet<StoredCustomAudio>(STORE_AUDIO, 'active_custom_music');
    if (!rec?.samplesBuffer) return null;
    return {
      name: rec.name,
      sampleRate: rec.sampleRate,
      samples: new Float32Array(rec.samplesBuffer),
    };
  } catch {
    return null;
  }
}

export interface CachedRemoteGame {
  url: string;
  pgn: string;
  orientation?: 'white' | 'black';
  cachedAt: string;
}

export async function cacheRemoteGame(
  url: string,
  pgn: string,
  orientation?: 'white' | 'black',
): Promise<void> {
  try {
    const key = url.trim().toLowerCase();
    await idbPut<CachedRemoteGame>(STORE_GAMES, {
      url: key,
      pgn,
      orientation,
      cachedAt: new Date().toISOString(),
    });
    const all = await idbGetAll<CachedRemoteGame>(STORE_GAMES);
    if (all.length > MAX_CACHED_URLS) {
      all.sort((a, b) => new Date(a.cachedAt).getTime() - new Date(b.cachedAt).getTime());
      for (const oldest of all.slice(0, all.length - MAX_CACHED_URLS)) {
        await idbDelete(STORE_GAMES, oldest.url);
      }
    }
  } catch {
    // Ignore
  }
}

export async function getCachedRemoteGame(url: string): Promise<CachedRemoteGame | null> {
  try {
    const rec = await idbGet<CachedRemoteGame>(STORE_GAMES, url.trim().toLowerCase());
    return rec ?? null;
  } catch {
    return null;
  }
}
