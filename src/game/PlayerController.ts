import { BallState, kickBall, recordBallTouch } from './BallPhysics';
import { PlayerSimData } from './MatchManager';
import { InputState, PITCH_CONFIG, PlayerAttributes } from './types';

export function selectPassTarget(
  passer: PlayerSimData,
  players: PlayerSimData[],
  aimX: number,
  aimZ: number,
): PlayerSimData | null {
  const aimLen = Math.hypot(aimX, aimZ);
  const dirX = aimLen > 0.15 ? aimX / aimLen : Math.sin(passer.facing);
  const dirZ = aimLen > 0.15 ? aimZ / aimLen : Math.cos(passer.facing);

  let bestTarget: PlayerSimData | null = null;
  let bestScore = -Infinity;

  for (const candidate of players) {
    if (candidate.team !== passer.team || candidate.id === passer.id) continue;
    const dx = candidate.x - passer.x;
    const dz = candidate.z - passer.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2 || dist > 46) continue;

    const dot = (dx / dist) * dirX + (dz / dist) * dirZ;
    // Favor teammates aligned with input direction and reasonable distance
    const distBonus = 1 - Math.min(1, dist / 40) * 0.45;
    const gkPenalty = candidate.role === 'GK' ? -0.35 : 0;
    const score = dot * 1.6 + distBonus + gkPenalty;

    if (score > bestScore) {
      bestScore = score;
      bestTarget = candidate;
    }
  }

  return bestTarget;
}

export function stepPlayerMovement(
  player: PlayerSimData,
  moveX: number,
  moveZ: number,
  sprint: boolean,
  dt: number,
  attrs?: PlayerAttributes,
): void {
  const paceFactor = attrs ? 0.9 + (attrs.pace - 70) * 0.005 : 1.0;
  const staminaFactor = attrs ? 0.9 + (attrs.stamina - 70) * 0.005 : 1.0;

  const inputLen = Math.hypot(moveX, moveZ);
  const normX = inputLen > 1 ? moveX / inputLen : moveX;
  const normZ = inputLen > 1 ? moveZ / inputLen : moveZ;
  const isMoving = inputLen > 0.08;

  const canSprint = sprint && isMoving && player.stamina > 4;
  if (canSprint) {
    player.stamina = Math.max(0, player.stamina - (22 / staminaFactor) * dt);
  } else {
    player.stamina = Math.min(100, player.stamina + (isMoving ? 10 : 20) * staminaFactor * dt);
  }

  const baseSpeed = 7.4 * paceFactor;
  const sprintMultiplier = canSprint ? 1.38 : 1.0;
  const maxSpeed = baseSpeed * sprintMultiplier;

  const targetVx = normX * maxSpeed;
  const targetVz = normZ * maxSpeed;

  const accelRate = isMoving ? 14.0 : 10.5;
  const blend = 1 - Math.exp(-accelRate * dt);
  player.vx += (targetVx - player.vx) * blend;
  player.vz += (targetVz - player.vz) * blend;

  player.x += player.vx * dt;
  player.z += player.vz * dt;

  // Keep player inside stadium perimeter boards
  const maxX = PITCH_CONFIG.BOARD_HALF_LENGTH - 0.65;
  const maxZ = PITCH_CONFIG.BOARD_HALF_WIDTH - 0.65;
  player.x = Math.max(-maxX, Math.min(maxX, player.x));
  player.z = Math.max(-maxZ, Math.min(maxZ, player.z));

  const speed = Math.hypot(player.vx, player.vz);
  if (speed > 0.35) {
    const targetFacing = Math.atan2(player.vx, player.vz);
    let diff = targetFacing - player.facing;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    player.facing += diff * (1 - Math.exp(-13 * dt));
    player.gaitPhase += speed * dt * 2.15;
  } else {
    // Damp gait back smoothly
    player.gaitPhase = player.gaitPhase % (Math.PI * 2);
  }

  if (player.kickTimer > 0) {
    player.kickTimer = Math.max(0, player.kickTimer - dt);
  }
  if (player.tackleCooldown > 0) {
    player.tackleCooldown = Math.max(0, player.tackleCooldown - dt);
  }
}

export function applyDribbleAndCollision(
  player: PlayerSimData,
  ball: BallState,
  isControlled: boolean,
  dribblingAttr = 75,
): boolean {
  if (ball.y > 1.35) return false;

  const dx = ball.x - player.x;
  const dz = ball.z - player.z;
  const distSq = dx * dx + dz * dz;
  const controlRadius = PITCH_CONFIG.PLAYER_RADIUS + PITCH_CONFIG.BALL_RADIUS + (isControlled ? 0.24 : 0.14);

  if (distSq > controlRadius * controlRadius) return false;

  if (ball.pickupCooldown > 0 && ball.lastTouchPlayerId === player.id) {
    return false;
  }

  const dist = Math.sqrt(distSq) || 0.001;
  const nx = dx / dist;
  const nz = dz / dist;

  // Player body collision / dribble push
  const playerSpeed = Math.hypot(player.vx, player.vz);
  const faceX = Math.sin(player.facing);
  const faceZ = Math.cos(player.facing);

  recordBallTouch(ball, player.team, player.id);

  if (playerSpeed > 0.5) {
    // Dribble smoothly ahead of player's feet
    const touchSoftness = 0.85 + (dribblingAttr - 70) * 0.006;
    const leadDist = PITCH_CONFIG.PLAYER_RADIUS + PITCH_CONFIG.BALL_RADIUS + 0.12;
    const targetX = player.x + faceX * leadDist;
    const targetZ = player.z + faceZ * leadDist;

    ball.x += (targetX - ball.x) * Math.min(0.45, 0.32 * touchSoftness);
    ball.z += (targetZ - ball.z) * Math.min(0.45, 0.32 * touchSoftness);
    ball.vx = player.vx * 1.12 + nx * 0.6;
    ball.vz = player.vz * 1.12 + nz * 0.6;
  } else {
    // Gentle separation if standing still
    const overlap = controlRadius - dist;
    if (overlap > 0) {
      ball.x += nx * overlap * 0.6;
      ball.z += nz * overlap * 0.6;
    }
    ball.vx += nx * 1.2;
    ball.vz += nz * 1.2;
  }

  return true;
}

export class PlayerController {
  private keys = new Set<string>();
  private passQueued = false;
  private throughPassQueued = false;
  private switchQueued = false;
  private shootHeld = false;
  private shootCharge = 0;
  private shootReleased = false;
  private shootReleaseCharge = 0;

  // Mobile / virtual touch controls
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchSprint = false;

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onBlurBound: () => void;
  private prevGamepadButtons: boolean[] = [];

  constructor() {
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onBlurBound = this.clearAllInputs.bind(this);

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKeyDownBound);
      window.addEventListener('keyup', this.onKeyUpBound);
      window.addEventListener('blur', this.onBlurBound);
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const code = e.code;
    if (code === 'Tab') {
      e.preventDefault();
      if (!e.repeat) this.switchQueued = true;
      return;
    }
    if (code === 'KeyJ' && !e.repeat) {
      this.passQueued = true;
    }
    if (code === 'KeyL' && !e.repeat) {
      this.throughPassQueued = true;
    }
    if (code === 'KeyK' && !e.repeat) {
      this.shootHeld = true;
    }
    this.keys.add(code);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    const code = e.code;
    this.keys.delete(code);
    if (code === 'KeyK' && this.shootHeld) {
      this.shootHeld = false;
      this.shootReleased = true;
      this.shootReleaseCharge = Math.max(0.28, this.shootCharge);
      this.shootCharge = 0;
    }
  }

  public clearAllInputs(): void {
    this.keys.clear();
    this.passQueued = false;
    this.throughPassQueued = false;
    this.switchQueued = false;
    this.shootHeld = false;
    this.shootCharge = 0;
    this.shootReleased = false;
    this.shootReleaseCharge = 0;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchSprint = false;
  }

  public setTouchJoystick(moveX: number, moveZ: number): void {
    this.touchMoveX = Math.max(-1, Math.min(1, moveX));
    this.touchMoveZ = Math.max(-1, Math.min(1, moveZ));
  }

  public setTouchSprint(sprint: boolean): void {
    this.touchSprint = sprint;
  }

  public triggerTouchAction(action: 'pass' | 'shoot' | 'through' | 'switch'): void {
    if (action === 'pass') this.passQueued = true;
    else if (action === 'through') this.throughPassQueued = true;
    else if (action === 'switch') this.switchQueued = true;
    else if (action === 'shoot') {
      this.shootReleased = true;
      this.shootReleaseCharge = 0.72;
    }
  }

  public getShotCharge(): number {
    return this.shootCharge;
  }

  public isChargingShot(): boolean {
    return this.shootHeld;
  }

  private pollGamepad(state: InputState): void {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const gp = pads?.[0];
    if (!gp) return;

    const deadzone = 0.18;
    const ax0 = Math.abs(gp.axes[0] || 0) > deadzone ? gp.axes[0] : 0;
    const ax1 = Math.abs(gp.axes[1] || 0) > deadzone ? gp.axes[1] : 0;
    if (ax0 !== 0 || ax1 !== 0) {
      // Map screen-up (-1) to +X attacking direction, screen-right (+1) to +Z
      state.moveX += -ax1;
      state.moveZ += ax0;
    }

    const btnPressed = (idx: number) => Boolean(gp.buttons[idx]?.pressed);
    const wasPressed = (idx: number) => Boolean(this.prevGamepadButtons[idx]);

    // Standard mapping: 0=A (Pass), 2=X (Shoot), 3=Y (Through), 4/5=LB/RB (Switch), 7=RT (Sprint)
    if (btnPressed(0) && !wasPressed(0)) state.passPressed = true;
    if (btnPressed(3) && !wasPressed(3)) state.throughPassPressed = true;
    if ((btnPressed(4) || btnPressed(5)) && !(wasPressed(4) || wasPressed(5))) {
      state.switchPressed = true;
    }
    if (btnPressed(2)) {
      this.shootHeld = true;
    } else if (wasPressed(2) && !btnPressed(2) && this.shootHeld) {
      this.shootHeld = false;
      state.shootReleased = true;
      state.shootReleaseCharge = Math.max(0.3, this.shootCharge);
      this.shootCharge = 0;
    }
    if (btnPressed(7) || btnPressed(6)) {
      state.sprint = true;
    }

    this.prevGamepadButtons = gp.buttons.map((b) => b.pressed);
  }

  public consumeFrameInput(dt: number): InputState {
    // Camera looks roughly from -X / +Z toward +X (attacking right/up-field):
    // Let's map W (Up on screen) -> +X (toward away goal!)
    // S (Down on screen) -> -X (toward home goal!)
    // A (Left on screen) -> -Z (left wing!)
    // D (Right on screen) -> +Z (right wing!)
    // Wait: let's verify camera orientation!
    // If camera is behind player at (player.x - 10, height, player.z * 0.6) looking toward +X:
    // Screen UP = +X, Screen DOWN = -X, Screen LEFT = -Z, Screen RIGHT = +Z!
    // Let's double check right-handed cross product:
    // Forward = (+1, 0, 0), Up = (0, 1, 0) => Right = Forward x Up = (1,0,0) x (0,1,0) = (0, 0, +1) = +Z!
    // YES! So W = +X, S = -X, D = +Z, A = -Z matches third-person chase camera looking toward +X!
    let moveX = 0;
    let moveZ = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveX += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveZ += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveZ -= 1;

    moveX += -this.touchMoveZ; // touch joystick up (-Y) -> +X
    moveZ += this.touchMoveX;  // touch joystick right (+X) -> +Z

    if (this.shootHeld) {
      this.shootCharge = Math.min(1, this.shootCharge + dt * 1.45);
      if (this.shootCharge >= 1) {
        // Auto-fire at max charge so holding K never feels stuck
        this.shootHeld = false;
        this.shootReleased = true;
        this.shootReleaseCharge = 1.0;
        this.shootCharge = 0;
      }
    }

    const state: InputState = {
      moveX: Math.max(-1, Math.min(1, moveX)),
      moveZ: Math.max(-1, Math.min(1, moveZ)),
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchSprint,
      passPressed: this.passQueued,
      throughPassPressed: this.throughPassQueued,
      shootHeld: this.shootHeld,
      shootReleased: this.shootReleased,
      shootReleaseCharge: this.shootReleaseCharge,
      switchPressed: this.switchQueued,
    };

    this.pollGamepad(state);

    this.passQueued = false;
    this.throughPassQueued = false;
    this.switchQueued = false;
    this.shootReleased = false;
    this.shootReleaseCharge = 0;

    return state;
  }

  public executeUserBallAction(
    user: PlayerSimData,
    players: PlayerSimData[],
    ball: BallState,
    input: InputState,
    attrs: PlayerAttributes,
  ): { kicked: 'pass' | 'through' | 'shoot' | null; power: number } {
    const distToBall = Math.hypot(ball.x - user.x, ball.z - user.z);
    const kickReach = 1.85;
    if (distToBall > kickReach || ball.y > 1.8) {
      return { kicked: null, power: 0 };
    }

    const aimX = Math.abs(input.moveX) > 0.1 ? input.moveX : Math.sin(user.facing);
    const aimZ = Math.abs(input.moveZ) > 0.1 ? input.moveZ : Math.cos(user.facing);

    if (input.shootReleased) {
      // Aim toward opponent goal (+X, z=0) blended with user directional input for sharp corners!
      const goalX = PITCH_CONFIG.HALF_LENGTH;
      const toGoalX = goalX - ball.x;
      const toGoalZ = (input.moveZ * 2.35) - ball.z;
      const len = Math.hypot(toGoalX, toGoalZ) || 1;
      const shotSkill = 0.92 + (attrs.shooting - 70) * 0.005;
      const power = input.shootReleaseCharge;
      const speed = (14.5 + power * 13.5) * shotSkill;
      const loft = 1.8 + power * 4.4;

      kickBall(ball, toGoalX / len, toGoalZ / len, speed, loft, user.team, user.id);
      user.kickTimer = 0.28;
      user.facing = Math.atan2(toGoalX, toGoalZ);
      return { kicked: 'shoot', power };
    }

    if (input.passPressed || input.throughPassPressed) {
      const isThrough = input.throughPassPressed;
      const target = selectPassTarget(user, players, aimX, aimZ);
      const passSkill = 0.92 + (attrs.passing - 70) * 0.005;

      if (target) {
        // Lead target slightly (more for through pass!)
        const leadTime = isThrough ? 0.55 : 0.18;
        const leadBonusX = isThrough ? 4.2 : 0;
        const tx = target.x + target.vx * leadTime + leadBonusX;
        const tz = target.z + target.vz * leadTime;
        const dx = tx - ball.x;
        const dz = tz - ball.z;
        const dist = Math.hypot(dx, dz) || 1;
        const baseSpeed = isThrough
          ? Math.min(20.5, 11.5 + dist * 0.48)
          : Math.min(18.0, 9.5 + dist * 0.45);

        kickBall(
          ball,
          dx / dist,
          dz / dist,
          baseSpeed * passSkill,
          isThrough ? 1.4 : 0.65,
          user.team,
          user.id,
        );
        user.kickTimer = 0.22;
        user.facing = Math.atan2(dx, dz);
        return { kicked: isThrough ? 'through' : 'pass', power: 0.6 };
      } else {
        // Fallback directional kick
        kickBall(ball, aimX, aimZ, 13.5 * passSkill, 0.8, user.team, user.id);
        user.kickTimer = 0.22;
        return { kicked: isThrough ? 'through' : 'pass', power: 0.5 };
      }
    }

    return { kicked: null, power: 0 };
  }

  public dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeyDownBound);
      window.removeEventListener('keyup', this.onKeyUpBound);
      window.removeEventListener('blur', this.onBlurBound);
    }
  }
}
