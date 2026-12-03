import * as THREE from 'three';
import { PlayerSimData } from './MatchManager';
import { PITCH_CONFIG, TEAMS } from './types';

export interface PlayerVisualRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  selectionRing: THREE.Mesh;
  dispose: () => void;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.58)');
  grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

function createJerseyNumberTexture(
  primaryHex: string,
  secondaryHex: string,
  number: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = primaryHex;
  ctx.fillRect(0, 0, 256, 256);

  // Athletic chest sash / stripe accent
  ctx.fillStyle = secondaryHex;
  ctx.fillRect(0, 18, 256, 24);
  ctx.fillRect(114, 0, 28, 256);

  // Back/front number badge centered on back (u = 0.5 -> x = 128)
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 88px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 7;
  ctx.strokeText(String(number), 128, 140);
  ctx.fillText(String(number), 128, 140);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFootballTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);

  // Classic dark geometric panels & seam accents
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;

  const cols = 6;
  const rows = 3;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = (c + (r % 2 === 0 ? 0.25 : 0.75)) * (w / cols);
      const cy = (r + 0.5) * (h / rows);
      const rad = 22;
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
    }
  }

  // Subtle gold championship stripe lines
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.5);
  ctx.lineTo(w, h * 0.5);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createBallVisual(): {
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
  dispose: () => void;
} {
  const geo = new THREE.SphereGeometry(PITCH_CONFIG.BALL_RADIUS, 22, 16);
  const tex = createFootballTexture();
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.32,
    metalness: 0.08,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;

  const shadowGeo = new THREE.PlaneGeometry(0.75, 0.75);
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.5,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;

  return {
    mesh,
    shadow,
    dispose: () => {
      geo.dispose();
      tex.dispose();
      mat.dispose();
      shadowGeo.dispose();
      shadowTex.dispose();
      shadowMat.dispose();
    },
  };
}

export function createPlayerRig(player: PlayerSimData): PlayerVisualRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const teamCfg = TEAMS[player.team];
  const isGK = player.role === 'GK';
  const jerseyHex = isGK ? teamCfg.gkColor : teamCfg.primaryColor;
  const accentHex = isGK ? '#0f172a' : teamCfg.secondaryColor;

  // Skin tones varied naturally by player index
  const skinTones = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xf5d0a9];
  const skinColor = skinTones[player.shirtNumber % skinTones.length];
  const hairColors = [0x1e1b18, 0x4a2f1b, 0x111827, 0x7c4a1d];
  const hairColor = hairColors[player.shirtNumber % hairColors.length];

  const skinMat = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.65, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.85, metalness: 0.05 });
  const jerseyTex = createJerseyNumberTexture(jerseyHex, accentHex, player.shirtNumber);
  const jerseyMat = new THREE.MeshStandardMaterial({
    map: jerseyTex,
    roughness: 0.72,
    metalness: 0.05,
  });
  const shortsMat = new THREE.MeshStandardMaterial({
    color: teamCfg.shortsColor,
    roughness: 0.78,
    metalness: 0.05,
  });
  const sockMat = new THREE.MeshStandardMaterial({
    color: jerseyHex,
    roughness: 0.7,
    metalness: 0.05,
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.25,
    metalness: 0.2,
  });
  const gloveMat = new THREE.MeshStandardMaterial({
    color: isGK ? 0xf8fafc : skinColor,
    roughness: 0.45,
    metalness: 0.05,
  });
  disposables.push(skinMat, hairMat, jerseyTex, jerseyMat, shortsMat, sockMat, bootMat, gloveMat);

  // 1. Contact shadow disc on pitch
  const shadowGeo = new THREE.PlaneGeometry(1.15, 1.15);
  const shadowTex = createContactShadowTexture();
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.015;
  root.add(contactShadow);
  disposables.push(shadowGeo, shadowTex, shadowMat);

  // 2. Selection Ring (only visible on controlled player)
  const ringGeo = new THREE.RingGeometry(0.56, 0.72, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const selectionRing = new THREE.Mesh(ringGeo, ringMat);
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.025;
  selectionRing.visible = false;
  root.add(selectionRing);
  disposables.push(ringGeo, ringMat);

  // 3. Pelvis / Shorts (seated around y=0.82)
  const pelvisGeo = new THREE.CylinderGeometry(0.22, 0.23, 0.24, 10);
  const pelvis = new THREE.Mesh(pelvisGeo, shortsMat);
  pelvis.position.y = 0.84;
  pelvis.castShadow = true;
  bodyPivot.add(pelvis);
  disposables.push(pelvisGeo);

  // 4. Torso / Jersey (athletic tapered chest, rotated so squad number faces player's back)
  const torsoGeo = new THREE.CylinderGeometry(0.27, 0.21, 0.56, 12);
  const torso = new THREE.Mesh(torsoGeo, jerseyMat);
  torso.position.y = 1.22;
  torso.rotation.y = Math.PI;
  torso.castShadow = true;
  bodyPivot.add(torso);
  disposables.push(torsoGeo);

  // 5. Head & Hair Cap
  const headGeo = new THREE.SphereGeometry(0.165, 12, 10);
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 1.66;
  head.castShadow = true;
  bodyPivot.add(head);

  const hairGeo = new THREE.SphereGeometry(0.172, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const hair = new THREE.Mesh(hairGeo, hairMat);
  hair.position.y = 1.67;
  hair.rotation.x = -0.15;
  bodyPivot.add(hair);
  disposables.push(headGeo, hairGeo);

  // 6. Articulated Legs (Hip -> Thigh -> Sock -> Cleat Boot)
  const thighGeo = new THREE.CylinderGeometry(0.095, 0.08, 0.36, 8);
  const shinGeo = new THREE.CylinderGeometry(0.075, 0.06, 0.36, 8);
  const bootGeo = new THREE.BoxGeometry(0.13, 0.09, 0.24);
  disposables.push(thighGeo, shinGeo, bootGeo);

  const buildLeg = (xOffset: number) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(xOffset, 0.78, 0);

    const thigh = new THREE.Mesh(thighGeo, shortsMat);
    thigh.position.y = -0.18;
    thigh.castShadow = true;

    const shin = new THREE.Mesh(shinGeo, sockMat);
    shin.position.y = -0.52;
    shin.castShadow = true;

    const boot = new THREE.Mesh(bootGeo, bootMat);
    boot.position.set(0, -0.735, 0.045);
    boot.castShadow = true;

    legPivot.add(thigh, shin, boot);
    bodyPivot.add(legPivot);
    return legPivot;
  };

  const leftLegPivot = buildLeg(-0.125);
  const rightLegPivot = buildLeg(0.125);

  // 7. Articulated Arms (Shoulder -> Sleeve -> Forearm -> Hand/GK Glove)
  const sleeveGeo = new THREE.CylinderGeometry(0.078, 0.068, 0.2, 8);
  const forearmGeo = new THREE.CylinderGeometry(0.062, 0.052, 0.26, 8);
  const handGeo = new THREE.SphereGeometry(isGK ? 0.068 : 0.055, 8, 8);
  disposables.push(sleeveGeo, forearmGeo, handGeo);

  const buildArm = (xOffset: number) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(xOffset, 1.44, 0);

    const sleeve = new THREE.Mesh(sleeveGeo, jerseyMat);
    sleeve.position.y = -0.1;
    sleeve.castShadow = true;

    const forearm = new THREE.Mesh(forearmGeo, skinMat);
    forearm.position.y = -0.32;

    const hand = new THREE.Mesh(handGeo, gloveMat);
    hand.position.y = -0.47;

    armPivot.add(sleeve, forearm, hand);
    bodyPivot.add(armPivot);
    return armPivot;
  };

  const leftArmPivot = buildArm(-0.33);
  const rightArmPivot = buildArm(0.33);

  return {
    root,
    bodyPivot,
    leftLegPivot,
    rightLegPivot,
    leftArmPivot,
    rightArmPivot,
    selectionRing,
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
): void {
  rig.root.position.set(player.x, 0, player.z);
  rig.bodyPivot.rotation.y = player.facing;

  rig.selectionRing.visible = isControlled;
  if (isControlled) {
    const scalePulse = 1 + Math.sin(timeNow * 4.5) * 0.06;
    rig.selectionRing.scale.set(scalePulse, scalePulse, 1);
  }

  const speed = Math.hypot(player.vx, player.vz);
  const speedNorm = Math.min(1, speed / 9.0);

  if (player.kickTimer > 0) {
    // Dynamic kick swing animation
    const kickProgress = 1 - player.kickTimer / 0.28;
    const kickSwing = Math.sin(kickProgress * Math.PI) * 1.35;
    rig.rightLegPivot.rotation.x = -kickSwing;
    rig.leftLegPivot.rotation.x = kickSwing * 0.35;
    rig.leftArmPivot.rotation.x = -kickSwing * 0.5;
    rig.rightArmPivot.rotation.x = kickSwing * 0.45;
    rig.bodyPivot.position.y = 0.04;
    rig.bodyPivot.rotation.x = 0.08;
  } else if (speed > 0.25) {
    // Distance-synced running stride
    const swing = Math.sin(player.gaitPhase) * (0.65 * speedNorm + 0.15);
    rig.leftLegPivot.rotation.x = swing;
    rig.rightLegPivot.rotation.x = -swing;
    rig.leftArmPivot.rotation.x = -swing * 0.85;
    rig.rightArmPivot.rotation.x = swing * 0.85;
    rig.bodyPivot.position.y = Math.abs(Math.cos(player.gaitPhase)) * 0.06 * speedNorm;
    rig.bodyPivot.rotation.x = 0.12 * speedNorm; // athletic forward lean
  } else {
    // Idle breathing stance
    const idleBob = Math.sin(timeNow * 2.5 + player.shirtNumber) * 0.015;
    rig.leftLegPivot.rotation.x *= 0.82;
    rig.rightLegPivot.rotation.x *= 0.82;
    rig.leftArmPivot.rotation.x *= 0.82;
    rig.rightArmPivot.rotation.x *= 0.82;
    rig.bodyPivot.position.y = idleBob;
    rig.bodyPivot.rotation.x *= 0.85;
  }
}
