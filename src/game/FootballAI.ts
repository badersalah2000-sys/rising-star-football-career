import { BallState, kickBall } from './BallPhysics';
import { PlayerSimData } from './MatchManager';
import { selectPassTarget, stepPlayerMovement } from './PlayerController';
import { PITCH_CONFIG, TeamId } from './types';

export interface AIStepResult {
  kicked: boolean;
  kickPower: number;
  tackleByUser: boolean;
}

export function stepFootballAI(
  players: PlayerSimData[],
  ball: BallState,
  controlledPlayerId: string,
  dt: number,
): AIStepResult {
  let kicked = false;
  let kickPower = 0;
  let tackleByUser = false;

  // Identify closest non-GK outfield presser per team
  let homePresserId = '';
  let homeBestDist = Infinity;
  let awayPresserId = '';
  let awayBestDist = Infinity;

  for (const p of players) {
    if (p.role === 'GK' || p.id === controlledPlayerId) continue;
    const dSq = (p.x - ball.x) * (p.x - ball.x) + (p.z - ball.z) * (p.z - ball.z);
    if (p.team === 'home' && dSq < homeBestDist) {
      homeBestDist = dSq;
      homePresserId = p.id;
    } else if (p.team === 'away' && dSq < awayBestDist) {
      awayBestDist = dSq;
      awayPresserId = p.id;
    }
  }

  const teamHasBall: TeamId | null = ball.lastTouchTeam;

  for (const p of players) {
    if (p.id === controlledPlayerId) continue;

    const attackDir = p.team === 'home' ? 1 : -1;
    const ownGoalX = -attackDir * PITCH_CONFIG.HALF_LENGTH;
    const oppGoalX = attackDir * PITCH_CONFIG.HALF_LENGTH;
    const distToBall = Math.hypot(ball.x - p.x, ball.z - p.z);

    if (p.role === 'GK') {
      // Goalkeeper positioning & shot reaction
      const gkHomeX = ownGoalX + attackDir * 2.2;
      const clampZ = Math.max(-PITCH_CONFIG.GOAL_HALF_WIDTH + 0.35, Math.min(PITCH_CONFIG.GOAL_HALF_WIDTH - 0.35, ball.z * 0.65));

      const ballInBox =
        Math.abs(ball.x - ownGoalX) < PITCH_CONFIG.PENALTY_AREA_LENGTH &&
        Math.abs(ball.z) < PITCH_CONFIG.PENALTY_AREA_WIDTH * 0.55;

      const ballComingFastTowardGoal =
        (p.team === 'home' && ball.vx < -5.5 && ball.x < -8) ||
        (p.team === 'away' && ball.vx > 5.5 && ball.x > 8);

      let targetX = gkHomeX;
      let targetZ = clampZ;
      let sprint = false;

      if (ballInBox && (distToBall < 6.5 || ballComingFastTowardGoal)) {
        // Rush out or dive laterally toward ball trajectory
        targetX = Math.max(-PITCH_CONFIG.HALF_LENGTH + 0.6, Math.min(PITCH_CONFIG.HALF_LENGTH - 0.6, ball.x));
        targetZ = Math.max(-PITCH_CONFIG.GOAL_HALF_WIDTH - 1.2, Math.min(PITCH_CONFIG.GOAL_HALF_WIDTH + 1.2, ball.z));
        sprint = true;
      }

      const dx = targetX - p.x;
      const dz = targetZ - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.25) {
        stepPlayerMovement(p, dx / d, dz / d, sprint, dt);
      } else {
        stepPlayerMovement(p, 0, 0, false, dt);
        // Face ball
        p.facing = Math.atan2(ball.x - p.x, ball.z - p.z);
      }

      // GK save & clear/pass
      if (distToBall < 1.35 && ball.y < 2.2 && (ball.pickupCooldown <= 0 || ball.lastTouchTeam !== p.team)) {
        const teammate = selectPassTarget(p, players, attackDir, 0);
        if (teammate) {
          const pdx = teammate.x - ball.x;
          const pdz = teammate.z - ball.z;
          const pdist = Math.hypot(pdx, pdz) || 1;
          kickBall(ball, pdx / pdist, pdz / pdist, Math.min(18, 10 + pdist * 0.4), 1.4, p.team, p.id);
        } else {
          kickBall(ball, attackDir, (Math.random() - 0.5) * 0.6, 17, 2.2, p.team, p.id);
        }
        p.kickTimer = 0.25;
        kicked = true;
        kickPower = 0.7;
      }
      continue;
    }

    // Outfield AI behavior
    const isPresser = (p.team === 'home' && p.id === homePresserId) || (p.team === 'away' && p.id === awayPresserId);
    const ballShiftX = ball.x * 0.42;
    const attackBiasX = teamHasBall === p.team ? attackDir * 5.2 : -attackDir * 3.0;

    let targetX = p.homeX + ballShiftX + attackBiasX;
    let targetZ = p.homeZ + ball.z * 0.25;
    let sprint = false;

    // Clamp tactical targets cleanly inside pitch
    targetX = Math.max(-PITCH_CONFIG.HALF_LENGTH + 3.5, Math.min(PITCH_CONFIG.HALF_LENGTH - 3.5, targetX));
    targetZ = Math.max(-PITCH_CONFIG.HALF_WIDTH + 2.0, Math.min(PITCH_CONFIG.HALF_WIDTH - 2.0, targetZ));

    if (isPresser) {
      // Chase ball or intercept ahead of ball
      targetX = ball.x + ball.vx * 0.18;
      targetZ = ball.z + ball.vz * 0.18;
      sprint = distToBall > 4.0;
    } else if (teamHasBall === p.team && p.role === 'ST') {
      // Make supporting attacking runs
      targetX = Math.max(-PITCH_CONFIG.HALF_LENGTH + 4, Math.min(PITCH_CONFIG.HALF_LENGTH - 4, ball.x + attackDir * 9.5));
    }

    const dx = targetX - p.x;
    const dz = targetZ - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.35) {
      stepPlayerMovement(p, dx / d, dz / d, sprint, dt);
    } else {
      stepPlayerMovement(p, 0, 0, false, dt);
    }

    // AI ball actions when in kick range
    if (distToBall < 1.25 && ball.y < 1.4 && (ball.pickupCooldown <= 0 || ball.lastTouchPlayerId !== p.id)) {
      const distToOppGoal = Math.hypot(oppGoalX - p.x, -p.z);

      // Check opponent pressure nearby
      let nearestOppDist = Infinity;
      for (const other of players) {
        if (other.team !== p.team) {
          const od = Math.hypot(other.x - p.x, other.z - p.z);
          if (od < nearestOppDist) nearestOppDist = od;
        }
      }

      if (distToOppGoal < 19.5 && (p.role === 'ST' || p.role === 'LW' || p.role === 'RW' || nearestOppDist > 3.2)) {
        // Attempt shot on goal!
        const aimZ = (Math.random() - 0.5) * (PITCH_CONFIG.GOAL_WIDTH * 0.72);
        const sdx = oppGoalX - ball.x;
        const sdz = aimZ - ball.z;
        const sdist = Math.hypot(sdx, sdz) || 1;
        kickBall(ball, sdx / sdist, sdz / sdist, 19.5 + Math.random() * 4.5, 2.2 + Math.random() * 1.8, p.team, p.id);
        p.kickTimer = 0.28;
        p.facing = Math.atan2(sdx, sdz);
        kicked = true;
        kickPower = 0.85;
      } else if (nearestOppDist < 3.4 || (p.team === 'home' && Math.random() < 0.08)) {
        // Pass to open teammate (including human player if open!)
        const mate = selectPassTarget(p, players, attackDir, (Math.random() - 0.5) * 0.5);
        if (mate) {
          const pdx = mate.x + mate.vx * 0.25 - ball.x;
          const pdz = mate.z + mate.vz * 0.25 - ball.z;
          const pdist = Math.hypot(pdx, pdz) || 1;
          kickBall(ball, pdx / pdist, pdz / pdist, Math.min(16.5, 9.5 + pdist * 0.42), 0.7, p.team, p.id);
          p.kickTimer = 0.22;
          p.facing = Math.atan2(pdx, pdz);
          kicked = true;
          kickPower = 0.5;
        }
      }
    }
  }

  // Soft player-to-player separation so players don't stack inside each other
  const minSep = PITCH_CONFIG.PLAYER_RADIUS * 1.9;
  const minSepSq = minSep * minSep;
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minSepSq && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const push = (minSep - d) * 0.5;
        const nx = dx / d;
        const nz = dz / d;
        a.x -= nx * push;
        a.z -= nz * push;
        b.x += nx * push;
        b.z += nz * push;

        if (
          a.team !== b.team &&
          (a.id === controlledPlayerId || b.id === controlledPlayerId) &&
          Math.hypot(ball.x - a.x, ball.z - a.z) < 2.2
        ) {
          const user = a.id === controlledPlayerId ? a : b;
          if (user.tackleCooldown <= 0 && ball.lastTouchTeam === 'away') {
            user.tackleCooldown = 2.0;
            tackleByUser = true;
          }
        }
      }
    }
  }

  return { kicked, kickPower, tackleByUser };
}
