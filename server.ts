import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { Chess } from 'chess.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_HOSTS = new Set([
  'lichess.org',
  'www.lichess.org',
  'chess.com',
  'www.chess.com',
  'm.chess.com',
  'api.chess.com',
]);

// Chess.com TCN move encoding alphabet (0..63 = squares, 64..75 = promotions)
const TCN_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?~{}(^)[_]@#$,./&-*+=';
const PROMO_PIECES = ['q', 'n', 'r', 'b'] as const;

/**
 * Decodes Chess.com's compressed TCN moveList string into a Chess instance.
 */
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
      const dirCode = promoCode % 3; // 0 = straight, 1 = left (-1), 2 = right (+1)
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
        // Fallback: try other promotion pieces if queen wasn't it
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

function extractSafeChessUrl(rawInput: string): URL | null {
  if (typeof rawInput !== 'string') return null;
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 1000) return null;

  const urlMatch = trimmed.match(
    /(?:https?:\/\/)?(?:www\.|m\.|api\.)?(?:lichess\.org|chess\.com)\/[^\s<>"')]+/i,
  );
  const candidate = urlMatch ? urlMatch[0].replace(/[.,;!?]+$/, '') : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.port !== '') return null;
  if (parsed.username || parsed.password) return null;
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  return parsed;
}

function sanitizeUsername(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().replace(/^@/, '');
  if (!/^[a-zA-Z0-9_-]{2,40}$/.test(clean)) return null;
  return clean.toLowerCase();
}

function parseChessComGameUrl(pathname: string): { gameType: 'live' | 'daily'; gameId: string } | null {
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

interface ArchiveGameSummary {
  url: string;
  white: string;
  black: string;
  date: string;
  result?: string;
  pgn: string;
}

interface ChessComApiGame {
  url?: string;
  pgn?: string;
  white?: { username?: string; rating?: number; result?: string };
  black?: { username?: string; rating?: number; result?: string };
  end_time?: number;
}

async function fetchWithTimeout(url: string, headers: Record<string, string> = {}) {
  return fetch(url, {
    headers: {
      'User-Agent': 'ChessReel/1.0 (https://chessreel.app)',
      ...headers,
    },
    signal: AbortSignal.timeout(12000),
  });
}

function mapChessComGames(rawGames: ChessComApiGame[]): ArchiveGameSummary[] {
  return rawGames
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

async function lookupChessComByUsername(
  username: string,
  targetGameId?: string,
): Promise<{ games: ArchiveGameSummary[]; matched?: ArchiveGameSummary } | null> {
  const archivesResp = await fetchWithTimeout(
    `https://api.chess.com/pub/player/${encodeURIComponent(username)}/games/archives`,
    { Accept: 'application/json' },
  );
  if (!archivesResp.ok) return null;

  const archivesData = (await archivesResp.json()) as { archives?: string[] };
  const archiveUrls = Array.isArray(archivesData.archives) ? archivesData.archives : [];
  if (archiveUrls.length === 0) return { games: [] };

  // Check up to the 6 most recent monthly archives for a matching game ID (newest first)
  const monthsToCheck = targetGameId ? archiveUrls.slice(-6).reverse() : [archiveUrls[archiveUrls.length - 1]];
  let latestGames: ArchiveGameSummary[] = [];

  for (const monthUrl of monthsToCheck) {
    if (!/^https:\/\/api\.chess\.com\/pub\/player\/[^/]+\/games\/\d{4}\/\d{2}$/i.test(monthUrl)) {
      continue;
    }
    const resp = await fetchWithTimeout(monthUrl, { Accept: 'application/json' });
    if (!resp.ok) continue;
    const data = (await resp.json()) as { games?: ChessComApiGame[] };
    const rawList = data.games ?? [];

    if (latestGames.length === 0 && rawList.length > 0) {
      latestGames = mapChessComGames(rawList);
    }

    if (targetGameId) {
      const hit = rawList.find(
        (g) =>
          typeof g.url === 'string' &&
          typeof g.pgn === 'string' &&
          g.pgn.trim().length > 0 &&
          g.url.endsWith(`/${targetGameId}`),
      );
      if (hit && hit.pgn) {
        const matched: ArchiveGameSummary = {
          url: hit.url ?? '',
          white: hit.white?.username ?? 'White',
          black: hit.black?.username ?? 'Black',
          date: hit.end_time ? new Date(hit.end_time * 1000).toISOString().slice(0, 10) : '',
          pgn: hit.pgn,
        };
        return { games: latestGames, matched };
      }
    }
  }

  return { games: latestGames };
}

function splitMultiPgn(text: string): ArchiveGameSummary[] {
  const chunks = text
    .split(/\n(?=\[Event\s)/)
    .map((c) => c.trim())
    .filter((c) => c.length > 20 && /\b1\.\s/.test(c));

  return chunks.map((pgn) => {
    const white = pgn.match(/\[White\s+"([^"]+)"\]/)?.[1] ?? 'White';
    const black = pgn.match(/\[Black\s+"([^"]+)"\]/)?.[1] ?? 'Black';
    const date = pgn.match(/\[Date\s+"([^"]+)"\]/)?.[1] ?? '';
    const site = pgn.match(/\[Site\s+"([^"]+)"\]/)?.[1] ?? '';
    return { url: site.startsWith('http') ? site : '', white, black, date: date.includes('?') ? '' : date, pgn };
  });
}

async function createServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '64kb' }));

  // Serve @ffmpeg/core ESM assets locally from same-origin /ffmpeg/
  const ffmpegDir = isProd
    ? path.resolve(__dirname, 'dist/ffmpeg')
    : path.resolve(__dirname, 'node_modules/@ffmpeg/core/dist/esm');

  if (fs.existsSync(ffmpegDir)) {
    app.use(
      '/ffmpeg',
      express.static(ffmpegDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('.wasm')) {
            res.setHeader('Content-Type', 'application/wasm');
          } else if (filePath.endsWith('.js')) {
            res.setHeader('Content-Type', 'application/javascript');
          }
          res.setHeader('Cache-Control', 'public, max-age=86400');
        },
      }),
    );
  }

  // Serve Stockfish 19 single-threaded lite WASM locally from same-origin /stockfish/
  const stockfishDir = isProd
    ? path.resolve(__dirname, 'dist/stockfish')
    : path.resolve(__dirname, 'node_modules/stockfish/bin');

  if (fs.existsSync(stockfishDir)) {
    app.use(
      '/stockfish',
      express.static(stockfishDir, {
        setHeaders(res, filePath) {
          if (filePath.endsWith('.wasm')) {
            res.setHeader('Content-Type', 'application/wasm');
          } else if (filePath.endsWith('.js')) {
            res.setHeader('Content-Type', 'application/javascript');
          }
          res.setHeader('Cache-Control', 'public, max-age=86400');
        },
      }),
    );
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/app-version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.setHeader('Access-Control-Allow-Origin', '*');
    const manifestPath = path.resolve(__dirname, 'dist/ota-manifest.json');
    if (fs.existsSync(manifestPath)) {
      res.sendFile(manifestPath);
      return;
    }
    res.json({ version: 'dev', builtAt: new Date().toISOString(), files: [] });
  });

  app.post('/api/fetch-game', async (req, res) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const extraUsername = sanitizeUsername(req.body?.username);

    // 0. Plain username lookup (e.g. "hikaru" or "@hikaru") -> Chess.com official public API
    if (rawUrl && !rawUrl.includes('/') && !rawUrl.includes('.')) {
      const user = sanitizeUsername(rawUrl);
      if (!user) {
        res.status(400).json({ error: 'Please enter a valid Lichess/Chess.com link or Chess.com username.' });
        return;
      }
      try {
        const result = await lookupChessComByUsername(user);
        if (!result || result.games.length === 0) {
          res.status(404).json({
            error: `No public Chess.com games found for "${user}". Check the spelling or paste a PGN.`,
          });
          return;
        }
        res.json({
          source: 'chess.com-archive',
          pgn: result.games[0].pgn,
          archiveGames: result.games,
        });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'network error';
        res.status(502).json({ error: `Could not reach Chess.com public API (${msg}).` });
        return;
      }
    }

    const parsed = extractSafeChessUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({
        error: 'Please paste a Lichess link, Chess.com link, or Chess.com username (e.g. hikaru).',
      });
      return;
    }

    const host = parsed.hostname.toLowerCase();

    try {
      // 1. Lichess URLs (game, export, embed, or player profile @username)
      if (host === 'lichess.org' || host === 'www.lichess.org') {
        const userMatch = parsed.pathname.match(/^\/@\/([a-zA-Z0-9_-]{2,40})(?:\/.*)?$/);
        if (userMatch) {
          const username = userMatch[1];
          const apiUrl = `https://lichess.org/api/games/user/${encodeURIComponent(username)}?max=20&clocks=true&evals=true&opening=true`;
          const upstream = await fetchWithTimeout(apiUrl, { Accept: 'application/x-chess-pgn' });
          if (!upstream.ok) {
            res.status(upstream.status === 404 ? 404 : 502).json({
              error: `Could not fetch public Lichess games for "${username}".`,
            });
            return;
          }
          const rawPgn = await upstream.text();
          const games = splitMultiPgn(rawPgn);
          if (games.length === 0) {
            res.status(404).json({ error: `No public Lichess games found for "${username}".` });
            return;
          }
          res.json({
            source: 'lichess-archive',
            pgn: games[0].pgn,
            archiveGames: games,
          });
          return;
        }

        const match = parsed.pathname.match(
          /^\/(?:game\/export\/|embed\/game\/)?([a-zA-Z0-9]{8,12})(?:\/(white|black))?\/?$/,
        );
        if (!match) {
          res.status(400).json({
            error: 'Could not recognize a Lichess game ID or player (expected e.g. lichess.org/abcdefgh or lichess.org/@/username).',
          });
          return;
        }

        const gameId = match[1].slice(0, 8);
        if (!/^[a-zA-Z0-9]{8}$/.test(gameId)) {
          res.status(400).json({ error: 'Invalid Lichess game ID format.' });
          return;
        }

        const exportUrl = `https://lichess.org/game/export/${encodeURIComponent(gameId)}?pgnInJson=false&clocks=true&evals=true&opening=true`;
        const upstream = await fetchWithTimeout(exportUrl, {
          Accept: 'application/x-chess-pgn',
        });

        if (!upstream.ok) {
          res.status(upstream.status === 404 ? 404 : 502).json({
            error:
              upstream.status === 404
                ? 'Lichess game not found. Check that the game ID is correct and public.'
                : 'Lichess returned an error while fetching this game.',
          });
          return;
        }

        const pgn = await upstream.text();
        if (!pgn || pgn.length > 200_000) {
          res.status(502).json({ error: 'Received an empty or oversized PGN from Lichess.' });
          return;
        }

        res.json({
          source: 'lichess',
          pgn,
          orientation: match[2] === 'black' ? 'black' : 'white',
        });
        return;
      }

      // 2. Chess.com Public API Monthly Archive URL: api.chess.com/pub/player/{user}/games/{YYYY}/{MM}
      if (host === 'api.chess.com') {
        const archiveMatch = parsed.pathname.match(
          /^\/pub\/player\/([a-zA-Z0-9_-]{1,50})\/games\/(\d{4})\/(\d{2})\/?$/,
        );
        if (!archiveMatch) {
          const userOnly = parsed.pathname.match(/^\/pub\/player\/([a-zA-Z0-9_-]{1,50})(?:\/games\/archives)?\/?$/);
          if (userOnly) {
            const result = await lookupChessComByUsername(userOnly[1].toLowerCase());
            if (!result || result.games.length === 0) {
              res.status(404).json({ error: 'No public games found for that Chess.com player.' });
              return;
            }
            res.json({
              source: 'chess.com-archive',
              pgn: result.games[0].pgn,
              archiveGames: result.games,
            });
            return;
          }
          res.status(400).json({
            error: 'Supported Chess.com API URL format: https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}',
          });
          return;
        }

        const [, user, year, month] = archiveMatch;
        const apiUrl = `https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/${year}/${month}`;
        const upstream = await fetchWithTimeout(apiUrl, { Accept: 'application/json' });

        if (!upstream.ok) {
          res.status(upstream.status === 404 ? 404 : 502).json({
            error: 'Could not fetch Chess.com player archive for that month.',
          });
          return;
        }

        const data = (await upstream.json()) as { games?: ChessComApiGame[] };
        const games = mapChessComGames(data.games ?? []);

        if (games.length === 0) {
          res.status(404).json({ error: 'No PGN games found in that monthly archive.' });
          return;
        }

        res.json({
          source: 'chess.com-archive',
          pgn: games[0].pgn,
          archiveGames: games,
        });
        return;
      }

      // 3. Chess.com URLs (profile, archive, live/daily game, analysis/review link, mobile link)
      if (host === 'chess.com' || host === 'www.chess.com' || host === 'm.chess.com') {
        const profileMatch =
          parsed.pathname.match(/^\/member\/([a-zA-Z0-9_-]{2,40})(?:\/.*)?$/i) ??
          parsed.pathname.match(/^\/games\/archive\/([a-zA-Z0-9_-]{2,40})(?:\/.*)?$/i);
        if (profileMatch) {
          const username = profileMatch[1].toLowerCase();
          const result = await lookupChessComByUsername(username);
          if (!result || result.games.length === 0) {
            res.status(404).json({ error: `No public Chess.com games found for "${username}".` });
            return;
          }
          res.json({
            source: 'chess.com-archive',
            pgn: result.games[0].pgn,
            archiveGames: result.games,
          });
          return;
        }

        const gameInfo = parseChessComGameUrl(parsed.pathname);
        if (!gameInfo) {
          res.status(400).json({
            error: 'Could not find a Chess.com game ID or username. Try a link like chess.com/game/live/123456, chess.com/member/username, or just type a Chess.com username.',
          });
          return;
        }

        const { gameType, gameId } = gameInfo;
        const usernameFromQuery = sanitizeUsername(parsed.searchParams.get('username'));
        const lookupUser = extraUsername || usernameFromQuery;

        // Try official Chess.com Public API first when a username is available (never Cloudflare-blocked!)
        if (lookupUser) {
          const result = await lookupChessComByUsername(lookupUser, gameId);
          if (result?.matched) {
            res.json({
              source: 'chess.com-archive',
              pgn: result.matched.pgn,
              archiveGames: result.games,
            });
            return;
          }
          if (result && result.games.length > 0) {
            res.json({
              source: 'chess.com-archive',
              pgn: result.games[0].pgn,
              archiveGames: result.games,
              notice: `Game #${gameId} wasn't in ${lookupUser}'s last 6 months — showing their recent games instead.`,
            });
            return;
          }
          res.status(404).json({
            error: `Could not find public games for "${lookupUser}". Double-check the username spelling or paste the PGN.`,
            needsUsername: true,
            gameId,
            gameType,
          });
          return;
        }

        // Try callback endpoint (works for some games; fall back live -> daily on 404)
        const typesToTry: Array<'live' | 'daily'> =
          gameType === 'daily' ? ['daily', 'live'] : ['live', 'daily'];

        let gotCloudflareBlock = false;
        for (const t of typesToTry) {
          const callbackUrl = `https://www.chess.com/callback/${t}/game/${encodeURIComponent(gameId)}`;
          const upstream = await fetchWithTimeout(callbackUrl, {
            Accept: 'application/json',
          });

          if (upstream.status === 403 || upstream.status === 429) {
            gotCloudflareBlock = true;
            break;
          }
          if (!upstream.ok) {
            continue;
          }

          const payload = (await upstream.json()) as {
            game?: {
              pgn?: string;
              moveList?: string;
              pgnHeaders?: Record<string, string>;
            };
            players?: {
              top?: { username?: string; color?: string };
              bottom?: { username?: string; color?: string };
            };
          };

          if (payload.game?.pgn) {
            res.json({ source: 'chess.com', pgn: payload.game.pgn });
            return;
          }

          if (payload.game?.moveList) {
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
              if (headers.WhiteElo) chess.setHeader('WhiteElo', String(headers.WhiteElo));
              if (headers.BlackElo) chess.setHeader('BlackElo', String(headers.BlackElo));

              res.json({ source: 'chess.com', pgn: chess.pgn() });
              return;
            }
          }
        }

        res.status(422).json({
          error: gotCloudflareBlock
            ? `Chess.com blocked direct link lookup for game #${gameId}. Enter either player's Chess.com username below to load it from Chess.com's official API!`
            : `Could not fetch game #${gameId} directly. Enter either player's Chess.com username below or paste the PGN.`,
          needsUsername: true,
          gameId,
          gameType,
        });
        return;
      }

      res.status(400).json({ error: 'Unsupported chess platform URL.' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected network error';
      res.status(502).json({
        error: `Failed to fetch game (${message}). Try pasting the PGN text directly.`,
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          res.setHeader('Access-Control-Allow-Origin', '*');
          if (
            filePath.endsWith('ota-manifest.json') ||
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js')
          ) {
            res.setHeader('Cache-Control', 'no-store, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`ChessReel server running on http://localhost:${port}`);
  });
}

createServer();
