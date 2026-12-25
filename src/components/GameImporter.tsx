import React, { useState } from 'react';
import { ClipboardPaste, FileUp, Link2, Loader2, User, WifiOff } from 'lucide-react';
import { extractChessUrl, isChessPlatformUrl, PRESET_GAMES } from '../lib/chess/parser';
import {
  fetchGameFromPlatformUrl,
  GameFetchError,
  readClipboardText,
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

  const field =
    'w-full min-h-[52px] rounded-xl border border-white/10 bg-[#262421] px-3.5 text-[15px] text-white placeholder:text-white/35 focus:border-[#81B64C] focus:outline-none focus:ring-2 focus:ring-[#81B64C]/30';

  const pasteFromClipboard = async () => {
    try {
      const text = await readClipboardText();
      if (text) {
        const clean = extractChessUrl(text) || text.trim();
        setGameUrl(clean);
        setNeedsUsernameForGame(null);
        if (isChessPlatformUrl(text)) void runRemoteFetch(clean, lookupUsername);
      }
    } catch {
      setFetchError('Could not read the clipboard. Long-press the box and choose Paste instead.');
    }
  };

  const loadPreset = (preset: (typeof PRESET_GAMES)[number]) => {
    setInputMode('paste');
    setDraftPgn(preset.pgn);
    setFetchError(null);
    finishLoad(preset.pgn);
  };

  return (
    <section
      className={`@container text-white ${compact ? '' : 'rounded-2xl border border-white/10 bg-[#312E2B] p-4 sm:p-5'}`}
      aria-label="Import a game"
    >
      <div className="flex flex-col gap-3 @md:flex-row @md:items-center @md:justify-between mb-4">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold leading-tight">
            {compact ? 'Import a game' : '1. Import a game'}
          </h2>
          <p className="text-[13px] text-white/55 mt-0.5">
            {isOnline
              ? 'Paste a Lichess or Chess.com link, or paste a PGN.'
              : 'You are offline. Paste a PGN, open a .pgn file, or pick a classic game.'}
          </p>
        </div>

        <div role="tablist" aria-label="Import method" className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#262421] @md:w-64 shrink-0">
          {([
            ['url', 'Game link'],
            ['paste', 'Paste PGN'],
          ] as const).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={inputMode === mode}
              onClick={() => {
                setInputMode(mode);
                setFetchError(null);
                if (mode === 'paste') setNeedsUsernameForGame(null);
              }}
              className={`min-h-[44px] rounded-lg text-sm font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 transition-colors ${
                inputMode === mode ? 'bg-[#3C3935] text-white shadow-sm' : 'text-white/55 hover:text-white'
              }`}
            >
              {mode === 'url' && !isOnline && <WifiOff className="w-3.5 h-3.5 text-amber-400" />}
              {label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleImportSubmit} className="space-y-3" noValidate>
        {inputMode === 'paste' ? (
          <textarea
            value={draftPgn}
            onChange={(e) => setDraftPgn(e.target.value)}
            rows={compact ? 5 : 6}
            aria-label="PGN text"
            placeholder={'[White "Carlsen"]\n[Black "Nakamura"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 ...'}
            className={`${field} py-3 font-mono text-[13px] leading-snug resize-y min-h-[140px]`}
          />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 @md:flex-row">
              <div className="relative flex-1 min-w-0">
                <Link2 className="w-4 h-4 text-white/35 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={gameUrl}
                  aria-label="Game link or username"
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
                  placeholder="Game link or Chess.com username"
                  className={`${field} pl-10`}
                />
              </div>
              <button
                type="button"
                onClick={pasteFromClipboard}
                className="min-h-[52px] px-5 rounded-xl bg-[#3C3935] hover:bg-[#46423E] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition"
              >
                <ClipboardPaste className="w-4 h-4" />
                Paste
              </button>
            </div>

            {needsUsernameForGame && (
              <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 space-y-2">
                <label htmlFor="ci-username" className="block text-[13px] font-semibold text-amber-200">
                  Chess.com needs a username to find game #{needsUsernameForGame}. Enter either player.
                </label>
                <div className="flex flex-col gap-2 @md:flex-row">
                  <div className="relative flex-1">
                    <User className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="ci-username"
                      type="text"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={lookupUsername}
                      onChange={(e) => setLookupUsername(e.target.value)}
                      placeholder="e.g. hikaru"
                      className={`${field} pl-10`}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isFetching || !lookupUsername.trim()}
                    onClick={() => void runRemoteFetch(gameUrl, lookupUsername)}
                    className="min-h-[52px] px-5 rounded-xl bg-[#81B64C] text-white text-sm font-extrabold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    Find game
                  </button>
                </div>
              </div>
            )}

            <p className="text-[12.5px] leading-relaxed text-white/45">
              Works with Lichess and Chess.com game links, Lichess profile links, or just a Chess.com username to browse recent games.
            </p>
          </div>
        )}

        {archiveGames.length > 0 && (
          <div className="rounded-xl bg-[#262421] p-3">
            <label htmlFor="ci-archive" className="block text-[13px] font-semibold text-white/70 mb-1.5">
              Recent games ({archiveGames.length})
            </label>
            <select
              id="ci-archive"
              onChange={(e) => {
                const chosen = archiveGames[Number(e.target.value)];
                if (chosen) {
                  setDraftPgn(chosen.pgn);
                  finishLoad(chosen.pgn);
                }
              }}
              className="w-full min-h-[48px] rounded-lg border border-white/10 bg-[#312E2B] px-3 text-sm text-white"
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
          <div className="rounded-xl border border-[#81B64C]/40 bg-[#81B64C]/10 px-3.5 py-2.5 text-[13px] text-[#B7DB8F]">
            {fetchNotice}
          </div>
        )}

        {combinedError && (
          <div role="alert" className="rounded-xl border border-red-400/40 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-200">
            {combinedError}
          </div>
        )}

        <button
          type="submit"
          disabled={isFetching}
          className="w-full inline-flex items-center justify-center gap-2 min-h-[56px] px-6 text-base font-extrabold text-white bg-[#81B64C] rounded-xl shadow-[0_4px_0_#5C8A32] hover:bg-[#76A843] active:translate-y-[2px] active:shadow-[0_2px_0_#5C8A32] disabled:opacity-60 transition cursor-pointer"
        >
          {isFetching ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Fetching…
            </>
          ) : (
            'Load game'
          )}
        </button>

        <div className="flex items-center justify-center">
          <label className="inline-flex items-center gap-2 min-h-[44px] px-4 text-sm font-semibold text-white/70 hover:text-white rounded-lg hover:bg-white/5 cursor-pointer">
            <FileUp className="w-4 h-4" />
            Open a .pgn file
            <input type="file" accept=".pgn,text/plain" onChange={handleFileUpload} className="sr-only" />
          </label>
        </div>
      </form>

      <div className="mt-4 pt-4 border-t border-white/10">
        <div className="flex items-baseline justify-between mb-2.5">
          <h3 className="text-sm font-bold text-white/85">Classic games</h3>
          <span className="text-[11px] text-white/40">Work offline</span>
        </div>
        <div className="grid grid-cols-1 @sm:grid-cols-2 gap-2">
          {PRESET_GAMES.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => loadPreset(preset)}
              className="text-left p-3 rounded-xl bg-[#262421] hover:bg-[#3C3935] active:scale-[0.99] transition cursor-pointer min-h-[64px]"
            >
              <div className="text-sm font-bold truncate">{preset.title}</div>
              <div className="text-xs text-white/55 truncate mt-0.5">{preset.subtitle}</div>
              <div className="text-[11px] font-mono text-white/35 mt-1">{preset.year}</div>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
};
