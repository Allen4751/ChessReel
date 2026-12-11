import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CustomizePanel } from './components/CustomizePanel';
import { GameImporter } from './components/GameImporter';
import { HowItWorks } from './components/HowItWorks';
import { LandingHero } from './components/LandingHero';
import { Navbar } from './components/Navbar';
import { ReelPreview } from './components/ReelPreview';
import { SavedProjectsModal } from './components/SavedProjectsModal';
import {
  applyMoveOverrides,
  parsePgnGame,
  PRESET_GAMES,
  type PresetGame,
} from './lib/chess/parser';
import type {
  AspectRatio,
  MoveOverride,
  ParsedGame,
  PlaybackSpeed,
  ReelSettings,
  SavedReelProject,
} from './lib/chess/types';
import { buildTimeline } from './lib/render/animator';
import {
  buildShareUrl,
  deleteProjectFromStorage,
  loadSavedProjects,
  parseShareUrlHash,
  saveProjectToStorage,
} from './lib/storage/projects';
import { exportGameToMp4, type ExportProgress } from './lib/video/encoder';

const SPEED_STORAGE_KEY = 'chessreel_speed_v1';
const VALID_SPEEDS: PlaybackSpeed[] = [0.25, 0.5, 0.75, 1, 1.5, 2];

function loadSavedSpeed(): PlaybackSpeed {
  if (typeof window === 'undefined') return 1;
  try {
    const raw = Number(window.localStorage.getItem(SPEED_STORAGE_KEY));
    return VALID_SPEEDS.includes(raw as PlaybackSpeed) ? (raw as PlaybackSpeed) : 1;
  } catch {
    return 1;
  }
}

function makeDefaultSettings(game: ParsedGame): ReelSettings {
  return {
    theme: 'brown',
    pieceSet: 'cburnett',
    backgroundStyle: 'gradient',
    customBgColor: '#1C1917',
    aspectRatio: '9:16',
    speed: loadSavedSpeed(),
    orientation: 'white',
    showIntroCard: true,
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

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedVideoUrl, setExportedVideoUrl] = useState<string | null>(null);
  const [exportedMeta, setExportedMeta] = useState<{
    speed: PlaybackSpeed;
    durationSec: number;
    aspectRatio: AspectRatio;
  } | null>(null);

  const [savedProjects, setSavedProjects] = useState<SavedReelProject[]>(() =>
    loadSavedProjects(),
  );
  const [isSavedModalOpen, setIsSavedModalOpen] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [justCopiedLink, setJustCopiedLink] = useState(false);

  const effectiveGame = useMemo(
    () => applyMoveOverrides(baseGame, moveOverrides),
    [baseGame, moveOverrides],
  );

  const estimatedDurationSec = useMemo(
    () => buildTimeline(effectiveGame, settings).totalDurationMs / 1000,
    [effectiveGame, settings],
  );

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
    setParseError(null);
    try {
      const game = parsePgnGame(nextPgn);
      setPgnText(nextPgn);
      setBaseGame(game);
      setMoveOverrides({});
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
    if (patch.speed !== undefined) {
      try {
        window.localStorage.setItem(SPEED_STORAGE_KEY, String(patch.speed));
      } catch {
        // ignore storage errors
      }
    }
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleUpdateMoveOverride = (ply: number, patch: MoveOverride) => {
    setMoveOverrides((prev) => ({
      ...prev,
      [ply]: {
        ...prev[ply],
        ...patch,
      },
    }));
  };

  const handleStartExport = async () => {
    setExportError(null);
    setExportedMeta(null);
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
      setExportedMeta(exportSnapshot);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportProgress(null);
      } else {
        setExportError(
          err instanceof Error
            ? err.message
            : 'Video export failed. Try trimming the clip or increasing speed.',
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
    const updated = saveProjectToStorage(project);
    setSavedProjects(updated);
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
    setSavedProjects(deleteProjectFromStorage(id));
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
    <div className="min-h-screen flex flex-col bg-[#f7f8fa] text-gray-900">
      <Navbar
        savedCount={savedProjects.length}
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
          {/* Left / Main Column: Importer + Preview */}
          <div className="lg:col-span-8 space-y-6">
            <GameImporter
              pgnText={pgnText}
              onLoadPgn={handleLoadPgn}
              error={parseError}
            />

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
            />
          </div>

          {/* Right Column: Customize & Export MP4 */}
          <div className="lg:col-span-4">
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
              onSaveProject={handleSaveProject}
              onCopyShareLink={handleCopyShareLink}
              justSaved={justSaved}
              justCopiedLink={justCopiedLink}
            />
          </div>
        </div>
      </main>

      <HowItWorks />

      <SavedProjectsModal
        isOpen={isSavedModalOpen}
        projects={savedProjects}
        onClose={() => setIsSavedModalOpen(false)}
        onLoadProject={handleLoadProject}
        onDeleteProject={handleDeleteProject}
      />
    </div>
  );
}
