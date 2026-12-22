import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  Film,
  FolderOpen,
  ImagePlus,
  Loader2,
  Music,
  Share2,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type {
  AspectRatio,
  BackgroundStyle,
  BoardTheme,
  ClockPreset,
  DramaticHoldLevel,
  ExportQuality,
  MusicTrackId,
  PieceSetId,
  PlaybackSpeed,
  ReelSettings,
  SoundPackId,
} from '../lib/chess/types';
import { decodeUploadedAudioFile, setCustomMusicData } from '../lib/audio/music';
import { ensureSoundPackLoaded, playSoundCue } from '../lib/audio/sounds';
import { getCanvasResolution } from '../lib/render/board';
import { saveCustomAudioToVault } from '../lib/storage/offlineVault';
import type { ExportProgress } from '../lib/video/encoder';

interface CustomizePanelProps {
  settings: ReelSettings;
  excitingCount: number;
  totalMoves: number;
  hasClocksInPgn: boolean;
  detectedOpening?: string;
  estimatedDurationSec: number;
  exportedMeta: {
    speed: PlaybackSpeed;
    durationSec: number;
    aspectRatio: AspectRatio;
    quality: ExportQuality;
  } | null;
  onChange: (patch: Partial<ReelSettings>) => void;
  exportProgress: ExportProgress | null;
  exportError: string | null;
  exportedVideoUrl: string | null;
  isExporting: boolean;
  onStartExport: () => void;
  onCancelExport: () => void;
  onShareExportedVideo: () => Promise<void>;
  onSaveExportedCopy: () => Promise<void>;
  shareStatusMessage?: string | null;
  onSaveProject: () => void;
  onCopyShareLink: () => void;
  onOpenLibrary?: () => void;
  cachedVideosCount?: number;
  justSaved: boolean;
  justCopiedLink: boolean;
  mobileSection?: 'look' | 'audio' | 'export';
}

type CustomizeTab = 'look' | 'pacing' | 'overlays' | 'audio';

const HOOK_SUGGESTIONS = [
  'Spot the winning sacrifice!',
  'Can you find the mate?',
  'Grandmaster brilliance in 60s',
  'Never resign too early!',
];

async function resizeLogoToSquareDataUrl(file: File, size = 128): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not process image.'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

export const CustomizePanel: React.FC<CustomizePanelProps> = ({
  settings,
  excitingCount,
  totalMoves,
  hasClocksInPgn,
  detectedOpening,
  estimatedDurationSec,
  exportedMeta,
  onChange,
  exportProgress,
  exportError,
  exportedVideoUrl,
  isExporting,
  onStartExport,
  onCancelExport,
  onShareExportedVideo,
  onSaveExportedCopy,
  shareStatusMessage,
  onSaveProject,
  onCopyShareLink,
  onOpenLibrary,
  cachedVideosCount = 0,
  justSaved,
  justCopiedLink,
  mobileSection,
}) => {
  const [activeTab, setActiveTab] = useState<CustomizeTab>('look');
  const [mobileLookSubTab, setMobileLookSubTab] = useState<'board' | 'overlays'>('board');
  const [audioUploadError, setAudioUploadError] = useState<string | null>(null);
  const [isDecodingAudio, setIsDecodingAudio] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);

  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const speeds: Array<{ value: PlaybackSpeed; label: string }> = [
    { value: 0.05, label: '0.05x' },
    { value: 0.1, label: '0.1x' },
    { value: 0.15, label: '0.15x' },
    { value: 0.2, label: '0.2x' },
    { value: 0.25, label: '0.25x' },
    { value: 0.5, label: '0.5x' },
    { value: 0.75, label: '0.75x' },
    { value: 1, label: '1x' },
    { value: 1.5, label: '1.5x' },
    { value: 2, label: '2x' },
  ];

  const tabs: Array<{ id: CustomizeTab; label: string }> = [
    { id: 'look', label: 'Look' },
    { id: 'pacing', label: 'Pacing' },
    { id: 'overlays', label: 'Overlays' },
    { id: 'audio', label: 'Audio' },
  ];

  const currentRes = getCanvasResolution(settings.aspectRatio, settings.exportQuality);

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAudioUploadError(null);
    setIsDecodingAudio(true);
    try {
      const { samples, durationSec } = await decodeUploadedAudioFile(file, 44100);
      const label = `${file.name} (${Math.round(durationSec)}s)`;
      setCustomMusicData(samples, 44100);
      await saveCustomAudioToVault(label, samples, 44100);
      onChange({
        musicTrack: 'custom',
        customMusicName: label,
      });
    } catch (err) {
      setAudioUploadError(
        err instanceof Error ? err.message : 'Could not decode that audio file.',
      );
    } finally {
      setIsDecodingAudio(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError(null);
    try {
      const dataUrl = await resizeLogoToSquareDataUrl(file, 128);
      onChange({ watermarkLogoDataUrl: dataUrl });
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Could not load logo image.');
    }
  };

  const renderLookSection = () => (
    <div className="space-y-4">
      <div>
        <label className="block text-xs font-semibold text-gray-700 mb-2">
          Board Design
        </label>
        <div className="grid grid-cols-2 gap-2">
          {([
            { id: 'brown', label: 'Classic Brown', swatchA: '#F0D9B5', swatchB: '#B58863' },
            { id: 'classic', label: 'Tournament Green', swatchA: '#EEEED2', swatchB: '#769656' },
            { id: 'blue', label: 'Tournament Blue', swatchA: '#EAE9D2', swatchB: '#4B7399' },
            { id: 'walnut', label: 'Walnut & Gold', swatchA: '#E7CEA8', swatchB: '#8B5A2B' },
            { id: 'dark', label: 'Dark Slate', swatchA: '#A6B0BE', swatchB: '#3B4554' },
          ] as Array<{ id: BoardTheme; label: string; swatchA: string; swatchB: string }>).map(
            (item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onChange({ theme: item.id })}
                className={`min-h-[44px] flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  settings.theme === item.id
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                    : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                <span className="w-4 h-4 rounded overflow-hidden grid grid-cols-2 shrink-0 border border-black/10">
                  <span style={{ backgroundColor: item.swatchA }} />
                  <span style={{ backgroundColor: item.swatchB }} />
                  <span style={{ backgroundColor: item.swatchB }} />
                  <span style={{ backgroundColor: item.swatchA }} />
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            ),
          )}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-gray-700 mb-2">
          Piece Style
        </label>
        <div className="grid grid-cols-2 gap-2">
          {([
            { id: 'cburnett', label: 'cburnett (Lichess)' },
            { id: 'neo', label: 'Neo (Modern)' },
            { id: 'alpha', label: 'Alpha (Crisp)' },
            { id: 'merida', label: 'Merida (Wood)' },
          ] as Array<{ id: PieceSetId; label: string }>).map((ps) => (
            <button
              key={ps.id}
              type="button"
              onClick={() => onChange({ pieceSet: ps.id })}
              className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold text-left transition-colors cursor-pointer ${
                settings.pieceSet === ps.id
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {ps.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-gray-700 mb-2">
          Background Texture
        </label>
        <div className="grid grid-cols-2 gap-2">
          {([
            { id: 'gradient', label: 'Studio Gradient' },
            { id: 'wood', label: 'Wood Grain' },
            { id: 'felt', label: 'Tournament Felt' },
            { id: 'solid', label: 'Custom Color' },
          ] as Array<{ id: BackgroundStyle; label: string }>).map((bg) => (
            <button
              key={bg.id}
              type="button"
              onClick={() => onChange({ backgroundStyle: bg.id })}
              className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold text-left transition-colors cursor-pointer ${
                settings.backgroundStyle === bg.id
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {bg.label}
            </button>
          ))}
        </div>
        {settings.backgroundStyle === 'solid' && (
          <div className="mt-2 flex items-center gap-2">
            <input
              type="color"
              value={settings.customBgColor}
              onChange={(e) => onChange({ customBgColor: e.target.value })}
              className="w-9 h-9 rounded border border-gray-300 cursor-pointer"
            />
            <span className="text-xs font-mono text-gray-600">
              {settings.customBgColor}
            </span>
          </div>
        )}
      </div>

      <div>
        <label className="block text-xs font-semibold text-gray-700 mb-2">
          Video Aspect Ratio
        </label>
        <div className="grid grid-cols-2 gap-2">
          {([
            { id: '9:16', label: '9:16 Vertical', sub: 'Reels / Shorts' },
            { id: '16:9', label: '16:9 Widescreen', sub: 'YouTube' },
          ] as Array<{ id: AspectRatio; label: string; sub: string }>).map((ratio) => (
            <button
              key={ratio.id}
              type="button"
              onClick={() => onChange({ aspectRatio: ratio.id })}
              className={`min-h-[44px] px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                settings.aspectRatio === ratio.id
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <div className="text-xs font-semibold">{ratio.label}</div>
              <div className="text-[11px] opacity-75">{ratio.sub}</div>
            </button>
          ))}
        </div>
      </div>

      <label className="min-h-[44px] flex items-center justify-between gap-2 cursor-pointer pt-2 border-t border-gray-100">
        <span className="text-xs font-medium text-gray-800">
          Board Coordinates (a–h, 1–8)
        </span>
        <input
          type="checkbox"
          checked={settings.showCoordinates}
          onChange={(e) => onChange({ showCoordinates: e.target.checked })}
          className="w-5 h-5 accent-emerald-700 rounded cursor-pointer"
        />
      </label>
    </div>
  );

  const renderPacingSection = () => (
    <div className="space-y-4">
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="block text-xs font-semibold text-gray-700">
            Video Speed
          </label>
          <span className="text-[11px] text-gray-500">
            {settings.speed <= 0.2
              ? `Very slow · about ${(0.42 / settings.speed).toFixed(1)}s pause before each move`
              : settings.speed < 1
              ? 'Slower study pace'
              : settings.speed > 1
                ? 'Faster blitz pace'
                : 'Standard pace'}
          </span>
        </div>
        <div className="grid grid-cols-4 sm:grid-cols-5 gap-1 p-1 bg-gray-100 rounded-lg">
          {speeds.map((sp) => (
            <button
              key={sp.value}
              type="button"
              onClick={() => onChange({ speed: sp.value })}
              className={`min-h-[40px] py-1.5 text-xs font-mono tabular-nums font-semibold rounded-md transition-colors cursor-pointer ${
                settings.speed === sp.value
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {sp.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pt-2 border-t border-gray-100">
        <div className="flex items-center justify-between mb-1.5">
          <label className="block text-xs font-semibold text-gray-700">
            Pause on Key Moves (!! / ? / Captions)
          </label>
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 bg-gray-100 rounded-lg">
          {([
            { id: 'off', label: 'Uniform' },
            { id: 'balanced', label: 'Balanced' },
            { id: 'dramatic', label: 'Dramatic' },
          ] as Array<{ id: DramaticHoldLevel; label: string }>).map((lvl) => (
            <button
              key={lvl.id}
              type="button"
              onClick={() => onChange({ dramaticHold: lvl.id })}
              className={`min-h-[40px] py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                settings.dramaticHold === lvl.id
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {lvl.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-gray-500 mt-1.5">
          Gives viewers extra time on checks, sacrifices, blunders, and captions.
        </p>
      </div>

      <div className="pt-2 border-t border-gray-100 space-y-2.5">
        <div className="flex items-center justify-between">
          <label className="text-xs font-semibold text-gray-700 tabular-nums">
            Clip Trim Range (Ply 1–{totalMoves})
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() =>
                onChange({
                  clipStartPly: Math.max(1, totalMoves - 11),
                  clipEndPly: totalMoves,
                })
              }
              className="min-h-[36px] text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
            >
              Final 12
            </button>
            <button
              type="button"
              onClick={() => onChange({ clipStartPly: 1, clipEndPly: totalMoves })}
              className="min-h-[36px] text-[11px] font-semibold text-gray-600 hover:underline cursor-pointer"
            >
              Full Game
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-gray-500 mb-1">
              Start Ply
            </label>
            <input
              type="number"
              min={1}
              max={settings.clipEndPly}
              value={settings.clipStartPly}
              onChange={(e) => {
                const val = Math.max(
                  1,
                  Math.min(settings.clipEndPly, Number(e.target.value) || 1),
                );
                onChange({ clipStartPly: val });
              }}
              className="w-full min-h-[40px] rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-mono tabular-nums text-gray-900"
            />
          </div>
          <div>
            <label className="block text-[11px] text-gray-500 mb-1">
              End Ply
            </label>
            <input
              type="number"
              min={settings.clipStartPly}
              max={totalMoves}
              value={settings.clipEndPly}
              onChange={(e) => {
                const val = Math.max(
                  settings.clipStartPly,
                  Math.min(totalMoves, Number(e.target.value) || totalMoves),
                );
                onChange({ clipEndPly: val });
              }}
              className="w-full min-h-[40px] rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-mono tabular-nums text-gray-900"
            />
          </div>
        </div>
      </div>

      {totalMoves > 14 && (
        <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer pt-2 border-t border-gray-100">
          <div>
            <span className="text-xs font-semibold text-gray-800 block">
              Highlight Reel Mode
            </span>
            <span className="text-[11px] text-gray-500">
              Focus on {excitingCount} tactical captures, checks &amp; mates
            </span>
          </div>
          <input
            type="checkbox"
            checked={settings.highlightMode}
            onChange={(e) => onChange({ highlightMode: e.target.checked })}
            className="w-5 h-5 accent-emerald-700 rounded cursor-pointer"
          />
        </label>
      )}
    </div>
  );

  const renderOverlaysSection = () => (
    <div className="space-y-3">
      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-xs font-semibold text-gray-700">
            Hook Headline (optional)
          </label>
          <button
            type="button"
            onClick={() => {
              const next =
                HOOK_SUGGESTIONS[
                  (HOOK_SUGGESTIONS.indexOf(settings.hookText) + 1) %
                    HOOK_SUGGESTIONS.length
                ];
              onChange({ hookText: next });
            }}
            className="min-h-[32px] text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
          >
            Suggest Hook
          </button>
        </div>
        <input
          type="text"
          value={settings.hookText}
          onChange={(e) => onChange({ hookText: e.target.value })}
          placeholder="e.g. Can you spot the mate in 3?"
          maxLength={64}
          className="w-full min-h-[40px] rounded-md border border-gray-300 px-2.5 py-1.5 text-xs text-gray-900 focus:border-emerald-700 focus:outline-none"
        />
      </div>

      <div className="space-y-1.5 pt-1 border-t border-gray-100">
        {[
          {
            label: 'Evaluation Bar (White / Black)',
            checked: settings.showEvalBar,
            onToggle: (v: boolean) => onChange({ showEvalBar: v }),
          },
          {
            label: 'Captured Material & Advantage',
            checked: settings.showCapturedMaterial,
            onToggle: (v: boolean) => onChange({ showCapturedMaterial: v }),
          },
          {
            label: 'Move Quality Badges (!! / ??)',
            checked: settings.showMoveBadges,
            onToggle: (v: boolean) => onChange({ showMoveBadges: v }),
          },
          {
            label: 'Checkmate Victory Banner',
            checked: settings.showCheckmateBanner,
            onToggle: (v: boolean) => onChange({ showCheckmateBanner: v }),
          },
          {
            label: `Opening Name${detectedOpening ? ` (${detectedOpening})` : ''}`,
            checked: settings.showOpening,
            onToggle: (v: boolean) => onChange({ showOpening: v }),
          },
        ].map((item) => (
          <label
            key={item.label}
            className="min-h-[40px] flex items-center justify-between gap-2 cursor-pointer"
          >
            <span className="text-xs font-medium text-gray-800">{item.label}</span>
            <input
              type="checkbox"
              checked={item.checked}
              onChange={(e) => item.onToggle(e.target.checked)}
              className="w-5 h-5 accent-emerald-700 rounded cursor-pointer"
            />
          </label>
        ))}

        <div className="space-y-1.5">
          <label className="min-h-[40px] flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-xs font-medium text-gray-800">Player Clocks</span>
            <input
              type="checkbox"
              checked={settings.showClocks}
              onChange={(e) => onChange({ showClocks: e.target.checked })}
              className="w-5 h-5 accent-emerald-700 rounded cursor-pointer"
            />
          </label>
          {settings.showClocks && (
            <select
              value={settings.clockPreset}
              onChange={(e) => onChange({ clockPreset: e.target.value as ClockPreset })}
              aria-label="Clock source"
              className="w-full min-h-[40px] rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-800"
            >
              <option value="pgn">
                {hasClocksInPgn ? 'Use PGN Timestamps' : 'PGN Timestamps (none in game)'}
              </option>
              <option value="bullet-1">Simulate 1+0 Bullet</option>
              <option value="blitz-3">Simulate 3+2 Blitz</option>
              <option value="blitz-5">Simulate 5+0 Blitz</option>
              <option value="rapid-10">Simulate 10+0 Rapid</option>
            </select>
          )}
        </div>

        <label className="min-h-[40px] flex items-center justify-between gap-2 cursor-pointer">
          <span className="text-xs font-medium text-gray-800">
            Intro &amp; Outro Cards
          </span>
          <input
            type="checkbox"
            checked={settings.showIntroCard && settings.showOutroCard}
            onChange={(e) =>
              onChange({
                showIntroCard: e.target.checked,
                showOutroCard: e.target.checked,
              })
            }
            className="w-5 h-5 accent-emerald-700 rounded cursor-pointer"
          />
        </label>
      </div>

      <div className="space-y-2.5 pt-2 border-t border-gray-100">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-medium text-gray-600 mb-1">
              White Player
            </label>
            <input
              type="text"
              value={settings.whiteDisplayName}
              onChange={(e) => onChange({ whiteDisplayName: e.target.value })}
              className="w-full min-h-[38px] rounded-md border border-gray-300 px-2.5 py-1.5 text-xs text-gray-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-gray-600 mb-1">
              Black Player
            </label>
            <input
              type="text"
              value={settings.blackDisplayName}
              onChange={(e) => onChange({ blackDisplayName: e.target.value })}
              className="w-full min-h-[38px] rounded-md border border-gray-300 px-2.5 py-1.5 text-xs text-gray-900"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-medium text-gray-600 mb-1">
              Result
            </label>
            <input
              type="text"
              value={settings.resultDisplay}
              onChange={(e) => onChange({ resultDisplay: e.target.value })}
              className="w-full min-h-[38px] rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-mono text-gray-900"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-gray-600 mb-1">
              Watermark Text
            </label>
            <input
              type="text"
              value={settings.watermarkText}
              onChange={(e) => onChange({ watermarkText: e.target.value })}
              placeholder="@yourhandle"
              maxLength={40}
              className="w-full min-h-[38px] rounded-md border border-gray-300 px-2.5 py-1.5 text-xs text-gray-900"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-gray-600 mb-1">
            Channel Logo / Avatar (optional)
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              onChange={handleLogoUpload}
              className="hidden"
            />
            {settings.watermarkLogoDataUrl ? (
              <>
                <img
                  src={settings.watermarkLogoDataUrl}
                  alt="Watermark logo preview"
                  className="w-8 h-8 rounded-full object-cover border border-gray-200 shrink-0"
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="min-h-[38px] px-3 py-1.5 rounded-md border border-gray-300 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer whitespace-nowrap"
                >
                  Change Logo
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ watermarkLogoDataUrl: undefined })}
                  aria-label="Remove logo"
                  className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-md border border-gray-300 bg-white text-xs font-medium text-gray-700 hover:bg-gray-50 cursor-pointer whitespace-nowrap"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                Upload Logo
              </button>
            )}
          </div>
          {logoError && (
            <p className="text-[11px] text-red-600 mt-1">{logoError}</p>
          )}
        </div>
      </div>
    </div>
  );

  const renderAudioSection = () => (
    <div className="space-y-4">
      <div className="space-y-2.5">
        <label className="min-h-[44px] flex items-center justify-between gap-3 cursor-pointer py-0.5">
          <div>
            <span className="text-xs font-semibold text-gray-800 block">
              Wooden Board Sound Effects
            </span>
            <span className="text-[11px] text-gray-500">
              Offline Chess.com wood taps, captures, castles &amp; checks
            </span>
          </div>
          <input
            type="checkbox"
            checked={settings.soundEnabled}
            onChange={(e) => onChange({ soundEnabled: e.target.checked })}
            className="w-5 h-5 accent-emerald-700 rounded cursor-pointer"
          />
        </label>

        {settings.soundEnabled && (
          <>
            <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-lg">
              {([
                { id: 'chesscom-audio', label: 'Chess.com Wood' },
                { id: 'studio-wood', label: 'Studio Wood' },
              ] as Array<{ id: SoundPackId; label: string }>).map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  onClick={async () => {
                    onChange({ soundPack: pack.id });
                    if (pack.id === 'chesscom-audio') {
                      await ensureSoundPackLoaded(pack.id);
                    }
                    playSoundCue('move', settings.sfxVolume, pack.id);
                  }}
                  className={`min-h-[40px] py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    settings.soundPack === pack.id
                      ? 'bg-white text-gray-900 shadow-xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {pack.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-gray-500 w-16 shrink-0">
                SFX Vol
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.sfxVolume}
                onChange={(e) => onChange({ sfxVolume: Number(e.target.value) })}
                className="flex-1 h-7 accent-emerald-700 cursor-pointer"
              />
              <span className="text-[11px] font-mono tabular-nums text-gray-600 w-9 text-right">
                {Math.round(settings.sfxVolume * 100)}%
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-gray-500 mr-1">Test:</span>
              {(['move', 'capture', 'castle', 'check'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={async () => {
                    if (settings.soundPack === 'chesscom-audio') {
                      await ensureSoundPackLoaded(settings.soundPack);
                    }
                    playSoundCue(kind, settings.sfxVolume, settings.soundPack);
                  }}
                  className="min-h-[36px] px-3 py-1 text-[11px] font-medium capitalize rounded border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 cursor-pointer"
                >
                  {kind}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="pt-3 border-t border-gray-100 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-gray-800 flex items-center gap-1.5">
            <Music className="w-3.5 h-3.5 text-emerald-700" />
            Background Music
          </span>
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*"
            onChange={handleAudioUpload}
            className="hidden"
          />
          <button
            type="button"
            disabled={isDecodingAudio}
            onClick={() => audioInputRef.current?.click()}
            className="min-h-[36px] inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer disabled:opacity-50"
          >
            <Upload className="w-3 h-3" />
            {isDecodingAudio ? 'Loading...' : 'Upload MP3 / WAV'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {([
            { id: 'none', label: 'No Music' },
            { id: 'lofi', label: 'Warm Lo-Fi' },
            { id: 'tension', label: 'Tactical Suspense' },
            { id: 'cinematic', label: 'Grandmaster Pad' },
          ] as Array<{ id: MusicTrackId; label: string }>).map((tr) => (
            <button
              key={tr.id}
              type="button"
              onClick={() => onChange({ musicTrack: tr.id })}
              className={`min-h-[42px] px-2.5 py-2 rounded-lg border text-xs font-semibold text-left transition-colors cursor-pointer truncate ${
                settings.musicTrack === tr.id
                  ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              {tr.label}
            </button>
          ))}
        </div>

        {settings.customMusicName && (
          <button
            type="button"
            onClick={() => onChange({ musicTrack: 'custom' })}
            className={`w-full min-h-[40px] px-2.5 py-2 rounded-lg border text-xs font-semibold text-left truncate cursor-pointer ${
              settings.musicTrack === 'custom'
                ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            Custom: {settings.customMusicName}
          </button>
        )}

        {audioUploadError && (
          <p className="text-[11px] text-red-600">{audioUploadError}</p>
        )}

        {settings.musicTrack !== 'none' && (
          <div className="flex items-center gap-2 pt-1">
            <span className="text-[11px] text-gray-500 w-16 shrink-0">
              Music Vol
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.musicVolume}
              onChange={(e) => onChange({ musicVolume: Number(e.target.value) })}
              className="flex-1 h-7 accent-emerald-700 cursor-pointer"
            />
            <span className="text-[11px] font-mono tabular-nums text-gray-600 w-9 text-right">
              {Math.round(settings.musicVolume * 100)}%
            </span>
          </div>
        )}
      </div>
    </div>
  );

  const renderExportSection = (embedded = false) => (
    <div className={embedded ? 'space-y-4' : 'bg-white border border-gray-200 rounded-xl p-5 space-y-4'}>
      <div>
        <h2 className="text-base font-bold text-gray-900">
          {embedded ? 'Export & Share Video' : '4. Export MP4'}
        </h2>
        <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
          30fps · {settings.speed}x speed · {estimatedDurationSec.toFixed(1)}s ·{' '}
          {currentRes.width}×{currentRes.height}
        </p>
      </div>

      {/* 720p Fast vs 1080p Studio Quality Preset */}
      <div>
        <label className="block text-xs font-semibold text-gray-700 mb-1.5">
          Export Preset
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onChange({ exportQuality: '720p' })}
            className={`min-h-[48px] px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
              settings.exportQuality === '720p'
                ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            <div className="text-xs font-semibold flex items-center gap-1">
              <Zap className="w-3.5 h-3.5 text-emerald-700" />
              720p Fast
            </div>
            <div className="text-[11px] font-mono tabular-nums opacity-75">
              {settings.aspectRatio === '9:16' ? '720×1280' : '1280×720'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onChange({ exportQuality: '1080p' })}
            className={`min-h-[48px] px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
              settings.exportQuality === '1080p'
                ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            <div className="text-xs font-semibold">1080p Studio</div>
            <div className="text-[11px] font-mono tabular-nums opacity-75">
              {settings.aspectRatio === '9:16' ? '1080×1920' : '1920×1080'}
            </div>
          </button>
        </div>
      </div>

      {!isExporting ? (
        <button
          type="button"
          onClick={onStartExport}
          className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 active:scale-[0.99] transition-all cursor-pointer"
        >
          <Film className="w-4 h-4" />
          Render &amp; Export MP4
        </button>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-gray-700 flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
              {exportProgress?.message || 'Preparing encoder...'}
            </span>
            <span className="font-mono tabular-nums font-semibold text-gray-900">
              {exportProgress?.percent ?? 0}%
            </span>
          </div>
          <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-700 transition-all duration-200"
              style={{ width: `${exportProgress?.percent ?? 5}%` }}
            />
          </div>
          <p className="text-[11px] text-gray-500">
            Screen wake lock active while rendering so export won&apos;t pause.
          </p>
          <button
            type="button"
            onClick={onCancelExport}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Cancel Render
          </button>
        </div>
      )}

      {exportError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {exportError}
        </div>
      )}

      {exportedVideoUrl && !isExporting && (
        <div className="space-y-2.5 pt-2 border-t border-gray-100">
          <div className="flex justify-center">
            <video
              src={exportedVideoUrl}
              controls
              playsInline
              className="max-w-full rounded-xl shadow-md max-h-60"
            />
          </div>
          {exportedMeta && (
            <p className="text-[11px] text-gray-500 text-center tabular-nums">
              {exportedMeta.quality} · {exportedMeta.speed}x · {exportedMeta.durationSec.toFixed(1)}s · Saved offline
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void onShareExportedVideo()}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Share2 className="w-4 h-4" />
              Share Video
            </button>
            <button
              type="button"
              onClick={() => void onSaveExportedCopy()}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Save MP4
            </button>
          </div>
          {shareStatusMessage && (
            <p className="text-[11px] text-emerald-700 text-center font-medium">
              {shareStatusMessage}
            </p>
          )}
        </div>
      )}

      {/* Save & Share Actions */}
      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-100">
        <button
          type="button"
          onClick={onSaveProject}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          {justSaved ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-700" />
              Saved
            </>
          ) : (
            <>
              <Bookmark className="w-3.5 h-3.5" />
              Save Project
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onCopyShareLink}
          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer whitespace-nowrap"
        >
          {justCopiedLink ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-700" />
              Link Copied
            </>
          ) : (
            <>
              <Share2 className="w-3.5 h-3.5" />
              Share Link
            </>
          )}
        </button>
      </div>

      {onOpenLibrary && (
        <button
          type="button"
          onClick={onOpenLibrary}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-gray-100 text-xs font-semibold text-gray-800 hover:bg-gray-200 transition-colors cursor-pointer"
        >
          <FolderOpen className="w-4 h-4 text-emerald-700" />
          Offline Library ({cachedVideosCount} videos saved)
        </button>
      )}
    </div>
  );

  // Mobile drawer mode renders the exact focused section without redundant outer chrome
  if (mobileSection === 'look') {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-lg">
          <button
            type="button"
            onClick={() => setMobileLookSubTab('board')}
            className={`min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mobileLookSubTab === 'board'
                ? 'bg-white text-gray-900 shadow-xs'
                : 'text-gray-600'
            }`}
          >
            Board &amp; Pieces
          </button>
          <button
            type="button"
            onClick={() => setMobileLookSubTab('overlays')}
            className={`min-h-[38px] text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              mobileLookSubTab === 'overlays'
                ? 'bg-white text-gray-900 shadow-xs'
                : 'text-gray-600'
            }`}
          >
            Cards &amp; Overlays
          </button>
        </div>
        {mobileLookSubTab === 'board' ? renderLookSection() : renderOverlaysSection()}
      </div>
    );
  }

  if (mobileSection === 'audio') {
    return (
      <div className="space-y-5">
        {renderPacingSection()}
        <div className="pt-4 border-t border-gray-200">
          {renderAudioSection()}
        </div>
      </div>
    );
  }

  if (mobileSection === 'export') {
    return renderExportSection(true);
  }

  // Desktop Two-Card Column Layout
  return (
    <div className="space-y-5">
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-gray-900">3. Customize Reel</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Style boards, pacing, overlays, sound effects, and music
          </p>
        </div>

        <div className="grid grid-cols-4 gap-1 p-1 bg-gray-100 rounded-lg">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'look' && renderLookSection()}
        {activeTab === 'pacing' && renderPacingSection()}
        {activeTab === 'overlays' && renderOverlaysSection()}
        {activeTab === 'audio' && renderAudioSection()}
      </div>

      {renderExportSection(false)}
    </div>
  );
};
