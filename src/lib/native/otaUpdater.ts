import { CapacitorHttp, WebView } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { isNativeApp } from './bridge';

export interface OtaFileEntry {
  path: string;
  size: number;
  sha256: string;
}

export interface OtaManifest {
  /** Bumped only when the native Android shell changes and a new APK is genuinely required. */
  nativeVersion?: number;
  version: string;
  builtAt: string;
  githubRepo?: string;
  commitSha?: string;
  buildNumber?: number;
  files: OtaFileEntry[];
}

export interface OtaCheckResult {
  status: 'up-to-date' | 'staged' | 'apk-available' | 'error' | 'unavailable';
  localVersion?: string;
  remoteVersion?: string;
  builtAt?: string;
  nativePath?: string;
  changedFilesCount?: number;
  apkDownloadUrl?: string;
  message?: string;
}

const DEFAULT_LIVE_APP_URL = 'https://chessreel.netlify.app';

const OTA_ORIGIN_STORAGE_KEY = 'chessreel_ota_origin_v1';
const PENDING_PERSIST_KEY = 'chessreel_pending_persist_ota_v1';

export function getLiveUpdateOrigin(): string {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(OTA_ORIGIN_STORAGE_KEY);
      if (saved && /^https?:\/\/[^/]+/i.test(saved.trim())) {
        return saved.trim().replace(/\/+$/, '');
      }
    } catch {
      // ignore storage errors
    }
  }
  return DEFAULT_LIVE_APP_URL.replace(/\/+$/, '');
}

export function setLiveUpdateOrigin(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/]+/i.test(trimmed)) {
    throw new Error('Please enter a valid https:// app deployment URL.');
  }
  window.localStorage.setItem(OTA_ORIGIN_STORAGE_KEY, trimmed);
  return trimmed;
}

export function resetLiveUpdateOrigin(): string {
  window.localStorage.removeItem(OTA_ORIGIN_STORAGE_KEY);
  return DEFAULT_LIVE_APP_URL.replace(/\/+$/, '');
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return arrayBufferToBase64(bytes.buffer);
}

export async function readLocalOtaManifest(): Promise<OtaManifest | null> {
  try {
    const res = await fetch(`/ota-manifest.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as OtaManifest;
    if (!data || typeof data.version !== 'string' || !Array.isArray(data.files)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

/**
 * Ensures any newly activated OTA bundle path is persisted natively right after WebView reload.
 */
export async function finalizePendingOtaPersistence(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const pending = window.localStorage.getItem(PENDING_PERSIST_KEY);
    if (!pending) return;
    await WebView.persistServerBasePath();
    window.localStorage.removeItem(PENDING_PERSIST_KEY);
  } catch {
    // Retry on next boot
  }
}

async function fetchRemoteFileAsBase64(url: string): Promise<string> {
  if (isNativeApp()) {
    const resp = await CapacitorHttp.get({
      url,
      responseType: 'arraybuffer',
      connectTimeout: 8000,
      readTimeout: 20000,
    });
    if (resp.status < 200 || resp.status >= 300) {
      throw new Error(`HTTP ${resp.status} while downloading update file.`);
    }
    if (typeof resp.data === 'string') {
      return resp.data;
    }
    if (resp.data instanceof ArrayBuffer) {
      return arrayBufferToBase64(resp.data);
    }
    if (typeof resp.data === 'object' && resp.data !== null) {
      return utf8ToBase64(JSON.stringify(resp.data));
    }
  }

  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} while downloading update file.`);
  }
  return arrayBufferToBase64(await res.arrayBuffer());
}

async function fetchLocalFileAsBase64(relPath: string): Promise<string | null> {
  try {
    const clean = relPath.replace(/^\/+/, '');
    const res = await fetch(`/${clean}`);
    if (!res.ok) return null;
    return arrayBufferToBase64(await res.arrayBuffer());
  } catch {
    return null;
  }
}


const B64_CHUNK = 3 * 1024 * 1024; // chars per bridge call, multiple of 4

async function writeBase64Chunked(destPath: string, base64: string): Promise<void> {
  if (base64.length <= B64_CHUNK) {
    await Filesystem.writeFile({ path: destPath, data: base64, directory: Directory.Data, recursive: true });
    return;
  }
  for (let i = 0; i < base64.length; i += B64_CHUNK) {
    const part = base64.slice(i, i + B64_CHUNK);
    if (i === 0) {
      await Filesystem.writeFile({ path: destPath, data: part, directory: Directory.Data, recursive: true });
    } else {
      await Filesystem.appendFile({ path: destPath, data: part, directory: Directory.Data });
    }
  }
}

async function fileAlreadyStaged(destPath: string, size: number): Promise<boolean> {
  try {
    const st = await Filesystem.stat({ path: destPath, directory: Directory.Data });
    return st.size === size;
  } catch {
    return false;
  }
}

/** Copies an unchanged file into the new bundle without re-downloading it. */
async function copyUnchangedFile(rel: string, destPath: string, prevBundleRoot: string | null): Promise<boolean> {
  // 1) Native-side copy from the bundle we are running now (no memory use, instant).
  if (prevBundleRoot) {
    try {
      await Filesystem.copy({
        from: `${prevBundleRoot}/${rel}`,
        directory: Directory.Data,
        to: destPath,
        toDirectory: Directory.Data,
      });
      return true;
    } catch {
      // fall through
    }
  }
  // 2) First update after install: read it from the APK's own assets, in slices.
  try {
    const res = await fetch(`/${rel}`);
    if (!res.ok) return false;
    const bytes = new Uint8Array(await res.arrayBuffer());
    const sliceBytes = (B64_CHUNK / 4) * 3;
    for (let i = 0; i < bytes.length; i += sliceBytes) {
      const part = arrayBufferToBase64(bytes.slice(i, i + sliceBytes).buffer);
      if (i === 0) {
        await Filesystem.writeFile({ path: destPath, data: part, directory: Directory.Data, recursive: true });
      } else {
        await Filesystem.appendFile({ path: destPath, data: part, directory: Directory.Data });
      }
    }
    if (bytes.length === 0) {
      await Filesystem.writeFile({ path: destPath, data: '', directory: Directory.Data, recursive: true });
    }
    return true;
  } catch {
    return false;
  }
}

async function pruneOldOtaBundles(keepVersion: string): Promise<void> {
  try {
    const listed = await Filesystem.readdir({
      path: 'ota-bundles',
      directory: Directory.Data,
    });
    for (const item of listed.files) {
      const name = typeof item === 'string' ? item : item.name;
      if (name && name !== keepVersion) {
        await Filesystem.rmdir({
          path: `ota-bundles/${name}`,
          directory: Directory.Data,
          recursive: true,
        }).catch(() => {});
      }
    }
  } catch {
    // Directory may not exist yet
  }
}

async function checkGitHubReleaseManifest(
  localManifest: OtaManifest | null,
): Promise<OtaCheckResult | null> {
  const repo = localManifest?.githubRepo;
  if (!repo || !/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repo)) {
    return null;
  }
  const manifestUrl = `https://github.com/${repo}/releases/download/latest/ota-manifest.json?t=${Date.now()}`;
  const apkUrl = `https://github.com/${repo}/releases/download/latest/ChessReel.apk`;

  try {
    const resp = await CapacitorHttp.get({
      url: manifestUrl,
      responseType: 'json',
      connectTimeout: 5500,
      readTimeout: 8000,
    });
    if (resp.status < 200 || resp.status >= 300) return null;
    const remote =
      typeof resp.data === 'string'
        ? (JSON.parse(resp.data) as OtaManifest)
        : (resp.data as OtaManifest);

    if (!remote || typeof remote.version !== 'string') return null;

    // Only ask for a reinstall when the native Android shell itself changed.
    // Everything else (screens, logic, styles) is delivered in-app by the web update below.
    const remoteNative = remote.nativeVersion ?? 1;
    const localNative = localManifest?.nativeVersion ?? 1;
    if (remoteNative > localNative) {
      return {
        status: 'apk-available',
        localVersion: localManifest?.version,
        remoteVersion: remote.version,
        builtAt: remote.builtAt,
        apkDownloadUrl: apkUrl,
        message: 'This update changes the Android app itself, so it needs a one-time install.',
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Checks GitHub Releases (when installed from CI APK) and the live deployed app server
 * for newer builds, downloading only changed assets into local Capacitor storage.
 */
export async function checkAndStageOtaUpdate(): Promise<OtaCheckResult> {
  const localManifest = await readLocalOtaManifest();
  const localVersion = localManifest?.version;

  if (!isNativeApp()) {
    return {
      status: 'unavailable',
      localVersion: localVersion ?? 'web',
      message: 'Web builds update automatically on reload.',
    };
  }

  // First check GitHub Releases if this APK was built by GitHub Actions
  const ghUpdate = await checkGitHubReleaseManifest(localManifest);
  if (ghUpdate) {
    return ghUpdate;
  }

  const origin = getLiveUpdateOrigin();
  const manifestUrl = `${origin}/ota-manifest.json?t=${Date.now()}`;

  let remoteManifest: OtaManifest;
  try {
    const resp = await CapacitorHttp.get({
      url: manifestUrl,
      responseType: 'json',
      connectTimeout: 5500,
      readTimeout: 8000,
    });
    if (resp.status < 200 || resp.status >= 300) {
      return {
        status: 'error',
        localVersion,
        message: `Update server returned HTTP ${resp.status}.`,
      };
    }
    const parsed =
      typeof resp.data === 'string' ? (JSON.parse(resp.data) as OtaManifest) : (resp.data as OtaManifest);

    if (
      !parsed ||
      typeof parsed.version !== 'string' ||
      !Array.isArray(parsed.files) ||
      !parsed.files.some((f) => f.path === 'index.html')
    ) {
      return {
        status: 'error',
        localVersion,
        message: 'Invalid update manifest from server.',
      };
    }
    remoteManifest = parsed;
  } catch (err) {
    return {
      status: 'error',
      localVersion,
      message: err instanceof Error ? err.message : 'Could not reach update server.',
    };
  }

  if (localVersion && remoteManifest.version === localVersion) {
    return {
      status: 'up-to-date',
      localVersion,
      remoteVersion: remoteManifest.version,
      builtAt: remoteManifest.builtAt,
      message: 'App is up to date.',
    };
  }

  const localShaByPath = new Map<string, string>();
  for (const f of localManifest?.files ?? []) {
    localShaByPath.set(f.path, f.sha256);
  }

  const bundleRoot = `ota-bundles/${remoteManifest.version}`;
  let changedFilesCount = 0;

  const prevBundleRoot = localVersion ? `ota-bundles/${localVersion}` : null;

  for (const file of remoteManifest.files) {
    const cleanRel = file.path.replace(/^\/+/, '');
    const destPath = `${bundleRoot}/${cleanRel}`;
    const unchanged = localShaByPath.get(cleanRel) === file.sha256;

    // Resume support: skip files already staged by an interrupted earlier attempt.
    if (await fileAlreadyStaged(destPath, file.size)) continue;

    if (unchanged && (await copyUnchangedFile(cleanRel, destPath, prevBundleRoot))) {
      continue;
    }

    changedFilesCount++;
    const base64Data = await fetchRemoteFileAsBase64(`${origin}/${cleanRel}`);
    await writeBase64Chunked(destPath, base64Data);
  }

  await Filesystem.writeFile({
    path: `${bundleRoot}/ota-manifest.json`,
    data: utf8ToBase64(JSON.stringify(remoteManifest, null, 2)),
    directory: Directory.Data,
    recursive: true,
  });

  const uriResult = await Filesystem.getUri({
    path: bundleRoot,
    directory: Directory.Data,
  });

  const nativePath = decodeURIComponent(uriResult.uri.replace(/^file:\/\//, ''));
  await pruneOldOtaBundles(remoteManifest.version);

  return {
    status: 'staged',
    localVersion,
    remoteVersion: remoteManifest.version,
    builtAt: remoteManifest.builtAt,
    nativePath,
    changedFilesCount,
    message: `Update ${remoteManifest.version} downloaded and ready.`,
  };
}

/**
 * Switches Capacitor's local WebView asset path to the newly downloaded bundle and reloads.
 */
export async function applyStagedOtaUpdate(nativePath: string, version: string): Promise<void> {
  if (!isNativeApp()) return;
  try {
    window.localStorage.setItem(PENDING_PERSIST_KEY, version);
  } catch {
    // ignore
  }
  await WebView.setServerBasePath({ path: nativePath });
  await WebView.persistServerBasePath();
}
