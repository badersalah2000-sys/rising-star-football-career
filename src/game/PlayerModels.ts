import * as THREE from 'three';
import { PlayerSimData } from './MatchManager';
import { PITCH_CONFIG, TEAMS } from './types';

export interface SharedPlayerGeometries {
  shadowGeo: THREE.PlaneGeometry;
  ringGeo: THREE.RingGeometry;
  innerRingGeo: THREE.RingGeometry;
  chevronGeo: THREE.ShapeGeometry;
  pelvisGeo: THREE.CylinderGeometry;
  shortsLegGeo: THREE.CylinderGeometry;
  torsoGeo: THREE.LatheGeometry;
  collarGeo: THREE.TorusGeometry;
  neckGeo: THREE.CylinderGeometry;
  headGeo: THREE.SphereGeometry;
  earGeo: THREE.SphereGeometry;
  hairCapGeo: THREE.SphereGeometry;
  hairTopGeo: THREE.BoxGeometry;
  hairPuffGeo: THREE.SphereGeometry;
  headbandGeo: THREE.TorusGeometry;
  thighGeo: THREE.CylinderGeometry;
  shinGeo: THREE.CylinderGeometry;
  sockCuffGeo: THREE.CylinderGeometry;
  bootUpperGeo: THREE.BoxGeometry;
  bootToeGeo: THREE.SphereGeometry;
  bootSoleGeo: THREE.BoxGeometry;
  studGeo: THREE.CylinderGeometry;
  shoulderCapGeo: THREE.SphereGeometry;
  sleeveGeo: THREE.CylinderGeometry;
  forearmGeo: THREE.CylinderGeometry;
  wristTapeGeo: THREE.CylinderGeometry;
  handGeo: THREE.SphereGeometry;
  gkGloveGeo: THREE.BoxGeometry;
  dispose: () => void;
}

export interface PlayerVisualRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftHipPivot: THREE.Group;
  rightHipPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightKneePivot: THREE.Group;
  leftShoulderPivot: THREE.Group;
  rightShoulderPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  selectionGroup: THREE.Group;
  selectionRing: THREE.Mesh;
  prevFacing: number;
  smoothedTurnBank: number;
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

  // Base fabric color
  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, w, h);

  // Vertical athletic jacquard stripes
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

  // Shoulder yoke & hem trim
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(0, 0, w, 28);
  ctx.fillRect(0, h - 20, w, 20);

  // Subtle fabric weave micro-lines
  ctx.fillStyle = 'rgba(0, 0, 0, 0.05)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 1);
  }

  // Front Chest Details (LatheGeometry u=0 / u=1 wraps across x=0 and x=512 -> +Z Front!)
  // Draw diagonal chest sash + geometric club badge near left chest (x ~ 42, wrapped)
  ctx.fillStyle = secondaryHex;
  ctx.globalAlpha = 0.22;
  ctx.fillRect(0, 185, 85, 58);
  ctx.fillRect(w - 85, 185, 85, 58);
  ctx.globalAlpha = 1.0;

  // Front crest emblem on left chest (x = 46)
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

  // Front miniature chest number on right chest (x = 466)
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 32px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(number), 466, 134);

  // Back of Jersey (u = 0.5 -> x = 256 -> -Z Back, facing broadcast chase camera!)
  const surname = (playerName.split(' ').pop() || playerName).toUpperCase().slice(0, 11);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = 5;
  ctx.font = '800 34px "Barlow Condensed", sans-serif';
  ctx.strokeText(surname, 256, 108);
  ctx.fillText(surname, 256, 108);

  // Large crisp squad number on back
  ctx.font = '900 176px "Barlow Condensed", sans-serif';
  ctx.lineWidth = 11;
  ctx.strokeText(String(number), 256, 265);
  ctx.fillText(String(number), 256, 265);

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

  // Subtle cheekbone & jawline contour shading around front (u=0.5 -> x=128)
  const cheekGrad = ctx.createRadialGradient(128, 128, 12, 128, 136, 78);
  cheekGrad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  cheekGrad.addColorStop(0.7, 'rgba(0, 0, 0, 0.0)');
  cheekGrad.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
  ctx.fillStyle = cheekGrad;
  ctx.fillRect(0, 0, size, size);

  // Back of neck/hairline blend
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

  // Eyes (sclera + iris + pupil)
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

  // Nose bridge shadow
  ctx.fillStyle = shadowCss;
  ctx.beginPath();
  ctx.moveTo(128, 120);
  ctx.lineTo(133, 144);
  ctx.lineTo(123, 144);
  ctx.closePath();
  ctx.fill();

  // Athletic beard/stubble on some players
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

  // Pearl-white match leather base
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);

  bCtx.fillStyle = '#d4d4d4';
  bCtx.fillRect(0, 0, w, h);

  // Subtle polyurethane dimple grain
  bCtx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  for (let i = 0; i < 6500; i++) {
    bCtx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }

  // Modern aerodynamic championship panels + stitched seams
  const cols = 6;
  const rows = 3;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = (c + (r % 2 === 0 ? 0.25 : 0.75)) * (w / cols);
      const cy = (r + 0.5) * (h / rows);
      const rad = 46;

      // Dark midnight pentagon/chevron motif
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

      // Gold & electric-blue aerodynamic accent border
      ctx.strokeStyle = (r + c) % 2 === 0 ? '#facc15' : '#38bdf8';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Recessed seam groove on bump map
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

  // Continuous speed seam lines connecting panels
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

export function createSharedPlayerGeometries(): SharedPlayerGeometries {
  const shadowGeo = new THREE.PlaneGeometry(1.22, 1.22);
  const ringGeo = new THREE.RingGeometry(0.56, 0.68, 32);
  const innerRingGeo = new THREE.RingGeometry(0.46, 0.50, 32);

  // Forward directional tactical chevron pointing +Z in local XZ plane
  const chevronShape = new THREE.Shape();
  chevronShape.moveTo(0, 0.92);
  chevronShape.lineTo(0.16, 0.72);
  chevronShape.lineTo(0, 0.78);
  chevronShape.lineTo(-0.16, 0.72);
  chevronShape.closePath();
  const chevronGeo = new THREE.ShapeGeometry(chevronShape);

  const pelvisGeo = new THREE.CylinderGeometry(0.185, 0.19, 0.16, 14);
  const shortsLegGeo = new THREE.CylinderGeometry(0.102, 0.095, 0.22, 12);

  // Sculpted athletic V-tapered torso (waist -> ribcage -> broad chest -> shoulders)
  const torsoProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.175, 0.02),
    new THREE.Vector2(0.172, 0.14),
    new THREE.Vector2(0.205, 0.30),
    new THREE.Vector2(0.242, 0.44),
    new THREE.Vector2(0.225, 0.53),
    new THREE.Vector2(0.105, 0.57),
    new THREE.Vector2(0.0, 0.57),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoProfile, 18);
  const collarGeo = new THREE.TorusGeometry(0.088, 0.02, 8, 18);
  const neckGeo = new THREE.CylinderGeometry(0.064, 0.074, 0.12, 12);

  // phiStart = -Math.PI/2 places u=0.5 squarely at +Z (front face)
  const headGeo = new THREE.SphereGeometry(0.132, 20, 16, -Math.PI / 2, Math.PI * 2);
  const earGeo = new THREE.SphereGeometry(0.03, 8, 8);
  const hairCapGeo = new THREE.SphereGeometry(0.14, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.54);
  const hairTopGeo = new THREE.BoxGeometry(0.16, 0.06, 0.19);
  const hairPuffGeo = new THREE.SphereGeometry(0.082, 10, 8);
  const headbandGeo = new THREE.TorusGeometry(0.135, 0.015, 8, 22);

  const thighGeo = new THREE.CylinderGeometry(0.088, 0.072, 0.40, 12);
  const shinGeo = new THREE.CylinderGeometry(0.068, 0.052, 0.39, 12);
  const sockCuffGeo = new THREE.CylinderGeometry(0.073, 0.071, 0.055, 12);
  const bootUpperGeo = new THREE.BoxGeometry(0.105, 0.078, 0.19);
  const bootToeGeo = new THREE.SphereGeometry(0.052, 10, 8);
  const bootSoleGeo = new THREE.BoxGeometry(0.11, 0.022, 0.245);
  const studGeo = new THREE.CylinderGeometry(0.01, 0.008, 0.014, 6);

  const shoulderCapGeo = new THREE.SphereGeometry(0.08, 10, 8);
  const sleeveGeo = new THREE.CylinderGeometry(0.07, 0.062, 0.24, 12);
  const forearmGeo = new THREE.CylinderGeometry(0.056, 0.044, 0.23, 10);
  const wristTapeGeo = new THREE.CylinderGeometry(0.048, 0.046, 0.045, 10);
  const handGeo = new THREE.SphereGeometry(0.048, 10, 8);
  const gkGloveGeo = new THREE.BoxGeometry(0.078, 0.095, 0.065);

  const all: THREE.BufferGeometry[] = [
    shadowGeo,
    ringGeo,
    innerRingGeo,
    chevronGeo,
    pelvisGeo,
    shortsLegGeo,
    torsoGeo,
    collarGeo,
    neckGeo,
    headGeo,
    earGeo,
    hairCapGeo,
    hairTopGeo,
    hairPuffGeo,
    headbandGeo,
    thighGeo,
    shinGeo,
    sockCuffGeo,
    bootUpperGeo,
    bootToeGeo,
    bootSoleGeo,
    studGeo,
    shoulderCapGeo,
    sleeveGeo,
    forearmGeo,
    wristTapeGeo,
    handGeo,
    gkGloveGeo,
  ];

  return {
    shadowGeo,
    ringGeo,
    innerRingGeo,
    chevronGeo,
    pelvisGeo,
    shortsLegGeo,
    torsoGeo,
    collarGeo,
    neckGeo,
    headGeo,
    earGeo,
    hairCapGeo,
    hairTopGeo,
    hairPuffGeo,
    headbandGeo,
    thighGeo,
    shinGeo,
    sockCuffGeo,
    bootUpperGeo,
    bootToeGeo,
    bootSoleGeo,
    studGeo,
    shoulderCapGeo,
    sleeveGeo,
    forearmGeo,
    wristTapeGeo,
    handGeo,
    gkGloveGeo,
    dispose: () => {
      for (const g of all) g.dispose();
    },
  };
}

export function createPlayerRig(
  player: PlayerSimData,
  shared: SharedPlayerGeometries,
): PlayerVisualRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const teamCfg = TEAMS[player.team];
  const isGK = player.role === 'GK';
  const jerseyHex = isGK ? teamCfg.gkColor : teamCfg.primaryColor;
  const accentHex = isGK ? '#0f172a' : teamCfg.secondaryColor;

  const seed = player.shirtNumber + (player.team === 'away' ? 3 : 0);
  const skinColor = SKIN_TONES[seed % SKIN_TONES.length];
  const hairColor = HAIR_COLORS[(player.shirtNumber * 2 + (player.team === 'away' ? 1 : 0)) % HAIR_COLORS.length];
  const bootColor = isGK ? 0xf8fafc : BOOT_COLORS[seed % BOOT_COLORS.length];
  const hairStyle = seed % 4;
  const hasBeard = seed % 3 === 1;
  const hasWristTape = !isGK && seed % 2 === 0;

  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColor,
    roughness: 0.62,
    metalness: 0.02,
  });
  const faceTex = createFaceTexture(skinColor, hairColor, hasBeard);
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.6,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: hairColor,
    roughness: 0.86,
    metalness: 0.04,
  });
  const jerseyTex = createJerseyTexture(
    jerseyHex,
    accentHex,
    player.shirtNumber,
    player.name,
    player.team === 'away',
  );
  const jerseyMat = new THREE.MeshPhysicalMaterial({
    map: jerseyTex,
    roughness: 0.72,
    metalness: 0.04,
    sheen: 0.38,
    sheenRoughness: 0.68,
    sheenColor: new THREE.Color(0xffffff),
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.55,
    metalness: 0.05,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: teamCfg.shortsColor,
    roughness: 0.76,
    metalness: 0.04,
  });
  const sockMat = new THREE.MeshStandardMaterial({
    color: jerseyHex,
    roughness: 0.7,
    metalness: 0.04,
  });
  const sockBandMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.62,
    metalness: 0.05,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: bootColor,
    roughness: 0.24,
    metalness: 0.18,
  });
  const soleMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.35,
    metalness: 0.3,
  });
  const tapeMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.82,
    metalness: 0.02,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    color: isGK ? 0xf8fafc : skinColor,
    roughness: 0.42,
    metalness: 0.05,
  });

  disposables.push(
    skinMat,
    faceTex,
    faceMat,
    hairMat,
    jerseyTex,
    jerseyMat,
    collarMat,
    shortsMat,
    sockMat,
    sockBandMat,
    bootMat,
    soleMat,
    tapeMat,
    gloveMat,
  );

  // 1. Soft Contact Shadow
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const contactShadow = new THREE.Mesh(shared.shadowGeo, shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  root.add(contactShadow);
  disposables.push(shadowTex, shadowMat);

  // 2. EA FC-Style Dual-Ring Selection Cursor + Facing Chevron
  const selectionGroup = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const selectionRing = new THREE.Mesh(shared.ringGeo, ringMat);
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.024;

  const innerRing = new THREE.Mesh(shared.innerRingGeo, innerRingMat);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.024;

  const chevron = new THREE.Mesh(shared.chevronGeo, ringMat);
  chevron.rotation.x = -Math.PI / 2;
  chevron.position.y = 0.025;

  selectionGroup.add(selectionRing, innerRing, chevron);
  selectionGroup.visible = false;
  root.add(selectionGroup);
  disposables.push(ringMat, innerRingMat);

  // 3. Pelvis / Shorts Waist (centered around y = 0.91)
  const pelvis = new THREE.Mesh(shared.pelvisGeo, shortsMat);
  pelvis.position.y = 0.91;
  pelvis.castShadow = true;
  bodyPivot.add(pelvis);

  // 4. Sculpted Torso, Collar Trim & Neck (y = 0.94 .. 1.56)
  const torso = new THREE.Mesh(shared.torsoGeo, jerseyMat);
  torso.position.y = 0.94;
  torso.castShadow = true;
  bodyPivot.add(torso);

  const collar = new THREE.Mesh(shared.collarGeo, collarMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.50;
  bodyPivot.add(collar);

  const neck = new THREE.Mesh(shared.neckGeo, skinMat);
  neck.position.y = 1.52;
  neck.castShadow = true;
  bodyPivot.add(neck);

  // 5. Head Pivot (Face Texture, Ears, 4 Distinct 3D Hairstyles)
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.55, 0);
  bodyPivot.add(headPivot);

  const head = new THREE.Mesh(shared.headGeo, faceMat);
  head.position.y = 0.125;
  head.castShadow = true;
  headPivot.add(head);

  for (const xSide of [-1, 1]) {
    const ear = new THREE.Mesh(shared.earGeo, skinMat);
    ear.scale.set(0.55, 1.0, 0.78);
    ear.position.set(xSide * 0.132, 0.12, -0.005);
    headPivot.add(ear);
  }

  // Hairstyle variations
  const hairCap = new THREE.Mesh(shared.hairCapGeo, hairMat);
  hairCap.position.set(0, 0.132, -0.012);
  hairCap.rotation.x = -0.22;
  headPivot.add(hairCap);

  if (hairStyle === 1) {
    // Textured swept quiff / undercut
    const quiff = new THREE.Mesh(shared.hairTopGeo, hairMat);
    quiff.position.set(0, 0.255, 0.02);
    quiff.rotation.x = -0.18;
    headPivot.add(quiff);
  } else if (hairStyle === 2) {
    // Curly / textured afro crown
    const offsets: Array<[number, number, number]> = [
      [0, 0.26, 0],
      [-0.07, 0.235, 0.02],
      [0.07, 0.235, 0.02],
      [0, 0.23, -0.07],
    ];
    for (const [hx, hy, hz] of offsets) {
      const puff = new THREE.Mesh(shared.hairPuffGeo, hairMat);
      puff.position.set(hx, hy, hz);
      headPivot.add(puff);
    }
  } else if (hairStyle === 3) {
    // Swept back + athletic headband
    const band = new THREE.Mesh(shared.headbandGeo, collarMat);
    band.rotation.x = Math.PI / 2 - 0.14;
    band.position.set(0, 0.185, 0);
    headPivot.add(band);

    const backFlow = new THREE.Mesh(shared.hairTopGeo, hairMat);
    backFlow.scale.set(0.95, 1.15, 0.9);
    backFlow.position.set(0, 0.215, -0.055);
    backFlow.rotation.x = 0.28;
    headPivot.add(backFlow);
  }

  // 6. Articulated Legs (Hip -> Shorts Leg -> Thigh -> Knee Pivot -> Calf/Sock -> Studded Boot)
  const buildLeg = (xOffset: number) => {
    const hipPivot = new THREE.Group();
    hipPivot.position.set(xOffset, 0.88, 0);

    const shortsSleeve = new THREE.Mesh(shared.shortsLegGeo, shortsMat);
    shortsSleeve.position.y = -0.10;
    shortsSleeve.castShadow = true;

    const thigh = new THREE.Mesh(shared.thighGeo, skinMat);
    thigh.position.y = -0.20;
    thigh.castShadow = true;

    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.40, 0);

    const shin = new THREE.Mesh(shared.shinGeo, sockMat);
    shin.position.y = -0.195;
    shin.castShadow = true;

    const sockCuff = new THREE.Mesh(shared.sockCuffGeo, sockBandMat);
    sockCuff.position.y = -0.035;

    // Multi-part football boot seated flush at y = -0.48 (world y = 0.88 - 0.40 - 0.48 = 0.00)
    const bootUpper = new THREE.Mesh(shared.bootUpperGeo, bootMat);
    bootUpper.position.set(0, -0.425, 0.025);
    bootUpper.castShadow = true;

    const bootToe = new THREE.Mesh(shared.bootToeGeo, bootMat);
    bootToe.scale.set(1.0, 0.72, 1.2);
    bootToe.position.set(0, -0.436, 0.115);
    bootToe.castShadow = true;

    const bootSole = new THREE.Mesh(shared.bootSoleGeo, soleMat);
    bootSole.position.set(0, -0.468, 0.045);

    for (const sz of [-0.04, 0.11]) {
      for (const sx of [-0.032, 0.032]) {
        const stud = new THREE.Mesh(shared.studGeo, soleMat);
        stud.position.set(sx, -0.478, sz);
        kneePivot.add(stud);
      }
    }

    kneePivot.add(shin, sockCuff, bootUpper, bootToe, bootSole);
    hipPivot.add(shortsSleeve, thigh, kneePivot);
    bodyPivot.add(hipPivot);

    return { hipPivot, kneePivot };
  };

  const leftLeg = buildLeg(-0.112);
  const rightLeg = buildLeg(0.112);

  // 7. Articulated Arms (Shoulder -> Sleeve -> Elbow Pivot -> Forearm -> Wrist Tape -> Hand/GK Glove)
  const buildArm = (xOffset: number) => {
    const shoulderPivot = new THREE.Group();
    shoulderPivot.position.set(xOffset, 1.43, 0);

    const shoulderCap = new THREE.Mesh(shared.shoulderCapGeo, jerseyMat);
    shoulderCap.castShadow = true;

    const sleeve = new THREE.Mesh(shared.sleeveGeo, jerseyMat);
    sleeve.position.y = -0.12;
    sleeve.castShadow = true;

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(0, -0.24, 0);

    const forearm = new THREE.Mesh(shared.forearmGeo, skinMat);
    forearm.position.y = -0.115;
    forearm.castShadow = true;

    if (hasWristTape) {
      const tape = new THREE.Mesh(shared.wristTapeGeo, tapeMat);
      tape.position.y = -0.21;
      elbowPivot.add(tape);
    }

    if (isGK) {
      const glove = new THREE.Mesh(shared.gkGloveGeo, gloveMat);
      glove.position.set(0, -0.26, 0.01);
      glove.castShadow = true;
      elbowPivot.add(glove);
    } else {
      const hand = new THREE.Mesh(shared.handGeo, gloveMat);
      hand.scale.set(0.82, 1.15, 0.72);
      hand.position.set(0, -0.255, 0.008);
      elbowPivot.add(hand);
    }

    elbowPivot.add(forearm);
    shoulderPivot.add(shoulderCap, sleeve, elbowPivot);
    bodyPivot.add(shoulderPivot);

    return { shoulderPivot, elbowPivot };
  };

  const leftArm = buildArm(-0.265);
  const rightArm = buildArm(0.265);

  return {
    root,
    bodyPivot,
    headPivot,
    leftHipPivot: leftLeg.hipPivot,
    rightHipPivot: rightLeg.hipPivot,
    leftKneePivot: leftLeg.kneePivot,
    rightKneePivot: rightLeg.kneePivot,
    leftShoulderPivot: leftArm.shoulderPivot,
    rightShoulderPivot: rightArm.shoulderPivot,
    leftElbowPivot: leftArm.elbowPivot,
    rightElbowPivot: rightArm.elbowPivot,
    selectionGroup,
    selectionRing,
    prevFacing: player.facing,
    smoothedTurnBank: 0,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export function updatePlayerRigVisual(
  rig: PlayerVisualRig,
  player: PlayerSimData,
  isControlled: boolean,
  timeNow: number,
  isGoalCelebration = false,
  celebratingTeam: 'home' | 'away' | null = null,
): void {
  rig.root.position.set(player.x, 0, player.z);
  rig.bodyPivot.rotation.y = player.facing;

  // Turning angular velocity banking into sharp cuts
  let faceDelta = player.facing - rig.prevFacing;
  while (faceDelta > Math.PI) faceDelta -= Math.PI * 2;
  while (faceDelta < -Math.PI) faceDelta += Math.PI * 2;
  rig.prevFacing = player.facing;
  const targetBank = Math.max(-0.24, Math.min(0.24, -faceDelta * 1.8));
  rig.smoothedTurnBank += (targetBank - rig.smoothedTurnBank) * 0.22;
  rig.bodyPivot.rotation.z = rig.smoothedTurnBank;
  rig.headPivot.rotation.y = -rig.smoothedTurnBank * 0.9;

  // Selection cursor (ring + facing directional chevron)
  rig.selectionGroup.visible = isControlled;
  if (isControlled) {
    rig.selectionGroup.rotation.y = player.facing;
    const scalePulse = 1 + Math.sin(timeNow * 4.5) * 0.045;
    rig.selectionRing.scale.set(scalePulse, scalePulse, 1);
  }

  const speed = Math.hypot(player.vx, player.vz);
  const speedNorm = Math.min(1, speed / 9.5);
  const isSprinting = speed > 7.8;

  // 1. Goal Celebration Animation
  if (isGoalCelebration && celebratingTeam === player.team) {
    const phase = timeNow * 7.5 + player.shirtNumber;
    const hop = Math.abs(Math.sin(phase)) * 0.16;
    rig.bodyPivot.position.y = hop;
    rig.bodyPivot.rotation.x = -0.06;
    rig.leftShoulderPivot.rotation.x = -2.35 + Math.sin(phase * 1.3) * 0.25;
    rig.rightShoulderPivot.rotation.x = -2.35 - Math.sin(phase * 1.3) * 0.25;
    rig.leftShoulderPivot.rotation.z = -0.35;
    rig.rightShoulderPivot.rotation.z = 0.35;
    rig.leftElbowPivot.rotation.x = -0.35;
    rig.rightElbowPivot.rotation.x = -0.35;
    rig.leftHipPivot.rotation.x = Math.sin(phase) * 0.25;
    rig.rightHipPivot.rotation.x = -Math.sin(phase) * 0.25;
    rig.leftKneePivot.rotation.x = 0.25;
    rig.rightKneePivot.rotation.x = 0.25;
    return;
  }

  // 2. Two-Phase Athletic Kick / Shot Animation
  if (player.kickTimer > 0) {
    const p = 1 - Math.min(1, player.kickTimer / 0.28);
    // Wind up (0..0.3) -> explosive strike & follow-through (0.3..1.0)
    const swing = p < 0.28 ? -(p / 0.28) * 0.65 : Math.sin(((p - 0.28) / 0.72) * Math.PI) * 1.45;
    rig.rightHipPivot.rotation.x = -swing;
    rig.rightKneePivot.rotation.x = p < 0.35 ? 0.95 : Math.max(0.05, (1 - p) * 0.7);
    rig.leftHipPivot.rotation.x = 0.25;
    rig.leftKneePivot.rotation.x = 0.28;

    rig.leftShoulderPivot.rotation.x = -swing * 0.55;
    rig.rightShoulderPivot.rotation.x = swing * 0.45;
    rig.leftShoulderPivot.rotation.z = -0.24;
    rig.rightShoulderPivot.rotation.z = 0.24;
    rig.leftElbowPivot.rotation.x = -0.75;
    rig.rightElbowPivot.rotation.x = -0.55;
    rig.bodyPivot.position.y = 0.03;
    rig.bodyPivot.rotation.x = p > 0.35 ? -0.06 : 0.1;
    return;
  }

  // 3. Challenge / Tackle Lunge Animation (right after user tackle contact)
  if (player.tackleCooldown > 1.68) {
    rig.bodyPivot.position.y = -0.08;
    rig.bodyPivot.rotation.x = 0.26;
    rig.rightHipPivot.rotation.x = -0.85;
    rig.rightKneePivot.rotation.x = 0.45;
    rig.leftHipPivot.rotation.x = 0.55;
    rig.leftKneePivot.rotation.x = 0.65;
    rig.leftShoulderPivot.rotation.z = -0.55;
    rig.rightShoulderPivot.rotation.z = 0.55;
    rig.leftElbowPivot.rotation.x = -0.6;
    rig.rightElbowPivot.rotation.x = -0.6;
    return;
  }

  // 4. Jogging / Sprinting Stride with Anatomical Knee & Elbow Flex
  if (speed > 0.25) {
    const g = player.gaitPhase;
    const strideAmp = (isSprinting ? 0.88 : 0.62) * speedNorm + 0.12;
    const leftSwing = Math.sin(g) * strideAmp;
    const rightSwing = -leftSwing;

    rig.leftHipPivot.rotation.x = leftSwing;
    rig.rightHipPivot.rotation.x = rightSwing;

    // Knee bends naturally on recovery backswing & drive
    rig.leftKneePivot.rotation.x = Math.max(0.08, (Math.sin(g - 0.8) * 0.5 + 0.5) * 1.05 * speedNorm);
    rig.rightKneePivot.rotation.x = Math.max(0.08, (Math.sin(g + Math.PI - 0.8) * 0.5 + 0.5) * 1.05 * speedNorm);

    // Opposite arm pump with bent elbows
    rig.leftShoulderPivot.rotation.x = rightSwing * 0.92;
    rig.rightShoulderPivot.rotation.x = leftSwing * 0.92;
    rig.leftShoulderPivot.rotation.z = -0.14;
    rig.rightShoulderPivot.rotation.z = 0.14;
    const elbowBend = -(0.65 + 0.65 * speedNorm);
    rig.leftElbowPivot.rotation.x = elbowBend;
    rig.rightElbowPivot.rotation.x = elbowBend;

    rig.bodyPivot.position.y = Math.abs(Math.cos(g)) * (isSprinting ? 0.085 : 0.05) * speedNorm;
    rig.bodyPivot.rotation.x = (isSprinting ? 0.22 : 0.12) * speedNorm;
    return;
  }

  // 5. Goalkeeper Ready Stance vs Outfield Idle Breathing
  const breath = Math.sin(timeNow * 2.6 + player.shirtNumber);
  if (player.role === 'GK') {
    rig.bodyPivot.position.y = -0.05 + breath * 0.012;
    rig.bodyPivot.rotation.x = 0.12;
    rig.leftHipPivot.rotation.x = -0.22;
    rig.rightHipPivot.rotation.x = -0.22;
    rig.leftKneePivot.rotation.x = 0.44;
    rig.rightKneePivot.rotation.x = 0.44;
    rig.leftShoulderPivot.rotation.x = -0.55;
    rig.rightShoulderPivot.rotation.x = -0.55;
    rig.leftShoulderPivot.rotation.z = -0.38;
    rig.rightShoulderPivot.rotation.z = 0.38;
    rig.leftElbowPivot.rotation.x = -1.15;
    rig.rightElbowPivot.rotation.x = -1.15;
  } else {
    rig.leftHipPivot.rotation.x *= 0.82;
    rig.rightHipPivot.rotation.x *= 0.82;
    rig.leftKneePivot.rotation.x = rig.leftKneePivot.rotation.x * 0.82 + 0.06 * 0.18;
    rig.rightKneePivot.rotation.x = rig.rightKneePivot.rotation.x * 0.82 + 0.06 * 0.18;
    rig.leftShoulderPivot.rotation.x *= 0.82;
    rig.rightShoulderPivot.rotation.x *= 0.82;
    rig.leftShoulderPivot.rotation.z = -0.1 + breath * 0.015;
    rig.rightShoulderPivot.rotation.z = 0.1 - breath * 0.015;
    rig.leftElbowPivot.rotation.x = rig.leftElbowPivot.rotation.x * 0.82 - 0.24 * 0.18;
    rig.rightElbowPivot.rotation.x = rig.rightElbowPivot.rotation.x * 0.82 - 0.24 * 0.18;
    rig.bodyPivot.position.y = breath * 0.012;
    rig.bodyPivot.rotation.x *= 0.84;
  }
}
