import React, { useState } from 'react';
import { FileUp, Link2, Loader2 } from 'lucide-react';
import { isChessPlatformUrl, PRESET_GAMES } from '../lib/chess/parser';

interface ArchiveGameOption {
  url: string;
  white: string;
  black: string;
  date: string;
  pgn: string;
}

interface GameImporterProps {
  pgnText: string;
  onLoadPgn: (pgn: string, orientationHint?: 'white' | 'black') => void;
  error: string | null;
}

export const GameImporter: React.FC<GameImporterProps> = ({
  pgnText,
  onLoadPgn,
  error,
}) => {
  const [inputMode, setInputMode] = useState<'paste' | 'url'>('paste');
  const [draftPgn, setDraftPgn] = useState(pgnText);
  const [gameUrl, setGameUrl] = useState('');
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [archiveGames, setArchiveGames] = useState<ArchiveGameOption[]>([]);

  React.useEffect(() => {
    setDraftPgn(pgnText);
  }, [pgnText]);

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFetchError(null);

    const trimmed = inputMode === 'url' ? gameUrl.trim() : draftPgn.trim();
    if (!trimmed) {
      setFetchError(
        inputMode === 'url'
          ? 'Please enter a Chess.com or Lichess game URL.'
          : 'Please paste a PGN to load.',
      );
      return;
    }

    // Auto-detect URL even if user pasted it in the PGN box
    if (inputMode === 'url' || isChessPlatformUrl(trimmed)) {
      setIsFetching(true);
      setArchiveGames([]);
      try {
        const res = await fetch('/api/fetch-game', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: trimmed }),
        });
        const data = (await res.json()) as {
          pgn?: string;
          orientation?: 'white' | 'black';
          archiveGames?: ArchiveGameOption[];
          error?: string;
        };

        if (!res.ok || !data.pgn) {
          setFetchError(data.error || 'Could not fetch game from that URL.');
          return;
        }

        if (data.archiveGames && data.archiveGames.length > 1) {
          setArchiveGames(data.archiveGames);
        }
        setDraftPgn(data.pgn);
        onLoadPgn(data.pgn, data.orientation);
      } catch {
        setFetchError('Network error while contacting the game importer.');
      } finally {
        setIsFetching(false);
      }
      return;
    }

    onLoadPgn(trimmed);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (text) {
        setInputMode('paste');
        setDraftPgn(text);
        setFetchError(null);
        onLoadPgn(text);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const combinedError = fetchError || error;

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-base font-bold text-gray-900">1. Import Game</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Paste PGN notation or fetch from Lichess / Chess.com
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setInputMode('paste');
              setFetchError(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              inputMode === 'paste'
                ? 'bg-white text-gray-900 shadow-xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Paste PGN
          </button>
          <button
            type="button"
            onClick={() => {
              setInputMode('url');
              setFetchError(null);
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              inputMode === 'url'
                ? 'bg-white text-gray-900 shadow-xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Game URL
          </button>
        </div>
      </div>

      <form onSubmit={handleImportSubmit} className="space-y-3">
        {inputMode === 'paste' ? (
          <div>
            <textarea
              value={draftPgn}
              onChange={(e) => setDraftPgn(e.target.value)}
              rows={5}
              placeholder='[White "Carlsen"]&#10;[Black "Nakamura"]&#10;1. e4 e5 2. Nf3 Nc6 3. Bb5 ...'
              className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2.5 text-xs font-mono text-gray-900 placeholder:text-gray-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
          </div>
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Link2 className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="url"
                value={gameUrl}
                onChange={(e) => setGameUrl(e.target.value)}
                placeholder="https://lichess.org/abcdefgh or chess.com/game/live/123456"
                className="w-full rounded-lg border border-gray-300 bg-gray-50 pl-9 pr-3 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
            </div>
            <p className="text-xs text-gray-500">
              Supports Lichess game URLs, Chess.com live/daily URLs, and Chess.com monthly archive API URLs.
            </p>
          </div>
        )}

        {archiveGames.length > 0 && (
          <div className="border border-gray-200 rounded-lg p-2.5 bg-gray-50">
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              Select game from monthly archive ({archiveGames.length} recent)
            </label>
            <select
              onChange={(e) => {
                const chosen = archiveGames[Number(e.target.value)];
                if (chosen) {
                  setDraftPgn(chosen.pgn);
                  onLoadPgn(chosen.pgn);
                }
              }}
              className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
            >
              {archiveGames.map((g, idx) => (
                <option key={g.url || idx} value={idx}>
                  {g.white} vs {g.black} {g.date ? `(${g.date})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {combinedError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            {combinedError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer whitespace-nowrap shrink-0">
              <FileUp className="w-3.5 h-3.5" />
              Upload .pgn
              <input
                type="file"
                accept=".pgn,text/plain"
                onChange={handleFileUpload}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                const next = PRESET_GAMES[1];
                setInputMode('paste');
                setDraftPgn(next.pgn);
                setFetchError(null);
                onLoadPgn(next.pgn);
              }}
              className="px-3 py-2 text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Sample PGN
            </button>
          </div>

          <button
            type="submit"
            disabled={isFetching}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isFetching ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Fetching...
              </>
            ) : inputMode === 'url' ? (
              'Fetch & Load'
            ) : (
              'Load Game'
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
