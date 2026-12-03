import * as THREE from 'three';

const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();

export class CameraController {
  private currentLook = new THREE.Vector3(0, 0.8, 0);
  private trauma = 0;
  private titleAngle = 0.35;

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  public resetToMatchView(camera: THREE.PerspectiveCamera, targetX: number, targetZ: number): void {
    camera.position.set(targetX - 13.5, 9.2, targetZ * 0.55 + 4.5);
    this.currentLook.set(targetX + 5.5, 0.8, targetZ * 0.65);
    camera.lookAt(this.currentLook);
    camera.fov = 50;
    camera.updateProjectionMatrix();
    this.trauma = 0;
  }

  public updateTitleOrbit(camera: THREE.PerspectiveCamera, dt: number): void {
    this.titleAngle += dt * 0.14;
    const radius = 36;
    const camX = Math.cos(this.titleAngle) * radius;
    const camZ = Math.sin(this.titleAngle) * (radius * 0.72);
    const camY = 14.5 + Math.sin(this.titleAngle * 1.5) * 1.8;

    camera.position.set(camX, camY, camZ);
    this.currentLook.set(0, 1.2, 0);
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
  ): void {
    // Blend anchor between controlled player and ball so player always sees both action & passing lanes
    const focusX = playerX * 0.62 + ballX * 0.38;
    const focusZ = playerZ * 0.62 + ballZ * 0.38;

    // Broadcast-style third-person chase angle looking up-field (+X)
    _desiredPos.set(
      Math.max(-36, Math.min(20, focusX - 13.5)),
      9.2,
      Math.max(-18, Math.min(18, focusZ * 0.68 + 4.2)),
    );

    _desiredLook.set(
      Math.max(-24, Math.min(28, focusX + 6.2)),
      0.85,
      Math.max(-14, Math.min(14, focusZ * 0.75)),
    );

    const posAlpha = 1 - Math.exp(-5.8 * dt);
    const lookAlpha = 1 - Math.exp(-8.5 * dt);

    camera.position.lerp(_desiredPos, posAlpha);
    this.currentLook.lerp(_desiredLook, lookAlpha);

    // Subtle sprint FOV kick
    const targetFov = isSprinting ? 53.5 : 50.0;
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6.0 * dt));
      camera.updateProjectionMatrix();
    }

    // Decaying trauma shake on goals / post clangs
    if (this.trauma > 0.001) {
      this.trauma = Math.max(0, this.trauma - dt * 1.8);
      const shake = this.trauma * this.trauma * 0.45;
      camera.position.x += (Math.random() * 2 - 1) * shake;
      camera.position.y += (Math.random() * 2 - 1) * shake * 0.7;
    }

    camera.lookAt(this.currentLook);
  }
}
