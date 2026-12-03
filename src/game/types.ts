export type QualityLevel = 'Low' | 'Medium' | 'High';

export type GameState = 'title' | 'playing' | 'goal_celebration' | 'paused' | 'gameover';

export type TeamId = 'home' | 'away';

export type PlayerRole = 'GK' | 'DEF' | 'LW' | 'RW' | 'ST';

export type CareerPosition = 'ST' | 'CAM' | 'CM' | 'CB';

export interface PlayerAttributes {
  pace: number;       // 50 - 99
  shooting: number;   // 50 - 99
  passing: number;    // 50 - 99
  dribbling: number;  // 50 - 99
  defending: number;  // 50 - 99
  stamina: number;    // 50 - 99
}

export interface CareerProfile {
  playerName: string;
  clubName: string;
  position: CareerPosition;
  shirtNumber: number;
  overall: number;
  xp: number;
  xpToNextLevel: number;
  attributes: PlayerAttributes;
  stats: {
    matchesPlayed: number;
    wins: number;
    draws: number;
    losses: number;
    goals: number;
    assists: number;
    passesCompleted: number;
    shots: number;
    averageRating: number;
  };
}

export interface MatchStatsSnapshot {
  homeScore: number;
  awayScore: number;
  elapsedSeconds: number;
  matchDurationSeconds: number;
  userGoals: number;
  userAssists: number;
  userPassesCompleted: number;
  userPassesAttempted: number;
  userShots: number;
  userTackles: number;
  teamPossessionHome: number; // 0..100
  matchRating: number; // 5.0..10.0
}

export interface RadarDot {
  id: string;
  team: TeamId;
  x: number; // normalized -1..1
  z: number; // normalized -1..1
  isControlled: boolean;
  isGK: boolean;
}

export interface HudSnapshot {
  gameState: GameState;
  homeScore: number;
  awayScore: number;
  displayMinute: number;
  displaySecond: number;
  controlledPlayerName: string;
  controlledPlayerRole: PlayerRole;
  controlledPlayerNumber: number;
  stamina: number; // 0..100
  shotCharge: number; // 0..1
  isChargingShot: boolean;
  lastGoalScorer: string | null;
  lastGoalTeam: TeamId | null;
  radarDots: RadarDot[];
  ballRadar: { x: number; z: number };
  matchStats: MatchStatsSnapshot;
}

export interface InputState {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  passPressed: boolean;
  throughPassPressed: boolean;
  shootHeld: boolean;
  shootReleased: boolean;
  shootReleaseCharge: number;
  switchPressed: boolean;
}

export const PITCH_CONFIG = {
  LENGTH: 56,
  WIDTH: 34,
  HALF_LENGTH: 28,
  HALF_WIDTH: 17,
  GOAL_WIDTH: 5.4,
  GOAL_HALF_WIDTH: 2.7,
  GOAL_HEIGHT: 2.35,
  GOAL_DEPTH: 2.0,
  POST_RADIUS: 0.085,
  PENALTY_AREA_LENGTH: 8.5,
  PENALTY_AREA_WIDTH: 14.0,
  GOAL_AREA_LENGTH: 3.8,
  GOAL_AREA_WIDTH: 8.2,
  CENTER_CIRCLE_RADIUS: 4.8,
  BALL_RADIUS: 0.22,
  PLAYER_RADIUS: 0.44,
  BOARD_HALF_LENGTH: 31.2,
  BOARD_HALF_WIDTH: 19.6,
  MATCH_DURATION_SECONDS: 90,
} as const;

export const TEAMS = {
  home: {
    id: 'home' as TeamId,
    name: 'Northbridge FC',
    shortName: 'NRB',
    primaryColor: '#1d4ed8',
    secondaryColor: '#facc15',
    shortsColor: '#0f172a',
    gkColor: '#10b981',
  },
  away: {
    id: 'away' as TeamId,
    name: 'Crestview United',
    shortName: 'CRV',
    primaryColor: '#dc2626',
    secondaryColor: '#f8fafc',
    shortsColor: '#1e293b',
    gkColor: '#f59e0b',
  },
} as const;
