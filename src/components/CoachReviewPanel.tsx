import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Film,
  GraduationCap,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  CoachClassification,
  CoachGameReport,
  GamePhase,
  ParsedGame,
} from '../lib/chess/types';
import {
  cpToWinChance,
  type CoachAnalysisProgress,
  type CoachDepthPreset,
} from '../lib/coach/coachAnalyzer';
import {
  CLASSIFICATION_ORDER,
  CLASSIFICATION_STYLE,
} from '../lib/coach/classificationStyle';
import { GameReviewScreen } from './GameReviewScreen';
import { ClassificationBadge } from './ClassificationBadge';

interface CoachReviewPanelProps {
  game: ParsedGame;
  report: CoachGameReport | null;
  isAnalyzing: boolean;
  progress: CoachAnalysisProgress | null;
  error: string | null;
  depthPreset: CoachDepthPreset;
  onChangeDepthPreset: (preset: CoachDepthPreset) => void;
  onRunReview: () => void;
  onCancelReview: () => void;
  activePly: number | null;
  onJumpToPly: (ply: number) => void;
  coachAppliedToReel: boolean;
  onApplyToReel: () => void;
  onClearFromReel: () => void;
  onStartGuidedReview?: () => void;
  compact?: boolean;
}

const PHASE_LABEL: Record<GamePhase, string> = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

/** Colours a 0..100 accuracy the way Chess.com tints its phase chips. */
function accuracyTint(acc: number): { bg: string; fg: string } {
  const cls: CoachClassification =
    acc >= 90 ? 'best' : acc >= 78 ? 'excellent' : acc >= 62 ? 'good' : acc >= 48 ? 'inaccuracy' : 'mistake';
  const s = CLASSIFICATION_STYLE[cls];
  return { bg: s.tint, fg: s.ink };
}

function formatEvalShort(cp: number, mate?: number): string {
  if (mate !== undefined) return `${mate > 0 ? '+' : '-'}M${Math.abs(mate)}`;
  const p = cp / 100;
  if (Math.abs(p) < 0.1) return '0.0';
  return `${p > 0 ? '+' : ''}${p.toFixed(1)}`;
}

/** White's share of the advantage bar, 0..100 (mate = full bar for the side that mates). */
function whiteShare(cp: number, mate?: number): number {
  if (mate !== undefined) return mate > 0 ? 100 : 0;
  return cpToWinChance(cp);
}

const GRAPH_W = 300;
const GRAPH_H = 64;

export const CoachReviewPanel: React.FC<CoachReviewPanelProps> = ({
  game,
  report,
  isAnalyzing,
  progress,
  error,
  depthPreset,
  onChangeDepthPreset,
  onRunReview,
  onCancelReview,
  activePly,
  onJumpToPly,
  coachAppliedToReel,
  onApplyToReel,
  onClearFromReel,
  onStartGuidedReview,
  compact = false,
}) => {
  const currentAnalysis =
    report && activePly ? report.moves[activePly] ?? null : null;
  const currentMove =
    activePly ? game.moves.find((m) => m.ply === activePly) ?? null : null;

  const pct =
    progress && progress.totalPlies > 0
      ? Math.round((progress.completedPlies / progress.totalPlies) * 100)
      : 0;

  const handleStepKeyMoment = (direction: -1 | 1) => {
    if (!report || report.keyMomentPlies.length === 0) return;
    const plies = report.keyMomentPlies;
    const cur = activePly ?? 0;
    if (direction === 1) {
      const next = plies.find((p) => p > cur) ?? plies[0];
      onJumpToPly(next);
    } else {
      const prev = [...plies].reverse().find((p) => p < cur) ?? plies[plies.length - 1];
      onJumpToPly(prev);
    }
  };

  const stepMove = (direction: -1 | 1) => {
    if (game.moves.length === 0) return;
    const curIdx = game.moves.findIndex((m) => m.ply === activePly);
    const nextIdx =
      curIdx < 0
        ? direction === 1
          ? 0
          : game.moves.length - 1
        : Math.max(0, Math.min(game.moves.length - 1, curIdx + direction));
    onJumpToPly(game.moves[nextIdx].ply);
  };

  // Advantage graph: white fills from the bottom up to the win-chance curve (like Chess.com)
  const graphPoints = report
    ? game.moves.map((m, idx) => {
        const analysis = report.moves[m.ply];
        const x = game.moves.length <= 1 ? GRAPH_W / 2 : (idx / (game.moves.length - 1)) * GRAPH_W;
        const share = analysis ? whiteShare(analysis.evalAfterCp, analysis.mateAfter) : 50;
        const y = GRAPH_H - (share / 100) * GRAPH_H;
        return { ply: m.ply, x, y, classification: analysis?.classification };
      })
    : [];

  const areaPath =
    graphPoints.length > 1
      ? `M 0 ${GRAPH_H} ${graphPoints.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')} L ${graphPoints[graphPoints.length - 1].x.toFixed(1)} ${GRAPH_H} Z`
      : '';

  const linePath =
    graphPoints.length > 1
      ? graphPoints
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ')
      : '';

  const [reviewScreenOpen, setReviewScreenOpen] = useState(false);
  const wasAnalyzingRef = useRef(isAnalyzing);
  useEffect(() => {
    // Open the full-screen review automatically when a fresh analysis finishes
    if (wasAnalyzingRef.current && !isAnalyzing && report && !report.isFallback) {
      setReviewScreenOpen(true);
    }
    wasAnalyzingRef.current = isAnalyzing;
  }, [isAnalyzing, report]);

  const opening = game.metadata.opening;
  const eco = game.metadata.eco;

  return (
    <div className={compact ? 'space-y-3' : 'bg-white border border-gray-200 rounded-xl p-5 space-y-4'}>
      {reviewScreenOpen && report && (
        <GameReviewScreen
          game={game}
          report={report}
          onClose={() => setReviewScreenOpen(false)}
          onPlyChange={(p) => {
            if (p > 0) onJumpToPly(p);
          }}
        />
      )}
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#81B64C] text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-gray-900 truncate">Game Review</h2>
            <p className="text-[11px] text-gray-500 truncate">
              {report ? report.engineName : 'Stockfish 19 · Runs offline on your device'}
            </p>
          </div>
        </div>

        {!isAnalyzing && (
          <div className="flex items-center gap-1 p-0.5 bg-gray-100 rounded-lg shrink-0">
            {(['quick', 'balanced', 'deep'] as CoachDepthPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onChangeDepthPreset(p)}
                className={`min-h-[30px] px-2.5 py-1 text-[11px] font-semibold rounded-md capitalize cursor-pointer transition-colors ${
                  depthPreset === p
                    ? 'bg-white text-gray-900 shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Primary Action / Progress */}
      {isAnalyzing ? (
        <div className="rounded-xl border border-[#81B64C]/40 bg-[#EEF6E4] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#3B5A1A]">
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              {progress?.phase === 'loading-engine'
                ? 'Loading Stockfish 19...'
                : progress?.currentMoveLabel || 'Analyzing moves...'}
            </span>
            <span className="font-mono tabular-nums shrink-0">{pct}%</span>
          </div>
          <div className="h-2 rounded-full bg-[#CFE3B5] overflow-hidden">
            <div
              className="h-full bg-[#81B64C] transition-all duration-150"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-[#3B5A1A]">
            <span className="tabular-nums">
              {progress ? `${progress.completedPlies}/${progress.totalPlies} moves` : ''}
            </span>
            <button
              type="button"
              onClick={onCancelReview}
              className="inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer"
            >
              <X className="w-3 h-3" />
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRunReview}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#81B64C] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-[0_3px_0_#5C8A32] hover:bg-[#76A843] active:translate-y-[2px] active:shadow-[0_1px_0_#5C8A32] transition cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            {report ? 'Re-Run Game Review' : 'Start Game Review'}
          </button>

          {report && (
            <button
              type="button"
              onClick={coachAppliedToReel ? onClearFromReel : onApplyToReel}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition cursor-pointer whitespace-nowrap ${
                coachAppliedToReel
                  ? 'bg-gray-100 text-gray-800 border-gray-300 hover:bg-gray-200'
                  : 'bg-gray-900 text-white border-gray-900 hover:bg-gray-800'
              }`}
            >
              {coachAppliedToReel ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5" />
                  Clear from Reel
                </>
              ) : (
                <>
                  <Film className="w-3.5 h-3.5" />
                  Stamp onto Reel
                </>
              )}
            </button>
          )}
          {report && onStartGuidedReview && (
            <button
              type="button"
              onClick={onStartGuidedReview}
              className="w-full min-h-[42px] px-4 rounded-xl bg-[#EEF6E4] border border-[#81B64C]/50 text-[#3B5A1A] text-xs font-bold inline-flex items-center justify-center gap-2 hover:bg-[#E3F0D1] active:scale-[0.99] transition cursor-pointer whitespace-nowrap"
            >
              <GraduationCap className="w-4 h-4" />
              Open Guided Review (Talking Coach)
            </button>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {error}
        </div>
      )}

      {!report && !isAnalyzing && (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {(['brilliant', 'great', 'best', 'inaccuracy', 'mistake', 'miss', 'blunder'] as CoachClassification[]).map(
              (cls) => (
                <span
                  key={cls}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-700"
                >
                  <ClassificationBadge cls={cls} size={16} />
                  {CLASSIFICATION_STYLE[cls].label}
                </span>
              ),
            )}
          </div>
          <p className="text-xs text-gray-600 leading-relaxed">
            Get a Chess.com-style Game Review: accuracy for both sides, estimated game rating, opening /
            middlegame / endgame breakdown, graded moves, best-move arrows and plain-English explanations
            of every mistake. Stamp the highlights straight into your exported video reel.
          </p>
        </div>
      )}

      {report && !isAnalyzing && (
        <button
          type="button"
          onClick={() => setReviewScreenOpen(true)}
          className="w-full min-h-[52px] rounded-xl bg-[#262421] text-white text-base font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_3px_0_#000] active:translate-y-[2px] active:shadow-[0_1px_0_#000] transition cursor-pointer"
        >
          <GraduationCap className="w-5 h-5 text-[#81B64C]" />
          Open Game Review
        </button>
      )}

      {/* Report Contents */}
      {report && (
        <div className="space-y-3">
          {report.isFallback && (
            <div
              role="status"
              className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 leading-relaxed"
            >
              Stockfish couldn't start on this device, so this review used a basic material count
              instead. It can miss tactics — treat the grades, accuracy and ratings as rough. Try
              again after reloading the app.
            </div>
          )}

          {/* Summary card */}
          <div className="rounded-xl border border-gray-200 overflow-hidden">
            {(opening || eco) && (
              <div className="px-3 py-2 bg-[#F6EFE7] border-b border-[#E7D9C6] text-[11px] font-semibold text-[#5E4630] truncate">
                {eco ? `${eco} · ` : ''}
                {opening ?? 'Unknown opening'}
              </div>
            )}

            <div className="grid grid-cols-2 gap-px bg-gray-200">
              {([
                {
                  key: 'white',
                  name: game.metadata.white,
                  rating: game.metadata.whiteElo,
                  side: report.white,
                  boxBg: 'bg-white',
                  boxFg: 'text-gray-900',
                  dot: 'bg-white border border-gray-400',
                },
                {
                  key: 'black',
                  name: game.metadata.black,
                  rating: game.metadata.blackElo,
                  side: report.black,
                  boxBg: 'bg-[#262522]',
                  boxFg: 'text-white',
                  dot: 'bg-[#262522]',
                },
              ] as const).map((entry) => (
                <div key={entry.key} className="bg-gray-50 p-2.5 space-y-2 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-3 h-3 rounded-xs shrink-0 ${entry.dot}`} />
                    <span className="text-[12px] font-bold text-gray-800 truncate">{entry.name}</span>
                    {entry.rating && (
                      <span className="text-[10px] text-gray-500 shrink-0">({entry.rating})</span>
                    )}
                  </div>
                  <div className={`rounded-lg border border-gray-300 px-2 py-2 text-center ${entry.boxBg}`}>
                    <div className={`text-2xl font-extrabold font-mono tabular-nums leading-none ${entry.boxFg}`}>
                      {entry.side.accuracy.toFixed(1)}
                    </div>
                    <div
                      className={`mt-1 text-[10px] font-semibold uppercase tracking-wide ${
                        entry.key === 'black' ? 'text-gray-300' : 'text-gray-500'
                      }`}
                    >
                      Accuracy
                    </div>
                  </div>
                  <div
                    className="flex items-center justify-between text-[11px]"
                    title="Rough, for-fun estimate derived from this game's accuracy — not a real rating."
                  >
                    <span className="font-semibold text-gray-500">Game rating</span>
                    <span className="font-mono tabular-nums font-bold text-gray-900">
                      ~{entry.side.estimatedElo}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Classification table */}
            <div className="divide-y divide-gray-100 bg-white">
              {CLASSIFICATION_ORDER.map((cls) => {
                const style = CLASSIFICATION_STYLE[cls];
                const wCount = report.white.counts[cls];
                const bCount = report.black.counts[cls];
                const dim = wCount === 0 && bCount === 0;
                return (
                  <div
                    key={cls}
                    className={`grid grid-cols-[1fr_52px_52px] items-center px-3 py-1.5 text-xs ${
                      dim ? 'opacity-45' : ''
                    }`}
                  >
                    <span className="inline-flex items-center gap-2 font-semibold" style={{ color: style.ink }}>
                      <ClassificationBadge cls={cls} size={18} />
                      {style.label}
                    </span>
                    <span
                      className="text-center font-mono tabular-nums font-bold"
                      style={{ color: wCount > 0 ? style.ink : '#9CA3AF' }}
                    >
                      {wCount}
                    </span>
                    <span
                      className="text-center font-mono tabular-nums font-bold"
                      style={{ color: bCount > 0 ? style.ink : '#9CA3AF' }}
                    >
                      {bCount}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Game phases */}
          {report.phases && report.phases.length > 0 && (
            <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
              <div className="grid grid-cols-[1fr_64px_64px] px-3 py-1.5 bg-gray-50 text-[10px] font-semibold text-gray-500 uppercase tracking-wide border-b border-gray-200">
                <span>Game phases</span>
                <span className="text-center">White</span>
                <span className="text-center">Black</span>
              </div>
              <div className="divide-y divide-gray-100">
                {report.phases.map((ph) => (
                  <div
                    key={ph.phase}
                    className="grid grid-cols-[1fr_64px_64px] items-center px-3 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onJumpToPly(ph.startPly)}
                      className="text-left font-semibold text-gray-800 hover:underline cursor-pointer"
                    >
                      {PHASE_LABEL[ph.phase]}
                    </button>
                    {([ph.white, ph.black] as const).map((acc, i) => {
                      if (acc === null) {
                        return (
                          <span key={i} className="text-center text-gray-300">
                            —
                          </span>
                        );
                      }
                      const tint = accuracyTint(acc);
                      return (
                        <span
                          key={i}
                          className="mx-auto min-w-[48px] text-center rounded-md px-1.5 py-0.5 font-mono tabular-nums font-bold"
                          style={{ background: tint.bg, color: tint.fg }}
                        >
                          {acc.toFixed(0)}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Interactive Advantage Graph */}
          {graphPoints.length > 1 && (
            <div className="rounded-xl border border-gray-200 bg-[#262522] p-2.5 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-medium text-gray-300 px-0.5">
                <span>Advantage Timeline (tap to jump)</span>
                {currentAnalysis && (
                  <span className="font-mono text-white tabular-nums">
                    {formatEvalShort(currentAnalysis.evalAfterCp, currentAnalysis.mateAfter)}
                  </span>
                )}
              </div>
              <svg
                viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
                className="w-full h-16 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#81B64C] rounded"
                role="slider"
                tabIndex={0}
                aria-label="Advantage timeline. Use left and right arrow keys to move between moves."
                aria-valuemin={1}
                aria-valuemax={game.moves.length}
                aria-valuenow={activePly ?? 0}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                  e.preventDefault();
                  stepMove(e.key === 'ArrowRight' ? 1 : -1);
                }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  const idx = Math.round(ratio * (game.moves.length - 1));
                  const target = game.moves[idx];
                  if (target) onJumpToPly(target.ply);
                }}
              >
                <path d={areaPath} fill="#F5F4F0" />
                <path d={linePath} fill="none" stroke="#FFFFFF" strokeWidth="1.2" opacity="0.85" />
                <line
                  x1="0"
                  y1={GRAPH_H / 2}
                  x2={GRAPH_W}
                  y2={GRAPH_H / 2}
                  stroke="#81B64C"
                  strokeOpacity="0.55"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                {activePly !== null &&
                  graphPoints
                    .filter((pt) => pt.ply === activePly)
                    .map((pt) => (
                      <line
                        key="cursor"
                        x1={pt.x}
                        y1={0}
                        x2={pt.x}
                        y2={GRAPH_H}
                        stroke="#81B64C"
                        strokeWidth="1.2"
                      />
                    ))}
                {graphPoints.map((pt) => {
                  const cls = pt.classification;
                  const notable =
                    cls === 'blunder' ||
                    cls === 'mistake' ||
                    cls === 'miss' ||
                    cls === 'brilliant';
                  if (!notable && pt.ply !== activePly) return null;
                  const color = cls ? CLASSIFICATION_STYLE[cls].color : '#81B64C';
                  return (
                    <circle
                      key={pt.ply}
                      cx={pt.x}
                      cy={pt.y}
                      r={pt.ply === activePly ? 4.4 : 2.8}
                      fill={color}
                      stroke="#262522"
                      strokeWidth="1.2"
                    />
                  );
                })}
              </svg>
            </div>
          )}

          {/* Active Move Coach Card */}
          <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-2.5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Coach Feedback
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => stepMove(-1)}
                  aria-label="Previous move"
                  className="p-1.5 rounded-md bg-gray-100 text-gray-700 hover:bg-gray-200 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => stepMove(1)}
                  aria-label="Next move"
                  className="p-1.5 rounded-md bg-gray-100 text-gray-700 hover:bg-gray-200 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                {report.keyMomentPlies.length > 0 && (
                  <>
                    <span className="w-px h-5 bg-gray-200 mx-0.5" />
                    <button
                      type="button"
                      onClick={() => handleStepKeyMoment(-1)}
                      aria-label="Previous key moment"
                      className="p-1.5 rounded-md bg-gray-100 text-gray-700 hover:bg-gray-200 cursor-pointer"
                    >
                      <ChevronsLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepKeyMoment(1)}
                      aria-label="Next key moment"
                      className="px-2 py-1.5 rounded-md bg-gray-100 text-[11px] font-semibold text-gray-800 hover:bg-gray-200 inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      Key move
                      <ChevronsRight className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {currentAnalysis && currentMove ? (
              (() => {
                const style = CLASSIFICATION_STYLE[currentAnalysis.classification];
                const showBest =
                  currentAnalysis.bestMoveSan &&
                  currentAnalysis.bestMoveSan !== currentAnalysis.playedSan;
                return (
                  <div className="space-y-2">
                    <div
                      className="rounded-lg px-3 py-2.5 flex items-start gap-3"
                      style={{ background: style.tint, border: `1px solid ${style.color}55` }}
                    >
                      <ClassificationBadge
                        cls={currentAnalysis.classification}
                        size={30}
                        className="shrink-0 mt-0.5"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[13px] font-extrabold leading-snug" style={{ color: style.ink }}>
                            <span className="font-mono font-semibold opacity-70">
                              {currentMove.moveNumber}
                              {currentMove.color === 'w' ? '.' : '...'}{' '}
                            </span>
                            {currentAnalysis.headline}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums font-bold text-gray-800 shrink-0 rounded bg-white/80 px-1.5 py-0.5">
                            {formatEvalShort(currentAnalysis.evalAfterCp, currentAnalysis.mateAfter)}
                          </span>
                        </div>
                        <p className="text-xs text-gray-800 leading-relaxed">
                          {currentAnalysis.explanation}
                        </p>
                      </div>
                    </div>

                    {showBest && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] bg-[#EEF6E4] rounded-lg px-2.5 py-1.5 border border-[#81B64C]/40">
                        <ClassificationBadge cls="best" size={16} />
                        <span className="font-semibold text-[#3B5A1A]">Best was</span>
                        <span className="font-mono font-bold text-[#3B5A1A]">
                          {currentAnalysis.bestLineSan.slice(0, 4).join(' ')}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()
            ) : (
              <p className="text-xs text-gray-500">
                Scrub the board, tap the timeline, or hit Key move to hear why a move worked or failed.
              </p>
            )}
          </div>

          {/* Key Moments Jump Strip */}
          {report.keyMomentPlies.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-gray-600">
                Key Moments ({report.keyMomentPlies.length})
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto pr-1">
                {report.keyMomentPlies.map((ply) => {
                  const move = game.moves.find((m) => m.ply === ply);
                  const a = report.moves[ply];
                  if (!move || !a) return null;
                  const style = CLASSIFICATION_STYLE[a.classification];
                  const isActive = activePly === ply;
                  return (
                    <button
                      key={ply}
                      type="button"
                      onClick={() => onJumpToPly(ply)}
                      style={
                        isActive
                          ? undefined
                          : { background: style.tint, borderColor: `${style.color}88`, color: style.ink }
                      }
                      className={`min-h-[32px] pl-1.5 pr-2.5 py-1 rounded-lg border text-[11px] font-mono font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                        isActive
                          ? 'ring-2 ring-[#81B64C] border-[#81B64C] bg-white text-gray-900'
                          : 'hover:brightness-95'
                      }`}
                    >
                      <ClassificationBadge cls={a.classification} size={16} />
                      <span>
                        {move.moveNumber}
                        {move.color === 'w' ? '.' : '..'}
                        {move.san}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
