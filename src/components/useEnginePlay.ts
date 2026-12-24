import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { BoardCell, BoardGrid, PieceKey } from '../lib/chess/types';
import { getSharedStockfish } from '../lib/coach/stockfishEngine';
import { cpToWinChance } from '../lib/coach/coachAnalyzer';

export type PlayFeedbackKind = 'best' | 'good' | 'ok' | 'bad' | 'info' | 'over';

export interface PlayFeedback {
  kind: PlayFeedbackKind;
  title: string;
  text: string;
}

export interface RetryTarget {
  /** Engine-best move for the start position (UCI) and its SAN */
  bestUci?: string;
  bestSan?: string;
  /** Win chance (0-100) for the side to move if they find the best move */
  bestWinPct?: number;
}

export interface EnginePlayState {
  active: boolean;
  board: BoardGrid;
  turn: 'w' | 'b';
  userColor: 'w' | 'b';
  from?: string;
  to?: string;
  selected: string | null;
  dots: string[];
  thinking: boolean;
  /** White-perspective evaluation of the latest position, if known */
  evalCp: number | null;
  evalMate: number | null;
  feedback: PlayFeedback | null;
  hintUci: string | null;
  over: boolean;
  check: { row: number; col: number } | null;
  moveCount: number;
}

const EMPTY_BOARD: BoardGrid = Array.from({ length: 8 }, () => Array<BoardCell | null>(8).fill(null));

const INACTIVE: EnginePlayState = {
  active: false,
  board: EMPTY_BOARD,
  turn: 'w',
  userColor: 'w',
  selected: null,
  dots: [],
  thinking: false,
  evalCp: null,
  evalMate: null,
  feedback: null,
  hintUci: null,
  over: false,
  check: null,
  moveCount: 0,
};

const ENGINE_DEPTH = 11;
const ENGINE_MS = 800;

function gridFromChess(chess: Chess): BoardGrid {
  return chess.board().map((row) =>
    row.map((cell) =>
      cell
        ? ({
            color: cell.color,
            type: cell.type,
            key: `${cell.color}${cell.type.toUpperCase()}` as PieceKey,
          } as BoardCell)
        : null,
    ),
  );
}

function kingCoord(chess: Chess): { row: number; col: number } | null {
  if (!chess.isCheck()) return null;
  const turn = chess.turn();
  const rows = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = rows[r][c];
      if (cell && cell.type === 'k' && cell.color === turn) return { row: r, col: c };
    }
  }
  return null;
}

function uciParts(uci: string): { from: string; to: string; promotion?: string } {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined };
}

/**
 * Lets the user play moves from any position of the reviewed game; Stockfish answers for the other side,
 * like Chess.com's "Retry" mode. The first move of a retry is graded against the engine's best move.
 */
export function useEnginePlay() {
  const [state, setState] = useState<EnginePlayState>(INACTIVE);
  const chessRef = useRef<Chess | null>(null);
  const stackRef = useRef<{ fen: string; from?: string; to?: string }[]>([]);
  const targetRef = useRef<RetryTarget | undefined>(undefined);
  const tokenRef = useRef(0);
  const firstMoveGradedRef = useRef(false);
  const startFenRef = useRef('');
  const stateRef = useRef<EnginePlayState>(INACTIVE);
  stateRef.current = state;

  const snapshot = useCallback(
    (patch: Partial<EnginePlayState> = {}, last?: { from?: string; to?: string }) => {
      const chess = chessRef.current;
      if (!chess) return;
      setState((prev) => ({
        ...prev,
        active: true,
        board: gridFromChess(chess),
        turn: chess.turn(),
        selected: null,
        dots: [],
        from: last ? last.from : prev.from,
        to: last ? last.to : prev.to,
        check: kingCoord(chess),
        over: chess.isGameOver(),
        moveCount: stackRef.current.length - 1,
        ...patch,
      }));
    },
    [],
  );

  const exit = useCallback(() => {
    tokenRef.current += 1;
    chessRef.current = null;
    stackRef.current = [];
    setState(INACTIVE);
  }, []);

  useEffect(
    () => () => {
      tokenRef.current += 1;
    },
    [],
  );

  const start = useCallback(
    (fen: string, target?: RetryTarget) => {
      tokenRef.current += 1;
      const chess = new Chess(fen);
      chessRef.current = chess;
      stackRef.current = [{ fen }];
      targetRef.current = target;
      firstMoveGradedRef.current = false;
      startFenRef.current = fen;
      snapshot(
        {
          userColor: chess.turn(),
          thinking: false,
          evalCp: null,
          evalMate: null,
          hintUci: target?.bestUci ?? null,
          feedback: {
            kind: 'info',
            title: target?.bestUci ? 'Your turn — find the better move' : 'Your turn',
            text: target?.bestUci
              ? 'Tap a piece, then a square. Stockfish answers for the other side.'
              : 'Play any move. Stockfish answers for the other side.',
          },
        },
        { from: undefined, to: undefined },
      );
    },
    [snapshot],
  );

  const selectSquare = useCallback((sq: string) => {
    const chess = chessRef.current;
    if (!chess) return;
    const piece = chess.get(sq as never);
    if (!piece || piece.color !== chess.turn()) {
      setState((prev) => ({ ...prev, selected: null, dots: [] }));
      return;
    }
    const dots = chess.moves({ square: sq as never, verbose: true }).map((m) => m.to);
    setState((prev) => ({ ...prev, selected: sq, dots }));
  }, []);

  const engineReply = useCallback(
    async (token: number, gradeFirst: boolean, userMoveUci: string, userMoveSan: string) => {
      const chess = chessRef.current;
      if (!chess) return;
      setState((prev) => ({ ...prev, thinking: true }));

      let evalCpSide = 0;
      let mate: number | undefined;
      let replyUci: string | undefined;
      try {
        const res = await getSharedStockfish().evaluateFen(chess.fen(), ENGINE_DEPTH, { moveTimeMs: ENGINE_MS });
        evalCpSide = res.scoreCp;
        mate = res.mateIn;
        replyUci = res.bestMoveUci;
      } catch {
        // engine unavailable: still let the user continue exploring
      }
      if (token !== tokenRef.current || !chessRef.current) return;

      // evaluation is from the engine side's (side to move) perspective; convert to white
      const sideIsWhite = chess.turn() === 'w';
      const whiteCp = sideIsWhite ? evalCpSide : -evalCpSide;
      const whiteMate = mate === undefined ? null : sideIsWhite ? mate : -mate;

      // Grade the first move of a retry
      let feedback: PlayFeedback | null = null;
      const target = targetRef.current;
      if (gradeFirst && target) {
        const userWin = 100 - cpToWinChance(evalCpSide); // user's chances after their move
        const loss = target.bestWinPct !== undefined ? target.bestWinPct - userWin : 0;
        const isBest = !!target.bestUci && userMoveUci.slice(0, 4) === target.bestUci.slice(0, 4);
        if (isBest) {
          feedback = { kind: 'best', title: `${userMoveSan} is the best move!`, text: "That's what Stockfish would play. Keep going — it will answer now." };
        } else if (loss <= 3) {
          feedback = {
            kind: 'good',
            title: `${userMoveSan} is a good move`,
            text: `It keeps your position healthy${target.bestSan ? `, though ${target.bestSan} was the engine's top choice` : ''}.`,
          };
        } else if (loss <= 9) {
          feedback = {
            kind: 'ok',
            title: `${userMoveSan} is playable, not ideal`,
            text: `You give up a little ground${target.bestSan ? ` — ${target.bestSan} was stronger` : ''}. Tap Undo to try again.`,
          };
        } else {
          feedback = {
            kind: 'bad',
            title: `${userMoveSan} isn't it`,
            text: `That still loses ground${target.bestSan ? ` — look for ${target.bestSan}` : ''}. Tap Undo to try another move, or Hint to see the best one.`,
          };
        }
      }

      if (chess.isGameOver()) {
        snapshot({ thinking: false, evalCp: whiteCp, evalMate: whiteMate, feedback: feedback ?? null });
        return;
      }

      // Engine plays the reply
      if (replyUci) {
        try {
          const { from, to, promotion } = uciParts(replyUci);
          const mv = chess.move({ from, to, promotion });
          stackRef.current.push({ fen: chess.fen(), from: mv.from, to: mv.to });
          const over = chess.isGameOver();
          snapshot(
            {
              thinking: false,
              evalCp: whiteCp,
              evalMate: whiteMate,
              hintUci: null,
              feedback: over
                ? {
                    kind: 'over',
                    title: chess.isCheckmate() ? 'Checkmate' : 'Game over',
                    text: chess.isCheckmate() ? `Stockfish plays ${mv.san}# — checkmate.` : 'The game ended in a draw.',
                  }
                : (feedback ?? { kind: 'info', title: `Stockfish plays ${mv.san}`, text: 'Your move.' }),
            },
            { from: mv.from, to: mv.to },
          );
          if (feedback && !over) {
            // keep the grading feedback visible, but note the reply
            setState((prev) => ({
              ...prev,
              feedback: prev.feedback ? { ...prev.feedback, text: `${prev.feedback.text} Stockfish replied ${mv.san}.` } : prev.feedback,
            }));
          }
          return;
        } catch {
          // fall through
        }
      }
      snapshot({ thinking: false, evalCp: whiteCp, evalMate: whiteMate, feedback: feedback ?? null });
    },
    [snapshot],
  );

  const playMove = useCallback(
    (from: string, to: string) => {
      const chess = chessRef.current;
      if (!chess) return;
      let mv;
      try {
        mv = chess.move({ from, to, promotion: 'q' });
      } catch {
        selectSquare(to);
        return;
      }
      stackRef.current.push({ fen: chess.fen(), from: mv.from, to: mv.to });
      const token = ++tokenRef.current;
      const gradeFirst = !firstMoveGradedRef.current;
      firstMoveGradedRef.current = true;
      const uci = `${mv.from}${mv.to}${mv.promotion ?? ''}`;
      snapshot({ hintUci: null, feedback: null }, { from: mv.from, to: mv.to });
      if (chess.isGameOver()) {
        snapshot({
          thinking: false,
          feedback: {
            kind: 'over',
            title: chess.isCheckmate() ? `${mv.san} — checkmate!` : 'Game over',
            text: chess.isCheckmate() ? 'You delivered mate.' : 'The game ended in a draw.',
          },
        });
        return;
      }
      void engineReply(token, gradeFirst, uci, mv.san);
    },
    [engineReply, selectSquare, snapshot],
  );

  const tapSquare = useCallback(
    (sq: string) => {
      const chess = chessRef.current;
      const cur = stateRef.current;
      if (!chess || !cur.active || cur.thinking || chess.isGameOver() || chess.turn() !== cur.userColor) return;
      if (cur.selected && cur.dots.includes(sq)) playMove(cur.selected, sq);
      else selectSquare(sq);
    },
    [playMove, selectSquare],
  );

  const undo = useCallback(() => {
    const chess = chessRef.current;
    const stack = stackRef.current;
    if (!chess || stateRef.current.thinking || stack.length <= 1) return;
    tokenRef.current += 1;
    stack.pop();
    while (stack.length > 1 && new Chess(stack[stack.length - 1].fen).turn() !== stateRef.current.userColor) {
      stack.pop();
    }
    const top = stack[stack.length - 1];
    chess.load(top.fen);
    if (stack.length === 1) firstMoveGradedRef.current = false;
    snapshot(
      {
        thinking: false,
        hintUci: stack.length === 1 ? (targetRef.current?.bestUci ?? null) : null,
        feedback: { kind: 'info', title: 'Your turn', text: 'Try another move.' },
      },
      { from: top.from, to: top.to },
    );
  }, [snapshot]);

  const reset = useCallback(() => {
    if (!startFenRef.current) return;
    start(startFenRef.current, targetRef.current);
  }, [start]);

  const hint = useCallback(async () => {
    const chess = chessRef.current;
    if (!chess || stateRef.current.thinking) return;
    if (stateRef.current.hintUci) return;
    const token = tokenRef.current;
    setState((prev) => ({ ...prev, thinking: true }));
    try {
      const res = await getSharedStockfish().evaluateFen(chess.fen(), ENGINE_DEPTH, { moveTimeMs: ENGINE_MS });
      if (token !== tokenRef.current) return;
      setState((prev) => ({ ...prev, thinking: false, hintUci: res.bestMoveUci ?? null }));
    } catch {
      setState((prev) => ({ ...prev, thinking: false }));
    }
  }, []);

  return { state, start, exit, tapSquare, undo, reset, hint };
}
