import { Chess } from 'chess.js';
import { makeFen, parseFen } from 'chessops/fen';
import { parsePgn, startingPosition, parseComment, makeComment } from 'chessops/pgn';
import { makeSanAndPlay, parseSan } from 'chessops/san';
import { makeSquare, parseSquare } from 'chessops/util';
import type { Role } from 'chessops/types';

/**
 * chess.js cannot read Chess960 start positions or their castling, so those
 * games are replayed with chessops. Castling rights are stripped from every
 * FEN we hand back so the rest of the app (chess.js, coach, retry mode) can
 * still load each position; only the castling move itself is special-cased.
 */

const ROLE_TO_CHAR: Record<Role, string> = {
  pawn: 'p',
  knight: 'n',
  bishop: 'b',
  rook: 'r',
  queen: 'q',
  king: 'k',
};

export interface Step960 {
  san: string;
  color: 'w' | 'b';
  from: string;
  to: string;
  piece: string;
  captured?: string;
  promotion?: string;
  flags: string;
  fenAfter: string;
  isCheck: boolean;
  isCheckmate: boolean;
  castleRook?: { from: string; to: string };
  comment?: string;
}

export interface Parsed960 {
  initialFen: string;
  headers: Record<string, string>;
  steps: Step960[];
}

export function isChess960Pgn(pgn: string): boolean {
  if (/\[Variant\s+"(Chess960|Fischerandom|Fischer Random|Chess 960)"\]/i.test(pgn)) return true;
  const fen = pgn.match(/\[FEN\s+"([^"]+)"\]/)?.[1];
  if (!fen) return false;
  const castling = fen.split(/\s+/)[2] ?? '-';
  return /[A-Ha-h]/.test(castling);
}

function stripCastling(fen: string): string {
  const parts = fen.split(/\s+/);
  parts[2] = '-';
  return parts.join(' ');
}

export function parseChess960(pgnText: string): Parsed960 {
  const game = parsePgn(pgnText)[0];
  if (!game) throw new Error('Could not read this Chess960 game.');

  const pos = startingPosition(game.headers).unwrap();
  const rawStart = makeFen(pos.toSetup());
  const initialFen = stripCastling(rawStart);
  // Fail early with a clear message if the start position is unusable.
  parseFen(rawStart).unwrap();

  const headers: Record<string, string> = {};
  game.headers.forEach((v, k) => {
    headers[k] = v;
  });
  headers.FEN = initialFen;

  const steps: Step960[] = [];
  for (const node of game.moves.mainline()) {
    const parsedMove = parseSan(pos, node.san);
    if (!parsedMove || !('from' in parsedMove)) throw new Error(`Invalid move at ply ${steps.length + 1}: ${node.san}`);
    const move = parsedMove;
    const color = pos.turn === 'white' ? 'w' : 'b';

    const from = makeSquare(move.from);
    let to: string = makeSquare(move.to);
    const mover = pos.board.get(move.from);
    const target = pos.board.get(move.to);
    if (!mover) throw new Error(`Unsupported move at ply ${steps.length + 1}: ${node.san}`);

    let flags = '';
    let castleRook: Step960['castleRook'];
    let captured: string | undefined;
    const isCastle = mover.role === 'king' && target?.color === mover.color && target.role === 'rook';
    if (isCastle) {
      const rank = from[1];
      const kingside = move.to > move.from;
      castleRook = { from: to, to: `${kingside ? 'f' : 'd'}${rank}` };
      to = `${kingside ? 'g' : 'c'}${rank}`;
      flags = kingside ? 'k' : 'q';
    } else if (target) {
      captured = ROLE_TO_CHAR[target.role];
    } else if (mover.role === 'pawn' && makeSquare(move.to)[0] !== from[0]) {
      captured = 'p';
      flags = 'e';
    }
    const promotion = 'promotion' in move && move.promotion ? ROLE_TO_CHAR[move.promotion] : undefined;

    const san = makeSanAndPlay(pos, move);
    const fenAfter = stripCastling(makeFen(pos.toSetup()));
    const isCheckmate = san.endsWith('#');
    const isCheck = isCheckmate || san.endsWith('+');

    const comments = [...(node.startingComments ?? []), ...(node.comments ?? [])];
    const comment = comments
      .map((c) => {
        const parsed = parseComment(c);
        return makeComment(parsed);
      })
      .join(' ')
      .trim();

    steps.push({
      san,
      color,
      from,
      to,
      piece: ROLE_TO_CHAR[mover.role],
      captured,
      promotion,
      flags,
      fenAfter,
      isCheck,
      isCheckmate,
      castleRook,
      comment: comment || undefined,
    });
  }

  return { initialFen, headers, steps };
}

/** Minimal replay object that mirrors the bits of chess.js the parser uses. */
export class Replay960 {
  private idx = 0;
  private current: Chess;
  private currentFen: string;

  constructor(private data: Parsed960) {
    this.currentFen = data.initialFen;
    this.current = new Chess(data.initialFen);
  }

  fen(): string {
    return this.currentFen;
  }

  move(_san: string): Step960 {
    const step = this.data.steps[this.idx++];
    this.currentFen = step.fenAfter;
    this.current = new Chess(step.fenAfter);
    return step;
  }

  isCheckmate(): boolean {
    return this.current.isCheckmate();
  }
  inCheck(): boolean {
    return this.current.inCheck();
  }
  turn() {
    return this.current.turn();
  }
  board() {
    return this.current.board();
  }
}

export interface RawMove {
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
}

/** Builds a Chess960 PGN from from/to pairs (used for Chess.com's TCN move lists). */
export function pgnFromRawMoves960(
  moves: RawMove[],
  startFen: string,
  headers: Record<string, string>,
): string | null {
  try {
    parseFen(startFen).unwrap();
    const hdr = new Map<string, string>(Object.entries({ ...headers, Variant: 'Chess960', SetUp: '1', FEN: startFen }));
    const pos = startingPosition(hdr).unwrap();
    const sans: string[] = [];
    for (const m of moves) {
      const from = parseSquare(m.from)!;
      let to = parseSquare(m.to)!;
      const mover = pos.board.get(from);
      if (mover?.role === 'king') {
        const target = pos.board.get(to);
        const dist = Math.abs((to & 7) - (from & 7));
        if (!(target && target.color === mover.color && target.role === 'rook') && dist > 1) {
          // Encoded as king-to-destination: find the matching castling rook.
          const kingside = (to & 7) > (from & 7);
          const rookSq = kingside ? pos.castles.rook[pos.turn].h : pos.castles.rook[pos.turn].a;
          if (rookSq !== undefined) to = rookSq;
        }
      }
      const promo = m.promotion
        ? ({ q: 'queen', r: 'rook', b: 'bishop', n: 'knight' } as const)[m.promotion]
        : undefined;
      const move = { from, to, promotion: promo };
      if (!pos.isLegal(move)) return null;
      sans.push(makeSanAndPlay(pos, move));
    }
    const head = Object.entries({ ...headers, Variant: 'Chess960', SetUp: '1', FEN: startFen })
      .map(([k, v]) => `[${k} "${v}"]`)
      .join('\n');
    const out: string[] = [];
    sans.forEach((san, i) => out.push(i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ${san}` : san));
    return `${head}\n\n${out.join(' ')} ${headers.Result ?? '*'}`;
  } catch {
    return null;
  }
}
