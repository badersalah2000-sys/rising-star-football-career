import { PITCH_CONFIG, TeamId } from './types';

export interface BallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinZ: number;
  lastTouchTeam: TeamId | null;
  lastTouchPlayerId: string | null;
  previousTouchTeam: TeamId | null;
  previousTouchPlayerId: string | null;
  pickupCooldown: number;
}

export interface BallStepResult {
  scoredBy: TeamId | null;
  hitPost: boolean;
  bouncedGround: boolean;
}

const GRAVITY = -22.0;
const GROUND_BOUNCE = 0.58;
const GROUND_FRICTION = 2.15;
const AIR_DRAG = 0.35;
const NET_DAMPING = 0.32;

export function createInitialBallState(): BallState {
  return {
    x: 0,
    y: PITCH_CONFIG.BALL_RADIUS,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    spinX: 0,
    spinZ: 0,
    lastTouchTeam: null,
    lastTouchPlayerId: null,
    previousTouchTeam: null,
    previousTouchPlayerId: null,
    pickupCooldown: 0,
  };
}

export function resetBallToCenter(ball: BallState): void {
  ball.x = 0;
  ball.y = PITCH_CONFIG.BALL_RADIUS;
  ball.z = 0;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.spinX = 0;
  ball.spinZ = 0;
  ball.pickupCooldown = 0;
}

export function recordBallTouch(ball: BallState, team: TeamId, playerId: string): void {
  if (ball.lastTouchPlayerId !== playerId) {
    ball.previousTouchTeam = ball.lastTouchTeam;
    ball.previousTouchPlayerId = ball.lastTouchPlayerId;
    ball.lastTouchTeam = team;
    ball.lastTouchPlayerId = playerId;
  }
}

export function kickBall(
  ball: BallState,
  dirX: number,
  dirZ: number,
  speed: number,
  loftY: number,
  team: TeamId,
  playerId: string,
): void {
  const len = Math.hypot(dirX, dirZ) || 1;
  const nx = dirX / len;
  const nz = dirZ / len;
  ball.vx = nx * speed;
  ball.vz = nz * speed;
  ball.vy = loftY;
  ball.pickupCooldown = 0.14;
  recordBallTouch(ball, team, playerId);
}

function collideSphereWithVerticalCylinder(
  ball: BallState,
  cx: number,
  cz: number,
  minY: number,
  maxY: number,
  cylinderRadius: number,
): boolean {
  if (ball.y < minY - PITCH_CONFIG.BALL_RADIUS || ball.y > maxY + PITCH_CONFIG.BALL_RADIUS) {
    return false;
  }
  const dx = ball.x - cx;
  const dz = ball.z - cz;
  const distSq = dx * dx + dz * dz;
  const minDist = PITCH_CONFIG.BALL_RADIUS + cylinderRadius;
  if (distSq < minDist * minDist && distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const nz = dz / dist;
    const overlap = minDist - dist;
    ball.x += nx * overlap;
    ball.z += nz * overlap;
    const dot = ball.vx * nx + ball.vz * nz;
    if (dot < 0) {
      const restitution = 0.78;
      ball.vx -= (1 + restitution) * dot * nx;
      ball.vz -= (1 + restitution) * dot * nz;
      return true;
    }
  }
  return false;
}

function collideSphereWithCrossbar(
  ball: BallState,
  cx: number,
  cy: number,
  minZ: number,
  maxZ: number,
  barRadius: number,
): boolean {
  if (ball.z < minZ - PITCH_CONFIG.BALL_RADIUS || ball.z > maxZ + PITCH_CONFIG.BALL_RADIUS) {
    return false;
  }
  const dx = ball.x - cx;
  const dy = ball.y - cy;
  const distSq = dx * dx + dy * dy;
  const minDist = PITCH_CONFIG.BALL_RADIUS + barRadius;
  if (distSq < minDist * minDist && distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const overlap = minDist - dist;
    ball.x += nx * overlap;
    ball.y += ny * overlap;
    const dot = ball.vx * nx + ball.vy * ny;
    if (dot < 0) {
      const restitution = 0.78;
      ball.vx -= (1 + restitution) * dot * nx;
      ball.vy -= (1 + restitution) * dot * ny;
      return true;
    }
  }
  return false;
}

export function stepBallPhysics(
  ball: BallState,
  dt: number,
  allowGoalDetection = true,
): BallStepResult {
  const R = PITCH_CONFIG.BALL_RADIUS;
  const HL = PITCH_CONFIG.HALF_LENGTH;
  const GHW = PITCH_CONFIG.GOAL_HALF_WIDTH;
  const GH = PITCH_CONFIG.GOAL_HEIGHT;
  const GD = PITCH_CONFIG.GOAL_DEPTH;
  const PR = PITCH_CONFIG.POST_RADIUS;

  let hitPost = false;
  let bouncedGround = false;

  if (ball.pickupCooldown > 0) {
    ball.pickupCooldown = Math.max(0, ball.pickupCooldown - dt);
  }

  const prevX = ball.x;
  const prevY = ball.y;
  const prevZ = ball.z;

  // Gravity & air drag
  ball.vy += GRAVITY * dt;
  const airFactor = Math.exp(-AIR_DRAG * dt);
  ball.vx *= airFactor;
  ball.vz *= airFactor;

  // Integrate position
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.z += ball.vz * dt;

  // Ground collision & rolling friction
  if (ball.y <= R) {
    ball.y = R;
    if (ball.vy < -1.1) {
      ball.vy = -ball.vy * GROUND_BOUNCE;
      bouncedGround = true;
    } else {
      ball.vy = 0;
    }

    const rollFactor = Math.exp(-GROUND_FRICTION * dt);
    ball.vx *= rollFactor;
    ball.vz *= rollFactor;

    if (Math.hypot(ball.vx, ball.vz) < 0.04) {
      ball.vx = 0;
      ball.vz = 0;
    }
  }

  // Goalposts & crossbars at both ends
  const goalEnds = [-HL, HL];
  for (const gx of goalEnds) {
    if (collideSphereWithVerticalCylinder(ball, gx, -GHW, 0, GH, PR)) hitPost = true;
    if (collideSphereWithVerticalCylinder(ball, gx, GHW, 0, GH, PR)) hitPost = true;
    if (collideSphereWithCrossbar(ball, gx, GH, -GHW, GHW, PR)) hitPost = true;
  }

  // Goal detection (ball must cross the goal line from the pitch side between posts & below crossbar)
  let scoredBy: TeamId | null = null;
  if (
    allowGoalDetection &&
    Math.abs(ball.z) < GHW - PR * 0.5 &&
    ball.y < GH - PR * 0.5 &&
    Math.abs(prevZ) <= GHW &&
    prevY <= GH
  ) {
    if (prevX <= HL + R * 0.35 && ball.x > HL + R * 0.35) {
      scoredBy = 'home';
    } else if (prevX >= -(HL + R * 0.35) && ball.x < -(HL + R * 0.35)) {
      scoredBy = 'away';
    }
  }

  // Goal net containment & outer net collisions for both goal cages
  const backLimit = HL + GD;
  if (Math.abs(ball.x) > HL + R * 0.25 && Math.abs(ball.x) < backLimit + R && Math.abs(ball.z) <= GHW + R && ball.y <= GH + R) {
    const isHomeSide = ball.x < 0;
    const hitBackFromOutside = isHomeSide ? prevX <= -backLimit : prevX >= backLimit;

    if (hitBackFromOutside) {
      if (isHomeSide && ball.x > -(backLimit + R)) {
        ball.x = -(backLimit + R);
        ball.vx = -Math.abs(ball.vx) * NET_DAMPING;
      } else if (!isHomeSide && ball.x < backLimit + R) {
        ball.x = backLimit + R;
        ball.vx = Math.abs(ball.vx) * NET_DAMPING;
      }
    } else if (prevY >= GH) {
      // Ball landed on top of the goal net from above
      if (ball.y < GH + R) {
        ball.y = GH + R;
        ball.vy = Math.abs(ball.vy) * NET_DAMPING;
      }
    } else if (Math.abs(prevZ) >= GHW) {
      // Ball hit the outside of the side net
      if (Math.abs(ball.z) < GHW + R) {
        const sideSign = Math.sign(prevZ) || Math.sign(ball.z) || 1;
        ball.z = sideSign * (GHW + R);
        ball.vz = sideSign * Math.abs(ball.vz) * NET_DAMPING;
      }
    } else {
      // Ball is inside the goal cage: contain against back, side, and top inner net faces
      if (ball.x > backLimit - R) {
        ball.x = backLimit - R;
        ball.vx = -Math.abs(ball.vx) * NET_DAMPING;
      } else if (ball.x < -(backLimit - R)) {
        ball.x = -(backLimit - R);
        ball.vx = Math.abs(ball.vx) * NET_DAMPING;
      }
      if (Math.abs(ball.z) > GHW - R) {
        const sideSign = Math.sign(ball.z) || 1;
        ball.z = sideSign * (GHW - R);
        ball.vz = -sideSign * Math.abs(ball.vz) * NET_DAMPING;
      }
      if (ball.y > GH - R) {
        ball.y = GH - R;
        ball.vy = -Math.abs(ball.vy) * NET_DAMPING;
      }
    }
  }

  // Perimeter ad-board containment for continuous fast-paced 5v5 action
  const maxX = PITCH_CONFIG.BOARD_HALF_LENGTH - R;
  const maxZ = PITCH_CONFIG.BOARD_HALF_WIDTH - R;
  if (ball.x > maxX) {
    ball.x = maxX;
    ball.vx = -Math.abs(ball.vx) * 0.65;
  } else if (ball.x < -maxX) {
    ball.x = -maxX;
    ball.vx = Math.abs(ball.vx) * 0.65;
  }
  if (ball.z > maxZ) {
    ball.z = maxZ;
    ball.vz = -Math.abs(ball.vz) * 0.65;
  } else if (ball.z < -maxZ) {
    ball.z = -maxZ;
    ball.vz = Math.abs(ball.vz) * 0.65;
  }

  return { scoredBy, hitPost, bouncedGround };
}
