import * as THREE from 'three';
import { PITCH_CONFIG, QualityLevel } from './types';

export interface StadiumBuildResult {
  group: THREE.Group;
  crowdMesh: THREE.InstancedMesh;
  crowdBasePositions: Float32Array;
  crowdCount: number;
  floodlightCones: THREE.Mesh[];
  dispose: () => void;
}

function createPitchTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 2048;
  const h = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Mowed grass stripes (14 alternating stripes across pitch length)
  const stripeCount = 14;
  const stripeW = w / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#1f6f39' : '#257d42';
    ctx.fillRect(i * stripeW, 0, stripeW + 1, h);
  }

  // Subtle organic turf grain noise
  ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
  for (let i = 0; i < 4000; i++) {
    const gx = Math.random() * w;
    const gy = Math.random() * h;
    ctx.fillRect(gx, gy, 3, 2);
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.03)';
  for (let i = 0; i < 4000; i++) {
    const gx = Math.random() * w;
    const gy = Math.random() * h;
    ctx.fillRect(gx, gy, 3, 2);
  }

  // Pitch markings mapped from world meters to texture coordinates
  // Texture includes a 3.5m grass apron on each side so lines never clip at UV edges
  const apronX = 3.5;
  const apronZ = 3.0;
  const totalWorldX = PITCH_CONFIG.LENGTH + apronX * 2;
  const totalWorldZ = PITCH_CONFIG.WIDTH + apronZ * 2;

  const toPxX = (worldX: number) => ((worldX + totalWorldX / 2) / totalWorldX) * w;
  const toPxZ = (worldZ: number) => ((worldZ + totalWorldZ / 2) / totalWorldZ) * h;

  const hl = PITCH_CONFIG.HALF_LENGTH;
  const hw = PITCH_CONFIG.HALF_WIDTH;

  ctx.strokeStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.lineWidth = 6;

  // Outer touchlines & goal lines
  const left = toPxX(-hl);
  const right = toPxX(hl);
  const top = toPxZ(-hw);
  const bottom = toPxZ(hw);
  ctx.strokeRect(left, top, right - left, bottom - top);

  // Halfway line
  const midX = toPxX(0);
  const midZ = toPxZ(0);
  ctx.beginPath();
  ctx.moveTo(midX, top);
  ctx.lineTo(midX, bottom);
  ctx.stroke();

  // Center circle & spot
  const circleR = (PITCH_CONFIG.CENTER_CIRCLE_RADIUS / totalWorldX) * w;
  ctx.beginPath();
  ctx.arc(midX, midZ, circleR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(midX, midZ, 7, 0, Math.PI * 2);
  ctx.fill();

  // Penalty areas, 6-yard boxes, penalty spots, and arcs
  const penLen = PITCH_CONFIG.PENALTY_AREA_LENGTH;
  const penHalfW = PITCH_CONFIG.PENALTY_AREA_WIDTH / 2;
  const gaLen = PITCH_CONFIG.GOAL_AREA_LENGTH;
  const gaHalfW = PITCH_CONFIG.GOAL_AREA_WIDTH / 2;

  // Left (Home) boxes
  ctx.strokeRect(left, toPxZ(-penHalfW), toPxX(-hl + penLen) - left, toPxZ(penHalfW) - toPxZ(-penHalfW));
  ctx.strokeRect(left, toPxZ(-gaHalfW), toPxX(-hl + gaLen) - left, toPxZ(gaHalfW) - toPxZ(-gaHalfW));
  const leftSpotX = toPxX(-hl + 6.0);
  ctx.beginPath();
  ctx.arc(leftSpotX, midZ, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(leftSpotX, midZ, circleR * 0.72, -0.7, 0.7);
  ctx.stroke();

  // Right (Away) boxes
  const rightPenX = toPxX(hl - penLen);
  ctx.strokeRect(rightPenX, toPxZ(-penHalfW), right - rightPenX, toPxZ(penHalfW) - toPxZ(-penHalfW));
  const rightGaX = toPxX(hl - gaLen);
  ctx.strokeRect(rightGaX, toPxZ(-gaHalfW), right - rightGaX, toPxZ(gaHalfW) - toPxZ(-gaHalfW));
  const rightSpotX = toPxX(hl - 6.0);
  ctx.beginPath();
  ctx.arc(rightSpotX, midZ, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(rightSpotX, midZ, circleR * 0.72, Math.PI - 0.7, Math.PI + 0.7);
  ctx.stroke();

  // Corner arcs
  const cornerR = (1.1 / totalWorldX) * w;
  const corners: Array<[number, number, number, number]> = [
    [left, top, 0, Math.PI / 2],
    [right, top, Math.PI / 2, Math.PI],
    [right, bottom, Math.PI, Math.PI * 1.5],
    [left, bottom, Math.PI * 1.5, Math.PI * 2],
  ];
  for (const [cx, cy, a0, a1] of corners) {
    ctx.beginPath();
    ctx.arc(cx, cy, cornerR, a0, a1);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createNetTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.75)';
  ctx.lineWidth = 3;

  const step = 16;
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i + size, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 3);
  return tex;
}

function createAdBoardTexture(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 96);

  ctx.fillStyle = fg;
  ctx.fillRect(0, 0, 512, 6);
  ctx.fillRect(0, 90, 512, 6);

  ctx.font = '700 38px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildGoalAssembly(
  side: -1 | 1,
  postMat: THREE.Material,
  netMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const goal = new THREE.Group();
  const gx = side * PITCH_CONFIG.HALF_LENGTH;
  const ghw = PITCH_CONFIG.GOAL_HALF_WIDTH;
  const gh = PITCH_CONFIG.GOAL_HEIGHT;
  const gd = PITCH_CONFIG.GOAL_DEPTH;
  const pr = PITCH_CONFIG.POST_RADIUS;

  const postGeo = new THREE.CylinderGeometry(pr, pr, gh, 12);
  const crossbarGeo = new THREE.CylinderGeometry(pr, pr, ghw * 2 + pr * 2, 12);
  const stanchionGeo = new THREE.CylinderGeometry(pr * 0.6, pr * 0.6, gd, 8);
  const backBarGeo = new THREE.CylinderGeometry(pr * 0.55, pr * 0.55, ghw * 2, 8);
  disposables.push(postGeo, crossbarGeo, stanchionGeo, backBarGeo);

  // Left & Right front posts
  const leftPost = new THREE.Mesh(postGeo, postMat);
  leftPost.position.set(gx, gh / 2, -ghw);
  leftPost.castShadow = true;

  const rightPost = new THREE.Mesh(postGeo, postMat);
  rightPost.position.set(gx, gh / 2, ghw);
  rightPost.castShadow = true;

  // Crossbar
  const crossbar = new THREE.Mesh(crossbarGeo, postMat);
  crossbar.rotation.x = Math.PI / 2;
  crossbar.position.set(gx, gh, 0);
  crossbar.castShadow = true;

  // Top & bottom back frame bars
  const backX = gx + side * gd;
  const topBackBar = new THREE.Mesh(backBarGeo, postMat);
  topBackBar.rotation.x = Math.PI / 2;
  topBackBar.position.set(backX, gh * 0.92, 0);

  const bottomBackBar = new THREE.Mesh(backBarGeo, postMat);
  bottomBackBar.rotation.x = Math.PI / 2;
  bottomBackBar.position.set(backX, 0.05, 0);

  // Side support arms
  for (const zSign of [-1, 1]) {
    const topArm = new THREE.Mesh(stanchionGeo, postMat);
    topArm.rotation.z = Math.PI / 2;
    topArm.position.set(gx + side * (gd / 2), gh * 0.96, zSign * ghw);
    goal.add(topArm);

    const botArm = new THREE.Mesh(stanchionGeo, postMat);
    botArm.rotation.z = Math.PI / 2;
    botArm.position.set(gx + side * (gd / 2), 0.05, zSign * ghw);
    goal.add(botArm);

    const backPost = new THREE.Mesh(postGeo, postMat);
    backPost.scale.set(0.65, 0.92, 0.65);
    backPost.position.set(backX, (gh * 0.92) / 2, zSign * ghw);
    goal.add(backPost);
  }

  // Net panels (Back, Top, Left Side, Right Side)
  const backNetGeo = new THREE.PlaneGeometry(ghw * 2, gh * 0.92);
  const topNetGeo = new THREE.PlaneGeometry(gd, ghw * 2);
  const sideNetGeo = new THREE.PlaneGeometry(gd, gh * 0.96);
  disposables.push(backNetGeo, topNetGeo, sideNetGeo);

  const backNet = new THREE.Mesh(backNetGeo, netMat);
  backNet.position.set(backX, (gh * 0.92) / 2, 0);
  backNet.rotation.y = side === 1 ? -Math.PI / 2 : Math.PI / 2;

  const topNet = new THREE.Mesh(topNetGeo, netMat);
  topNet.position.set(gx + side * (gd / 2), gh * 0.96, 0);
  topNet.rotation.x = Math.PI / 2;

  const leftNet = new THREE.Mesh(sideNetGeo, netMat);
  leftNet.position.set(gx + side * (gd / 2), gh * 0.48, -ghw);

  const rightNet = new THREE.Mesh(sideNetGeo, netMat);
  rightNet.position.set(gx + side * (gd / 2), gh * 0.48, ghw);

  goal.add(leftPost, rightPost, crossbar, topBackBar, bottomBackBar, backNet, topNet, leftNet, rightNet);
  return goal;
}

export function createStadiumScene(
  renderer: THREE.WebGLRenderer,
  quality: QualityLevel,
): StadiumBuildResult {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // 1. Exterior Horizon Ground (prevents floating void)
  const horizonGeo = new THREE.PlaneGeometry(420, 420);
  const horizonMat = new THREE.MeshStandardMaterial({
    color: 0x0b1623,
    roughness: 0.95,
    metalness: 0.05,
  });
  const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
  horizonMesh.rotation.x = -Math.PI / 2;
  horizonMesh.position.y = -0.06;
  horizonMesh.receiveShadow = true;
  group.add(horizonMesh);
  disposables.push(horizonGeo, horizonMat);

  // 2. Concrete Stadium Track Apron around pitch
  const trackGeo = new THREE.PlaneGeometry(78, 52);
  const trackMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.88,
    metalness: 0.08,
  });
  const trackMesh = new THREE.Mesh(trackGeo, trackMat);
  trackMesh.rotation.x = -Math.PI / 2;
  trackMesh.position.y = -0.02;
  trackMesh.receiveShadow = true;
  group.add(trackMesh);
  disposables.push(trackGeo, trackMat);

  // 3. Football Pitch Turf + Markings
  const pitchTex = createPitchTexture(maxAniso);
  const pitchGeo = new THREE.PlaneGeometry(PITCH_CONFIG.LENGTH + 7.0, PITCH_CONFIG.WIDTH + 6.0);
  const pitchMat = new THREE.MeshStandardMaterial({
    map: pitchTex,
    roughness: 0.86,
    metalness: 0.02,
  });
  const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0;
  pitchMesh.receiveShadow = true;
  group.add(pitchMesh);
  disposables.push(pitchTex, pitchGeo, pitchMat);

  // 4. Goals (Home -X, Away +X)
  const postMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.28,
    metalness: 0.35,
  });
  const netTex = createNetTexture();
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
    depthWrite: false,
    roughness: 0.9,
  });
  disposables.push(postMat, netTex, netMat);

  group.add(buildGoalAssembly(-1, postMat, netMat, disposables));
  group.add(buildGoalAssembly(1, postMat, netMat, disposables));

  // 5. Perimeter Advertising Boards
  const adConfigs = [
    { text: 'NORTHBRIDGE FC', bg: '#1e3a8a', fg: '#facc15' },
    { text: 'RISING STAR', bg: '#0f172a', fg: '#38bdf8' },
    { text: 'APEX SPORTS', bg: '#7f1d1d', fg: '#f8fafc' },
    { text: 'CRESTVIEW', bg: '#14532d', fg: '#86efac' },
  ];
  const adMats = adConfigs.map((cfg) => {
    const tex = createAdBoardTexture(cfg.text, cfg.bg, cfg.fg);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.45,
      metalness: 0.15,
      emissive: new THREE.Color(cfg.bg),
      emissiveIntensity: 0.18,
    });
    disposables.push(tex, mat);
    return mat;
  });

  const boardGeo = new THREE.BoxGeometry(7.2, 0.95, 0.22);
  disposables.push(boardGeo);

  // Sideline boards (+Z and -Z)
  for (const zSide of [-1, 1]) {
    const bz = zSide * PITCH_CONFIG.BOARD_HALF_WIDTH;
    for (let i = 0; i < 8; i++) {
      const bx = -26.25 + i * 7.5;
      const board = new THREE.Mesh(boardGeo, adMats[i % adMats.length]);
      board.position.set(bx, 0.475, bz);
      if (zSide === -1) board.rotation.y = 0;
      else board.rotation.y = Math.PI;
      group.add(board);
    }
  }
  // Endline boards (+X and -X, leaving center open or behind goals)
  for (const xSide of [-1, 1]) {
    const bx = xSide * PITCH_CONFIG.BOARD_HALF_LENGTH;
    for (let i = 0; i < 5; i++) {
      const bz = -15.0 + i * 7.5;
      const board = new THREE.Mesh(boardGeo, adMats[(i + 1) % adMats.length]);
      board.position.set(bx, 0.475, bz);
      board.rotation.y = xSide === 1 ? -Math.PI / 2 : Math.PI / 2;
      group.add(board);
    }
  }

  // 6. Tiered Stadium Stands
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x243042,
    roughness: 0.85,
    metalness: 0.1,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x162030,
    roughness: 0.55,
    metalness: 0.45,
  });
  disposables.push(concreteMat, roofMat);

  // Build 4 tiered stands around the pitch
  const tierCount = 4;
  const sideStandLen = 68;
  const endStandLen = 42;
  const tierDepth = 2.4;
  const tierHeight = 1.25;

  for (let t = 0; t < tierCount; t++) {
    const y = t * tierHeight + tierHeight * 0.5;
    const offset = t * tierDepth;

    const sideGeo = new THREE.BoxGeometry(sideStandLen, tierHeight, tierDepth);
    const endGeo = new THREE.BoxGeometry(tierDepth, tierHeight, endStandLen);
    disposables.push(sideGeo, endGeo);

    for (const zSide of [-1, 1]) {
      const stand = new THREE.Mesh(sideGeo, concreteMat);
      stand.position.set(0, y, zSide * (23.2 + offset));
      group.add(stand);
    }
    for (const xSide of [-1, 1]) {
      const stand = new THREE.Mesh(endGeo, concreteMat);
      stand.position.set(xSide * (35.0 + offset), y, 0);
      group.add(stand);
    }
  }

  // Stadium Canopy Roof overhangs on North & South stands
  const canopyGeo = new THREE.BoxGeometry(70, 0.45, 11.5);
  disposables.push(canopyGeo);
  for (const zSide of [-1, 1]) {
    const canopy = new THREE.Mesh(canopyGeo, roofMat);
    canopy.position.set(0, 7.8, zSide * 27.0);
    canopy.rotation.x = zSide * -0.14;
    group.add(canopy);
  }

  // 7. InstancedMesh Crowd Silhouettes
  const maxCrowd = quality === 'High' ? 1600 : quality === 'Medium' ? 950 : 420;
  const crowdGeo = new THREE.CapsuleGeometry(0.24, 0.48, 4, 6);
  const crowdMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.85,
    metalness: 0.05,
  });
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, maxCrowd);
  crowdMesh.frustumCulled = false;
  disposables.push(crowdGeo, crowdMat);

  const crowdBasePositions = new Float32Array(maxCrowd * 3);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const palette = [0x1d4ed8, 0xfacc15, 0xdc2626, 0xf8fafc, 0x334155, 0x0ea5e9];

  for (let i = 0; i < maxCrowd; i++) {
    const section = i % 4;
    const tier = Math.floor(Math.random() * tierCount);
    const y = tier * tierHeight + tierHeight + 0.35;
    let cx = 0;
    let cz = 0;

    if (section < 2) {
      const zSide = section === 0 ? -1 : 1;
      cx = (Math.random() - 0.5) * 63;
      cz = zSide * (23.2 + tier * tierDepth + (Math.random() - 0.5) * 1.1);
    } else {
      const xSide = section === 2 ? -1 : 1;
      cx = xSide * (35.0 + tier * tierDepth + (Math.random() - 0.5) * 1.1);
      cz = (Math.random() - 0.5) * 38;
    }

    crowdBasePositions[i * 3] = cx;
    crowdBasePositions[i * 3 + 1] = y;
    crowdBasePositions[i * 3 + 2] = cz;

    const scale = 0.85 + Math.random() * 0.3;
    dummy.position.set(cx, y, cz);
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.y = Math.atan2(-cx, -cz);
    dummy.updateMatrix();
    crowdMesh.setMatrixAt(i, dummy.matrix);

    color.setHex(palette[i % palette.length]);
    crowdMesh.setColorAt(i, color);
  }
  crowdMesh.instanceMatrix.needsUpdate = true;
  if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
  crowdMesh.computeBoundingSphere();
  group.add(crowdMesh);

  // 8. 4 Corner Floodlight Towers + Soft Volumetric Beams
  const pylonGeo = new THREE.CylinderGeometry(0.32, 0.55, 22, 8);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.4,
    metalness: 0.75,
  });
  const headGeo = new THREE.BoxGeometry(3.8, 1.8, 0.55);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 2.4,
    roughness: 0.2,
  });
  const coneCanvas = document.createElement('canvas');
  coneCanvas.width = 64;
  coneCanvas.height = 128;
  const coneCtx = coneCanvas.getContext('2d')!;
  const coneGrad = coneCtx.createLinearGradient(0, 0, 0, 128);
  coneGrad.addColorStop(0, 'rgba(254, 249, 195, 0.55)');
  coneGrad.addColorStop(0.55, 'rgba(254, 249, 195, 0.14)');
  coneGrad.addColorStop(1, 'rgba(254, 249, 195, 0.0)');
  coneCtx.fillStyle = coneGrad;
  coneCtx.fillRect(0, 0, 64, 128);
  const coneTex = new THREE.CanvasTexture(coneCanvas);

  const coneGeo = new THREE.ConeGeometry(11, 28, 18, 1, true);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfef9c3,
    alphaMap: coneTex,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(pylonGeo, pylonMat, headGeo, lampMat, coneTex, coneGeo, coneMat);

  const floodlightCones: THREE.Mesh[] = [];
  const towerPositions: Array<[number, number]> = [
    [-36, -24],
    [36, -24],
    [-36, 24],
    [36, 24],
  ];

  for (const [tx, tz] of towerPositions) {
    const tower = new THREE.Group();
    tower.position.set(tx, 0, tz);

    const pole = new THREE.Mesh(pylonGeo, pylonMat);
    pole.position.y = 11;
    tower.add(pole);

    const lampHead = new THREE.Mesh(headGeo, lampMat);
    lampHead.position.set(0, 22.2, 0);
    lampHead.lookAt(0, 0, 0);
    tower.add(lampHead);

    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(0, 22.0, 0);
    // Point cone toward center pitch
    const dirToCenter = new THREE.Vector3(-tx, -22, -tz).normalize();
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dirToCenter);
    cone.position.addScaledVector(dirToCenter, 14);
    tower.add(cone);
    floodlightCones.push(cone);

    group.add(tower);
  }

  return {
    group,
    crowdMesh,
    crowdBasePositions,
    crowdCount: maxCrowd,
    floodlightCones,
    dispose: () => {
      for (const item of disposables) item.dispose();
    },
  };
}
