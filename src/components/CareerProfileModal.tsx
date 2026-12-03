import React, { useState } from 'react';
import { CareerPosition, CareerProfile } from '../game/types';

interface CareerProfileModalProps {
  career: CareerProfile;
  onSaveIdentity: (updates: { playerName: string; position: CareerPosition; shirtNumber: number }) => void;
  onResetCareer: () => void;
  onClose: () => void;
}

const POSITIONS: CareerPosition[] = ['ST', 'CAM', 'CM', 'CB'];

export const CareerProfileModal: React.FC<CareerProfileModalProps> = ({
  career,
  onSaveIdentity,
  onResetCareer,
  onClose,
}) => {
  const [name, setName] = useState(career.playerName);
  const [position, setPosition] = useState<CareerPosition>(career.position);
  const [shirtNumberInput, setShirtNumberInput] = useState(String(career.shirtNumber));
  const [confirmReset, setConfirmReset] = useState(false);

  const parseShirtNumber = (raw: string): number => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return career.shirtNumber;
    return Math.max(1, Math.min(99, parsed));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveIdentity({
      playerName: name,
      position,
      shirtNumber: parseShirtNumber(shirtNumberInput),
    });
    onClose();
  };

  const attrRows: Array<{ label: string; value: number }> = [
    { label: 'Pace', value: career.attributes.pace },
    { label: 'Shooting', value: career.attributes.shooting },
    { label: 'Passing', value: career.attributes.passing },
    { label: 'Dribbling', value: career.attributes.dribbling },
    { label: 'Defending', value: career.attributes.defending },
    { label: 'Stamina', value: career.attributes.stamina },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#040810]/85"
      role="dialog"
      aria-modal="true"
      aria-labelledby="career-title"
    >
      <div className="w-full max-w-xl rounded-xl bg-[#0b1322] border border-slate-700 p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div>
            <h2 id="career-title" className="font-display text-3xl font-extrabold text-white uppercase">
              Player Career Profile
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {career.clubName} · Overall Rating {career.overall}
            </p>
          </div>
          <div className="font-display text-4xl font-extrabold text-amber-400 tabular-nums">
            {career.overall}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="career-player-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                Player Name
              </label>
              <input
                id="career-player-name"
                type="text"
                maxLength={24}
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label htmlFor="career-shirt-number" className="block text-xs font-medium text-slate-300 mb-1.5">
                Shirt #
              </label>
              <input
                id="career-shirt-number"
                type="number"
                min={1}
                max={99}
                required
                value={shirtNumberInput}
                onChange={(e) => setShirtNumberInput(e.target.value)}
                onBlur={() => setShirtNumberInput(String(parseShirtNumber(shirtNumberInput)))}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-sm text-white tabular-nums focus:outline-none focus:border-amber-400"
              />
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-slate-300 mb-1.5">Preferred Position</div>
            <div className="grid grid-cols-4 gap-1.5 p-1 rounded-lg bg-slate-900 border border-slate-800">
              {POSITIONS.map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => setPosition(pos)}
                  className={`py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer ${
                    position === pos
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          {/* Player Attributes */}
          <div className="pt-2 border-t border-slate-800">
            <div className="text-xs font-semibold text-slate-300 mb-2.5">Attributes</div>
            <div className="grid grid-cols-2 gap-x-5 gap-y-2.5">
              {attrRows.map((attr) => (
                <div key={attr.label}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-300">{attr.label}</span>
                    <span className="font-bold text-white tabular-nums">{attr.value}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-blue-500"
                      style={{ width: `${attr.value}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Career Totals */}
          <div className="pt-3 border-t border-slate-800 grid grid-cols-4 gap-2 text-center">
            <div>
              <div className="text-xs text-slate-400">W-D-L</div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                {career.stats.wins}-{career.stats.draws}-{career.stats.losses}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Goals</div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">{career.stats.goals}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Assists</div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">{career.stats.assists}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Passes</div>
              <div className="text-sm font-bold text-white tabular-nums mt-0.5">
                {career.stats.passesCompleted}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-3">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="text-xs text-rose-400 hover:text-rose-300 font-medium cursor-pointer"
              >
                Reset Career Progress
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onResetCareer();
                    setConfirmReset(false);
                    onClose();
                  }}
                  className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2.5 py-1.5 rounded bg-slate-800 text-xs text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-700 hover:bg-slate-800 text-sm text-slate-300 font-medium cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-sm text-slate-950 font-bold cursor-pointer"
              >
                Save Profile
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
