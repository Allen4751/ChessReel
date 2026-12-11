import React, { useState } from 'react';
import {
  Bookmark,
  Check,
  Download,
  Film,
  Loader2,
  Share2,
  X,
} from 'lucide-react';
import type {
  AspectRatio,
  BackgroundStyle,
  BoardTheme,
  PieceSetId,
  PlaybackSpeed,
  ReelSettings,
} from '../lib/chess/types';
import type { ExportProgress } from '../lib/video/encoder';
import { playSoundCue } from '../lib/audio/sounds';

interface CustomizePanelProps {
  settings: ReelSettings;
  excitingCount: number;
  totalMoves: number;
  hasClocksInPgn: boolean;
  hasStudioVoice: boolean;
  detectedOpening?: string;
  onChange: (patch: Partial<ReelSettings>) => void;
  exportProgress: ExportProgress | null;
  exportError: string | null;
  exportedVideoUrl: string | null;
  isExporting: boolean;
  onStartExport: () => void;
  onCancelExport: () => void;
  onSaveProject: () => void;
  onCopyShareLink: () => void;
  justSaved: boolean;
  justCopiedLink: boolean;
}

type CustomizeTab = 'look' | 'pacing' | 'overlays' | 'audio';

const HOOK_SUGGESTIONS = [
  'Spot the winning sacrifice!',
  'Can you find the mate?',
  'Grandmaster brilliance in 60s',
  'Never resign too early!',
];

export const CustomizePanel: React.FC<CustomizePanelProps> = ({
  settings,
  excitingCount,
  totalMoves,
  hasClocksInPgn,
  hasStudioVoice,
  detectedOpening,
  onChange,
  exportProgress,
  exportError,
  exportedVideoUrl,
  isExporting,
  onStartExport,
  onCancelExport,
  onSaveProject,
  onCopyShareLink,
  justSaved,
  justCopiedLink,
}) => {
  const [activeTab, setActiveTab] = useState<CustomizeTab>('look');

  const speeds: Array<{ value: PlaybackSpeed; label: string }> = [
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

  return (
    <div className="space-y-5">
      {/* Step 3: Tabbed Customize Panel */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-gray-900">3. Customize Reel</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Style boards, pieces, clip trim, overlays, and voice-over
          </p>
        </div>

        {/* Segmented Tab Bar */}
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

        {/* TAB 1: LOOK */}
        {activeTab === 'look' && (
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
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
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
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold text-left transition-colors cursor-pointer ${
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
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold text-left transition-colors cursor-pointer ${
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
                    className="w-8 h-8 rounded border border-gray-300 cursor-pointer"
                  />
                  <span className="text-xs font-mono text-gray-600">
                    {settings.customBgColor}
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-2">
                Output Resolution
              </label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { id: '9:16', label: '9:16 Vertical', sub: '1080×1920' },
                  { id: '16:9', label: '16:9 Widescreen', sub: '1920×1080' },
                ] as Array<{ id: AspectRatio; label: string; sub: string }>).map((ratio) => (
                  <button
                    key={ratio.id}
                    type="button"
                    onClick={() => onChange({ aspectRatio: ratio.id })}
                    className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      settings.aspectRatio === ratio.id
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                        : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <div className="text-xs font-semibold">{ratio.label}</div>
                    <div className="text-[11px] font-mono opacity-75">{ratio.sub}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: PACING & CLIP TRIM */}
        {activeTab === 'pacing' && (
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-semibold text-gray-700">
                  Video Speed
                </label>
                <span className="text-[11px] text-gray-500">
                  {settings.speed < 1
                    ? 'Slower study pace'
                    : settings.speed > 1
                      ? 'Faster blitz pace'
                      : 'Standard pace'}
                </span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 bg-gray-100 rounded-lg">
                {speeds.map((sp) => (
                  <button
                    key={sp.value}
                    type="button"
                    onClick={() => onChange({ speed: sp.value })}
                    className={`py-1.5 text-xs font-mono font-semibold rounded-md transition-colors cursor-pointer ${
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

            {/* Clip Range Trimming */}
            <div className="pt-2 border-t border-gray-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-gray-700">
                  Clip Trim Range (Ply 1–{totalMoves})
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        clipStartPly: Math.max(1, totalMoves - 11),
                        clipEndPly: totalMoves,
                      })
                    }
                    className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                  >
                    Final 12
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ clipStartPly: 1, clipEndPly: totalMoves })}
                    className="text-[11px] font-semibold text-gray-600 hover:underline cursor-pointer"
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
                      const val = Math.max(1, Math.min(settings.clipEndPly, Number(e.target.value) || 1));
                      onChange({ clipStartPly: val });
                    }}
                    className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-mono text-gray-900"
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
                    className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-mono text-gray-900"
                  />
                </div>
              </div>
            </div>

            {totalMoves > 14 && (
              <label className="flex items-center justify-between gap-3 cursor-pointer pt-2 border-t border-gray-100">
                <div>
                  <span className="text-xs font-semibold text-gray-800 block">
                    Highlight Reel Mode
                  </span>
                  <span className="text-[11px] text-gray-500">
                    Focus on {excitingCount} tactical captures, checks & mates
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.highlightMode}
                  onChange={(e) => onChange({ highlightMode: e.target.checked })}
                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                />
              </label>
            )}
          </div>
        )}

        {/* TAB 3: OVERLAYS & CARDS */}
        {activeTab === 'overlays' && (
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
                  className="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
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
                className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs text-gray-900 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="space-y-2 pt-1 border-t border-gray-100">
              <label className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                <span className="text-xs font-medium text-gray-800">
                  Evaluation Bar (White / Black)
                </span>
                <input
                  type="checkbox"
                  checked={settings.showEvalBar}
                  onChange={(e) => onChange({ showEvalBar: e.target.checked })}
                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                <span className="text-xs font-medium text-gray-800">
                  Captured Material & Advantage
                </span>
                <input
                  type="checkbox"
                  checked={settings.showCapturedMaterial}
                  onChange={(e) => onChange({ showCapturedMaterial: e.target.checked })}
                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                <span className="text-xs font-medium text-gray-800">
                  Move Quality Badges (!! / ??)
                </span>
                <input
                  type="checkbox"
                  checked={settings.showMoveBadges}
                  onChange={(e) => onChange({ showMoveBadges: e.target.checked })}
                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                <span className="text-xs font-medium text-gray-800">
                  Opening Name{detectedOpening ? ` (${detectedOpening})` : ''}
                </span>
                <input
                  type="checkbox"
                  checked={settings.showOpening}
                  onChange={(e) => onChange({ showOpening: e.target.checked })}
                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                <span className="text-xs font-medium text-gray-800">
                  Live PGN Clocks {!hasClocksInPgn ? '(no clk in PGN)' : ''}
                </span>
                <input
                  type="checkbox"
                  checked={settings.showClocks}
                  onChange={(e) => onChange({ showClocks: e.target.checked })}
                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer py-0.5">
                <span className="text-xs font-medium text-gray-800">
                  Intro & Outro Cards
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
                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                />
              </label>
            </div>

            <div className="space-y-2 pt-2 border-t border-gray-100">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">
                    White Player
                  </label>
                  <input
                    type="text"
                    value={settings.whiteDisplayName}
                    onChange={(e) => onChange({ whiteDisplayName: e.target.value })}
                    className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs text-gray-900"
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
                    className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs text-gray-900"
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
                    className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs font-mono text-gray-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">
                    Watermark
                  </label>
                  <input
                    type="text"
                    value={settings.watermarkText}
                    onChange={(e) => onChange({ watermarkText: e.target.value })}
                    placeholder="@yourhandle"
                    maxLength={40}
                    className="w-full rounded-md border border-gray-300 px-2.5 py-1.5 text-xs text-gray-900"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: AUDIO & VOICE-OVER */}
        {activeTab === 'audio' && (
          <div className="space-y-3.5">
            <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
              <div>
                <span className="text-xs font-semibold text-gray-800 block">
                  Wooden Board Sound Effects
                </span>
                <span className="text-[11px] text-gray-500">
                  Chess-style piece taps, captures, castles & checks
                </span>
              </div>
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) => onChange({ soundEnabled: e.target.checked })}
                className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
              />
            </label>

            {settings.soundEnabled && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-gray-500 mr-1">Test:</span>
                {(['move', 'capture', 'castle', 'check'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => playSoundCue(kind)}
                    className="px-2 py-1 text-[11px] font-medium capitalize rounded border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 cursor-pointer"
                  >
                    {kind}
                  </button>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-gray-100 space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer py-1">
                <div>
                  <span className="text-xs font-semibold text-gray-800 block">
                    Voice-Over Move Narration
                  </span>
                  <span className="text-[11px] text-gray-500">
                    Spoken commentary for moves & key moments
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={settings.voiceOverEnabled}
                  onChange={(e) => onChange({ voiceOverEnabled: e.target.checked })}
                  className="w-4 h-4 accent-emerald-700 rounded cursor-pointer"
                />
              </label>

              {settings.voiceOverEnabled && (
                <div className="space-y-2.5 bg-gray-50 border border-gray-200 rounded-lg p-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-gray-700 mb-1.5">
                      Narration Mode
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => onChange({ voiceMode: 'browser' })}
                        className={`px-2.5 py-1.5 rounded text-xs font-semibold border cursor-pointer ${
                          settings.voiceMode === 'browser'
                            ? 'bg-white border-emerald-700 text-emerald-900'
                            : 'bg-transparent border-gray-200 text-gray-600'
                        }`}
                      >
                        Live Browser Speech
                      </button>
                      <button
                        type="button"
                        onClick={() => onChange({ voiceMode: 'studio' })}
                        className={`px-2.5 py-1.5 rounded text-xs font-semibold border cursor-pointer ${
                          settings.voiceMode === 'studio'
                            ? 'bg-white border-emerald-700 text-emerald-900'
                            : 'bg-transparent border-gray-200 text-gray-600'
                        }`}
                      >
                        Studio AI (MP4 Audio)
                      </button>
                    </div>
                  </div>

                  {settings.voiceMode === 'studio' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                        Commentator Voice
                      </label>
                      <select
                        value={settings.voiceName}
                        onChange={(e) =>
                          onChange({
                            voiceName: e.target.value as ReelSettings['voiceName'],
                          })
                        }
                        className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
                      >
                        <option value="Kore">Kore (Clear & Balanced)</option>
                        <option value="Puck">Puck (Energetic)</option>
                        <option value="Charon">Charon (Deep & Calm)</option>
                        <option value="Fenrir">Fenrir (Dramatic)</option>
                        <option value="Zephyr">Zephyr (Bright)</option>
                      </select>
                      {!hasStudioVoice && (
                        <p className="mt-1.5 text-[11px] text-amber-700">
                          Studio AI MP4 voice requires a Gemini API key in Settings &gt; Secrets. Live Browser Speech works without a key.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Step 4: Render & Download MP4 */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-gray-900">4. Export MP4</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Renders 30fps H.264 video directly in your browser
          </p>
        </div>

        {!isExporting ? (
          <button
            type="button"
            onClick={onStartExport}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 transition-colors cursor-pointer"
          >
            <Film className="w-4 h-4" />
            Render & Export MP4
          </button>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-gray-700 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                {exportProgress?.message || 'Preparing encoder...'}
              </span>
              <span className="font-mono font-semibold text-gray-900">
                {exportProgress?.percent ?? 0}%
              </span>
            </div>
            <div className="w-full h-2 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-700 transition-all duration-200"
                style={{ width: `${exportProgress?.percent ?? 5}%` }}
              />
            </div>
            <button
              type="button"
              onClick={onCancelExport}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer"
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
          <div className="space-y-3 pt-2 border-t border-gray-100">
            <video
              src={exportedVideoUrl}
              controls
              playsInline
              className="w-full rounded-lg bg-black max-h-64"
            />
            <a
              href={exportedVideoUrl}
              download={`chessreel-${settings.whiteDisplayName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.mp4`}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 transition-colors"
            >
              <Download className="w-4 h-4" />
              Download MP4 File
            </a>
          </div>
        )}

        {/* Save & Share Actions */}
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-100">
          <button
            type="button"
            onClick={onSaveProject}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer whitespace-nowrap"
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
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {justCopiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" />
                Link Copied
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5" />
                Share Replay
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
