import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export type ModelSlotKey = 'homeOutfield' | 'awayOutfield' | 'homeGoalkeeper' | 'awayGoalkeeper';

export type AnimationStateKey =
  | 'Idle'
  | 'Walk'
  | 'Run'
  | 'Sprint'
  | 'Turn'
  | 'Shoot'
  | 'Pass'
  | 'Tackle'
  | 'Jump'
  | 'GK_Dive'
  | 'Goal_Celebration';

export interface AssetsManifest {
  version: number;
  defaultRig: string;
  optionalOverrides: Partial<Record<ModelSlotKey, string | null>>;
}

export interface LoadedPlayerAsset {
  url: string;
  scene: THREE.Object3D;
  clips: Partial<Record<AnimationStateKey, THREE.AnimationClip>>;
  availableClipNames: string[];
  targetScale: number;
  groundOffsetY: number;
  hasEmbeddedPbr: boolean;
}

export interface ClonedPlayerModel {
  modelRoot: THREE.Group;
  rigScene: THREE.Object3D;
  clips: Partial<Record<AnimationStateKey, THREE.AnimationClip>>;
  skinnedMeshes: THREE.SkinnedMesh[];
  assetUrl: string;
  hasEmbeddedPbr: boolean;
}

const CLIP_ALIASES: Record<AnimationStateKey, string[]> = {
  Idle: ['idle', 'standing', 'stand', 'ready', 'breath'],
  Walk: ['walk', 'walking', 'jog_slow'],
  Run: ['run', 'running', 'jog', 'jogging'],
  Sprint: ['sprint', 'sprinting', 'fast_run', 'dash'],
  Turn: ['turn', 'turning', 'cut', 'pivot', 'strafe'],
  Shoot: ['shoot', 'shooting', 'kick', 'strike', 'shot'],
  Pass: ['pass', 'passing', 'short_pass', 'side_pass'],
  Tackle: ['tackle', 'tackling', 'slide', 'lunge'],
  Jump: ['jump', 'jumping', 'header', 'leap'],
  GK_Dive: ['gk_dive', 'dive', 'diving', 'goalkeeper_dive', 'save'],
  Goal_Celebration: ['goal_celebration', 'celebration', 'celebrate', 'cheer', 'victory'],
};

const DEFAULT_RIG_URL = '/models/footballer_rig.glb';
const MANIFEST_URL = '/models/assets.manifest.json';

function matchClipsByAlias(animations: THREE.AnimationClip[]): Partial<Record<AnimationStateKey, THREE.AnimationClip>> {
  const mapped: Partial<Record<AnimationStateKey, THREE.AnimationClip>> = {};
  const normalized = animations.map((clip) => ({
    clip,
    key: clip.name.trim().toLowerCase().replace(/[\s-]+/g, '_'),
  }));

  for (const stateKey of Object.keys(CLIP_ALIASES) as AnimationStateKey[]) {
    const exactKey = stateKey.toLowerCase();
    const exactMatch = normalized.find((item) => item.key === exactKey);
    if (exactMatch) {
      mapped[stateKey] = exactMatch.clip;
      continue;
    }

    const aliases = CLIP_ALIASES[stateKey];
    const aliasMatch = normalized.find((item) =>
      aliases.some((alias) => item.key === alias || item.key.includes(alias)),
    );
    if (aliasMatch) {
      mapped[stateKey] = aliasMatch.clip;
    }
  }

  // Graceful fallbacks if an external GLB omits secondary football clips
  if (!mapped.Idle && animations[0]) mapped.Idle = animations[0];
  if (!mapped.Walk) mapped.Walk = mapped.Run ?? mapped.Idle;
  if (!mapped.Run) mapped.Run = mapped.Walk ?? mapped.Sprint ?? mapped.Idle;
  if (!mapped.Sprint) mapped.Sprint = mapped.Run ?? mapped.Walk ?? mapped.Idle;
  if (!mapped.Turn) mapped.Turn = mapped.Run ?? mapped.Walk ?? mapped.Idle;
  if (!mapped.Pass) mapped.Pass = mapped.Shoot ?? mapped.Run ?? mapped.Idle;
  if (!mapped.Shoot) mapped.Shoot = mapped.Pass ?? mapped.Run ?? mapped.Idle;
  if (!mapped.Tackle) mapped.Tackle = mapped.Run ?? mapped.Idle;
  if (!mapped.Jump) mapped.Jump = mapped.Sprint ?? mapped.Run ?? mapped.Idle;
  if (!mapped.GK_Dive) mapped.GK_Dive = mapped.Jump ?? mapped.Tackle ?? mapped.Idle;
  if (!mapped.Goal_Celebration) mapped.Goal_Celebration = mapped.Jump ?? mapped.Idle;

  return mapped;
}

function sanitizeHorizontalRootMotion(animations: THREE.AnimationClip[]): void {
  for (const clip of animations) {
    for (const track of clip.tracks) {
      if (/^(Hips|mixamorig:?Hips|Root)\.position$/i.test(track.name)) {
        const vals = track.values;
        for (let i = 0; i + 2 < vals.length; i += 3) {
          vals[i] = 0;
          vals[i + 2] = 0;
        }
      }
    }
  }
}

export class FootballAssetManager {
  private loader: GLTFLoader;
  private dracoLoader: DRACOLoader | null = null;
  private assetCache = new Map<string, LoadedPlayerAsset>();
  private slotUrls: Record<ModelSlotKey, string> = {
    homeOutfield: DEFAULT_RIG_URL,
    awayOutfield: DEFAULT_RIG_URL,
    homeGoalkeeper: DEFAULT_RIG_URL,
    awayGoalkeeper: DEFAULT_RIG_URL,
  };
  private loadPromise: Promise<void> | null = null;
  private ready = false;
  private disposed = false;

  constructor() {
    this.loader = new GLTFLoader();
    try {
      this.dracoLoader = new DRACOLoader();
      this.dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');
      this.loader.setDRACOLoader(this.dracoLoader);
    } catch {
      this.dracoLoader = null;
    }
  }

  public isReady(): boolean {
    return this.ready;
  }

  public async loadAll(): Promise<void> {
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = this.performLoad();
    return this.loadPromise;
  }

  private async performLoad(): Promise<void> {
    let defaultRig = DEFAULT_RIG_URL;
    try {
      const resp = await fetch(MANIFEST_URL);
      if (resp.ok) {
        const manifest = (await resp.json()) as AssetsManifest;
        if (manifest.defaultRig) defaultRig = manifest.defaultRig;
        const overrides = manifest.optionalOverrides || {};
        for (const slot of ['homeOutfield', 'awayOutfield', 'homeGoalkeeper', 'awayGoalkeeper'] as ModelSlotKey[]) {
          const overrideUrl = overrides[slot];
          this.slotUrls[slot] = overrideUrl && overrideUrl.trim().length > 0 ? overrideUrl : defaultRig;
        }
      }
    } catch {
      // Fallback safely to bundled defaultRig
    }

    // Load default rig first (required base)
    await this.loadGltfAsset(defaultRig);

    // Load any distinct override URLs with fallback to defaultRig on failure
    const uniqueOverrides = new Set<string>(Object.values(this.slotUrls));
    uniqueOverrides.delete(defaultRig);

    await Promise.all(
      Array.from(uniqueOverrides).map(async (url) => {
        try {
          await this.loadGltfAsset(url);
        } catch (err) {
          console.warn(`[FootballAssetManager] Failed to load override "${url}", falling back to "${defaultRig}".`, err);
          for (const slot of Object.keys(this.slotUrls) as ModelSlotKey[]) {
            if (this.slotUrls[slot] === url) {
              this.slotUrls[slot] = defaultRig;
            }
          }
        }
      }),
    );

    if (!this.disposed) {
      this.ready = true;
    }
  }

  private async loadGltfAsset(url: string): Promise<LoadedPlayerAsset> {
    const existing = this.assetCache.get(url);
    if (existing) return existing;

    const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
      (resolve, reject) => {
        this.loader.load(url, resolve, undefined, reject);
      },
    );

    const root = gltf.scene;
    root.updateMatrixWorld(true);

    // Measure height and normalize external models to realistic ~1.78m footballer height
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    box.getSize(size);
    const measuredHeight = size.y > 0.1 ? size.y : 1.78;
    const targetScale = measuredHeight < 1.65 || measuredHeight > 1.92 ? 1.78 / measuredHeight : 1.0;
    const groundOffsetY = -box.min.y * targetScale;

    let hasEmbeddedPbr = false;
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = false;
        mesh.frustumCulled = false; // Prevent animated SkinnedMesh culling when diving/jumping
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && 'envMapIntensity' in m) {
            const std = m as THREE.MeshStandardMaterial;
            std.envMapIntensity = 0.55;
            if (std.map || std.normalMap || std.roughnessMap || std.name.includes('_PBR')) {
              hasEmbeddedPbr = true;
            }
          }
        }
      }
    });

    const animations = gltf.animations || [];
    sanitizeHorizontalRootMotion(animations);
    const clips = matchClipsByAlias(animations);
    const asset: LoadedPlayerAsset = {
      url,
      scene: root,
      clips,
      availableClipNames: animations.map((c) => c.name),
      targetScale,
      groundOffsetY,
      hasEmbeddedPbr,
    };

    this.assetCache.set(url, asset);
    return asset;
  }

  public getAssetForSlot(slot: ModelSlotKey): LoadedPlayerAsset | null {
    const url = this.slotUrls[slot] || DEFAULT_RIG_URL;
    return this.assetCache.get(url) ?? this.assetCache.get(DEFAULT_RIG_URL) ?? null;
  }

  public cloneForPlayer(slot: ModelSlotKey): ClonedPlayerModel | null {
    const asset = this.getAssetForSlot(slot);
    if (!asset) return null;

    const rigScene = SkeletonUtils.clone(asset.scene);
    const skinnedMeshes: THREE.SkinnedMesh[] = [];
    rigScene.traverse((obj) => {
      if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
        const sm = obj as THREE.SkinnedMesh;
        sm.castShadow = true;
        sm.receiveShadow = false;
        sm.frustumCulled = false;
        skinnedMeshes.push(sm);
      }
    });

    const modelRoot = new THREE.Group();
    rigScene.scale.setScalar(asset.targetScale);
    rigScene.position.y = asset.groundOffsetY;
    modelRoot.add(rigScene);

    return {
      modelRoot,
      rigScene,
      clips: asset.clips,
      skinnedMeshes,
      assetUrl: asset.url,
      hasEmbeddedPbr: asset.hasEmbeddedPbr,
    };
  }

  public dispose(): void {
    this.disposed = true;
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();

    for (const asset of this.assetCache.values()) {
      asset.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
            mesh.geometry.dispose();
            disposedGeos.add(mesh.geometry);
          }
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            if (mat && !disposedMats.has(mat)) {
              mat.dispose();
              disposedMats.add(mat);
            }
          }
        }
      });
    }
    this.assetCache.clear();
    this.dracoLoader?.dispose();
  }
}
