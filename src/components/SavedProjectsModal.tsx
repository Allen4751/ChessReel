import React from 'react';
import { Trash2, X } from 'lucide-react';
import type { SavedReelProject } from '../lib/chess/types';

interface SavedProjectsModalProps {
  isOpen: boolean;
  projects: SavedReelProject[];
  onClose: () => void;
  onLoadProject: (project: SavedReelProject) => void;
  onDeleteProject: (id: string) => void;
}

export const SavedProjectsModal: React.FC<SavedProjectsModalProps> = ({
  isOpen,
  projects,
  onClose,
  onLoadProject,
  onDeleteProject,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Saved ChessReel Projects"
    >
      <div className="bg-white border border-gray-200 rounded-xl w-full max-w-lg max-h-[80vh] flex flex-col shadow-xl">
        <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-gray-900">Saved Reels</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Stored locally in your browser
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {projects.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-medium text-gray-700">No saved reels yet</p>
              <p className="text-xs text-gray-500 mt-1">
                Customize any game in the studio and click &ldquo;Save Project&rdquo; to keep it here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100">
              {projects.map((proj) => (
                <div
                  key={proj.id}
                  className="py-3 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onLoadProject(proj);
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left group cursor-pointer"
                  >
                    <div className="text-sm font-semibold text-gray-900 group-hover:text-emerald-700 truncate">
                      {proj.title}
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {proj.settings.aspectRatio} · {proj.settings.theme} · {proj.moveCount} ply ·{' '}
                      {new Date(proj.savedAt).toLocaleDateString()}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteProject(proj.id)}
                    aria-label={`Delete ${proj.title}`}
                    className="p-2 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
