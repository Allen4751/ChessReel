import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Sparkles,
  Star,
  ThumbsUp,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import type {
  CoachClassification,
  CoachGameReport,
  ParsedMove,
} from '../lib/chess/types';

interface CoachReviewBannerProps {
  moves: ParsedMove[];
  activeMove: ParsedMove | null;
  report: CoachGameReport | null;
  isAnalyzing: boolean;
  voiceEnabled: boolean;
  isSpeaking: boolean;
  onToggleVoice: () => void;
  onReplaySpeech: () => void;
  onSelectPly: (ply: number | null) => void;
  onRunCoach: () => void;
}

const BADGE_STYLE: Record<
  CoachClassification,
  { symbol: string; label: string; pill: string; bubble: string; text: string }
> = {
  brilliant: {
    symbol: '!!',
    label: 'Brilliant',
    pill: 'bg-cyan-500 text-white border-cyan-600',
    bubble: 'bg-cyan-50 border-cyan-200',
    text: 'text-cyan-900',
  },
  great: {
    symbol: '!',
    label: 'Great',
    pill: 'bg-blue-500 text-white border-blue-600',
    bubble: 'bg-blue-50 border-blue-200',
    text: 'text-blue-900',
  },
  best: {
    symbol: '★',
    label: 'Best',
    pill: 'bg-emerald-600 text-white border-emerald-700',
    bubble: 'bg-emerald-50 border-emerald-200',
    text: 'text-emerald-900',
  },
  excellent: {
    symbol: '✓',
    label: 'Excellent',
    pill: 'bg-emerald-500 text-white border-emerald-600',
    bubble: 'bg-emerald-50/70 border-emerald-200',
    text: 'text-emerald-900',
  },
  good: {
    symbol: '○',
    label: 'Good',
    pill: 'bg-gray-500 text-white border-gray-600',
    bubble: 'bg-gray-50 border-gray-200',
    text: 'text-gray-800',
  },
  book: {
    symbol: 'B',
    label: 'Book',
    pill: 'bg-amber-600 text-white border-amber-700',
    bubble: 'bg-amber-50/80 border-amber-200',
    text: 'text-amber-900',
  },
  inaccuracy: {
    symbol: '?!',
    label: 'Inaccuracy',
    pill: 'bg-amber-500 text-white border-amber-600',
    bubble: 'bg-amber-50 border-amber-300',
    text: 'text-amber-950',
  },
  mistake: {
    symbol: '?',
    label: 'Mistake',
    pill: 'bg-orange-500 text-white border-orange-600',
    bubble: 'bg-orange-50 border-orange-300',
    text: 'text-orange-950',
  },
  blunder: {
    symbol: '??',
    label: 'Blunder',
    pill: 'bg-red-600 text-white border-red-700',
    bubble: 'bg-red-50 border-red-300',
    text: 'text-red-950',
  },
};

function ClassIcon({ cls, className }: { cls: CoachClassification; className?: string }) {
  switch (cls) {
    case 'brilliant':
      return <Sparkles className={className} />;
    case 'great':
      return <Award className={className} />;
    case 'best':
      return <Star className={className} />;
    case 'excellent':
      return <ThumbsUp className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'inaccuracy':
    case 'mistake':
      return <AlertTriangle className={className} />;
    case 'blunder':
      return <XCircle className={className} />;
    default:
      return <CheckCircle2 className={className} />;
  }
}

export function describeQuickMove(move: ParsedMove): { headline: string; explanation: string } {
  const pieceNames: Record<string, string> = {
    p: 'Pawn',
    n: 'Knight',
    b: 'Bishop',
    r: 'Rook',
    q: 'Queen',
    k: 'King',
  };
  const who = move.color === 'w' ? 'White' : 'Black';
  const piece = pieceNames[move.piece] ?? 'Piece';
  if (move.isCheckmate) {
    return {
      headline: `Checkmate! ${move.san}`,
      explanation: `${who} delivers checkmate and wins the game!`,
    };
  }
  if (move.isCastle) {
    return {
      headline: move.san === 'O-O' ? 'Castles Kingside' : 'Castles Queenside',
      explanation: `${who} tucks the king away safely and activates the rook.`,
    };
  }
  if (move.isCapture && move.captured) {
    const cap = pieceNames[move.captured] ?? 'piece';
    return {
      headline: `${piece} captures ${cap}`,
      explanation: `${who} takes the ${cap.toLowerCase()} on ${move.to}${move.isCheck ? ' with check' : ''}.`,
    };
  }
  if (move.isCheck) {
    return {
      headline: `${move.san} — Check!`,
      explanation: `${who} puts the enemy king in check with the ${piece.toLowerCase()}.`,
    };
  }
  if (move.comment) {
    return {
      headline: `${move.moveNumber}${move.color === 'w' ? '.' : '...'} ${move.san}`,
      explanation: move.comment,
    };
  }
  return {
    headline: `${piece} to ${move.to}`,
    explanation: `${who} plays ${move.san}. Run Stockfish Coach for exact accuracy and mistake analysis.`,
  };
}

function formatEvalChip(cp: number, mate?: number): string {
  if (mate !== undefined) return `${mate > 0 ? '+' : '-'}M${Math.abs(mate)}`;
  const p = cp / 100;
  if (Math.abs(p) < 0.1) return '0.0';
  return `${p > 0 ? '+' : ''}${p.toFixed(1)}`;
}

/**
 * Chess.com-style horizontal scrollable move strip paired with a live talking Coach speech bubble.
 */
export const CoachReviewBanner: React.FC<CoachReviewBannerProps> = ({
  moves,
  activeMove,
  report,
  isAnalyzing,
  voiceEnabled,
  isSpeaking,
  onToggleVoice,
  onReplaySpeech,
  onSelectPly,
  onRunCoach,
}) => {
  const activePillRef = useRef<HTMLButtonElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);

  // Collapse the explanation again whenever the coach moves on to another move
  useEffect(() => {
    setExpanded(false);
  }, [activeMove?.ply]);

  // Smoothly auto-scroll the horizontal move strip so the active move stays centered
  useEffect(() => {
    const pill = activePillRef.current;
    const strip = stripRef.current;
    if (!pill || !strip) return;
    const targetLeft = pill.offsetLeft - strip.clientWidth / 2 + pill.clientWidth / 2;
    strip.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [activeMove?.ply]);

  const analysis = activeMove && report ? report.moves[activeMove.ply] ?? null : null;
  const style = analysis ? BADGE_STYLE[analysis.classification] : null;
  const fallback = activeMove ? describeQuickMove(activeMove) : null;

  return (
    <div className="w-full space-y-1.5 px-2.5 pb-1 shrink-0">
      {/* 1. Horizontal Scrollable Game Move Lineup */}
      <div
        ref={stripRef}
        className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 scroll-smooth"
        aria-label="Game moves horizontal timeline"
      >
        <button
          ref={!activeMove ? activePillRef : undefined}
          type="button"
          onClick={() => onSelectPly(null)}
          className={`shrink-0 min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
            !activeMove
              ? 'bg-emerald-700 text-white border-emerald-700'
              : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
          }`}
        >
          Start
        </button>

        {moves.map((m) => {
          const isActive = activeMove?.ply === m.ply;
          const mAnalysis = report?.moves[m.ply];
          const mStyle = mAnalysis ? BADGE_STYLE[mAnalysis.classification] : null;
          const showDot =
            mAnalysis &&
            (mAnalysis.classification === 'blunder' ||
              mAnalysis.classification === 'mistake' ||
              mAnalysis.classification === 'inaccuracy' ||
              mAnalysis.classification === 'brilliant' ||
              mAnalysis.classification === 'great');

          return (
            <button
              key={m.ply}
              ref={isActive ? activePillRef : undefined}
              type="button"
              onClick={() => onSelectPly(m.ply)}
              className={`shrink-0 min-h-[28px] px-2 rounded-lg text-[11px] font-mono font-semibold border inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
                  : mStyle && showDot
                    ? `${mStyle.bubble} ${mStyle.text}`
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              {m.color === 'w' && (
                <span className={isActive ? 'text-gray-300' : 'text-gray-400'}>
                  {m.moveNumber}.
                </span>
              )}
              <span>{m.san}</span>
              {mStyle && showDot && (
                <span
                  className={`inline-flex items-center justify-center px-1 rounded text-[9px] font-bold leading-4 ${mStyle.pill}`}
                >
                  {mStyle.symbol}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 2. Chess.com-style Coach Speech Bubble */}
      <div
        className={`rounded-xl border px-2.5 py-2 flex items-start gap-2.5 transition-colors ${
          style ? style.bubble : 'bg-gray-50 border-gray-200'
        }`}
      >
        <button
          type="button"
          onClick={onReplaySpeech}
          aria-label="Replay coach explanation"
          title="Tap to hear Coach explain"
          className={`relative w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-95 ${
            isSpeaking
              ? 'bg-emerald-700 text-white ring-4 ring-emerald-200'
              : 'bg-emerald-700 text-white'
          }`}
        >
          <GraduationCap className="w-4 h-4" />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            {analysis && style ? (
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${style.pill}`}
              >
                <ClassIcon cls={analysis.classification} className="w-3 h-3" />
                {style.label}
              </span>
            ) : (
              <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                Coach
              </span>
            )}

            <span className={`text-xs font-bold truncate ${style ? style.text : 'text-gray-900'}`}>
              {analysis
                ? analysis.headline
                : fallback
                  ? fallback.headline
                  : 'Ready to Review'}
            </span>

            {analysis && (
              <span className="ml-auto text-[11px] font-mono tabular-nums font-bold text-gray-700 shrink-0">
                {formatEvalChip(analysis.evalAfterCp, analysis.mateAfter)}
              </span>
            )}
          </div>

          {(() => {
            const bodyText = analysis
              ? analysis.explanation
              : fallback
                ? fallback.explanation
                : 'Tap Next below to step through the game while Coach calls out moves, mistakes, and better ideas.';
            // ~2 lines on a phone; longer coaching text used to be cut off with no way to read it
            const isLong = bodyText.length > 110;
            return (
              <>
                <p
                  aria-live="polite"
                  className={`text-[11px] leading-snug text-gray-800 mt-0.5 ${
                    expanded ? '' : 'line-clamp-2'
                  }`}
                >
                  {bodyText}
                </p>
                {isLong && (
                  <button
                    type="button"
                    onClick={() => setExpanded((v) => !v)}
                    aria-expanded={expanded}
                    className="mt-0.5 text-[10px] font-semibold text-emerald-800 underline underline-offset-2 cursor-pointer"
                  >
                    {expanded ? 'Show less' : 'Read more'}
                  </button>
                )}
              </>
            );
          })()}

          {!report && (
            <div className="mt-1">
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={onRunCoach}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:text-emerald-950 underline underline-offset-2 cursor-pointer disabled:opacity-60"
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Analyzing with Stockfish 19...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3" />
                    Run Stockfish Coach for full mistake analysis
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleVoice}
          aria-label={voiceEnabled ? 'Mute coach voice' : 'Enable coach voice'}
          title={voiceEnabled ? 'Coach voice ON (tap to mute)' : 'Coach voice OFF (tap to turn on)'}
          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border cursor-pointer transition-colors ${
            voiceEnabled
              ? 'bg-white text-emerald-700 border-emerald-300'
              : 'bg-white/70 text-gray-400 border-gray-200'
          }`}
        >
          {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};
