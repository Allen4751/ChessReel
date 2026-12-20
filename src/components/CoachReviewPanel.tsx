import React from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Film,
  GraduationCap,
  Loader2,
  RotateCcw,
  Sparkles,
  Star,
  ThumbsUp,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CoachClassification,
  CoachGameReport,
  ParsedGame,
} from '../lib/chess/types';
import type {
  CoachAnalysisProgress,
  CoachDepthPreset,
} from '../lib/coach/coachAnalyzer';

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

const CLASS_META: Record<
  CoachClassification,
  {
    label: string;
    symbol: string;
    bg: string;
    text: string;
    border: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    bg: 'bg-cyan-50',
    text: 'text-cyan-800',
    border: 'border-cyan-300',
    icon: Sparkles,
  },
  great: {
    label: 'Great',
    symbol: '!',
    bg: 'bg-blue-50',
    text: 'text-blue-800',
    border: 'border-blue-300',
    icon: Award,
  },
  best: {
    label: 'Best',
    symbol: '★',
    bg: 'bg-emerald-50',
    text: 'text-emerald-800',
    border: 'border-emerald-300',
    icon: Star,
  },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    bg: 'bg-emerald-50/70',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
    icon: ThumbsUp,
  },
  good: {
    label: 'Good',
    symbol: '○',
    bg: 'bg-gray-50',
    text: 'text-gray-700',
    border: 'border-gray-200',
    icon: CheckCircle2,
  },
  book: {
    label: 'Book',
    symbol: 'B',
    bg: 'bg-amber-50/70',
    text: 'text-amber-800',
    border: 'border-amber-200',
    icon: BookOpen,
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    bg: 'bg-amber-50',
    text: 'text-amber-900',
    border: 'border-amber-300',
    icon: AlertTriangle,
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    bg: 'bg-orange-50',
    text: 'text-orange-900',
    border: 'border-orange-300',
    icon: AlertTriangle,
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    bg: 'bg-red-50',
    text: 'text-red-900',
    border: 'border-red-300',
    icon: XCircle,
  },
};

const TALLY_ORDER: CoachClassification[] = [
  'brilliant',
  'great',
  'best',
  'inaccuracy',
  'mistake',
  'blunder',
];

function evalToGraphY(cp: number, mate?: number): number {
  if (mate !== undefined) {
    return mate > 0 ? 4 : 56;
  }
  const clamped = Math.max(-900, Math.min(900, cp));
  const norm = clamped / 900; // -1..1
  return 30 - norm * 25;
}

function formatEvalShort(cp: number, mate?: number): string {
  if (mate !== undefined) return `${mate > 0 ? '+' : '-'}M${Math.abs(mate)}`;
  const p = cp / 100;
  if (Math.abs(p) < 0.1) return '0.0';
  return `${p > 0 ? '+' : ''}${p.toFixed(1)}`;
}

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

  // Build SVG points for the interactive eval graph
  const graphPoints = report
    ? game.moves.map((m, idx) => {
        const analysis = report.moves[m.ply];
        const x =
          game.moves.length <= 1
            ? 50
            : (idx / (game.moves.length - 1)) * 300;
        const y = analysis
          ? evalToGraphY(analysis.evalAfterCp, analysis.mateAfter)
          : 30;
        return { ply: m.ply, x, y, classification: analysis?.classification };
      })
    : [];

  const areaPath =
    graphPoints.length > 1
      ? `M 0 30 ${graphPoints.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')} L ${graphPoints[graphPoints.length - 1].x.toFixed(1)} 30 Z`
      : '';

  const linePath =
    graphPoints.length > 1
      ? graphPoints
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ')
      : '';

  return (
    <div className={compact ? 'space-y-3' : 'bg-white border border-gray-200 rounded-xl p-5 space-y-4'}>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
            <GraduationCap className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-gray-900 truncate">
              Coach Game Review
            </h2>
            <p className="text-[11px] text-gray-500 truncate">
              {report
                ? report.engineName
                : 'Stockfish 19 · Runs offline on your device'}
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
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-900">
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              {progress?.phase === 'loading-engine'
                ? 'Loading Stockfish 19...'
                : progress?.currentMoveLabel || 'Analyzing moves...'}
            </span>
            <span className="font-mono tabular-nums shrink-0">{pct}%</span>
          </div>
          <div className="h-2 rounded-full bg-emerald-200 overflow-hidden">
            <div
              className="h-full bg-emerald-700 transition-all duration-150"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-emerald-800">
            <span className="tabular-nums">
              {progress ? `${progress.completedPlies}/${progress.totalPlies} moves` : ''}
            </span>
            <button
              type="button"
              onClick={onCancelReview}
              className="inline-flex items-center gap-1 font-semibold text-emerald-900 hover:underline cursor-pointer"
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
            className="flex-1 min-h-[42px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-emerald-800 active:scale-[0.99] transition cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4" />
            {report ? 'Re-Run Coach Review' : 'Analyze Game with Coach'}
          </button>

          {report && (
            <button
              type="button"
              onClick={coachAppliedToReel ? onClearFromReel : onApplyToReel}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 border transition cursor-pointer whitespace-nowrap ${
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
              className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold inline-flex items-center justify-center gap-2 hover:bg-emerald-100 active:scale-[0.99] transition cursor-pointer whitespace-nowrap"
            >
              <GraduationCap className="w-4 h-4 text-emerald-700" />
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
        <p className="text-xs text-gray-500 leading-relaxed">
          Get Chess.com-style move grades (<span className="font-mono font-semibold text-cyan-700">!!</span>{' '}
          <span className="font-mono font-semibold text-blue-700">!</span>{' '}
          <span className="font-mono font-semibold text-amber-700">?!</span>{' '}
          <span className="font-mono font-semibold text-orange-700">?</span>{' '}
          <span className="font-mono font-semibold text-red-700">??</span>), accuracy scores, best-move arrows, and plain-English explanations of why mistakes happened. You can stamp them straight into your exported video reel.
        </p>
      )}

      {/* Report Contents */}
      {report && (
        <div className="space-y-3">
          {/* Accuracy Summary */}
          <div className="grid grid-cols-2 gap-2.5">
            {([
              { key: 'white', label: game.metadata.white, side: report.white, dot: 'bg-white border border-gray-400' },
              { key: 'black', label: game.metadata.black, side: report.black, dot: 'bg-gray-900' },
            ] as const).map((entry) => (
              <div
                key={entry.key}
                className="rounded-xl border border-gray-200 bg-gray-50 p-2.5 space-y-1.5"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`w-2.5 h-2.5 rounded-xs shrink-0 ${entry.dot}`} />
                  <span className="text-[11px] font-semibold text-gray-700 truncate">
                    {entry.label}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xl font-extrabold font-mono tabular-nums text-gray-900">
                    {entry.side.accuracy.toFixed(1)}%
                  </span>
                  <span
                    className="text-[10px] font-semibold text-gray-500 whitespace-nowrap"
                    title="Rough, for-fun estimate derived from this game's accuracy — not a real rating."
                  >
                    Est. ~{entry.side.estimatedElo} Elo
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-gray-200 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 rounded-full"
                    style={{ width: `${Math.min(100, entry.side.accuracy)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Classification Tally */}
          <div className="rounded-xl border border-gray-200 overflow-hidden">
            <div className="grid grid-cols-[1fr_44px_44px] bg-gray-50 px-3 py-1.5 text-[10px] font-semibold text-gray-500 uppercase tracking-wide border-b border-gray-200">
              <span>Move Type</span>
              <span className="text-center">W</span>
              <span className="text-center">B</span>
            </div>
            <div className="divide-y divide-gray-100">
              {TALLY_ORDER.map((cls) => {
                const meta = CLASS_META[cls];
                const wCount = report.white.counts[cls];
                const bCount = report.black.counts[cls];
                if (wCount === 0 && bCount === 0 && (cls === 'brilliant' || cls === 'great')) {
                  return null;
                }
                return (
                  <div
                    key={cls}
                    className="grid grid-cols-[1fr_44px_44px] items-center px-3 py-1.5 text-xs"
                  >
                    <span className="inline-flex items-center gap-2 font-medium text-gray-800">
                      <span
                        className={`inline-flex items-center justify-center w-6 h-5 rounded text-[10px] font-mono font-bold border ${meta.bg} ${meta.text} ${meta.border}`}
                      >
                        {meta.symbol}
                      </span>
                      {meta.label}
                    </span>
                    <span className="text-center font-mono tabular-nums font-semibold text-gray-900">
                      {wCount}
                    </span>
                    <span className="text-center font-mono tabular-nums font-semibold text-gray-900">
                      {bCount}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Interactive Eval Swing Graph */}
          {graphPoints.length > 1 && (
            <div className="rounded-xl border border-gray-200 bg-gray-900 p-2.5 space-y-1">
              <div className="flex items-center justify-between text-[10px] font-medium text-gray-300 px-0.5">
                <span>Advantage Timeline (tap to jump)</span>
                {currentAnalysis && (
                  <span className="font-mono text-white tabular-nums">
                    {formatEvalShort(currentAnalysis.evalAfterCp, currentAnalysis.mateAfter)}
                  </span>
                )}
              </div>
              <svg
                viewBox="0 0 300 60"
                className="w-full h-14 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 rounded"
                role="slider"
                tabIndex={0}
                aria-label="Advantage timeline. Use left and right arrow keys to move between moves."
                aria-valuemin={1}
                aria-valuemax={game.moves.length}
                aria-valuenow={activePly ?? 0}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                  e.preventDefault();
                  const curIdx = game.moves.findIndex((m) => m.ply === activePly);
                  const nextIdx =
                    e.key === 'ArrowRight'
                      ? Math.min(game.moves.length - 1, curIdx + 1)
                      : Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
                  const target = game.moves[nextIdx];
                  if (target) onJumpToPly(target.ply);
                }}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  const idx = Math.round(ratio * (game.moves.length - 1));
                  const target = game.moves[idx];
                  if (target) onJumpToPly(target.ply);
                }}
              >
                <line x1="0" y1="30" x2="300" y2="30" stroke="#4B5563" strokeDasharray="3 3" strokeWidth="1" />
                <path d={areaPath} fill="rgba(255,255,255,0.22)" />
                <path d={linePath} fill="none" stroke="#F8FAFC" strokeWidth="1.6" />
                {graphPoints.map((pt) => {
                  const isBlunder = pt.classification === 'blunder';
                  const isMistake = pt.classification === 'mistake';
                  const isBrilliant = pt.classification === 'brilliant';
                  if (!isBlunder && !isMistake && !isBrilliant && pt.ply !== activePly) {
                    return null;
                  }
                  const color = isBlunder
                    ? '#EF4444'
                    : isMistake
                      ? '#F97316'
                      : isBrilliant
                        ? '#06B6D4'
                        : '#10B981';
                  return (
                    <circle
                      key={pt.ply}
                      cx={pt.x}
                      cy={pt.y}
                      r={pt.ply === activePly ? 4.2 : 2.6}
                      fill={color}
                      stroke="#111827"
                      strokeWidth="1"
                    />
                  );
                })}
              </svg>
            </div>
          )}

          {/* Active Move Coach Explanation Card */}
          <div className="rounded-xl border border-gray-200 bg-white p-3 space-y-2 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Coach Feedback
              </span>
              {report.keyMomentPlies.length > 0 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleStepKeyMoment(-1)}
                    aria-label="Previous key moment"
                    className="p-1 rounded-md bg-gray-100 text-gray-700 hover:bg-gray-200 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepKeyMoment(1)}
                    aria-label="Next key moment"
                    className="px-2 py-1 rounded-md bg-gray-100 text-[11px] font-semibold text-gray-800 hover:bg-gray-200 inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    Key Move
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {currentAnalysis && currentMove ? (
              (() => {
                const meta = CLASS_META[currentAnalysis.classification];
                const Icon = meta.icon;
                return (
                  <div className="space-y-2">
                    <div className={`rounded-lg border px-2.5 py-2 flex items-start gap-2.5 ${meta.bg} ${meta.border}`}>
                      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${meta.text}`} />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-xs font-bold ${meta.text}`}>
                            {currentMove.moveNumber}
                            {currentMove.color === 'w' ? '.' : '...'} {currentAnalysis.headline}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums font-semibold text-gray-700 shrink-0">
                            {formatEvalShort(currentAnalysis.evalAfterCp, currentAnalysis.mateAfter)}
                          </span>
                        </div>
                        <p className="text-xs text-gray-800 leading-relaxed">
                          {currentAnalysis.explanation}
                        </p>
                      </div>
                    </div>

                    {currentAnalysis.bestMoveSan &&
                      currentAnalysis.bestMoveSan !== currentAnalysis.playedSan && (
                        <div className="flex flex-wrap items-center gap-2 text-[11px] bg-gray-50 rounded-lg px-2.5 py-1.5 border border-gray-200">
                          <span className="text-gray-500">Played:</span>
                          <span className="font-mono font-semibold text-gray-900">
                            {currentAnalysis.playedSan}
                          </span>
                          <span className="text-gray-300">·</span>
                          <span className="text-emerald-700 font-semibold">Best:</span>
                          <span className="font-mono font-bold text-emerald-800">
                            {currentAnalysis.bestLineSan.slice(0, 4).join(' ')}
                          </span>
                        </div>
                      )}
                  </div>
                );
              })()
            ) : (
              <p className="text-xs text-gray-500">
                Scrub the board or tap any Key Moment below to see Coach feedback on why a move worked or failed.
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
                  const meta = CLASS_META[a.classification];
                  const isActive = activePly === ply;
                  return (
                    <button
                      key={ply}
                      type="button"
                      onClick={() => onJumpToPly(ply)}
                      className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-mono font-semibold inline-flex items-center gap-1 cursor-pointer transition-all ${
                        isActive
                          ? 'ring-2 ring-emerald-700 border-emerald-700 bg-white text-gray-900'
                          : `${meta.bg} ${meta.border} ${meta.text} hover:brightness-95`
                      }`}
                    >
                      <span>{meta.symbol}</span>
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
