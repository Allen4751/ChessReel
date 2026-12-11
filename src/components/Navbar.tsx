import React from 'react';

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
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-gray-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          className="text-xl font-extrabold tracking-tight text-gray-900 whitespace-nowrap shrink-0"
        >
          ChessReel
        </a>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-gray-600">
          <a
            href="#studio"
            className="hover:text-gray-900 transition-colors whitespace-nowrap shrink-0"
          >
            Studio
          </a>
          <a
            href="#presets"
            className="hover:text-gray-900 transition-colors whitespace-nowrap shrink-0"
          >
            Classic Games
          </a>
          <a
            href="#how-it-works"
            className="hover:text-gray-900 transition-colors whitespace-nowrap shrink-0"
          >
            How It Works
          </a>
          <button
            type="button"
            onClick={onOpenSaved}
            className="hover:text-gray-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Saved Reels{savedCount > 0 ? ` (${savedCount})` : ''}
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onJumpToStudio}
            className="px-4 py-2 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            Create Reel
          </button>
        </div>
      </div>
    </header>
  );
};
