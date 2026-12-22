import React from 'react';

export const HowItWorks: React.FC = () => {
  const steps = [
    {
      num: '01.',
      title: 'Paste any game or link',
      body: 'Drop raw PGN text, upload a .pgn file, or paste a public Lichess or Chess.com game URL. Moves are validated with standard algebraic notation.',
    },
    {
      num: '02.',
      title: 'Scrub & style your board',
      body: 'Switch between Classic Green and Dark Mode themes, adjust move speed (0.05x–2x), flip board perspective, and toggle title cards or highlight reels.',
    },
    {
      num: '03.',
      title: 'Export 1080p MP4 locally',
      body: 'Frames render deterministically at 30fps and encode to H.264 MP4 with synthesized wooden board audio right in your browser—ready for Reels, Shorts, and TikTok.',
    },
  ];

  return (
    <>
      <section id="how-it-works" className="border-t border-gray-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
          <div className="max-w-2xl mb-8">
            <h2 className="text-2xl font-bold text-gray-900 tracking-tight">
              Built for chess creators and club players
            </h2>
            <p className="mt-2 text-sm text-gray-600">
              Zero watermarks required, no server queues, and deterministic frame-by-frame rendering that stays sharp on every mobile screen.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {steps.map((step) => (
              <div
                key={step.num}
                className="border border-gray-200 rounded-xl p-5 bg-gray-50/70"
              >
                <div className="text-sm font-mono font-semibold text-emerald-700 mb-2">
                  {step.num}
                </div>
                <h3 className="text-base font-bold text-gray-900 mb-1.5">
                  {step.title}
                </h3>
                <p className="text-sm text-gray-600 leading-relaxed">{step.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-gray-200 bg-gray-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-gray-500">
          <span>ChessReel · Open-source cburnett piece set · Client-side MP4 encoding</span>
          <a href="#studio" className="font-medium text-gray-700 hover:text-gray-900">
            Back to Studio
          </a>
        </div>
      </footer>
    </>
  );
};
