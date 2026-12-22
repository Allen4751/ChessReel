import React from 'react';
import { Film } from 'lucide-react';

interface NavbarProps {
  savedCount: number;
  onJumpToStudio: () => void;
  onOpenSaved: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  savedCount,
  onJumpToStudio,
  onOpenSaved,
}) => {
  return (
    <header className="sticky top-0 z-30 bg-[#262421]/95 backdrop-blur border-b border-black/40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          className="inline-flex items-center gap-2.5 text-xl font-black tracking-tight text-white whitespace-nowrap shrink-0"
        >
          <span className="w-8 h-8 rounded-lg bg-[#81B64C] flex items-center justify-center" aria-hidden="true">
            <Film className="w-[18px] h-[18px] text-white" />
          </span>
          ChessReel
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-white/70">
          <a
            href="#studio"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Studio
          </a>
          <a
            href="#presets"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Classic Games
          </a>
          <a
            href="#how-it-works"
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            How It Works
          </a>
          <button
            type="button"
            onClick={onOpenSaved}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Saved Reels{savedCount > 0 ? ` (${savedCount})` : ''}
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onJumpToStudio}
            className="px-5 py-2.5 text-sm font-extrabold text-white bg-[#81B64C] rounded-xl shadow-[0_3px_0_#5C8A32] hover:bg-[#76A843] active:translate-y-[2px] active:shadow-[0_1px_0_#5C8A32] transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#81B64C]"
          >
            Create Reel
          </button>
        </div>
      </div>
    </header>
  );
};
