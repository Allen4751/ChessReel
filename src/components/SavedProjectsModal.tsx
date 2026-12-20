import React, { useEffect, useState } from 'react';
import { Download, Film, FolderOpen, RefreshCw, Share2, Trash2, X } from 'lucide-react';
import type { CachedVideoEntry, SavedReelProject } from '../lib/chess/types';
import { isNativeApp } from '../lib/native/bridge';
import {
  getLiveUpdateOrigin,
  resetLiveUpdateOrigin,
  setLiveUpdateOrigin,
} from '../lib/native/otaUpdater';

interface SavedProjectsModalProps {
  isOpen: boolean;
  projects: SavedReelProject[];
  cachedVideos: CachedVideoEntry[];
  isOnline: boolean;
  appVersion: string;
  updateStatusMessage: string | null;
  isCheckingUpdate: boolean;
  readyUpdate: { version: string; onApply: () => void } | null;
  apkUpdate?: { version?: string; url: string; message: string } | null;
  onCheckForUpdate: () => Promise<void>;
  onClose: () => void;
  onLoadProject: (project: SavedReelProject) => void;
  onDeleteProject: (id: string) => void;
  onShareCachedVideo: (video: CachedVideoEntry) => Promise<void>;
  onSaveCachedVideo: (video: CachedVideoEntry) => Promise<void>;
  onDeleteCachedVideo: (id: string) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const SavedProjectsModal: React.FC<SavedProjectsModalProps> = ({
  isOpen,
  projects,
  cachedVideos,
  isOnline,
  appVersion,
  updateStatusMessage,
  isCheckingUpdate,
  readyUpdate,
  apkUpdate = null,
  onCheckForUpdate,
  onClose,
  onLoadProject,
  onDeleteProject,
  onShareCachedVideo,
  onSaveCachedVideo,
  onDeleteCachedVideo,
}) => {
  const [activeTab, setActiveTab] = useState<'videos' | 'projects'>('videos');
  const [previewVideoId, setPreviewVideoId] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [liveOriginInput, setLiveOriginInput] = useState(() => getLiveUpdateOrigin());
  const [originError, setOriginError] = useState<string | null>(null);
  const [originSavedMsg, setOriginSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setPreviewVideoId(null);
      return;
    }
    if (cachedVideos.length === 0 && projects.length > 0) {
      setActiveTab('projects');
    }
  }, [isOpen, cachedVideos.length, projects.length]);

  useEffect(() => {
    if (!previewVideoId) {
      setPreviewUrl(null);
      return;
    }
    const found = cachedVideos.find((v) => v.id === previewVideoId);
    if (!found) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(found.blob);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [previewVideoId, cachedVideos]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Offline Library and Saved Reels"
    >
      <div className="bg-white border border-gray-200 rounded-t-3xl sm:rounded-2xl w-full max-w-lg max-h-[86vh] flex flex-col shadow-xl pb-safe">
        <div className="sm:hidden pt-2.5 flex justify-center">
          <div className="w-10 h-1.5 bg-gray-300 rounded-full" />
        </div>

        <div className="px-5 py-3.5 border-b border-gray-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-gray-900">Offline Reel Library</h2>
            <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
              {cachedVideos.length} videos · {projects.length} projects saved on device
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3">
          <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('videos')}
              className={`min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                activeTab === 'videos'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              Exported Videos ({cachedVideos.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('projects')}
              className={`min-h-[40px] text-xs font-semibold rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap ${
                activeTab === 'projects'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Saved Projects ({projects.length})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === 'videos' ? (
            cachedVideos.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm font-medium text-gray-700">No offline videos yet</p>
                <p className="text-xs text-gray-500 mt-1">
                  Export any chess reel to MP4 and it will stay cached here for instant offline playback and sharing.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {previewUrl && previewVideoId && (
                  <div className="rounded-xl overflow-hidden flex justify-center">
                    <video
                      src={previewUrl}
                      controls
                      autoPlay
                      playsInline
                      className="max-w-full max-h-60 rounded-xl shadow-md"
                    />
                  </div>
                )}

                <div className="divide-y divide-gray-100">
                  {cachedVideos.map((vid) => (
                    <div key={vid.id} className="py-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewVideoId((cur) => (cur === vid.id ? null : vid.id))
                          }
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="text-sm font-semibold text-gray-900 truncate">
                            {vid.title}
                          </div>
                          <div className="text-xs text-gray-500 mt-0.5 font-mono tabular-nums">
                            {vid.quality} · {vid.aspectRatio} · {vid.speed}x · {vid.durationSec.toFixed(1)}s · {formatBytes(vid.byteSize)}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCachedVideo(vid.id)}
                          aria-label={`Delete ${vid.title}`}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewVideoId((cur) => (cur === vid.id ? null : vid.id))
                          }
                          className="min-h-[40px] rounded-lg border border-gray-200 bg-gray-50 text-xs font-semibold text-gray-800 hover:bg-gray-100 cursor-pointer"
                        >
                          {previewVideoId === vid.id ? 'Hide Player' : 'Preview'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onShareCachedVideo(vid)}
                          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          Share
                        </button>
                        <button
                          type="button"
                          onClick={() => void onSaveCachedVideo(vid)}
                          className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Save
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )
          ) : projects.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-medium text-gray-700">No saved projects yet</p>
              <p className="text-xs text-gray-500 mt-1">
                Customize any game in the studio and tap &ldquo;Save Project&rdquo; to keep it here offline.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {projects.map((proj) => (
                <div key={proj.id} className="py-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      onLoadProject(proj);
                      onClose();
                    }}
                    className="min-w-0 flex-1 min-h-[44px] flex flex-col justify-center text-left group cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-gray-900 group-hover:text-emerald-700 truncate">
                      {proj.title}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5 tabular-nums">
                      {proj.settings.aspectRatio} · {proj.settings.theme} · {proj.moveCount} ply ·{' '}
                      {new Date(proj.savedAt).toLocaleDateString()}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteProject(proj.id)}
                    aria-label={`Delete ${proj.title}`}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Live App Sync & Updates Footer */}
        <div className="px-5 py-3 border-t border-gray-200 bg-gray-50 rounded-b-2xl space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-gray-800">
                App Version: <span className="font-mono">{appVersion || 'local'}</span>
              </div>
              {updateStatusMessage && (
                <div className="text-[11px] text-gray-500 truncate">{updateStatusMessage}</div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {readyUpdate ? (
                <button
                  type="button"
                  onClick={readyUpdate.onApply}
                  className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Apply v{readyUpdate.version}
                </button>
              ) : apkUpdate ? (
                <a
                  href={apkUpdate.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Get APK
                </a>
              ) : (
                <button
                  type="button"
                  disabled={!isOnline || isCheckingUpdate}
                  onClick={() => void onCheckForUpdate()}
                  className="min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-100 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                  {isCheckingUpdate ? 'Checking...' : 'Check Updates'}
                </button>
              )}
            </div>
          </div>

          {isNativeApp() && (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <input
                  type="url"
                  value={liveOriginInput}
                  onChange={(e) => {
                    setLiveOriginInput(e.target.value);
                    setOriginError(null);
                    setOriginSavedMsg(null);
                  }}
                  placeholder="https://your-deployed-app.example.com"
                  aria-label="Live update source URL"
                  className="flex-1 min-h-[34px] rounded-md border border-gray-300 bg-white px-2.5 text-[11px] font-mono text-gray-800 focus:border-emerald-700 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const saved = setLiveUpdateOrigin(liveOriginInput);
                      setLiveOriginInput(saved);
                      setOriginError(null);
                      setOriginSavedMsg('Saved');
                      void onCheckForUpdate();
                    } catch (err) {
                      setOriginError(err instanceof Error ? err.message : 'Invalid URL');
                    }
                  }}
                  className="min-h-[34px] px-2.5 rounded-md bg-gray-900 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLiveOriginInput(resetLiveUpdateOrigin());
                    setOriginError(null);
                    setOriginSavedMsg('Reset');
                  }}
                  className="min-h-[34px] px-2 rounded-md border border-gray-300 bg-white text-[11px] text-gray-600 cursor-pointer"
                >
                  Reset
                </button>
              </div>
              {originError && <p className="text-[11px] text-red-600">{originError}</p>}
              {originSavedMsg && !originError && (
                <p className="text-[11px] text-emerald-700">{originSavedMsg}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
