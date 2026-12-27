import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  GraduationCap,
  Lightbulb,
  Play,
  RefreshCw,
  RotateCcw,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  BoardGrid,
  CoachClassification,
  CoachGameReport,
  ParsedGame,
  PieceKey,
} from '../lib/chess/types';
import { cpToWinChance } from '../lib/coach/coachAnalyzer';
import {
  CLASSIFICATION_ORDER,
  CLASSIFICATION_STYLE,
} from '../lib/coach/classificationStyle';
import { speakCoachText, stopCoachSpeech } from '../lib/coach/coachVoice';
import { formatEvalLabel } from '../lib/chess/eval';
import { getPieceDataUri } from '../lib/render/pieces';
import { ClassificationBadge } from './ClassificationBadge';
import { useEnginePlay } from './useEnginePlay';

interface GameReviewScreenProps {
  game: ParsedGame;
  report: CoachGameReport;
  onClose: () => void;
  /** Called whenever the viewed ply changes so the host can keep the reel in sync */
  onPlyChange?: (ply: number) => void;
}

const BG = '#262421';
const CARD = '#312E2B';
const CARD_HI = '#3C3935';
const MUTED = '#A7A6A2';
const GREEN = '#81B64C';
const LIGHT_SQ = '#EEEED2';
const DARK_SQ = '#769656';

const FILES = 'abcdefgh';

const FEEDBACK_COLOR: Record<string, string> = {
  best: '#81B64C',
  good: '#95B776',
  ok: '#F7C631',
  bad: '#E8392F',
  info: '#FFFFFF',
  over: '#F7C631',
};

function evalText0(cp: number, mate?: number): string {
  if (mate !== undefined && mate !== null) return (mate > 0 ? '+' : '-') + 'M' + Math.abs(mate);
  return (cp > 0 ? '+' : cp < 0 ? '-' : '') + Math.abs(cp / 100).toFixed(1);
}

function sqToXY(sq: string, flipped: boolean): { x: number; y: number } {
  const file = FILES.indexOf(sq[0]);
  const rank = parseInt(sq[1], 10) - 1;
  return flipped ? { x: 7 - file, y: rank } : { x: file, y: 7 - rank };
}

const PHASE_LABEL: Record<string, string> = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

/** Landscape phones, tablets and desktops get a two-column layout (board left, coach + controls right). */
function useWideLayout(): boolean {
  const query = '(min-aspect-ratio: 6/5) and (min-width: 640px)';
  const [wide, setWide] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const onChange = () => setWide(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return wide;
}

export const GameReviewScreen: React.FC<GameReviewScreenProps> = ({
  game,
  report,
  onClose,
  onPlyChange,
}) => {
  const [view, setView] = useState<'summary' | 'review'>('summary');
  const [ply, setPly] = useState(0);
  const [side, setSide] = useState<'w' | 'b'>(() => {
    try {
      return localStorage.getItem('chessreel.reviewSide') === 'b' ? 'b' : 'w';
    } catch {
      return 'w';
    }
  });
  const [flipped, setFlipped] = useState(side === 'b');
  const chooseSide = (next: 'w' | 'b') => {
    setSide(next);
    setFlipped(next === 'b');
    try {
      localStorage.setItem('chessreel.reviewSide', next);
    } catch {
      // ignore
    }
  };
  const [showBest, setShowBest] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const wide = useWideLayout();
  const play = useEnginePlay();
  const ps = play.state;
  const playing = ps.active;
  const total = game.moves.length;
  const moveListRef = useRef<HTMLDivElement>(null);

  const goTo = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(total, next));
      setPly(clamped);
      setShowBest(false);
      onPlyChange?.(clamped);
    },
    [total, onPlyChange],
  );

  // Keyboard navigation
  useEffect(() => {
    if (view !== 'review' || playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') goTo(ply - 1);
      else if (e.key === 'ArrowRight') goTo(ply + 1);
      else if (e.key === 'Home') goTo(0);
      else if (e.key === 'End') goTo(total);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, ply, total, goTo, playing]);

  const move = ply > 0 ? game.moves[ply - 1] : null;
  const analysis = ply > 0 ? report.moves[ply] : undefined;
  const board: BoardGrid = move ? move.boardAfter : game.initialBoard;

  // Speak commentary when enabled
  useEffect(() => {
    if (!voiceOn || view !== 'review' || !analysis || playing) return;
    void speakCoachText(
      `${analysis.headline}. ${analysis.explanation} ${analysis.missedThreat ?? ''} ${analysis.whyBetter ?? ''}`,
    );
    return () => {
      void stopCoachSpeech();
    };
  }, [voiceOn, view, analysis, playing]);
  useEffect(() => () => void stopCoachSpeech(), []);

  // Keep the active move chip in view
  useEffect(() => {
    const el = moveListRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [ply, view]);

  // Evaluation (white perspective) at the viewed position
  const evalCp = analysis ? analysis.evalAfterCp : game.initialEvalCp ?? 0;
  const evalMate = analysis?.mateAfter;
  const whiteWin = useMemo(() => {
    if (evalMate !== undefined && evalMate !== null) return evalMate > 0 ? 100 : 0;
    return cpToWinChance(evalCp);
  }, [evalCp, evalMate]);

  const winSeries = useMemo(() => {
    const out = [cpToWinChance(game.initialEvalCp ?? 0)];
    for (let p = 1; p <= total; p++) {
      const a = report.moves[p];
      if (!a) {
        out.push(out[out.length - 1]);
      } else if (a.mateAfter !== undefined && a.mateAfter !== null) {
        out.push(a.mateAfter > 0 ? 100 : 0);
      } else {
        out.push(cpToWinChance(a.evalAfterCp));
      }
    }
    return out;
  }, [game.initialEvalCp, report.moves, total]);

  const topName = flipped ? game.metadata.white : game.metadata.black;
  const topElo = flipped ? game.metadata.whiteElo : game.metadata.blackElo;
  const botName = flipped ? game.metadata.black : game.metadata.white;
  const botElo = flipped ? game.metadata.blackElo : game.metadata.whiteElo;
  const topIsWhite = flipped;

  const startReview = (atPly = 0) => {
    setView('review');
    goTo(atPly);
  };

  /* ------------------------------------------------------------------ */
  /* Summary                                                            */
  /* ------------------------------------------------------------------ */
  if (view === 'summary') {
    const sidesAll = [
      { key: 'white' as const, name: game.metadata.white, elo: game.metadata.whiteElo, s: report.white, light: true },
      { key: 'black' as const, name: game.metadata.black, elo: game.metadata.blackElo, s: report.black, light: false },
    ];
    const sides = side === 'w' ? sidesAll : [sidesAll[1], sidesAll[0]];
    const opening = game.metadata.opening;
    return (
      <div
        className="fixed inset-0 z-[80] flex flex-col text-white"
        style={{ background: BG }}
        role="dialog"
        aria-label="Game Review summary"
      >
        <header className="flex items-center justify-between px-4 h-14 shrink-0">
          <div className="flex items-center gap-2 font-extrabold text-lg">
            <GraduationCap className="w-6 h-6" style={{ color: GREEN }} />
            Game Review
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review"
            className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto pb-28"><div className="px-4 space-y-4 max-w-xl mx-auto w-full">
          {/* Coach intro */}
          <div className="flex items-start gap-3">
            <div
              className="w-14 h-14 rounded-full flex items-center justify-center shrink-0 shadow-lg"
              style={{ background: GREEN }}
            >
              <GraduationCap className="w-8 h-8 text-white" />
            </div>
            <div className="relative rounded-2xl rounded-tl-sm px-4 py-3 text-[15px] leading-snug" style={{ background: CARD_HI }}>
              {report.isFallback
                ? 'Stockfish could not start, so this review uses a rough material-only estimate. Treat the grades with caution.'
                : `Here is how the game went${opening ? ` — ${opening}` : ''}. Tap Start Review and I'll walk you through every move.`}
            </div>
          </div>

          {/* Which side are you? */}
          <div className="rounded-2xl p-3" style={{ background: CARD }}>
            <div className="text-[12px] font-bold tracking-wide mb-2" style={{ color: MUTED }}>I PLAYED AS</div>
            <div role="radiogroup" aria-label="Review as" className="grid grid-cols-2 gap-1 p-1 rounded-xl" style={{ background: BG }}>
              {([['w', game.metadata.white, '#fff'], ['b', game.metadata.black, '#111']] as const).map(([k, nm, col]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={side === k}
                  onClick={() => chooseSide(k)}
                  className="min-h-[46px] rounded-lg px-2 flex items-center justify-center gap-2 text-sm font-bold cursor-pointer"
                  style={{ background: side === k ? CARD_HI : 'transparent', color: side === k ? '#fff' : MUTED }}
                >
                  <span className="inline-block w-3.5 h-3.5 rounded-sm shrink-0" style={{ background: col, border: '1px solid #777' }} />
                  <span className="truncate">{nm}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Accuracy */}
          <div className="grid grid-cols-2 gap-3">
            {sides.map(({ key, name, elo, s, light }) => (
              <div key={key} className="rounded-2xl p-3 text-center" style={{ background: CARD, outline: (key === 'white') === (side === 'w') ? '2px solid #81B64C' : 'none' }}>
                <div className="flex items-center justify-center gap-1.5 text-sm font-semibold truncate">
                  <span
                    className="inline-block w-3 h-3 rounded-sm shrink-0"
                    style={{ background: light ? '#fff' : '#111', border: '1px solid #777' }}
                  />
                  <span className="truncate">{name}</span>
                  {(key === 'white') === (side === 'w') && <span className="text-[10px] font-extrabold px-1.5 rounded" style={{ background: '#81B64C' }}>YOU</span>}
                </div>
                {elo && <div className="text-[11px]" style={{ color: MUTED }}>{elo}</div>}
                <div
                  className="mt-2 rounded-xl py-2.5"
                  style={{ background: light ? '#fff' : '#1B1A18', color: light ? '#262421' : '#fff' }}
                >
                  <div className="text-4xl font-black tabular-nums leading-none">{s.accuracy.toFixed(1)}</div>
                  <div className="text-[10px] font-bold tracking-widest mt-1 opacity-70">ACCURACY</div>
                </div>
                <div className="mt-2 text-[11px]" style={{ color: MUTED }}>
                  Game rating <span className="text-white font-bold text-sm ml-1">~{s.estimatedElo}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Advantage graph */}
          <Graph series={winSeries} onPick={(p) => startReview(p)} />

          {/* Classification table */}
          <div className="rounded-2xl overflow-hidden" style={{ background: CARD }}>
            {CLASSIFICATION_ORDER.map((cls) => {
              const st = CLASSIFICATION_STYLE[cls];
              const w = report.white.counts[cls] ?? 0;
              const b = report.black.counts[cls] ?? 0;
              return (
                <div
                  key={cls}
                  className="grid grid-cols-[1fr_44px_44px] items-center px-4 py-2 border-b border-white/5 last:border-0"
                  style={{ opacity: w + b === 0 ? 0.45 : 1 }}
                >
                  <div className="flex items-center gap-3 text-[15px]" style={{ color: st.color }}>
                    <ClassificationBadge cls={cls} size={24} />
                    <span className="font-semibold">{st.label}</span>
                  </div>
                  <div className="text-center font-bold tabular-nums" style={{ color: st.color }}>{w}</div>
                  <div className="text-center font-bold tabular-nums" style={{ color: st.color }}>{b}</div>
                </div>
              );
            })}
          </div>

          {/* Phases */}
          {report.phases && report.phases.length > 0 && (
            <div className="rounded-2xl overflow-hidden" style={{ background: CARD }}>
              <div className="grid grid-cols-[1fr_56px_56px] px-4 py-2 text-[11px] font-bold tracking-wider" style={{ color: MUTED }}>
                <span>PHASE ACCURACY</span>
                <span className="text-center">WHITE</span>
                <span className="text-center">BLACK</span>
              </div>
              {report.phases.map((ph) => (
                <button
                  key={ph.phase}
                  type="button"
                  onClick={() => startReview(ph.startPly)}
                  className="w-full grid grid-cols-[1fr_56px_56px] items-center px-4 py-2.5 border-t border-white/5 text-left cursor-pointer hover:bg-white/5"
                >
                  <span className="font-semibold">{PHASE_LABEL[ph.phase] ?? ph.phase}</span>
                  <span className="text-center font-bold tabular-nums">{ph.white === null ? '–' : ph.white.toFixed(0)}</span>
                  <span className="text-center font-bold tabular-nums">{ph.black === null ? '–' : ph.black.toFixed(0)}</span>
                </button>
              ))}
            </div>
          )}

          {/* Key moments */}
          {report.keyMomentPlies.length > 0 && (
            <div>
              <div className="text-[11px] font-bold tracking-wider mb-2" style={{ color: MUTED }}>KEY MOMENTS</div>
              <div className="flex flex-wrap gap-2">
                {report.keyMomentPlies.slice(0, 12).map((p) => {
                  const a = report.moves[p];
                  const m = game.moves[p - 1];
                  if (!a || !m) return null;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => startReview(p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold cursor-pointer"
                      style={{ background: CARD_HI }}
                    >
                      <ClassificationBadge cls={a.classification} size={18} />
                      {m.moveNumber}{m.color === 'w' ? '.' : '...'} {m.san}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        </div>

        <div
          className="absolute bottom-0 inset-x-0 px-4 pt-3 pb-5"
          style={{ background: `linear-gradient(to top, ${BG} 70%, transparent)` }}
        >
          <button
            type="button"
            onClick={() => startReview(0)}
            className="block mx-auto w-full max-w-xl h-14 rounded-xl text-xl font-extrabold text-white cursor-pointer active:translate-y-px"
            style={{ background: GREEN, boxShadow: '0 4px 0 #5D8A33' }}
          >
            Start Review
          </button>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------ */
  /* Move-by-move review                                                */
  /* ------------------------------------------------------------------ */
  const cls: CoachClassification | null = analysis?.classification ?? null;
  const style = cls ? CLASSIFICATION_STYLE[cls] : null;
  const isBadMove = cls === 'inaccuracy' || cls === 'mistake' || cls === 'miss' || cls === 'blunder';
  const canShowBest = !!analysis?.bestMoveUci && analysis.bestMoveUci !== analysis.playedUci;

  const emphasize =
    cls === 'brilliant' || cls === 'great' || cls === 'inaccuracy' || cls === 'mistake' || cls === 'miss' || cls === 'blunder';
  const arrows: { from: string; to: string; color: string }[] = [];
  if (showBest && analysis?.bestMoveUci) {
    arrows.push({
      from: analysis.bestMoveUci.slice(0, 2),
      to: analysis.bestMoveUci.slice(2, 4),
      color: GREEN,
    });
  }

  const playArrows = playing
    ? ps.hintUci
      ? [{ from: ps.hintUci.slice(0, 2), to: ps.hintUci.slice(2, 4), color: GREEN }]
      : []
    : arrows;
  const retryTarget = () => {
    if (!move || !analysis) return undefined;
    const moverCp = move.color === 'w' ? analysis.evalBeforeCp : -analysis.evalBeforeCp;
    return {
      bestUci: analysis.bestMoveUci,
      bestSan: analysis.bestMoveSan,
      bestWinPct: cpToWinChance(moverCp),
    };
  };
  const startRetry = () => {
    if (!move) return;
    void stopCoachSpeech();
    setShowBest(false);
    play.start(move.fenBefore, retryTarget());
    setFlipped(move.color === 'b');
  };
  const startPlayFromHere = () => {
    void stopCoachSpeech();
    setShowBest(false);
    const fen = move ? move.fenAfter : game.initialFen;
    play.start(fen);
    const turn = fen.split(' ')[1];
    setFlipped(turn === 'b');
  };

  const dispCp = playing ? ps.evalCp ?? evalCp : evalCp;
  const dispMate = playing ? ps.evalMate : evalMate;
  const dispWhiteWin = playing
    ? dispMate !== undefined && dispMate !== null
      ? dispMate > 0 ? 100 : 0
      : cpToWinChance(dispCp)
    : whiteWin;
  const dispEvalText = playing
    ? ps.evalCp === null && ps.evalMate === null
      ? evalText0(evalCp)
      : evalText0(dispCp, dispMate ?? undefined)
    : '';

  const evalLabel = formatEvalLabel(
    evalCp,
    evalMate !== undefined && evalMate !== null ? evalMate : undefined,
  );
  const evalText = (evalCp > 0 || (evalMate ?? 0) > 0 ? '+' : evalCp < 0 || (evalMate ?? 0) < 0 ? '-' : '') +
    (evalMate !== undefined && evalMate !== null ? evalLabel : Math.abs(evalCp / 100).toFixed(1));

  const btn =
    'h-12 flex-1 rounded-xl flex items-center justify-center cursor-pointer disabled:opacity-30 active:bg-white/10';

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col text-white select-none"
      style={{ background: BG }}
      role="dialog"
      aria-label="Game Review"
    >
      <header className="flex items-center justify-between px-3 h-12 shrink-0">
        <button
          type="button"
          onClick={() => {
            void stopCoachSpeech();
            play.exit();
            setView('summary');
          }}
          className="flex items-center gap-1 pr-2 h-10 rounded-lg cursor-pointer hover:bg-white/10 font-semibold text-sm"
        >
          <ChevronLeft className="w-5 h-5" /> Summary
        </button>
        <div className="text-sm font-bold truncate px-2" style={{ color: MUTED }}>
          {game.metadata.opening ?? 'Game Review'}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close review"
          className="w-10 h-10 rounded-full flex items-center justify-center cursor-pointer hover:bg-white/10"
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <div
        className="flex-1 min-h-0 grid"
        style={
          wide
            ? { gridTemplateColumns: '1fr minmax(320px, 400px)', gridTemplateRows: 'auto minmax(0,1fr) auto', columnGap: 20, padding: '0 20px 12px', maxWidth: 1100, width: '100%', margin: '0 auto' }
            : { gridTemplateColumns: '1fr', gridTemplateRows: 'auto minmax(0,1fr) auto auto' }
        }
      >
      {/* Coach card */}
      <div className="px-3 shrink-0" style={wide ? { gridColumn: 2, gridRow: 1, padding: 0 } : undefined}>
        <div className="flex items-start gap-2.5">
          <div
            className="w-12 h-12 rounded-full flex items-center justify-center shrink-0"
            style={{ background: GREEN }}
          >
            <GraduationCap className="w-7 h-7 text-white" />
          </div>
          <div
            className="flex-1 rounded-2xl rounded-tl-sm px-3.5 py-2.5 min-h-[76px] max-h-[22dvh] overflow-y-auto"
            style={{ background: CARD_HI }}
            aria-live="polite"
          >
            {playing ? (
              <>
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-[17px] leading-tight" style={{ color: FEEDBACK_COLOR[ps.feedback?.kind ?? 'info'] }}>
                    {ps.thinking ? 'Engine is thinking…' : ps.feedback?.title ?? 'Your turn'}
                  </span>
                  <span className="ml-auto text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0" style={{ background: '#fff', color: '#262421' }}>
                    {dispEvalText}
                  </span>
                </div>
                {!ps.thinking && <p className="mt-1 text-[13.5px] leading-snug text-white/85">{ps.feedback?.text}</p>}
              </>
            ) : analysis && style ? (
              <>
                <div className="flex items-center gap-2">
                  <ClassificationBadge cls={analysis.classification} size={22} />
                  <span className="font-extrabold text-[17px] leading-tight" style={{ color: style.color }}>
                    {analysis.headline}
                  </span>
                  <span className="ml-auto text-[11px] font-bold px-2 py-0.5 rounded-md shrink-0" style={{ background: '#fff', color: '#262421' }}>
                    {evalText}
                  </span>
                </div>
                <p className="mt-1 text-[13.5px] leading-snug text-white/85">{analysis.explanation}</p>
                {analysis.missedThreat && (
                  <p className="mt-1.5 text-[13.5px] leading-snug text-white/85">
                    <span className="font-bold" style={{ color: '#FA412D' }}>Why it's bad: </span>
                    {analysis.missedThreat}
                  </p>
                )}
                {analysis.whyBetter && (
                  <p className="mt-1.5 text-[13.5px] leading-snug text-white/85">
                    <span className="font-bold" style={{ color: GREEN }}>Why: </span>
                    {analysis.whyBetter}
                  </p>
                )}
              </>
            ) : (
              <p className="text-[15px] leading-snug">
                {ply === 0
                  ? `Let's go through ${game.metadata.white} vs ${game.metadata.black}. Press › to see my take on each move.`
                  : 'No analysis for this move.'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Board area */}
      <div
        className="min-h-0 flex flex-col items-center justify-center px-2 py-2"
        style={wide ? { gridColumn: 1, gridRow: '1 / span 3' } : { gridRow: 2 }}
      >
        <div
          style={{ width: wide ? 'min(100%, calc(100dvh - 120px))' : 'min(100%, calc(100dvh - 370px))' }}
          className="min-w-[240px]"
        >
          <PlayerBar name={topName} elo={topElo} white={topIsWhite} />
          <div className="flex gap-1.5 my-1">
            <EvalBar whiteWin={dispWhiteWin} flipped={flipped} label={playing ? dispEvalText : evalText} />
            <Board
              board={playing ? ps.board : board}
              pieceSet="cburnett"
              flipped={flipped}
              from={playing ? ps.from : move?.from}
              to={playing ? ps.to : move?.to}
              markColor={!playing && emphasize ? style?.color : undefined}
              badgeCls={playing ? null : cls}
              arrows={playArrows}
              check={playing ? ps.check : move?.checkedKingCoord ?? null}
              selected={playing ? ps.selected : null}
              dots={playing ? ps.dots : []}
              onSquare={playing ? play.tapSquare : undefined}
            />
          </div>
          <PlayerBar name={botName} elo={botElo} white={!topIsWhite} />
        </div>
      </div>

      {/* Move strip */}
      <div
        ref={moveListRef}
        className={
          wide
            ? 'min-h-0 flex flex-wrap content-start gap-1 overflow-y-auto p-2 rounded-xl my-3'
            : 'shrink-0 flex gap-1.5 overflow-x-auto px-3 py-2 no-scrollbar'
        }
        style={{ background: CARD, ...(wide ? { gridColumn: 2, gridRow: 2 } : { gridRow: 3 }) }}
      >
        {game.moves.map((m) => {
          const a = report.moves[m.ply];
          const active = m.ply === ply;
          return (
            <button
              key={m.ply}
              type="button"
              data-active={active}
              onClick={() => goTo(m.ply)}
              disabled={playing}
              className="shrink-0 inline-flex items-center gap-1 h-8 px-2 rounded-md text-[13px] font-semibold cursor-pointer disabled:opacity-40"
              style={{
                background: active ? '#fff' : 'transparent',
                color: active ? '#262421' : '#ddd',
              }}
            >
              {m.color === 'w' && <span className="opacity-50 text-[11px]">{m.moveNumber}.</span>}
              {m.san}
              {a && <ClassificationBadge cls={a.classification} size={14} />}
            </button>
          );
        })}
      </div>

      {/* Controls */}
      <div
        className={`shrink-0 px-2 pt-1 pb-[max(10px,env(safe-area-inset-bottom))] ${wide ? 'rounded-xl' : ''}`}
        style={{ background: CARD, ...(wide ? { gridColumn: 2, gridRow: 3 } : { gridRow: 4 }) }}
      >
        {playing ? (
          <div className="flex gap-1.5 mb-1">
            <button type="button" onClick={play.undo} disabled={ps.thinking || ps.moveCount === 0} className="h-11 flex-1 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-30" style={{ background: CARD_HI }}>
              <Undo2 className="w-4 h-4" /> Undo
            </button>
            <button type="button" onClick={play.reset} className="h-11 flex-1 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer" style={{ background: CARD_HI }}>
              <RotateCcw className="w-4 h-4" /> Reset
            </button>
            <button type="button" onClick={play.hint} disabled={ps.thinking || ps.over} className="h-11 flex-1 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-30" style={{ background: ps.hintUci ? GREEN : CARD_HI }}>
              <Lightbulb className="w-4 h-4" /> Hint
            </button>
            <button type="button" onClick={() => setFlipped((v) => !v)} aria-label="Flip board" className="h-11 w-11 rounded-lg flex items-center justify-center cursor-pointer" style={{ background: CARD_HI }}>
              <RefreshCw className="w-5 h-5" />
            </button>
          </div>
        ) : (
          <>
            {move && (
              <div className="flex gap-1.5 mb-1.5">
                <button
                  type="button"
                  onClick={isBadMove && move.color === side ? startRetry : startPlayFromHere}
                  className="h-11 flex-1 rounded-xl text-[15px] font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                  style={{ background: GREEN, boxShadow: '0 3px 0 #5D8A33' }}
                >
                  {isBadMove && move.color === side ? <RotateCcw className="w-5 h-5" /> : <Play className="w-5 h-5" />}
                  {isBadMove && move.color === side ? 'Retry' : 'Play from here'}
                </button>
                {isBadMove && move.color === side && (
                  <button type="button" onClick={startPlayFromHere} className="h-11 px-3 rounded-xl text-sm font-bold cursor-pointer" style={{ background: CARD_HI }}>
                    Play on
                  </button>
                )}
              </div>
            )}
        <div className="flex gap-1.5 mb-1">
          <button
            type="button"
            disabled={!canShowBest}
            onClick={() => setShowBest((v) => !v)}
            className="h-10 flex-1 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-30"
            style={{ background: showBest ? GREEN : CARD_HI }}
          >
            <Lightbulb className="w-4 h-4" />
            {canShowBest && analysis?.bestMoveSan
              ? showBest ? `Best: ${analysis.bestMoveSan}` : isBadMove ? 'Show best move' : 'Show engine move'
              : 'Best move'}
          </button>
          <button
            type="button"
            onClick={() => setVoiceOn((v) => !v)}
            aria-pressed={voiceOn}
            aria-label="Toggle spoken commentary"
            className="h-10 w-12 rounded-lg flex items-center justify-center cursor-pointer"
            style={{ background: voiceOn ? GREEN : CARD_HI }}
          >
            {voiceOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => setFlipped((v) => !v)}
            aria-label="Flip board"
            className="h-10 w-12 rounded-lg flex items-center justify-center cursor-pointer"
            style={{ background: CARD_HI }}
          >
            <RefreshCw className="w-5 h-5" />
          </button>
        </div>
          </>
        )}
        {playing ? (
          <button type="button" onClick={play.exit} className="w-full h-11 rounded-xl text-[15px] font-extrabold cursor-pointer" style={{ background: '#fff', color: '#262421' }}>
            Back to review
          </button>
        ) : (
        <div className="flex">
          <button type="button" className={btn} disabled={playing || ply === 0} onClick={() => goTo(0)} aria-label="First move">
            <ChevronsLeft className="w-7 h-7" />
          </button>
          <button type="button" className={btn} disabled={playing || ply === 0} onClick={() => goTo(ply - 1)} aria-label="Previous move">
            <ChevronLeft className="w-8 h-8" />
          </button>
          <button type="button" className={btn} disabled={playing || ply === total} onClick={() => goTo(ply + 1)} aria-label="Next move">
            <ChevronRight className="w-8 h-8" />
          </button>
          <button type="button" className={btn} disabled={playing || ply === total} onClick={() => goTo(total)} aria-label="Last move">
            <ChevronsRight className="w-7 h-7" />
          </button>
        </div>
        )}
      </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------- */

const PlayerBar: React.FC<{ name: string; elo?: string; white: boolean }> = ({ name, elo, white }) => (
  <div className="flex items-center gap-2 px-1 h-7 text-sm font-semibold">
    <span
      className="inline-block w-3.5 h-3.5 rounded-sm shrink-0"
      style={{ background: white ? '#fff' : '#111', border: '1px solid #777' }}
    />
    <span className="truncate">{name}</span>
    {elo && <span className="text-xs" style={{ color: MUTED }}>({elo})</span>}
  </div>
);

const EvalBar: React.FC<{ whiteWin: number; flipped: boolean; label: string }> = ({ whiteWin, flipped, label }) => {
  // White section grows from the bottom (white's side) unless the board is flipped
  const whitePct = Math.max(2, Math.min(98, whiteWin));
  const whiteAtBottom = !flipped;
  return (
    <div
      className="relative w-4 rounded-sm overflow-hidden shrink-0 flex flex-col"
      style={{ background: '#403D39' }}
      aria-label={`Evaluation ${label}`}
      role="img"
    >
      {/* Top block belongs to the side at the top of the board; white grows from white's edge. */}
      <div style={{ height: `${whiteAtBottom ? 100 - whitePct : whitePct}%`, background: whiteAtBottom ? '#403D39' : '#fff', transition: 'height .35s ease' }} />
      <div style={{ height: `${whiteAtBottom ? whitePct : 100 - whitePct}%`, background: whiteAtBottom ? '#fff' : '#403D39', transition: 'height .35s ease' }} />
    </div>
  );
};

interface BoardProps {
  board: BoardGrid;
  pieceSet: 'cburnett';
  flipped: boolean;
  from?: string;
  to?: string;
  markColor?: string;
  badgeCls: CoachClassification | null;
  arrows: { from: string; to: string; color: string }[];
  check: { row: number; col: number } | null;
  selected?: string | null;
  dots?: string[];
  onSquare?: (sq: string) => void;
}

const Board: React.FC<BoardProps> = ({ board, pieceSet, flipped, from, to, markColor, badgeCls, arrows, check, selected, dots, onSquare }) => {
  const pieces: { key: PieceKey; x: number; y: number; id: string }[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const cell = board[r][c];
      if (!cell) continue;
      pieces.push({
        key: cell.key,
        x: flipped ? 7 - c : c,
        y: flipped ? 7 - r : r,
        id: `${r}-${c}`,
      });
    }
  }
  const toXY = to ? sqToXY(to, flipped) : null;
  const fromXY = from ? sqToXY(from, flipped) : null;
  const kingXY = check ? { x: flipped ? 7 - check.col : check.col, y: flipped ? 7 - check.row : check.row } : null;

  return (
    <div className="relative flex-1 aspect-square rounded-sm overflow-hidden">
      <svg viewBox="0 0 8 8" className="absolute inset-0 w-full h-full" role="img" aria-label="Chess board">
        <defs>
          <marker id="rv-arrow" viewBox="0 0 4 4" refX="2.4" refY="2" markerWidth="2.4" markerHeight="2.4" orient="auto">
            <path d="M0 0 L4 2 L0 4 z" fill={GREEN} />
          </marker>
        </defs>
        {Array.from({ length: 64 }, (_, i) => {
          const x = i % 8;
          const y = Math.floor(i / 8);
          return <rect key={i} x={x} y={y} width="1" height="1" fill={(x + y) % 2 === 0 ? LIGHT_SQ : DARK_SQ} />;
        })}
        {fromXY && <rect x={fromXY.x} y={fromXY.y} width="1" height="1" fill={markColor ?? '#F7F769'} opacity={markColor ? 0.5 : 0.55} />}
        {toXY && <rect x={toXY.x} y={toXY.y} width="1" height="1" fill={markColor ?? '#F7F769'} opacity={markColor ? 0.7 : 0.7} />}
        {kingXY && <circle cx={kingXY.x + 0.5} cy={kingXY.y + 0.5} r="0.5" fill="#E8392F" opacity="0.55" />}
        {selected && (() => { const q = sqToXY(selected, flipped); return <rect x={q.x} y={q.y} width="1" height="1" fill="#F7F769" opacity="0.6" />; })()}
        {/* coordinates */}
        {Array.from({ length: 8 }, (_, i) => {
          const file = flipped ? FILES[7 - i] : FILES[i];
          const rank = flipped ? i + 1 : 8 - i;
          return (
            <g key={i} fontSize="0.26" fontWeight="700" style={{ pointerEvents: 'none' }}>
              <text x={i + 0.92} y="7.93" textAnchor="end" fill={i % 2 === 0 ? LIGHT_SQ : DARK_SQ} opacity="0.95">{file}</text>
              <text x="0.06" y={i + 0.28} fill={i % 2 === 0 ? DARK_SQ : LIGHT_SQ} opacity="0.95">{rank}</text>
            </g>
          );
        })}
        {pieces.map((p) => (
          <image
            key={p.id}
            href={getPieceDataUri(pieceSet, p.key)}
            x={p.x}
            y={p.y}
            width="1"
            height="1"
            style={{ pointerEvents: 'none' }}
          />
        ))}
        {(dots ?? []).map((d) => {
          const q = sqToXY(d, flipped);
          const [file, rank] = [FILES.indexOf(d[0]), Number(d[1])];
          const occupied = !!board[8 - rank]?.[file];
          return occupied ? (
            <circle key={d} cx={q.x + 0.5} cy={q.y + 0.5} r="0.46" fill="none" stroke="#000" strokeOpacity="0.25" strokeWidth="0.09" style={{ pointerEvents: 'none' }} />
          ) : (
            <circle key={d} cx={q.x + 0.5} cy={q.y + 0.5} r="0.17" fill="#000" fillOpacity="0.25" style={{ pointerEvents: 'none' }} />
          );
        })}
        {arrows.map((a, i) => {
          const f = sqToXY(a.from, flipped);
          const t = sqToXY(a.to, flipped);
          return (
            <line
              key={i}
              x1={f.x + 0.5}
              y1={f.y + 0.5}
              x2={t.x + 0.5}
              y2={t.y + 0.5}
              stroke={a.color}
              strokeWidth="0.2"
              strokeLinecap="round"
              opacity="0.9"
              markerEnd="url(#rv-arrow)"
            />
          );
        })}
        {onSquare && Array.from({ length: 64 }, (_, i) => {
          const x = i % 8;
          const y = Math.floor(i / 8);
          const file = flipped ? 7 - x : x;
          const rank = flipped ? y + 1 : 8 - y;
          const sq = `${FILES[file]}${rank}`;
          return <rect key={`t${i}`} x={x} y={y} width="1" height="1" fill="transparent" style={{ cursor: 'pointer' }} onClick={() => onSquare(sq)} />;
        })}
      </svg>
      {toXY && badgeCls && (
        <div
          className="absolute pointer-events-none"
          style={{
            left: `${((toXY.x + 1) / 8) * 100}%`,
            top: `${(toXY.y / 8) * 100}%`,
            transform: 'translate(-72%, -28%)',
          }}
        >
          <ClassificationBadge cls={badgeCls} size={26} />
        </div>
      )}
    </div>
  );
};

const Graph: React.FC<{ series: number[]; onPick: (ply: number) => void }> = ({ series, onPick }) => {
  const W = 320;
  const H = 90;
  const n = Math.max(1, series.length - 1);
  const pts = series.map((v, i) => `${(i / n) * W},${H - (v / 100) * H}`);
  return (
    <div className="rounded-2xl p-3" style={{ background: CARD }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-24 rounded-lg cursor-pointer"
        style={{ background: '#403D39' }}
        preserveAspectRatio="none"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const frac = (e.clientX - rect.left) / rect.width;
          onPick(Math.round(frac * n));
        }}
        role="img"
        aria-label="Advantage graph. Tap to jump to a move."
      >
        <polygon points={`0,${H} ${pts.join(' ')} ${W},${H}`} fill="#fff" />
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="#888" strokeWidth="1" strokeDasharray="3 3" />
      </svg>
      <div className="text-[11px] mt-1.5 text-center" style={{ color: MUTED }}>Tap the graph to jump to that moment</div>
    </div>
  );
};
