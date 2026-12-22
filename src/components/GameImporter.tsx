import React, { useState } from 'react';
import { ClipboardPaste, FileUp, Link2, Loader2, User, WifiOff } from 'lucide-react';
import { extractChessUrl, isChessPlatformUrl, PRESET_GAMES } from '../lib/chess/parser';
import {
  fetchGameFromPlatformUrl,
  GameFetchError,
  triggerHapticImpact,
} from '../lib/native/bridge';
import { cacheRemoteGame, getCachedRemoteGame } from '../lib/storage/offlineVault';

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
  isOnline?: boolean;
  compact?: boolean;
  onGameLoaded?: () => void;
}

export const GameImporter: React.FC<GameImporterProps> = ({
  pgnText,
  onLoadPgn,
  error,
  isOnline = true,
  compact = false,
  onGameLoaded,
}) => {
  const [inputMode, setInputMode] = useState<'paste' | 'url'>('url');
  const [draftPgn, setDraftPgn] = useState(pgnText);
  const [gameUrl, setGameUrl] = useState('');
  const [lookupUsername, setLookupUsername] = useState('');
  const [needsUsernameForGame, setNeedsUsernameForGame] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchNotice, setFetchNotice] = useState<string | null>(null);
  const [archiveGames, setArchiveGames] = useState<ArchiveGameOption[]>([]);

  React.useEffect(() => {
    setDraftPgn(pgnText);
  }, [pgnText]);

  const finishLoad = (pgn: string, orientationHint?: 'white' | 'black') => {
    onLoadPgn(pgn, orientationHint);
    void triggerHapticImpact('light');
    onGameLoaded?.();
  };

  const runRemoteFetch = async (rawTarget: string, optionalUser?: string) => {
    const cleanTarget = extractChessUrl(rawTarget) || rawTarget.trim();
    const cleanUser = optionalUser?.trim().replace(/^@/, '') || undefined;

    if (!isOnline) {
      const cached = await getCachedRemoteGame(cleanTarget);
      if (cached) {
        setDraftPgn(cached.pgn);
        setFetchNotice('Loaded from offline game cache.');
        finishLoad(cached.pgn, cached.orientation);
        return;
      }
      setFetchError(
        'You are offline and this URL is not cached yet. Paste PGN text, upload a .pgn file, or pick a classic game below.',
      );
      return;
    }

    setIsFetching(true);
    setFetchError(null);
    setFetchNotice(null);
    setArchiveGames([]);
    try {
      const data = await fetchGameFromPlatformUrl(cleanTarget, cleanUser);
      setNeedsUsernameForGame(null);
      if (data.notice) {
        setFetchNotice(data.notice);
      }
      if (data.archiveGames && data.archiveGames.length > 1) {
        setArchiveGames(data.archiveGames);
      }
      await cacheRemoteGame(cleanTarget, data.pgn, data.orientation);
      setDraftPgn(data.pgn);
      finishLoad(data.pgn, data.orientation);
    } catch (err) {
      if (err instanceof GameFetchError && err.needsUsername) {
        setNeedsUsernameForGame(err.gameId || 'this game');
        setFetchError(err.message);
        return;
      }
      const cached = await getCachedRemoteGame(cleanTarget);
      if (cached) {
        setDraftPgn(cached.pgn);
        setFetchNotice('Network unavailable — loaded cached copy.');
        finishLoad(cached.pgn, cached.orientation);
      } else {
        setFetchError(
          err instanceof Error
            ? err.message
            : 'Network error while contacting the game importer.',
        );
      }
    } finally {
      setIsFetching(false);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFetchError(null);
    setFetchNotice(null);

    const trimmed = inputMode === 'url' ? gameUrl.trim() : draftPgn.trim();
    if (!trimmed) {
      setFetchError(
        inputMode === 'url'
          ? 'Please enter a Chess.com link, Lichess link, or Chess.com username.'
          : 'Please paste a PGN to load.',
      );
      return;
    }

    if (inputMode === 'url' || isChessPlatformUrl(trimmed)) {
      await runRemoteFetch(trimmed, lookupUsername);
      return;
    }

    finishLoad(trimmed);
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
        setFetchNotice(null);
        setNeedsUsernameForGame(null);
        finishLoad(text);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const combinedError = fetchError || error;

  return (
    <div className={compact ? 'space-y-4' : 'bg-white border border-gray-200 rounded-xl p-5'}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">
            {compact ? 'Import Chess Game' : '1. Import Game'}
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            {isOnline
              ? 'Paste PGN, Lichess/Chess.com link, or Chess.com username'
              : 'Offline mode · Paste PGN, open .pgn file, or pick a classic game'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setInputMode('url');
              setFetchError(null);
            }}
            className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
              inputMode === 'url'
                ? 'bg-white text-gray-900 shadow-xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            {!isOnline && <WifiOff className="w-3 h-3 text-amber-600" />}
            Game link
          </button>
          <button
            type="button"
            onClick={() => {
              setInputMode('paste');
              setFetchError(null);
              setNeedsUsernameForGame(null);
            }}
            className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              inputMode === 'paste'
                ? 'bg-white text-gray-900 shadow-xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Paste PGN
          </button>
        </div>
      </div>

      <form onSubmit={handleImportSubmit} className="space-y-3" noValidate>
        {inputMode === 'paste' ? (
          <div>
            <textarea
              value={draftPgn}
              onChange={(e) => setDraftPgn(e.target.value)}
              rows={compact ? 4 : 5}
              placeholder='[White "Carlsen"]&#10;[Black "Nakamura"]&#10;1. e4 e5 2. Nf3 Nc6 3. Bb5 ...'
              className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2.5 text-xs font-mono text-gray-900 placeholder:text-gray-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="relative">
              <Link2 className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={gameUrl}
                onChange={(e) => {
                  setGameUrl(e.target.value);
                  setNeedsUsernameForGame(null);
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted && isChessPlatformUrl(pasted)) {
                    e.preventDefault();
                    const clean = extractChessUrl(pasted) || pasted.trim();
                    setGameUrl(clean);
                    setNeedsUsernameForGame(null);
                    void runRemoteFetch(clean, lookupUsername);
                  }
                }}
                placeholder="Paste a Chess.com or Lichess link, or a username"
                className="w-full min-h-[48px] rounded-xl border border-gray-300 bg-gray-50 pl-9 pr-24 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const text = await navigator.clipboard.readText();
                    if (text) {
                      const clean = extractChessUrl(text) || text.trim();
                      setGameUrl(clean);
                      setNeedsUsernameForGame(null);
                      if (isChessPlatformUrl(text)) void runRemoteFetch(clean, lookupUsername);
                    }
                  } catch {
                    setFetchError('Could not read the clipboard. Long-press the box and choose Paste instead.');
                  }
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 px-3 rounded-lg bg-white border border-gray-300 text-xs font-semibold text-gray-800 inline-flex items-center gap-1.5 cursor-pointer active:bg-gray-100"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                Paste
              </button>
            </div>

            {needsUsernameForGame && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 space-y-2">
                <label className="block text-xs font-semibold text-amber-900">
                  Chess.com username (either player in game #{needsUsernameForGame})
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <User className="w-3.5 h-3.5 text-amber-700 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={lookupUsername}
                      onChange={(e) => setLookupUsername(e.target.value)}
                      placeholder="e.g. hikaru"
                      className="w-full min-h-[38px] rounded-md border border-amber-300 bg-white pl-8 pr-2.5 text-xs text-gray-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isFetching || !lookupUsername.trim()}
                    onClick={() => void runRemoteFetch(gameUrl, lookupUsername)}
                    className="min-h-[38px] px-3.5 rounded-md bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    Find Game
                  </button>
                </div>
              </div>
            )}

            <p className="text-xs text-gray-500">
              Works with Lichess links, Chess.com links (including mobile share text), profile links (<span className="font-mono">lichess.org/@/name</span>), or just type a Chess.com username to browse recent games.
            </p>
          </div>
        )}

        {archiveGames.length > 0 && (
          <div className="border border-gray-200 rounded-lg p-2.5 bg-gray-50">
            <label className="block text-xs font-semibold text-gray-700 mb-1.5">
              Select game from recent history ({archiveGames.length} games)
            </label>
            <select
              onChange={(e) => {
                const chosen = archiveGames[Number(e.target.value)];
                if (chosen) {
                  setDraftPgn(chosen.pgn);
                  finishLoad(chosen.pgn);
                }
              }}
              className="w-full min-h-[40px] rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs text-gray-900"
            >
              {archiveGames.map((g, idx) => (
                <option key={g.url || idx} value={idx}>
                  {g.white} vs {g.black} {g.date ? `(${g.date})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {fetchNotice && !combinedError && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
            {fetchNotice}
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
            <label className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer whitespace-nowrap shrink-0">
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
                finishLoad(next.pgn);
              }}
              className="min-h-[44px] px-3 py-2 text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Sample PGN
            </button>
          </div>

          <button
            type="submit"
            disabled={isFetching}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-2 text-sm font-extrabold text-white bg-[#81B64C] rounded-xl shadow-[0_3px_0_#5C8A32] hover:bg-[#76A843] active:translate-y-[2px] active:shadow-[0_1px_0_#5C8A32] disabled:opacity-60 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            {isFetching ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Fetching...
              </>
            ) : inputMode === 'url' ? (
              'Load game'
            ) : (
              'Load Game'
            )}
          </button>
        </div>
      </form>

      {compact && (
        <div className="pt-3 border-t border-gray-100">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-gray-700">
              Offline Classic Master Games
            </span>
            <span className="text-[11px] text-gray-500">Ready offline</span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {PRESET_GAMES.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setInputMode('paste');
                  setDraftPgn(preset.pgn);
                  setFetchError(null);
                  finishLoad(preset.pgn);
                }}
                className="shrink-0 w-48 text-left p-2.5 rounded-xl border border-gray-200 bg-gray-50 active:bg-emerald-50 hover:border-emerald-600 transition-colors cursor-pointer"
              >
                <div className="text-xs font-bold text-gray-900 truncate">
                  {preset.title}
                </div>
                <div className="text-[11px] text-gray-600 truncate mt-0.5">
                  {preset.subtitle}
                </div>
                <div className="text-[10px] font-mono text-gray-400 mt-1">
                  {preset.year} · Offline ready
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
