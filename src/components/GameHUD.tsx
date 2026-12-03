import React, { useRef } from 'react';
import { Pause, RotateCcw, Smartphone, Volume2, VolumeX } from 'lucide-react';
import { HudSnapshot, QualityLevel, TEAMS } from '../game/types';

interface GameHUDProps {
  hud: HudSnapshot;
  muted: boolean;
  quality: QualityLevel;
  showTouchControls: boolean;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onCycleQuality: () => void;
  onToggleTouchControls: () => void;
  onTouchJoystick: (mx: number, mz: number) => void;
  onTouchSprint: (sprint: boolean) => void;
  onTouchAction: (action: 'pass' | 'shoot' | 'through' | 'switch') => void;
}

export const GameHUD: React.FC<GameHUDProps> = ({
  hud,
  muted,
  quality,
  showTouchControls,
  onToggleMute,
  onPause,
  onRestart,
  onCycleQuality,
  onToggleTouchControls,
  onTouchJoystick,
  onTouchSprint,
  onTouchAction,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const knobRef = useRef<HTMLDivElement | null>(null);

  const handlePointerStick = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0 && e.pointerType === 'mouse') return;
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.38;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxR);
    const angle = Math.atan2(dy, dx);
    const nx = dist > 2 ? (Math.cos(angle) * clamped) / maxR : 0;
    const ny = dist > 2 ? (Math.sin(angle) * clamped) / maxR : 0;

    if (knobRef.current) {
      knobRef.current.style.transform = `translate(${nx * maxR}px, ${ny * maxR}px)`;
    }
    onTouchJoystick(nx, ny);
  };

  const resetStick = () => {
    if (knobRef.current) {
      knobRef.current.style.transform = 'translate(0px, 0px)';
    }
    onTouchJoystick(0, 0);
  };

  const minStr = String(hud.displayMinute).padStart(2, '0');
  const secStr = String(hud.displaySecond).padStart(2, '0');

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-5">
      {/* Top Row: Broadcast Scoreboard Bug + Utility Controls */}
      <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-4">
        {/* Top-Left Broadcast Scoreboard */}
        <div
          className="flex items-center rounded-lg overflow-hidden border border-slate-700/90 bg-[#091220]/92 shadow-lg shrink-0"
          aria-label="Match scoreboard"
        >
          <div className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1.5 sm:py-2 border-r border-slate-800">
            <span
              className="w-2 sm:w-2.5 h-4 sm:h-5 rounded-xs"
              style={{ backgroundColor: TEAMS.home.primaryColor }}
              aria-hidden="true"
            />
            <span className="font-display text-sm sm:text-base font-bold tracking-wider text-white">
              {TEAMS.home.shortName}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 px-2.5 sm:px-3.5 py-1 sm:py-1.5 bg-[#0f1c33] font-display text-lg sm:text-2xl font-extrabold text-white tabular-nums">
            <span data-testid="home-score">{hud.homeScore}</span>
            <span className="text-slate-500 text-sm sm:text-lg">-</span>
            <span data-testid="away-score">{hud.awayScore}</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-3 py-1.5 sm:py-2 border-l border-slate-800">
            <span className="font-display text-sm sm:text-base font-bold tracking-wider text-white">
              {TEAMS.away.shortName}
            </span>
            <span
              className="w-2 sm:w-2.5 h-4 sm:h-5 rounded-xs"
              style={{ backgroundColor: TEAMS.away.primaryColor }}
              aria-hidden="true"
            />
          </div>

          <div
            className="px-2 sm:px-3 py-1.5 sm:py-2 bg-amber-400 text-slate-950 font-mono-tabular text-xs sm:text-sm font-bold"
            data-testid="match-clock"
          >
            {minStr}:{secStr}
          </div>
        </div>

        {/* Top-Right Compact Utility Icon Buttons */}
        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleQuality();
            }}
            aria-label={`Graphics quality ${quality}`}
            className="hidden sm:inline-flex items-center h-9 px-3 rounded-lg bg-[#091220]/90 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {quality}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleTouchControls();
            }}
            aria-label="Toggle touch controls"
            title="Toggle touch controls"
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
              showTouchControls
                ? 'bg-amber-400 text-slate-950 border-amber-300'
                : 'bg-[#091220]/90 hover:bg-slate-800 border-slate-700/80 text-slate-200'
            }`}
          >
            <Smartphone className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute audio [M]' : 'Mute audio [M]'}
            title="Mute / Unmute (M)"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#091220]/90 hover:bg-slate-800 border border-slate-700/80 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            aria-label="Restart match [R]"
            title="Restart Match (R)"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#091220]/90 hover:bg-slate-800 border border-slate-700/80 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause match [P]"
            title="Pause (P / Esc)"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#091220]/90 hover:bg-slate-800 border border-slate-700/80 text-slate-200 flex items-center justify-center transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Goal Celebration Broadcast Banner */}
      {hud.gameState === 'goal_celebration' && (
        <div className="mx-auto my-auto text-center px-8 py-4 rounded-xl bg-[#091220]/95 border-2 border-amber-400 shadow-2xl">
          <div className="font-display text-5xl md:text-6xl font-extrabold tracking-wider text-amber-400 uppercase leading-none">
            GOAL!
          </div>
          <div className="text-sm md:text-base font-semibold text-white mt-1.5">
            {hud.lastGoalTeam === 'home' ? TEAMS.home.name : TEAMS.away.name} ·{' '}
            <span className="text-amber-300">{hud.lastGoalScorer}</span>
          </div>
        </div>
      )}

      {/* Bottom Row: Active Player Card + Controls Hint + Tactical Minimap */}
      <div className="flex flex-col gap-3">
        {/* Optional Touch Controls Overlay */}
        {showTouchControls && (
          <div className="flex items-end justify-between gap-2 pb-1">
            {/* Virtual Joystick */}
            <div
              ref={padRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                handlePointerStick(e);
              }}
              onPointerMove={handlePointerStick}
              onPointerUp={resetStick}
              onPointerCancel={resetStick}
              className="pointer-events-auto relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 rounded-full bg-[#091220]/80 border-2 border-slate-600/80 flex items-center justify-center touch-none"
              aria-label="Virtual movement joystick"
            >
              <div
                ref={knobRef}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-amber-400/90 border border-white/50 shadow-md pointer-events-none"
              />
            </div>

            {/* Touch Action Buttons */}
            <div className="pointer-events-auto grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onPointerDown={() => onTouchSprint(true)}
                onPointerUp={() => onTouchSprint(false)}
                onPointerLeave={() => onTouchSprint(false)}
                onPointerCancel={() => onTouchSprint(false)}
                className="px-2 sm:px-3 py-2.5 sm:py-3 rounded-lg bg-[#091220]/90 border border-slate-600 text-[10px] sm:text-xs font-bold text-amber-300 active:bg-amber-400 active:text-slate-950 whitespace-nowrap"
              >
                SPRINT
              </button>
              <button
                type="button"
                onClick={() => onTouchAction('through')}
                className="px-2 sm:px-3 py-2.5 sm:py-3 rounded-lg bg-[#091220]/90 border border-slate-600 text-[10px] sm:text-xs font-bold text-sky-300 active:bg-sky-400 active:text-slate-950 whitespace-nowrap"
              >
                THROUGH
              </button>
              <button
                type="button"
                onClick={() => onTouchAction('switch')}
                className="px-2 sm:px-3 py-2.5 sm:py-3 rounded-lg bg-[#091220]/90 border border-slate-600 text-[10px] sm:text-xs font-bold text-slate-200 active:bg-slate-600 whitespace-nowrap"
              >
                SWITCH
              </button>
              <button
                type="button"
                onClick={() => onTouchAction('pass')}
                className="col-span-1 px-3 sm:px-4 py-3 sm:py-3.5 rounded-lg bg-blue-600 border border-blue-400 text-[11px] sm:text-xs font-bold text-white active:bg-blue-500 whitespace-nowrap"
              >
                PASS
              </button>
              <button
                type="button"
                onClick={() => onTouchAction('shoot')}
                className="col-span-2 px-3 sm:px-4 py-3 sm:py-3.5 rounded-lg bg-amber-400 border border-amber-300 text-[11px] sm:text-xs font-extrabold text-slate-950 active:bg-amber-300 whitespace-nowrap"
              >
                SHOOT
              </button>
            </div>
          </div>
        )}

        <div className="flex items-end justify-between gap-3">
          {/* Bottom-Left Active Player Status & Shot Power */}
          <div className="rounded-lg bg-[#091220]/90 border border-slate-700/80 px-3 py-2 min-w-[180px] sm:min-w-[205px]">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs sm:text-sm font-bold text-white truncate max-w-[125px]">
                {hud.controlledPlayerName}
              </div>
              <div className="text-[11px] sm:text-xs font-semibold text-amber-400 tabular-nums">
                #{hud.controlledPlayerNumber} · {hud.controlledPlayerRole}
              </div>
            </div>

            {/* Stamina Bar */}
            <div className="mt-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                <span>Stamina</span>
                <span className="tabular-nums">{hud.stamina}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-400 transition-[width] duration-75"
                  style={{ width: `${hud.stamina}%` }}
                />
              </div>
            </div>

            {/* Shot Power Bar (fills dynamically when charging K) */}
            {hud.isChargingShot && (
              <div className="mt-2">
                <div className="flex items-center justify-between text-[11px] text-amber-300 mb-1">
                  <span>Shot Power</span>
                  <span className="tabular-nums">{Math.round(hud.shotCharge * 100)}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${Math.round(hud.shotCharge * 100)}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Bottom-Center Flat Control Hint */}
          <div className="hidden lg:block text-xs text-slate-200/85 bg-[#091220]/80 px-3.5 py-1.5 rounded-md border border-slate-800/80 whitespace-nowrap">
            WASD Move · Shift Sprint · J Pass · K Shoot · L Through · Tab Switch
          </div>

          {/* Bottom-Right Live Pitch Radar Minimap (Oriented +X Up-Field) */}
          <div
            className="rounded-lg bg-[#091220]/90 border border-slate-700/80 p-1.5 shrink-0"
            aria-label="Tactical pitch radar"
          >
            <svg viewBox="-1.08 -1.08 2.16 2.16" className="w-20 h-24 sm:w-24 sm:h-28 block">
              <rect
                x="-1"
                y="-1"
                width="2"
                height="2"
                fill="#14532d"
                stroke="#e2e8f0"
                strokeOpacity="0.45"
                strokeWidth="0.03"
              />
              <line x1="-1" y1="0" x2="1" y2="0" stroke="#e2e8f0" strokeOpacity="0.4" strokeWidth="0.025" />
              <circle cx="0" cy="0" r="0.22" fill="none" stroke="#e2e8f0" strokeOpacity="0.4" strokeWidth="0.025" />
              {hud.radarDots.map((dot) => (
                <circle
                  key={dot.id}
                  cx={dot.z}
                  cy={-dot.x}
                  r={dot.isControlled ? 0.12 : 0.085}
                  fill={
                    dot.isControlled
                      ? '#facc15'
                      : dot.team === 'home'
                        ? '#3b82f6'
                        : '#ef4444'
                  }
                  stroke={dot.isControlled ? '#ffffff' : 'none'}
                  strokeWidth="0.03"
                />
              ))}
              <circle cx={hud.ballRadar.z} cy={-hud.ballRadar.x} r="0.07" fill="#ffffff" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
};
