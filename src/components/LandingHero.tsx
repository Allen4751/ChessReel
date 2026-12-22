import React from 'react';
import { ArrowDown } from 'lucide-react';
import { PRESET_GAMES, type PresetGame } from '../lib/chess/parser';

interface LandingHeroProps {
  onSelectPreset: (preset: PresetGame) => void;
  onStartCustom: () => void;
}

export const LandingHero: React.FC<LandingHeroProps> = ({
  onSelectPreset,
  onStartCustom,
}) => {
  return (
    <section id="top" className="border-b border-gray-200 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7">
            <p className="text-sm font-medium text-emerald-700 mb-3">
              Browser-based MP4 chess video generator · 1080p at 30fps
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-gray-900 leading-[1.12] [text-wrap:balance]">
              Turn any chess game into a shareable MP4 reel in seconds
            </h1>
            <p className="mt-4 text-base sm:text-lg text-gray-600 max-w-2xl leading-relaxed">
              Paste a PGN or drop a Lichess or Chess.com link. Preview smooth piece
              animations, customize vertical 9:16 or widescreen 16:9 layouts, and
              export a crisp MP4 with sound effects directly in your browser.
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onStartCustom}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#81B64C] rounded-xl shadow-[0_3px_0_#5C8A32] hover:bg-[#76A843] active:translate-y-[2px] active:shadow-[0_1px_0_#5C8A32] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Open Studio
                <ArrowDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onSelectPreset(PRESET_GAMES[0])}
                className="inline-flex items-center px-5 py-2.5 text-sm font-semibold text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Load Opera Game (1858)
              </button>
            </div>
          </div>

          <div
            id="presets"
            className="lg:col-span-5 bg-gray-50 border border-gray-200 rounded-xl p-5"
          >
            <h2 className="text-sm font-semibold text-gray-900 mb-3">
              Quick-start famous games
            </h2>
            <div className="divide-y divide-gray-200">
              {PRESET_GAMES.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectPreset(preset)}
                  className="w-full py-3 first:pt-1 last:pb-1 text-left flex items-center justify-between gap-4 group cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-gray-900 group-hover:text-emerald-700 transition-colors truncate">
                      {preset.title}
                    </div>
                    <div className="text-xs text-gray-500 truncate mt-0.5">
                      {preset.subtitle} · {preset.year}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 shrink-0 group-hover:translate-x-0.5 transition-transform">
                    Load
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
