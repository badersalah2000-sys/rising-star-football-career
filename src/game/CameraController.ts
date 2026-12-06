import * as THREE from 'three';

const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();

export class CameraController {
  private currentLook = new THREE.Vector3(0, 0.85, 0);
  private trauma = 0;
  private titleAngle = 0.42;

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  public resetToMatchView(camera: THREE.PerspectiveCamera, targetX: number, targetZ: number): void {
    camera.position.set(targetX - 13.8, 9.4, targetZ * 0.56 + 4.4);
    this.currentLook.set(targetX + 5.8, 0.85, targetZ * 0.65);
    camera.lookAt(this.currentLook);
    camera.fov = 48;
    camera.updateProjectionMatrix();
    this.trauma = 0;
  }

  public updateTitleOrbit(camera: THREE.PerspectiveCamera, dt: number): void {
    this.titleAngle += dt * 0.13;
    const radiusX = 33;
    const radiusZ = 22;
    const camX = Math.cos(this.titleAngle) * radiusX;
    const camZ = Math.sin(this.titleAngle) * radiusZ;
    const camY = 23.5 + Math.sin(this.titleAngle * 1.4) * 1.5;

    camera.position.set(camX, camY, camZ);
    this.currentLook.set(0, 1.5, 0);
    camera.lookAt(this.currentLook);
  }

  public updateFollow(
    camera: THREE.PerspectiveCamera,
    playerX: number,
    playerZ: number,
    ballX: number,
    ballZ: number,
    isSprinting: boolean,
    dt: number,
    ballVx = 0,
    ballVz = 0,
    isGoalCelebration = false,
    goalX = 0,
  ): void {
    if (isGoalCelebration) {
      // Dramatic broadcast celebration close-up framing the goalmouth & celebrating squad
      const sideSign = goalX >= 0 ? 1 : -1;
      const targetFocusX = goalX - sideSign * 4.5;
      _desiredPos.set(
        targetFocusX - sideSign * 9.5,
        5.8,
        Math.max(-10, Math.min(10, ballZ * 0.5 + 8.5)),
      );
      _desiredLook.set(targetFocusX + sideSign * 1.8, 1.25, ballZ * 0.45);

      const posAlpha = 1 - Math.exp(-3.4 * dt);
      const lookAlpha = 1 - Math.exp(-4.6 * dt);
      camera.position.lerp(_desiredPos, posAlpha);
      this.currentLook.lerp(_desiredLook, lookAlpha);

      const celebFov = 42;
      if (Math.abs(camera.fov - celebFov) > 0.05) {
        camera.fov += (celebFov - camera.fov) * (1 - Math.exp(-4.2 * dt));
        camera.updateProjectionMatrix();
      }
    } else {
      // Broadcast-style anchor blending controlled player, ball, and gentle ball velocity lead-ahead
      const leadX = Math.max(-3.6, Math.min(3.6, ballVx * 0.16));
      const leadZ = Math.max(-2.4, Math.min(2.4, ballVz * 0.16));

      const focusX = playerX * 0.56 + (ballX + leadX) * 0.44;
      const focusZ = playerZ * 0.58 + (ballZ + leadZ) * 0.42;

      // Dynamic pull-back when player and ball are far apart (e.g., long cross or through-ball)
      const separation = Math.hypot(ballX - playerX, ballZ - playerZ);
      const widePull = Math.min(3.2, Math.max(0, (separation - 6) * 0.2));

      // Subtle attacking-third cinematic tightening when pressing near opponent goal (+X)
      const attackingFactor = Math.max(0, Math.min(1, (focusX - 8) / 14));
      const camBack = 14.0 + widePull - attackingFactor * 1.1;
      const camHeight = 9.5 + widePull * 0.52 - attackingFactor * 0.65;

      _desiredPos.set(
        Math.max(-33.4, Math.min(20, focusX - camBack)),
        camHeight,
        Math.max(-19, Math.min(19, focusZ * 0.68 + 4.3 + widePull * 0.35)),
      );

      _desiredLook.set(
        Math.max(-24, Math.min(29, focusX + 6.4)),
        0.85,
        Math.max(-14, Math.min(14, focusZ * 0.74)),
      );

      const posAlpha = 1 - Math.exp(-6.2 * dt);
      const lookAlpha = 1 - Math.exp(-8.8 * dt);

      camera.position.lerp(_desiredPos, posAlpha);
      this.currentLook.lerp(_desiredLook, lookAlpha);

      // Subtle broadcast FOV response on sprint & wide passes
      const targetFov = (isSprinting ? 51.5 : 48.0) + widePull * 0.65;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6.0 * dt));
        camera.updateProjectionMatrix();
      }
    }

    // Decaying trauma shake on goals / post clangs
    if (this.trauma > 0.001) {
      this.trauma = Math.max(0, this.trauma - dt * 1.8);
      const shake = this.trauma * this.trauma * 0.42;
      camera.position.x += (Math.random() * 2 - 1) * shake;
      camera.position.y += (Math.random() * 2 - 1) * shake * 0.7;
    }

    camera.lookAt(this.currentLook);
  }
}
