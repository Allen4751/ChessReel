import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Film,
  FolderOpen,
  GraduationCap,
  Palette,
  Sliders,
  Upload,
} from 'lucide-react';
import type {
  AspectRatio,
  CoachGameReport,
  ExportQuality,
  MoveOverride,
  ParsedGame,
  PlaybackSpeed,
  ReelSettings,
} from '../lib/chess/types';
import type {
  CoachAnalysisProgress,
  CoachDepthPreset,
} from '../lib/coach/coachAnalyzer';
import { triggerHapticImpact } from '../lib/native/bridge';
import type { ExportProgress } from '../lib/video/encoder';
import { CoachReviewPanel } from './CoachReviewPanel';
import { CustomizePanel } from './CustomizePanel';
import { GameImporter } from './GameImporter';
import { ReelPreview } from './ReelPreview';

export type MobileDrawerTab = 'import' | 'coach' | 'look' | 'audio' | 'export';
type SheetSize = 'collapsed' | 'half' | 'expanded';

interface MobileStudioShellProps {
  pgnText: string;
  effectiveGame: ParsedGame;
  settings: ReelSettings;
  parseError: string | null;
  isOnline: boolean;
  savedCount: number;
  cachedVideosCount: number;
  estimatedDurationSec: number;
  readyUpdate?: { version: string; onApply: () => void } | null;
  apkUpdate?: { version?: string; url: string; message: string } | null;
  exportedMeta: {
    speed: PlaybackSpeed;
    durationSec: number;
    aspectRatio: AspectRatio;
    quality: ExportQuality;
  } | null;
  exportProgress: ExportProgress | null;
  exportError: string | null;
  exportedVideoUrl: string | null;
  isExporting: boolean;
  shareStatusMessage: string | null;
  justSaved: boolean;
  justCopiedLink: boolean;
  onLoadPgn: (pgn: string, orientationHint?: 'white' | 'black') => void;
  onSettingsPatch: (patch: Partial<ReelSettings>) => void;
  onUpdateMoveOverride: (ply: number, patch: MoveOverride) => void;
  onStartExport: () => void;
  onCancelExport: () => void;
  onShareExportedVideo: () => Promise<void>;
  onSaveExportedCopy: () => Promise<void>;
  onSaveProject: () => void;
  onCopyShareLink: () => void;
  onOpenLibrary: () => void;
  // Coach Review props
  coachReport: CoachGameReport | null;
  isCoachAnalyzing: boolean;
  coachProgress: CoachAnalysisProgress | null;
  coachError: string | null;
  coachDepthPreset: CoachDepthPreset;
  onChangeCoachDepthPreset: (preset: CoachDepthPreset) => void;
  onRunCoachReview: () => void;
  onCancelCoachReview: () => void;
  activePly: number | null;
  jumpRequest: { ply: number; token: number } | null;
  onJumpToPly: (ply: number) => void;
  onActivePlyChange: (ply: number | null) => void;
  coachAppliedToReel: boolean;
  onApplyCoachToReel: () => void;
  onClearCoachFromReel: () => void;
  reviewMode: boolean;
  onToggleReviewMode: (next?: boolean) => void;
}

export const MobileStudioShell: React.FC<MobileStudioShellProps> = ({
  pgnText,
  effectiveGame,
  settings,
  parseError,
  isOnline,
  savedCount,
  cachedVideosCount,
  estimatedDurationSec,
  readyUpdate = null,
  apkUpdate = null,
  exportedMeta,
  exportProgress,
  exportError,
  exportedVideoUrl,
  isExporting,
  shareStatusMessage,
  justSaved,
  justCopiedLink,
  onLoadPgn,
  onSettingsPatch,
  onUpdateMoveOverride,
  onStartExport,
  onCancelExport,
  onShareExportedVideo,
  onSaveExportedCopy,
  onSaveProject,
  onCopyShareLink,
  onOpenLibrary,
  coachReport,
  isCoachAnalyzing,
  coachProgress,
  coachError,
  coachDepthPreset,
  onChangeCoachDepthPreset,
  onRunCoachReview,
  onCancelCoachReview,
  activePly,
  jumpRequest,
  onJumpToPly,
  onActivePlyChange,
  coachAppliedToReel,
  onApplyCoachToReel,
  onClearCoachFromReel,
  reviewMode,
  onToggleReviewMode,
}) => {
  const [activeTab, setActiveTab] = useState<MobileDrawerTab>('look');
  // Start collapsed on portrait phones so the video preview renders at full phone width immediately
  const [sheetSize, setSheetSize] = useState<SheetSize>('collapsed');
  const dragStartYRef = useRef<number | null>(null);
  const [splitView, setSplitView] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px), (orientation: landscape)');
    const update = () => setSplitView(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  const totalSavedItems = savedCount + cachedVideosCount;

  const tabs: Array<{
    id: MobileDrawerTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'import', label: 'Import', icon: Upload },
    { id: 'coach', label: 'Coach', icon: GraduationCap },
    { id: 'look', label: 'Look', icon: Palette },
    { id: 'audio', label: 'Pace', icon: Sliders },
    { id: 'export', label: 'Export', icon: Film },
  ];

  const handleSelectTab = (tab: MobileDrawerTab) => {
    void triggerHapticImpact('light');
    if (splitView) {
      setActiveTab(tab);
      return;
    }
    if (activeTab === tab && sheetSize !== 'collapsed') {
      setSheetSize('collapsed');
      return;
    }
    setActiveTab(tab);
    if (tab === 'import') {
      setSheetSize('expanded');
    } else if (sheetSize === 'collapsed') {
      setSheetSize('half');
    }
  };

  const handleHandleTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    dragStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleHandleTouchEnd = (e: React.TouchEvent<HTMLButtonElement>) => {
    const startY = dragStartYRef.current;
    dragStartYRef.current = null;
    if (startY === null) return;
    const endY = e.changedTouches[0]?.clientY ?? startY;
    const deltaY = endY - startY;
    if (deltaY < -28) {
      setSheetSize((cur) => (cur === 'collapsed' ? 'half' : 'expanded'));
    } else if (deltaY > 28) {
      setSheetSize((cur) => (cur === 'expanded' ? 'half' : 'collapsed'));
    }
  };

  const cycleSheetSize = () => {
    setSheetSize((cur) =>
      cur === 'collapsed' ? 'half' : cur === 'half' ? 'expanded' : 'collapsed',
    );
  };

  // Video-first allocation: collapsed gives ~88% height to stage; half keeps ~62% height for video
  const previewContainerClass =
    sheetSize === 'collapsed'
      ? 'flex-1 min-h-0'
      : sheetSize === 'expanded'
        ? 'h-[30dvh] min-h-[170px] max-h-[250px] shrink-0'
        : 'flex-1 min-h-[250px]';

  const drawerContainerClass =
    sheetSize === 'collapsed'
      ? 'flex-none'
      : sheetSize === 'expanded'
        ? 'flex-1 min-h-0'
        : 'h-[42dvh] min-h-[220px] max-h-[400px] shrink-0';

  return (
    <div style={{ height: 'var(--app-h, 100dvh)' }} className="flex flex-col lg:grid lg:grid-cols-[88px_minmax(0,1fr)_minmax(400px,32vw)] lg:grid-rows-[auto_minmax(0,1fr)] bg-[#262421] overflow-hidden select-none">
      {/* Compact Safe-Area Top Header */}
      <header className="pt-safe bg-[#262421] border-b border-black/30 shrink-0 z-30 lg:col-span-3">
        <div className="h-12 landscape:h-10 lg:h-14! px-3.5 lg:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-[#81B64C] flex items-center justify-center shrink-0" aria-hidden="true">
              <Film className="w-4 h-4 text-white" />
            </span>
            <span className="text-lg font-black tracking-tight text-white whitespace-nowrap">
              ChessReel
            </span>
            {!isOnline && (
              <span className="text-xs font-medium text-amber-400 whitespace-nowrap">
                · Offline
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {readyUpdate ? (
              <button
                type="button"
                onClick={readyUpdate.onApply}
                className="min-h-[30px] px-2.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                Update Ready · Reload
              </button>
            ) : apkUpdate ? (
              <a
                href={apkUpdate.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[30px] px-2.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                New APK
              </a>
            ) : null}
            <button
              type="button"
              onClick={onOpenLibrary}
              className="min-h-[36px] px-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-white/85 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
            >
              <FolderOpen className="w-4 h-4 text-[#81B64C]" />
              Library{totalSavedItems > 0 ? ` (${totalSavedItems})` : ''}
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('export');
                setSheetSize('half');
              }}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#81B64C] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[0_2px_0_#5C8A32] active:translate-y-px cursor-pointer whitespace-nowrap shrink-0"
            >
              <Film className="w-3.5 h-3.5" />
              Make video
            </button>
          </div>
        </div>
      </header>

      {/* Responsive Workspace Body: Stacked on Portrait Phones, 2-Column Side-by-Side on Tablets / Landscape */}
      <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-12 landscape:grid landscape:grid-cols-12 overflow-hidden lg:contents!">
        {/* Pinned Video Preview Stage */}
        <div
          className={`${previewContainerClass} md:col-span-6 md:h-full md:max-h-none md:min-h-0 md:flex-none lg:h-full! lg:max-h-none! landscape:col-span-6 landscape:h-full landscape:max-h-none landscape:min-h-0 landscape:flex-none lg:col-span-1! lg:col-start-2 lg:row-start-2 lg:bg-[#1f1d1b] min-w-0 min-h-0 overflow-hidden`}
        >
          <ReelPreview
            game={effectiveGame}
            settings={settings}
            variant="mobile-pinned"
            sheetExpanded={sheetSize !== 'collapsed'}
            onToggleOrientation={() =>
              onSettingsPatch({
                orientation: settings.orientation === 'white' ? 'black' : 'white',
              })
            }
            onToggleSound={() =>
              onSettingsPatch({ soundEnabled: !settings.soundEnabled })
            }
            onUpdateMoveOverride={onUpdateMoveOverride}
            jumpRequest={jumpRequest}
            onActivePlyChange={onActivePlyChange}
            coachReport={coachReport}
            isCoachAnalyzing={isCoachAnalyzing}
            reviewMode={reviewMode}
            onToggleReviewMode={onToggleReviewMode}
            onRunCoachReview={onRunCoachReview}
          />
        </div>

        {/* Slide-Up / Side Bottom Drawer */}
        <section
          aria-label="Reel Editor Drawer"
          className={`${drawerContainerClass} md:col-span-6 md:h-full md:max-h-none landscape:col-span-6 landscape:h-full landscape:max-h-none lg:col-span-1! lg:col-start-3 lg:row-start-2 min-w-0 min-h-0 flex flex-col bg-[#312E2B] rounded-t-3xl md:rounded-none landscape:rounded-none md:border-l landscape:border-l border-white/10 shadow-[0_-8px_30px_rgba(0,0,0,0.35)] overflow-hidden`}
        >
          {/* Portrait Grab / Size Toggle Handle */}
          <button
            type="button"
            onClick={cycleSheetSize}
            onTouchStart={handleHandleTouchStart}
            onTouchEnd={handleHandleTouchEnd}
            aria-label="Toggle preview and drawer height"
            className="md:hidden landscape:hidden w-full py-1.5 px-4 flex items-center justify-between border-b border-white/10 bg-[#312E2B] shrink-0 cursor-pointer"
          >
            <span className="text-[11px] font-semibold text-white/70 capitalize">
              {sheetSize === 'collapsed'
                ? 'Customize Reel'
                : activeTab === 'audio'
                  ? 'Pace & SFX'
                  : activeTab}
            </span>
            <span className="w-10 h-1 rounded-full bg-white/25" />
            <span className="text-[11px] font-medium text-[#9ccc65] flex items-center gap-0.5">
              {sheetSize === 'collapsed' ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  Edit Controls
                </>
              ) : sheetSize === 'half' ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  Expand
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  Full Preview
                </>
              )}
            </span>
          </button>

          {/* Scrollable Active Drawer Content (always visible on tablet/landscape split) */}
          <div
            className={`${
              sheetSize === 'collapsed' ? 'hidden md:block landscape:block' : ''
            } flex-1 overflow-y-auto px-4 py-3 select-text`}
          >
            {activeTab === 'import' ? (
              <GameImporter
                pgnText={pgnText}
                onLoadPgn={onLoadPgn}
                error={parseError}
                isOnline={isOnline}
                compact
                onGameLoaded={() => setActiveTab('coach')}
              />
            ) : activeTab === 'coach' ? (
              <CoachReviewPanel
                game={effectiveGame}
                report={coachReport}
                isAnalyzing={isCoachAnalyzing}
                progress={coachProgress}
                error={coachError}
                depthPreset={coachDepthPreset}
                onChangeDepthPreset={onChangeCoachDepthPreset}
                onRunReview={onRunCoachReview}
                onCancelReview={onCancelCoachReview}
                activePly={activePly}
                onJumpToPly={onJumpToPly}
                coachAppliedToReel={coachAppliedToReel}
                onApplyToReel={onApplyCoachToReel}
                onClearFromReel={onClearCoachFromReel}
                onStartGuidedReview={() => {
                  onToggleReviewMode(true);
                  setSheetSize('collapsed');
                }}
                compact
              />
            ) : (
              <CustomizePanel
                settings={settings}
                excitingCount={effectiveGame.excitingMovePlies.length}
                totalMoves={effectiveGame.moves.length}
                hasClocksInPgn={effectiveGame.metadata.hasClocks}
                detectedOpening={effectiveGame.metadata.opening}
                estimatedDurationSec={estimatedDurationSec}
                exportedMeta={exportedMeta}
                onChange={onSettingsPatch}
                exportProgress={exportProgress}
                exportError={exportError}
                exportedVideoUrl={exportedVideoUrl}
                isExporting={isExporting}
                onStartExport={onStartExport}
                onCancelExport={onCancelExport}
                onShareExportedVideo={onShareExportedVideo}
                onSaveExportedCopy={onSaveExportedCopy}
                shareStatusMessage={shareStatusMessage}
                onSaveProject={onSaveProject}
                onCopyShareLink={onCopyShareLink}
                onOpenLibrary={onOpenLibrary}
                cachedVideosCount={cachedVideosCount}
                justSaved={justSaved}
                justCopiedLink={justCopiedLink}
                mobileSection={activeTab}
              />
            )}
          </div>
        </section>
      </div>

      {/* Fixed Thumb-Zone Bottom Tab Navigation Rail */}
      <nav
        aria-label="Mobile Studio Navigation"
        className="bg-[#262421] border-t border-black/30 pb-safe shrink-0 z-30 lg:col-start-1 lg:row-start-2 lg:border-t-0 lg:border-r lg:pb-0"
      >
        <div className="grid grid-cols-5 h-13 landscape:h-10 lg:flex lg:flex-col lg:h-auto! lg:gap-1 lg:p-2 lg:pt-4">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id && (splitView || sheetSize !== 'collapsed');
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`min-h-[40px] lg:min-h-[68px] lg:rounded-xl flex flex-col landscape:flex-row lg:flex-col! items-center justify-center gap-0.5 landscape:gap-1.5 lg:gap-1 transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#81B64C] font-bold lg:bg-white/5'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 sm:w-5 sm:h-5 lg:w-6 lg:h-6" />
                <span className="text-[11px] leading-none whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
