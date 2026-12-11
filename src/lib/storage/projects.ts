import type { MoveOverride, ReelSettings, SavedReelProject } from '../chess/types';

const STORAGE_KEY = 'chessreel_projects_v1';

export function loadSavedProjects(): SavedReelProject[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProjectToStorage(project: SavedReelProject): SavedReelProject[] {
  const existing = loadSavedProjects();
  const filtered = existing.filter((p) => p.id !== project.id);
  const updated = [project, ...filtered].slice(0, 25);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function deleteProjectFromStorage(id: string): SavedReelProject[] {
  const updated = loadSavedProjects().filter((p) => p.id !== id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore
  }
  return updated;
}

interface SharePayload {
  pgn: string;
  settings: Partial<ReelSettings>;
  moveOverrides?: Record<number, MoveOverride>;
}

/**
 * Encodes a game PGN + settings + annotations into a URL hash so anyone with the link can replay it in-browser.
 */
export function buildShareUrl(
  pgn: string,
  settings: ReelSettings,
  moveOverrides?: Record<number, MoveOverride>,
): string {
  const shareSettings: Partial<ReelSettings> = {
    ...settings,
    watermarkLogoDataUrl: undefined,
    musicTrack: settings.musicTrack === 'custom' ? 'none' : settings.musicTrack,
    customMusicName: undefined,
  };
  const payload: SharePayload = { pgn, settings: shareSettings, moveOverrides };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const url = new URL(window.location.href);
  url.hash = `reel=${base64}`;
  return url.toString();
}

export function parseShareUrlHash(): SharePayload | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash;
  if (!hash.startsWith('#reel=')) return null;
  try {
    let b64 = hash.slice(6).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as SharePayload;
    if (typeof parsed?.pgn === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}
