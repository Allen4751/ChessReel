import { Chess } from 'chess.js';
import { evaluateBoardCp } from '../chess/eval';
import { fenToBoardGrid } from '../chess/parser';
import type {
  BoardArrow,
  CoachClassification,
  CoachGameReport,
  CoachMoveAnalysis,
  CoachPhaseSummary,
  CoachSideSummary,
  GamePhase,
  MoveBadge,
  ParsedGame,
  ParsedMove,
  PieceColor,
  PieceType,
} from '../chess/types';
import { badgeForClassification, CLASSIFICATION_STYLE } from './classificationStyle';
import { explainFlaggedMove } from './moveInsight';
import { type EngineEvaluation, getSharedStockfish } from './stockfishEngine';

export interface CoachAnalysisProgress {
  completedPlies: number;
  totalPlies: number;
  currentMoveLabel: string;
  currentDepth: number;
  phase: 'loading-engine' | 'analyzing' | 'building-report';
}

export type CoachDepthPreset = 'quick' | 'balanced' | 'deep';

const DEPTH_MAP: Record<CoachDepthPreset, number> = {
  quick: 10,
  balanced: 13,
  deep: 16,
};

const PIECE_NAMES: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

/**
 * Standard expected-points / win-chance curve (0..100) matching Lichess & Chess.com accuracy math.
 */
export function cpToWinChance(cp: number): number {
  const clamped = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

function uciToSanLine(fen: string, pvUci: string[], maxMoves = 5): string[] {
  const chess = new Chess(fen);
  const sans: string[] = [];
  for (const uci of pvUci.slice(0, maxMoves)) {
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(uci)) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promo = uci[4] as 'q' | 'r' | 'b' | 'n' | undefined;
    try {
      const m = chess.move({ from, to, promotion: promo });
      if (!m) break;
      sans.push(m.san);
    } catch {
      break;
    }
  }
  return sans;
}

function uciMoveParts(uci?: string): { from: string; to: string } | null {
  if (!uci || uci.length < 4) return null;
  const from = uci.slice(0, 2).toLowerCase();
  const to = uci.slice(2, 4).toLowerCase();
  if (!/^[a-h][1-8]$/.test(from) || !/^[a-h][1-8]$/.test(to)) return null;
  return { from, to };
}

function countAttackedHighValueTargets(
  fenAfterMove: string,
  fromSquare: string,
  attackerColor: PieceColor,
): PieceType[] {
  try {
    const chess = new Chess(fenAfterMove);
    // Flip turn temporarily so we can ask what `attackerColor` attacks from `fromSquare`
    const parts = chess.fen().split(' ');
    if (parts[1] !== attackerColor) {
      parts[1] = attackerColor;
      parts[3] = '-'; // clear en passant to keep FEN legal
    }
    const probe = new Chess(parts.join(' '));
    const enemyColor: PieceColor = attackerColor === 'w' ? 'b' : 'w';
    const attackerPiece = probe.get(fromSquare as Parameters<Chess['get']>[0]);
    const attackerValue = attackerPiece ? PIECE_VALUES[attackerPiece.type as PieceType] : 0;
    const targets: PieceType[] = [];
    const moves = probe.moves({ square: fromSquare as Parameters<Chess['moves']>[0]['square'], verbose: true });
    for (const m of moves) {
      if (m.captured) {
        const piece = probe.get(m.to as Parameters<Chess['get']>[0]);
        if (piece && piece.color === enemyColor && (piece.type === 'k' || piece.type === 'q' || piece.type === 'r' || piece.type === 'b' || piece.type === 'n')) {
          // A real fork threatens something worth winning: the target must be worth more
          // than the attacker, or be left without any defender.
          const worthMore = PIECE_VALUES[piece.type as PieceType] > attackerValue;
          const hanging = probe.attackers(m.to as Parameters<Chess['attackers']>[0], enemyColor).length === 0;
          if (piece.type === 'k' || worthMore || hanging) {
            targets.push(piece.type as PieceType);
          }
        }
      }
    }
    return targets;
  } catch {
    return [];
  }
}

function isSquareUndefended(fen: string, square: string, ownerColor: PieceColor): boolean {
  try {
    const chess = new Chess(fen);
    const enemyColor: PieceColor = ownerColor === 'w' ? 'b' : 'w';
    const attackers = chess.attackers(square as Parameters<Chess['attackers']>[0], enemyColor);
    if (attackers.length === 0) return false;
    const defenders = chess.attackers(square as Parameters<Chess['attackers']>[0], ownerColor);
    return defenders.length === 0;
  } catch {
    return false;
  }
}

function detectMateOrMaterialBlunder(
  move: ParsedMove,
  evalBeforeWhiteCp: number,
  evalAfterWhiteCp: number,
  mateBeforeWhite: number | undefined,
  mateAfterWhite: number | undefined,
  bestMoveSan: string | undefined,
  bestLineSan: string[],
  refutationLineSan: string[],
  classification: CoachClassification,
): { headline: string; explanation: string; shortCaption: string } {
  const moverName = move.color === 'w' ? 'White' : 'Black';
  const oppName = move.color === 'w' ? 'Black' : 'White';
  const moverSign = move.color === 'w' ? 1 : -1;
  const oppGetsMate =
    mateAfterWhite !== undefined &&
    Math.sign(mateAfterWhite) === -moverSign &&
    Math.abs(mateAfterWhite) <= 10;
  const hadForcedMate =
    mateBeforeWhite !== undefined &&
    Math.sign(mateBeforeWhite) === moverSign &&
    Math.abs(mateBeforeWhite) <= 10;
  const moverFoundMate =
    mateAfterWhite !== undefined &&
    Math.sign(mateAfterWhite) === moverSign &&
    Math.abs(mateAfterWhite) <= 10;

  // 1. Checkmates & Mate misses
  if (move.isCheckmate) {
    return {
      headline: `${move.san} — checkmate!`,
      explanation: `Game over — ${moverName} delivers a forced checkmate and wins the game.`,
      shortCaption: 'Checkmate!',
    };
  }

  if (moverFoundMate && classification !== 'blunder' && classification !== 'mistake') {
    const n = Math.abs(mateAfterWhite!);
    // Show the line that actually follows the move played (not the pre-move best line,
    // which can start with a different move).
    // mate in n after this move = this move + (2n) more plies, ending on the mating move
    const mateLine = [move.san, ...refutationLineSan].slice(0, Math.min(2 * n + 1, 7));
    return {
      headline: classification === 'brilliant' ? `${move.san} is brilliant — mate in ${n}!` : `${move.san} forces mate in ${n}`,
      explanation: `${move.san} forces checkmate in ${n} move${n === 1 ? '' : 's'}${mateLine.length > 1 ? ` (${mateLine.join(' ')})` : ''}.`,
      shortCaption: `Forces mate in ${n}!`,
    };
  }

  if (oppGetsMate && (classification === 'blunder' || classification === 'mistake')) {
    const n = Math.abs(mateAfterWhite!);
    const punish = refutationLineSan[0];
    return {
      headline: `${move.san} is a blunder — allows mate in ${n}`,
      explanation: `${move.san} opens the door to checkmate in ${n}${punish ? ` starting with ${punish}` : ''}.${bestMoveSan && bestMoveSan !== move.san ? ` ${bestMoveSan} stayed safe.` : ''}`,
      shortCaption: punish ? `Allows M${n} (${punish})` : `Allows mate in ${n}`,
    };
  }

  if (
    hadForcedMate &&
    !moverFoundMate &&
    (classification === 'blunder' ||
      classification === 'mistake' ||
      classification === 'inaccuracy' ||
      classification === 'miss')
  ) {
    const n = Math.abs(mateBeforeWhite!);
    return {
      headline: `${move.san} is ${classification === 'blunder' ? 'a blunder' : 'a miss'} — mate in ${n} was available`,
      explanation: `${bestMoveSan ?? 'Another move'} forced checkmate in ${n}! After ${move.san}, the opponent survives the attack.`,
      shortCaption: bestMoveSan ? `Missed M${n}: ${bestMoveSan}` : `Missed mate in ${n}`,
    };
  }

  // 2. Brilliant / Great / Book / Best praise
  if (classification === 'brilliant') {
    const pieceLabel = PIECE_NAMES[move.piece];
    return {
      headline: `${move.san} is brilliant!`,
      explanation: `${moverName} sacrifices the ${pieceLabel} on ${move.to} for a decisive attack${move.isCheck ? ' with check' : ''}. Even best defense leaves ${oppName} under huge pressure!`,
      shortCaption: `Brilliant ${pieceLabel} sacrifice!`,
    };
  }

  if (classification === 'great') {
    const pieceLabel = PIECE_NAMES[move.piece];
    return {
      headline: `${move.san} is a great move!`,
      explanation: `${move.san} is the key move here — it keeps ${moverName}'s advantage and solves the position's main threat using the ${pieceLabel}.`,
      shortCaption: move.isCapture ? `Great capture: ${move.san}` : `Only great move!`,
    };
  }

  if (classification === 'book') {
    return {
      headline: `${move.san} is a book move`,
      explanation: `${move.san} is a solid opening move, developing pieces and fighting for the center.`,
      shortCaption: 'Book move',
    };
  }

  if (classification === 'best') {
    const isTopChoice = !bestMoveSan || bestMoveSan === move.san;
    const winsPiece = move.isCapture && move.captured ? ` Wins a ${PIECE_NAMES[move.captured]}.` : '';
    return {
      headline: `${move.san} is the best move`,
      explanation: isTopChoice
        ? `Matches Stockfish's #1 choice.${winsPiece}`
        : `Practically as strong as Stockfish's top pick, ${bestMoveSan}.${winsPiece}`,
      shortCaption: isTopChoice ? 'Engine #1 move' : 'Top-tier move',
    };
  }

  if (classification === 'excellent' || classification === 'good') {
    const moverCp = move.color === 'w' ? evalAfterWhiteCp : -evalAfterWhiteCp;
    const situation =
      moverCp <= -300
        ? 'A resilient defensive try in a difficult position.'
        : moverCp >= 300
          ? 'Keeps your winning advantage under control.'
          : 'Keeps the position healthy and balanced.';
    return {
      headline: `${move.san} is ${classification === 'excellent' ? 'excellent' : 'good'}`,
      explanation: bestMoveSan && bestMoveSan !== move.san
        ? `A solid move. Stockfish slightly preferred ${bestMoveSan}.`
        : situation,
      shortCaption: classification === 'excellent' ? 'Strong move' : 'Solid move',
    };
  }

  // 3. Inaccuracy / Mistake / Blunder tactical diagnosis
  const refFirstSan = refutationLineSan[0];
  let tacticReason = '';
  let shortReason = '';

  if (refFirstSan) {
    try {
      const testChess = new Chess(move.fenAfter);
      const refMove = testChess.move(refFirstSan);
      if (refMove) {
        // Check if opponent forks king / queen / rook
        const forked = countAttackedHighValueTargets(testChess.fen(), refMove.to, refMove.color as PieceColor);
        const majorTargets = forked.filter((t) => t === 'k' || t === 'q' || t === 'r' || (t !== 'p' && PIECE_VALUES[t] >= 3));
        const givesCheck = testChess.inCheck();
        const isRealFork =
          (majorTargets.length >= 2 &&
            (majorTargets.includes('k') || majorTargets.includes('q') || majorTargets.includes('r'))) ||
          (givesCheck && majorTargets.length >= 1);
        if (isRealFork) {
          const names = majorTargets.slice(0, 2).map((t) => PIECE_NAMES[t]);
          if (givesCheck) names.unshift('king');
          const uniqueNames = [...new Set(names)].slice(0, 2);
          tacticReason = `It allows ${refMove.san}, forking your ${uniqueNames.join(' and ')}!`;
          shortReason = `Allows ${refMove.san} fork!`;
        } else if (refMove.captured) {
          const capturedName = PIECE_NAMES[refMove.captured as PieceType];
          if (refMove.to === move.to && PIECE_VALUES[move.piece] >= PIECE_VALUES[refMove.captured as PieceType]) {
            tacticReason = `It hangs your ${capturedName} on ${move.to} — ${oppName} can simply capture it with ${refMove.san}.`;
            shortReason = `Hangs ${capturedName} (${refMove.san})`;
          } else {
            const undefended = isSquareUndefended(move.fenAfter, refMove.to, move.color);
            tacticReason = undefended
              ? `It leaves your ${capturedName} on ${refMove.to} undefended, allowing ${refMove.san}.`
              : `It drops material to ${refMove.san}, winning your ${capturedName}.`;
            shortReason = `Drops ${capturedName} (${refMove.san})`;
          }
        } else if (testChess.inCheck()) {
          tacticReason = `It exposes your king to a dangerous check with ${refMove.san}.`;
          shortReason = `Exposes king to ${refMove.san}`;
        }
      }
    } catch {
      // Fall through to general eval-based reason
    }
  }

  // Fallback check: did the moved piece land on an attacked undefended square?
  if (!tacticReason && isSquareUndefended(move.fenAfter, move.to, move.color) && PIECE_VALUES[move.piece] >= 3) {
    tacticReason = `It leaves your ${PIECE_NAMES[move.piece]} on ${move.to} undefended where ${oppName} can win it.`;
    shortReason = `Hangs ${PIECE_NAMES[move.piece]} on ${move.to}`;
  }

  // Fallback check: compare material swing
  if (!tacticReason) {
    const evalDropPawns = Math.abs((evalAfterWhiteCp - evalBeforeWhiteCp) / 100);
    if (evalDropPawns >= 3) {
      tacticReason = `This swings the game sharply in ${oppName}'s favor (${evalDropPawns.toFixed(1)} pawns worse).`;
      shortReason = refFirstSan ? `Allows ${refFirstSan}` : `-${evalDropPawns.toFixed(1)} swing`;
    } else if (bestMoveSan && bestMoveSan !== move.san) {
      tacticReason = 'There was a stronger option that kept better control of the position.';
      shortReason = `Better: ${bestMoveSan}`;
    } else {
      tacticReason = `${oppName} gains the initiative after this move.`;
      shortReason = refFirstSan ? `Watch ${refFirstSan}` : 'Loses initiative';
    }
  }

  if (classification === 'miss' && !(hadForcedMate && !moverFoundMate)) {
    tacticReason = `${oppName} just slipped, but ${move.san} doesn't make the most of it and lets the advantage go.`;
    shortReason = 'Missed chance';
  }

  const bestHint = bestMoveSan && bestMoveSan !== move.san ? ` Best was ${bestMoveSan}.` : '';

  return {
    headline: `${move.san} is ${CLASSIFICATION_STYLE[classification].phrase}`,
    explanation: `${tacticReason}${bestHint}`,
    shortCaption:
      bestMoveSan && bestMoveSan !== move.san && !shortReason.includes('Better:')
        ? `${shortReason} · Best: ${bestMoveSan}`
        : shortReason,
  };
}

function classifyMove(
  move: ParsedMove,
  playedUci: string,
  bestMoveUci: string | undefined,
  winLoss: number,
  evalBeforeMoverCp: number,
  evalAfterMoverCp: number,
  mateBeforeWhite: number | undefined,
  mateAfterWhite: number | undefined,
  hasOpeningMatch: boolean,
  /** Win-chance the opponent threw away with THEIR previous move (0 if none) */
  prevOppWinLoss: number,
): { classification: CoachClassification; badge?: MoveBadge } {
  const moverSign = move.color === 'w' ? 1 : -1;
  const oppGetsMate =
    mateAfterWhite !== undefined &&
    Math.sign(mateAfterWhite) === -moverSign &&
    Math.abs(mateAfterWhite) <= 10;
  const hadForcedMate =
    mateBeforeWhite !== undefined &&
    Math.sign(mateBeforeWhite) === moverSign &&
    Math.abs(mateBeforeWhite) <= 10;
  const moverFoundMate =
    mateAfterWhite !== undefined &&
    Math.sign(mateAfterWhite) === moverSign &&
    Math.abs(mateAfterWhite) <= 10;

  const matchesBest = Boolean(bestMoveUci) && playedUci.toLowerCase() === bestMoveUci!.toLowerCase();

  const result = (classification: CoachClassification) => ({
    classification,
    badge: badgeForClassification(classification),
  });

  // Delivering mate is simply the best move — it isn't a "brilliancy" (that would inflate the
  // Brilliant tally of every game that ends in checkmate).
  if (move.isCheckmate) {
    return result('best');
  }

  // Opening theory (only while the move is genuinely near-optimal)
  if (hasOpeningMatch && move.ply <= 10 && winLoss <= 2.5 && !oppGetsMate) {
    return result('book');
  }

  // Forced mate allowed (unless it was already unavoidable, or this is the engine's own top move)
  if (
    oppGetsMate &&
    !matchesBest &&
    (mateBeforeWhite === undefined || Math.sign(mateBeforeWhite) !== -moverSign)
  ) {
    return result('blunder');
  }
  if (hadForcedMate && !moverFoundMate) {
    // Had a forced mate and let it slip. Big evaluation drops are blunders; otherwise it is a
    // "Miss" (Chess.com's grade for failing to cash in a winning chance).
    if (winLoss > 10) return result('blunder');
    return result('miss');
  }

  // Piece sacrifice that stays near top choice = Brilliant!
  const materialBefore = move.materialAfter.advantageWhite * moverSign;
  const beforeMat = (move.boardBefore
    .flat()
    .reduce((acc, cell) => {
      if (!cell || cell.type === 'k') return acc;
      return acc + PIECE_VALUES[cell.type] * (cell.color === move.color ? 1 : -1);
    }, 0));
  const droppedPiece = materialBefore < beforeMat || (
    (move.piece === 'q' || move.piece === 'r' || move.piece === 'b' || move.piece === 'n') &&
    !move.isCapture &&
    isSquareUndefended(move.fenAfter, move.to, move.color)
  );
  // A sacrifice is only "brilliant" if you weren't already completely winning — except a
  // sacrifice that forces checkmate, which is a brilliancy whatever the evaluation was.
  if (
    droppedPiece &&
    winLoss <= 3.0 &&
    evalAfterMoverCp >= -20 &&
    (evalBeforeMoverCp < 600 || moverFoundMate) &&
    move.ply >= 6
  ) {
    return result('brilliant');
  }

  // Great move: finds a winning turn or saves a tough spot as best choice
  if (
    matchesBest &&
    (moverFoundMate || (evalBeforeMoverCp < 120 && evalAfterMoverCp > 250) || (evalBeforeMoverCp < -100 && evalAfterMoverCp > -30))
  ) {
    return result('great');
  }

  if (matchesBest || winLoss <= 1.5) {
    return result('best');
  }
  if (winLoss <= 4.5) {
    return result('excellent');
  }
  if (winLoss <= 9.0) {
    return result('good');
  }

  // "Miss": the opponent just made a real error, we were clearly better, and this move
  // didn't punish it (it gave back a meaningful chunk of the advantage without being a blunder).
  const opponentJustErred = prevOppWinLoss >= 10;
  const stillBetter = evalBeforeMoverCp >= 120;
  if (opponentJustErred && stillBetter && winLoss <= 28.0) {
    return result('miss');
  }

  if (winLoss <= 16.5) {
    return result('inaccuracy');
  }
  if (winLoss <= 28.0) {
    return result('mistake');
  }
  return result('blunder');
}

function emptyCounts(): Record<CoachClassification, number> {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

interface ScoredMove {
  analysis: CoachMoveAnalysis;
  /** Per-move accuracy 0..100 */
  accuracy: number;
  /** Volatility weight: moves in sharp, decisive stretches count for more */
  weight: number;
  phase: GamePhase;
}

/** Lichess/Chess.com-style per-move accuracy from the win-chance the move gave away. */
function moveAccuracyFromLoss(winChanceLoss: number): number {
  // Includes the +1 "uncertainty" bonus Lichess uses so perfect play scores a clean 100%
  const raw = 103.1668 * Math.exp(-0.04354 * winChanceLoss) - 3.1669 + 1;
  return Math.max(0, Math.min(100, raw));
}

/**
 * Game accuracy = average of the volatility-weighted mean and the harmonic mean of per-move
 * accuracies (the same blend Lichess uses). The harmonic term makes a single blunder hurt, and
 * the weights make mistakes in decisive moments matter more than slips in dead-equal positions.
 */
function blendedAccuracy(items: Array<{ accuracy: number; weight: number }>): number {
  if (items.length === 0) return 100;
  const weightSum = items.reduce((sum, i) => sum + i.weight, 0) || 1;
  const weighted = items.reduce((sum, i) => sum + i.accuracy * i.weight, 0) / weightSum;
  const harmonic = items.length / items.reduce((sum, i) => sum + 1 / Math.max(i.accuracy, 1), 0);
  return Math.round(((weighted + harmonic) / 2) * 10) / 10;
}

function stdDev(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / values.length;
  return Math.sqrt(variance);
}

function nonPawnMaterial(move: ParsedMove): number {
  let total = 0;
  for (const row of move.boardBefore) {
    for (const cell of row) {
      if (cell && cell.type !== 'p' && cell.type !== 'k') total += PIECE_VALUES[cell.type];
    }
  }
  return total;
}

function buildSideSummary(scored: ScoredMove[]): CoachSideSummary {
  const counts = emptyCounts();
  if (scored.length === 0) {
    return { accuracy: 100, avgWinLoss: 0, estimatedElo: 1500, counts };
  }

  let lossSum = 0;
  for (const m of scored) {
    counts[m.analysis.classification]++;
    lossSum += m.analysis.winChanceLoss;
  }

  const accuracy = blendedAccuracy(scored);
  const avgWinLoss = Math.round((lossSum / scored.length) * 10) / 10;

  // Playful rating estimate calibrated cleanly from game accuracy (400..2800)
  const rawElo = Math.round((450 + Math.pow(accuracy / 100, 2.35) * 2350) / 50) * 50;
  const estimatedElo = Math.max(400, Math.min(2800, rawElo));

  return { accuracy, avgWinLoss, estimatedElo, counts };
}

function toWhitePerspective(
  evalRes: EngineEvaluation,
  sideToMove: PieceColor,
): { cp: number; mate?: number } {
  const sign = sideToMove === 'w' ? 1 : -1;
  return {
    cp: evalRes.scoreCp * sign,
    mate: evalRes.mateIn !== undefined ? evalRes.mateIn * sign : undefined,
  };
}

function fallbackStaticEval(fen: string): EngineEvaluation {
  const sideToMove = fen.split(' ')[1] === 'b' ? 'b' : 'w';
  const whiteCp = evaluateBoardCp(fenToBoardGrid(fen));
  return {
    scoreCp: sideToMove === 'w' ? whiteCp : -whiteCp,
    pvUci: [],
    depth: 0,
  };
}

interface PositionEval {
  cp: number;
  mate?: number;
  bestMoveUci?: string;
  pvUci: string[];
}

/**
 * Every position is searched independently, so a shallow search can badly misjudge a sharp
 * position (e.g. rate a forced mating sacrifice as merely "+2"), even though the NEXT position
 * — searched one ply deeper along the very same line — shows the truth (mate in 2).
 *
 * When the move that was actually played next equals the engine's top choice for a position,
 * that child evaluation is strictly more informed, so we use it for the parent. Mate distances
 * are re-based to the parent: a mate belonging to the side that just replied is one move longer.
 * This is a single, non-chained step so mate counts never drift.
 */
function refineEvals(game: ParsedGame, evals: PositionEval[]): PositionEval[] {
  const refined = evals.slice();
  for (let k = 1; k < evals.length - 1; k++) {
    const reply = game.moves[k];
    const cur = evals[k];
    const child = evals[k + 1];
    if (!reply || !cur.bestMoveUci) continue;
    const replyUci = `${reply.from}${reply.to}${reply.promotion ?? ''}`.toLowerCase();
    if (cur.bestMoveUci.toLowerCase() !== replyUci) continue;

    let mate = child.mate;
    if (mate !== undefined && !reply.isCheckmate) {
      const winner: PieceColor = mate > 0 ? 'w' : 'b';
      if (winner === reply.color) mate += mate > 0 ? 1 : -1;
    }
    refined[k] = {
      cp: child.cp,
      mate,
      bestMoveUci: cur.bestMoveUci,
      pvUci: [cur.bestMoveUci, ...child.pvUci],
    };
  }
  return refined;
}

/**
 * Analyzes an entire ParsedGame with Stockfish 19 WASM and generates a Chess.com-style
 * Coach report with accuracy %, move grades, best-move arrows, and plain-English explanations.
 */
export async function analyzeGameWithCoach(
  game: ParsedGame,
  preset: CoachDepthPreset = 'quick',
  options?: {
    signal?: AbortSignal;
    onProgress?: (progress: CoachAnalysisProgress) => void;
  },
): Promise<CoachGameReport> {
  const depth = DEPTH_MAP[preset];
  const totalPlies = game.moves.length;
  const engine = getSharedStockfish();

  let usingFallback = false;
  let engineName = `Stockfish 19 (Depth ${depth})`;

  options?.onProgress?.({
    completedPlies: 0,
    totalPlies,
    currentMoveLabel: 'Starting Stockfish 19...',
    currentDepth: 0,
    phase: 'loading-engine',
  });

  try {
    await engine.init();
    engine.newGame();
  } catch {
    usingFallback = true;
    engineName = 'Fast Tactical Heuristic (offline fallback)';
  }

  // Evaluate starting position + every post-move FEN (N+1 evaluations total)
  const evals: Array<{ cp: number; mate?: number; bestMoveUci?: string; pvUci: string[] }> = [];

  const evalPosition = async (fen: string, plyIdx: number, label: string) => {
    if (options?.signal?.aborted) {
      throw new DOMException('Analysis aborted', 'AbortError');
    }
    const sideToMove: PieceColor = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const raw = usingFallback
      ? fallbackStaticEval(fen)
      : await engine.evaluateFen(fen, depth, {
          signal: options?.signal,
          moveTimeMs: preset === 'deep' ? 4500 : preset === 'balanced' ? 3000 : 1800,
          onDepth: (d) => {
            options?.onProgress?.({
              completedPlies: plyIdx,
              totalPlies,
              currentMoveLabel: label,
              currentDepth: d,
              phase: 'analyzing',
            });
          },
        });
    const white = toWhitePerspective(raw, sideToMove);
    return {
      cp: white.cp,
      mate: white.mate,
      bestMoveUci: raw.bestMoveUci,
      pvUci: raw.pvUci,
    };
  };

  evals.push(await evalPosition(game.initialFen, 0, 'Evaluating opening position...'));

  for (let i = 0; i < totalPlies; i++) {
    const move = game.moves[i];
    const label = `${move.moveNumber}${move.color === 'w' ? '.' : '...'} ${move.san}`;
    if (move.isCheckmate) {
      evals.push({
        cp: move.color === 'w' ? 10000 : -10000,
        mate: move.color === 'w' ? 1 : -1,
        pvUci: [],
      });
    } else {
      evals.push(await evalPosition(move.fenAfter, i + 1, label));
    }
    options?.onProgress?.({
      completedPlies: i + 1,
      totalPlies,
      currentMoveLabel: label,
      currentDepth: depth,
      phase: 'analyzing',
    });
  }

  options?.onProgress?.({
    completedPlies: totalPlies,
    totalPlies,
    currentMoveLabel: 'Writing Coach explanations...',
    currentDepth: depth,
    phase: 'building-report',
  });

  // Engine-vs-engine consistency pass (see refineEvals) — skipped for the static fallback
  const graded = usingFallback ? evals : refineEvals(game, evals);

  const moveAnalyses: Record<number, CoachMoveAnalysis> = {};
  const whiteList: ScoredMove[] = [];
  const blackList: ScoredMove[] = [];
  const keyMomentPlies: number[] = [];

  // Volatility weights: stdev of the win-chance curve over a short window starting at each move
  const whiteWinChances = evals.map((e) => cpToWinChance(e.cp));
  const windowSize = Math.max(2, Math.min(8, Math.floor(totalPlies / 10)));
  const weightForMove = (i: number): number => {
    const window = whiteWinChances.slice(i, i + windowSize + 1);
    return Math.max(0.5, Math.min(12, stdDev(window)));
  };

  let endgameReached = false;

  for (let i = 0; i < totalPlies; i++) {
    const move = game.moves[i];
    const before = graded[i];
    const after = graded[i + 1];
    const moverSign = move.color === 'w' ? 1 : -1;

    const evalBeforeMoverCp = before.cp * moverSign;
    const evalAfterMoverCp = after.cp * moverSign;
    const winChanceBefore = cpToWinChance(evalBeforeMoverCp);
    const winChanceAfter = cpToWinChance(evalAfterMoverCp);
    const playedUci = `${move.from}${move.to}${move.promotion ?? ''}`;
    // Playing the engine's own top move can never lose win-chance, by definition
    const playedEngineBest =
      !usingFallback && evals[i].bestMoveUci?.toLowerCase() === playedUci.toLowerCase();
    const winChanceLoss = playedEngineBest
      ? 0
      : Math.max(0, Math.round((winChanceBefore - winChanceAfter) * 10) / 10);
    const bestLineSan = uciToSanLine(move.fenBefore, before.pvUci, 5);
    const refutationLineSan = uciToSanLine(move.fenAfter, after.pvUci, 8);
    const bestMoveSan = bestLineSan[0];

    const prevOppWinLoss = i > 0 ? moveAnalyses[game.moves[i - 1].ply]?.winChanceLoss ?? 0 : 0;

    const { classification, badge } = classifyMove(
      move,
      playedUci,
      before.bestMoveUci,
      winChanceLoss,
      evalBeforeMoverCp,
      evalAfterMoverCp,
      before.mate,
      after.mate,
      Boolean(game.metadata.opening),
      prevOppWinLoss,
    );

    const { headline, explanation, shortCaption } = detectMateOrMaterialBlunder(
      move,
      before.cp,
      after.cp,
      before.mate,
      after.mate,
      bestMoveSan,
      bestLineSan,
      refutationLineSan,
      classification,
    );

    const flagged =
      classification === 'blunder' ||
      classification === 'mistake' ||
      classification === 'miss' ||
      classification === 'inaccuracy';
    const insight = flagged
      ? explainFlaggedMove({
          color: move.color,
          san: move.san,
          uci: playedUci,
          from: move.from,
          to: move.to,
          piece: move.piece,
          fenBefore: move.fenBefore,
          fenAfter: move.fenAfter,
          ply: move.ply,
          bestUci: before.bestMoveUci,
          bestSan: bestMoveSan,
          bestLineSan,
          refutationLineSan,
          evalBeforePawns: evalBeforeMoverCp / 100,
          evalAfterPawns: evalAfterMoverCp / 100,
        })
      : {};

    const coachArrows: BoardArrow[] = [];
    if (
      classification === 'blunder' ||
      classification === 'mistake' ||
      classification === 'miss' ||
      classification === 'inaccuracy'
    ) {
      const bestParts = uciMoveParts(before.bestMoveUci);
      if (bestParts && `${bestParts.from}${bestParts.to}` !== `${move.from}${move.to}`) {
        coachArrows.push({ from: bestParts.from, to: bestParts.to, color: 'green' });
      }
      const refParts = uciMoveParts(after.bestMoveUci);
      if (refParts) {
        coachArrows.push({ from: refParts.from, to: refParts.to, color: 'red' });
      }
    } else if (classification === 'brilliant' || classification === 'great') {
      coachArrows.push({ from: move.from, to: move.to, color: 'blue' });
    }

    const isKeyMoment =
      classification === 'blunder' ||
      classification === 'mistake' ||
      classification === 'miss' ||
      classification === 'brilliant' ||
      classification === 'great' ||
      move.isCheckmate;

    if (isKeyMoment) {
      keyMomentPlies.push(move.ply);
    }

    const item: CoachMoveAnalysis = {
      ply: move.ply,
      classification,
      badge,
      evalBeforeCp: before.cp,
      evalAfterCp: after.cp,
      mateBefore: before.mate,
      mateAfter: after.mate,
      winChanceBefore: Math.round(winChanceBefore * 10) / 10,
      winChanceAfter: Math.round(winChanceAfter * 10) / 10,
      winChanceLoss,
      playedSan: move.san,
      playedUci,
      bestMoveUci: before.bestMoveUci,
      bestMoveSan,
      bestLineSan,
      refutationLineSan,
      headline,
      explanation,
      shortCaption,
      missedThreat: insight.missedThreat,
      whyBetter: insight.whyBetter,
      coachArrows,
      isKeyMoment,
    };

    moveAnalyses[move.ply] = item;

    if (!endgameReached && nonPawnMaterial(move) <= 14) endgameReached = true;
    const phase: GamePhase = endgameReached ? 'endgame' : move.ply <= 20 ? 'opening' : 'middlegame';
    const baseAccuracy = moveAccuracyFromLoss(winChanceLoss);
    const scoredMove: ScoredMove = {
      analysis: item,
      accuracy: classification === 'book' ? Math.max(96, baseAccuracy) : baseAccuracy,
      weight: weightForMove(i),
      phase,
    };
    if (move.color === 'w') whiteList.push(scoredMove);
    else blackList.push(scoredMove);
  }

  // Opening / middlegame / endgame accuracy breakdown
  const phases: CoachPhaseSummary[] = [];
  for (const phase of ['opening', 'middlegame', 'endgame'] as GamePhase[]) {
    const w = whiteList.filter((m) => m.phase === phase);
    const b = blackList.filter((m) => m.phase === phase);
    const plies = [...w, ...b].map((m) => m.analysis.ply);
    if (plies.length === 0) continue;
    phases.push({
      phase,
      startPly: Math.min(...plies),
      endPly: Math.max(...plies),
      white: w.length ? blendedAccuracy(w) : null,
      black: b.length ? blendedAccuracy(b) : null,
    });
  }

  return {
    engineName,
    depth,
    analyzedAt: new Date().toISOString(),
    white: buildSideSummary(whiteList),
    black: buildSideSummary(blackList),
    moves: moveAnalyses,
    keyMomentPlies,
    phases,
    isFallback: usingFallback,
  };
}
