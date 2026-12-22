import { computeMaterialState } from '../chess/eval';
import type {
  BoardGrid,
  ClockPreset,
  MaterialState,
  ParsedGame,
  ParsedMove,
  ReelSettings,
} from '../chess/types';

export interface TimelineSegment {
  type: 'intro' | 'initial-pause' | 'move' | 'outro';
  startMs: number;
  endMs: number;
  moveIndex?: number; // 0-based index into timeline.activeMoves
  ply?: number; // 1-based ply in ParsedGame
  animDurationMs?: number;
}

export interface SoundCue {
  timeMs: number;
  kind: 'move' | 'capture' | 'check' | 'checkmate' | 'castle';
}

export interface ClockSnapshot {
  white?: string;
  black?: string;
}

export interface Timeline {
  segments: TimelineSegment[];
  soundCues: SoundCue[];
  totalDurationMs: number;
  activeMoves: ParsedMove[];
  moveStartTimesMs: number[];
  moveClocks: ClockSnapshot[];
  initialClock: ClockSnapshot;
  initialClipBoard: BoardGrid;
  initialClipMaterial: MaterialState;
  initialClipEvalCp: number;
}

export interface FrameState {
  phase: 'intro' | 'board' | 'outro';
  introProgress: number; // 0..1
  outroProgress: number; // 0..1
  activeMoveIndex: number; // -1 before first move
  activeMove: ParsedMove | null;
  moveAnimProgress: number; // 0..1 (1 = settled)
  justLandedProgress: number; // 0..1 during hold right after landing
  progressRatio: number; // 0..1 overall timeline progress
  timeMs: number;
}

/**
 * Decisive, crisp chess-piece glide curve: smooth quick motion across the board
 * with a clean snap onto the destination square (no slow tail dragging).
 */
export function easeInOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 2.0);
}

function formatClockSec(sec: number): string {
  const clamped = Math.max(0, Math.round(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function getPresetTimeControl(preset: ClockPreset): { baseSec: number; incSec: number } | null {
  switch (preset) {
    case 'bullet-1':
      return { baseSec: 60, incSec: 0 };
    case 'blitz-3':
      return { baseSec: 180, incSec: 2 };
    case 'blitz-5':
      return { baseSec: 300, incSec: 0 };
    case 'rapid-10':
      return { baseSec: 600, incSec: 0 };
    default:
      return null;
  }
}

/**
 * Slices the game to [clipStartPly, clipEndPly] and optionally focuses on exciting moments.
 */
export function selectTimelineMoves(game: ParsedGame, settings: ReelSettings): ParsedMove[] {
  const total = game.moves.length;
  const start = Math.max(1, Math.min(total, settings.clipStartPly || 1));
  const end = Math.max(start, Math.min(total, settings.clipEndPly || total));

  const trimmed = game.moves.slice(start - 1, end);

  if (!settings.highlightMode || trimmed.length <= 14) {
    return trimmed;
  }

  const keepIndices = new Set<number>();
  for (let i = 0; i < Math.min(3, trimmed.length); i++) {
    keepIndices.add(i);
  }
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i].isExciting) {
      if (i > 0) keepIndices.add(i - 1);
      keepIndices.add(i);
    }
  }
  keepIndices.add(Math.max(0, trimmed.length - 2));
  keepIndices.add(trimmed.length - 1);

  return trimmed.filter((_, idx) => keepIndices.has(idx));
}

function isKeyDramaticMove(move: ParsedMove): boolean {
  return Boolean(
    move.isCheckmate ||
      move.isCheck ||
      move.promotion ||
      move.badge === '!!' ||
      move.badge === '!' ||
      move.badge === '?' ||
      move.badge === '??' ||
      (move.comment && move.comment.trim().length > 0),
  );
}

/**
 * Builds a deterministic millisecond timeline for preview scrubbing, audio synthesis, and 30fps export.
 */
export function buildTimeline(game: ParsedGame, settings: ReelSettings): Timeline {
  const segments: TimelineSegment[] = [];
  const soundCues: SoundCue[] = [];
  const moveStartTimesMs: number[] = [];
  const moveClocks: ClockSnapshot[] = [];

  const activeMoves = selectTimelineMoves(game, settings);
  const firstMove = activeMoves[0];
  const initialClipBoard = firstMove ? firstMove.boardBefore : game.initialBoard;
  const initialClipMaterial = firstMove
    ? computeMaterialState(firstMove.boardBefore)
    : game.initialMaterial;
  const initialClipEvalCp = firstMove ? firstMove.evalBeforeCp : game.initialEvalCp;

  const speed = settings.speed || 1;
  // Crisp physical piece flick (~105ms at 1x, 75ms at 2x, 160ms at 0.5x, longer below that) so pieces never drag
  // Below 0.5x the piece glide stretches too (up to ~520ms) so very slow reels still look smooth, not jerky.
  const moveAnimMs =
    speed < 0.5
      ? Math.round(Math.min(520, 160 * Math.pow(0.5 / speed, 0.6)))
      : Math.max(75, Math.min(160, Math.round(105 / Math.pow(speed, 0.35))));
  const normalHoldMs = Math.round(420 / speed);

  const dramaticFactor =
    settings.dramaticHold === 'off'
      ? 1.0
      : settings.dramaticHold === 'dramatic'
        ? 2.35
        : 1.65;

  const dramaticHoldMs = Math.round((420 * dramaticFactor) / speed);
  const captionExtraMs = settings.dramaticHold === 'off' ? 0 : Math.round(380 / speed);
  // Capped so ultra-slow reels don't end with a 20+ second frozen final position
  const finalHoldMs = Math.min(5000, Math.round((settings.dramaticHold === 'dramatic' ? 1650 : 1200) / speed));

  // Determine simulated or PGN clocks
  const simConfig = getPresetTimeControl(settings.clockPreset);
  let simWhiteSec = simConfig ? simConfig.baseSec : 0;
  let simBlackSec = simConfig ? simConfig.baseSec : 0;
  const initialClock: ClockSnapshot = simConfig
    ? { white: formatClockSec(simWhiteSec), black: formatClockSec(simBlackSec) }
    : {};

  let cursor = 0;

  if (settings.showIntroCard) {
    const introDur = Math.round(1800 / Math.max(0.75, Math.min(1.6, speed)));
    segments.push({ type: 'intro', startMs: cursor, endMs: cursor + introDur });
    cursor += introDur;
  }

  const initialPauseDur = Math.round(360 / Math.max(0.75, Math.min(1.6, speed)));
  segments.push({ type: 'initial-pause', startMs: cursor, endMs: cursor + initialPauseDur });
  cursor += initialPauseDur;

  activeMoves.forEach((move, idx) => {
    const isLast = idx === activeMoves.length - 1;
    let holdMs = normalHoldMs;
    if (isLast) {
      holdMs = finalHoldMs;
    } else if (isKeyDramaticMove(move)) {
      holdMs = dramaticHoldMs + (move.comment ? captionExtraMs : 0);
    }

    const totalMoveDur = moveAnimMs + holdMs;

    moveStartTimesMs.push(cursor);
    segments.push({
      type: 'move',
      startMs: cursor,
      endMs: cursor + totalMoveDur,
      moveIndex: idx,
      ply: move.ply,
      animDurationMs: moveAnimMs,
    });

    if (simConfig) {
      // Deterministic realistic think-time simulation based on move phase & tactical complexity
      const baseSpend = Math.max(1, Math.round(simConfig.baseSec / 75));
      const complexity =
        (move.moveNumber > 8 ? baseSpend : 1) +
        (move.isCapture ? 2 : 0) +
        (move.isCheck ? 2 : 0) +
        ((move.ply * 7) % 3);
      if (move.color === 'w') {
        simWhiteSec = Math.max(1, simWhiteSec - complexity + simConfig.incSec);
      } else {
        simBlackSec = Math.max(1, simBlackSec - complexity + simConfig.incSec);
      }
      moveClocks.push({
        white: formatClockSec(simWhiteSec),
        black: formatClockSec(simBlackSec),
      });
    } else {
      moveClocks.push({
        white: move.whiteClock,
        black: move.blackClock,
      });
    }

    // Fire sound strictly AFTER the piece completes its landing on the destination square
    const soundTime = cursor + moveAnimMs + 8;
    const kind: SoundCue['kind'] = move.isCheckmate
      ? 'checkmate'
      : move.isCheck
        ? 'check'
        : move.isCapture
          ? 'capture'
          : move.isCastle
            ? 'castle'
            : 'move';
    soundCues.push({ timeMs: soundTime, kind });

    cursor += totalMoveDur;
  });

  if (settings.showOutroCard) {
    const outroDur = Math.round(2000 / Math.max(0.75, Math.min(1.6, speed)));
    segments.push({ type: 'outro', startMs: cursor, endMs: cursor + outroDur });
    cursor += outroDur;
  }

  return {
    segments,
    soundCues,
    totalDurationMs: Math.max(cursor, 500),
    activeMoves,
    moveStartTimesMs,
    moveClocks,
    initialClock,
    initialClipBoard,
    initialClipMaterial,
    initialClipEvalCp,
  };
}

/**
 * Deterministically resolves the exact frame state at any timestamp `timeMs`.
 */
export function getFrameStateAtTime(timeline: Timeline, timeMs: number): FrameState {
  const t = Math.max(0, Math.min(timeline.totalDurationMs, timeMs));
  const progressRatio = timeline.totalDurationMs > 0 ? t / timeline.totalDurationMs : 0;

  for (const seg of timeline.segments) {
    if (t >= seg.startMs && (t < seg.endMs || seg === timeline.segments[timeline.segments.length - 1])) {
      const segDur = Math.max(1, seg.endMs - seg.startMs);
      const localT = t - seg.startMs;

      if (seg.type === 'intro') {
        return {
          phase: 'intro',
          introProgress: Math.min(1, localT / segDur),
          outroProgress: 0,
          activeMoveIndex: -1,
          activeMove: null,
          moveAnimProgress: 1,
          justLandedProgress: 1,
          progressRatio,
          timeMs: t,
        };
      }

      if (seg.type === 'initial-pause') {
        return {
          phase: 'board',
          introProgress: 1,
          outroProgress: 0,
          activeMoveIndex: -1,
          activeMove: null,
          moveAnimProgress: 1,
          justLandedProgress: 1,
          progressRatio,
          timeMs: t,
        };
      }

      if (seg.type === 'move' && seg.moveIndex !== undefined) {
        const animDur = seg.animDurationMs ?? 180;
        const moveAnimProgress = Math.min(1, localT / Math.max(1, animDur));
        const holdDur = Math.max(1, segDur - animDur);
        const justLandedProgress =
          localT >= animDur ? Math.min(1, (localT - animDur) / holdDur) : 0;

        return {
          phase: 'board',
          introProgress: 1,
          outroProgress: 0,
          activeMoveIndex: seg.moveIndex,
          activeMove: timeline.activeMoves[seg.moveIndex] ?? null,
          moveAnimProgress,
          justLandedProgress,
          progressRatio,
          timeMs: t,
        };
      }

      if (seg.type === 'outro') {
        const lastIdx = timeline.activeMoves.length - 1;
        return {
          phase: 'outro',
          introProgress: 1,
          outroProgress: Math.min(1, localT / segDur),
          activeMoveIndex: lastIdx,
          activeMove: lastIdx >= 0 ? timeline.activeMoves[lastIdx] : null,
          moveAnimProgress: 1,
          justLandedProgress: 1,
          progressRatio,
          timeMs: t,
        };
      }
    }
  }

  const lastIdx = timeline.activeMoves.length - 1;
  return {
    phase: 'board',
    introProgress: 1,
    outroProgress: 0,
    activeMoveIndex: lastIdx,
    activeMove: lastIdx >= 0 ? timeline.activeMoves[lastIdx] : null,
    moveAnimProgress: 1,
    justLandedProgress: 1,
    progressRatio: 1,
    timeMs: t,
  };
}
