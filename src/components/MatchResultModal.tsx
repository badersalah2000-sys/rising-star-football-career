import React from 'react';
import { CareerProgressionResult } from '../game/CareerManager';
import { CareerProfile, MatchStatsSnapshot, TEAMS } from '../game/types';

interface MatchResultModalProps {
  stats: MatchStatsSnapshot;
  career: CareerProfile;
  progression: CareerProgressionResult | null;
  onPlayAgain: () => void;
  onOpenCareer: () => void;
  onQuitToTitle: () => void;
}

export const MatchResultModal: React.FC<MatchResultModalProps> = ({
  stats,
  career,
  progression,
  onPlayAgain,
  onOpenCareer,
  onQuitToTitle,
}) => {
  const won = stats.homeScore > stats.awayScore;
  const drew = stats.homeScore === stats.awayScore;
  const outcomeTitle = won ? 'Victory' : drew ? 'Draw' : 'Defeat';
  const outcomeColor = won ? 'text-emerald-400' : drew ? 'text-amber-400' : 'text-rose-400';

  const xpPct = Math.min(100, Math.round((career.xp / Math.max(1, career.xpToNextLevel)) * 100));

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-[#040810]/82"
      role="dialog"
      aria-modal="true"
      aria-labelledby="result-title"
    >
      <div className="w-full max-w-lg rounded-xl bg-[#0b1322] border border-slate-700 p-6 shadow-2xl">
        <div className="text-center pb-5 border-b border-slate-800">
          <div className="text-xs font-semibold uppercase tracking-widest text-slate-400">
            Full Time · 90&apos;
          </div>
          <h2 id="result-title" className={`font-display text-4xl font-extrabold uppercase mt-1 ${outcomeColor}`}>
            {outcomeTitle}
          </h2>

          <div className="mt-4 flex items-center justify-center gap-5">
            <div className="text-right">
              <div className="font-display text-lg font-bold text-white">{TEAMS.home.name}</div>
            </div>
            <div className="px-4 py-1.5 rounded-lg bg-slate-900 border border-slate-700 font-display text-4xl font-extrabold text-white tabular-nums">
              {stats.homeScore} - {stats.awayScore}
            </div>
            <div className="text-left">
              <div className="font-display text-lg font-bold text-white">{TEAMS.away.name}</div>
            </div>
          </div>
        </div>

        {/* Player Performance Stats */}
        <div className="grid grid-cols-4 gap-3 py-4 border-b border-slate-800 text-center">
          <div>
            <div className="text-xs text-slate-400">Match Rating</div>
            <div className="font-display text-2xl font-extrabold text-amber-400 tabular-nums mt-0.5">
              {stats.matchRating.toFixed(1)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Goals</div>
            <div className="font-display text-2xl font-extrabold text-white tabular-nums mt-0.5">
              {stats.userGoals}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Assists</div>
            <div className="font-display text-2xl font-extrabold text-white tabular-nums mt-0.5">
              {stats.userAssists}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">Passes</div>
            <div className="font-display text-2xl font-extrabold text-white tabular-nums mt-0.5">
              {stats.userPassesCompleted}
            </div>
          </div>
        </div>

        {/* Career XP & Rating Progression */}
        <div className="py-4">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="font-semibold text-slate-200">
              {career.playerName} · OVR {career.overall}
              {progression && progression.ovrDelta > 0 ? ` (+${progression.ovrDelta})` : ''}
            </span>
            <span className="text-emerald-400 font-semibold tabular-nums">
              +{progression?.xpEarned ?? 0} XP
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-amber-400 transition-[width] duration-300"
              style={{ width: `${xpPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1.5 tabular-nums">
            <span>Career Goals: {career.stats.goals} · Assists: {career.stats.assists}</span>
            <span>{career.xp} / {career.xpToNextLevel} XP</span>
          </div>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-start="true"
            onClick={onPlayAgain}
            className="flex-1 py-3 px-4 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-display text-lg font-extrabold uppercase tracking-wide transition-colors cursor-pointer whitespace-nowrap"
          >
            Play Again
          </button>
          <button
            type="button"
            onClick={onOpenCareer}
            className="py-3 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            Career Profile
          </button>
          <button
            type="button"
            onClick={onQuitToTitle}
            className="py-3 px-4 rounded-lg border border-slate-700 hover:bg-slate-900 text-slate-300 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            Title
          </button>
        </div>
      </div>
    </div>
  );
};
