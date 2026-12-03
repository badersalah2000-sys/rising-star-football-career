import React from 'react';
import { QualityLevel } from '../game/types';

interface PauseModalProps {
  homeScore: number;
  awayScore: number;
  displayMinute: number;
  quality: QualityLevel;
  onResume: () => void;
  onRestart: () => void;
  onSelectQuality: (q: QualityLevel) => void;
  onOpenCareer: () => void;
  onQuitToTitle: () => void;
}

const QUALITIES: QualityLevel[] = ['Low', 'Medium', 'High'];

export const PauseModal: React.FC<PauseModalProps> = ({
  homeScore,
  awayScore,
  displayMinute,
  quality,
  onResume,
  onRestart,
  onSelectQuality,
  onOpenCareer,
  onQuitToTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#040810]/78"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[#0b1322] border border-slate-700 p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <h2 id="pause-title" className="font-display text-3xl font-extrabold text-white uppercase">
            Match Paused
          </h2>
          <div className="font-mono-tabular text-sm font-bold text-amber-400">
            {homeScore} - {awayScore} · {displayMinute}&apos;
          </div>
        </div>

        {/* Graphics Quality */}
        <div className="mt-4">
          <div className="text-xs font-medium text-slate-400 mb-2">Graphics Quality</div>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-slate-900 border border-slate-800">
            {QUALITIES.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onSelectQuality(q)}
                className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  quality === q
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-lg font-extrabold uppercase tracking-wide transition-colors cursor-pointer"
          >
            Resume Match
          </button>

          <button
            type="button"
            onClick={onRestart}
            className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Restart Match
          </button>

          <button
            type="button"
            onClick={onOpenCareer}
            className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold transition-colors cursor-pointer"
          >
            Career Profile
          </button>

          <button
            type="button"
            onClick={onQuitToTitle}
            className="w-full py-2.5 rounded-lg border border-slate-700 hover:bg-slate-900 text-slate-300 text-sm font-medium transition-colors cursor-pointer"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
};
