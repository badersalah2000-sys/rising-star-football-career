import * as THREE from 'three';
import { PITCH_CONFIG, QualityLevel } from './types';

export interface StadiumBuildResult {
  group: THREE.Group;
  crowdMesh: THREE.InstancedMesh;
  crowdBasePositions: Float32Array;
  crowdBaseScales: Float32Array;
  crowdCount: number;
  floodlightCones: THREE.Mesh[];
  cornerFlags: THREE.Mesh[];
  dispose: () => void;
}

function createSkyDomeTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#040914');
  grad.addColorStop(0.38, '#0a162d');
  grad.addColorStop(0.62, '#132a4f');
  grad.addColorStop(0.82, '#1e3c68');
  grad.addColorStop(1.0, '#0b1627');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle floodlit stadium mist bands near the horizon
  const mist = ctx.createRadialGradient(w * 0.5, h * 0.72, 10, w * 0.5, h * 0.72, w * 0.52);
  mist.addColorStop(0, 'rgba(96, 165, 250, 0.22)');
  mist.addColorStop(0.5, 'rgba(59, 130, 246, 0.08)');
  mist.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, 0, w, h);

  // Faint evening stars in upper zenith
  ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
  for (let i = 0; i < 90; i++) {
    const sx = (i * 73) % w;
    const sy = ((i * 37) % Math.floor(h * 0.42));
    const r = i % 5 === 0 ? 1.4 : 0.8;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPitchTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 2048;
  const h = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // 1. Primary alternating mowed grass stripes (16 crisp bands)
  const stripeCount = 16;
  const stripeW = w / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#1c6b36' : '#257d42';
    ctx.fillRect(i * stripeW, 0, stripeW + 1, h);
  }

  // Subtle cross-cut mow sheen bands for realistic broadcast turf look
  const rowBands = 10;
  const rowH = h / rowBands;
  for (let r = 0; r < rowBands; r++) {
    ctx.fillStyle = r % 2 === 0 ? 'rgba(255, 255, 255, 0.025)' : 'rgba(0, 0, 0, 0.028)';
    ctx.fillRect(0, r * rowH, w, rowH);
  }

  // Rich turf fiber micro-variation
  ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
  for (let i = 0; i < 6500; i++) {
    ctx.fillRect(Math.random() * w, Math.random() * h, 3, 2);
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.036)';
  for (let i = 0; i < 6500; i++) {
    ctx.fillRect(Math.random() * w, Math.random() * h, 3, 2);
  }

  // Coordinate helpers with 3.5m apron around pitch
  const apronX = 3.5;
  const apronZ = 3.0;
  const totalWorldX = PITCH_CONFIG.LENGTH + apronX * 2;
  const totalWorldZ = PITCH_CONFIG.WIDTH + apronZ * 2;
  const toPxX = (worldX: number) => ((worldX + totalWorldX / 2) / totalWorldX) * w;
  const toPxZ = (worldZ: number) => ((worldZ + totalWorldZ / 2) / totalWorldZ) * h;

  const hl = PITCH_CONFIG.HALF_LENGTH;
  const hw = PITCH_CONFIG.HALF_WIDTH;
  const left = toPxX(-hl);
  const right = toPxX(hl);
  const top = toPxZ(-hw);
  const bottom = toPxZ(hw);
  const midX = toPxX(0);
  const midZ = toPxZ(0);

  // Subtle realistic goalmouth & kickoff spot turf wear
  const drawWearSpot = (wx: number, wz: number, rx: number, rz: number, alpha: number) => {
    const px = toPxX(wx);
    const pz = toPxZ(wz);
    const g = ctx.createRadialGradient(px, pz, 4, px, pz, rx);
    g.addColorStop(0, `rgba(118, 98, 56, ${alpha})`);
    g.addColorStop(1, 'rgba(118, 98, 56, 0)');
    ctx.save();
    ctx.translate(px, pz);
    ctx.scale(1, rz / rx);
    ctx.translate(-px, -pz);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, pz, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawWearSpot(-hl + 1.2, 0, 48, 86, 0.24);
  drawWearSpot(hl - 1.2, 0, 48, 86, 0.24);
  drawWearSpot(0, 0, 26, 26, 0.14);

  // Crisp chalk pitch markings
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.fillStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.lineWidth = 6.5;

  ctx.strokeRect(left, top, right - left, bottom - top);

  // Halfway line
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
  ctx.arc(midX, midZ, 7.5, 0, Math.PI * 2);
  ctx.fill();

  // Penalty areas, 6-yard boxes, penalty spots, and arcs
  const penLen = PITCH_CONFIG.PENALTY_AREA_LENGTH;
  const penHalfW = PITCH_CONFIG.PENALTY_AREA_WIDTH / 2;
  const gaLen = PITCH_CONFIG.GOAL_AREA_LENGTH;
  const gaHalfW = PITCH_CONFIG.GOAL_AREA_WIDTH / 2;

  ctx.strokeRect(left, toPxZ(-penHalfW), toPxX(-hl + penLen) - left, toPxZ(penHalfW) - toPxZ(-penHalfW));
  ctx.strokeRect(left, toPxZ(-gaHalfW), toPxX(-hl + gaLen) - left, toPxZ(gaHalfW) - toPxZ(-gaHalfW));
  const leftSpotX = toPxX(-hl + 6.0);
  ctx.beginPath();
  ctx.arc(leftSpotX, midZ, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(leftSpotX, midZ, circleR * 0.72, -0.7, 0.7);
  ctx.stroke();

  const rightPenX = toPxX(hl - penLen);
  ctx.strokeRect(rightPenX, toPxZ(-penHalfW), right - rightPenX, toPxZ(penHalfW) - toPxZ(-penHalfW));
  const rightGaX = toPxX(hl - gaLen);
  ctx.strokeRect(rightGaX, toPxZ(-gaHalfW), right - rightGaX, toPxZ(gaHalfW) - toPxZ(-gaHalfW));
  const rightSpotX = toPxX(hl - 6.0);
  ctx.beginPath();
  ctx.arc(rightSpotX, midZ, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(rightSpotX, midZ, circleR * 0.72, Math.PI - 0.7, Math.PI + 0.7);
  ctx.stroke();

  // Corner arcs
  const cornerR = (1.15 / totalWorldX) * w;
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

  // Technical area dashed boxes on -Z apron (in front of team benches)
  ctx.save();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
  ctx.setLineDash([12, 10]);
  for (const bx of [-11.5, 5.5]) {
    const x0 = toPxX(bx);
    const x1 = toPxX(bx + 6.0);
    const z0 = toPxZ(-hw - 1.9);
    const z1 = toPxZ(-hw - 0.7);
    ctx.strokeRect(x0, z0, x1 - x0, z1 - z0);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createTurfBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const v = Math.floor(90 + Math.random() * 95);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 14);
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
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.82)';
  ctx.lineWidth = 2.6;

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
  tex.repeat.set(7, 3.5);
  return tex;
}

function createAdBoardTexture(text: string, subtext: string, bg: string, fg: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, bg);
  grad.addColorStop(0.5, '#0b1322');
  grad.addColorStop(1, bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 96);

  ctx.fillStyle = fg;
  ctx.fillRect(0, 0, 512, 7);
  ctx.fillRect(0, 89, 512, 7);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 36px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 40);

  ctx.fillStyle = fg;
  ctx.font = '700 16px "Barlow Condensed", sans-serif';
  ctx.fillText(subtext, 256, 70);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildGoalAssembly(
  side: -1 | 1,
  postMat: THREE.Material,
  collarMat: THREE.Material,
  netMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>,
): THREE.Group {
  const goal = new THREE.Group();
  const gx = side * PITCH_CONFIG.HALF_LENGTH;
  const ghw = PITCH_CONFIG.GOAL_HALF_WIDTH;
  const gh = PITCH_CONFIG.GOAL_HEIGHT;
  const gd = PITCH_CONFIG.GOAL_DEPTH;
  const pr = PITCH_CONFIG.POST_RADIUS;

  const postGeo = new THREE.CylinderGeometry(pr, pr, gh, 16);
  const collarGeo = new THREE.CylinderGeometry(pr * 1.15, pr * 1.15, 0.14, 16);
  const crossbarGeo = new THREE.CylinderGeometry(pr, pr, ghw * 2 + pr * 2, 16);
  const cornerElbowGeo = new THREE.SphereGeometry(pr * 1.04, 12, 10);
  const stanchionGeo = new THREE.CylinderGeometry(pr * 0.55, pr * 0.55, gd, 10);
  const backBarGeo = new THREE.CylinderGeometry(pr * 0.52, pr * 0.52, ghw * 2, 10);
  const diagPoleGeo = new THREE.CylinderGeometry(pr * 0.35, pr * 0.35, 2.55, 8);
  disposables.push(postGeo, collarGeo, crossbarGeo, cornerElbowGeo, stanchionGeo, backBarGeo, diagPoleGeo);

  for (const zSign of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(gx, gh / 2, zSign * ghw);
    post.castShadow = true;
    goal.add(post);

    const baseCollar = new THREE.Mesh(collarGeo, collarMat);
    baseCollar.position.set(gx, 0.07, zSign * ghw);
    goal.add(baseCollar);

    const elbow = new THREE.Mesh(cornerElbowGeo, postMat);
    elbow.position.set(gx, gh, zSign * ghw);
    goal.add(elbow);
  }

  const crossbar = new THREE.Mesh(crossbarGeo, postMat);
  crossbar.rotation.x = Math.PI / 2;
  crossbar.position.set(gx, gh, 0);
  crossbar.castShadow = true;
  goal.add(crossbar);

  const backX = gx + side * gd;
  const topBackBar = new THREE.Mesh(backBarGeo, postMat);
  topBackBar.rotation.x = Math.PI / 2;
  topBackBar.position.set(backX, gh * 0.92, 0);

  const bottomBackBar = new THREE.Mesh(backBarGeo, collarMat);
  bottomBackBar.rotation.x = Math.PI / 2;
  bottomBackBar.position.set(backX, 0.05, 0);
  goal.add(topBackBar, bottomBackBar);

  for (const zSign of [-1, 1]) {
    const topArm = new THREE.Mesh(stanchionGeo, postMat);
    topArm.rotation.z = Math.PI / 2;
    topArm.position.set(gx + side * (gd / 2), gh * 0.96, zSign * ghw);
    goal.add(topArm);

    const botArm = new THREE.Mesh(stanchionGeo, collarMat);
    botArm.rotation.z = Math.PI / 2;
    botArm.position.set(gx + side * (gd / 2), 0.05, zSign * ghw);
    goal.add(botArm);

    const backPost = new THREE.Mesh(postGeo, postMat);
    backPost.scale.set(0.6, 0.92, 0.6);
    backPost.position.set(backX, (gh * 0.92) / 2, zSign * ghw);
    goal.add(backPost);

    // Tension support stanchion angled outward behind net
    const tension = new THREE.Mesh(diagPoleGeo, collarMat);
    tension.position.set(backX + side * 0.45, gh * 0.5, zSign * ghw);
    tension.rotation.z = side * 0.34;
    goal.add(tension);
  }

  // Net panels (Back, Top, Left Side, Right Side)
  const backNetGeo = new THREE.PlaneGeometry(ghw * 2, gh * 0.92, 6, 4);
  const topNetGeo = new THREE.PlaneGeometry(gd, ghw * 2, 4, 6);
  const sideNetGeo = new THREE.PlaneGeometry(gd, gh * 0.96, 4, 4);
  disposables.push(backNetGeo, topNetGeo, sideNetGeo);

  // Add subtle natural catenary sag to back net vertices
  const backPos = backNetGeo.attributes.position;
  for (let i = 0; i < backPos.count; i++) {
    const u = backPos.getX(i) / (ghw * 2);
    const v = backPos.getY(i) / (gh * 0.92);
    const sag = (1 - u * u * 3.5) * (1 - v * v * 3.2) * 0.14;
    backPos.setZ(i, -Math.max(0, sag));
  }
  backNetGeo.computeVertexNormals();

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

  goal.add(backNet, topNet, leftNet, rightNet);
  return goal;
}

export function createStadiumScene(
  renderer: THREE.WebGLRenderer,
  quality: QualityLevel,
): StadiumBuildResult {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // 0. Twilight Floodlit Sky Dome
  const skyGeo = new THREE.SphereGeometry(210, 32, 16);
  const skyTex = createSkyDomeTexture();
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);
  disposables.push(skyGeo, skyTex, skyMat);

  // 1. Exterior Stadium Grounds (prevents horizon void)
  const horizonGeo = new THREE.PlaneGeometry(420, 420);
  const horizonMat = new THREE.MeshStandardMaterial({
    color: 0x0a1320,
    roughness: 0.94,
    metalness: 0.05,
  });
  const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
  horizonMesh.rotation.x = -Math.PI / 2;
  horizonMesh.position.y = -0.10;
  horizonMesh.receiveShadow = true;
  group.add(horizonMesh);
  disposables.push(horizonGeo, horizonMat);

  // 2. Concrete Stadium Track Apron around pitch
  const trackGeo = new THREE.PlaneGeometry(78, 54);
  const trackMat = new THREE.MeshStandardMaterial({
    color: 0x1c2738,
    roughness: 0.86,
    metalness: 0.1,
  });
  const trackMesh = new THREE.Mesh(trackGeo, trackMat);
  trackMesh.rotation.x = -Math.PI / 2;
  trackMesh.position.y = -0.025;
  trackMesh.receiveShadow = true;
  group.add(trackMesh);
  disposables.push(trackGeo, trackMat);

  // Outer pitch turf collar (gives recessed dark-green synthetic border inside track)
  const collarTurfGeo = new THREE.PlaneGeometry(PITCH_CONFIG.LENGTH + 11.0, PITCH_CONFIG.WIDTH + 9.5);
  const collarTurfMat = new THREE.MeshStandardMaterial({
    color: 0x144528,
    roughness: 0.88,
    metalness: 0.02,
  });
  const collarTurf = new THREE.Mesh(collarTurfGeo, collarTurfMat);
  collarTurf.rotation.x = -Math.PI / 2;
  collarTurf.position.y = -0.012;
  collarTurf.receiveShadow = true;
  group.add(collarTurf);
  disposables.push(collarTurfGeo, collarTurfMat);

  // 3. Football Pitch Turf + Markings + Micro-Bump Sheen
  const pitchTex = createPitchTexture(maxAniso);
  const turfBump = createTurfBumpTexture(maxAniso);
  const pitchGeo = new THREE.PlaneGeometry(PITCH_CONFIG.LENGTH + 7.0, PITCH_CONFIG.WIDTH + 6.0);
  const pitchMat = new THREE.MeshStandardMaterial({
    map: pitchTex,
    bumpMap: turfBump,
    bumpScale: 0.018,
    roughness: 0.78,
    metalness: 0.03,
  });
  const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0;
  pitchMesh.receiveShadow = true;
  group.add(pitchMesh);
  disposables.push(pitchTex, turfBump, pitchGeo, pitchMat);

  // 4. Pro-Grade Goals (Home -X, Away +X)
  const postMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.22,
    metalness: 0.35,
    clearcoat: 0.45,
  });
  const goalCollarMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.5,
  });
  const netTex = createNetTexture();
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    transparent: true,
    opacity: 0.68,
    side: THREE.DoubleSide,
    depthWrite: false,
    roughness: 0.88,
  });
  disposables.push(postMat, goalCollarMat, netTex, netMat);

  group.add(buildGoalAssembly(-1, postMat, goalCollarMat, netMat, disposables));
  group.add(buildGoalAssembly(1, postMat, goalCollarMat, netMat, disposables));

  // 5. 4 Animated Corner Flags
  const flagPoleGeo = new THREE.CylinderGeometry(0.025, 0.028, 1.45, 8);
  const flagSocketGeo = new THREE.CylinderGeometry(0.05, 0.055, 0.06, 8);
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0);
  flagShape.lineTo(0.42, -0.10);
  flagShape.lineTo(0, -0.24);
  flagShape.closePath();
  const flagClothGeo = new THREE.ShapeGeometry(flagShape, 4);
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.2 });
  const flagHomeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.6, side: THREE.DoubleSide });
  const flagAwayMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.6, side: THREE.DoubleSide });
  disposables.push(flagPoleGeo, flagSocketGeo, flagClothGeo, flagPoleMat, flagHomeMat, flagAwayMat);

  const cornerFlags: THREE.Mesh[] = [];
  const cornerCoords: Array<[number, number, boolean]> = [
    [-PITCH_CONFIG.HALF_LENGTH, -PITCH_CONFIG.HALF_WIDTH, true],
    [-PITCH_CONFIG.HALF_LENGTH, PITCH_CONFIG.HALF_WIDTH, true],
    [PITCH_CONFIG.HALF_LENGTH, -PITCH_CONFIG.HALF_WIDTH, false],
    [PITCH_CONFIG.HALF_LENGTH, PITCH_CONFIG.HALF_WIDTH, false],
  ];
  for (const [cx, cz, isHome] of cornerCoords) {
    const cornerGroup = new THREE.Group();
    cornerGroup.position.set(cx, 0, cz);

    const socket = new THREE.Mesh(flagSocketGeo, goalCollarMat);
    socket.position.y = 0.03;
    const pole = new THREE.Mesh(flagPoleGeo, flagPoleMat);
    pole.position.y = 0.725;
    pole.castShadow = true;

    const flag = new THREE.Mesh(flagClothGeo, isHome ? flagHomeMat : flagAwayMat);
    flag.position.set(0.02, 1.43, 0);
    cornerFlags.push(flag);

    cornerGroup.add(socket, pole, flag);
    group.add(cornerGroup);
  }

  // 6. Emissive Perimeter LED Ad Boards
  const adConfigs = [
    { text: 'NORTHBRIDGE FC', sub: 'OFFICIAL MATCHDAY', bg: '#1e3a8a', fg: '#facc15' },
    { text: 'RISING STAR', sub: 'CHAMPIONSHIP SERIES', bg: '#0f172a', fg: '#38bdf8' },
    { text: 'APEX ATHLETICS', sub: 'ENGINEERED FOR SPEED', bg: '#7f1d1d', fg: '#f8fafc' },
    { text: 'FLOODLIGHT CUP', sub: '5V5 ARENA EDITION', bg: '#14532d', fg: '#86efac' },
  ];
  const adMats = adConfigs.map((cfg) => {
    const tex = createAdBoardTexture(cfg.text, cfg.sub, cfg.bg, cfg.fg, maxAniso);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.35,
      metalness: 0.12,
      emissive: new THREE.Color(cfg.bg),
      emissiveMap: tex,
      emissiveIntensity: 0.42,
    });
    disposables.push(tex, mat);
    return mat;
  });

  const boardGeo = new THREE.BoxGeometry(7.35, 1.0, 0.24);
  const boardFrameGeo = new THREE.BoxGeometry(7.45, 0.08, 0.28);
  disposables.push(boardGeo, boardFrameGeo);

  for (const zSide of [-1, 1]) {
    const bz = zSide * PITCH_CONFIG.BOARD_HALF_WIDTH;
    for (let i = 0; i < 8; i++) {
      const bx = -26.25 + i * 7.5;
      const board = new THREE.Mesh(boardGeo, adMats[i % adMats.length]);
      board.position.set(bx, 0.50, bz);
      board.rotation.y = zSide === -1 ? 0 : Math.PI;
      group.add(board);

      const cap = new THREE.Mesh(boardFrameGeo, goalCollarMat);
      cap.position.set(bx, 1.02, bz);
      group.add(cap);
    }
  }
  for (const xSide of [-1, 1]) {
    const bx = xSide * PITCH_CONFIG.BOARD_HALF_LENGTH;
    for (let i = 0; i < 5; i++) {
      const bz = -15.0 + i * 7.5;
      const board = new THREE.Mesh(boardGeo, adMats[(i + 1) % adMats.length]);
      board.position.set(bx, 0.50, bz);
      board.rotation.y = xSide === 1 ? -Math.PI / 2 : Math.PI / 2;
      group.add(board);
    }
  }

  // 7. Team Dugouts / Technical Shelters on -Z side behind ad boards
  const dugoutBaseGeo = new THREE.BoxGeometry(5.8, 0.16, 1.7);
  const dugoutBackGeo = new THREE.BoxGeometry(5.8, 1.75, 0.10);
  const dugoutSideGeo = new THREE.BoxGeometry(0.10, 1.75, 1.6);
  const dugoutPostGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.85, 8);
  const dugoutCanopyGeo = new THREE.BoxGeometry(6.0, 0.10, 1.85);
  const seatBucketGeo = new THREE.BoxGeometry(0.48, 0.58, 0.46);
  const dugoutGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.44,
  });
  const dugoutFrameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.72 });
  const homeSeatMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.45 });
  const awaySeatMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
  disposables.push(
    dugoutBaseGeo,
    dugoutBackGeo,
    dugoutSideGeo,
    dugoutPostGeo,
    dugoutCanopyGeo,
    seatBucketGeo,
    dugoutGlassMat,
    dugoutFrameMat,
    homeSeatMat,
    awaySeatMat,
  );

  for (const [dx, isHome] of [[-8.5, true], [8.5, false]] as Array<[number, boolean]>) {
    const shelter = new THREE.Group();
    shelter.position.set(dx, 0, -21.05);

    const base = new THREE.Mesh(dugoutBaseGeo, dugoutFrameMat);
    base.position.y = 0.08;
    const back = new THREE.Mesh(dugoutBackGeo, dugoutGlassMat);
    back.position.set(0, 0.96, -0.78);
    const leftSide = new THREE.Mesh(dugoutSideGeo, dugoutGlassMat);
    leftSide.position.set(-2.85, 0.96, 0.0);
    const rightSide = new THREE.Mesh(dugoutSideGeo, dugoutGlassMat);
    rightSide.position.set(2.85, 0.96, 0.0);
    const roof = new THREE.Mesh(dugoutCanopyGeo, dugoutFrameMat);
    roof.position.set(0, 1.88, 0.02);
    roof.rotation.x = 0.06;
    shelter.add(base, back, leftSide, rightSide, roof);

    for (const px of [-2.85, 0, 2.85]) {
      const rearPost = new THREE.Mesh(dugoutPostGeo, dugoutFrameMat);
      rearPost.position.set(px, 0.96, -0.78);
      shelter.add(rearPost);
    }
    for (const px of [-2.85, 2.85]) {
      const frontPost = new THREE.Mesh(dugoutPostGeo, dugoutFrameMat);
      frontPost.position.set(px, 0.96, 0.78);
      shelter.add(frontPost);
    }

    for (let s = 0; s < 5; s++) {
      const seat = new THREE.Mesh(seatBucketGeo, isHome ? homeSeatMat : awaySeatMat);
      seat.position.set(-2.0 + s * 1.0, 0.45, -0.25);
      shelter.add(seat);
    }
    group.add(shelter);
  }

  // 8. Multi-Tier Bowl Stadium Stands + Fascia + Roof Trusses
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0x222e40,
    roughness: 0.85,
    metalness: 0.1,
  });
  const fasciaMat = new THREE.MeshStandardMaterial({
    color: 0x111c2e,
    roughness: 0.48,
    metalness: 0.45,
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.25,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x162133,
    roughness: 0.48,
    metalness: 0.55,
  });
  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.35,
    metalness: 0.78,
  });
  disposables.push(concreteMat, fasciaMat, roofMat, trussMat);

  const tierCount = 5;
  const sideStandLen = 68;
  const endStandLen = 42;
  const tierDepth = 2.15;
  const tierHeight = 1.05;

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

  // Corner bowl connectors (closes the 4 stadium corners cleanly)
  const cornerBlockGeo = new THREE.BoxGeometry(10.5, 5.25, 10.5);
  disposables.push(cornerBlockGeo);
  for (const [cx, cz] of [[-38.5, -26.5], [38.5, -26.5], [-38.5, 26.5], [38.5, 26.5]]) {
    const corner = new THREE.Mesh(cornerBlockGeo, concreteMat);
    corner.position.set(cx, 2.6, cz);
    corner.rotation.y = Math.PI / 4;
    group.add(corner);
  }

  // Glowing tier fascia perimeter ribbon along front & upper stands
  const sideFasciaGeo = new THREE.BoxGeometry(68, 0.36, 0.25);
  const endFasciaGeo = new THREE.BoxGeometry(0.25, 0.36, 42);
  disposables.push(sideFasciaGeo, endFasciaGeo);
  for (const zSide of [-1, 1]) {
    const f = new THREE.Mesh(sideFasciaGeo, fasciaMat);
    f.position.set(0, 1.15, zSide * 22.15);
    group.add(f);
  }
  for (const xSide of [-1, 1]) {
    const f = new THREE.Mesh(endFasciaGeo, fasciaMat);
    f.position.set(xSide * 33.95, 1.15, 0);
    group.add(f);
  }

  // Stadium Canopy Roof + Steel Cantilever Trusses (North, South & End Stands)
  const sideCanopyGeo = new THREE.BoxGeometry(72, 0.42, 12.2);
  const endCanopyGeo = new THREE.BoxGeometry(11.5, 0.42, 44);
  const trussBeamGeo = new THREE.BoxGeometry(0.32, 0.55, 12.0);
  disposables.push(sideCanopyGeo, endCanopyGeo, trussBeamGeo);

  for (const zSide of [-1, 1]) {
    const canopy = new THREE.Mesh(sideCanopyGeo, roofMat);
    canopy.position.set(0, 8.6, zSide * 28.0);
    canopy.rotation.x = zSide * -0.14;
    group.add(canopy);

    for (let tx = -30; tx <= 30; tx += 10) {
      const beam = new THREE.Mesh(trussBeamGeo, trussMat);
      beam.position.set(tx, 8.25, zSide * 28.0);
      beam.rotation.x = zSide * -0.14;
      group.add(beam);
    }
  }
  for (const xSide of [-1, 1]) {
    const canopy = new THREE.Mesh(endCanopyGeo, roofMat);
    canopy.position.set(xSide * 39.5, 8.6, 0);
    canopy.rotation.z = xSide * 0.14;
    group.add(canopy);
  }

  // 9. Instanced Stadium Seats across all tiers (1 draw call)
  const seatGeo = new THREE.BoxGeometry(0.46, 0.44, 0.42);
  const seatMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.55,
    metalness: 0.08,
  });
  disposables.push(seatGeo, seatMat);

  const seatSideCols = 84;
  const seatEndCols = 52;
  const totalSeats = (seatSideCols * 2 + seatEndCols * 2) * tierCount;
  const seatsMesh = new THREE.InstancedMesh(seatGeo, seatMat, totalSeats);
  seatsMesh.frustumCulled = false;

  const seatDummy = new THREE.Object3D();
  const seatColor = new THREE.Color();
  let seatIdx = 0;

  for (let t = 0; t < tierCount; t++) {
    const sy = t * tierHeight + tierHeight + 0.18;
    const isGoldRow = t === 2;
    for (const zSide of [-1, 1]) {
      const sz = zSide * (22.9 + t * tierDepth);
      for (let c = 0; c < seatSideCols; c++) {
        const sx = -32.2 + (c / (seatSideCols - 1)) * 64.4;
        seatDummy.position.set(sx, sy, sz);
        seatDummy.rotation.set(0, zSide === -1 ? 0 : Math.PI, 0);
        seatDummy.updateMatrix();
        seatsMesh.setMatrixAt(seatIdx, seatDummy.matrix);
        seatColor.setHex(isGoldRow ? 0xd97706 : c % 7 === 0 ? 0x334155 : 0x1e40af);
        seatsMesh.setColorAt(seatIdx, seatColor);
        seatIdx++;
      }
    }
    for (const xSide of [-1, 1]) {
      const sx = xSide * (34.7 + t * tierDepth);
      for (let c = 0; c < seatEndCols; c++) {
        const sz = -19.5 + (c / (seatEndCols - 1)) * 39.0;
        seatDummy.position.set(sx, sy, sz);
        seatDummy.rotation.set(0, xSide === -1 ? Math.PI / 2 : -Math.PI / 2, 0);
        seatDummy.updateMatrix();
        seatsMesh.setMatrixAt(seatIdx, seatDummy.matrix);
        seatColor.setHex(xSide === 1 ? (isGoldRow ? 0xf8fafc : 0x991b1b) : (isGoldRow ? 0xd97706 : 0x1e40af));
        seatsMesh.setColorAt(seatIdx, seatColor);
        seatIdx++;
      }
    }
  }
  seatsMesh.instanceMatrix.needsUpdate = true;
  if (seatsMesh.instanceColor) seatsMesh.instanceColor.needsUpdate = true;
  seatsMesh.computeBoundingSphere();
  group.add(seatsMesh);

  // 10. Sculpted Animated Crowd Silhouettes (LatheGeometry torso + shoulders + head)
  const maxCrowd = quality === 'High' ? 1900 : quality === 'Medium' ? 1150 : 480;
  const specProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.21, 0.02),
    new THREE.Vector2(0.23, 0.42),
    new THREE.Vector2(0.11, 0.56),
    new THREE.Vector2(0.145, 0.66),
    new THREE.Vector2(0.135, 0.78),
    new THREE.Vector2(0.0, 0.85),
  ];
  const crowdGeo = new THREE.LatheGeometry(specProfile, 10);
  const crowdMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.05,
  });
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, maxCrowd);
  crowdMesh.frustumCulled = false;
  disposables.push(crowdGeo, crowdMat);

  const crowdBasePositions = new Float32Array(maxCrowd * 3);
  const crowdBaseScales = new Float32Array(maxCrowd);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const palette = [0x1d4ed8, 0xfacc15, 0xdc2626, 0xf8fafc, 0x334155, 0x0ea5e9, 0x64748b];

  for (let i = 0; i < maxCrowd; i++) {
    const section = i % 4;
    const tier = Math.floor(Math.random() * tierCount);
    const y = tier * tierHeight + tierHeight + 0.14;
    let cx = 0;
    let cz = 0;

    if (section < 2) {
      const zSide = section === 0 ? -1 : 1;
      cx = (Math.random() - 0.5) * 63;
      cz = zSide * (22.9 + tier * tierDepth + (Math.random() - 0.5) * 0.65);
    } else {
      const xSide = section === 2 ? -1 : 1;
      cx = xSide * (34.7 + tier * tierDepth + (Math.random() - 0.5) * 0.65);
      cz = (Math.random() - 0.5) * 38;
    }

    const scale = 0.88 + Math.random() * 0.28;
    crowdBasePositions[i * 3] = cx;
    crowdBasePositions[i * 3 + 1] = y;
    crowdBasePositions[i * 3 + 2] = cz;
    crowdBaseScales[i] = scale;

    dummy.position.set(cx, y, cz);
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.y = Math.atan2(-cx, -cz);
    dummy.updateMatrix();
    crowdMesh.setMatrixAt(i, dummy.matrix);

    const homeSectionBias = section === 3 ? (i % 3 === 0 ? 0xf8fafc : 0xdc2626) : palette[i % palette.length];
    color.setHex(homeSectionBias);
    crowdMesh.setColorAt(i, color);
  }
  crowdMesh.instanceMatrix.needsUpdate = true;
  if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
  crowdMesh.computeBoundingSphere();
  group.add(crowdMesh);

  // 11. 4 Architectural Corner Floodlight Towers + Multi-Lamp LED Arrays + Volumetric Cones
  const pylonGeo = new THREE.CylinderGeometry(0.36, 0.64, 24, 10);
  const pylonMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.36,
    metalness: 0.8,
  });
  const frameGeo = new THREE.BoxGeometry(4.4, 2.3, 0.45);
  const lampCellGeo = new THREE.BoxGeometry(0.85, 0.55, 0.16);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 2.8,
    roughness: 0.15,
  });

  // Grayscale alphaMap for subtle upper-tower beam falloff (never slices camera)
  const coneCanvas = document.createElement('canvas');
  coneCanvas.width = 64;
  coneCanvas.height = 128;
  const coneCtx = coneCanvas.getContext('2d')!;
  const coneGrad = coneCtx.createLinearGradient(0, 0, 0, 128);
  coneGrad.addColorStop(0.0, '#ffffff');
  coneGrad.addColorStop(0.35, '#666666');
  coneGrad.addColorStop(0.75, '#1a1a1a');
  coneGrad.addColorStop(1.0, '#000000');
  coneCtx.fillStyle = coneGrad;
  coneCtx.fillRect(0, 0, 64, 128);
  const coneTex = new THREE.CanvasTexture(coneCanvas);

  // Soft radial floodlight lens flare sprite
  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = 128;
  haloCanvas.height = 128;
  const haloCtx = haloCanvas.getContext('2d')!;
  const haloGrad = haloCtx.createRadialGradient(64, 64, 2, 64, 64, 64);
  haloGrad.addColorStop(0.0, 'rgba(255, 251, 235, 0.92)');
  haloGrad.addColorStop(0.28, 'rgba(254, 243, 199, 0.36)');
  haloGrad.addColorStop(0.65, 'rgba(186, 230, 253, 0.08)');
  haloGrad.addColorStop(1.0, 'rgba(186, 230, 253, 0.0)');
  haloCtx.fillStyle = haloGrad;
  haloCtx.fillRect(0, 0, 128, 128);
  const haloTex = new THREE.CanvasTexture(haloCanvas);
  haloTex.colorSpace = THREE.SRGBColorSpace;

  const haloMat = new THREE.SpriteMaterial({
    map: haloTex,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const coneGeo = new THREE.ConeGeometry(4.2, 11.5, 18, 1, true);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfef9c3,
    alphaMap: coneTex,
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(
    pylonGeo,
    pylonMat,
    frameGeo,
    lampCellGeo,
    lampMat,
    coneTex,
    haloTex,
    haloMat,
    coneGeo,
    coneMat,
  );

  const floodlightCones: THREE.Mesh[] = [];
  const towerPositions: Array<[number, number]> = [
    [-37.5, -25.5],
    [37.5, -25.5],
    [-37.5, 25.5],
    [37.5, 25.5],
  ];

  for (const [tx, tz] of towerPositions) {
    const tower = new THREE.Group();
    tower.position.set(tx, 0, tz);

    const pole = new THREE.Mesh(pylonGeo, pylonMat);
    pole.position.y = 12;
    tower.add(pole);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 24.2, 0);
    headGroup.lookAt(0, 0, 0);

    const backing = new THREE.Mesh(frameGeo, goalCollarMat);
    headGroup.add(backing);

    for (let r = -1; r <= 1; r++) {
      for (let c = -1; c <= 1; c++) {
        const cell = new THREE.Mesh(lampCellGeo, lampMat);
        cell.position.set(c * 1.25, r * 0.68, 0.24);
        headGroup.add(cell);
      }
    }
    tower.add(headGroup);

    const halo = new THREE.Sprite(haloMat);
    halo.position.set(0, 24.2, 0);
    halo.scale.set(10.5, 10.5, 1);
    tower.add(halo);

    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(0, 24.0, 0);
    const dirToCenter = new THREE.Vector3(-tx, -24, -tz).normalize();
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dirToCenter);
    cone.position.addScaledVector(dirToCenter, 5.75);
    tower.add(cone);
    floodlightCones.push(cone);

    group.add(tower);
  }

  return {
    group,
    crowdMesh,
    crowdBasePositions,
    crowdBaseScales,
    crowdCount: maxCrowd,
    floodlightCones,
    cornerFlags,
    dispose: () => {
      for (const item of disposables) item.dispose();
    },
  };
}
