import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Network } from '@capacitor/network';
import { Share } from '@capacitor/share';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { KeepAwake } from '@capacitor-community/keep-awake';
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
    await StatusBar.setStyle({ style: Style.Light });
    if (getAppPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: '#ffffff' });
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
export function subscribeNetworkStatus(onChange: (online: boolean) => void): () => void {
  let active = true;
  const initialOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  onChange(initialOnline);

  const onOnline = () => active && onChange(true);
  const onOffline = () => active && onChange(false);

  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
  }

  let capHandle: { remove: () => Promise<void> } | null = null;
  if (isNativeApp()) {
    void Network.getStatus()
      .then((st) => {
        if (active) onChange(st.connected);
      })
      .catch(() => {});

    void Network.addListener('networkStatusChange', (st) => {
      if (active) onChange(st.connected);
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
  archiveGames?: Array<{
    url: string;
    white: string;
    black: string;
    date: string;
    pgn: string;
  }>;
}

const ALLOWED_HOSTS = new Set([
  'lichess.org',
  'www.lichess.org',
  'chess.com',
  'www.chess.com',
  'api.chess.com',
]);

const TCN_CHARS =
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?~{}(^)[_]@#$,./&-*+=';
const PROMO_PIECES = ['q', 'n', 'r', 'b'] as const;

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

/**
 * Imports a Lichess or Chess.com URL via CapacitorHttp on native mobile devices
 * (where no Express backend exists) or via `/api/fetch-game` on web browsers.
 */
export async function fetchGameFromPlatformUrl(rawUrl: string): Promise<FetchedGameResult> {
  if (!isNativeApp()) {
    const res = await fetch('/api/fetch-game', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: rawUrl }),
    });
    const data = (await res.json()) as FetchedGameResult & { error?: string };
    if (!res.ok || !data.pgn) {
      throw new Error(data.error || 'Could not fetch game from that URL.');
    }
    return data;
  }

  let parsed: URL;
  try {
    const trimmed = rawUrl.trim();
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error('Please enter a valid Lichess or Chess.com game URL.');
  }

  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(host)) {
    throw new Error('Please enter a valid Lichess or Chess.com game URL.');
  }

  if (host === 'lichess.org' || host === 'www.lichess.org') {
    const match = parsed.pathname.match(
      /^\/(?:game\/export\/)?([a-zA-Z0-9]{8,12})(?:\/(white|black))?\/?$/,
    );
    if (!match) {
      throw new Error('Could not recognize a Lichess game ID from that URL.');
    }
    const gameId = match[1].slice(0, 8);
    const resp = await CapacitorHttp.get({
      url: `https://lichess.org/game/export/${encodeURIComponent(gameId)}?pgnInJson=false&clocks=true&evals=true`,
      headers: { Accept: 'application/x-chess-pgn' },
      responseType: 'text',
    });
    if (resp.status < 200 || resp.status >= 300 || typeof resp.data !== 'string' || !resp.data.trim()) {
      throw new Error('Could not fetch that public Lichess game.');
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
      throw new Error('Expected https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}');
    }
    const [, user, year, month] = archiveMatch;
    const resp = await CapacitorHttp.get({
      url: `https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/${year}/${month}`,
      headers: { Accept: 'application/json' },
    });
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
      .slice(-20)
      .reverse()
      .map((g) => ({
        url: g.url ?? '',
        white: g.white?.username ?? 'White',
        black: g.black?.username ?? 'Black',
        date: g.end_time ? new Date(g.end_time * 1000).toISOString().slice(0, 10) : '',
        pgn: g.pgn!,
      }));

    if (games.length === 0) {
      throw new Error('No PGN games found in that monthly archive.');
    }
    return { pgn: games[0].pgn, archiveGames: games };
  }

  const gameMatch =
    parsed.pathname.match(/^\/game\/(live|daily)\/(\d{4,18})\/?$/) ??
    parsed.pathname.match(/^\/(live|daily)\/game\/(\d{4,18})\/?$/) ??
    parsed.pathname.match(/^\/game\/(\d{4,18})\/?$/);

  if (!gameMatch) {
    throw new Error('Could not find a Chess.com game ID in that URL.');
  }

  const gameType = gameMatch.length === 3 ? gameMatch[1] : 'live';
  const gameId = gameMatch.length === 3 ? gameMatch[2] : gameMatch[1];

  const resp = await CapacitorHttp.get({
    url: `https://www.chess.com/callback/${gameType}/game/${encodeURIComponent(gameId)}`,
    headers: { Accept: 'application/json' },
  });

  if (resp.status < 200 || resp.status >= 300) {
    throw new Error('Could not fetch that Chess.com game. Try pasting the PGN directly.');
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

  throw new Error('Could not decode Chess.com game. Please paste the PGN directly.');
}
