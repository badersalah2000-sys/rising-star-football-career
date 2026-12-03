import React from 'react';
import { CareerProfile, QualityLevel, TEAMS } from '../game/types';

interface TitleScreenProps {
  career: CareerProfile;
  quality: QualityLevel;
  onStartMatch: () => void;
  onOpenCareer: () => void;
  onSelectQuality: (q: QualityLevel) => void;
}

const QUALITIES: QualityLevel[] = ['Low', 'Medium', 'High'];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  career,
  quality,
  onStartMatch,
  onOpenCareer,
  onSelectQuality,
}) => {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10 pointer-events-none bg-gradient-to-r from-[#060b14]/88 via-[#060b14]/45 to-transparent">
      {/* Top Broadcast Matchup Bar */}
      <div className="flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 text-xs tracking-wider text-slate-300 font-medium">
          <span className="text-amber-400 font-semibold">{TEAMS.home.name}</span>
          <span aria-hidden="true" className="text-slate-500">vs</span>
          <span className="text-rose-400 font-semibold">{TEAMS.away.name}</span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span className="text-slate-400">5v5 Floodlit Stadium Match</span>
        </div>

        {/* Graphics Quality Segmented Control */}
        <div
          className="pointer-events-auto flex items-center gap-1 p-1 rounded-lg bg-[#0b1322]/90 border border-slate-800"
          role="group"
          aria-label="Graphics quality"
        >
          {QUALITIES.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => onSelectQuality(q)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                quality === q
                  ? 'bg-amber-400 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
              }`}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Left-Anchored Negative-Space Title Lockup + Career Summary */}
      <div className="max-w-lg my-auto pointer-events-auto">
        {/* Custom Inline SVG Club/Career Emblem */}
        <div className="flex items-center gap-4 mb-5">
          <svg
            viewBox="0 0 64 64"
            className="w-14 h-14 shrink-0"
            aria-hidden="true"
          >
            <path
              d="M32 4 L56 13 V31 C56 46 45 56 32 60 C19 56 8 46 8 31 V13 Z"
              fill="#0f172a"
              stroke="#facc15"
              strokeWidth="2.5"
            />
            <path
              d="M32 10 L50 17 V31 C50 42 42 50 32 54 C22 50 14 42 14 31 V17 Z"
              fill="#1d4ed8"
            />
            <polygon
              points="32,17 36.2,26.2 46,27.3 38.8,34 40.7,43.8 32,38.9 23.3,43.8 25.2,34 18,27.3 27.8,26.2"
              fill="#facc15"
            />
          </svg>

          <div>
            <h1 className="font-display text-5xl md:text-6xl font-extrabold tracking-tight text-white leading-none uppercase">
              Rising Star
            </h1>
            <p className="font-display text-xl md:text-2xl font-semibold tracking-wide text-amber-400 mt-1">
              Football Career Mode
            </p>
          </div>
        </div>

        {/* Career Profile Summary Card */}
        <div className="rounded-xl bg-[#0b1322]/92 border border-slate-800 p-5 mb-6">
          <div className="flex items-center justify-between gap-4 pb-3.5 border-b border-slate-800/90">
            <div>
              <div className="text-xs text-slate-400">
                {career.clubName} · #{career.shirtNumber} · {career.position}
              </div>
              <div className="text-xl font-bold text-white mt-0.5">{career.playerName}</div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-400">Overall</div>
              <div className="font-display text-3xl font-extrabold text-amber-400 tabular-nums leading-none">
                {career.overall}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3 pt-3.5 text-center">
            <div>
              <div className="text-xs text-slate-400">Matches</div>
              <div className="text-base font-bold text-white tabular-nums mt-0.5">
                {career.stats.matchesPlayed}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Goals</div>
              <div className="text-base font-bold text-white tabular-nums mt-0.5">
                {career.stats.goals}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Assists</div>
              <div className="text-base font-bold text-white tabular-nums mt-0.5">
                {career.stats.assists}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Avg Rating</div>
              <div className="text-base font-bold text-emerald-400 tabular-nums mt-0.5">
                {career.stats.averageRating.toFixed(1)}
              </div>
            </div>
          </div>
        </div>

        {/* Primary & Secondary Actions (<= 3 actions total) */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onStartMatch}
            className="px-7 py-3.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-xl font-extrabold tracking-wide uppercase transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            Kick Off Match
          </button>

          <button
            type="button"
            onClick={onOpenCareer}
            className="px-5 py-3.5 rounded-lg bg-[#0f1a2e]/95 hover:bg-slate-800 border border-slate-700 text-slate-100 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400"
          >
            Career Profile
          </button>
        </div>
      </div>

      {/* Bottom Safe-Margin Control Hint */}
      <div className="text-xs text-slate-300/90 tracking-wide">
        WASD Move · Shift Sprint · J Pass · K Shoot · L Through Pass · Tab Switch Player · Enter Start
      </div>
    </div>
  );
};
