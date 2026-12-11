import type { BoardGrid, MaterialState, PieceType } from './types';

const PIECE_CP: Record<PieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 0,
};

const MATERIAL_PTS: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const START_COUNTS: Record<Exclude<PieceType, 'k'>, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const PIECE_ORDER: Array<Exclude<PieceType, 'k'>> = ['q', 'r', 'b', 'n', 'p'];

// Simplified positional piece-square bonuses (White perspective, row 0 = rank 8)
const CENTER_BONUS = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [5, 10, 10, 10, 10, 10, 10, 5],
  [4, 8, 14, 18, 18, 14, 8, 4],
  [2, 6, 14, 24, 24, 14, 6, 2],
  [2, 6, 14, 24, 24, 14, 6, 2],
  [2, 6, 12, 16, 16, 12, 6, 2],
  [2, 4, 4, 0, 0, 4, 4, 2],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

/**
 * Computes captured pieces and net material advantage from any board position.
 */
export function computeMaterialState(board: BoardGrid): MaterialState {
  const onBoardW: Record<PieceType, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
  const onBoardB: Record<PieceType, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };

  let ptsW = 0;
  let ptsB = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (!cell) continue;
      if (cell.color === 'w') {
        onBoardW[cell.type]++;
        ptsW += MATERIAL_PTS[cell.type];
      } else {
        onBoardB[cell.type]++;
        ptsB += MATERIAL_PTS[cell.type];
      }
    }
  }

  const capturedByWhite: PieceType[] = [];
  const capturedByBlack: PieceType[] = [];

  for (const pt of PIECE_ORDER) {
    const missingB = Math.max(0, START_COUNTS[pt] - onBoardB[pt]);
    for (let i = 0; i < missingB; i++) capturedByWhite.push(pt);

    const missingW = Math.max(0, START_COUNTS[pt] - onBoardW[pt]);
    for (let i = 0; i < missingW; i++) capturedByBlack.push(pt);
  }

  return {
    capturedByWhite,
    capturedByBlack,
    advantageWhite: ptsW - ptsB,
  };
}

/**
 * Fast deterministic centipawn evaluation (White perspective) for the eval bar.
 */
export function evaluateBoardCp(board: BoardGrid): number {
  let score = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (!cell) continue;
      const base = PIECE_CP[cell.type];
      const posRow = cell.color === 'w' ? r : 7 - r;
      let bonus = 0;
      if (cell.type === 'p' || cell.type === 'n' || cell.type === 'b') {
        bonus = CENTER_BONUS[posRow][c];
      } else if (cell.type === 'q') {
        bonus = Math.round(CENTER_BONUS[posRow][c] * 0.4);
      }
      // Pawn advancement bonus
      if (cell.type === 'p') {
        bonus += (6 - posRow) * 6;
      }

      if (cell.color === 'w') {
        score += base + bonus;
      } else {
        score -= base + bonus;
      }
    }
  }

  return score;
}

/**
 * Maps centipawn score to a smooth 0..1 White bar height ratio (0.5 = equal).
 */
export function cpToEvalRatio(cp: number, mateIn?: number): number {
  if (mateIn !== undefined) {
    return mateIn > 0 ? 1 : 0;
  }
  // Classic Lichess-style sigmoid win-chance curve
  const clamped = Math.max(-1500, Math.min(1500, cp));
  const winProb = 1 / (1 + Math.exp(-0.00368 * clamped));
  return Math.max(0.04, Math.min(0.96, winProb));
}

export function formatEvalLabel(cp: number, mateIn?: number): string {
  if (mateIn !== undefined) {
    return `M${Math.abs(mateIn)}`;
  }
  const pawns = cp / 100;
  if (Math.abs(pawns) < 0.15) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}
