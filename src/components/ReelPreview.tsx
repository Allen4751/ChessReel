import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  GraduationCap,
  List,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  Plus,
  Shield,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AnnotationColor,
  CoachGameReport,
  MoveBadge,
  MoveOverride,
  ParsedGame,
  ParsedMove,
  ReelSettings,
} from '../lib/chess/types';
import {
  ensureSoundPackLoaded,
  playSoundCue,
  startPreviewMusic,
  stopPreviewMusic,
  updatePreviewMusicVolume,
} from '../lib/audio/sounds';
import { speakCoachText, stopCoachSpeech } from '../lib/coach/coachVoice';
import { triggerHapticImpact } from '../lib/native/bridge';
import { buildTimeline, getFrameStateAtTime } from '../lib/render/animator';
import {
  getBoardLayout,
  getCanvasResolution,
  loadWatermarkLogo,
  renderFrame,
} from '../lib/render/board';
import { loadPieceImages, type PieceImageMap } from '../lib/render/pieces';
import { CoachReviewBanner, describeQuickMove } from './CoachReviewBanner';

interface ReelPreviewProps {
  game: ParsedGame;
  settings: ReelSettings;
  onToggleOrientation: () => void;
  onToggleSound: () => void;
  onUpdateMoveOverride: (ply: number, patch: MoveOverride) => void;
  variant?: 'desktop' | 'mobile-pinned';
  sheetExpanded?: boolean;
  jumpRequest?: { ply: number; token: number } | null;
  onActivePlyChange?: (ply: number | null) => void;
  coachReport?: CoachGameReport | null;
  isCoachAnalyzing?: boolean;
  reviewMode?: boolean;
  onToggleReviewMode?: (next?: boolean) => void;
  onRunCoachReview?: () => void;
}

const BADGE_OPTIONS: Array<{ value: MoveBadge | null; label: string }> = [
  { value: null, label: 'None' },
  { value: '!!', label: '!!' },
  { value: '!', label: '!' },
  { value: '!?', label: '!?' },
  { value: '?', label: '?' },
  { value: '??', label: '??' },
];

const ANNOTATION_SWATCHES: Array<{ id: AnnotationColor; label: string; dot: string }> = [
  { id: 'green', label: 'Green', dot: '#22C55E' },
  { id: 'red', label: 'Red', dot: '#EF4444' },
  { id: 'amber', label: 'Amber', dot: '#F59E0B' },
  { id: 'blue', label: 'Blue', dot: '#3B82F6' },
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
  variant = 'desktop',
  sheetExpanded = false,
  jumpRequest = null,
  onActivePlyChange,
  coachReport = null,
  isCoachAnalyzing = false,
  reviewMode = false,
  onToggleReviewMode,
  onRunCoachReview,
}) => {
  const isMobilePinned = variant === 'mobile-pinned';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const moveListRef = useRef<HTMLDivElement | null>(null);
  const [pieces, setPieces] = useState<PieceImageMap | null>(null);
  const [logoImage, setLogoImage] = useState<HTMLImageElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTimeMs;
  const lastFiredCueIndexRef = useRef<number>(-1);
  /** Token of the last external jump request we acted on, so re-renders never replay it. */
  const handledJumpTokenRef = useRef<number | null>(null);
  const lastScrubMoveIdxRef = useRef<number>(-1);
  const [stageFitSize, setStageFitSize] = useState<{ w: number; h: number } | null>(null);

  // Coach voice state
  // Spoken coaching is opt-in: it never starts by itself unless the user turned it on before.
  const [coachVoiceEnabled, setCoachVoiceEnabledState] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('chessreel.coachVoice') === 'on';
    } catch {
      return false;
    }
  });
  const setCoachVoiceEnabled = useCallback((value: boolean) => {
    setCoachVoiceEnabledState(value);
    try {
      window.localStorage.setItem('chessreel.coachVoice', value ? 'on' : 'off');
    } catch {
      // storage unavailable: choice just lasts for this session
    }
  }, []);
  const [isCoachSpeaking, setIsCoachSpeaking] = useState(false);

  // Preview creator helpers
  const [showSafeZones, setShowSafeZones] = useState(false);
  const [drawMode, setDrawMode] = useState(false);
  const [justCopiedFen, setJustCopiedFen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showMobileMoves, setShowMobileMoves] = useState(false);

  // Quick arrow / square annotation state
  const [arrowFrom, setArrowFrom] = useState('e2');
  const [arrowTo, setArrowTo] = useState('e4');
  const [arrowColor, setArrowColor] = useState<AnnotationColor>('green');

  // Pointer drag state for drawing arrows OR touch swipe scrubbing on mobile
  const [dragOriginSquare, setDragOriginSquare] = useState<string | null>(null);
  const [dragHoverSquare, setDragHoverSquare] = useState<string | null>(null);
  const isDrawingPointerRef = useRef(false);
  const touchGestureRef = useRef<{
    startX: number;
    startY: number;
    startTimeMs: number;
    moved: boolean;
    pointerId: number;
  } | null>(null);
  const lastTapRef = useRef<{ at: number; normX: number }>({ at: 0, normX: 0.5 });
  const singleTapTimerRef = useRef<number | null>(null);

  const timeline = useMemo(() => buildTimeline(game, settings), [game, settings]);
  const resolution = useMemo(
    () => getCanvasResolution(settings.aspectRatio, '1080p'),
    [settings.aspectRatio],
  );
  const boardLayout = useMemo(
    () => getBoardLayout(resolution.width, resolution.height, settings.showEvalBar),
    [resolution.width, resolution.height, settings.showEvalBar],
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

  // Load watermark logo whenever data URL changes
  useEffect(() => {
    let mounted = true;
    loadWatermarkLogo(settings.watermarkLogoDataUrl).then((img) => {
      if (mounted) setLogoImage(img);
    });
    return () => {
      mounted = false;
    };
  }, [settings.watermarkLogoDataUrl]);

  // Reset playhead only when a brand-new PGN is loaded
  useEffect(() => {
    setIsPlaying(false);
    stopPreviewMusic();
    setCurrentTimeMs(0);
    currentTimeRef.current = 0;
    lastFiredCueIndexRef.current = -1;
    lastScrubMoveIdxRef.current = -1;
  }, [game.pgn]);

  // Clamp playhead if timeline duration shrinks
  useEffect(() => {
    setCurrentTimeMs((prev) => Math.min(prev, timeline.totalDurationMs));
  }, [timeline.totalDurationMs]);

  useEffect(() => {
    if (settings.soundEnabled) {
      void ensureSoundPackLoaded(settings.soundPack);
    }
  }, [settings.soundEnabled, settings.soundPack]);

  useEffect(() => {
    return () => {
      stopPreviewMusic();
      void stopCoachSpeech();
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
    };
  }, []);

  // Sync live background music while playing
  useEffect(() => {
    if (!isPlaying || settings.musicTrack === 'none' || settings.musicVolume <= 0) {
      stopPreviewMusic();
      return;
    }
    startPreviewMusic(settings.musicTrack, settings.musicVolume, currentTimeRef.current / 1000);
    return () => stopPreviewMusic();
  }, [isPlaying, settings.musicTrack, settings.customMusicName]);

  useEffect(() => {
    if (isPlaying) {
      updatePreviewMusicVolume(settings.musicVolume);
    }
  }, [isPlaying, settings.musicVolume]);

  // Deterministic live animation loop + Web Audio SFX
  useEffect(() => {
    if (!isPlaying) {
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

      if (settings.soundEnabled && settings.sfxVolume > 0) {
        for (let i = 0; i < timeline.soundCues.length; i++) {
          const cue = timeline.soundCues[i];
          if (cue.timeMs > prev && cue.timeMs <= next && i !== lastFiredCueIndexRef.current) {
            lastFiredCueIndexRef.current = i;
            playSoundCue(cue.kind, settings.sfxVolume, settings.soundPack);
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
  }, [isPlaying, settings.soundEnabled, settings.sfxVolume, settings.soundPack, timeline]);

  const frameState = useMemo(
    () => getFrameStateAtTime(timeline, currentTimeMs),
    [timeline, currentTimeMs],
  );

  // Board-first ResizeObserver: keeps 9:16 video 100% wide on mobile without side gaps while never clipping squares
  useEffect(() => {
    if (!isMobilePinned && !isFullscreen) {
      setStageFitSize(null);
      return;
    }
    const el = stageBoxRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const availW = Math.max(100, Math.floor(rect.width));
      const availH = Math.max(100, Math.floor(rect.height));

      if (settings.aspectRatio === '9:16') {
        const fullHeightAtWidth = Math.round(availW * (resolution.height / resolution.width));
        const coreHeightAtWidth = Math.round(availW * (1292 / 1080));

        if (availH >= coreHeightAtWidth) {
          setStageFitSize((prev) =>
            prev && prev.w === availW && prev.h === fullHeightAtWidth
              ? prev
              : { w: availW, h: fullHeightAtWidth },
          );
          return;
        }

        // Short landscape / tall-drawer fallback: fit core board + player bars cleanly inside availH
        const scale = Math.min(availW / resolution.width, availH / 1292);
        const w = Math.max(100, Math.floor(resolution.width * scale));
        const h = Math.max(100, Math.floor(resolution.height * scale));
        setStageFitSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
        return;
      }

      const scale = Math.min(availW / resolution.width, availH / resolution.height);
      const w = Math.max(100, Math.floor(resolution.width * scale));
      const h = Math.max(100, Math.floor(resolution.height * scale));
      setStageFitSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [isMobilePinned, isFullscreen, settings.aspectRatio, resolution.width, resolution.height, sheetExpanded]);

  // Haptic pulse when scrubbing across moves manually
  useEffect(() => {
    if (isPlaying) {
      lastScrubMoveIdxRef.current = frameState.activeMoveIndex;
      return;
    }
    if (frameState.activeMoveIndex !== lastScrubMoveIdxRef.current) {
      lastScrubMoveIdxRef.current = frameState.activeMoveIndex;
      if (isMobilePinned && frameState.activeMoveIndex >= 0) {
        void triggerHapticImpact('light');
      }
    }
  }, [frameState.activeMoveIndex, isPlaying, isMobilePinned]);

  // Draw deterministic frame onto Canvas (showing ephemeral Coach best/threat arrows in Review Mode)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const curMove = frameState.activeMove;
    const coachAnalysis =
      reviewMode && curMove && coachReport ? coachReport.moves[curMove.ply] : undefined;

    // In Review Mode every graded move gets its Chess.com-style badge on the board, plus the
    // Coach's best-move / threat arrows when the move has none of its own.
    const needsCoachOverlay =
      curMove &&
      coachAnalysis &&
      ((curMove.badge === undefined && coachAnalysis.badge !== undefined) ||
        (curMove.arrows.length === 0 && coachAnalysis.coachArrows.length > 0));
    const renderFrameState =
      curMove && coachAnalysis && needsCoachOverlay
        ? {
            ...frameState,
            activeMove: {
              ...curMove,
              badge: curMove.badge ?? coachAnalysis.badge,
              arrows: curMove.arrows.length > 0 ? curMove.arrows : coachAnalysis.coachArrows,
            },
          }
        : frameState;

    renderFrame(
      ctx,
      resolution.width,
      resolution.height,
      game,
      timeline,
      renderFrameState,
      settings,
      pieces,
      logoImage,
    );
  }, [resolution, game, timeline, frameState, settings, pieces, logoImage, reviewMode, coachReport]);

  useEffect(() => {
    if (!reviewMode || !coachVoiceEnabled) {
      void stopCoachSpeech();
      setIsCoachSpeaking(false);
    }
  }, [reviewMode, coachVoiceEnabled]);

  useEffect(() => {
    const silence = () => {
      void stopCoachSpeech();
      setIsCoachSpeaking(false);
    };
    const onVisibility = () => {
      if (document.hidden) silence();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', silence);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', silence);
      void stopCoachSpeech();
    };
  }, []);

  // The main speaker button is a master mute: it also silences the coach immediately.
  const handleMasterSound = useCallback(() => {
    if (settings.soundEnabled) {
      void stopCoachSpeech();
      setIsCoachSpeaking(false);
      setCoachVoiceEnabled(false);
    }
    onToggleSound();
  }, [settings.soundEnabled, onToggleSound, setCoachVoiceEnabled]);

  const speakMoveNow = useCallback(
    (move: ParsedMove | null, force = false) => {
      if (!force && (!coachVoiceEnabled || !reviewMode)) return;
      if (!move) {
        if (force) {
          void speakCoachText('Starting position. Tap next to begin reviewing the game.', {
            onStart: () => setIsCoachSpeaking(true),
            onEnd: () => setIsCoachSpeaking(false),
          });
        }
        return;
      }
      const analysis = coachReport?.moves[move.ply];
      const text = analysis
        ? `${analysis.headline}. ${analysis.explanation}`
        : (() => {
            const quick = describeQuickMove(move);
            return `${quick.headline}. ${quick.explanation}`;
          })();
      void speakCoachText(text, {
        onStart: () => setIsCoachSpeaking(true),
        onEnd: () => setIsCoachSpeaking(false),
      });
    },
    [coachVoiceEnabled, reviewMode, coachReport],
  );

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

  const jumpToMoveIndex = useCallback(
    (idx: number, playAudio = false) => {
      setIsPlaying(false);
      if (idx < 0) {
        const initSeg = timeline.segments.find((s) => s.type === 'initial-pause');
        const startPos = initSeg ? initSeg.startMs : 0;
        currentTimeRef.current = startPos;
        setCurrentTimeMs(startPos);
        lastFiredCueIndexRef.current = -1;
        return;
      }
      const clamped = Math.max(0, Math.min(timeline.activeMoves.length - 1, idx));
      const seg = timeline.segments.find(
        (s) => s.type === 'move' && s.moveIndex === clamped,
      );
      if (seg) {
        const settledMs = seg.startMs + (seg.animDurationMs ?? 110);
        currentTimeRef.current = settledMs;
        setCurrentTimeMs(settledMs);
        lastFiredCueIndexRef.current = clamped;
        if (playAudio && settings.soundEnabled && settings.sfxVolume > 0 && timeline.soundCues[clamped]) {
          playSoundCue(timeline.soundCues[clamped].kind, settings.sfxVolume, settings.soundPack);
        }
        if (playAudio) {
          const targetMove = timeline.activeMoves[clamped] ?? null;
          speakMoveNow(targetMove, false);
        }
      }
    },
    [settings.soundEnabled, settings.sfxVolume, settings.soundPack, timeline, speakMoveNow],
  );

  // Sync external Coach jump requests (key moments, eval graph taps)
  useEffect(() => {
    if (!jumpRequest) return;
    // jumpToMoveIndex's identity changes whenever sound/voice/timeline settings change; without
    // this guard every such change re-ran the old request and yanked the playhead back.
    if (handledJumpTokenRef.current === jumpRequest.token) return;
    const idx = timeline.activeMoves.findIndex((m) => m.ply === jumpRequest.ply);
    if (idx >= 0) {
      handledJumpTokenRef.current = jumpRequest.token;
      jumpToMoveIndex(idx, true);
    }
  }, [jumpRequest, timeline.activeMoves, jumpToMoveIndex]);

  const handleStepBack = useCallback(() => {
    void triggerHapticImpact('light');
    if (frameState.activeMoveIndex <= 0) {
      jumpToMoveIndex(-1);
      if (reviewMode && coachVoiceEnabled) {
        void stopCoachSpeech();
      }
    } else {
      jumpToMoveIndex(frameState.activeMoveIndex - 1, true);
    }
  }, [frameState.activeMoveIndex, jumpToMoveIndex, reviewMode, coachVoiceEnabled]);

  const handleStepForward = useCallback(() => {
    void triggerHapticImpact('light');
    if (frameState.activeMoveIndex < timeline.activeMoves.length - 1) {
      jumpToMoveIndex(frameState.activeMoveIndex + 1, true);
    }
  }, [frameState.activeMoveIndex, timeline.activeMoves.length, jumpToMoveIndex]);

  const togglePlay = useCallback(() => {
    void triggerHapticImpact('light');
    void stopCoachSpeech();
    if (currentTimeRef.current >= timeline.totalDurationMs - 20) {
      currentTimeRef.current = 0;
      setCurrentTimeMs(0);
      lastFiredCueIndexRef.current = -1;
    }
    setIsPlaying((p) => !p);
  }, [timeline.totalDurationMs]);

  // Global Keyboard Shortcuts (Space, ArrowLeft/Right, Home/End, F, M)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleStepBack();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleStepForward();
      } else if (e.code === 'Home') {
        e.preventDefault();
        setIsPlaying(false);
        currentTimeRef.current = 0;
        lastFiredCueIndexRef.current = -1;
        setCurrentTimeMs(0);
      } else if (e.code === 'End') {
        e.preventDefault();
        jumpToMoveIndex(timeline.activeMoves.length - 1, true);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        onToggleOrientation();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleMasterSound();
      } else if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        setIsFullscreen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePlay,
    handleStepBack,
    handleStepForward,
    jumpToMoveIndex,
    timeline.activeMoves.length,
    onToggleOrientation,
    handleMasterSound,
    isFullscreen,
  ]);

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

  useEffect(() => {
    onActivePlyChange?.(activeMove ? activeMove.ply : null);
  }, [activeMove?.ply, onActivePlyChange]);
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

  const handleCopyFen = async () => {
    const fen = activeMove ? activeMove.fenAfter : game.initialFen;
    try {
      await navigator.clipboard.writeText(fen);
      setJustCopiedFen(true);
      window.setTimeout(() => setJustCopiedFen(false), 1800);
    } catch {
      // Fallback ignored in restricted environments
    }
  };

  // Interactive pointer mapping onto chess squares
  const pointerToSquare = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const scaleX = resolution.width / rect.width;
    const scaleY = resolution.height / rect.height;
    const cx = (clientX - rect.left) * scaleX;
    const cy = (clientY - rect.top) * scaleY;

    const { boardX, boardY, boardSize, sqSize } = boardLayout;
    if (cx < boardX || cx >= boardX + boardSize || cy < boardY || cy >= boardY + boardSize) {
      return null;
    }

    const visualCol = Math.floor((cx - boardX) / sqSize);
    const visualRow = Math.floor((cy - boardY) / sqSize);
    const flipped = settings.orientation === 'black';
    const col = flipped ? 7 - visualCol : visualCol;
    const row = flipped ? 7 - visualRow : visualRow;

    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return `${String.fromCharCode(97 + col)}${8 - row}`;
  };

  const squareToPercentCenter = (sq: string): { x: number; y: number } | null => {
    if (!isValidSquare(sq)) return null;
    const col = sq.charCodeAt(0) - 97;
    const row = 8 - Number(sq[1]);
    const flipped = settings.orientation === 'black';
    const visualCol = flipped ? 7 - col : col;
    const visualRow = flipped ? 7 - row : row;
    const { boardX, boardY, sqSize } = boardLayout;
    const px = boardX + (visualCol + 0.5) * sqSize;
    const py = boardY + (visualRow + 0.5) * sqSize;
    return {
      x: (px / resolution.width) * 100,
      y: (py / resolution.height) * 100,
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const isRightClick = e.button === 2;
    if ((drawMode || isRightClick) && activeMove && frameState.phase === 'board') {
      const sq = pointerToSquare(e.clientX, e.clientY);
      if (!sq) return;
      e.preventDefault();
      isDrawingPointerRef.current = true;
      setDragOriginSquare(sq);
      setDragHoverSquare(sq);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Touch / pointer gesture tracking for tap play/pause, double-tap ±1, & swipe scrub
    if (e.button === 0) {
      touchGestureRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startTimeMs: currentTimeRef.current,
        moved: false,
        pointerId: e.pointerId,
      };
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isDrawingPointerRef.current) {
      const sq = pointerToSquare(e.clientX, e.clientY);
      if (sq && sq !== dragHoverSquare) {
        setDragHoverSquare(sq);
      }
      return;
    }

    const gesture = touchGestureRef.current;
    if (!gesture) return;
    const dx = e.clientX - gesture.startX;
    const dy = e.clientY - gesture.startY;
    if (!gesture.moved && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy)) {
      gesture.moved = true;
      setIsPlaying(false);
    }
    if (gesture.moved) {
      const canvasRect = canvasRef.current?.getBoundingClientRect();
      const swipeSpan = Math.max(180, canvasRect?.width ?? 260);
      const deltaMs = (dx / swipeSpan) * Math.min(timeline.totalDurationMs, 14000);
      const clamped = Math.max(
        0,
        Math.min(timeline.totalDurationMs, gesture.startTimeMs + deltaMs),
      );
      currentTimeRef.current = clamped;
      lastFiredCueIndexRef.current = -1;
      setCurrentTimeMs(clamped);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isDrawingPointerRef.current) {
      isDrawingPointerRef.current = false;
      const endSq = pointerToSquare(e.clientX, e.clientY) ?? dragHoverSquare;
      const startSq = dragOriginSquare;
      setDragOriginSquare(null);
      setDragHoverSquare(null);

      if (!activeMove || !startSq || !endSq) return;

      if (startSq === endSq) {
        const exists = activeMove.squareMarks.some(
          (m) => m.square === startSq && m.color === arrowColor,
        );
        const filtered = activeMove.squareMarks.filter((m) => m.square !== startSq);
        onUpdateMoveOverride(activeMove.ply, {
          squareMarks: exists ? filtered : [...filtered, { square: startSq, color: arrowColor }],
        });
      } else {
        const exists = activeMove.arrows.some(
          (a) => a.from === startSq && a.to === endSq && a.color === arrowColor,
        );
        const filtered = activeMove.arrows.filter(
          (a) => !(a.from === startSq && a.to === endSq),
        );
        onUpdateMoveOverride(activeMove.ply, {
          arrows: exists
            ? filtered
            : [...filtered, { from: startSq, to: endSq, color: arrowColor }],
        });
      }
      return;
    }

    const gesture = touchGestureRef.current;
    touchGestureRef.current = null;
    if (!gesture || gesture.moved) return;

    // Single tap vs double-tap left/right step
    const rect = canvasRef.current?.getBoundingClientRect();
    const normX = rect && rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
    const now = Date.now();
    if (now - lastTapRef.current.at < 260) {
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      lastTapRef.current = { at: 0, normX };
      if (normX < 0.36) {
        handleStepBack();
      } else if (normX > 0.64) {
        handleStepForward();
      } else {
        togglePlay();
      }
    } else {
      lastTapRef.current = { at: now, normX };
      if (singleTapTimerRef.current !== null) {
        window.clearTimeout(singleTapTimerRef.current);
      }
      singleTapTimerRef.current = window.setTimeout(() => {
        singleTapTimerRef.current = null;
        togglePlay();
      }, 210);
    }
  };

  const dragStartPct = dragOriginSquare ? squareToPercentCenter(dragOriginSquare) : null;
  const dragEndPct = dragHoverSquare ? squareToPercentCenter(dragHoverSquare) : null;

  const renderMoveNotationAndEditor = () => (
    <div className="flex flex-col gap-3">
      <div className={`border border-gray-200 rounded-xl bg-gray-50 flex flex-col ${isMobilePinned ? 'h-[240px]' : 'h-[340px]'}`}>
        <div className="px-4 py-2.5 border-b border-gray-200 bg-white rounded-t-xl flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-gray-900">Move Notation</h3>
          <span className="text-xs font-mono tabular-nums text-gray-500">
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
              className="grid grid-cols-[42px_1fr_1fr] items-center gap-1 py-1 text-xs font-mono tabular-nums"
            >
              <span className="text-gray-400 pl-2 select-none">
                {row.moveNumber}.
              </span>

              {row.white ? (
                <button
                  type="button"
                  data-move-idx={row.white.idx}
                  onClick={() => jumpToMoveIndex(row.white!.idx, true)}
                  className={`min-h-[36px] px-2 py-1.5 rounded-md text-left flex items-center justify-between gap-1 transition-colors cursor-pointer ${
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
                  className={`min-h-[36px] px-2 py-1.5 rounded-md text-left flex items-center justify-between gap-1 transition-colors cursor-pointer ${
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

        <div className="px-4 py-2 border-t border-gray-200 bg-white rounded-b-xl text-xs text-gray-500 flex items-center justify-between gap-2">
          <span className="truncate">
            Result: {settings.resultDisplay} · {game.metadata.date || 'Undated'}
          </span>
          <button
            type="button"
            onClick={handleCopyFen}
            className="inline-flex items-center gap-1 min-h-[32px] text-[11px] font-semibold text-gray-700 hover:text-emerald-700 cursor-pointer whitespace-nowrap shrink-0"
          >
            {justCopiedFen ? (
              <>
                <Check className="w-3 h-3 text-emerald-700" />
                Copied FEN
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                Copy FEN
              </>
            )}
          </button>
        </div>
      </div>

      {/* Inline Move Badge, Arrow, Square Highlight & Caption Editor */}
      <div className="border border-gray-200 rounded-xl bg-gray-50 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-gray-900 truncate">
            {activeMove
              ? `Annotate ${activeMove.moveNumber}${activeMove.color === 'w' ? '.' : '...'} ${activeMove.san}`
              : 'Select a move to annotate'}
          </span>
          {activeMove &&
            (activeMove.arrows.length > 0 || activeMove.squareMarks.length > 0) && (
              <button
                type="button"
                onClick={() =>
                  onUpdateMoveOverride(activeMove.ply, {
                    arrows: [],
                    squareMarks: [],
                  })
                }
                className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:text-red-700 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                Clear ({activeMove.arrows.length + activeMove.squareMarks.length})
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
                    className={`min-h-[36px] px-2.5 py-1 text-xs font-mono font-semibold rounded border transition-colors cursor-pointer ${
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
              className="w-full min-h-[38px] rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900 focus:border-emerald-700 focus:outline-none"
            />

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1 mr-1">
                {ANNOTATION_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => setArrowColor(sw.id)}
                    aria-label={`${sw.label} annotation color`}
                    title={`${sw.label} arrows & marks`}
                    className={`w-6 h-6 rounded-full border-2 cursor-pointer transition-transform ${
                      arrowColor === sw.id
                        ? 'border-gray-900 scale-110'
                        : 'border-white shadow-xs opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: sw.dot }}
                  />
                ))}
              </div>

              <input
                type="text"
                value={arrowFrom}
                onChange={(e) => setArrowFrom(e.target.value)}
                maxLength={2}
                placeholder="f3"
                aria-label="Arrow from square"
                className="w-11 min-h-[34px] rounded-md border border-gray-300 bg-white px-1.5 py-1 text-xs font-mono text-center uppercase"
              />
              <span className="text-xs text-gray-400">→</span>
              <input
                type="text"
                value={arrowTo}
                onChange={(e) => setArrowTo(e.target.value)}
                maxLength={2}
                placeholder="h7"
                aria-label="Arrow to square"
                className="w-11 min-h-[34px] rounded-md border border-gray-300 bg-white px-1.5 py-1 text-xs font-mono text-center uppercase"
              />
              <button
                type="button"
                onClick={handleAddArrow}
                className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-md bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 cursor-pointer ml-auto whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                Arrow
              </button>
            </div>
          </>
        ) : (
          <p className="text-xs text-gray-500">
            Select or play a move above to add badges, captions, or draw arrows directly on the board.
          </p>
        )}
      </div>
    </div>
  );

  const useFluidFit = isMobilePinned || isFullscreen;

  const canvasViewport = (
    <div
      style={useFluidFit && stageFitSize ? { width: stageFitSize.w, height: stageFitSize.h } : undefined}
      className={`relative inline-flex items-center justify-center shrink-0 ${
        useFluidFit
          ? ''
          : settings.aspectRatio === '9:16'
            ? 'w-full max-w-[440px] max-h-[min(78vh,680px)] overflow-hidden rounded-xl shadow-md'
            : 'w-full'
      }`}
    >
      <div className={useFluidFit ? 'relative w-full h-full' : 'relative w-full shrink-0'}>
        <canvas
          ref={canvasRef}
          width={resolution.width}
          height={resolution.height}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
          className={`touch-none select-none ${
            useFluidFit
              ? 'w-full h-full block'
              : settings.aspectRatio === '9:16'
                ? 'w-full h-auto block'
                : 'w-full h-auto max-h-[min(74vh,580px)] object-contain rounded-xl shadow-md'
          } ${drawMode && activeMove ? 'cursor-crosshair' : 'cursor-pointer'}`}
        />

        {/* Live SVG Preview of Dragged Arrow */}
        {dragStartPct && dragEndPct && dragOriginSquare !== dragHoverSquare && (
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 w-full h-full"
          >
            <line
              x1={dragStartPct.x}
              y1={dragStartPct.y}
              x2={dragEndPct.x}
              y2={dragEndPct.y}
              stroke={ANNOTATION_SWATCHES.find((s) => s.id === arrowColor)?.dot ?? '#22C55E'}
              strokeWidth="1.6"
              strokeOpacity="0.85"
              strokeLinecap="round"
            />
          </svg>
        )}

        {/* Preview-only TikTok / Reels / Shorts Safe Zone Guides */}
        {showSafeZones && (
          <div className="pointer-events-none absolute inset-0 rounded-lg overflow-hidden">
            {settings.aspectRatio === '9:16' ? (
              <>
                <div className="absolute inset-x-0 top-0 h-[10%] bg-amber-500/15 border-b border-dashed border-amber-400/80 flex items-end justify-center pb-1">
                  <span className="text-[10px] font-semibold text-amber-200 tracking-wide">
                    Platform Top UI
                  </span>
                </div>
                <div className="absolute right-0 bottom-[21%] w-[16%] h-[42%] bg-amber-500/15 border-l border-t border-b border-dashed border-amber-400/80 flex items-center justify-center">
                  <span className="text-[9px] font-semibold text-amber-200 -rotate-90 whitespace-nowrap">
                    Like / Share Rail
                  </span>
                </div>
                <div className="absolute inset-x-0 bottom-0 h-[19%] bg-amber-500/15 border-t border-dashed border-amber-400/80 flex items-start justify-center pt-1.5">
                  <span className="text-[10px] font-semibold text-amber-200 tracking-wide">
                    Caption &amp; Sound Bar Zone
                  </span>
                </div>
              </>
            ) : (
              <div className="absolute inset-[6%] border border-dashed border-amber-400/80 rounded flex items-start justify-end p-1.5">
                <span className="text-[10px] font-semibold text-amber-200 bg-black/50 px-1.5 py-0.5 rounded">
                  16:9 Action Safe Margin
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (isMobilePinned || isFullscreen) {
    return (
      <div
        className={
          isFullscreen
            ? 'fixed inset-0 z-50 bg-white text-gray-900 px-0 pt-safe pb-safe flex flex-col'
            : 'h-full min-h-0 bg-white text-gray-900 px-0 pt-1 pb-1 flex flex-col'
        }
      >
        {/* Compact Top Stage Info + Quick Buttons */}
        <div className="flex items-center justify-between gap-2 px-2.5 pb-1 shrink-0">
          <div className="min-w-0 flex items-center gap-1.5 text-[11px] text-gray-500 truncate">
            <span className="font-semibold text-gray-900 truncate">
              {settings.whiteDisplayName} vs {settings.blackDisplayName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-gray-500 shrink-0">
              {settings.speed}x
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                void triggerHapticImpact('light');
                const next = !reviewMode;
                onToggleReviewMode?.(next);
                if (next) {
                  setIsPlaying(false);
                } else {
                  void stopCoachSpeech();
                }
              }}
              aria-label="Toggle Coach Review mode"
              className={`min-h-[30px] px-2 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors border ${
                reviewMode
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-gray-50 text-emerald-800 border-emerald-200 hover:bg-emerald-50'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              Review
            </button>
            <button
              type="button"
              onClick={() => setDrawMode((v) => !v)}
              aria-label="Draw arrows on board"
              className={`min-h-[30px] px-2 rounded-lg text-[11px] font-medium flex items-center gap-1 cursor-pointer transition-colors border ${
                drawMode
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              <Pencil className="w-3 h-3" />
              {drawMode ? 'Draw' : 'Arrows'}
            </button>
            <button
              type="button"
              onClick={() => setShowSafeZones((v) => !v)}
              aria-label="Toggle platform safe zones"
              className={`min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg cursor-pointer transition-colors border ${
                showSafeZones
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowMobileMoves((v) => !v)}
              aria-label="Toggle move list and annotations"
              className={`min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg cursor-pointer transition-colors border ${
                showMobileMoves
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              aria-label={isFullscreen ? 'Exit fullscreen preview' : 'Expand preview'}
              className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100 cursor-pointer"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Chess.com-style Horizontal Move Strip + Talking Coach Speech Bubble */}
        {reviewMode && (
          <CoachReviewBanner
            moves={timeline.activeMoves}
            activeMove={activeMove}
            report={coachReport}
            isAnalyzing={isCoachAnalyzing}
            voiceEnabled={coachVoiceEnabled}
            isSpeaking={isCoachSpeaking}
            onToggleVoice={() => {
              const next = !coachVoiceEnabled;
              if (!next) {
                void stopCoachSpeech();
                setIsCoachSpeaking(false);
              }
              setCoachVoiceEnabled(next);
            }}
            onReplaySpeech={() => speakMoveNow(activeMove, true)}
            onSelectPly={(ply) => {
              if (ply === null) {
                jumpToMoveIndex(-1);
                void stopCoachSpeech();
                return;
              }
              const idx = timeline.activeMoves.findIndex((m) => m.ply === ply);
              if (idx >= 0) jumpToMoveIndex(idx, true);
            }}
            onRunCoach={() => onRunCoachReview?.()}
          />
        )}

        {/* Edge-to-Edge Full-Width Stage Box (no side margins) */}
        <div
          ref={stageBoxRef}
          className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden"
        >
          {canvasViewport}
        </div>

        {/* Compact Scrubber + Transport Controls */}
        <div className="pt-1 px-2.5 space-y-0.5 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono tabular-nums text-gray-500 w-10">
              {formatTime(currentTimeMs)}
            </span>
            <input
              type="range"
              min={0}
              max={timeline.totalDurationMs}
              step={16}
              value={currentTimeMs}
              onChange={(e) => {
                setIsPlaying(false);
                const val = Number(e.target.value);
                currentTimeRef.current = val;
                lastFiredCueIndexRef.current = -1;
                setCurrentTimeMs(val);
              }}
              aria-label="Scrub video timeline"
              className="flex-1 h-6 accent-emerald-700 cursor-pointer"
            />
            <span className="text-[11px] font-mono tabular-nums text-gray-500 w-10 text-right">
              {formatTime(timeline.totalDurationMs)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onToggleOrientation}
                aria-label="Flip board"
                className="min-w-[38px] min-h-[38px] sm:min-w-[42px] sm:min-h-[42px] flex items-center justify-center rounded-xl bg-white border border-gray-200 text-gray-700 active:bg-gray-100 cursor-pointer"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleMasterSound}
                aria-label={settings.soundEnabled ? 'Mute sound' : 'Unmute sound'}
                className="min-w-[38px] min-h-[38px] sm:min-w-[42px] sm:min-h-[42px] flex items-center justify-center rounded-xl bg-white border border-gray-200 text-gray-700 active:bg-gray-100 cursor-pointer"
              >
                {settings.soundEnabled ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4 text-gray-400" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleStepBack}
                aria-label="Previous move"
                className={`${
                  reviewMode ? 'px-3 gap-1' : 'min-w-[38px] sm:min-w-[42px]'
                } min-h-[38px] sm:min-h-[42px] flex items-center justify-center rounded-xl bg-white border border-gray-200 text-gray-800 text-xs font-semibold active:bg-gray-100 cursor-pointer`}
              >
                <ChevronLeft className="w-4 h-4" />
                {reviewMode && <span>Back</span>}
              </button>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                className={`${
                  reviewMode ? 'min-w-[52px] px-2.5' : 'min-w-[78px] sm:min-w-[92px] px-3 sm:px-4'
                } min-h-[38px] sm:min-h-[42px] rounded-xl ${
                  reviewMode ? 'bg-gray-100 text-gray-800 border border-gray-200' : 'bg-emerald-700 text-white'
                } text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer`}
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-4 h-4" />
                    {!reviewMode && 'Pause'}
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    {!reviewMode && 'Play'}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleStepForward}
                aria-label="Next move"
                className={`${
                  reviewMode
                    ? 'px-3.5 gap-1 bg-emerald-700 text-white border-emerald-700'
                    : 'min-w-[38px] sm:min-w-[42px] bg-white text-gray-800 border-gray-200'
                } min-h-[38px] sm:min-h-[42px] flex items-center justify-center rounded-xl border text-xs font-semibold active:scale-[0.98] transition cursor-pointer`}
              >
                {reviewMode && <span>Next</span>}
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="text-[11px] font-mono tabular-nums text-gray-600 text-right min-w-0 flex-1 max-w-[76px] truncate">
              {activeMove
                ? `${activeMove.moveNumber}${activeMove.color === 'w' ? '.' : '..'}${activeMove.san}`
                : frameState.phase === 'intro'
                  ? 'Intro'
                  : frameState.phase === 'outro'
                    ? 'Outro'
                    : 'Start'}
            </div>
          </div>
        </div>

        {/* Mobile Move Notation & Annotation Quick Drawer Overlay */}
        {showMobileMoves && (
          <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end">
            <div className="bg-white text-gray-900 w-full rounded-t-3xl p-4 max-h-[82vh] overflow-y-auto pb-safe space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-gray-900">
                  Moves &amp; Annotations
                </span>
                <button
                  type="button"
                  onClick={() => setShowMobileMoves(false)}
                  className="min-h-[40px] px-3 rounded-lg bg-gray-100 text-xs font-semibold text-gray-800 cursor-pointer"
                >
                  Done
                </button>
              </div>
              {renderMoveNotationAndEditor()}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-gray-900">2. Preview & Scrub</h2>
          <p className="text-xs text-gray-500 mt-0.5 truncate tabular-nums">
            {settings.whiteDisplayName} vs {settings.blackDisplayName} ·{' '}
            {game.metadata.opening ? `${game.metadata.opening} · ` : ''}
            {timeline.activeMoves.length} moves · {formatTime(timeline.totalDurationMs)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDrawMode((v) => !v)}
            title="Toggle click-and-drag arrow drawing on the board"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
              drawMode
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-gray-100 text-gray-700 border-transparent hover:bg-gray-200'
            }`}
          >
            <Pencil className="w-3.5 h-3.5" />
            {drawMode ? 'Drawing Arrows' : 'Draw Arrows'}
          </button>

          <button
            type="button"
            onClick={() => setShowSafeZones((v) => !v)}
            title="Preview TikTok / Shorts / Reels UI safe zones (hidden in export)"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
              showSafeZones
                ? 'bg-amber-100 text-amber-900 border-amber-300'
                : 'bg-gray-100 text-gray-700 border-transparent hover:bg-gray-200'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            Safe Zones
          </button>

          <button
            type="button"
            onClick={onToggleOrientation}
            title="Flip board perspective (Shortcut: F)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            Flip ({settings.orientation === 'white' ? 'White' : 'Black'})
          </button>

          <button
            type="button"
            onClick={handleMasterSound}
            aria-label={settings.soundEnabled ? 'Mute preview sound' : 'Unmute preview sound'}
            title="Mute / Unmute audio (Shortcut: M)"
            className="p-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer shrink-0"
          >
            {settings.soundEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4 text-gray-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setIsFullscreen(true)}
            aria-label="Open fullscreen preview"
            title="Fullscreen preview"
            className="p-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer shrink-0"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
        {/* Canvas Video Viewport (clean chess frame only, no black backdrop) */}
        <div className="md:col-span-7 flex flex-col items-center">
          <div className="w-full -mx-2.5 mb-2">
            <CoachReviewBanner
              moves={timeline.activeMoves}
              activeMove={activeMove}
              report={coachReport}
              isAnalyzing={isCoachAnalyzing}
              voiceEnabled={coachVoiceEnabled}
              isSpeaking={isCoachSpeaking}
              onToggleVoice={() => {
              const next = !coachVoiceEnabled;
              if (!next) {
                void stopCoachSpeech();
                setIsCoachSpeaking(false);
              }
              setCoachVoiceEnabled(next);
            }}
              onReplaySpeech={() => speakMoveNow(activeMove, true)}
              onSelectPly={(ply) => {
                if (ply === null) {
                  jumpToMoveIndex(-1);
                  void stopCoachSpeech();
                  return;
                }
                const idx = timeline.activeMoves.findIndex((m) => m.ply === ply);
                if (idx >= 0) jumpToMoveIndex(idx, true);
              }}
              onRunCoach={() => onRunCoachReview?.()}
            />
          </div>

          <div className="w-full flex items-center justify-center">
            {canvasViewport}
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
                const val = Number(e.target.value);
                currentTimeRef.current = val;
                lastFiredCueIndexRef.current = -1;
                setCurrentTimeMs(val);
              }}
              aria-label="Scrub video timeline"
              className="w-full accent-emerald-700 cursor-pointer"
            />
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-gray-500">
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
                currentTimeRef.current = 0;
                lastFiredCueIndexRef.current = -1;
                setCurrentTimeMs(0);
              }}
              aria-label="Jump to start"
              title="Jump to start (Home)"
              className="p-2.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleStepBack}
              aria-label="Previous move"
              title="Previous move (Left Arrow)"
              className="p-2.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlay}
              title="Play / Pause (Space)"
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
              title="Next move (Right Arrow)"
              className="p-2.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => jumpToMoveIndex(timeline.activeMoves.length - 1, true)}
              aria-label="Jump to final move"
              title="Jump to final move (End)"
              className="p-2.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <p className="mt-2.5 text-[11px] text-gray-400 text-center">
            Space Play · Left/Right Step · F Flip · M Mute · Right-drag board for arrows
          </p>
        </div>

        {/* Move Notation + Selected Move Annotation Editor */}
        <div className="md:col-span-5">
          {renderMoveNotationAndEditor()}
        </div>
      </div>
    </div>
  );
};
