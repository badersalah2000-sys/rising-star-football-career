import { GameState, MatchStatsSnapshot, PITCH_CONFIG, PlayerRole, TeamId } from './types';

export interface PlayerSimData {
  id: string;
  name: string;
  team: TeamId;
  role: PlayerRole;
  shirtNumber: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number; // radians, 0 = +Z, Math.PI/2 = +X
  stamina: number; // 0..100
  kickTimer: number; // >0 while playing kick swing animation
  gaitPhase: number;
  homeX: number;
  homeZ: number;
  tackleCooldown: number;
}

const HOME_FORMATIONS: ReadonlyArray<{ role: PlayerRole; x: number; z: number; name: string; num: number }> = [
  { role: 'GK', x: -25.2, z: 0, name: 'M. Lindqvist', num: 1 },
  { role: 'DEF', x: -14.5, z: 0, name: 'D. Vance', num: 4 },
  { role: 'LW', x: -6.0, z: -8.5, name: 'K. Okafor', num: 7 },
  { role: 'RW', x: -6.0, z: 8.5, name: 'L. Silva', num: 11 },
  { role: 'ST', x: -2.2, z: 0, name: 'Alex Mercer', num: 10 },
];

const AWAY_FORMATIONS: ReadonlyArray<{ role: PlayerRole; x: number; z: number; name: string; num: number }> = [
  { role: 'GK', x: 25.2, z: 0, name: 'R. Delgado', num: 1 },
  { role: 'DEF', x: 14.5, z: 0, name: 'T. Becker', num: 5 },
  { role: 'LW', x: 6.5, z: 8.5, name: 'S. Park', num: 8 },
  { role: 'RW', x: 6.5, z: -8.5, name: 'J. Moreau', num: 14 },
  { role: 'ST', x: 2.8, z: 0, name: 'E. Costa', num: 9 },
];

export function createInitialPlayers(userPlayerName: string, userShirtNumber: number): PlayerSimData[] {
  const players: PlayerSimData[] = [];

  for (const slot of HOME_FORMATIONS) {
    const isUser = slot.role === 'ST';
    players.push({
      id: `home_${slot.role}`,
      name: isUser ? userPlayerName : slot.name,
      team: 'home',
      role: slot.role,
      shirtNumber: isUser ? userShirtNumber : slot.num,
      x: slot.x,
      z: slot.z,
      vx: 0,
      vz: 0,
      facing: Math.PI / 2, // facing +X toward away goal
      stamina: 100,
      kickTimer: 0,
      gaitPhase: 0,
      homeX: slot.x,
      homeZ: slot.z,
      tackleCooldown: 0,
    });
  }

  for (const slot of AWAY_FORMATIONS) {
    players.push({
      id: `away_${slot.role}`,
      name: slot.name,
      team: 'away',
      role: slot.role,
      shirtNumber: slot.num,
      x: slot.x,
      z: slot.z,
      vx: 0,
      vz: 0,
      facing: -Math.PI / 2, // facing -X toward home goal
      stamina: 100,
      kickTimer: 0,
      gaitPhase: 0,
      homeX: slot.x,
      homeZ: slot.z,
      tackleCooldown: 0,
    });
  }

  return players;
}

export function resetPlayersToKickoff(players: PlayerSimData[]): void {
  for (const p of players) {
    p.x = p.homeX;
    p.z = p.homeZ;
    p.vx = 0;
    p.vz = 0;
    p.facing = p.team === 'home' ? Math.PI / 2 : -Math.PI / 2;
    p.kickTimer = 0;
    p.tackleCooldown = 0;
    p.stamina = Math.max(p.stamina, 75);
  }
}

export function calculateMatchRating(stats: {
  homeScore: number;
  awayScore: number;
  userGoals: number;
  userAssists: number;
  userPassesCompleted: number;
  userPassesAttempted: number;
  userTackles: number;
}): number {
  let rating = 6.2;
  rating += stats.userGoals * 1.15;
  rating += stats.userAssists * 0.75;
  rating += Math.min(1.2, stats.userPassesCompleted * 0.12);
  rating += Math.min(0.8, stats.userTackles * 0.25);

  if (stats.homeScore > stats.awayScore) rating += 0.5;
  else if (stats.homeScore < stats.awayScore) rating -= 0.3;

  if (stats.userPassesAttempted > 3) {
    const passAcc = stats.userPassesCompleted / stats.userPassesAttempted;
    if (passAcc < 0.4) rating -= 0.4;
  }

  return Number(Math.max(5.0, Math.min(10.0, rating)).toFixed(1));
}

export class MatchManager {
  public state: GameState = 'title';
  public homeScore = 0;
  public awayScore = 0;
  public elapsedSeconds = 0;
  public readonly matchDurationSeconds = PITCH_CONFIG.MATCH_DURATION_SECONDS;
  public goalCelebrationTimer = 0;
  public lastGoalScorer: string | null = null;
  public lastGoalTeam: TeamId | null = null;

  public userGoals = 0;
  public userAssists = 0;
  public userPassesCompleted = 0;
  public userPassesAttempted = 0;
  public userShots = 0;
  public userTackles = 0;
  public homePossessionTicks = 1;
  public awayPossessionTicks = 1;

  public controlledPlayerId = 'home_ST';
  public pendingPassFromUserId: string | null = null;
  public pendingPassTimer = 0;

  public startNewMatch(userStartPlayerId = 'home_ST'): void {
    this.state = 'playing';
    this.homeScore = 0;
    this.awayScore = 0;
    this.elapsedSeconds = 0;
    this.goalCelebrationTimer = 0;
    this.lastGoalScorer = null;
    this.lastGoalTeam = null;
    this.userGoals = 0;
    this.userAssists = 0;
    this.userPassesCompleted = 0;
    this.userPassesAttempted = 0;
    this.userShots = 0;
    this.userTackles = 0;
    this.homePossessionTicks = 1;
    this.awayPossessionTicks = 1;
    this.controlledPlayerId = userStartPlayerId;
    this.pendingPassFromUserId = null;
    this.pendingPassTimer = 0;
  }

  public pause(): void {
    if (this.state === 'playing' || this.state === 'goal_celebration') {
      this.state = 'paused';
    }
  }

  public resume(): void {
    if (this.state === 'paused') {
      this.state = this.goalCelebrationTimer > 0 ? 'goal_celebration' : 'playing';
    }
  }

  public registerGoal(
    scoringTeam: TeamId,
    scorerPlayerId: string | null,
    scorerName: string,
    assisterPlayerId: string | null,
  ): void {
    if (this.state !== 'playing') return;

    if (scoringTeam === 'home') {
      this.homeScore += 1;
      if (scorerPlayerId === this.controlledPlayerId || scorerPlayerId === 'home_ST') {
        this.userGoals += 1;
      } else if (assisterPlayerId === this.controlledPlayerId || assisterPlayerId === 'home_ST') {
        this.userAssists += 1;
      }
    } else {
      this.awayScore += 1;
    }

    this.lastGoalTeam = scoringTeam;
    this.lastGoalScorer = scorerName;
    this.goalCelebrationTimer = 2.2;
    this.state = 'goal_celebration';
  }

  public stepClock(dt: number): { kickoffReady: boolean; matchFinished: boolean } {
    let kickoffReady = false;
    let matchFinished = false;

    if (this.pendingPassTimer > 0) {
      this.pendingPassTimer = Math.max(0, this.pendingPassTimer - dt);
      if (this.pendingPassTimer === 0) {
        this.pendingPassFromUserId = null;
      }
    }

    if (this.state === 'goal_celebration') {
      this.goalCelebrationTimer -= dt;
      if (this.goalCelebrationTimer <= 0) {
        this.goalCelebrationTimer = 0;
        this.state = 'playing';
        kickoffReady = true;
      }
    } else if (this.state === 'playing') {
      this.elapsedSeconds += dt;
      if (this.elapsedSeconds >= this.matchDurationSeconds) {
        this.elapsedSeconds = this.matchDurationSeconds;
        this.state = 'gameover';
        matchFinished = true;
      }
    }

    return { kickoffReady, matchFinished };
  }

  public switchToClosestTeammate(players: PlayerSimData[], ballX: number, ballZ: number): string {
    let bestId = this.controlledPlayerId;
    let bestDistSq = Infinity;

    for (const p of players) {
      if (p.team !== 'home' || p.role === 'GK' || p.id === this.controlledPlayerId) continue;
      const dSq = (p.x - ballX) * (p.x - ballX) + (p.z - ballZ) * (p.z - ballZ);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestId = p.id;
      }
    }

    this.controlledPlayerId = bestId;
    return bestId;
  }

  public getDisplayClock(): { minute: number; second: number } {
    const progress = this.elapsedSeconds / this.matchDurationSeconds;
    const totalMatchMinutes = progress * 90;
    const minute = Math.min(90, Math.floor(totalMatchMinutes));
    const second = Math.floor((totalMatchMinutes - minute) * 60);
    return { minute, second };
  }

  public getStatsSnapshot(): MatchStatsSnapshot {
    const totalPoss = this.homePossessionTicks + this.awayPossessionTicks;
    const homePossPct = Math.round((this.homePossessionTicks / Math.max(1, totalPoss)) * 100);
    return {
      homeScore: this.homeScore,
      awayScore: this.awayScore,
      elapsedSeconds: this.elapsedSeconds,
      matchDurationSeconds: this.matchDurationSeconds,
      userGoals: this.userGoals,
      userAssists: this.userAssists,
      userPassesCompleted: this.userPassesCompleted,
      userPassesAttempted: this.userPassesAttempted,
      userShots: this.userShots,
      userTackles: this.userTackles,
      teamPossessionHome: homePossPct,
      matchRating: calculateMatchRating({
        homeScore: this.homeScore,
        awayScore: this.awayScore,
        userGoals: this.userGoals,
        userAssists: this.userAssists,
        userPassesCompleted: this.userPassesCompleted,
        userPassesAttempted: this.userPassesAttempted,
        userTackles: this.userTackles,
      }),
    };
  }
}
