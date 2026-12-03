import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyMatchResultToCareer,
  CareerProgressionResult,
  loadCareerProfile,
  resetCareerProfile,
  updateCareerProfileIdentity,
} from '../game/CareerManager';
import { GameSceneEngine } from '../game/GameScene';
import {
  CareerPosition,
  CareerProfile,
  GameState,
  HudSnapshot,
  MatchStatsSnapshot,
  QualityLevel,
} from '../game/types';
import { CareerProfileModal } from './CareerProfileModal';
import { GameHUD } from './GameHUD';
import { MatchResultModal } from './MatchResultModal';
import { PauseModal } from './PauseModal';
import { TitleScreen } from './TitleScreen';

const INITIAL_HUD: HudSnapshot = {
  gameState: 'title',
  homeScore: 0,
  awayScore: 0,
  displayMinute: 0,
  displaySecond: 0,
  controlledPlayerName: 'Alex Mercer',
  controlledPlayerRole: 'ST',
  controlledPlayerNumber: 10,
  stamina: 100,
  shotCharge: 0,
  isChargingShot: false,
  lastGoalScorer: null,
  lastGoalTeam: null,
  radarDots: [],
  ballRadar: { x: 0, z: 0 },
  matchStats: {
    homeScore: 0,
    awayScore: 0,
    elapsedSeconds: 0,
    matchDurationSeconds: 90,
    userGoals: 0,
    userAssists: 0,
    userPassesCompleted: 0,
    userPassesAttempted: 0,
    userShots: 0,
    userTackles: 0,
    teamPossessionHome: 50,
    matchRating: 6.5,
  },
};

function mapBodyDatasetState(state: GameState): string {
  if (state === 'goal_celebration') return 'playing';
  return state;
}

export const GameUI: React.FC = () => {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameSceneEngine | null>(null);

  const [career, setCareer] = useState<CareerProfile>(() => loadCareerProfile());
  const careerRef = useRef<CareerProfile>(career);
  careerRef.current = career;

  const [quality, setQuality] = useState<QualityLevel>('Medium');
  const [gameState, setGameState] = useState<GameState>('title');
  const gameStateRef = useRef<GameState>(gameState);
  gameStateRef.current = gameState;

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [showCareerModal, setShowCareerModal] = useState(false);
  const showCareerRef = useRef(showCareerModal);
  showCareerRef.current = showCareerModal;

  const [lastMatchStats, setLastMatchStats] = useState<MatchStatsSnapshot | null>(null);
  const [lastProgression, setLastProgression] = useState<CareerProgressionResult | null>(null);
  const [showTouchControls, setShowTouchControls] = useState(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window && window.innerWidth < 1024;
  });

  // Initialize Three.js WebGL GameSceneEngine once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new GameSceneEngine(mount, careerRef.current, 'Medium', {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onStateChange: (nextState) => {
        setGameState(nextState);
        document.body.dataset.state = mapBodyDatasetState(nextState);
      },
      onMatchEnd: (stats) => {
        setLastMatchStats(stats);
        const prog = applyMatchResultToCareer(careerRef.current, stats);
        setCareer(prog.updatedProfile);
        setLastProgression(prog);
      },
    });

    engineRef.current = engine;
    document.body.dataset.state = 'title';

    // Support ?autostart=1 for instant match launch
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startMatch();
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleStartMatch = useCallback(() => {
    setLastMatchStats(null);
    setLastProgression(null);
    setShowCareerModal(false);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    engineRef.current?.startMatch();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.pauseMatch();
  }, []);

  const handleResume = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    engineRef.current?.resumeMatch();
  }, []);

  const handleRestart = useCallback(() => {
    setLastMatchStats(null);
    setLastProgression(null);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    engineRef.current?.restartMatch();
  }, []);

  const handleQuitToTitle = useCallback(() => {
    setLastMatchStats(null);
    setLastProgression(null);
    engineRef.current?.returnToTitle();
  }, []);

  const handleSelectQuality = useCallback((q: QualityLevel) => {
    setQuality(q);
    engineRef.current?.applyQuality(q);
  }, []);

  const handleCycleQuality = useCallback(() => {
    setQuality((prev) => {
      const next: QualityLevel = prev === 'Low' ? 'Medium' : prev === 'Medium' ? 'High' : 'Low';
      engineRef.current?.applyQuality(next);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    if (!engineRef.current) return;
    const isNowMuted = engineRef.current.toggleMute();
    setMuted(isNowMuted);
  }, []);

  const handleSaveCareerIdentity = useCallback(
    (updates: { playerName: string; position: CareerPosition; shirtNumber: number }) => {
      const updated = updateCareerProfileIdentity(careerRef.current, updates);
      setCareer(updated);
      engineRef.current?.updateCareerProfile(updated);
    },
    [],
  );

  const handleResetCareer = useCallback(() => {
    const fresh = resetCareerProfile();
    setCareer(fresh);
    engineRef.current?.updateCareerProfile(fresh);
  }, []);

  // Global keyboard shortcuts (Start on Title, Pause/Resume on Esc/P, Mute on M, Restart on R)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.repeat) return;

      const cur = gameStateRef.current;

      if (showCareerRef.current) {
        if (e.code === 'Escape') {
          setShowCareerModal(false);
        }
        return;
      }

      if (cur === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleStartMatch();
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (cur === 'playing' || cur === 'goal_celebration') {
          e.preventDefault();
          handlePause();
        } else if (cur === 'paused') {
          e.preventDefault();
          handleResume();
        }
        return;
      }

      if (e.code === 'KeyM') {
        handleToggleMute();
        return;
      }

      if (e.code === 'KeyR' && (cur === 'playing' || cur === 'paused')) {
        handleRestart();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePause, handleRestart, handleResume, handleStartMatch, handleToggleMute]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#060b14]">
      {/* Isolated WebGL Canvas Container */}
      <div
        ref={canvasMountRef}
        data-testid="game-canvas-container"
        className="w-full h-full"
      />

      {/* Title Screen */}
      {gameState === 'title' && (
        <TitleScreen
          career={career}
          quality={quality}
          onStartMatch={handleStartMatch}
          onOpenCareer={() => setShowCareerModal(true)}
          onSelectQuality={handleSelectQuality}
        />
      )}

      {/* Active Match HUD */}
      {(gameState === 'playing' || gameState === 'goal_celebration' || gameState === 'paused') && (
        <GameHUD
          hud={hud}
          muted={muted}
          quality={quality}
          showTouchControls={showTouchControls}
          onToggleMute={handleToggleMute}
          onPause={handlePause}
          onRestart={handleRestart}
          onCycleQuality={handleCycleQuality}
          onToggleTouchControls={() => setShowTouchControls((v) => !v)}
          onTouchJoystick={(mx, mz) => engineRef.current?.setTouchJoystick(mx, mz)}
          onTouchSprint={(s) => engineRef.current?.setTouchSprint(s)}
          onTouchAction={(a) => engineRef.current?.triggerTouchAction(a)}
        />
      )}

      {/* Pause Modal */}
      {gameState === 'paused' && !showCareerModal && (
        <PauseModal
          homeScore={hud.homeScore}
          awayScore={hud.awayScore}
          displayMinute={hud.displayMinute}
          quality={quality}
          onResume={handleResume}
          onRestart={handleRestart}
          onSelectQuality={handleSelectQuality}
          onOpenCareer={() => setShowCareerModal(true)}
          onQuitToTitle={handleQuitToTitle}
        />
      )}

      {/* Full-Time Match Result Modal */}
      {gameState === 'gameover' && lastMatchStats && !showCareerModal && (
        <MatchResultModal
          stats={lastMatchStats}
          career={career}
          progression={lastProgression}
          onPlayAgain={handleStartMatch}
          onOpenCareer={() => setShowCareerModal(true)}
          onQuitToTitle={handleQuitToTitle}
        />
      )}

      {/* Career Profile Modal */}
      {showCareerModal && (
        <CareerProfileModal
          career={career}
          onSaveIdentity={handleSaveCareerIdentity}
          onResetCareer={handleResetCareer}
          onClose={() => setShowCareerModal(false)}
        />
      )}
    </main>
  );
};
