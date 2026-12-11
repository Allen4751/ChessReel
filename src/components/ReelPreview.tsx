import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  BoardArrow,
  MoveBadge,
  MoveOverride,
  ParsedGame,
  ParsedMove,
  ReelSettings,
} from '../lib/chess/types';
import { speakLiveCommentary, stopLiveCommentary } from '../lib/audio/narrator';
import { playSoundCue } from '../lib/audio/sounds';
import { buildTimeline, getFrameStateAtTime } from '../lib/render/animator';
import { getCanvasResolution, renderFrame } from '../lib/render/board';
import { loadPieceImages, type PieceImageMap } from '../lib/render/pieces';

interface ReelPreviewProps {
  game: ParsedGame;
  settings: ReelSettings;
  onToggleOrientation: () => void;
  onToggleSound: () => void;
  onUpdateMoveOverride: (ply: number, patch: MoveOverride) => void;
}

const BADGE_OPTIONS: Array<{ value: MoveBadge | null; label: string }> = [
  { value: null, label: 'None' },
  { value: '!!', label: '!!' },
  { value: '!', label: '!' },
  { value: '!?', label: '!?' },
  { value: '?', label: '?' },
  { value: '??', label: '??' },
];

function formatTime(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((totalSec * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export const ReelPreview: React.FC<ReelPreviewProps> = ({
  game,
  settings,
  onToggleOrientation,
  onToggleSound,
  onUpdateMoveOverride,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const moveListRef = useRef<HTMLDivElement | null>(null);
  const [pieces, setPieces] = useState<PieceImageMap | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTimeMs;
  const lastFiredCueIndexRef = useRef<number>(-1);
  const lastSpokenCueIndexRef = useRef<number>(-1);

  // Quick arrow composer state
  const [arrowFrom, setArrowFrom] = useState('e2');
  const [arrowTo, setArrowTo] = useState('e4');
  const [arrowColor, setArrowColor] = useState<BoardArrow['color']>('green');

  const timeline = useMemo(() => buildTimeline(game, settings), [game, settings]);
  const resolution = useMemo(
    () => getCanvasResolution(settings.aspectRatio),
    [settings.aspectRatio],
  );

  // Load piece images whenever pieceSet changes
  useEffect(() => {
    let mounted = true;
    loadPieceImages(settings.pieceSet).then((loaded) => {
      if (mounted) setPieces(loaded);
    });
    return () => {
      mounted = false;
    };
  }, [settings.pieceSet]);

  // Reset playhead only when a brand-new PGN is loaded
  useEffect(() => {
    setIsPlaying(false);
    stopLiveCommentary();
    setCurrentTimeMs(0);
    currentTimeRef.current = 0;
    lastFiredCueIndexRef.current = -1;
    lastSpokenCueIndexRef.current = -1;
  }, [game.pgn]);

  // Clamp playhead if timeline duration shrinks
  useEffect(() => {
    setCurrentTimeMs((prev) => Math.min(prev, timeline.totalDurationMs));
  }, [timeline.totalDurationMs]);

  useEffect(() => {
    return () => stopLiveCommentary();
  }, []);

  // Deterministic live animation loop + Web Audio + Web Speech narration
  useEffect(() => {
    if (!isPlaying) {
      stopLiveCommentary();
      return;
    }

    let rafId = 0;
    let lastStamp = performance.now();

    const step = (now: number) => {
      const dt = Math.min(100, now - lastStamp);
      lastStamp = now;

      const prev = currentTimeRef.current;
      const next = Math.min(timeline.totalDurationMs, prev + dt);
      currentTimeRef.current = next;

      if (settings.soundEnabled) {
        for (let i = 0; i < timeline.soundCues.length; i++) {
          const cue = timeline.soundCues[i];
          if (cue.timeMs > prev && cue.timeMs <= next && i !== lastFiredCueIndexRef.current) {
            lastFiredCueIndexRef.current = i;
            playSoundCue(cue.kind);
          }
        }
      }

      if (settings.voiceOverEnabled) {
        for (let i = 0; i < timeline.narrationCues.length; i++) {
          const nCue = timeline.narrationCues[i];
          if (
            nCue.timeMs >= prev &&
            nCue.timeMs <= next &&
            i !== lastSpokenCueIndexRef.current
          ) {
            lastSpokenCueIndexRef.current = i;
            speakLiveCommentary(nCue.text, settings.speed);
          }
        }
      }

      setCurrentTimeMs(next);

      if (next >= timeline.totalDurationMs) {
        setIsPlaying(false);
        return;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, settings.soundEnabled, settings.voiceOverEnabled, settings.speed, timeline]);

  const frameState = useMemo(
    () => getFrameStateAtTime(timeline, currentTimeMs),
    [timeline, currentTimeMs],
  );

  // Draw deterministic frame onto Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderFrame(
      ctx,
      resolution.width,
      resolution.height,
      game,
      timeline,
      frameState,
      settings,
      pieces,
    );
  }, [resolution, game, timeline, frameState, settings, pieces]);

  // Keep active move visible in side panel
  useEffect(() => {
    if (frameState.activeMoveIndex < 0 || !moveListRef.current) return;
    const activeEl = moveListRef.current.querySelector(
      `[data-move-idx="${frameState.activeMoveIndex}"]`,
    ) as HTMLElement | null;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [frameState.activeMoveIndex]);

  const jumpToMoveIndex = (idx: number, playAudio = false) => {
    setIsPlaying(false);
    stopLiveCommentary();
    if (idx < 0) {
      const startPos = settings.showIntroCard ? 2100 : 0;
      currentTimeRef.current = startPos;
      setCurrentTimeMs(startPos);
      lastFiredCueIndexRef.current = -1;
      lastSpokenCueIndexRef.current = -1;
      return;
    }
    const clamped = Math.max(0, Math.min(timeline.activeMoves.length - 1, idx));
    const seg = timeline.segments.find(
      (s) => s.type === 'move' && s.moveIndex === clamped,
    );
    if (seg) {
      const settledMs = seg.startMs + (seg.animDurationMs ?? 180);
      currentTimeRef.current = settledMs;
      setCurrentTimeMs(settledMs);
      lastFiredCueIndexRef.current = clamped;
      lastSpokenCueIndexRef.current = clamped;
      if (playAudio && settings.soundEnabled && timeline.soundCues[clamped]) {
        playSoundCue(timeline.soundCues[clamped].kind);
      }
    }
  };

  const handleStepBack = () => {
    if (frameState.activeMoveIndex <= 0) {
      jumpToMoveIndex(-1);
    } else {
      jumpToMoveIndex(frameState.activeMoveIndex - 1, true);
    }
  };

  const handleStepForward = () => {
    if (frameState.activeMoveIndex < timeline.activeMoves.length - 1) {
      jumpToMoveIndex(frameState.activeMoveIndex + 1, true);
    }
  };

  const togglePlay = () => {
    if (currentTimeMs >= timeline.totalDurationMs - 20) {
      currentTimeRef.current = 0;
      setCurrentTimeMs(0);
      lastFiredCueIndexRef.current = -1;
      lastSpokenCueIndexRef.current = -1;
    }
    setIsPlaying((p) => !p);
  };

  const moveRows = useMemo(() => {
    const rows: Array<{
      moveNumber: number;
      white?: { move: ParsedMove; idx: number };
      black?: { move: ParsedMove; idx: number };
    }> = [];

    timeline.activeMoves.forEach((move, idx) => {
      const last = rows[rows.length - 1];
      if (move.color === 'w' || !last || last.black) {
        rows.push({
          moveNumber: move.moveNumber,
          white: move.color === 'w' ? { move, idx } : undefined,
          black: move.color === 'b' ? { move, idx } : undefined,
        });
      } else {
        last.black = { move, idx };
      }
    });
    return rows;
  }, [timeline.activeMoves]);

  const activeMove = frameState.activeMove;
  const isValidSquare = (sq: string) => /^[a-h][1-8]$/.test(sq.trim().toLowerCase());

  const handleAddArrow = () => {
    if (!activeMove) return;
    const f = arrowFrom.trim().toLowerCase();
    const t = arrowTo.trim().toLowerCase();
    if (!isValidSquare(f) || !isValidSquare(t) || f === t) return;
    onUpdateMoveOverride(activeMove.ply, {
      arrows: [...activeMove.arrows, { from: f, to: t, color: arrowColor }],
    });
  };

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-gray-900">2. Preview & Scrub</h2>
          <p className="text-xs text-gray-500 mt-0.5 truncate">
            {settings.whiteDisplayName} vs {settings.blackDisplayName} ·{' '}
            {game.metadata.opening ? `${game.metadata.opening} · ` : ''}
            {timeline.activeMoves.length} moves · {formatTime(timeline.totalDurationMs)}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleOrientation}
            title="Flip board perspective"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Flip ({settings.orientation === 'white' ? 'White' : 'Black'})
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={settings.soundEnabled ? 'Mute preview sound' : 'Unmute preview sound'}
            className="p-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer shrink-0"
          >
            {settings.soundEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4 text-gray-400" />
            )}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        {/* Canvas Video Viewport */}
        <div className="md:col-span-7 flex flex-col items-center">
          <div className="w-full rounded-xl bg-gray-950 p-3 flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={resolution.width}
              height={resolution.height}
              className={`rounded-lg shadow-md max-w-full h-auto ${
                settings.aspectRatio === '9:16' ? 'max-h-[540px] w-auto' : 'w-full'
              }`}
            />
          </div>

          {/* Scrub Timeline Slider */}
          <div className="w-full mt-3 space-y-2">
            <input
              type="range"
              min={0}
              max={timeline.totalDurationMs}
              step={16}
              value={currentTimeMs}
              onChange={(e) => {
                setIsPlaying(false);
                stopLiveCommentary();
                const val = Number(e.target.value);
                currentTimeRef.current = val;
                lastFiredCueIndexRef.current = -1;
                lastSpokenCueIndexRef.current = -1;
                setCurrentTimeMs(val);
              }}
              aria-label="Scrub video timeline"
              className="w-full accent-emerald-700 cursor-pointer"
            />
            <div className="flex items-center justify-between text-xs font-mono text-gray-500">
              <span>{formatTime(currentTimeMs)}</span>
              <span>
                {activeMove
                  ? `Move ${activeMove.moveNumber}${activeMove.color === 'w' ? '.' : '...'} ${activeMove.san}`
                  : frameState.phase === 'intro'
                    ? 'Intro Card'
                    : frameState.phase === 'outro'
                      ? 'Outro Card'
                      : 'Start'}
              </span>
              <span>{formatTime(timeline.totalDurationMs)}</span>
            </div>
          </div>

          {/* Transport Controls */}
          <div className="mt-3 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                stopLiveCommentary();
                currentTimeRef.current = 0;
                lastFiredCueIndexRef.current = -1;
                lastSpokenCueIndexRef.current = -1;
                setCurrentTimeMs(0);
              }}
              aria-label="Jump to start"
              className="p-2.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleStepBack}
              aria-label="Previous move"
              className="p-2.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  Play
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleStepForward}
              aria-label="Next move"
              className="p-2.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => jumpToMoveIndex(timeline.activeMoves.length - 1, true)}
              aria-label="Jump to final move"
              className="p-2.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Move Notation + Selected Move Annotation Editor */}
        <div className="md:col-span-5 flex flex-col gap-3">
          <div className="border border-gray-200 rounded-xl bg-gray-50 flex flex-col h-[340px]">
            <div className="px-4 py-3 border-b border-gray-200 bg-white rounded-t-xl flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-gray-900">Move Notation</h3>
              <span className="text-xs font-mono text-gray-500">
                {game.excitingMovePlies.length} key moments
              </span>
            </div>

            <div
              ref={moveListRef}
              className="flex-1 overflow-y-auto px-2 py-2 divide-y divide-gray-100"
            >
              {moveRows.map((row) => (
                <div
                  key={`${row.moveNumber}-${row.white?.idx ?? 'b'}-${row.black?.idx ?? 'w'}`}
                  className="grid grid-cols-[42px_1fr_1fr] items-center gap-1 py-1 text-xs font-mono"
                >
                  <span className="text-gray-400 pl-2 select-none">
                    {row.moveNumber}.
                  </span>

                  {row.white ? (
                    <button
                      type="button"
                      data-move-idx={row.white.idx}
                      onClick={() => jumpToMoveIndex(row.white!.idx, true)}
                      className={`px-2 py-1.5 rounded-md text-left flex items-center justify-between gap-1 transition-colors cursor-pointer ${
                        frameState.activeMoveIndex === row.white.idx
                          ? 'bg-emerald-700 text-white font-semibold'
                          : row.white.move.isExciting
                            ? 'bg-amber-50 text-gray-900 hover:bg-amber-100'
                            : 'text-gray-800 hover:bg-gray-200/70'
                      }`}
                    >
                      <span>{row.white.move.san}</span>
                      <span className="text-[10px] font-sans font-semibold opacity-80">
                        {row.white.move.badge || (row.white.move.isCheckmate ? '#' : '')}
                      </span>
                    </button>
                  ) : (
                    <span className="px-2 py-1.5 text-gray-300">...</span>
                  )}

                  {row.black ? (
                    <button
                      type="button"
                      data-move-idx={row.black.idx}
                      onClick={() => jumpToMoveIndex(row.black!.idx, true)}
                      className={`px-2 py-1.5 rounded-md text-left flex items-center justify-between gap-1 transition-colors cursor-pointer ${
                        frameState.activeMoveIndex === row.black.idx
                          ? 'bg-emerald-700 text-white font-semibold'
                          : row.black.move.isExciting
                            ? 'bg-amber-50 text-gray-900 hover:bg-amber-100'
                            : 'text-gray-800 hover:bg-gray-200/70'
                      }`}
                    >
                      <span>{row.black.move.san}</span>
                      <span className="text-[10px] font-sans font-semibold opacity-80">
                        {row.black.move.badge || (row.black.move.isCheckmate ? '#' : '')}
                      </span>
                    </button>
                  ) : (
                    <span />
                  )}
                </div>
              ))}
            </div>

            <div className="px-4 py-2 border-t border-gray-200 bg-white rounded-b-xl text-xs text-gray-500 flex items-center justify-between">
              <span>Result: {settings.resultDisplay}</span>
              <span>{game.metadata.date || 'Undated'}</span>
            </div>
          </div>

          {/* Inline Move Badge, Arrow & Caption Editor */}
          <div className="border border-gray-200 rounded-xl bg-gray-50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-900">
                {activeMove
                  ? `Annotate ${activeMove.moveNumber}${activeMove.color === 'w' ? '.' : '...'} ${activeMove.san}`
                  : 'Select a move to annotate'}
              </span>
              {activeMove && activeMove.arrows.length > 0 && (
                <button
                  type="button"
                  onClick={() => onUpdateMoveOverride(activeMove.ply, { arrows: [] })}
                  className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:text-red-700 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear arrows ({activeMove.arrows.length})
                </button>
              )}
            </div>

            {activeMove ? (
              <>
                <div className="flex flex-wrap gap-1">
                  {BADGE_OPTIONS.map((opt) => {
                    const isSelected = (activeMove.badge ?? null) === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() =>
                          onUpdateMoveOverride(activeMove.ply, { badge: opt.value })
                        }
                        className={`px-2.5 py-1 text-xs font-mono font-semibold rounded border transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  value={activeMove.comment ?? ''}
                  onChange={(e) =>
                    onUpdateMoveOverride(activeMove.ply, { comment: e.target.value })
                  }
                  placeholder="Optional move caption shown on video..."
                  maxLength={90}
                  className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-emerald-700 focus:outline-none"
                />

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={arrowFrom}
                    onChange={(e) => setArrowFrom(e.target.value)}
                    maxLength={2}
                    placeholder="f3"
                    aria-label="Arrow from square"
                    className="w-12 rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-mono text-center uppercase"
                  />
                  <span className="text-xs text-gray-400">→</span>
                  <input
                    type="text"
                    value={arrowTo}
                    onChange={(e) => setArrowTo(e.target.value)}
                    maxLength={2}
                    placeholder="h7"
                    aria-label="Arrow to square"
                    className="w-12 rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-mono text-center uppercase"
                  />
                  <select
                    value={arrowColor}
                    onChange={(e) =>
                      setArrowColor(e.target.value as BoardArrow['color'])
                    }
                    aria-label="Arrow color"
                    className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800"
                  >
                    <option value="green">Green</option>
                    <option value="red">Red</option>
                    <option value="amber">Amber</option>
                    <option value="blue">Blue</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddArrow}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 cursor-pointer ml-auto whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" />
                    Arrow
                  </button>
                </div>
              </>
            ) : (
              <p className="text-xs text-gray-500">
                Click any move above to add !! / ? badges, tactical arrows, or on-screen captions.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
