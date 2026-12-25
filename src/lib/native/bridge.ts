import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Network } from '@capacitor/network';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { pgnFromRawMoves960 } from '../chess/chess960';
import { Chess } from 'chess.js';

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getAppPlatform(): 'ios' | 'android' | 'web' {
  try {
    const p = Capacitor.getPlatform();
    if (p === 'ios' || p === 'android') return p;
    return 'web';
  } catch {
    return 'web';
  }
}

/**
 * Initializes native status bar and splash screen behavior on Capacitor iOS/Android.
 */
export async function initNativeShell(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    if (getAppPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: '#262421' });
    }
  } catch {
    // Ignore on platforms where StatusBar API is unavailable
  }
  try {
    await SplashScreen.hide();
  } catch {
    // Ignore
  }
}

/**
 * Reactive online/offline listener combining Capacitor Network plugin and browser events.
 */
export async function readClipboardText(): Promise<string> {
  if (isNativeApp()) {
    const { Clipboard } = await import('@capacitor/clipboard');
    const res = await Clipboard.read();
    return typeof res.value === 'string' ? res.value : '';
  }
  return navigator.clipboard.readText();
}

export function subscribeNetworkStatus(onChange: (online: boolean) => void): () => void {
  let active = true;
  const initialOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  onChange(initialOnline);

  let navOnline = initialOnline;
  let capOnline: boolean | null = null;
  const emit = () => active && onChange(navOnline || capOnline === true);
  const onOnline = () => {
    navOnline = true;
    emit();
  };
  const onOffline = () => {
    navOnline = false;
    emit();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
  }

  let capHandle: { remove: () => Promise<void> } | null = null;
  if (isNativeApp()) {
    void Network.getStatus()
      .then((st) => {
        capOnline = st.connected;
        emit();
      })
      .catch(() => {});

    void Network.addListener('networkStatusChange', (st) => {
      capOnline = st.connected;
      emit();
    })
      .then((handle) => {
        capHandle = handle;
      })
      .catch(() => {});
  }

  return () => {
    active = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    }
    if (capHandle) {
      void capHandle.remove().catch(() => {});
    }
  };
}

let lastHapticAt = 0;

export async function triggerHapticImpact(level: 'light' | 'medium' = 'light'): Promise<void> {
  const now = Date.now();
  if (now - lastHapticAt < 35) return;
  lastHapticAt = now;

  if (isNativeApp()) {
    try {
      await Haptics.impact({
        style: level === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
      });
      return;
    } catch {
      // Fallback ignored
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(level === 'medium' ? 14 : 6);
    } catch {
      // Ignore
    }
  }
}

export async function triggerHapticSuccess(): Promise<void> {
  if (isNativeApp()) {
    try {
      await Haptics.notification({ type: NotificationType.Success });
      return;
    } catch {
      // Ignore
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate([12, 40, 18]);
    } catch {
      // Ignore
    }
  }
}

/**
 * Keeps the device screen awake while rendering & encoding an MP4 reel.
 */
export async function acquireExportWakeLock(): Promise<() => Promise<void>> {
  let released = false;
  let webSentinel: { release: () => Promise<void> } | null = null;

  if (isNativeApp()) {
    try {
      await KeepAwake.keepAwake();
    } catch {
      // Ignore if unsupported
    }
  } else if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
    try {
      const wl = (navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      }).wakeLock;
      if (wl) {
        webSentinel = await wl.request('screen');
      }
    } catch {
      // Browser may deny wake lock if low battery / backgrounded
    }
  }

  return async () => {
    if (released) return;
    released = true;
    if (isNativeApp()) {
      try {
        await KeepAwake.allowSleep();
      } catch {
        // Ignore
      }
    }
    if (webSentinel) {
      try {
        await webSentinel.release();
      } catch {
        // Ignore
      }
    }
  };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read video bytes.'));
    reader.readAsDataURL(blob);
  });
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Opens the native iOS/Android OS Share Sheet (or Web Share API with files on mobile browsers),
 * falling back cleanly to browser download when file sharing is unavailable.
 */
export async function shareMp4Video(
  blob: Blob,
  filename: string,
  title: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (isNativeApp()) {
    const base64 = await blobToBase64(blob);
    const cleanName = filename.replace(/[^a-zA-Z0-9._-]/g, '-');
    const written = await Filesystem.writeFile({
      path: cleanName,
      data: base64,
      directory: Directory.Cache,
    });
    try {
      await Share.share({
        title,
        text: `${title} — created with ChessReel`,
        files: [written.uri],
        dialogTitle: 'Share ChessReel Video',
      });
      return 'shared';
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('cancel') || msg.includes('dismiss')) {
        return 'cancelled';
      }
      throw err;
    }
  }

  // Mobile Web Share Level 2 check
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: 'video/mp4' });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title,
          text: `${title} — created with ChessReel`,
          files: [file],
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to browser download
    }
  }

  triggerBrowserDownload(blob, filename);
  return 'downloaded';
}

/**
 * Saves an MP4 copy to device documents on native platforms or triggers file download on web.
 */
export async function saveMp4CopyToDevice(
  blob: Blob,
  filename: string,
): Promise<{ savedPath?: string; method: 'filesystem' | 'download' }> {
  const cleanName = filename.replace(/[^a-zA-Z0-9._-]/g, '-');

  if (isNativeApp()) {
    const base64 = await blobToBase64(blob);
    const written = await Filesystem.writeFile({
      path: `ChessReel/${cleanName}`,
      data: base64,
      directory: Directory.Documents,
      recursive: true,
    });
    return { savedPath: written.uri, method: 'filesystem' };
  }

  triggerBrowserDownload(blob, cleanName);
  return { method: 'download' };
}

export interface FetchedGameResult {
  pgn: string;
  orientation?: 'white' | 'black';
  notice?: string;
  archiveGames?: Array<{
    url: string;
    white: string;
    black: string;
    date: string;
    pgn: string;
  }>;
}

export class GameFetchError extends Error {
  needsUsername?: boolean;
  gameId?: string;
  gameType?: 'live' | 'daily';

  constructor(
    message: string,
    opts?: { needsUsername?: boolean; gameId?: string; gameType?: 'live' | 'daily' },
  ) {
    super(message);
    this.name = 'GameFetchError';
    this.needsUsername = opts?.needsUsername;
    this.gameId = opts?.gameId;
    this.gameType = opts?.gameType;
  }
}


/**
 * Native HTTP helpers. CapacitorHttp tries to JSON-parse any response that claims to be JSON and throws
 * cryptic "Unexpected token" errors when a site answers with an HTML challenge page. We always ask for
 * raw text and parse it ourselves, so a bad response becomes a normal "not available" result.
 */
async function httpGetText(
  url: string,
  soft = false,
): Promise<{ status: number; data: string }> {
  try {
    if (!isNativeApp()) {
      // Browsers: Lichess and api.chess.com allow cross-origin reads; others may fail with a CORS error.
      const resp = await fetch(url, { headers: { Accept: '*/*' } });
      return { status: resp.status, data: await resp.text() };
    }
    const resp = await CapacitorHttp.get({
      url,
      headers: { Accept: '*/*' },
      responseType: 'text',
    });
    const data = typeof resp.data === 'string' ? resp.data : resp.data == null ? '' : JSON.stringify(resp.data);
    return { status: resp.status, data };
  } catch {
    if (soft) return { status: 0, data: '' };
    throw new GameFetchError(
      'Could not reach the game server. Check your connection and try again, or paste the PGN instead.',
    );
  }
}

async function httpGetJson(url: string, soft = false): Promise<{ status: number; data: unknown }> {
  const { status, data } = await httpGetText(url, soft);
  const trimmed = data.trim();
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return { status, data: null };
  try {
    return { status, data: JSON.parse(trimmed) as unknown };
  } catch {
    return { status, data: null };
  }
}

const ALLOWED_HOSTS = new Set([
  'lichess.org',
  'www.lichess.org',
  'chess.com',
  'www.chess.com',
  'm.chess.com',
  'api.chess.com',
]);

const TCN_CHARS =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?~{}(^)[_]@#$,./&-*+=';
const PROMO_PIECES = ['q', 'n', 'r', 'b'] as const;

function sanitizeUsername(raw?: string): string | null {
  if (!raw) return null;
  const clean = raw.trim().replace(/^@/, '');
  if (!/^[a-zA-Z0-9_-]{2,40}$/.test(clean)) return null;
  return clean.toLowerCase();
}

function parseChessComGameUrl(
  pathname: string,
): { gameType: 'live' | 'daily'; gameId: string } | null {
  const m =
    pathname.match(/\/(?:analysis\/)?game\/(live|daily)\/(\d{4,18})(?:\/|$)/i) ??
    pathname.match(/\/(live|daily)\/game\/(\d{4,18})(?:\/|$)/i) ??
    pathname.match(/\/game\/(\d{4,18})(?:\/|$)/i);
  if (!m) return null;
  if (m.length === 3) {
    return {
      gameType: m[1].toLowerCase() === 'daily' ? 'daily' : 'live',
      gameId: m[2],
    };
  }
  return { gameType: 'live', gameId: m[1] };
}

function splitMultiPgn(text: string): NonNullable<FetchedGameResult['archiveGames']> {
  const chunks = text
    .split(/\n(?=\[Event\s)/)
    .map((c) => c.trim())
    .filter((c) => c.length > 20 && /\b1\.\s/.test(c));

  return chunks.map((pgn) => {
    const white = pgn.match(/\[White\s+"([^"]+)"\]/)?.[1] ?? 'White';
    const black = pgn.match(/\[Black\s+"([^"]+)"\]/)?.[1] ?? 'Black';
    const date = pgn.match(/\[Date\s+"([^"]+)"\]/)?.[1] ?? '';
    const site = pgn.match(/\[Site\s+"([^"]+)"\]/)?.[1] ?? '';
    return {
      url: site.startsWith('http') ? site : '',
      white,
      black,
      date: date.includes('?') ? '' : date,
      pgn,
    };
  });
}

function tcnPairs(moveList: string): { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' }[] | null {
  if (!moveList || moveList.length % 2 !== 0) return null;
  const out: { from: string; to: string; promotion?: 'q' | 'r' | 'b' | 'n' }[] = [];
  for (let i = 0; i < moveList.length; i += 2) {
    const c1 = TCN_CHARS.indexOf(moveList[i]);
    const c2 = TCN_CHARS.indexOf(moveList[i + 1]);
    if (c1 === -1 || c2 === -1 || c1 > 63) return null;
    const fromFile = c1 % 8;
    const fromRank = Math.floor(c1 / 8);
    const from = `${String.fromCharCode(97 + fromFile)}${fromRank + 1}`;
    if (c2 > 63) {
      const promoCode = c2 - 64;
      const dirCode = promoCode % 3;
      const fileOffset = dirCode === 1 ? -1 : dirCode === 2 ? 1 : 0;
      const toRank = fromRank === 6 ? 7 : 0;
      const toFile = Math.max(0, Math.min(7, fromFile + fileOffset));
      out.push({
        from,
        to: `${String.fromCharCode(97 + toFile)}${toRank + 1}`,
        promotion: PROMO_PIECES[Math.floor(promoCode / 3)] ?? 'q',
      });
    } else {
      out.push({ from, to: `${String.fromCharCode(97 + (c2 % 8))}${Math.floor(c2 / 8) + 1}` });
    }
  }
  return out;
}

function decodeTcnToMoves(moveList: string, startFen?: string): Chess | null {
  if (!moveList || moveList.length % 2 !== 0) return null;
  const chess = startFen ? new Chess(startFen) : new Chess();

  for (let i = 0; i < moveList.length; i += 2) {
    const c1 = TCN_CHARS.indexOf(moveList[i]);
    const c2 = TCN_CHARS.indexOf(moveList[i + 1]);
    if (c1 === -1 || c2 === -1 || c1 > 63) return null;

    const fromFile = c1 % 8;
    const fromRank = Math.floor(c1 / 8);
    const fromSquare = `${String.fromCharCode(97 + fromFile)}${fromRank + 1}`;

    let toSquare: string;
    let promotion: 'q' | 'r' | 'b' | 'n' | undefined;

    if (c2 > 63) {
      const promoCode = c2 - 64;
      const pieceIdx = Math.floor(promoCode / 3);
      const dirCode = promoCode % 3;
      const fileOffset = dirCode === 1 ? -1 : dirCode === 2 ? 1 : 0;
      const toRank = fromRank === 6 ? 7 : 0;
      const toFile = Math.max(0, Math.min(7, fromFile + fileOffset));
      toSquare = `${String.fromCharCode(97 + toFile)}${toRank + 1}`;
      promotion = PROMO_PIECES[pieceIdx] ?? 'q';
    } else {
      const toFile = c2 % 8;
      const toRank = Math.floor(c2 / 8);
      toSquare = `${String.fromCharCode(97 + toFile)}${toRank + 1}`;
      const piece = chess.get(fromSquare as Parameters<Chess['get']>[0]);
      if (piece?.type === 'p' && (toRank === 0 || toRank === 7)) {
        promotion = 'q';
      }
    }

    try {
      const move = chess.move({ from: fromSquare, to: toSquare, promotion });
      if (!move) {
        let moved = false;
        for (const p of PROMO_PIECES) {
          try {
            if (chess.move({ from: fromSquare, to: toSquare, promotion: p })) {
              moved = true;
              break;
            }
          } catch {
            // continue
          }
        }
        if (!moved) return null;
      }
    } catch {
      return null;
    }
  }
  return chess;
}

async function lookupNativeChessComByUsername(
  username: string,
  targetGameId?: string,
): Promise<{
  games: NonNullable<FetchedGameResult['archiveGames']>;
  matched?: NonNullable<FetchedGameResult['archiveGames']>[number];
} | null> {
  const archResp = await httpGetJson(`https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/archives`);
  if (archResp.status < 200 || archResp.status >= 300) return null;
  const archiveUrls = Array.isArray((archResp.data as { archives?: string[] })?.archives)
    ? ((archResp.data as { archives: string[] }).archives)
    : [];
  if (archiveUrls.length === 0) return { games: [] };

  const monthsToCheck = targetGameId
    ? archiveUrls.slice(-6).reverse()
    : [archiveUrls[archiveUrls.length - 1]];
  let latestGames: NonNullable<FetchedGameResult['archiveGames']> = [];

  for (const monthUrl of monthsToCheck) {
    const resp = await httpGetJson(monthUrl);
    if (resp.status < 200 || resp.status >= 300) continue;
    const rawList =
      ((resp.data as {
        games?: Array<{
          url?: string;
          pgn?: string;
          white?: { username?: string };
          black?: { username?: string };
          end_time?: number;
        }>;
      })?.games) ?? [];

    if (latestGames.length === 0 && rawList.length > 0) {
      latestGames = rawList
        .filter((g) => typeof g.pgn === 'string' && g.pgn.trim().length > 0)
        .slice(-25)
        .reverse()
        .map((g) => ({
          url: g.url ?? '',
          white: g.white?.username ?? 'White',
          black: g.black?.username ?? 'Black',
          date: g.end_time ? new Date(g.end_time * 1000).toISOString().slice(0, 10) : '',
          pgn: g.pgn!,
        }));
    }

    if (targetGameId) {
      const hit = rawList.find(
        (g) => typeof g.url === 'string' && typeof g.pgn === 'string' && g.url.endsWith(`/${targetGameId}`),
      );
      if (hit && hit.pgn) {
        return {
          games: latestGames,
          matched: {
            url: hit.url ?? '',
            white: hit.white?.username ?? 'White',
            black: hit.black?.username ?? 'Black',
            date: hit.end_time ? new Date(hit.end_time * 1000).toISOString().slice(0, 10) : '',
            pgn: hit.pgn,
          },
        };
      }
    }
  }

  return { games: latestGames };
}

/**
 * Imports a Lichess/Chess.com URL or Chess.com username via CapacitorHttp on native mobile
 * devices or via `/api/fetch-game` on web browsers.
 */
export async function fetchGameFromPlatformUrl(
  rawUrl: string,
  username?: string,
): Promise<FetchedGameResult> {
  if (!isNativeApp()) {
    let res: Response | null = null;
    let rawBody = '';
    try {
      res = await fetch('/api/fetch-game', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: rawUrl, username }),
      });
      rawBody = await res.text();
    } catch {
      res = null;
    }
    // Static hosting has no /api route (it answers with the app's HTML page): import straight from the browser.
    const looksLikeJson = rawBody.trim().startsWith('{');
    if (!res || !looksLikeJson) {
      return fetchGameClientSide(rawUrl, username);
    }
    let data: FetchedGameResult & {
      error?: string;
      needsUsername?: boolean;
      gameId?: string;
      gameType?: 'live' | 'daily';
    };
    try {
      data = JSON.parse(rawBody);
    } catch {
      return fetchGameClientSide(rawUrl, username);
    }
    if (!res.ok || !data.pgn) {
      throw new GameFetchError(data.error || 'Could not fetch game from that URL.', {
        needsUsername: data.needsUsername,
        gameId: data.gameId,
        gameType: data.gameType,
      });
    }
    return data;
  }

  return fetchGameClientSide(rawUrl, username);
}

/** Imports a game by talking to Lichess / Chess.com directly (native HTTP in the app, browser fetch on the web). */
async function fetchGameClientSide(
  rawUrl: string,
  username?: string,
): Promise<FetchedGameResult> {
  const trimmed = rawUrl.trim();
  const extraUser = sanitizeUsername(username);

  // Plain username shortcut on native mobile
  if (trimmed && !trimmed.includes('/') && !trimmed.includes('.')) {
    const user = sanitizeUsername(trimmed);
    if (!user) {
      throw new GameFetchError('Please enter a valid Chess.com/Lichess link or username.');
    }
    const result = await lookupNativeChessComByUsername(user);
    if (!result || result.games.length === 0) {
      throw new GameFetchError(`No public Chess.com games found for "${user}".`);
    }
    return { pgn: result.games[0].pgn, archiveGames: result.games };
  }

  const urlMatch = trimmed.match(
    /(?:https?:\/\/)?(?:www\.|m\.|api\.)?(?:lichess\.org|chess\.com)\/[^\s<>"')]+/i,
  );
  const candidate = urlMatch ? urlMatch[0].replace(/[.,;!?]+$/, '') : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`);
  } catch {
    throw new GameFetchError('Please enter a valid Lichess link, Chess.com link, or username.');
  }

  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(host)) {
    throw new GameFetchError('Please enter a valid Lichess link, Chess.com link, or username.');
  }

  if (host === 'lichess.org' || host === 'www.lichess.org') {
    const userMatch = parsed.pathname.match(/^\/@\/([a-zA-Z0-9_-]{2,40})(?:\/.*)?$/);
    if (userMatch) {
      const resp = await httpGetText(`https://lichess.org/api/games/user/${encodeURIComponent(userMatch[1])}?max=20&clocks=true&evals=true&opening=true`);
      const games = typeof resp.data === 'string' ? splitMultiPgn(resp.data) : [];
      if (games.length === 0) {
        throw new GameFetchError(`No public Lichess games found for "${userMatch[1]}".`);
      }
      return { pgn: games[0].pgn, archiveGames: games };
    }

    const match = parsed.pathname.match(
      /^\/(?:game\/export\/|embed\/game\/)?([a-zA-Z0-9]{8,12})(?:\/(white|black))?\/?$/,
    );
    if (!match) {
      throw new GameFetchError('Could not recognize a Lichess game ID or player from that URL.');
    }
    const gameId = match[1].slice(0, 8);
    const resp = await httpGetText(`https://lichess.org/game/export/${encodeURIComponent(gameId)}?pgnInJson=false&clocks=true&evals=true&opening=true`);
    if (resp.status < 200 || resp.status >= 300 || typeof resp.data !== 'string' || !resp.data.trim()) {
      throw new GameFetchError('Could not fetch that public Lichess game.');
    }
    return {
      pgn: resp.data,
      orientation: match[2] === 'black' ? 'black' : 'white',
    };
  }

  if (host === 'api.chess.com') {
    const archiveMatch = parsed.pathname.match(
      /^\/pub\/player\/([a-zA-Z0-9_-]{1,50})\/games\/(\d{4})\/(\d{2})\/?$/,
    );
    if (!archiveMatch) {
      const userOnly = parsed.pathname.match(/^\/pub\/player\/([a-zA-Z0-9_-]{1,50})/i);
      if (userOnly) {
        const result = await lookupNativeChessComByUsername(userOnly[1].toLowerCase());
        if (!result || result.games.length === 0) {
          throw new GameFetchError('No public games found for that Chess.com player.');
        }
        return { pgn: result.games[0].pgn, archiveGames: result.games };
      }
      throw new GameFetchError('Expected https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}');
    }
    const [, user, year, month] = archiveMatch;
    const resp = await httpGetJson(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/${year}/${month}`);
    const data = resp.data as {
      games?: Array<{
        url?: string;
        pgn?: string;
        white?: { username?: string };
        black?: { username?: string };
        end_time?: number;
      }>;
    };
    const games = (data?.games ?? [])
      .filter((g) => typeof g.pgn === 'string' && g.pgn.trim().length > 0)
      .slice(-25)
      .reverse()
      .map((g) => ({
        url: g.url ?? '',
        white: g.white?.username ?? 'White',
        black: g.black?.username ?? 'Black',
        date: g.end_time ? new Date(g.end_time * 1000).toISOString().slice(0, 10) : '',
        pgn: g.pgn!,
      }));

    if (games.length === 0) {
      throw new GameFetchError('No PGN games found in that monthly archive.');
    }
    return { pgn: games[0].pgn, archiveGames: games };
  }

  // Chess.com profile / archive URL
  const profileMatch =
    parsed.pathname.match(/^\/member\/([a-zA-Z0-9_-]{2,40})(?:\/.*)?$/i) ??
    parsed.pathname.match(/^\/games\/archive\/([a-zA-Z0-9_-]{2,40})(?:\/.*)?$/i);
  if (profileMatch) {
    const result = await lookupNativeChessComByUsername(profileMatch[1].toLowerCase());
    if (!result || result.games.length === 0) {
      throw new GameFetchError(`No public Chess.com games found for "${profileMatch[1]}".`);
    }
    return { pgn: result.games[0].pgn, archiveGames: result.games };
  }

  const gameInfo = parseChessComGameUrl(parsed.pathname);
  if (!gameInfo) {
    throw new GameFetchError(
      'Could not find a Chess.com game ID or username. Try a game link, profile link, or just type a username.',
    );
  }

  const lookupUser = extraUser || sanitizeUsername(parsed.searchParams.get('username') ?? undefined);
  if (lookupUser) {
    const result = await lookupNativeChessComByUsername(lookupUser, gameInfo.gameId);
    if (result?.matched) {
      return { pgn: result.matched.pgn, archiveGames: result.games };
    }
    if (result && result.games.length > 0) {
      return {
        pgn: result.games[0].pgn,
        archiveGames: result.games,
        notice: `Game #${gameInfo.gameId} wasn't in ${lookupUser}'s last 6 months — showing their recent games.`,
      };
    }
    throw new GameFetchError(`No public games found for "${lookupUser}".`, {
      needsUsername: true,
      gameId: gameInfo.gameId,
      gameType: gameInfo.gameType,
    });
  }

  const typesToTry: Array<'live' | 'daily'> =
    gameInfo.gameType === 'daily' ? ['daily', 'live'] : ['live', 'daily'];

  for (const t of typesToTry) {
    const resp = await httpGetJson(`https://www.chess.com/callback/${t}/game/${encodeURIComponent(gameInfo.gameId)}`, true);

    if (resp.status === 0 || resp.status === 403 || resp.status === 429) {
      break;
    }
    if (resp.status < 200 || resp.status >= 300) {
      continue;
    }

    const payload = resp.data as {
      game?: { pgn?: string; moveList?: string; pgnHeaders?: Record<string, string> };
      players?: {
        top?: { username?: string; color?: string };
        bottom?: { username?: string; color?: string };
      };
    };

    if (payload?.game?.pgn) {
      return { pgn: payload.game.pgn };
    }

    if (payload?.game?.moveList) {
      const headers = payload.game.pgnHeaders ?? {};
      if (headers.FEN && /[A-Ha-h]/.test(headers.FEN.split(' ')[2] ?? '')) {
        const pairs = tcnPairs(payload.game.moveList);
        const pgn960 =
          pairs &&
          pgnFromRawMoves960(pairs, headers.FEN, {
            Event: headers.Event ?? 'Chess.com Chess960',
            White: headers.White ?? payload.players?.top?.username ?? 'White',
            Black: headers.Black ?? payload.players?.bottom?.username ?? 'Black',
            ...(headers.Date ? { Date: headers.Date } : {}),
            ...(headers.Result ? { Result: headers.Result } : {}),
          });
        if (pgn960) return { pgn: pgn960 };
      }
      const chess = decodeTcnToMoves(payload.game.moveList, headers.FEN);
      if (chess) {
        const top = payload.players?.top;
        const bottom = payload.players?.bottom;
        const whiteName =
          headers.White ?? (top?.color === 'white' ? top.username : bottom?.username) ?? 'White';
        const blackName =
          headers.Black ?? (top?.color === 'black' ? top.username : bottom?.username) ?? 'Black';
        chess.setHeader('Event', headers.Event ?? 'Chess.com Game');
        chess.setHeader('White', whiteName);
        chess.setHeader('Black', blackName);
        if (headers.Date) chess.setHeader('Date', headers.Date);
        if (headers.Result) chess.setHeader('Result', headers.Result);
        return { pgn: chess.pgn() };
      }
    }
  }

  throw new GameFetchError(
    `Chess.com blocked direct link lookup for game #${gameInfo.gameId}. Enter either player's Chess.com username below to load it from the official API!`,
    { needsUsername: true, gameId: gameInfo.gameId, gameType: gameInfo.gameType },
  );
}
