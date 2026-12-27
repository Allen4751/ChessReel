import { Chess, type Square } from 'chess.js';
import type { PieceColor, PieceType } from '../chess/types';

const NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const VAL: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const opp = (c: PieceColor): PieceColor => (c === 'w' ? 'b' : 'w');

function material(chess: Chess, color: PieceColor): number {
  let total = 0;
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell) total += VAL[cell.type] * (cell.color === color ? 1 : -1);
    }
  }
  return total;
}

/** Plays a SAN/UCI line from a FEN; returns the final position or null when illegal. */
function playLine(fen: string, moves: string[], uci = false): Chess | null {
  try {
    const chess = new Chess(fen);
    for (const m of moves) {
      if (uci) chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
      else chess.move(m);
    }
    return chess;
  } catch {
    return null;
  }
}

/** A piece of `color` that the opponent can win right now (attacked by something cheaper, or undefended). */
export interface Threat {
  square: string;
  piece: PieceType;
}

export function threatenedPieces(fen: string, color: PieceColor): Threat[] {
  try {
    const chess = new Chess(fen);
    const out: Threat[] = [];
    for (const row of chess.board()) {
      for (const cell of row) {
        if (!cell || cell.color !== color || cell.type === 'k' || cell.type === 'p') continue;
        const sq = cell.square as Square;
        const attackers = chess.attackers(sq, opp(color));
        if (attackers.length === 0) continue;
        const defenders = chess.attackers(sq, color).length;
        const cheapest = Math.min(...attackers.map((a) => VAL[chess.get(a)?.type ?? 'q'] || 9));
        if (defenders === 0 || cheapest < VAL[cell.type]) {
          out.push({ square: cell.square, piece: cell.type as PieceType });
        }
      }
    }
    return out.sort((a, b) => VAL[b.piece] - VAL[a.piece]);
  } catch {
    return [];
  }
}

/** Parity of FEN with the side to move swapped, to ask "what would the OTHER side threaten?" */
function withTurn(fen: string, color: PieceColor): string {
  const p = fen.split(' ');
  p[1] = color;
  p[3] = '-';
  return p.join(' ');
}

export interface MoveInsightInput {
  color: PieceColor;
  san: string;
  uci: string;
  from: string;
  to: string;
  piece: PieceType;
  fenBefore: string;
  fenAfter: string;
  ply: number;
  bestUci?: string;
  bestSan?: string;
  bestLineSan: string[];
  refutationLineSan: string[];
  /** Eval from the mover's point of view, in pawns */
  evalBeforePawns: number;
  evalAfterPawns: number;
}

export interface MoveInsight {
  /** What the played move ignored or allowed (one sentence) */
  missedThreat?: string;
  /** Why the engine's move was better (one or two sentences) */
  whyBetter?: string;
}

function fmtEval(p: number): string {
  const v = Math.abs(p);
  if (v < 0.3) return 'equal';
  return `${p > 0 ? '+' : '-'}${v.toFixed(1)}`;
}

/**
 * Heuristic, board-based explanation for a flagged move. It never invents engine lines: every
 * claim below is derived from the legal position and the engine's own continuation.
 */
export function explainFlaggedMove(i: MoveInsightInput): MoveInsight {
  const insight: MoveInsight = {};
  if (!i.bestUci || !i.bestSan || i.bestUci.toLowerCase() === i.uci.toLowerCase()) return insight;

  const me = i.color;

  // 1. Was something of mine already under attack, and did my move ignore it?
  const threatsBefore = threatenedPieces(withTurn(i.fenBefore, opp(me)), me).filter((t) => t.square !== i.from);
  const threatsAfter = threatenedPieces(withTurn(i.fenAfter, opp(me)), me);
  const stillThreatened = threatsAfter.filter((t) => threatsBefore.some((b) => b.square === t.square));
  const newlyHanging = threatsAfter.filter(
    (t) => !threatsBefore.some((b) => b.square === t.square),
  );

  if (stillThreatened.length) {
    const t = stillThreatened[0];
    insight.missedThreat = `Your ${NAME[t.piece]} on ${t.square} was under attack and ${i.san} did nothing about it.`;
  } else if (newlyHanging.length) {
    const t = newlyHanging[0];
    insight.missedThreat =
      t.square === i.to
        ? `${i.san} puts your ${NAME[t.piece]} on ${t.square} where it can be taken.`
        : `${i.san} leaves your ${NAME[t.piece]} on ${t.square} exposed to capture.`;
  }

  // 2. Why is the best move better?
  const reasons: string[] = [];
  let best: Chess | null = null;
  try {
    best = new Chess(i.fenBefore);
  } catch {
    return insight;
  }
  let bm;
  try {
    bm = best.move({ from: i.bestUci.slice(0, 2), to: i.bestUci.slice(2, 4), promotion: i.bestUci[4] });
  } catch {
    return insight;
  }
  if (!bm) return insight;

  const attackerVal = VAL[bm.piece];
  if (bm.captured) {
    const capturedVal = VAL[bm.captured];
    const defended = best.attackers(bm.to as Square, opp(me)).length > 0;
    if (!defended) reasons.push(`it simply wins the undefended ${NAME[bm.captured]} on ${bm.to}`);
    else if (capturedVal > attackerVal) reasons.push(`it wins a ${NAME[bm.captured]} for a ${NAME[bm.piece]}`);
    else if (capturedVal === attackerVal) reasons.push(`it trades off the ${NAME[bm.captured]} on ${bm.to} on good terms`);
    else reasons.push(`it captures the ${NAME[bm.captured]} on ${bm.to}`);
  }
  if (bm.isKingsideCastle() || bm.isQueensideCastle()) {
    reasons.push('it tucks your king to safety and connects the rooks');
  }
  if (bm.promotion) reasons.push(`it promotes to a ${NAME[bm.promotion]}`);
  if (best.isCheckmate()) reasons.push('it is checkmate');
  else if (best.inCheck() && !bm.captured) reasons.push('it gains time with check');

  // Saves a threatened piece
  const rescued = threatsBefore.find(
    (t) => t.square === bm!.from || !threatenedPieces(withTurn(best!.fen(), opp(me)), me).some((x) => x.square === t.square),
  );
  if (rescued && !bm.captured) {
    reasons.push(
      rescued.square === bm.from
        ? `it moves your attacked ${NAME[rescued.piece]} out of danger`
        : `it protects your ${NAME[rescued.piece]} on ${rescued.square}`,
    );
  }

  // Creates a real double attack
  if (!bm.captured && reasons.length === 0) {
    try {
      const probe = new Chess(withTurn(best.fen(), me));
      const targets = probe
        .moves({ square: bm.to as Square, verbose: true })
        .filter((m) => m.captured && (VAL[m.captured] > VAL[bm!.piece] || probe.attackers(m.to as Square, opp(me)).length === 0));
      const uniq = [...new Set(targets.map((m) => m.captured!))].filter((t) => t !== 'p');
      if (uniq.length >= 2) {
        reasons.push(`it attacks your opponent's ${uniq.slice(0, 2).map((t) => NAME[t]).join(' and ')} at once`);
      } else if (uniq.length === 1) {
        reasons.push(`it threatens their ${NAME[uniq[0]]}`);
      }
    } catch {
      /* ignore */
    }
  }

  // Opening principles
  if (reasons.length === 0 && i.ply <= 24 && (bm.piece === 'n' || bm.piece === 'b') && /[18]$/.test(bm.from)) {
    reasons.push(`it develops your ${NAME[bm.piece]} toward the centre`);
  }
  if (reasons.length === 0 && i.ply <= 24 && bm.piece === 'p' && /^[cdef]/.test(bm.to)) {
    reasons.push('it fights for the centre');
  }

  // 3. Material over the next few plies: best line vs. what actually happens
  const bestEnd = playLine(i.fenBefore, i.bestLineSan.slice(0, 4));
  const playedEnd = playLine(i.fenAfter, i.refutationLineSan.slice(0, 3));
  let materialNote = '';
  if (bestEnd && playedEnd) {
    const swing = material(bestEnd, me) - material(playedEnd, me);
    if (swing >= 2) {
      materialNote = ` Over the next few moves it keeps about ${swing} points of material more than ${i.san} does.`;
    }
  }

  let text = '';
  if (reasons.length) {
    const lead = reasons.slice(0, 2).join(' and ');
    text = `${i.bestSan} was stronger because ${lead}.`;
  } else {
    text = `${i.bestSan} keeps the position at ${fmtEval(i.evalBeforePawns)} for you, while after ${i.san} it drops to ${fmtEval(i.evalAfterPawns)}.`;
  }
  insight.whyBetter = (text + materialNote).trim();

  // Show the follow-up so the player can see the idea
  if (i.bestLineSan.length >= 3) {
    insight.whyBetter += ` Main idea: ${i.bestLineSan.slice(0, 3).join(' ')}.`;
  }
  return insight;
}
