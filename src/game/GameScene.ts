import * as THREE from 'three';
import { FootballAssetManager } from './AssetManager';
import {
  BallState,
  createInitialBallState,
  resetBallToCenter,
  stepBallPhysics,
} from './BallPhysics';
import { CameraController } from './CameraController';
import { stepFootballAI } from './FootballAI';
import { createStadiumScene, StadiumBuildResult } from './FootballPitch';
import {
  createInitialPlayers,
  MatchManager,
  PlayerSimData,
  resetPlayersToKickoff,
} from './MatchManager';
import {
  applyDribbleAndCollision,
  PlayerController,
  stepPlayerMovement,
} from './PlayerController';
import {
  createBallVisual,
  createPlayerRig,
  createSharedOverlayGeometries,
  PlayerMaterialLibrary,
  PlayerVisualRig,
  SharedOverlayGeometries,
  updatePlayerRigVisual,
} from './PlayerModels';
import { SoundEngine } from './SoundEngine';
import {
  CareerProfile,
  GameState,
  HudSnapshot,
  MatchStatsSnapshot,
  PITCH_CONFIG,
  QualityLevel,
  RadarDot,
} from './types';

// Pre-allocated math scratch objects (zero GC in render loop)
const _ballRollAxis = new THREE.Vector3();
const _ballVelVec = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _deltaQuat = new THREE.Quaternion();
const _crowdDummy = new THREE.Object3D();
const _particleDummy = new THREE.Object3D();
const _trailDummy = new THREE.Object3D();
const _dustDummy = new THREE.Object3D();
const _particleColor = new THREE.Color();

function buildStadiumEnvironmentScene(): { scene: THREE.Scene; dispose: () => void } {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x091529);
  const disposables: Array<{ dispose: () => void }> = [];

  const skyGeo = new THREE.SphereGeometry(50, 24, 14);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x0b1a33, side: THREE.BackSide });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));
  disposables.push(skyGeo, skyMat);

  const turfGeo = new THREE.CircleGeometry(36, 24);
  const turfMat = new THREE.MeshBasicMaterial({ color: 0x1a5630 });
  const turf = new THREE.Mesh(turfGeo, turfMat);
  turf.rotation.x = -Math.PI / 2;
  turf.position.y = -4;
  envScene.add(turf);
  disposables.push(turfGeo, turfMat);

  const ringGeo = new THREE.TorusGeometry(28, 0.9, 6, 32);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x2563eb });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 3;
  envScene.add(ring);
  disposables.push(ringGeo, ringMat);

  const floodGeo = new THREE.PlaneGeometry(7, 4);
  const floodMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.8, 3.5, 2.9),
    side: THREE.DoubleSide,
  });
  disposables.push(floodGeo, floodMat);
  for (const [fx, fz] of [
    [-26, -19],
    [26, -19],
    [-26, 19],
    [26, 19],
  ]) {
    const panel = new THREE.Mesh(floodGeo, floodMat);
    panel.position.set(fx, 19, fz);
    panel.lookAt(0, 0, 0);
    envScene.add(panel);
  }

  return {
    scene: envScene,
    dispose: () => {
      for (const item of disposables) item.dispose();
      envScene.clear();
    },
  };
}

interface ConfettiParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface TrailSample {
  active: boolean;
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
}

interface TurfDustParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export interface GameEngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onStateChange: (state: GameState) => void;
  onMatchEnd: (stats: MatchStatsSnapshot) => void;
}

export class GameSceneEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private quality: QualityLevel;

  private stadium: StadiumBuildResult;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget;

  private matchManager = new MatchManager();
  private playerController = new PlayerController();
  private cameraController = new CameraController();
  private soundEngine = new SoundEngine();

  private players: PlayerSimData[] = [];
  private assetManager = new FootballAssetManager();
  private overlayGeos: SharedOverlayGeometries;
  private materialLib = new PlayerMaterialLibrary();
  private playerRigs = new Map<string, PlayerVisualRig>();
  private lastKickKinds = new Map<string, 'pass' | 'through' | 'shoot'>();
  private ball: BallState = createInitialBallState();
  private ballVisual: ReturnType<typeof createBallVisual>;

  // Pooled goal celebration particles
  private particleMesh: THREE.InstancedMesh;
  private particles: ConfettiParticle[] = [];
  private readonly particleCount = 48;

  // Pooled power-shot ball trail
  private trailMesh: THREE.InstancedMesh;
  private trailSamples: TrailSample[] = [];
  private readonly trailCount = 14;
  private trailCursor = 0;
  private trailAccum = 0;

  // Pooled kick / bounce turf dust burst
  private dustMesh: THREE.InstancedMesh;
  private dustParticles: TurfDustParticle[] = [];
  private readonly dustCount = 32;
  private dustCursor = 0;

  private careerProfile: CareerProfile;
  private callbacks: GameEngineCallbacks;

  private frameId = 0;
  private isTimeoutId = false;
  private disposed = false;
  private contextLost = false;
  private lastTimestamp = 0;
  private simTime = 0;
  private hudEmitAccum = 0;
  private lastGoalX: number = PITCH_CONFIG.HALF_LENGTH;
  private resizeObserver: ResizeObserver;
  private onVisibilityBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    initialCareer: CareerProfile,
    initialQuality: QualityLevel,
    callbacks: GameEngineCallbacks,
  ) {
    this.container = container;
    this.careerProfile = initialCareer;
    this.quality = initialQuality;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(width, height);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x071222);
    this.scene.fog = new THREE.FogExp2(0x0c1b33, 0.0052);

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.25, 340);

    // Procedural Night Stadium environment reflections (turf bounce + twilight sky + 4 floodlight emitters)
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const stadiumEnv = buildStadiumEnvironmentScene();
    this.envRT = pmremGenerator.fromScene(stadiumEnv.scene, 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.56;
    stadiumEnv.dispose();
    pmremGenerator.dispose();

    // 4-Light Stadium Broadcast Rig (Key Floodlight + Sky/Turf Hemi + Cyan Rim + Opposite Warm Fill)
    this.hemiLight = new THREE.HemisphereLight(0x7cb2ff, 0x164228, 0.72);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff3de, 2.05);
    this.keyLight.position.set(-22, 34, 18);
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 90;
    const d = 24;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.00045;
    this.keyLight.shadow.normalBias = 0.02;
    this.keyLight.shadow.radius = 2.5;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.78);
    this.rimLight.position.set(26, 18, -22);
    this.scene.add(this.rimLight);

    this.fillLight = new THREE.DirectionalLight(0xfde68a, 0.30);
    this.fillLight.position.set(18, 22, 28);
    this.scene.add(this.fillLight);

    // Build Stadium & Pitch
    this.stadium = createStadiumScene(this.renderer, this.quality);
    this.scene.add(this.stadium.group);

    // Build Ball
    this.ballVisual = createBallVisual(this.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(this.ballVisual.mesh);
    this.scene.add(this.ballVisual.shadow);

    // Build Pooled Confetti Particles
    const partGeo = new THREE.BoxGeometry(0.18, 0.18, 0.04);
    const partMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(partGeo, partMat, this.particleCount);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.visible = false;
    const confettiColors = [0xfacc15, 0x3b82f6, 0xf8fafc, 0x22c55e, 0xef4444];
    for (let i = 0; i < this.particleCount; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
      });
      _particleColor.setHex(confettiColors[i % confettiColors.length]);
      this.particleMesh.setColorAt(i, _particleColor);
      _particleDummy.position.set(0, -10, 0);
      _particleDummy.scale.set(0, 0, 0);
      _particleDummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _particleDummy.matrix);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // Build Pooled Power-Shot Trail
    const trailGeo = new THREE.SphereGeometry(PITCH_CONFIG.BALL_RADIUS * 0.72, 10, 8);
    const trailMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.trailMesh = new THREE.InstancedMesh(trailGeo, trailMat, this.trailCount);
    this.trailMesh.frustumCulled = false;
    this.trailMesh.visible = false;
    for (let i = 0; i < this.trailCount; i++) {
      this.trailSamples.push({ active: false, x: 0, y: -10, z: 0, life: 0, maxLife: 0.22 });
      _trailDummy.position.set(0, -10, 0);
      _trailDummy.scale.set(0, 0, 0);
      _trailDummy.updateMatrix();
      this.trailMesh.setMatrixAt(i, _trailDummy.matrix);
    }
    this.trailMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.trailMesh);

    // Build Pooled Turf Dust Burst
    const dustGeo = new THREE.BoxGeometry(0.055, 0.022, 0.09);
    const dustMat = new THREE.MeshStandardMaterial({
      color: 0x4d7c3f,
      roughness: 0.95,
      metalness: 0.0,
    });
    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, this.dustCount);
    this.dustMesh.frustumCulled = false;
    this.dustMesh.visible = false;
    for (let i = 0; i < this.dustCount; i++) {
      this.dustParticles.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.45,
      });
      _dustDummy.position.set(0, -10, 0);
      _dustDummy.scale.set(0, 0, 0);
      _dustDummy.updateMatrix();
      this.dustMesh.setMatrixAt(i, _dustDummy.matrix);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.dustMesh);

    // Initialize Shared Overlays, Simulation Players, & Async GLB Skeletal Rigs
    this.overlayGeos = createSharedOverlayGeometries();
    this.players = createInitialPlayers(
      this.careerProfile.playerName,
      this.careerProfile.shirtNumber,
    );
    this.rebuildPlayerRigs();
    this.applyQuality(this.quality);

    this.assetManager
      .loadAll()
      .then(() => {
        if (!this.disposed) {
          this.rebuildPlayerRigs();
        }
      })
      .catch((err) => {
        console.error('Failed to load GLTF player assets:', err);
      });

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.onVisibilityBound = () => {
      if (document.hidden) {
        this.playerController.clearAllInputs();
        if (this.frameId !== 0) {
          if (this.isTimeoutId) clearTimeout(this.frameId);
          else cancelAnimationFrame(this.frameId);
          this.frameId = 0;
        }
      } else if (!this.disposed && !this.contextLost) {
        this.lastTimestamp = performance.now();
        if (this.frameId === 0) {
          this.scheduleNextTick();
        }
      }
    };
    document.addEventListener('visibilitychange', this.onVisibilityBound);

    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.playerController.clearAllInputs();
      if (this.frameId !== 0) {
        if (this.isTimeoutId) clearTimeout(this.frameId);
        else cancelAnimationFrame(this.frameId);
        this.frameId = 0;
      }
    };
    this.onContextRestoredBound = () => {
      this.contextLost = false;
      this.lastTimestamp = performance.now();
      if (!this.disposed && !document.hidden && this.frameId === 0) {
        this.scheduleNextTick();
      }
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);

    this.emitHudSnapshot();
    if (import.meta.env.DEV) {
      (window as unknown as { __RISING_STAR_ENGINE__?: GameSceneEngine }).__RISING_STAR_ENGINE__ = this;
    }
    this.lastTimestamp = performance.now();
    if (!document.hidden) {
      this.scheduleNextTick();
    }
  }

  private initPlayers(): void {
    this.players = createInitialPlayers(
      this.careerProfile.playerName,
      this.careerProfile.shirtNumber,
    );
    this.rebuildPlayerRigs();
  }

  private rebuildPlayerRigs(): void {
    for (const rig of this.playerRigs.values()) {
      this.scene.remove(rig.root);
      rig.dispose();
    }
    this.playerRigs.clear();

    for (const p of this.players) {
      const rig = createPlayerRig(p, this.assetManager, this.overlayGeos, this.materialLib);
      this.playerRigs.set(p.id, rig);
      this.scene.add(rig.root);
      updatePlayerRigVisual(rig, p, {
        dt: 0.016,
        timeNow: this.simTime,
        isControlled:
          this.matchManager.state === 'playing' && p.id === this.matchManager.controlledPlayerId,
        isGoalCelebration: this.matchManager.state === 'goal_celebration',
        celebratingTeam: this.matchManager.lastGoalTeam,
        ballX: this.ball.x,
        ballY: this.ball.y,
        ballZ: this.ball.z,
        ballVx: this.ball.vx,
        ballVz: this.ball.vz,
      });
    }
  }

  public updateCareerProfile(profile: CareerProfile): void {
    this.careerProfile = profile;
    const userPlayer = this.players.find((p) => p.id === 'home_ST');
    if (userPlayer) {
      const appearanceChanged =
        userPlayer.name !== profile.playerName || userPlayer.shirtNumber !== profile.shirtNumber;
      userPlayer.name = profile.playerName;
      userPlayer.shirtNumber = profile.shirtNumber;
      if (appearanceChanged) {
        const rig = this.playerRigs.get(userPlayer.id);
        if (rig) {
          rig.updateJerseyAppearance(userPlayer);
        }
      }
      this.emitHudSnapshot();
    }
  }

  public applyQuality(quality: QualityLevel): void {
    this.quality = quality;
    const pr = this.isSoftwareGl
      ? 1
      : quality === 'High'
        ? Math.min(window.devicePixelRatio, 2)
        : quality === 'Medium'
          ? Math.min(window.devicePixelRatio, 1.5)
          : 1;
    this.renderer.setPixelRatio(pr);

    const shadowsOn = !this.isSoftwareGl && quality !== 'Low';
    this.renderer.shadowMap.enabled = shadowsOn;
    this.keyLight.castShadow = shadowsOn;
    const shadowSize = quality === 'High' ? 2048 : 1024;
    if (this.keyLight.shadow.mapSize.width !== shadowSize) {
      this.keyLight.shadow.mapSize.set(shadowSize, shadowSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }

    this.stadium.applyQuality(quality, this.isSoftwareGl);
    if (quality === 'Low') {
      this.trailMesh.visible = false;
      this.dustMesh.visible = false;
    }
  }

  private clearPooledVfx(): void {
    for (const pt of this.particles) pt.active = false;
    this.particleMesh.visible = false;
    for (const ts of this.trailSamples) ts.active = false;
    this.trailMesh.visible = false;
    for (const dp of this.dustParticles) dp.active = false;
    this.dustMesh.visible = false;
  }

  public startMatch(): void {
    if (this.players.length === 0) {
      this.initPlayers();
    } else {
      for (const p of this.players) {
        p.stamina = 100;
        p.gaitPhase = 0;
      }
    }
    this.clearPooledVfx();
    resetPlayersToKickoff(this.players);
    resetBallToCenter(this.ball);
    this.playerController.clearAllInputs();
    this.matchManager.startNewMatch('home_ST');
    const user = this.players.find((p) => p.id === this.matchManager.controlledPlayerId);
    this.cameraController.resetToMatchView(this.camera, user?.x ?? 0, user?.z ?? 0);
    this.updateKeyShadowFrustum(user?.x ?? 0, user?.z ?? 0);
    this.soundEngine.playWhistle('short');
    this.callbacks.onStateChange('playing');
    this.emitHudSnapshot();
  }

  public pauseMatch(): void {
    if (this.matchManager.state === 'playing' || this.matchManager.state === 'goal_celebration') {
      this.matchManager.pause();
      this.playerController.clearAllInputs();
      this.callbacks.onStateChange('paused');
      this.emitHudSnapshot();
    }
  }

  public resumeMatch(): void {
    if (this.matchManager.state === 'paused') {
      this.matchManager.resume();
      this.lastTimestamp = performance.now();
      this.callbacks.onStateChange(this.matchManager.state);
      this.emitHudSnapshot();
    }
  }

  public restartMatch(): void {
    this.startMatch();
  }

  public returnToTitle(): void {
    this.matchManager.state = 'title';
    this.clearPooledVfx();
    resetPlayersToKickoff(this.players);
    resetBallToCenter(this.ball);
    this.playerController.clearAllInputs();
    this.updateKeyShadowFrustum(0, 0);
    this.callbacks.onStateChange('title');
    this.emitHudSnapshot();
  }

  public toggleMute(): boolean {
    return this.soundEngine.toggleMute();
  }

  public setTouchJoystick(mx: number, mz: number): void {
    this.playerController.setTouchJoystick(mx, mz);
  }

  public setTouchSprint(sprint: boolean): void {
    this.playerController.setTouchSprint(sprint);
  }

  public triggerTouchAction(action: 'pass' | 'shoot' | 'through' | 'switch'): void {
    this.playerController.triggerTouchAction(action);
  }

  public getState(): GameState {
    return this.matchManager.state;
  }

  private spawnGoalConfetti(goalX: number): void {
    this.particleMesh.visible = true;
    for (let i = 0; i < this.particleCount; i++) {
      const pt = this.particles[i];
      pt.active = true;
      pt.x = goalX;
      pt.y = 1.6 + Math.random() * 1.2;
      pt.z = (Math.random() - 0.5) * 4.5;
      pt.vx = (Math.random() - 0.5) * 9 - Math.sign(goalX) * 2.5;
      pt.vy = 4.5 + Math.random() * 6.5;
      pt.vz = (Math.random() - 0.5) * 9;
      pt.life = 0;
      pt.maxLife = 1.4 + Math.random() * 0.7;
    }
  }

  private updateParticles(dt: number): void {
    let anyActive = false;
    for (let i = 0; i < this.particleCount; i++) {
      const pt = this.particles[i];
      if (!pt.active) continue;
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        pt.active = false;
        _particleDummy.position.set(0, -10, 0);
        _particleDummy.scale.set(0, 0, 0);
        _particleDummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, _particleDummy.matrix);
        continue;
      }
      anyActive = true;
      pt.vy -= 12 * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.z += pt.vz * dt;
      if (pt.y < 0.05) {
        pt.y = 0.05;
        pt.vy *= -0.3;
      }
      const s = 1 - pt.life / pt.maxLife;
      _particleDummy.position.set(pt.x, pt.y, pt.z);
      _particleDummy.rotation.set(pt.life * 6, pt.life * 4, pt.life * 5);
      _particleDummy.scale.set(s, s, s);
      _particleDummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, _particleDummy.matrix);
    }
    if (anyActive) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
    } else if (this.particleMesh.visible) {
      this.particleMesh.visible = false;
    }
  }

  private spawnTurfDust(x: number, z: number, count: number, power = 0.7): void {
    if (this.quality === 'Low') return;
    this.dustMesh.visible = true;
    const clampedCount = Math.min(count, 10);
    for (let i = 0; i < clampedCount; i++) {
      const dp = this.dustParticles[this.dustCursor];
      this.dustCursor = (this.dustCursor + 1) % this.dustCount;
      const ang = Math.random() * Math.PI * 2;
      const spd = (1.2 + Math.random() * 2.8) * (0.6 + power * 0.6);
      dp.active = true;
      dp.x = x + (Math.random() - 0.5) * 0.25;
      dp.y = 0.08 + Math.random() * 0.1;
      dp.z = z + (Math.random() - 0.5) * 0.25;
      dp.vx = Math.cos(ang) * spd;
      dp.vy = 1.4 + Math.random() * 2.2 * (0.6 + power * 0.5);
      dp.vz = Math.sin(ang) * spd;
      dp.life = 0;
      dp.maxLife = 0.34 + Math.random() * 0.22;
    }
  }

  private updateDustParticles(dt: number): void {
    if (this.quality === 'Low') return;
    let anyActive = false;
    for (let i = 0; i < this.dustCount; i++) {
      const dp = this.dustParticles[i];
      if (!dp.active) continue;
      dp.life += dt;
      if (dp.life >= dp.maxLife) {
        dp.active = false;
        _dustDummy.position.set(0, -10, 0);
        _dustDummy.scale.set(0, 0, 0);
        _dustDummy.updateMatrix();
        this.dustMesh.setMatrixAt(i, _dustDummy.matrix);
        continue;
      }
      anyActive = true;
      dp.vy -= 9.5 * dt;
      dp.x += dp.vx * dt;
      dp.y = Math.max(0.03, dp.y + dp.vy * dt);
      dp.z += dp.vz * dt;
      const s = (1 - dp.life / dp.maxLife) * 1.15;
      _dustDummy.position.set(dp.x, dp.y, dp.z);
      _dustDummy.rotation.set(dp.life * 4, dp.life * 5, 0);
      _dustDummy.scale.set(s, s, s);
      _dustDummy.updateMatrix();
      this.dustMesh.setMatrixAt(i, _dustDummy.matrix);
    }
    if (anyActive) {
      this.dustMesh.instanceMatrix.needsUpdate = true;
    } else if (this.dustMesh.visible) {
      this.dustMesh.visible = false;
    }
  }

  private updateBallTrail(dt: number): void {
    if (this.quality === 'Low') return;
    const horizSpeed = Math.hypot(this.ball.vx, this.ball.vz);
    const isFastShot = horizSpeed > 15.5 || (this.ball.pickupCooldown > 0 && horizSpeed > 11.5);
    if (isFastShot) {
      this.trailAccum += dt;
      if (this.trailAccum >= 0.018) {
        this.trailAccum = 0;
        const ts = this.trailSamples[this.trailCursor];
        this.trailCursor = (this.trailCursor + 1) % this.trailCount;
        ts.active = true;
        ts.x = this.ball.x;
        ts.y = this.ball.y;
        ts.z = this.ball.z;
        ts.life = 0;
        ts.maxLife = 0.22;
        this.trailMesh.visible = true;
      }
    }

    let anyActive = false;
    for (let i = 0; i < this.trailCount; i++) {
      const ts = this.trailSamples[i];
      if (!ts.active) continue;
      ts.life += dt;
      if (ts.life >= ts.maxLife) {
        ts.active = false;
        _trailDummy.position.set(0, -10, 0);
        _trailDummy.scale.set(0, 0, 0);
        _trailDummy.updateMatrix();
        this.trailMesh.setMatrixAt(i, _trailDummy.matrix);
        continue;
      }
      anyActive = true;
      const s = (1 - ts.life / ts.maxLife) * 0.92;
      _trailDummy.position.set(ts.x, ts.y, ts.z);
      _trailDummy.scale.set(s, s, s);
      _trailDummy.updateMatrix();
      this.trailMesh.setMatrixAt(i, _trailDummy.matrix);
    }
    if (anyActive) {
      this.trailMesh.instanceMatrix.needsUpdate = true;
    } else if (this.trailMesh.visible) {
      this.trailMesh.visible = false;
    }
  }

  private updateCrowdCheer(_dt: number, cheering: boolean): void {
    if (this.quality === 'Low') return;
    if (!cheering && Math.floor(this.simTime * 10) % 2 !== 0) return;

    const amp = cheering ? 0.36 : 0.05;
    const freq = cheering ? 11.0 : 2.2;
    const count = this.stadium.crowdCount;
    const base = this.stadium.crowdBasePositions;
    const scales = this.stadium.crowdBaseScales;
    const yaws = this.stadium.crowdBaseYaws;

    for (let i = 0; i < count; i += 2) {
      const bx = base[i * 3];
      const by = base[i * 3 + 1];
      const bz = base[i * 3 + 2];
      const bs = scales[i] || 1;
      const bob = Math.abs(Math.sin(this.simTime * freq + i * 0.7)) * amp;
      _crowdDummy.position.set(bx, by + bob, bz);
      _crowdDummy.rotation.y = yaws[i] ?? Math.atan2(-bx, -bz);
      _crowdDummy.scale.set(bs, bs, bs);
      _crowdDummy.updateMatrix();
      this.stadium.crowdMesh.setMatrixAt(i, _crowdDummy.matrix);
    }
    this.stadium.crowdMesh.instanceMatrix.needsUpdate = true;
  }

  private updateCornerFlags(): void {
    const flags = this.stadium.cornerFlags;
    for (let i = 0; i < flags.length; i++) {
      flags[i].rotation.y = Math.sin(this.simTime * 4.2 + i * 1.3) * 0.28 + 0.15;
    }
  }

  private updateKeyShadowFrustum(focusX: number, focusZ: number): void {
    const cx = Math.max(-20, Math.min(20, focusX));
    const cz = Math.max(-10, Math.min(10, focusZ));
    this.keyLight.target.position.set(cx, 0, cz);
    this.keyLight.position.set(cx - 22, 34, cz + 18);
    this.keyLight.target.updateMatrixWorld();
  }

  private stepSimulation(dt: number): void {
    this.simTime += dt;
    this.lastKickKinds.clear();
    const state = this.matchManager.state;
    this.updateCornerFlags();

    if (state === 'title') {
      this.cameraController.updateTitleOrbit(this.camera, dt);
      for (const p of this.players) {
        const rig = this.playerRigs.get(p.id);
        if (rig) {
          updatePlayerRigVisual(rig, p, {
            dt,
            timeNow: this.simTime,
            isControlled: false,
            isGoalCelebration: false,
            celebratingTeam: null,
            ballX: this.ball.x,
            ballY: this.ball.y,
            ballZ: this.ball.z,
            ballVx: this.ball.vx,
            ballVz: this.ball.vz,
          });
        }
      }
      this.updateBallVisual(dt);
      this.updateCrowdCheer(dt, false);
      return;
    }

    if (state === 'paused' || state === 'gameover') {
      return;
    }

    // Playing or Goal Celebration
    const clockResult = this.matchManager.stepClock(dt);
    if (clockResult.kickoffReady) {
      resetPlayersToKickoff(this.players);
      resetBallToCenter(this.ball);
      this.playerController.clearAllInputs();
      this.soundEngine.playWhistle('short');
      this.callbacks.onStateChange('playing');
    } else if (clockResult.matchFinished) {
      this.playerController.clearAllInputs();
      this.soundEngine.playWhistle('fulltime');
      this.callbacks.onStateChange('gameover');
      this.callbacks.onMatchEnd(this.matchManager.getStatsSnapshot());
      this.emitHudSnapshot();
      return;
    }

    const isGoalCelebration = this.matchManager.state === 'goal_celebration';
    let isSprinting = false;

    if (isGoalCelebration) {
      this.playerController.clearAllInputs();
    } else {
      const input = this.playerController.consumeFrameInput(dt);
      isSprinting = input.sprint;
      if (input.switchPressed) {
        this.matchManager.switchToClosestTeammate(this.players, this.ball.x, this.ball.z);
      }

      const controlled =
        this.players.find((p) => p.id === this.matchManager.controlledPlayerId) || this.players[4];

      // Step user player movement
      stepPlayerMovement(
        controlled,
        input.moveX,
        input.moveZ,
        input.sprint,
        dt,
        this.careerProfile.attributes,
      );

      // Step user ball dribble & kicks
      const touchedByUser = applyDribbleAndCollision(
        controlled,
        this.ball,
        true,
        this.careerProfile.attributes.dribbling,
      );

      if (
        touchedByUser &&
        this.matchManager.pendingPassFromUserId &&
        this.matchManager.pendingPassFromUserId !== controlled.id
      ) {
        this.matchManager.userPassesCompleted += 1;
        this.matchManager.pendingPassFromUserId = null;
      }

      const actionRes = this.playerController.executeUserBallAction(
        controlled,
        this.players,
        this.ball,
        input,
        this.careerProfile.attributes,
      );
      if (actionRes.kicked) {
        this.lastKickKinds.set(controlled.id, actionRes.kicked);
        this.soundEngine.playKick(actionRes.power);
        this.spawnTurfDust(
          this.ball.x,
          this.ball.z,
          actionRes.kicked === 'shoot' ? 9 : 5,
          actionRes.power,
        );
        if (actionRes.kicked === 'shoot') {
          this.matchManager.userShots += 1;
        } else {
          this.matchManager.userPassesAttempted += 1;
          this.matchManager.pendingPassFromUserId = controlled.id;
          this.matchManager.pendingPassTimer = 2.6;
        }
      }

      // Step AI players & goalkeepers
      const aiRes = stepFootballAI(this.players, this.ball, controlled.id, dt);
      if (aiRes.kicked) {
        this.soundEngine.playKick(aiRes.kickPower);
        this.spawnTurfDust(this.ball.x, this.ball.z, 5, aiRes.kickPower);
      }
      if (aiRes.tackleByUser) {
        this.matchManager.userTackles += 1;
      }

      // Apply dribble/body collisions for AI players + check pass completion to AI teammate
      for (const p of this.players) {
        if (p.id === controlled.id) continue;
        const aiTouched = applyDribbleAndCollision(p, this.ball, false, 72);
        if (
          aiTouched &&
          p.team === 'home' &&
          this.matchManager.pendingPassFromUserId &&
          this.matchManager.pendingPassFromUserId !== p.id
        ) {
          this.matchManager.userPassesCompleted += 1;
          this.matchManager.pendingPassFromUserId = null;
        }
      }

      // Possession counter
      if (this.ball.lastTouchTeam === 'home') this.matchManager.homePossessionTicks += 1;
      else if (this.ball.lastTouchTeam === 'away') this.matchManager.awayPossessionTicks += 1;
    }

    // Ball Physics & Goal Detection
    const ballStep = stepBallPhysics(this.ball, dt, !isGoalCelebration);
    if (ballStep.bouncedGround && Math.hypot(this.ball.vx, this.ball.vz) > 9) {
      this.spawnTurfDust(this.ball.x, this.ball.z, 4, 0.45);
    }
    if (ballStep.hitPost) {
      this.soundEngine.playPostClang();
      this.cameraController.addTrauma(0.35);
    }
    if (ballStep.scoredBy) {
      const scorer = this.players.find((p) => p.id === this.ball.lastTouchPlayerId);
      const scorerName =
        scorer && scorer.team === ballStep.scoredBy
          ? scorer.name
          : ballStep.scoredBy === 'home'
            ? this.careerProfile.playerName
            : 'E. Costa';
      const scorerId = scorer && scorer.team === ballStep.scoredBy ? scorer.id : null;
      const assisterId =
        this.ball.previousTouchTeam === ballStep.scoredBy ? this.ball.previousTouchPlayerId : null;

      this.lastGoalX =
        ballStep.scoredBy === 'home' ? PITCH_CONFIG.HALF_LENGTH : -PITCH_CONFIG.HALF_LENGTH;
      this.matchManager.registerGoal(ballStep.scoredBy, scorerId, scorerName, assisterId);
      this.soundEngine.playWhistle('double');
      this.soundEngine.playGoalCheer();
      this.cameraController.addTrauma(0.65);
      this.spawnGoalConfetti(this.lastGoalX);
      this.callbacks.onStateChange('goal_celebration');
      this.emitHudSnapshot();
    }

    // Update Visuals
    const controlled =
      this.players.find((p) => p.id === this.matchManager.controlledPlayerId) || this.players[4];

    for (const p of this.players) {
      const rig = this.playerRigs.get(p.id);
      if (rig) {
        updatePlayerRigVisual(rig, p, {
          dt,
          timeNow: this.simTime,
          isControlled: p.id === controlled.id && !isGoalCelebration,
          isGoalCelebration,
          celebratingTeam: this.matchManager.lastGoalTeam,
          ballX: this.ball.x,
          ballY: this.ball.y,
          ballZ: this.ball.z,
          ballVx: this.ball.vx,
          ballVz: this.ball.vz,
          kickKind: this.lastKickKinds.get(p.id) ?? null,
        });
      }
    }

    this.updateBallVisual(dt);
    this.updateBallTrail(dt);
    this.updateDustParticles(dt);
    this.updateParticles(dt);
    this.updateCrowdCheer(dt, isGoalCelebration);
    if (!this.isSoftwareGl && this.quality !== 'Low') {
      this.updateKeyShadowFrustum(
        controlled.x * 0.5 + this.ball.x * 0.5,
        controlled.z * 0.5 + this.ball.z * 0.5,
      );
    }

    this.cameraController.updateFollow(
      this.camera,
      controlled.x,
      controlled.z,
      this.ball.x,
      this.ball.z,
      isSprinting && controlled.stamina > 5,
      dt,
      this.ball.vx,
      this.ball.vz,
      isGoalCelebration,
      this.lastGoalX,
    );

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.1) {
      this.hudEmitAccum = 0;
      this.emitHudSnapshot();
    }
  }

  private updateBallVisual(dt: number): void {
    this.ballVisual.mesh.position.set(this.ball.x, this.ball.y, this.ball.z);

    // Realistic rolling quaternion rotation based on linear velocity
    const horizSpeed = Math.hypot(this.ball.vx, this.ball.vz);
    if (horizSpeed > 0.05) {
      _ballVelVec.set(this.ball.vx, 0, this.ball.vz).normalize();
      _ballRollAxis.crossVectors(_upVec, _ballVelVec).normalize();
      const angle = (horizSpeed * dt) / PITCH_CONFIG.BALL_RADIUS;
      _deltaQuat.setFromAxisAngle(_ballRollAxis, angle);
      this.ballVisual.mesh.quaternion.premultiply(_deltaQuat);
    }

    // Contact shadow stays on pitch and fades/shrinks with height
    const heightScale = Math.max(0.4, 1 - this.ball.y * 0.12);
    this.ballVisual.shadow.position.set(this.ball.x, 0.015, this.ball.z);
    this.ballVisual.shadow.scale.set(heightScale, heightScale, 1);
    (this.ballVisual.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
      0.14,
      0.5 - this.ball.y * 0.08,
    );
  }

  private emitHudSnapshot(): void {
    const controlled =
      this.players.find((p) => p.id === this.matchManager.controlledPlayerId) || this.players[4];
    const clock = this.matchManager.getDisplayClock();

    const radarDots: RadarDot[] = this.players.map((p) => ({
      id: p.id,
      team: p.team,
      x: p.x / PITCH_CONFIG.HALF_LENGTH,
      z: p.z / PITCH_CONFIG.HALF_WIDTH,
      isControlled: p.id === controlled.id,
      isGK: p.role === 'GK',
    }));

    this.callbacks.onHudUpdate({
      gameState: this.matchManager.state,
      homeScore: this.matchManager.homeScore,
      awayScore: this.matchManager.awayScore,
      displayMinute: clock.minute,
      displaySecond: clock.second,
      controlledPlayerName: controlled.name,
      controlledPlayerRole: controlled.role,
      controlledPlayerNumber: controlled.shirtNumber,
      stamina: Math.round(controlled.stamina),
      shotCharge: this.playerController.getShotCharge(),
      isChargingShot: this.playerController.isChargingShot(),
      lastGoalScorer: this.matchManager.lastGoalScorer,
      lastGoalTeam: this.matchManager.lastGoalTeam,
      radarDots,
      ballRadar: {
        x: this.ball.x / PITCH_CONFIG.HALF_LENGTH,
        z: this.ball.z / PITCH_CONFIG.HALF_WIDTH,
      },
      matchStats: this.matchManager.getStatsSnapshot(),
    });
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.isTimeoutId = true;
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.isTimeoutId = true;
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.isTimeoutId = true;
    this.frameId = window.setTimeout(poll, 5);
  }

  private scheduleNextTick(): void {
    if (this.disposed || document.hidden || this.contextLost) {
      this.frameId = 0;
      return;
    }
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.isTimeoutId = false;
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    this.frameId = 0;
    if (this.disposed || document.hidden || this.contextLost) return;

    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.stepSimulation(dt);
    this.renderer.render(this.scene, this.camera);

    this.scheduleNextTick();
  }

  public dispose(): void {
    this.disposed = true;
    if (this.frameId !== 0) {
      if (this.isTimeoutId) clearTimeout(this.frameId);
      else cancelAnimationFrame(this.frameId);
      this.frameId = 0;
    }

    this.resizeObserver.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.playerController.dispose();
    this.soundEngine.dispose();

    this.stadium.dispose();
    this.ballVisual.dispose();
    for (const rig of this.playerRigs.values()) rig.dispose();
    this.overlayGeos.dispose();
    this.materialLib.dispose();
    this.assetManager.dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.trailMesh.geometry.dispose();
    (this.trailMesh.material as THREE.Material).dispose();
    this.dustMesh.geometry.dispose();
    (this.dustMesh.material as THREE.Material).dispose();
    this.keyLight.shadow.map?.dispose();
    this.hemiLight.dispose();
    this.keyLight.dispose();
    this.rimLight.dispose();
    this.fillLight.dispose();
    this.envRT.dispose();
    this.scene.clear();

    this.renderer.dispose();
    if (import.meta.env.DEV) {
      delete (window as unknown as { __RISING_STAR_ENGINE__?: GameSceneEngine }).__RISING_STAR_ENGINE__;
    }
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
