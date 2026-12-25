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
    <section id="top" className="border-b border-white/10 bg-[#262421]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 lg:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-9">
            <p className="text-sm font-medium text-emerald-700 mb-3">
              Browser-based MP4 chess video generator · 1080p at 30fps
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-4xl font-extrabold tracking-tight text-gray-900 leading-[1.12] [text-wrap:balance]">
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
                className="inline-flex items-center px-5 py-2.5 text-sm font-semibold text-white/85 bg-[#3C3935] rounded-xl hover:bg-[#46423E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Load Opera Game (1858)
              </button>
            </div>
          </div>

        </div>
      </div>
    </section>
  );
};
