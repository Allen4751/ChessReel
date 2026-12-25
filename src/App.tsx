import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CoachReviewPanel } from './components/CoachReviewPanel';
import { CustomizePanel } from './components/CustomizePanel';
import { GameImporter } from './components/GameImporter';
import { HowItWorks } from './components/HowItWorks';
import { LandingHero } from './components/LandingHero';
import { MobileStudioShell } from './components/MobileStudioShell';
import { Navbar } from './components/Navbar';
import { ReelPreview } from './components/ReelPreview';
import { SavedProjectsModal } from './components/SavedProjectsModal';
import { setCustomMusicData } from './lib/audio/music';
import {
  applyMoveOverrides,
  parsePgnGame,
  PRESET_GAMES,
  type PresetGame,
} from './lib/chess/parser';
import type {
  AspectRatio,
  CachedVideoEntry,
  CoachGameReport,
  ExportQuality,
  MoveOverride,
  ParsedGame,
  PlaybackSpeed,
  ReelSettings,
  SavedReelProject,
} from './lib/chess/types';
import {
  analyzeGameWithCoach,
  type CoachAnalysisProgress,
  type CoachDepthPreset,
} from './lib/coach/coachAnalyzer';
import {
  initNativeShell,
  isNativeApp,
  saveMp4CopyToDevice,
  shareMp4Video,
  subscribeNetworkStatus,
  triggerHapticSuccess,
} from './lib/native/bridge';
import {
  applyStagedOtaUpdate,
  checkAndStageOtaUpdate,
  finalizePendingOtaPersistence,
  readLocalOtaManifest,
} from './lib/native/otaUpdater';
import { buildTimeline } from './lib/render/animator';
import {
  deleteVaultProject,
  deleteCachedVideo,
  loadCachedVideos,
  loadCustomAudioFromVault,
  loadVaultProjects,
  saveCachedVideo,
  saveVaultProject,
} from './lib/storage/offlineVault';
import { buildShareUrl, parseShareUrlHash } from './lib/storage/projects';
import { exportGameToMp4, type ExportProgress } from './lib/video/encoder';

const SPEED_STORAGE_KEY = 'chessreel_speed_v1';
const QUALITY_STORAGE_KEY = 'chessreel_quality_v1';
const VALID_SPEEDS: PlaybackSpeed[] = [0.05, 0.1, 0.15, 0.2, 0.25, 0.5, 0.75, 1, 1.5, 2];

function loadSavedSpeed(): PlaybackSpeed {
  if (typeof window === 'undefined') return 1;
  try {
    const raw = Number(window.localStorage.getItem(SPEED_STORAGE_KEY));
    return VALID_SPEEDS.includes(raw as PlaybackSpeed) ? (raw as PlaybackSpeed) : 1;
  } catch {
    return 1;
  }
}

function loadDefaultQuality(): ExportQuality {
  if (typeof window === 'undefined') return '1080p';
  try {
    const saved = window.localStorage.getItem(QUALITY_STORAGE_KEY);
    if (saved === '720p' || saved === '1080p') return saved;
    if (isNativeApp() || window.innerWidth < 1024) return '720p';
  } catch {
    // ignore
  }
  return '1080p';
}

function makeDefaultSettings(game: ParsedGame): ReelSettings {
  return {
    theme: 'brown',
    pieceSet: 'cburnett',
    backgroundStyle: 'gradient',
    customBgColor: '#1C1917',
    aspectRatio: '9:16',
    exportQuality: loadDefaultQuality(),
    speed: loadSavedSpeed(),
    orientation: 'white',
    showIntroCard: false,
    showOutroCard: true,
    soundEnabled: true,
    soundPack: 'chesscom-audio',
    sfxVolume: 0.85,
    musicTrack: 'none',
    musicVolume: 0.35,
    dramaticHold: 'balanced',
    highlightMode: false,
    clipStartPly: 1,
    clipEndPly: game.moves.length,
    hookText: '',
    showOpening: true,
    showEvalBar: true,
    showClocks: true,
    clockPreset: game.metadata.hasClocks ? 'pgn' : 'blitz-3',
    showCapturedMaterial: true,
    showMoveBadges: true,
    showCoordinates: true,
    showCheckmateBanner: true,
    watermarkText: '',
    whiteDisplayName: game.metadata.white,
    blackDisplayName: game.metadata.black,
    resultDisplay: game.metadata.result,
    dateDisplay: game.metadata.date || '',
  };
}

function makeExportFilename(settings: ReelSettings, speed: PlaybackSpeed): string {
  const slug = (settings.whiteDisplayName || 'chess')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'chess';
  return `chessreel-${slug}-${settings.exportQuality}-${speed}x.mp4`;
}

export default function App() {
  const studioRef = useRef<HTMLElement | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);

  const initialPreset = PRESET_GAMES[0];
  const [pgnText, setPgnText] = useState<string>(initialPreset.pgn);
  const [baseGame, setBaseGame] = useState<ParsedGame>(() =>
    parsePgnGame(initialPreset.pgn),
  );
  const [moveOverrides, setMoveOverrides] = useState<Record<number, MoveOverride>>({});
  const [settings, setSettings] = useState<ReelSettings>(() =>
    makeDefaultSettings(parsePgnGame(initialPreset.pgn)),
  );
  const [parseError, setParseError] = useState<string | null>(null);

  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedVideoUrl, setExportedVideoUrl] = useState<string | null>(null);
  const [exportedVideoBlob, setExportedVideoBlob] = useState<Blob | null>(null);
  const [exportedMeta, setExportedMeta] = useState<{
    speed: PlaybackSpeed;
    durationSec: number;
    aspectRatio: AspectRatio;
    quality: ExportQuality;
  } | null>(null);
  const [shareStatusMessage, setShareStatusMessage] = useState<string | null>(null);

  const [savedProjects, setSavedProjects] = useState<SavedReelProject[]>([]);
  const [cachedVideos, setCachedVideos] = useState<CachedVideoEntry[]>([]);
  const [isSavedModalOpen, setIsSavedModalOpen] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [justCopiedLink, setJustCopiedLink] = useState(false);

  const [appVersion, setAppVersion] = useState<string>('local');
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateStatusMessage, setUpdateStatusMessage] = useState<string | null>(null);
  const [readyUpdate, setReadyUpdate] = useState<{
    version: string;
    nativePath: string;
  } | null>(null);
  const [apkUpdate, setApkUpdate] = useState<{
    version?: string;
    url: string;
    message: string;
  } | null>(null);
  const hasUserInteractedRef = useRef(false);
  const isExportingRef = useRef(false);
  isExportingRef.current = isExporting;
  const lastOtaCheckRef = useRef(0);

  // Coach Review (Stockfish 19 WASM) state
  const coachAbortRef = useRef<AbortController | null>(null);
  /** Overrides that existed before "Stamp onto Reel" replaced them, keyed by ply (undefined = none). */
  const coachStampBackupRef = useRef<Record<number, MoveOverride | undefined>>({});
  const [coachReport, setCoachReport] = useState<CoachGameReport | null>(null);
  const [isCoachAnalyzing, setIsCoachAnalyzing] = useState(false);
  const [coachProgress, setCoachProgress] = useState<CoachAnalysisProgress | null>(null);
  const [coachError, setCoachError] = useState<string | null>(null);
  const [coachDepthPreset, setCoachDepthPreset] = useState<CoachDepthPreset>('quick');
  const [coachAppliedToReel, setCoachAppliedToReel] = useState(false);
  const [reviewMode, setReviewMode] = useState(false);
  const [activePly, setActivePly] = useState<number | null>(null);
  const [jumpRequest, setJumpRequest] = useState<{ ply: number; token: number } | null>(null);

  const effectiveGame = useMemo(() => {
    const withOverrides = applyMoveOverrides(baseGame, moveOverrides);
    if (!coachReport) return withOverrides;
    const moves = withOverrides.moves.map((m) => {
      const a = coachReport.moves[m.ply];
      if (!a) return m;
      return {
        ...m,
        evalBeforeCp: a.evalBeforeCp,
        evalAfterCp: a.evalAfterCp,
        mateIn: a.mateAfter,
      };
    });
    return { ...withOverrides, moves };
  }, [baseGame, moveOverrides, coachReport]);

  const estimatedDurationSec = useMemo(
    () => buildTimeline(effectiveGame, settings).totalDurationMs / 1000,
    [effectiveGame, settings],
  );

  const runLiveUpdateCheck = async (manual = false) => {
    const now = Date.now();
    if (!manual && now - lastOtaCheckRef.current < 90_000) {
      return;
    }
    lastOtaCheckRef.current = now;
    setIsCheckingUpdate(true);
    try {
      const result = await checkAndStageOtaUpdate();
      if (result.localVersion) {
        setAppVersion(result.localVersion);
      }
      if (result.status === 'apk-available' && result.apkDownloadUrl) {
        setApkUpdate({
          version: result.remoteVersion,
          url: result.apkDownloadUrl,
          message: result.message || 'New Android APK update available on GitHub.',
        });
        setUpdateStatusMessage(result.message || 'New Android APK available on GitHub.');
      } else if (result.status === 'staged' && result.nativePath && result.remoteVersion) {
        const nativePath = result.nativePath;
        const version = result.remoteVersion;
        setApkUpdate(null);
        if (!isExportingRef.current && !hasUserInteractedRef.current) {
          setUpdateStatusMessage(`Applying update v${version}...`);
          await applyStagedOtaUpdate(nativePath, version);
        } else {
          setReadyUpdate({ version, nativePath });
          setUpdateStatusMessage(`Update v${version} ready (${result.changedFilesCount ?? 1} updated files).`);
        }
      } else if (result.message) {
        if (result.status === 'up-to-date') {
          setApkUpdate(null);
        }
        setUpdateStatusMessage(result.message);
      }
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  // Keep the layout glued to the visible area when the on-screen keyboard opens (Android WebView).
  useEffect(() => {
    const vv = window.visualViewport;
    const apply = () => {
      const h = vv ? vv.height : window.innerHeight;
      document.documentElement.style.setProperty('--app-h', `${Math.round(h)}px`);
      if (window.scrollY !== 0 || (vv && vv.offsetTop !== 0)) window.scrollTo(0, 0);
    };
    apply();
    vv?.addEventListener('resize', apply);
    vv?.addEventListener('scroll', apply);
    window.addEventListener('resize', apply);
    return () => {
      vv?.removeEventListener('resize', apply);
      vv?.removeEventListener('scroll', apply);
      window.removeEventListener('resize', apply);
    };
  }, []);

  // Boot Capacitor native shell, offline vault hydration, and connectivity + OTA observer
  useEffect(() => {
    void initNativeShell();
    void finalizePendingOtaPersistence();
    void readLocalOtaManifest().then((m) => {
      if (m?.version) setAppVersion(m.version);
    });

    const unsubNetwork = subscribeNetworkStatus((online) => {
      setIsOnline(online);
      if (online && isNativeApp()) {
        void runLiveUpdateCheck(false);
      }
    });

    void loadVaultProjects().then(setSavedProjects);
    void loadCachedVideos().then(setCachedVideos);
    void loadCustomAudioFromVault().then((audio) => {
      if (audio) {
        setCustomMusicData(audio.samples, audio.sampleRate);
      }
    });

    return () => {
      unsubNetwork();
    };
  }, []);

  // Restore shared replay link if #reel=... is present on load
  useEffect(() => {
    const shared = parseShareUrlHash();
    if (!shared) return;
    try {
      const game = parsePgnGame(shared.pgn);
      setPgnText(shared.pgn);
      setBaseGame(game);
      setMoveOverrides(shared.moveOverrides ?? {});
      setSettings({
        ...makeDefaultSettings(game),
        ...shared.settings,
      });
    } catch {
      // Ignore malformed share links
    }
  }, []);

  useEffect(() => {
    return () => {
      if (exportedVideoUrl) {
        URL.revokeObjectURL(exportedVideoUrl);
      }
    };
  }, [exportedVideoUrl]);

  const scrollToStudio = () => {
    studioRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleLoadPgn = (nextPgn: string, orientationHint?: 'white' | 'black') => {
    hasUserInteractedRef.current = true;
    setParseError(null);
    coachAbortRef.current?.abort();
    try {
      const game = parsePgnGame(nextPgn);
      setPgnText(nextPgn);
      setBaseGame(game);
      setMoveOverrides({});
      coachStampBackupRef.current = {};
      setCoachReport(null);
      setCoachProgress(null);
      setCoachError(null);
      setCoachAppliedToReel(false);
      setReviewMode(false);
      setActivePly(null);
      setSettings((prev) => ({
        ...prev,
        orientation: orientationHint ?? 'white',
        whiteDisplayName: game.metadata.white,
        blackDisplayName: game.metadata.black,
        resultDisplay: game.metadata.result,
        dateDisplay: game.metadata.date || '',
        clipStartPly: 1,
        clipEndPly: game.moves.length,
        highlightMode: false,
        clockPreset: game.metadata.hasClocks
          ? 'pgn'
          : prev.clockPreset === 'pgn'
            ? 'blitz-3'
            : prev.clockPreset,
      }));
      setExportError(null);
      setShareStatusMessage(null);
      setExportedVideoBlob(null);
      if (exportedVideoUrl) {
        URL.revokeObjectURL(exportedVideoUrl);
        setExportedVideoUrl(null);
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Invalid PGN input.');
    }
  };

  const handleSelectPreset = (preset: PresetGame) => {
    handleLoadPgn(preset.pgn, 'white');
    scrollToStudio();
  };

  const handleSettingsPatch = (patch: Partial<ReelSettings>) => {
    hasUserInteractedRef.current = true;
    if (patch.speed !== undefined) {
      try {
        window.localStorage.setItem(SPEED_STORAGE_KEY, String(patch.speed));
      } catch {
        // ignore storage errors
      }
    }
    if (patch.exportQuality !== undefined) {
      try {
        window.localStorage.setItem(QUALITY_STORAGE_KEY, patch.exportQuality);
      } catch {
        // ignore
      }
    }
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleUpdateMoveOverride = (ply: number, patch: MoveOverride) => {
    hasUserInteractedRef.current = true;
    setMoveOverrides((prev) => ({
      ...prev,
      [ply]: {
        ...prev[ply],
        ...patch,
      },
    }));
  };

  const handleRunCoachReview = async () => {
    hasUserInteractedRef.current = true;
    coachAbortRef.current?.abort();
    const controller = new AbortController();
    coachAbortRef.current = controller;
    setIsCoachAnalyzing(true);
    setCoachError(null);
    setCoachProgress({
      completedPlies: 0,
      totalPlies: baseGame.moves.length,
      currentMoveLabel: 'Starting Stockfish 19...',
      currentDepth: 0,
      phase: 'loading-engine',
    });

    try {
      const report = await analyzeGameWithCoach(baseGame, coachDepthPreset, {
        signal: controller.signal,
        onProgress: setCoachProgress,
      });
      setCoachReport(report);
      setCoachAppliedToReel(false);
      setReviewMode(true);
      // Jump straight to the first key mistake/brilliancy (or move 1) so Coach talks right away
      if (report.keyMomentPlies.length > 0) {
        setJumpRequest({ ply: report.keyMomentPlies[0], token: Date.now() });
      } else if (baseGame.moves.length > 0) {
        setJumpRequest({ ply: 1, token: Date.now() });
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setCoachError(
          err instanceof Error
            ? err.message
            : 'Could not complete Coach review on this device.',
        );
      }
    } finally {
      // A newer run may have replaced this controller; don't clobber its state.
      if (coachAbortRef.current === controller) {
        setIsCoachAnalyzing(false);
        coachAbortRef.current = null;
      }
    }
  };

  const handleCancelCoachReview = () => {
    coachAbortRef.current?.abort();
  };

  const handleJumpToPly = (ply: number) => {
    setJumpRequest({ ply, token: Date.now() });
  };

  const handleApplyCoachToReel = () => {
    if (!coachReport) return;
    hasUserInteractedRef.current = true;
    const stamped: Record<number, MoveOverride> = { ...moveOverrides };
    const backup: Record<number, MoveOverride | undefined> = {};
    for (const m of baseGame.moves) {
      const a = coachReport.moves[m.ply];
      if (!a) continue;
      if (
        a.classification === 'blunder' ||
        a.classification === 'mistake' ||
        a.classification === 'miss' ||
        a.classification === 'inaccuracy' ||
        a.classification === 'brilliant' ||
        a.classification === 'great'
      ) {
        backup[m.ply] = moveOverrides[m.ply];
        stamped[m.ply] = {
          badge: a.badge ?? null,
          comment: a.shortCaption,
          arrows: a.coachArrows,
        };
      }
    }
    // Re-stamping must keep the ORIGINAL pre-coach overrides, not the previous stamp
    coachStampBackupRef.current = { ...backup, ...coachStampBackupRef.current };
    setMoveOverrides(stamped);
    setCoachAppliedToReel(true);
    setSettings((prev) => ({ ...prev, showMoveBadges: true, showEvalBar: true }));
  };

  const handleClearCoachFromReel = () => {
    // Only undo what the Coach stamped; keep the user's own manual badges/comments/arrows.
    const backup = coachStampBackupRef.current;
    setMoveOverrides((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(backup)) {
        const ply = Number(key);
        const original = backup[ply];
        if (original === undefined) delete next[ply];
        else next[ply] = original;
      }
      return next;
    });
    coachStampBackupRef.current = {};
    setCoachAppliedToReel(false);
  };

  const handleStartExport = async () => {
    setExportError(null);
    setExportedMeta(null);
    setShareStatusMessage(null);
    setExportedVideoBlob(null);
    if (exportedVideoUrl) {
      URL.revokeObjectURL(exportedVideoUrl);
      setExportedVideoUrl(null);
    }

    const controller = new AbortController();
    exportAbortRef.current = controller;
    setIsExporting(true);
    setExportProgress({
      stage: 'loading',
      percent: 2,
      message: 'Initializing video encoder...',
    });

    const exportSnapshot = {
      speed: settings.speed,
      durationSec: estimatedDurationSec,
      aspectRatio: settings.aspectRatio,
      quality: settings.exportQuality,
    };

    try {
      const mp4Blob = await exportGameToMp4(
        effectiveGame,
        settings,
        (prog) => setExportProgress(prog),
        controller.signal,
      );
      const url = URL.createObjectURL(mp4Blob);
      setExportedVideoUrl(url);
      setExportedVideoBlob(mp4Blob);
      setExportedMeta(exportSnapshot);
      void triggerHapticSuccess();

      const videoEntry: CachedVideoEntry = {
        id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: `${settings.whiteDisplayName} vs ${settings.blackDisplayName}`,
        filename: makeExportFilename(settings, exportSnapshot.speed),
        blob: mp4Blob,
        aspectRatio: exportSnapshot.aspectRatio,
        quality: exportSnapshot.quality,
        speed: exportSnapshot.speed,
        durationSec: exportSnapshot.durationSec,
        byteSize: mp4Blob.size,
        createdAt: new Date().toISOString(),
      };
      const updatedVideos = await saveCachedVideo(videoEntry);
      setCachedVideos(updatedVideos);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportProgress(null);
      } else {
        setExportError(
          err instanceof Error
            ? err.message
            : 'Video export failed. Try switching to 720p Fast or trimming the clip.',
        );
      }
    } finally {
      setIsExporting(false);
      exportAbortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    exportAbortRef.current?.abort();
  };

  const handleShareExportedVideo = async () => {
    if (!exportedVideoBlob) return;
    setShareStatusMessage(null);
    try {
      const filename = makeExportFilename(
        settings,
        exportedMeta?.speed ?? settings.speed,
      );
      const title = `${settings.whiteDisplayName} vs ${settings.blackDisplayName}`;
      const outcome = await shareMp4Video(exportedVideoBlob, filename, title);
      if (outcome === 'shared') {
        setShareStatusMessage('Opened share sheet.');
      } else if (outcome === 'downloaded') {
        setShareStatusMessage('Downloaded MP4 file.');
      }
    } catch (err) {
      setShareStatusMessage(
        err instanceof Error ? err.message : 'Could not share video.',
      );
    }
  };

  const handleSaveExportedCopy = async () => {
    if (!exportedVideoBlob) return;
    setShareStatusMessage(null);
    try {
      const filename = makeExportFilename(
        settings,
        exportedMeta?.speed ?? settings.speed,
      );
      const result = await saveMp4CopyToDevice(exportedVideoBlob, filename);
      setShareStatusMessage(
        result.method === 'filesystem'
          ? 'Saved to Documents/ChessReel.'
          : 'Downloaded MP4 file.',
      );
    } catch (err) {
      setShareStatusMessage(
        err instanceof Error ? err.message : 'Could not save file copy.',
      );
    }
  };

  const handleShareCachedVideo = async (video: CachedVideoEntry) => {
    await shareMp4Video(video.blob, video.filename, video.title);
  };

  const handleSaveCachedVideo = async (video: CachedVideoEntry) => {
    await saveMp4CopyToDevice(video.blob, video.filename);
  };

  const handleDeleteCachedVideo = (id: string) => {
    void deleteCachedVideo(id).then(setCachedVideos);
  };

  const handleSaveProject = () => {
    const project: SavedReelProject = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `${settings.whiteDisplayName} vs ${settings.blackDisplayName}`,
      pgn: pgnText,
      settings,
      moveOverrides,
      savedAt: new Date().toISOString(),
      moveCount: effectiveGame.moves.length,
    };
    void saveVaultProject(project).then(setSavedProjects);
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 2000);
  };

  const handleLoadProject = (project: SavedReelProject) => {
    try {
      const game = parsePgnGame(project.pgn);
      setPgnText(project.pgn);
      setBaseGame(game);
      setMoveOverrides(project.moveOverrides ?? {});
      setSettings({
        ...makeDefaultSettings(game),
        ...project.settings,
      });
      setParseError(null);
      scrollToStudio();
    } catch {
      setParseError('Could not load saved project PGN.');
    }
  };

  const handleDeleteProject = (id: string) => {
    void deleteVaultProject(id).then(setSavedProjects);
  };

  const handleCopyShareLink = async () => {
    const shareUrl = buildShareUrl(pgnText, settings, moveOverrides);
    try {
      await navigator.clipboard.writeText(shareUrl);
      window.history.replaceState(null, '', shareUrl);
      setJustCopiedLink(true);
      window.setTimeout(() => setJustCopiedLink(false), 2200);
    } catch {
      window.history.replaceState(null, '', shareUrl);
      setJustCopiedLink(true);
      window.setTimeout(() => setJustCopiedLink(false), 2200);
    }
  };

  return (
    <div className="studio-dark min-h-screen flex flex-col bg-[#262421] text-gray-900">
      {/* Mobile-First Pinned Preview + Bottom Drawer Studio (< 1024px) */}
      <MobileStudioShell
        pgnText={pgnText}
        effectiveGame={effectiveGame}
        settings={settings}
        parseError={parseError}
        isOnline={isOnline}
        savedCount={savedProjects.length}
        cachedVideosCount={cachedVideos.length}
        estimatedDurationSec={estimatedDurationSec}
        readyUpdate={
          readyUpdate
            ? {
                version: readyUpdate.version,
                onApply: () => void applyStagedOtaUpdate(readyUpdate.nativePath, readyUpdate.version),
              }
            : null
        }
        apkUpdate={apkUpdate}
        exportedMeta={exportedMeta}
        exportProgress={exportProgress}
        exportError={exportError}
        exportedVideoUrl={exportedVideoUrl}
        isExporting={isExporting}
        shareStatusMessage={shareStatusMessage}
        justSaved={justSaved}
        justCopiedLink={justCopiedLink}
        onLoadPgn={handleLoadPgn}
        onSettingsPatch={handleSettingsPatch}
        onUpdateMoveOverride={handleUpdateMoveOverride}
        onStartExport={handleStartExport}
        onCancelExport={handleCancelExport}
        onShareExportedVideo={handleShareExportedVideo}
        onSaveExportedCopy={handleSaveExportedCopy}
        onSaveProject={handleSaveProject}
        onCopyShareLink={handleCopyShareLink}
        onOpenLibrary={() => setIsSavedModalOpen(true)}
        coachReport={coachReport}
        isCoachAnalyzing={isCoachAnalyzing}
        coachProgress={coachProgress}
        coachError={coachError}
        coachDepthPreset={coachDepthPreset}
        onChangeCoachDepthPreset={setCoachDepthPreset}
        onRunCoachReview={() => void handleRunCoachReview()}
        onCancelCoachReview={handleCancelCoachReview}
        activePly={activePly}
        jumpRequest={jumpRequest}
        onJumpToPly={handleJumpToPly}
        onActivePlyChange={setActivePly}
        coachAppliedToReel={coachAppliedToReel}
        onApplyCoachToReel={handleApplyCoachToReel}
        onClearCoachFromReel={handleClearCoachFromReel}
        reviewMode={reviewMode}
        onToggleReviewMode={(next) =>
          setReviewMode((prev) => (typeof next === 'boolean' ? next : !prev))
        }
      />

      {/* Full Desktop Studio (>= 1024px) */}
      <div className="hidden lg:flex lg:flex-col lg:min-h-screen">
        <Navbar
          savedCount={savedProjects.length + cachedVideos.length}
          onJumpToStudio={scrollToStudio}
          onOpenSaved={() => setIsSavedModalOpen(true)}
        />

        <LandingHero
          onSelectPreset={handleSelectPreset}
          onStartCustom={scrollToStudio}
        />

        <main
          ref={studioRef}
          id="studio"
          className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left / Main Column: Importer + Preview + Coach Review */}
            <div className="lg:col-span-8 space-y-6">
              <div id="presets" className="scroll-mt-24">
                <GameImporter
                  pgnText={pgnText}
                  onLoadPgn={handleLoadPgn}
                  error={parseError}
                  isOnline={isOnline}
                />
              </div>

              <ReelPreview
                game={effectiveGame}
                settings={settings}
                onToggleOrientation={() =>
                  handleSettingsPatch({
                    orientation: settings.orientation === 'white' ? 'black' : 'white',
                  })
                }
                onToggleSound={() =>
                  handleSettingsPatch({ soundEnabled: !settings.soundEnabled })
                }
                onUpdateMoveOverride={handleUpdateMoveOverride}
                jumpRequest={jumpRequest}
                onActivePlyChange={setActivePly}
                coachReport={coachReport}
                isCoachAnalyzing={isCoachAnalyzing}
                reviewMode={reviewMode}
                onToggleReviewMode={(next) =>
                  setReviewMode((prev) => (typeof next === 'boolean' ? next : !prev))
                }
                onRunCoachReview={() => void handleRunCoachReview()}
              />

              <CoachReviewPanel
                game={effectiveGame}
                report={coachReport}
                isAnalyzing={isCoachAnalyzing}
                progress={coachProgress}
                error={coachError}
                depthPreset={coachDepthPreset}
                onChangeDepthPreset={setCoachDepthPreset}
                onRunReview={() => void handleRunCoachReview()}
                onCancelReview={handleCancelCoachReview}
                activePly={activePly}
                onJumpToPly={handleJumpToPly}
                coachAppliedToReel={coachAppliedToReel}
                onApplyToReel={handleApplyCoachToReel}
                onClearFromReel={handleClearCoachFromReel}
                onStartGuidedReview={() => {
                  setReviewMode(true);
                  if (activePly === null && effectiveGame.moves.length > 0) {
                    setJumpRequest({ ply: 1, token: Date.now() });
                  }
                  studioRef.current?.scrollIntoView({ behavior: 'smooth' });
                }}
              />
            </div>

            {/* Right Column: Customize & Export MP4 */}
            <div className="lg:col-span-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
              <CustomizePanel
                settings={settings}
                excitingCount={effectiveGame.excitingMovePlies.length}
                totalMoves={effectiveGame.moves.length}
                hasClocksInPgn={effectiveGame.metadata.hasClocks}
                detectedOpening={effectiveGame.metadata.opening}
                estimatedDurationSec={estimatedDurationSec}
                exportedMeta={exportedMeta}
                onChange={handleSettingsPatch}
                exportProgress={exportProgress}
                exportError={exportError}
                exportedVideoUrl={exportedVideoUrl}
                isExporting={isExporting}
                onStartExport={handleStartExport}
                onCancelExport={handleCancelExport}
                onShareExportedVideo={handleShareExportedVideo}
                onSaveExportedCopy={handleSaveExportedCopy}
                shareStatusMessage={shareStatusMessage}
                onSaveProject={handleSaveProject}
                onCopyShareLink={handleCopyShareLink}
                onOpenLibrary={() => setIsSavedModalOpen(true)}
                cachedVideosCount={cachedVideos.length}
                justSaved={justSaved}
                justCopiedLink={justCopiedLink}
              />
            </div>
          </div>
        </main>

        <HowItWorks />
      </div>

      <SavedProjectsModal
        isOpen={isSavedModalOpen}
        projects={savedProjects}
        cachedVideos={cachedVideos}
        isOnline={isOnline}
        appVersion={appVersion}
        updateStatusMessage={updateStatusMessage}
        isCheckingUpdate={isCheckingUpdate}
        readyUpdate={
          readyUpdate
            ? {
                version: readyUpdate.version,
                onApply: () => void applyStagedOtaUpdate(readyUpdate.nativePath, readyUpdate.version),
              }
            : null
        }
        apkUpdate={apkUpdate}
        onCheckForUpdate={() => runLiveUpdateCheck(true)}
        onClose={() => setIsSavedModalOpen(false)}
        onLoadProject={handleLoadProject}
        onDeleteProject={handleDeleteProject}
        onShareCachedVideo={handleShareCachedVideo}
        onSaveCachedVideo={handleSaveCachedVideo}
        onDeleteCachedVideo={handleDeleteCachedVideo}
      />
    </div>
  );
}
