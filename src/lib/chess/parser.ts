import { isChess960Pgn, parseChess960, Replay960 } from './chess960';
import { Chess } from 'chess.js';
import { computeMaterialState, evaluateBoardCp } from './eval';
import { detectOpeningFromMoves } from './openings';
import type {
  BoardArrow,
  BoardGrid,
  BoardSquareMark,
  GameMetadata,
  MoveBadge,
  MoveOverride,
  ParsedGame,
  ParsedMove,
  PieceColor,
  PieceKey,
  PieceType,
} from './types';

export interface PresetGame {
  id: string;
  title: string;
  subtitle: string;
  year: string;
  pgn: string;
}

export const PRESET_GAMES: PresetGame[] = [
  {
    id: 'opera-game',
    title: 'The Opera Game',
    subtitle: 'Paul Morphy vs Duke Karl & Count Isouard',
    year: '1858',
    pgn: `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.11.02"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 { [%cal Gb5c6,Gb5a7] A bold knight sacrifice to open the dark squares! } 10... cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ { [%cal Gb8d8] Deflection queen sacrifice! } 16... Nxb8 17. Rd8# 1-0`,
  },
  {
    id: 'fischer-byrne',
    title: 'Game of the Century',
    subtitle: 'Donald Byrne vs Bobby Fischer (age 13)',
    year: '1956',
    pgn: `[Event "Rosenwald Memorial"]
[Site "New York, NY USA"]
[Date "1956.10.17"]
[White "Donald Byrne"]
[Black "Robert James Fischer"]
[Result "0-1"]

1. Nf3 Nf6 2. c4 g6 3. Nc3 Bg7 4. d4 O-O 5. Bf4 d5 6. Qb3 dxc4 7. Qxc4 c6 8. e4 Nbd7 9. Rd1 Nb6 10. Qc5 Bg4 11. Bg5 Na4 12. Qa3 Nxc3 13. bxc3 Nxe4 14. Bxe7 Qb6 15. Bc4 Nxc3 16. Bc5 Rfe8+ 17. Kf1 Be6 { [%cal Ge6c4] The iconic queen sacrifice begins! } 18. Bxb6 Bxc4+ 19. Kg1 Ne2+ 20. Kf1 Nxd4+ 21. Kg1 Ne2+ 22. Kf1 Nc3+ 23. Kg1 axb6 24. Qb4 Ra4 25. Qxb6 Nxd1 26. h3 Rxa2 27. Kh2 Nxf2 28. Re1 Rxe1 29. Qd8+ Bf8 30. Nxe1 Bd5 31. Nf3 Ne4 32. Qb8 b5 33. h4 h5 34. Ne5 Kg7 35. Kg1 Bc5+ 36. Kf1 Ng3+ 37. Ke1 Bb4+ 38. Kd1 Bb3+ 39. Kc1 Ne2+ 40. Kb1 Nc3+ 41. Kc1 Rc2# 0-1`,
  },
  {
    id: 'evergreen',
    title: 'The Evergreen Game',
    subtitle: 'Adolf Anderssen vs Jean Dufresne',
    year: '1852',
    pgn: `[Event "Berlin"]
[Site "Berlin GER"]
[Date "1852.00.00"]
[White "Adolf Anderssen"]
[Black "Jean Dufresne"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. b4 Bxb4 5. c3 Ba5 6. d4 exd4 7. O-O d3 8. Qb3 Qf6 9. e5 Qg6 10. Re1 Nge7 11. Ba3 b5 12. Qxb5 Rb8 13. Qa4 Bb6 14. Nbd2 Bb7 15. Ne4 Qf5 16. Bxd3 Qh5 17. Nf6+ gxf6 18. exf6 Rg8 19. Rad1 Qxf3 { [%cal Ge1e7,Gd1d7] } 20. Rxe7+ Nxe7 21. Qxd7+ Kxd7 22. Bf5+ Ke8 23. Bd7+ Kf8 24. Bxe7# 1-0`,
  },
  {
    id: 'blitz-timed',
    title: 'Timed Blitz Showcase',
    subtitle: 'Legal Mate Trap with Live Clocks',
    year: '2025',
    pgn: `[Event "Titled Tuesday Blitz"]
[White "K. Tactical"]
[Black "M. Challenger"]
[TimeControl "180+0"]
[Date "2025.04.12"]
[Result "1-0"]

1. e4 { [%clk 0:03:00] } 1... e5 { [%clk 0:03:00] } 2. Nf3 { [%clk 0:02:58] } 2... d6 { [%clk 0:02:57] } 3. Bc4 { [%clk 0:02:55] } 3... Bg4 { [%clk 0:02:53] } 4. Nc3 { [%clk 0:02:51] } 4... g6 { [%clk 0:02:49] } 5. Nxe5 { [%clk 0:02:44] [%cal Gc4f7,Ge5f7] Sacrificing the queen! } 5... Bxd1 { [%clk 0:02:38] } 6. Bxf7+ { [%clk 0:02:41] } 6... Ke7 { [%clk 0:02:34] } 7. Nd5# { [%clk 0:02:39] } 1-0`,
  },
];

const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const COLOR_MAP: Record<string, BoardArrow['color']> = {
  G: 'green',
  R: 'red',
  Y: 'amber',
  B: 'blue',
};

const NAG_TO_BADGE: Record<number, MoveBadge> = {
  1: '!',
  2: '?',
  3: '!!',
  4: '??',
  5: '!?',
  6: '?!',
};

export function squareToCoord(square: string): { row: number; col: number } {
  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]) - 1;
  return { row: 7 - rank, col: file };
}

export function fenToBoardGrid(fen: string): BoardGrid {
  const chess = new Chess(fen);
  const raw = chess.board();
  return raw.map((row) =>
    row.map((cell) => {
      if (!cell) return null;
      const key = `${cell.color}${cell.type.toUpperCase()}` as PieceKey;
      return {
        color: cell.color as PieceColor,
        type: cell.type as PieceType,
        key,
      };
    }),
  );
}

function findCheckedKing(chess: Pick<Chess, 'inCheck' | 'turn' | 'board'>): { row: number; col: number } | null {
  if (!chess.inCheck()) return null;
  const turn = chess.turn();
  const grid = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = grid[r][c];
      if (cell && cell.type === 'k' && cell.color === turn) {
        return { row: r, col: c };
      }
    }
  }
  return null;
}

function formatClock(raw: string): string {
  // Converts 0:03:00.5 or 0:10:00 -> 03:00 or 10:00 (or 1:05:00 if >= 1 hour)
  const parts = raw.trim().split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = parts[1].padStart(2, '0');
    const s = String(Math.floor(Number(parts[2]))).padStart(2, '0');
    return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
  }
  return raw.trim();
}

function parseCommentDirectives(rawComment: string): {
  clock?: string;
  evalCp?: number;
  mateIn?: number;
  arrows: BoardArrow[];
  squareMarks: BoardSquareMark[];
  cleanComment?: string;
} {
  let clock: string | undefined;
  let evalCp: number | undefined;
  let mateIn: number | undefined;
  const arrows: BoardArrow[] = [];
  const squareMarks: BoardSquareMark[] = [];

  const clkMatch = rawComment.match(/\[%clk\s+([0-9:.]+)\]/i);
  if (clkMatch) {
    clock = formatClock(clkMatch[1]);
  }

  const evalMatch = rawComment.match(/\[%eval\s+(#?-?\d+(?:\.\d+)?)\]/i);
  if (evalMatch) {
    const val = evalMatch[1];
    if (val.startsWith('#')) {
      mateIn = Number(val.slice(1));
      evalCp = mateIn > 0 ? 10000 : -10000;
    } else {
      evalCp = Math.round(Number(val) * 100);
    }
  }

  const calRegex = /\[%cal\s+([^\]]+)\]/gi;
  let calMatch: RegExpExecArray | null;
  while ((calMatch = calRegex.exec(rawComment)) !== null) {
    const items = calMatch[1].split(',');
    for (const item of items) {
      const trimmed = item.trim();
      const m = trimmed.match(/^([GRYB])([a-h][1-8])([a-h][1-8])$/);
      if (m) {
        arrows.push({
          color: COLOR_MAP[m[1]] ?? 'green',
          from: m[2],
          to: m[3],
        });
      }
    }
  }

  const cslRegex = /\[%csl\s+([^\]]+)\]/gi;
  let cslMatch: RegExpExecArray | null;
  while ((cslMatch = cslRegex.exec(rawComment)) !== null) {
    const items = cslMatch[1].split(',');
    for (const item of items) {
      const trimmed = item.trim();
      const m = trimmed.match(/^([GRYB])([a-h][1-8])$/);
      if (m) {
        squareMarks.push({
          color: COLOR_MAP[m[1]] ?? 'amber',
          square: m[2],
        });
      }
    }
  }

  const stripped = rawComment
    .replace(/\[%[a-z]+\s+[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    clock,
    evalCp,
    mateIn,
    arrows,
    squareMarks,
    cleanComment: stripped || undefined,
  };
}

/**
 * Extracts inline NAGs ($1..$6 or !, !!, ?, ??) from PGN move tokens in play order.
 */
function extractInlineNags(pgnBody: string): Array<MoveBadge | undefined> {
  // Strip headers, comments, variations
  const noHeaders = pgnBody.replace(/^\[[^\]]*\]\s*$/gm, '');
  const noComments = noHeaders.replace(/\{[^}]*\}/g, ' ');
  // Remove simple nested variations up to 2 levels
  let clean = noComments;
  for (let d = 0; d < 3; d++) {
    clean = clean.replace(/\([^()]*\)/g, ' ');
  }
  const tokens = clean.trim().split(/\s+/);
  const result: Array<MoveBadge | undefined> = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok || /^\d+\.+$/.test(tok) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) continue;

    // Standalone NAG like $1 or $3 right after a move
    if (/^\$\d+$/.test(tok)) {
      const code = Number(tok.slice(1));
      if (NAG_TO_BADGE[code] && result.length > 0) {
        result[result.length - 1] = NAG_TO_BADGE[code];
      }
      continue;
    }

    // Move token possibly ending with !!, !?, ?!, ??, !, ?
    const suffixMatch = tok.match(/(!!|\?\?|!\?|\?!|!|\?)$/);
    result.push(suffixMatch ? (suffixMatch[1] as MoveBadge) : undefined);
  }

  return result;
}

/**
 * Extracts a Chess.com or Lichess URL from pasted text (including mobile share captions).
 */
export function extractChessUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(
    /(?:https?:\/\/)?(?:www\.|m\.|api\.|link\.)?(?:lichess\.org|chess\.com)\/[^\s<>"')]+/i,
  );
  if (!match) return null;
  const raw = match[0].replace(/[.,;!?]+$/, '');
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

/**
 * Checks whether a user string looks like a Chess.com or Lichess URL rather than raw PGN.
 */
export function isChessPlatformUrl(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return false;
  // Raw PGN typically has headers like [White "..."] or move sequences like "1. e4"
  if (/^\s*\[[A-Za-z]+\s+"/.test(trimmed) || /\b1\.\s*[a-hNBRQK]/i.test(trimmed)) {
    return false;
  }
  return extractChessUrl(trimmed) !== null;
}

/**
 * Parses raw PGN text into deterministic board states, evals, clocks, openings, and arrows.
 */
export function parsePgnGame(rawPgn: string): ParsedGame {
  const cleaned = rawPgn.trim();
  if (!cleaned) {
    throw new Error('Please paste a PGN or import a game URL to continue.');
  }

  const is960 = isChess960Pgn(cleaned);
  let verboseMoves: { san: string }[];
  let headers: Record<string, string>;
  let initialFen: string;
  let replay: Pick<Chess, 'fen' | 'isCheckmate' | 'inCheck' | 'turn' | 'board'> & {
    move: (san: string) => any;
  };
  const commentMap = new Map<string, string>();

  if (is960) {
    let data;
    try {
      data = parseChess960(cleaned);
    } catch (err) {
      throw new Error(
        err instanceof Error && err.message
          ? err.message
          : 'Could not parse this Chess960 game. Please verify the PGN.',
      );
    }
    if (data.steps.length === 0) throw new Error('No chess moves were found in this PGN.');
    verboseMoves = data.steps;
    headers = data.headers;
    initialFen = data.initialFen;
    for (const st of data.steps) if (st.comment) commentMap.set(st.fenAfter, st.comment);
    replay = new Replay960(data) as any;
  } else {
    const parser = new Chess();
    try {
      parser.loadPgn(cleaned, { strict: false });
    } catch {
      throw new Error(
        'Could not parse this PGN. Please verify that the moves are valid standard algebraic notation.',
      );
    }
    verboseMoves = parser.history({ verbose: true });
    if (verboseMoves.length === 0) {
      throw new Error('No chess moves were found in this PGN.');
    }
    for (const item of parser.getComments()) {
      commentMap.set(item.fen, item.comment);
    }
    headers = parser.getHeaders();
    initialFen = headers.FEN ?? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    replay = new Chess(initialFen);
  }

  const inlineNags = extractInlineNags(cleaned);
  const initialBoard = fenToBoardGrid(initialFen);
  const initialMaterial = computeMaterialState(initialBoard);
  const initialEvalCp = evaluateBoardCp(initialBoard);

  const moves: ParsedMove[] = [];
  const excitingMovePlies: number[] = [];

  let latestWhiteClock: string | undefined;
  let latestBlackClock: string | undefined;
  let anyClocks = false;
  let prevEvalCp = initialEvalCp;

  const sans: string[] = [];

  for (let i = 0; i < verboseMoves.length; i++) {
    const hm = verboseMoves[i];
    const fenBefore = replay.fen();
    const boardBefore = fenToBoardGrid(fenBefore);

    const executed: any = replay.move(hm.san);
    if (!executed) {
      throw new Error(`Invalid move at ply ${i + 1}: ${hm.san}`);
    }
    sans.push(executed.san);

    const fenAfter = replay.fen();
    const boardAfter = fenToBoardGrid(fenAfter);
    const materialAfter = computeMaterialState(boardAfter);

    const isCheckmate = replay.isCheckmate();
    const isCheck = replay.inCheck();
    const isCapture = Boolean(executed.captured);
    const isPromotion = Boolean(executed.promotion);
    const isCastle = executed.flags.includes('k') || executed.flags.includes('q');
    const isEnPassant = executed.flags.includes('e');

    // Parse PGN comment directives ([%clk], [%eval], [%cal], [%csl])
    const rawComment = commentMap.get(fenAfter);
    const parsedDirectives = rawComment
      ? parseCommentDirectives(rawComment)
      : { arrows: [], squareMarks: [] };

    if (parsedDirectives.clock) {
      anyClocks = true;
      if (executed.color === 'w') latestWhiteClock = parsedDirectives.clock;
      else latestBlackClock = parsedDirectives.clock;
    }

    // Eval calculation (use PGN [%eval] if available, otherwise deterministic static eval)
    let evalAfterCp = parsedDirectives.evalCp ?? evaluateBoardCp(boardAfter);
    let mateIn = parsedDirectives.mateIn;
    if (isCheckmate) {
      mateIn = executed.color === 'w' ? 1 : -1;
      evalAfterCp = executed.color === 'w' ? 10000 : -10000;
    }

    // Badge assignment: explicit PGN NAG first, else tasteful tactical heuristic
    let badge: MoveBadge | undefined = inlineNags[i];
    if (!badge) {
      const moverSign = executed.color === 'w' ? 1 : -1;
      const swingForOpponent = (evalAfterCp - prevEvalCp) * moverSign;
      if (isCheckmate) {
        badge = '!!';
      } else if (
        (executed.piece === 'q' || executed.piece === 'r') &&
        isCapture === false &&
        swingForOpponent < -250 &&
        i + 2 < verboseMoves.length
      ) {
        // Possible piece sacrifice if not immediately losing game
        badge = '!';
      } else if (!isCheckmate && swingForOpponent <= -320 && !isPromotion) {
        badge = '??';
      } else if (!isCheckmate && swingForOpponent <= -180 && !isPromotion) {
        badge = '?';
      }
    }

    let excitingReason: string | null = null;
    if (isCheckmate) {
      excitingReason = 'Checkmate';
    } else if (isPromotion) {
      excitingReason = 'Promotion';
    } else if (isCapture && executed.captured && PIECE_VALUES[executed.captured as PieceType] >= 3) {
      excitingReason = isCheck ? 'Capture + Check' : 'Major Capture';
    } else if (isCheck) {
      excitingReason = 'Check';
    } else if (isCapture) {
      excitingReason = 'Capture';
    }

    const ply = i + 1;
    const isExciting = Boolean(excitingReason) || badge === '!!' || badge === '!';
    if (isExciting) {
      excitingMovePlies.push(ply);
    }

    moves.push({
      ply,
      moveNumber: Math.floor(i / 2) + 1,
      color: executed.color as PieceColor,
      san: executed.san,
      from: executed.from,
      to: executed.to,
      fromCoord: squareToCoord(executed.from),
      toCoord: squareToCoord(executed.to),
      piece: executed.piece as PieceType,
      captured: executed.captured as PieceType | undefined,
      promotion: executed.promotion as PieceType | undefined,
      isCastle,
      castleRook: executed.castleRook,
      isEnPassant,
      isCapture,
      isCheck,
      isCheckmate,
      fenBefore,
      fenAfter,
      boardBefore,
      boardAfter,
      checkedKingCoord: findCheckedKing(replay),
      excitingReason,
      isExciting,
      evalBeforeCp: prevEvalCp,
      evalAfterCp,
      mateIn,
      materialAfter,
      whiteClock: latestWhiteClock,
      blackClock: latestBlackClock,
      comment: parsedDirectives.cleanComment,
      badge,
      arrows: parsedDirectives.arrows,
      squareMarks: parsedDirectives.squareMarks,
    });

    prevEvalCp = evalAfterCp;
  }

  const lastMove = moves[moves.length - 1];
  let result = headers.Result || '*';
  if (result === '*' && lastMove?.isCheckmate) {
    result = lastMove.color === 'w' ? '1-0' : '0-1';
  }

  const detectedOpening = !headers.FEN ? detectOpeningFromMoves(sans) : null;

  const metadata: GameMetadata = {
    white: headers.White && headers.White !== '?' ? headers.White : 'White',
    black: headers.Black && headers.Black !== '?' ? headers.Black : 'Black',
    whiteElo: headers.WhiteElo && headers.WhiteElo !== '?' ? headers.WhiteElo : undefined,
    blackElo: headers.BlackElo && headers.BlackElo !== '?' ? headers.BlackElo : undefined,
    event: headers.Event && headers.Event !== '?' ? headers.Event : undefined,
    date: headers.Date && !headers.Date.includes('?') ? headers.Date : undefined,
    result,
    termination: headers.Termination,
    opening: headers.Opening || detectedOpening?.name,
    eco: headers.ECO || detectedOpening?.eco,
    hasClocks: anyClocks,
  };

  return {
    pgn: cleaned,
    metadata,
    initialFen,
    initialBoard,
    initialMaterial,
    initialEvalCp,
    moves,
    excitingMovePlies,
  };
}

/**
 * Applies user move overrides (badges, arrows, comments) cleanly without mutating the parsed base game.
 */
export function applyMoveOverrides(
  game: ParsedGame,
  overrides: Record<number, MoveOverride>,
): ParsedGame {
  const keys = Object.keys(overrides);
  if (keys.length === 0) return game;

  const moves = game.moves.map((m) => {
    const ov = overrides[m.ply];
    if (!ov) return m;
    return {
      ...m,
      badge: ov.badge === null ? undefined : ov.badge ?? m.badge,
      comment: ov.comment !== undefined ? ov.comment : m.comment,
      arrows: ov.arrows !== undefined ? ov.arrows : m.arrows,
      squareMarks: ov.squareMarks !== undefined ? ov.squareMarks : m.squareMarks,
    };
  });

  return { ...game, moves };
}
