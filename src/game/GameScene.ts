import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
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
  PlayerVisualRig,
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
const _particleColor = new THREE.Color();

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
  private envRT: THREE.WebGLRenderTarget;

  private matchManager = new MatchManager();
  private playerController = new PlayerController();
  private cameraController = new CameraController();
  private soundEngine = new SoundEngine();

  private players: PlayerSimData[] = [];
  private playerRigs = new Map<string, PlayerVisualRig>();
  private ball: BallState = createInitialBallState();
  private ballVisual: ReturnType<typeof createBallVisual>;

  // Pooled goal celebration particles
  private particleMesh: THREE.InstancedMesh;
  private particles: ConfettiParticle[] = [];
  private readonly particleCount = 48;

  private careerProfile: CareerProfile;
  private callbacks: GameEngineCallbacks;

  private frameId = 0;
  private isTimeoutId = false;
  private disposed = false;
  private contextLost = false;
  private lastTimestamp = 0;
  private simTime = 0;
  private hudEmitAccum = 0;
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
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(width, height);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const bgHex = 0x091322;
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.FogExp2(bgHex, 0.0085);

    this.camera = new THREE.PerspectiveCamera(50, width / height, 0.25, 320);

    // Procedural studio/stadium environment reflections
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Stadium Lighting Rig (Warm Floodlight Key + Cool Sky/Turf Fill + Subtle Rim)
    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x164e32, 0.72);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff1d6, 1.95);
    this.keyLight.position.set(-22, 34, 18);
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 95;
    const d = 36;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
    this.rimLight.position.set(26, 18, -22);
    this.scene.add(this.rimLight);

    // Build Stadium & Pitch
    this.stadium = createStadiumScene(this.renderer, this.quality);
    this.scene.add(this.stadium.group);

    // Build Ball
    this.ballVisual = createBallVisual();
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

    // Initialize 5v5 Players
    this.initPlayers();
    this.applyQuality(this.quality);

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
    this.lastTimestamp = performance.now();
    if (!document.hidden) {
      this.scheduleNextTick();
    }
  }

  private initPlayers(): void {
    for (const rig of this.playerRigs.values()) {
      this.scene.remove(rig.root);
      rig.dispose();
    }
    this.playerRigs.clear();

    this.players = createInitialPlayers(
      this.careerProfile.playerName,
      this.careerProfile.shirtNumber,
    );
    for (const p of this.players) {
      const rig = createPlayerRig(p);
      this.playerRigs.set(p.id, rig);
      this.scene.add(rig.root);
      updatePlayerRigVisual(rig, p, p.id === this.matchManager.controlledPlayerId, 0);
    }
  }

  public updateCareerProfile(profile: CareerProfile): void {
    this.careerProfile = profile;
    const userPlayer = this.players.find((p) => p.id === 'home_ST');
    if (userPlayer) {
      userPlayer.name = profile.playerName;
      if (userPlayer.shirtNumber !== profile.shirtNumber) {
        userPlayer.shirtNumber = profile.shirtNumber;
        const oldRig = this.playerRigs.get(userPlayer.id);
        if (oldRig) {
          this.scene.remove(oldRig.root);
          oldRig.dispose();
        }
        const newRig = createPlayerRig(userPlayer);
        this.playerRigs.set(userPlayer.id, newRig);
        this.scene.add(newRig.root);
        updatePlayerRigVisual(
          newRig,
          userPlayer,
          userPlayer.id === this.matchManager.controlledPlayerId,
          this.simTime,
        );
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

    const showCones = quality !== 'Low';
    for (const cone of this.stadium.floodlightCones) {
      cone.visible = showCones;
    }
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
    for (const pt of this.particles) pt.active = false;
    this.particleMesh.visible = false;
    resetPlayersToKickoff(this.players);
    resetBallToCenter(this.ball);
    this.playerController.clearAllInputs();
    this.matchManager.startNewMatch('home_ST');
    const user = this.players.find((p) => p.id === this.matchManager.controlledPlayerId);
    this.cameraController.resetToMatchView(this.camera, user?.x ?? 0, user?.z ?? 0);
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
    resetPlayersToKickoff(this.players);
    resetBallToCenter(this.ball);
    this.playerController.clearAllInputs();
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

  private updateCrowdCheer(dt: number, cheering: boolean): void {
    if (this.quality === 'Low') return;
    if (!cheering && Math.floor(this.simTime * 10) % 2 !== 0) return;

    const amp = cheering ? 0.36 : 0.05;
    const freq = cheering ? 11.0 : 2.2;
    const count = this.stadium.crowdCount;
    const base = this.stadium.crowdBasePositions;

    for (let i = 0; i < count; i += 2) {
      const bx = base[i * 3];
      const by = base[i * 3 + 1];
      const bz = base[i * 3 + 2];
      const bob = Math.abs(Math.sin(this.simTime * freq + i * 0.7)) * amp;
      _crowdDummy.position.set(bx, by + bob, bz);
      _crowdDummy.rotation.y = Math.atan2(-bx, -bz);
      _crowdDummy.scale.set(1, 1, 1);
      _crowdDummy.updateMatrix();
      this.stadium.crowdMesh.setMatrixAt(i, _crowdDummy.matrix);
    }
    this.stadium.crowdMesh.instanceMatrix.needsUpdate = true;
  }

  private stepSimulation(dt: number): void {
    this.simTime += dt;
    const state = this.matchManager.state;

    if (state === 'title') {
      this.cameraController.updateTitleOrbit(this.camera, dt);
      for (const p of this.players) {
        updatePlayerRigVisual(this.playerRigs.get(p.id)!, p, false, this.simTime);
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
        this.soundEngine.playKick(actionRes.power);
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

      this.matchManager.registerGoal(ballStep.scoredBy, scorerId, scorerName, assisterId);
      this.soundEngine.playWhistle('double');
      this.soundEngine.playGoalCheer();
      this.cameraController.addTrauma(0.65);
      this.spawnGoalConfetti(ballStep.scoredBy === 'home' ? PITCH_CONFIG.HALF_LENGTH : -PITCH_CONFIG.HALF_LENGTH);
      this.callbacks.onStateChange('goal_celebration');
      this.emitHudSnapshot();
    }

    // Update Visuals
    const controlled =
      this.players.find((p) => p.id === this.matchManager.controlledPlayerId) || this.players[4];

    for (const p of this.players) {
      const rig = this.playerRigs.get(p.id);
      if (rig) {
        updatePlayerRigVisual(rig, p, p.id === controlled.id && !isGoalCelebration, this.simTime);
      }
    }

    this.updateBallVisual(dt);
    this.updateParticles(dt);
    this.updateCrowdCheer(dt, isGoalCelebration);

    this.cameraController.updateFollow(
      this.camera,
      controlled.x,
      controlled.z,
      this.ball.x,
      this.ball.z,
      isSprinting && controlled.stamina > 5,
      dt,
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
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.keyLight.shadow.map?.dispose();
    this.hemiLight.dispose();
    this.keyLight.dispose();
    this.rimLight.dispose();
    this.envRT.dispose();
    this.scene.clear();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
