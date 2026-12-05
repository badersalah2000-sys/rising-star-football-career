import * as THREE from 'three';
import { AnimationStateKey, ClonedPlayerModel, FootballAssetManager, ModelSlotKey } from './AssetManager';
import { PlayerSimData } from './MatchManager';
import { PITCH_CONFIG, TEAMS } from './types';

export interface SharedOverlayGeometries {
  shadowGeo: THREE.PlaneGeometry;
  ringGeo: THREE.RingGeometry;
  innerRingGeo: THREE.RingGeometry;
  chevronGeo: THREE.ShapeGeometry;
  shadowMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
  innerRingMat: THREE.MeshBasicMaterial;
  chevronMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

export interface PlayerVisualStateInput {
  dt: number;
  timeNow: number;
  isControlled: boolean;
  isGoalCelebration: boolean;
  celebratingTeam: 'home' | 'away' | null;
  ballX: number;
  ballY: number;
  ballZ: number;
  ballVx: number;
  ballVz: number;
  kickKind?: 'pass' | 'through' | 'shoot' | null;
}

export interface PlayerVisualRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  divePivot: THREE.Group;
  selectionGroup: THREE.Group;
  selectionRing: THREE.Mesh;
  model: ClonedPlayerModel | null;
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<AnimationStateKey, THREE.AnimationAction>>;
  jerseyMat: THREE.MeshStandardMaterial | null;
  jerseyTex: THREE.CanvasTexture | null;
  backPrintMat: THREE.MeshStandardMaterial | null;
  backPrintTex: THREE.CanvasTexture | null;
  ownedMaterials: THREE.Material[];
  ownedTextures: THREE.Texture[];
  prevFacing: number;
  prevKickTimer: number;
  prevTackleCooldown: number;
  jumpCooldown: number;
  diveCooldown: number;
  diveTilt: number;
  activeOneShot: AnimationStateKey | null;
  oneShotRemaining: number;
  smoothedTurnBank: number;
  locoWeights: Record<'Idle' | 'Walk' | 'Run' | 'Sprint' | 'Turn' | 'Goal_Celebration', number>;
  updateJerseyAppearance: (player: PlayerSimData) => void;
  dispose: () => void;
}

const BOOT_COLORS = [0xfacc15, 0x38bdf8, 0xf43f5e, 0xf8fafc, 0xa3e635, 0xf97316];
const SKIN_TONES = [0xf2c6a0, 0xe2ac7f, 0xc88754, 0x8c5530, 0xf7d7b8, 0xad6d40];
const HAIR_COLORS = [0x1c1714, 0x4b2f1c, 0x111827, 0x7c4d20, 0x2b211a, 0xa16f33];

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function createJerseyTexture(
  primaryHex: string,
  secondaryHex: string,
  number: number,
  playerName: string,
  isAway: boolean,
): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, w, h);

  // Subtle athletic jacquard stripes
  ctx.fillStyle = isAway ? 'rgba(0, 0, 0, 0.09)' : 'rgba(255, 255, 255, 0.07)';
  for (let x = 0; x < w; x += 32) {
    ctx.fillRect(x, 0, 14, h);
  }

  // Side mesh contrast panels (u = 0.25 -> x = 128, u = 0.75 -> x = 384)
  ctx.fillStyle = secondaryHex;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(118, 120, 18, 392);
  ctx.fillRect(376, 120, 18, 392);
  ctx.globalAlpha = 1.0;

  // Collar yoke & hem trim
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(0, 0, w, 28);
  ctx.fillRect(0, h - 20, w, 20);

  // Fabric weave micro-lines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 1);
  }

  // Front chest accent sash (u=0/u=1 wraps across +Z front)
  ctx.fillStyle = secondaryHex;
  ctx.globalAlpha = 0.22;
  ctx.fillRect(0, 185, 85, 58);
  ctx.fillRect(w - 85, 185, 85, 58);
  ctx.globalAlpha = 1.0;

  // Club badge on left chest
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = secondaryHex;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(46, 108);
  ctx.lineTo(66, 116);
  ctx.lineTo(64, 142);
  ctx.lineTo(46, 156);
  ctx.lineTo(28, 142);
  ctx.lineTo(26, 116);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Front chest number
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 32px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), 466, 134);

  // Back of jersey (u = 0.5 -> x = 256 -> -Z back)
  const surname = (playerName.split(' ').pop() || playerName).toUpperCase().slice(0, 11);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = 5;
  ctx.font = '800 34px "Barlow Condensed", sans-serif';
  ctx.strokeText(surname, 256, 108);
  ctx.fillText(surname, 256, 108);

  // Large squad number
  ctx.font = '900 176px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 11;
  ctx.strokeText(String(number), 256, 265);
  ctx.fillText(String(number), 256, 265);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBackPrintTexture(number: number, playerName: string): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const surname = (playerName.split(' ').pop() || playerName).toUpperCase().slice(0, 11);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.lineWidth = 11;
  ctx.font = '800 66px "Barlow Condensed", sans-serif';
  ctx.strokeText(surname, w / 2, 84);
  ctx.fillText(surname, w / 2, 84);

  ctx.font = '900 280px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 18;
  ctx.strokeText(String(number), w / 2, 305);
  ctx.fillText(String(number), w / 2, 305);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChestCrestTexture(primaryHex: string, secondaryHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = secondaryHex;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(128, 22);
  ctx.lineTo(214, 54);
  ctx.lineTo(204, 158);
  ctx.lineTo(128, 232);
  ctx.lineTo(52, 158);
  ctx.lineTo(42, 54);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = primaryHex;
  ctx.beginPath();
  ctx.arc(128, 120, 42, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.moveTo(128, 92);
  ctx.lineTo(148, 128);
  ctx.lineTo(128, 154);
  ctx.lineTo(108, 128);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFaceTexture(skinHex: number, hairHex: number, hasBeard: boolean): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const skinColor = new THREE.Color(skinHex);
  const skinCss = `#${skinColor.getHexString()}`;
  const shadowColor = skinColor.clone().multiplyScalar(0.82);
  const shadowCss = `#${shadowColor.getHexString()}`;
  const hairCss = `#${new THREE.Color(hairHex).getHexString()}`;

  ctx.fillStyle = skinCss;
  ctx.fillRect(0, 0, size, size);

  const cheekGrad = ctx.createRadialGradient(128, 128, 12, 128, 136, 78);
  cheekGrad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  cheekGrad.addColorStop(0.7, 'rgba(0, 0, 0, 0.0)');
  cheekGrad.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
  ctx.fillStyle = cheekGrad;
  ctx.fillRect(0, 0, size, size);

  // Back of head / hairline
  ctx.fillStyle = hairCss;
  ctx.fillRect(0, 0, 42, 130);
  ctx.fillRect(214, 0, 42, 130);

  // Eyebrows
  ctx.strokeStyle = hairCss;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(96, 108);
  ctx.lineTo(117, 111);
  ctx.moveTo(139, 111);
  ctx.lineTo(160, 108);
  ctx.stroke();

  // Eyes
  for (const ex of [107, 149]) {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(ex, 122, 8, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(ex, 122, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#020617';
    ctx.beginPath();
    ctx.arc(ex, 122, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nose shadow
  ctx.fillStyle = shadowCss;
  ctx.beginPath();
  ctx.moveTo(128, 120);
  ctx.lineTo(133, 144);
  ctx.lineTo(123, 144);
  ctx.closePath();
  ctx.fill();

  if (hasBeard) {
    ctx.fillStyle = hairCss;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.ellipse(128, 174, 34, 24, 0, 0, Math.PI);
    ctx.fill();
    ctx.globalAlpha = 1.0;
  }

  // Mouth
  ctx.strokeStyle = '#7f4438';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(118, 161);
  ctx.quadraticCurveTo(128, 165, 138, 161);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFootballTextures(): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const w = 1024;
  const h = 512;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#d4d4d4';
  bCtx.fillRect(0, 0, w, h);

  bCtx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  for (let i = 0; i < 6500; i++) {
    bCtx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }

  const cols = 6;
  const rows = 3;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = (c + (r % 2 === 0 ? 0.25 : 0.75)) * (w / cols);
      const cy = (r + 0.5) * (h / rows);
      const rad = 46;

      ctx.fillStyle = (r + c) % 2 === 0 ? '#0f172a' : '#1e293b';
      ctx.beginPath();
      for (let s = 0; s < 5; s++) {
        const a = (s / 5) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(a) * rad;
        const py = cy + Math.sin(a) * rad;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = (r + c) % 2 === 0 ? '#facc15' : '#38bdf8';
      ctx.lineWidth = 4;
      ctx.stroke();

      bCtx.strokeStyle = '#303030';
      bCtx.lineWidth = 6;
      bCtx.beginPath();
      for (let s = 0; s < 5; s++) {
        const a = (s / 5) * Math.PI * 2 - Math.PI / 2;
        const px = cx + Math.cos(a) * (rad + 4);
        const py = cy + Math.sin(a) * (rad + 4);
        if (s === 0) bCtx.moveTo(px, py);
        else bCtx.lineTo(px, py);
      }
      bCtx.closePath();
      bCtx.stroke();
    }
  }

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  bCtx.strokeStyle = '#404040';
  bCtx.lineWidth = 5;
  for (let y = h * 0.25; y <= h * 0.75; y += h * 0.25) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(0, y);
    bCtx.lineTo(w, y);
    bCtx.stroke();
  }

  const albedo = new THREE.CanvasTexture(colorCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(bumpCanvas);
  return { albedo, bump };
}

export function createBallVisual(maxAnisotropy = 4): {
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
  dispose: () => void;
} {
  const geo = new THREE.SphereGeometry(PITCH_CONFIG.BALL_RADIUS, 28, 22);
  const { albedo, bump } = createFootballTextures();
  albedo.anisotropy = maxAnisotropy;
  bump.anisotropy = maxAnisotropy;

  const mat = new THREE.MeshPhysicalMaterial({
    map: albedo,
    bumpMap: bump,
    bumpScale: 0.012,
    roughness: 0.26,
    metalness: 0.06,
    clearcoat: 0.65,
    clearcoatRoughness: 0.18,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;

  const shadowGeo = new THREE.PlaneGeometry(0.86, 0.86);
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.016;

  return {
    mesh,
    shadow,
    dispose: () => {
      geo.dispose();
      albedo.dispose();
      bump.dispose();
      mat.dispose();
      shadowGeo.dispose();
      shadowTex.dispose();
      shadowMat.dispose();
    },
  };
}

export function createSharedOverlayGeometries(): SharedOverlayGeometries {
  const shadowGeo = new THREE.PlaneGeometry(1.22, 1.22);
  const ringGeo = new THREE.RingGeometry(0.56, 0.68, 32);
  const innerRingGeo = new THREE.RingGeometry(0.46, 0.50, 32);

  const chevronShape = new THREE.Shape();
  chevronShape.moveTo(0, 0.92);
  chevronShape.lineTo(0.16, 0.72);
  chevronShape.lineTo(0, 0.78);
  chevronShape.lineTo(-0.16, 0.72);
  chevronShape.closePath();
  const chevronGeo = new THREE.ShapeGeometry(chevronShape);

  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const chevronMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });

  return {
    shadowGeo,
    ringGeo,
    innerRingGeo,
    chevronGeo,
    shadowMat,
    ringMat,
    innerRingMat,
    chevronMat,
    dispose: () => {
      shadowGeo.dispose();
      ringGeo.dispose();
      innerRingGeo.dispose();
      chevronGeo.dispose();
      shadowTex.dispose();
      shadowMat.dispose();
      ringMat.dispose();
      innerRingMat.dispose();
      chevronMat.dispose();
    },
  };
}

export class PlayerMaterialLibrary {
  private standardCache = new Map<string, THREE.MeshStandardMaterial>();
  private textureCache = new Map<string, THREE.CanvasTexture>();

  public getStandardMaterial(
    key: string,
    color: number | string,
    roughness: number,
    metalness: number,
  ): THREE.MeshStandardMaterial {
    const existing = this.standardCache.get(key);
    if (existing) return existing;
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      envMapIntensity: 0.55,
    });
    this.standardCache.set(key, mat);
    return mat;
  }

  public getFaceMaterial(skinHex: number, hairHex: number, hasBeard: boolean): THREE.MeshStandardMaterial {
    const key = `face_${skinHex}_${hairHex}_${hasBeard ? 1 : 0}`;
    const existing = this.standardCache.get(key);
    if (existing) return existing;

    const tex = createFaceTexture(skinHex, hairHex, hasBeard);
    this.textureCache.set(key, tex);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.62,
      metalness: 0.02,
      envMapIntensity: 0.45,
    });
    this.standardCache.set(key, mat);
    return mat;
  }

  public dispose(): void {
    for (const tex of this.textureCache.values()) tex.dispose();
    this.textureCache.clear();
    for (const mat of this.standardCache.values()) mat.dispose();
    this.standardCache.clear();
  }
}

function getSlotForPlayer(player: PlayerSimData): ModelSlotKey {
  if (player.team === 'home') {
    return player.role === 'GK' ? 'homeGoalkeeper' : 'homeOutfield';
  }
  return player.role === 'GK' ? 'awayGoalkeeper' : 'awayOutfield';
}

function getPlayerAppearanceColors(player: PlayerSimData) {
  const teamInfo = TEAMS[player.team];
  const isAway = player.team === 'away';
  const isGK = player.role === 'GK';
  const jerseyHex = isGK ? teamInfo.gkColor : teamInfo.primaryColor;
  const secondaryHex = isGK ? '#0f172a' : teamInfo.secondaryColor;
  const seed = player.shirtNumber + (isAway ? 3 : 0);
  const skinHex = SKIN_TONES[seed % SKIN_TONES.length];
  const hairHex = HAIR_COLORS[(seed * 2) % HAIR_COLORS.length];
  const bootHex = BOOT_COLORS[seed % BOOT_COLORS.length];
  const hasBeard = seed % 2 === 1;
  return { teamInfo, isAway, isGK, jerseyHex, secondaryHex, skinHex, hairHex, bootHex, hasBeard };
}

export function createPlayerRig(
  player: PlayerSimData,
  assetManager: FootballAssetManager,
  sharedOverlay: SharedOverlayGeometries,
  materialLib: PlayerMaterialLibrary,
): PlayerVisualRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  const divePivot = new THREE.Group();
  bodyPivot.add(divePivot);
  root.add(bodyPivot);

  // Ground Contact Shadow
  const shadow = new THREE.Mesh(sharedOverlay.shadowGeo, sharedOverlay.shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.014;
  root.add(shadow);

  // Tactical Selection Indicator (Dual Ring + Forward Facing Chevron)
  const selectionGroup = new THREE.Group();
  selectionGroup.visible = false;
  const selectionRing = new THREE.Mesh(sharedOverlay.ringGeo, sharedOverlay.ringMat);
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.022;
  const innerRing = new THREE.Mesh(sharedOverlay.innerRingGeo, sharedOverlay.innerRingMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.021;
  const chevron = new THREE.Mesh(sharedOverlay.chevronGeo, sharedOverlay.chevronMat);
  chevron.rotation.x = -Math.PI / 2;
  chevron.position.y = 0.023;
  selectionGroup.add(selectionRing, innerRing, chevron);
  root.add(selectionGroup);

  const colors = getPlayerAppearanceColors(player);
  const slot = getSlotForPlayer(player);
  const cloned = assetManager.cloneForPlayer(slot);

  let mixer: THREE.AnimationMixer | null = null;
  const actions: Partial<Record<AnimationStateKey, THREE.AnimationAction>> = {};
  let jerseyMat: THREE.MeshStandardMaterial | null = null;
  let jerseyTex: THREE.CanvasTexture | null = null;
  let backPrintMat: THREE.MeshStandardMaterial | null = null;
  let backPrintTex: THREE.CanvasTexture | null = null;
  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];

  if (cloned) {
    divePivot.add(cloned.modelRoot);

    if (cloned.hasEmbeddedPbr) {
      // Realistic PBR GLB path: keep embedded skin, eye, hair, cloth normal/bump & albedo maps intact
      const pbrSkinModulations = [0xffffff, 0xfff8f2, 0xfdf3ea, 0xf8ecdf, 0xf4e4d4, 0xfff5ec];
      const pbrHairModulations = [0x3b2a20, 0x1e1b18, 0x5c3c24, 0x825728, 0x111827, 0x473325];
      const pbrBootModulations = [0xf8fafc, 0xfacc15, 0xf43f5e, 0xa3e635, 0xf97316, 0x0f172a];
      const seed = player.shirtNumber + (colors.isAway ? 3 : 0);
      const skinMod = pbrSkinModulations[seed % pbrSkinModulations.length];
      const hairMod = pbrHairModulations[(seed * 2) % pbrHairModulations.length];
      const bootMod = pbrBootModulations[seed % pbrBootModulations.length];

      const resolvePbrMat = (orig: THREE.Material | undefined): { mat: THREE.Material | null; hideMesh?: boolean } => {
        if (!orig) return { mat: null };
        const lower = orig.name.toLowerCase();

        if (lower.includes('glove')) {
          if (!colors.isGK) return { mat: null, hideMesh: true };
          const clonedMat = orig.clone() as THREE.MeshStandardMaterial;
          clonedMat.color.setHex(colors.isAway ? 0x1e293b : 0xf8fafc);
          ownedMaterials.push(clonedMat);
          return { mat: clonedMat };
        }

        if (lower.includes('kit_back_print')) {
          backPrintTex = createBackPrintTexture(player.shirtNumber, player.name);
          backPrintMat = new THREE.MeshStandardMaterial({
            map: backPrintTex,
            transparent: true,
            alphaTest: 0.12,
            roughness: 0.55,
            metalness: 0.02,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          });
          ownedMaterials.push(backPrintMat);
          return { mat: backPrintMat };
        }

        if (lower.includes('kit_chest_crest')) {
          const crestTex = createChestCrestTexture(colors.jerseyHex, colors.secondaryHex);
          ownedTextures.push(crestTex);
          const crestMat = new THREE.MeshStandardMaterial({
            map: crestTex,
            transparent: true,
            alphaTest: 0.12,
            roughness: 0.5,
            metalness: 0.08,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          });
          ownedMaterials.push(crestMat);
          return { mat: crestMat };
        }

        const clonedMat = orig.clone() as THREE.MeshStandardMaterial;
        clonedMat.envMapIntensity = 0.55;
        ownedMaterials.push(clonedMat);

        if (lower.includes('jersey') || lower.includes('shirt')) {
          clonedMat.color.set(colors.jerseyHex);
          jerseyMat = clonedMat;
        } else if (lower.includes('short')) {
          clonedMat.color.set(colors.teamInfo.shortsColor);
        } else if (lower.includes('sock')) {
          clonedMat.color.set(colors.jerseyHex);
        } else if (lower.includes('boot') || lower.includes('shoe') || lower.includes('cleat')) {
          clonedMat.color.setHex(bootMod);
          clonedMat.roughness = 0.34;
          clonedMat.metalness = 0.12;
        } else if (lower.includes('face_skin') || lower.includes('skin')) {
          clonedMat.color.setHex(skinMod);
          clonedMat.roughness = 0.58;
        } else if (lower.includes('hair') || lower.includes('eyebrow') || lower.includes('eyelash')) {
          clonedMat.color.setHex(hairMod);
          clonedMat.alphaTest = 0.32;
          clonedMat.transparent = false;
          clonedMat.depthWrite = true;
          clonedMat.side = THREE.DoubleSide;
        } else if (lower.includes('high-poly') || lower.includes('eye')) {
          clonedMat.roughness = 0.12;
          clonedMat.metalness = 0.05;
        }

        return { mat: clonedMat };
      };

      for (const sm of cloned.skinnedMeshes) {
        if (Array.isArray(sm.material)) {
          let allHidden = true;
          sm.material = sm.material.map((orig) => {
            const res = resolvePbrMat(orig);
            if (!res.hideMesh) allHidden = false;
            return res.mat ?? orig;
          });
          if (allHidden) sm.visible = false;
        } else {
          const res = resolvePbrMat(sm.material);
          if (res.hideMesh) {
            sm.visible = false;
          } else if (res.mat) {
            sm.material = res.mat;
          }
        }
      }
    } else {
      // Legacy fallback path for untextured footballer_rig.glb slots
      jerseyTex = createJerseyTexture(
        colors.jerseyHex,
        colors.secondaryHex,
        player.shirtNumber,
        player.name,
        colors.isAway,
      );
      jerseyMat = new THREE.MeshStandardMaterial({
        map: jerseyTex,
        roughness: 0.65,
        metalness: 0.04,
        envMapIntensity: 0.55,
      });

      const shortsMat = materialLib.getStandardMaterial(
        `shorts_${colors.teamInfo.shortsColor}`,
        colors.teamInfo.shortsColor,
        0.68,
        0.04,
      );
      const socksMat = materialLib.getStandardMaterial(
        `socks_${colors.jerseyHex}`,
        colors.jerseyHex,
        0.72,
        0.02,
      );
      const bootsMat = materialLib.getStandardMaterial(
        `boots_${colors.bootHex}`,
        colors.bootHex,
        0.34,
        0.14,
      );
      const skinMat = materialLib.getStandardMaterial(
        `skin_${colors.skinHex}`,
        colors.skinHex,
        0.62,
        0.02,
      );
      const faceMat = materialLib.getFaceMaterial(colors.skinHex, colors.hairHex, colors.hasBeard);
      const hairMat = materialLib.getStandardMaterial(
        `hair_${colors.hairHex}`,
        colors.hairHex,
        0.78,
        0.05,
      );
      const gloveMat = materialLib.getStandardMaterial(
        `glove_${colors.isAway ? 'away' : 'home'}`,
        colors.isAway ? 0x0f172a : 0xf8fafc,
        0.42,
        0.05,
      );

      const resolveMat = (matName: string): { mat: THREE.Material | null; hideMesh?: boolean } => {
        const lower = matName.toLowerCase();
        if (lower.includes('jersey') || lower.includes('shirt') || lower.includes('torso')) {
          return { mat: jerseyMat };
        }
        if (lower.includes('short')) return { mat: shortsMat };
        if (lower.includes('sock')) return { mat: socksMat };
        if (lower.includes('boot') || lower.includes('shoe') || lower.includes('cleat')) return { mat: bootsMat };
        if (lower.includes('face') || lower.includes('head')) return { mat: faceMat };
        if (lower.includes('hair')) return { mat: hairMat };
        if (lower.includes('glove')) {
          return colors.isGK ? { mat: gloveMat } : { mat: null, hideMesh: true };
        }
        if (lower.includes('skin') || lower.includes('body')) return { mat: skinMat };
        return { mat: null };
      };

      for (const sm of cloned.skinnedMeshes) {
        if (Array.isArray(sm.material)) {
          sm.material = sm.material.map((orig) => {
            const resolved = resolveMat(orig?.name || '');
            return resolved.mat ?? orig;
          });
        } else {
          const resolved = resolveMat(sm.material?.name || '');
          if (resolved.hideMesh) {
            sm.visible = false;
          } else if (resolved.mat) {
            sm.material = resolved.mat;
          }
        }
      }
    }

    // Bind AnimationMixer and initialize all 11 skeletal AnimationActions
    mixer = new THREE.AnimationMixer(cloned.rigScene);
    const continuousStates: AnimationStateKey[] = [
      'Idle',
      'Walk',
      'Run',
      'Sprint',
      'Turn',
      'Goal_Celebration',
    ];
    for (const key of continuousStates) {
      const clip = cloned.clips[key];
      if (clip) {
        const act = mixer.clipAction(clip);
        act.setLoop(THREE.LoopRepeat, Infinity);
        act.enabled = true;
        act.setEffectiveWeight(key === 'Idle' ? 1 : 0);
        act.play();
        actions[key] = act;
      }
    }

    const oneShotStates: AnimationStateKey[] = ['Shoot', 'Pass', 'Tackle', 'Jump', 'GK_Dive'];
    for (const key of oneShotStates) {
      const clip = cloned.clips[key];
      if (clip) {
        const act = mixer.clipAction(clip);
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = false;
        act.enabled = true;
        act.setEffectiveWeight(0);
        actions[key] = act;
      }
    }
  }

  root.position.set(player.x, 0, player.z);
  bodyPivot.rotation.y = player.facing;

  const rig: PlayerVisualRig = {
    root,
    bodyPivot,
    divePivot,
    selectionGroup,
    selectionRing,
    model: cloned,
    mixer,
    actions,
    jerseyMat,
    jerseyTex,
    backPrintMat,
    backPrintTex,
    ownedMaterials,
    ownedTextures,
    prevFacing: player.facing,
    prevKickTimer: 0,
    prevTackleCooldown: 0,
    jumpCooldown: 0,
    diveCooldown: 0,
    diveTilt: 1,
    activeOneShot: null,
    oneShotRemaining: 0,
    smoothedTurnBank: 0,
    locoWeights: {
      Idle: 1,
      Walk: 0,
      Run: 0,
      Sprint: 0,
      Turn: 0,
      Goal_Celebration: 0,
    },
    updateJerseyAppearance: (updatedPlayer: PlayerSimData) => {
      if (rig.backPrintMat) {
        const nextPrint = createBackPrintTexture(updatedPlayer.shirtNumber, updatedPlayer.name);
        const oldPrint = rig.backPrintTex;
        rig.backPrintTex = nextPrint;
        rig.backPrintMat.map = nextPrint;
        rig.backPrintMat.needsUpdate = true;
        oldPrint?.dispose();
        return;
      }
      if (!rig.jerseyMat) return;
      const updatedColors = getPlayerAppearanceColors(updatedPlayer);
      const nextTex = createJerseyTexture(
        updatedColors.jerseyHex,
        updatedColors.secondaryHex,
        updatedPlayer.shirtNumber,
        updatedPlayer.name,
        updatedColors.isAway,
      );
      const oldTex = rig.jerseyTex;
      rig.jerseyTex = nextTex;
      rig.jerseyMat.map = nextTex;
      rig.jerseyMat.needsUpdate = true;
      oldTex?.dispose();
    },
    dispose: () => {
      if (rig.mixer && rig.model) {
        rig.mixer.stopAllAction();
        rig.mixer.uncacheRoot(rig.model.rigScene);
      }
      rig.jerseyTex?.dispose();
      rig.backPrintTex?.dispose();
      if (!rig.model?.hasEmbeddedPbr) {
        rig.jerseyMat?.dispose();
      }
      for (const tex of rig.ownedTextures) tex.dispose();
      for (const mat of rig.ownedMaterials) mat.dispose();
    },
  };

  return rig;
}

function triggerOneShot(
  rig: PlayerVisualRig,
  key: AnimationStateKey,
  durationFallback: number,
  fadeInTime = 0.06,
): void {
  const action = rig.actions[key];
  if (!action) return;

  if (rig.activeOneShot && rig.activeOneShot !== key) {
    rig.actions[rig.activeOneShot]?.fadeOut(0.10);
  }

  action.enabled = true;
  action.reset();
  action.setEffectiveTimeScale(1);
  action.setEffectiveWeight(1);
  action.fadeIn(fadeInTime);
  action.play();

  rig.activeOneShot = key;
  rig.oneShotRemaining = action.getClip().duration || durationFallback;
}

export function updatePlayerRigVisual(
  rig: PlayerVisualRig,
  player: PlayerSimData,
  state: PlayerVisualStateInput,
): void {
  const dt = Math.max(0.001, state.dt);

  // Sync strictly with simulation world position & facing
  rig.root.position.set(player.x, 0, player.z);
  rig.bodyPivot.rotation.y = player.facing;

  // Turning angular velocity & subtle banking lean
  let faceDelta = player.facing - rig.prevFacing;
  while (faceDelta > Math.PI) faceDelta -= Math.PI * 2;
  while (faceDelta < -Math.PI) faceDelta += Math.PI * 2;
  rig.prevFacing = player.facing;

  const turnRate = Math.abs(faceDelta) / dt;
  const targetBank = Math.max(-0.22, Math.min(0.22, -faceDelta * 1.6));
  rig.smoothedTurnBank += (targetBank - rig.smoothedTurnBank) * (1 - Math.exp(-14 * dt));
  rig.bodyPivot.rotation.z = rig.smoothedTurnBank;

  // Selection ring & facing chevron
  rig.selectionGroup.visible = state.isControlled;
  if (state.isControlled) {
    rig.selectionGroup.rotation.y = player.facing;
    const scalePulse = 1 + Math.sin(state.timeNow * 4.5) * 0.045;
    rig.selectionRing.scale.set(scalePulse, scalePulse, 1);
  }

  if (!rig.mixer) return;

  if (rig.jumpCooldown > 0) rig.jumpCooldown = Math.max(0, rig.jumpCooldown - dt);
  if (rig.diveCooldown > 0) rig.diveCooldown = Math.max(0, rig.diveCooldown - dt);

  const speed = Math.hypot(player.vx, player.vz);
  const distToBall = Math.hypot(state.ballX - player.x, state.ballZ - player.z);

  // 1. Trigger One-Shot Football Action Animations (Shoot, Pass, Tackle, Jump, GK_Dive)
  const kickJustStarted = player.kickTimer > 0 && player.kickTimer > rig.prevKickTimer + 0.05;
  rig.prevKickTimer = player.kickTimer;

  const tackleJustStarted =
    player.tackleCooldown > 1.72 && rig.prevTackleCooldown <= 1.72;
  rig.prevTackleCooldown = player.tackleCooldown;

  if (state.isGoalCelebration && state.celebratingTeam === player.team) {
    if (rig.activeOneShot) {
      rig.actions[rig.activeOneShot]?.fadeOut(0.15);
      rig.activeOneShot = null;
      rig.oneShotRemaining = 0;
    }
  } else if (kickJustStarted) {
    const isShoot = state.kickKind === 'shoot' || (state.kickKind == null && player.kickTimer >= 0.255);
    triggerOneShot(rig, isShoot ? 'Shoot' : 'Pass', isShoot ? 0.55 : 0.42, 0.05);
  } else if (tackleJustStarted) {
    triggerOneShot(rig, 'Tackle', 0.60, 0.05);
  } else if (
    player.role === 'GK' &&
    rig.diveCooldown <= 0 &&
    !rig.activeOneShot &&
    ((player.team === 'home' && state.ballVx < -6.2 && state.ballX < -10) ||
      (player.team === 'away' && state.ballVx > 6.2 && state.ballX > 10)) &&
    distToBall < 6.8 &&
    Math.abs(state.ballZ - player.z) > 0.65
  ) {
    // Bank toward the side of the incoming shot relative to GK facing
    const relX = state.ballX - player.x;
    const relZ = state.ballZ - player.z;
    const localSide = relX * Math.cos(player.facing) - relZ * Math.sin(player.facing);
    rig.diveTilt = localSide >= 0 ? -1 : 1;
    rig.diveCooldown = 1.3;
    triggerOneShot(rig, 'GK_Dive', 0.72, 0.04);
  } else if (
    player.role !== 'GK' &&
    rig.jumpCooldown <= 0 &&
    !rig.activeOneShot &&
    distToBall < 1.85 &&
    state.ballY > 1.18 &&
    state.ballY < 2.45
  ) {
    rig.jumpCooldown = 1.15;
    triggerOneShot(rig, 'Jump', 0.65, 0.06);
  }

  // Track active one-shot countdown & fade-out tail
  let oneShotBlend = 0;
  if (rig.activeOneShot) {
    rig.oneShotRemaining -= dt;
    if (rig.oneShotRemaining <= 0.14 && rig.oneShotRemaining > 0) {
      rig.actions[rig.activeOneShot]?.fadeOut(0.14);
    }
    if (rig.oneShotRemaining <= 0) {
      rig.activeOneShot = null;
      rig.oneShotRemaining = 0;
    } else {
      oneShotBlend = Math.min(1, rig.oneShotRemaining / 0.14);
    }
  }

  // Subtle dive orientation alignment during GK_Dive
  rig.divePivot.rotation.z =
    rig.activeOneShot === 'GK_Dive'
      ? (rig.diveTilt < 0 ? 0.18 : -0.18) * oneShotBlend
      : rig.divePivot.rotation.z * Math.exp(-12 * dt);

  // 2. Compute Target Locomotion & Celebration Blend Weights
  let targetIdle = 0;
  let targetWalk = 0;
  let targetRun = 0;
  let targetSprint = 0;
  let targetTurn = 0;
  let targetCelebrate = 0;

  if (state.isGoalCelebration && state.celebratingTeam === player.team) {
    targetCelebrate = 1;
  } else {
    if (speed <= 0.35) {
      targetIdle = 1;
    } else if (speed <= 3.8) {
      const t = (speed - 0.35) / 3.45;
      targetIdle = 1 - t;
      targetWalk = t;
      if (rig.actions.Walk) rig.actions.Walk.setEffectiveTimeScale(0.78 + t * 0.42);
    } else if (speed <= 7.8) {
      const t = (speed - 3.8) / 4.0;
      targetWalk = 1 - t;
      targetRun = t;
      if (rig.actions.Run) rig.actions.Run.setEffectiveTimeScale(0.88 + t * 0.32);
    } else {
      const t = Math.min(1, (speed - 7.8) / 2.6);
      targetRun = 1 - t;
      targetSprint = t;
      if (rig.actions.Sprint) rig.actions.Sprint.setEffectiveTimeScale(0.95 + t * 0.22);
    }

    if (speed > 1.2 && turnRate > 2.2) {
      targetTurn = Math.min(0.62, (turnRate - 2.2) * 0.22);
      const locoRemain = 1 - targetTurn;
      targetIdle *= locoRemain;
      targetWalk *= locoRemain;
      targetRun *= locoRemain;
      targetSprint *= locoRemain;
    }
  }

  // Damp weights smoothly and reduce base locomotion during crisp one-shot strikes/dives
  const blendAlpha = 1 - Math.exp(-11 * dt);
  const locoAttenuation = 1 - oneShotBlend * 0.85;

  const targets: Record<keyof PlayerVisualRig['locoWeights'], number> = {
    Idle: targetIdle * locoAttenuation,
    Walk: targetWalk * locoAttenuation,
    Run: targetRun * locoAttenuation,
    Sprint: targetSprint * locoAttenuation,
    Turn: targetTurn * locoAttenuation,
    Goal_Celebration: targetCelebrate,
  };

  for (const key of Object.keys(targets) as Array<keyof PlayerVisualRig['locoWeights']>) {
    rig.locoWeights[key] += (targets[key] - rig.locoWeights[key]) * blendAlpha;
    rig.actions[key]?.setEffectiveWeight(rig.locoWeights[key]);
  }

  rig.mixer.update(dt);
}
