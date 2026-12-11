import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { Chess } from 'chess.js';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

const ttsAi = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const ALLOWED_HOSTS = new Set([
  'lichess.org',
  'www.lichess.org',
  'chess.com',
  'www.chess.com',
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

/**
 * Validates that an external URL points strictly to an allowlisted chess platform over HTTPS.
 */
function parseSafeChessUrl(rawUrl: string): URL | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.port !== '') return null;
  if (parsed.username || parsed.password) return null;
  if (!ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  return parsed;
}

async function fetchWithTimeout(url: string, headers: Record<string, string> = {}) {
  return fetch(url, {
    headers: {
      'User-Agent': 'ChessReel/1.0 (https://chessreel.app)',
      ...headers,
    },
    signal: AbortSignal.timeout(10000),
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

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasStudioVoice: Boolean(ttsAi) });
  });

  app.post('/api/narrate', async (req, res) => {
    if (!ttsAi) {
      res.status(503).json({
        error:
          'Studio AI voice-over for MP4 export requires a Gemini API key in Settings > Secrets. You can still use Browser Speech for live preview or turn off Studio Voice for export.',
      });
      return;
    }

    const lines = req.body?.lines;
    const requestedVoice = typeof req.body?.voiceName === 'string' ? req.body.voiceName : 'Kore';
    const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Kore';

    if (!Array.isArray(lines) || lines.length === 0 || lines.length > 20) {
      res.status(400).json({ error: 'Provide between 1 and 20 narration lines.' });
      return;
    }

    try {
      const clips: Array<{ id: string; wavBase64: string }> = [];

      for (const item of lines) {
        const id = typeof item?.id === 'string' ? item.id.slice(0, 40) : '';
        const text = typeof item?.text === 'string' ? item.text.trim().slice(0, 220) : '';
        if (!id || !text) continue;

        const response = await ttsAi.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text,
                  speechMetadata: {
                    style: 'Crisp, engaging chess commentator',
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        });

        const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (base64Audio) {
          clips.push({ id, wavBase64: base64Audio });
        }
      }

      res.json({ clips });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'TTS generation error';
      res.status(502).json({
        error: `Voice narration failed: ${msg}`,
      });
    }
  });

  app.post('/api/fetch-game', async (req, res) => {
    const rawUrl = req.body?.url;
    const parsed = parseSafeChessUrl(rawUrl);

    if (!parsed) {
      res.status(400).json({
        error: 'Please enter a valid Lichess or Chess.com game URL.',
      });
      return;
    }

    const host = parsed.hostname.toLowerCase();

    try {
      // 1. Lichess URLs
      if (host === 'lichess.org' || host === 'www.lichess.org') {
        const match = parsed.pathname.match(
          /^\/(?:game\/export\/)?([a-zA-Z0-9]{8,12})(?:\/(white|black))?\/?$/,
        );
        if (!match) {
          res.status(400).json({
            error: 'Could not recognize a Lichess game ID from that URL (expected e.g. https://lichess.org/abcdefgh).',
          });
          return;
        }

        const gameId = match[1].slice(0, 8);
        if (!/^[a-zA-Z0-9]{8}$/.test(gameId)) {
          res.status(400).json({ error: 'Invalid Lichess game ID format.' });
          return;
        }

        const exportUrl = `https://lichess.org/game/export/${encodeURIComponent(gameId)}?pgnInJson=false&clocks=true&evals=true`;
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

        const data = (await upstream.json()) as {
          games?: Array<{
            url?: string;
            pgn?: string;
            white?: { username?: string; rating?: number; result?: string };
            black?: { username?: string; rating?: number; result?: string };
            end_time?: number;
          }>;
        };

        const games = (data.games ?? [])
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

      // 3. Chess.com Game URL: chess.com/game/live/{id} or chess.com/game/daily/{id}
      if (host === 'chess.com' || host === 'www.chess.com') {
        const gameMatch =
          parsed.pathname.match(/^\/game\/(live|daily)\/(\d{4,18})\/?$/) ??
          parsed.pathname.match(/^\/(live|daily)\/game\/(\d{4,18})\/?$/) ??
          parsed.pathname.match(/^\/game\/(\d{4,18})\/?$/);

        if (!gameMatch) {
          res.status(400).json({
            error: 'Could not find a Chess.com game ID in that URL (expected e.g. https://www.chess.com/game/live/12345678).',
          });
          return;
        }

        const gameType = gameMatch.length === 3 ? gameMatch[1] : 'live';
        const gameId = gameMatch.length === 3 ? gameMatch[2] : gameMatch[1];

        const callbackUrl = `https://www.chess.com/callback/${gameType}/game/${encodeURIComponent(gameId)}`;
        const upstream = await fetchWithTimeout(callbackUrl, {
          Accept: 'application/json',
        });

        if (!upstream.ok) {
          res.status(502).json({
            error: 'Chess.com blocked or could not find that game ID. You can copy the PGN directly from Chess.com Share -> PGN and paste it here.',
          });
          return;
        }

        const payload = (await upstream.json()) as {
          game?: {
            pgn?: string;
            moveList?: string;
            pgnHeaders?: Record<string, string>;
            endTime?: number;
          };
          players?: {
            top?: { username?: string; rating?: number; color?: string };
            bottom?: { username?: string; rating?: number; color?: string };
          };
        };

        if (payload.game?.pgn) {
          res.json({
            source: 'chess.com',
            pgn: payload.game.pgn,
          });
          return;
        }

        if (payload.game?.moveList) {
          const headers = payload.game.pgnHeaders ?? {};
          const startFen = headers.FEN;
          const chess = decodeTcnToMoves(payload.game.moveList, startFen);
          if (chess) {
            const top = payload.players?.top;
            const bottom = payload.players?.bottom;
            const whiteName =
              headers.White ??
              (top?.color === 'white' ? top.username : bottom?.username) ??
              'White';
            const blackName =
              headers.Black ??
              (top?.color === 'black' ? top.username : bottom?.username) ??
              'Black';

            chess.setHeader('Event', headers.Event ?? 'Chess.com Game');
            chess.setHeader('White', whiteName);
            chess.setHeader('Black', blackName);
            if (headers.Date) chess.setHeader('Date', headers.Date);
            if (headers.Result) chess.setHeader('Result', headers.Result);
            if (headers.WhiteElo) chess.setHeader('WhiteElo', String(headers.WhiteElo));
            if (headers.BlackElo) chess.setHeader('BlackElo', String(headers.BlackElo));

            res.json({
              source: 'chess.com',
              pgn: chess.pgn(),
            });
            return;
          }
        }

        res.status(502).json({
          error: 'Could not decode Chess.com game moves automatically. Please copy the PGN from Chess.com (Share -> PGN) and paste it directly.',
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
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`ChessReel server running on http://localhost:${port}`);
  });
}

createServer();
