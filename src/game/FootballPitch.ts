import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PITCH_CONFIG, QualityLevel } from './types';

export interface StadiumBuildResult {
  group: THREE.Group;
  crowdMesh: THREE.InstancedMesh;
  crowdBasePositions: Float32Array;
  crowdBaseScales: Float32Array;
  crowdBaseYaws: Float32Array;
  crowdCount: number;
  maxCrowdCount: number;
  floodlightCones: THREE.Mesh[];
  floodlightSpotLights: THREE.SpotLight[];
  cornerFlags: THREE.Mesh[];
  applyQuality: (quality: QualityLevel, isSoftwareGl: boolean) => void;
  dispose: () => void;
}

const MAX_CROWD_COUNT = 1900;
const MEDIUM_CROWD_COUNT = 1150;
const LOW_CROWD_COUNT = 480;

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSkyDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color(0x030814) },
      uMidSkyColor: { value: new THREE.Color(0x09162e) },
      uHorizonColor: { value: new THREE.Color(0x162d50) },
      uGlowColor: { value: new THREE.Color(0x284e82) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGlowColor;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.2, 1.0);
        float up = clamp(dir.y, 0.0, 1.0);

        // Multi-stop twilight stadium gradient
        vec3 col = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.28, up));
        col = mix(col, uZenithColor, smoothstep(0.24, 0.88, up));

        // Subtle horizon atmospheric haze matching fog
        float haze = exp(-abs(h) * 8.5) * 0.42;
        col = mix(col, uHorizonColor * 1.12, haze);

        // Soft stadium floodlight dome scattering above the 4 corners
        float stadiumHalo = exp(-pow((up - 0.14) * 3.8, 2.0)) * 0.16;
        col += uGlowColor * stadiumHalo;

        // Crisp procedural sub-pixel stars in upper sky (zero blurry equirectangular blocks)
        if (up > 0.16) {
          vec2 starUv = dir.xz / (dir.y + 0.35) * 140.0;
          vec2 cell = floor(starUv);
          vec2 gv = fract(starUv) - 0.5;
          float rnd = hash21(cell);
          if (rnd > 0.968) {
            vec2 offset = vec2(hash21(cell + 7.1), hash21(cell + 13.7)) - 0.5;
            float d = length(gv - offset * 0.55);
            float star = smoothstep(0.085, 0.0, d) * smoothstep(0.16, 0.48, up);
            float mag = 0.45 + 0.55 * fract(rnd * 97.3);
            col += vec3(0.84, 0.90, 1.0) * star * mag * 0.72;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function createPitchTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 2048;
  const h = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(4207);

  // 1. Alternating mowed grass bands (16 crisp longitudinal stripes)
  const stripeCount = 16;
  const stripeW = w / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#1b6434' : '#23753f';
    ctx.fillRect(i * stripeW, 0, stripeW + 1, h);
  }

  // Subtle cross-cut mow sheen bands
  const rowBands = 12;
  const rowH = h / rowBands;
  for (let r = 0; r < rowBands; r++) {
    ctx.fillStyle = r % 2 === 0 ? 'rgba(255, 255, 255, 0.018)' : 'rgba(0, 0, 0, 0.022)';
    ctx.fillRect(0, r * rowH, w, rowH);
  }

  // Multi-scale organic chlorophyll variation (prevents flat banded look close-up)
  for (let i = 0; i < 650; i++) {
    const px = rng() * w;
    const py = rng() * h;
    const rad = 14 + rng() * 34;
    const g = ctx.createRadialGradient(px, py, 2, px, py, rad);
    const warm = rng() > 0.5;
    g.addColorStop(0, warm ? 'rgba(130, 175, 72, 0.038)' : 'rgba(12, 48, 24, 0.045)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dense fine turf blade flecks
  for (let i = 0; i < 16000; i++) {
    const bright = rng() > 0.48;
    ctx.fillStyle = bright ? 'rgba(195, 235, 165, 0.045)' : 'rgba(6, 30, 14, 0.055)';
    ctx.fillRect(rng() * w, rng() * h, 2, 2);
  }

  // Coordinate helpers with 3.5m / 3.0m apron around playable field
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

  // Darken outer touchline/goal-line apron subtly to frame the playable pitch
  ctx.fillStyle = 'rgba(6, 26, 14, 0.14)';
  ctx.fillRect(0, 0, w, top);
  ctx.fillRect(0, bottom, w, h - bottom);
  ctx.fillRect(0, top, left, bottom - top);
  ctx.fillRect(right, top, w - right, bottom - top);

  // Realistic goalmouth, penalty spot, & kickoff circle turf wear
  const drawWearSpot = (wx: number, wz: number, rx: number, rz: number, alpha: number) => {
    const px = toPxX(wx);
    const pz = toPxZ(wz);
    const g = ctx.createRadialGradient(px, pz, 4, px, pz, rx);
    g.addColorStop(0, `rgba(104, 88, 48, ${alpha})`);
    g.addColorStop(0.55, `rgba(74, 82, 42, ${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(74, 82, 42, 0)');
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
  drawWearSpot(-hl + 1.4, 0, 52, 90, 0.28);
  drawWearSpot(hl - 1.4, 0, 52, 90, 0.28);
  drawWearSpot(-hl + 6.0, 0, 22, 22, 0.18);
  drawWearSpot(hl - 6.0, 0, 22, 22, 0.18);
  drawWearSpot(0, 0, 28, 28, 0.14);

  // Crisp chalk pitch markings (~13.5 cm realistic line width)
  ctx.strokeStyle = 'rgba(244, 248, 250, 0.94)';
  ctx.fillStyle = 'rgba(244, 248, 250, 0.94)';
  ctx.lineWidth = 4.6;

  ctx.strokeRect(left, top, right - left, bottom - top);

  ctx.beginPath();
  ctx.moveTo(midX, top);
  ctx.lineTo(midX, bottom);
  ctx.stroke();

  const circleR = (PITCH_CONFIG.CENTER_CIRCLE_RADIUS / totalWorldX) * w;
  ctx.beginPath();
  ctx.arc(midX, midZ, circleR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(midX, midZ, 6.2, 0, Math.PI * 2);
  ctx.fill();

  const penLen = PITCH_CONFIG.PENALTY_AREA_LENGTH;
  const penHalfW = PITCH_CONFIG.PENALTY_AREA_WIDTH / 2;
  const gaLen = PITCH_CONFIG.GOAL_AREA_LENGTH;
  const gaHalfW = PITCH_CONFIG.GOAL_AREA_WIDTH / 2;

  ctx.strokeRect(left, toPxZ(-penHalfW), toPxX(-hl + penLen) - left, toPxZ(penHalfW) - toPxZ(-penHalfW));
  ctx.strokeRect(left, toPxZ(-gaHalfW), toPxX(-hl + gaLen) - left, toPxZ(gaHalfW) - toPxZ(-gaHalfW));
  const leftSpotX = toPxX(-hl + 6.0);
  ctx.beginPath();
  ctx.arc(leftSpotX, midZ, 5.0, 0, Math.PI * 2);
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
  ctx.arc(rightSpotX, midZ, 5.0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(rightSpotX, midZ, circleR * 0.72, Math.PI - 0.7, Math.PI + 0.7);
  ctx.stroke();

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

  // Technical area dashed boxes on -Z apron
  ctx.save();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.58)';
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

function createTurfNormalTexture(maxAnisotropy: number): THREE.DataTexture {
  const size = 512;
  const height = new Float32Array(size * size);
  const rng = createSeededRng(9137);

  // Seamless periodic multi-scale grass blade + tuft heightfield
  for (let i = 0; i < 4200; i++) {
    const bx = Math.floor(rng() * size);
    const by = Math.floor(rng() * size);
    const len = 3 + Math.floor(rng() * 5);
    const dx = rng() > 0.5 ? 1 : -1;
    const val = 0.25 + rng() * 0.75;
    for (let s = 0; s < len; s++) {
      const px = (bx + Math.round((s * dx) / 3) + size) & (size - 1);
      const py = (by + s) & (size - 1);
      height[py * size + px] = Math.min(1, height[py * size + px] + val * (1 - s / (len + 1)));
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      height[y * size + x] += rng() * 0.28;
    }
  }

  const data = new Uint8Array(size * size * 4);
  const strength = 2.1;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) & (size - 1);
    const yp = (y + 1) & (size - 1);
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) & (size - 1);
      const xp = (x + 1) & (size - 1);
      const dX = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dY = (height[yp * size + x] - height[ym * size + x]) * strength;
      const nx = -dX;
      const ny = -dY;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(28, 18);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createTurfRoughnessTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 640;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(3311);

  // Directional mow stripe roughness contrast (eliminates uniform plastic sheen)
  const stripeCount = 16;
  const stripeW = w / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    const v = i % 2 === 0 ? 208 : 234; // ~0.815 vs ~0.918 roughness
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(i * stripeW, 0, stripeW + 1, h);
  }

  for (let i = 0; i < 12000; i++) {
    const v = Math.floor(195 + rng() * 52);
    ctx.fillStyle = `rgba(${v},${v},${v},0.45)`;
    ctx.fillRect(rng() * w, rng() * h, 3, 2);
  }

  // Slightly drier/matte goalmouth wear zones
  const apronX = 3.5;
  const totalWorldX = PITCH_CONFIG.LENGTH + apronX * 2;
  const toPxX = (wx: number) => ((wx + totalWorldX / 2) / totalWorldX) * w;
  for (const wx of [-PITCH_CONFIG.HALF_LENGTH + 1.4, PITCH_CONFIG.HALF_LENGTH - 1.4]) {
    const px = toPxX(wx);
    const g = ctx.createRadialGradient(px, h / 2, 4, px, h / 2, 54);
    g.addColorStop(0, 'rgba(246, 246, 246, 0.75)');
    g.addColorStop(1, 'rgba(246, 246, 246, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, h / 2, 54, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createConcreteTexture(
  maxAnisotropy: number,
  baseRgb: [number, number, number],
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = createSeededRng(7717 + baseRgb[0]);

  ctx.fillStyle = `rgb(${baseRgb[0]},${baseRgb[1]},${baseRgb[2]})`;
  ctx.fillRect(0, 0, size, size);

  // Subtle architectural panel grid
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.20)';
  ctx.lineWidth = 2;
  for (let p = 0; p < size; p += 64) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Mineral speckle
  for (let i = 0; i < 2800; i++) {
    const light = rng() > 0.5;
    ctx.fillStyle = light ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(rng() * size, rng() * size, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createRoofCladdingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#182438';
  ctx.fillRect(0, 0, size, size);

  for (let x = 0; x < size; x += 16) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    ctx.fillRect(x, 0, 3, size);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    ctx.fillRect(x + 12, 0, 4, size);
  }

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 2;
  for (let y = 0; y < size; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 3);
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
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.lineWidth = 2.4;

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

function createAdBoardTexture(
  text: string,
  subtext: string,
  bg: string,
  fg: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, bg);
  grad.addColorStop(0.5, '#09111f');
  grad.addColorStop(1, bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 96);

  // Accent bars
  ctx.fillStyle = fg;
  ctx.fillRect(0, 0, 512, 6);
  ctx.fillRect(0, 90, 512, 6);
  ctx.fillRect(14, 18, 6, 60);
  ctx.fillRect(492, 18, 6, 60);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 35px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 39);

  ctx.fillStyle = fg;
  ctx.font = '700 15px "Barlow Condensed", sans-serif';
  ctx.fillText(subtext, 256, 69);

  // Subtle LED matrix scanline overlay
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let y = 0; y < 96; y += 4) {
    ctx.fillRect(0, y, 512, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createCornerBandGeometry(
  xSign: -1 | 1,
  zSign: -1 | 1,
  xInnerEdge: number,
  xOuterEdge: number,
  zInnerEdge: number,
  zOuterEdge: number,
  xJoin: number,
  zJoin: number,
  height: number,
): THREE.BufferGeometry {
  // Shape in XY plane, rotated -PI/2 on X so shape Y maps to -worldZ; pass negative z values to shape Y
  const pts: Array<[number, number]> = [
    [xSign * xJoin, -zSign * zInnerEdge],
    [xSign * xInnerEdge, -zSign * zJoin],
    [xSign * xOuterEdge, -zSign * zJoin],
    [xSign * xOuterEdge, -zSign * zOuterEdge],
    [xSign * xJoin, -zSign * zOuterEdge],
  ];
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function createSeatGeometry(): THREE.BufferGeometry {
  const pan = new THREE.BoxGeometry(0.42, 0.10, 0.36).toNonIndexed();
  pan.translate(0, 0.05, 0.03);
  const back = new THREE.BoxGeometry(0.42, 0.38, 0.09).toNonIndexed();
  back.rotateX(-0.14);
  back.translate(0, 0.24, -0.14);
  const merged = mergeGeometries([pan, back], false);
  pan.dispose();
  back.dispose();
  if (!merged) return new THREE.BoxGeometry(0.42, 0.42, 0.38);
  merged.deleteAttribute('uv');
  return merged;
}

function createSpectatorGeometry(): THREE.BufferGeometry {
  // Articulated torso + shoulders + neck + head silhouette (~84 tris, 1 instanced draw call)
  const torso = new THREE.CylinderGeometry(0.155, 0.14, 0.36, 6).toNonIndexed();
  torso.translate(0, 0.20, 0);

  const shoulders = new THREE.BoxGeometry(0.39, 0.14, 0.19).toNonIndexed();
  shoulders.translate(0, 0.41, 0);

  const neck = new THREE.CylinderGeometry(0.055, 0.065, 0.07, 5).toNonIndexed();
  neck.translate(0, 0.51, 0);

  const head = new THREE.SphereGeometry(0.11, 6, 5).toNonIndexed();
  head.scale(0.92, 1.08, 0.96);
  head.translate(0, 0.62, 0);

  const merged = mergeGeometries([torso, shoulders, neck, head], false);
  torso.dispose();
  shoulders.dispose();
  neck.dispose();
  head.dispose();
  if (!merged) return new THREE.BoxGeometry(0.35, 0.72, 0.22);
  merged.deleteAttribute('uv');
  return merged;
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
  const collarGeo = new THREE.CylinderGeometry(pr * 1.18, pr * 1.18, 0.16, 16);
  const crossbarGeo = new THREE.CylinderGeometry(pr, pr, ghw * 2 + pr * 2, 16);
  const cornerElbowGeo = new THREE.SphereGeometry(pr * 1.05, 12, 10);
  const stanchionGeo = new THREE.CylinderGeometry(pr * 0.52, pr * 0.52, gd, 10);
  const backBarGeo = new THREE.CylinderGeometry(pr * 0.5, pr * 0.5, ghw * 2, 10);
  const diagPoleGeo = new THREE.CylinderGeometry(pr * 0.34, pr * 0.34, 2.55, 8);
  disposables.push(postGeo, collarGeo, crossbarGeo, cornerElbowGeo, stanchionGeo, backBarGeo, diagPoleGeo);

  for (const zSign of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(gx, gh / 2, zSign * ghw);
    post.castShadow = true;
    goal.add(post);

    const baseCollar = new THREE.Mesh(collarGeo, collarMat);
    baseCollar.position.set(gx, 0.08, zSign * ghw);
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
    backPost.scale.set(0.58, 0.92, 0.58);
    backPost.position.set(backX, (gh * 0.92) / 2, zSign * ghw);
    goal.add(backPost);

    const tension = new THREE.Mesh(diagPoleGeo, collarMat);
    tension.position.set(backX + side * 0.45, gh * 0.5, zSign * ghw);
    tension.rotation.z = side * 0.34;
    goal.add(tension);
  }

  const backNetGeo = new THREE.PlaneGeometry(ghw * 2, gh * 0.92, 6, 4);
  const topNetGeo = new THREE.PlaneGeometry(gd, ghw * 2, 4, 6);
  const sideNetGeo = new THREE.PlaneGeometry(gd, gh * 0.96, 4, 4);
  disposables.push(backNetGeo, topNetGeo, sideNetGeo);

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

  // 0. Procedural Night Sky Dome
  const skyGeo = new THREE.SphereGeometry(240, 36, 20);
  const skyMat = createSkyDomeMaterial();
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);
  disposables.push(skyGeo, skyMat);

  // 1. Exterior Stadium Plaza Grounds
  const plazaTex = createConcreteTexture(maxAniso, [14, 23, 36], 28, 28);
  const horizonGeo = new THREE.PlaneGeometry(420, 420);
  const horizonMat = new THREE.MeshStandardMaterial({
    map: plazaTex,
    roughness: 0.94,
    metalness: 0.04,
  });
  const horizonMesh = new THREE.Mesh(horizonGeo, horizonMat);
  horizonMesh.rotation.x = -Math.PI / 2;
  horizonMesh.position.y = -0.14;
  horizonMesh.receiveShadow = true;
  group.add(horizonMesh);
  disposables.push(plazaTex, horizonGeo, horizonMat);

  // 2. Stadium Technical Track Apron & Outer Turf Collar
  const trackTex = createConcreteTexture(maxAniso, [26, 37, 54], 10, 7);
  const trackGeo = new THREE.PlaneGeometry(82, 56);
  const trackMat = new THREE.MeshStandardMaterial({
    map: trackTex,
    roughness: 0.86,
    metalness: 0.08,
  });
  const trackMesh = new THREE.Mesh(trackGeo, trackMat);
  trackMesh.rotation.x = -Math.PI / 2;
  trackMesh.position.y = -0.04;
  trackMesh.receiveShadow = true;
  group.add(trackMesh);
  disposables.push(trackTex, trackGeo, trackMat);

  const collarTurfGeo = new THREE.PlaneGeometry(PITCH_CONFIG.LENGTH + 11.0, PITCH_CONFIG.WIDTH + 9.5);
  const collarTurfMat = new THREE.MeshStandardMaterial({
    color: 0x134226,
    roughness: 0.90,
    metalness: 0.01,
  });
  const collarTurf = new THREE.Mesh(collarTurfGeo, collarTurfMat);
  collarTurf.rotation.x = -Math.PI / 2;
  collarTurf.position.y = -0.018;
  collarTurf.receiveShadow = true;
  group.add(collarTurf);
  disposables.push(collarTurfGeo, collarTurfMat);

  // 3. Football Pitch Turf (PBR Albedo + Seamless Blade Normal Map + Mow-Stripe Roughness Map)
  const pitchTex = createPitchTexture(maxAniso);
  const turfNormalMap = createTurfNormalTexture(maxAniso);
  const turfRoughnessMap = createTurfRoughnessTexture(maxAniso);
  const pitchGeo = new THREE.PlaneGeometry(PITCH_CONFIG.LENGTH + 7.0, PITCH_CONFIG.WIDTH + 6.0);
  const pitchMat = new THREE.MeshStandardMaterial({
    map: pitchTex,
    normalMap: turfNormalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: turfRoughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.28,
  });
  const pitchMesh = new THREE.Mesh(pitchGeo, pitchMat);
  pitchMesh.rotation.x = -Math.PI / 2;
  pitchMesh.position.y = 0;
  pitchMesh.receiveShadow = true;
  group.add(pitchMesh);
  disposables.push(pitchTex, turfNormalMap, turfRoughnessMap, pitchGeo, pitchMat);

  // 4. Pro-Grade Goals
  const postMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    roughness: 0.20,
    metalness: 0.35,
    clearcoat: 0.45,
  });
  const goalCollarMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.55,
  });
  const netTex = createNetTexture();
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    roughness: 0.88,
  });
  disposables.push(postMat, goalCollarMat, netTex, netMat);

  group.add(buildGoalAssembly(-1, postMat, goalCollarMat, netMat, disposables));
  group.add(buildGoalAssembly(1, postMat, goalCollarMat, netMat, disposables));

  // 5. 4 Animated Corner Flags
  const flagPoleGeo = new THREE.CylinderGeometry(0.025, 0.028, 1.45, 8);
  const flagSocketGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.07, 8);
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0);
  flagShape.lineTo(0.44, -0.10);
  flagShape.lineTo(0, -0.25);
  flagShape.closePath();
  const flagClothGeo = new THREE.ShapeGeometry(flagShape, 4);
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28, metalness: 0.25 });
  const flagHomeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55, side: THREE.DoubleSide });
  const flagAwayMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.55, side: THREE.DoubleSide });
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
    socket.position.y = 0.035;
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
      emissiveIntensity: 0.38,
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

      const cap = new THREE.Mesh(boardFrameGeo, goalCollarMat);
      cap.position.set(bx, 1.02, bz);
      cap.rotation.y = Math.PI / 2;
      group.add(cap);
    }
  }

  // 7. Upgraded Team Dugouts / Technical Shelters on -Z side
  const dugoutBaseGeo = new THREE.BoxGeometry(5.9, 0.16, 1.75);
  const dugoutBackGeo = new THREE.BoxGeometry(5.8, 1.78, 0.08);
  const dugoutSideGeo = new THREE.BoxGeometry(0.08, 1.78, 1.6);
  const dugoutPostGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.88, 8);
  const dugoutCanopyGeo = new THREE.BoxGeometry(6.05, 0.10, 1.9);
  const dugoutHeaderGeo = new THREE.BoxGeometry(5.9, 0.24, 0.12);
  const seatBucketGeo = createSeatGeometry();
  const dugoutGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    roughness: 0.10,
    metalness: 0.12,
    clearcoat: 0.6,
    transparent: true,
    opacity: 0.40,
  });
  const dugoutFrameMat = new THREE.MeshStandardMaterial({ color: 0x162030, roughness: 0.34, metalness: 0.76 });
  const homeSeatMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.45 });
  const awaySeatMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
  disposables.push(
    dugoutBaseGeo,
    dugoutBackGeo,
    dugoutSideGeo,
    dugoutPostGeo,
    dugoutCanopyGeo,
    dugoutHeaderGeo,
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
    back.position.set(0, 0.98, -0.78);
    const leftSide = new THREE.Mesh(dugoutSideGeo, dugoutGlassMat);
    leftSide.position.set(-2.85, 0.98, 0.0);
    const rightSide = new THREE.Mesh(dugoutSideGeo, dugoutGlassMat);
    rightSide.position.set(2.85, 0.98, 0.0);
    const roof = new THREE.Mesh(dugoutCanopyGeo, dugoutFrameMat);
    roof.position.set(0, 1.90, 0.02);
    roof.rotation.x = 0.08;
    const header = new THREE.Mesh(dugoutHeaderGeo, isHome ? homeSeatMat : awaySeatMat);
    header.position.set(0, 1.92, 0.91);
    shelter.add(base, back, leftSide, rightSide, roof, header);

    for (const px of [-2.85, 0, 2.85]) {
      const rearPost = new THREE.Mesh(dugoutPostGeo, dugoutFrameMat);
      rearPost.position.set(px, 0.98, -0.78);
      shelter.add(rearPost);
    }
    for (const px of [-2.85, 2.85]) {
      const frontPost = new THREE.Mesh(dugoutPostGeo, dugoutFrameMat);
      frontPost.position.set(px, 0.98, 0.78);
      shelter.add(frontPost);
    }
    for (let s = 0; s < 5; s++) {
      const seat = new THREE.Mesh(seatBucketGeo, isHome ? homeSeatMat : awaySeatMat);
      seat.position.set(-2.0 + s * 1.0, 0.34, -0.22);
      seat.scale.set(1.15, 1.25, 1.15);
      shelter.add(seat);
    }
    group.add(shelter);
  }

  // 8. Large-Scale 2-Tier Enclosed Stadium Bowl, Mitered Corners, Vomitories, Concourses, Exterior Facade & Cantilever Roof
  const concreteTex = createConcreteTexture(maxAniso, [33, 44, 62], 8, 2);
  const concreteMat = new THREE.MeshStandardMaterial({
    map: concreteTex,
    roughness: 0.86,
    metalness: 0.06,
  });
  const wallConcreteTex = createConcreteTexture(maxAniso, [24, 33, 48], 10, 3);
  const exteriorWallMat = new THREE.MeshStandardMaterial({
    map: wallConcreteTex,
    roughness: 0.84,
    metalness: 0.10,
  });
  const fasciaMat = new THREE.MeshStandardMaterial({
    color: 0x0f1b2e,
    roughness: 0.42,
    metalness: 0.45,
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.42,
  });
  const warmConcourseMat = new THREE.MeshStandardMaterial({
    color: 0x0b1220,
    roughness: 0.6,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.35,
  });
  const tunnelFrameMat = new THREE.MeshStandardMaterial({
    color: 0x060b14,
    roughness: 0.85,
  });
  const roofTex = createRoofCladdingTexture(maxAniso);
  const roofMat = new THREE.MeshStandardMaterial({
    map: roofTex,
    roughness: 0.44,
    metalness: 0.58,
  });
  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.34,
    metalness: 0.80,
  });
  const polycarbonateMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    roughness: 0.22,
    metalness: 0.10,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  disposables.push(
    concreteTex,
    concreteMat,
    wallConcreteTex,
    exteriorWallMat,
    fasciaMat,
    warmConcourseMat,
    tunnelFrameMat,
    roofTex,
    roofMat,
    trussMat,
    polycarbonateMat,
  );

  // Exact bowl coordinates (seamless straight stands + mitered corner quads)
  const sideLen = 68.0; // X in [-34, +34]
  const endLen = 44.0;  // Z in [-22, +22]
  const xJoin = sideLen / 2; // 34
  const zJoin = endLen / 2;  // 22

  const lowerRows = 6;
  const lowerStepD = 1.20;
  const lowerStepH = 0.60;
  const lowerBaseY = 0.70; // front wall rises to 1.30m
  const sideZ0 = 22.8;
  const endX0 = 34.8;

  // Pitch-side retaining walls (front bowl parapet)
  const sideWallGeo = new THREE.BoxGeometry(sideLen, 1.15, 0.45);
  const endWallGeo = new THREE.BoxGeometry(0.45, 1.15, endLen);
  disposables.push(sideWallGeo, endWallGeo);
  for (const zSide of [-1, 1]) {
    const wall = new THREE.Mesh(sideWallGeo, exteriorWallMat);
    wall.position.set(0, 0.575, zSide * (sideZ0 - 0.22));
    group.add(wall);
  }
  for (const xSide of [-1, 1]) {
    const wall = new THREE.Mesh(endWallGeo, exteriorWallMat);
    wall.position.set(xSide * (endX0 - 0.22), 0.575, 0);
    group.add(wall);
  }
  for (const xSign of [-1, 1] as Array<-1 | 1>) {
    for (const zSign of [-1, 1] as Array<-1 | 1>) {
      const cWallGeo = createCornerBandGeometry(
        xSign,
        zSign,
        endX0 - 0.45,
        endX0,
        sideZ0 - 0.45,
        sideZ0,
        xJoin,
        zJoin,
        1.15,
      );
      disposables.push(cWallGeo);
      group.add(new THREE.Mesh(cWallGeo, exteriorWallMat));
    }
  }

  // Lower Tier Steps (6 rows) + Corner Quadrants
  for (let t = 0; t < lowerRows; t++) {
    const topY = lowerBaseY + (t + 1) * lowerStepH;
    const zIn = sideZ0 + t * lowerStepD;
    const xIn = endX0 + t * lowerStepD;

    const sideGeo = new THREE.BoxGeometry(sideLen, topY, lowerStepD);
    const endGeo = new THREE.BoxGeometry(lowerStepD, topY, endLen);
    disposables.push(sideGeo, endGeo);

    for (const zSide of [-1, 1]) {
      const m = new THREE.Mesh(sideGeo, concreteMat);
      m.position.set(0, topY / 2, zSide * (zIn + lowerStepD / 2));
      group.add(m);
    }
    for (const xSide of [-1, 1]) {
      const m = new THREE.Mesh(endGeo, concreteMat);
      m.position.set(xSide * (xIn + lowerStepD / 2), topY / 2, 0);
      group.add(m);
    }
    for (const xSign of [-1, 1] as Array<-1 | 1>) {
      for (const zSign of [-1, 1] as Array<-1 | 1>) {
        const cGeo = createCornerBandGeometry(
          xSign,
          zSign,
          xIn,
          xIn + lowerStepD,
          zIn,
          zIn + lowerStepD,
          xJoin,
          zJoin,
          topY,
        );
        disposables.push(cGeo);
        group.add(new THREE.Mesh(cGeo, concreteMat));
      }
    }
  }

  // Mid-Tier Concourse Walkway + Full-Perimeter Glowing LED Fascia Ribbon
  const midConcourseD = 1.9;
  const midSideZ = sideZ0 + lowerRows * lowerStepD; // 30.0
  const midEndX = endX0 + lowerRows * lowerStepD;   // 42.0
  const midDeckY = lowerBaseY + lowerRows * lowerStepH + 0.35; // 4.65

  const midSideGeo = new THREE.BoxGeometry(sideLen, 0.55, midConcourseD);
  const midEndGeo = new THREE.BoxGeometry(midConcourseD, 0.55, endLen);
  const midSideFasciaGeo = new THREE.BoxGeometry(sideLen, 0.55, 0.24);
  const midEndFasciaGeo = new THREE.BoxGeometry(0.24, 0.55, endLen);
  disposables.push(midSideGeo, midEndGeo, midSideFasciaGeo, midEndFasciaGeo);

  for (const zSide of [-1, 1]) {
    const deck = new THREE.Mesh(midSideGeo, concreteMat);
    deck.position.set(0, midDeckY, zSide * (midSideZ + midConcourseD / 2));
    const ribbon = new THREE.Mesh(midSideFasciaGeo, fasciaMat);
    ribbon.position.set(0, midDeckY + 0.35, zSide * (midSideZ + 0.14));
    group.add(deck, ribbon);
  }
  for (const xSide of [-1, 1]) {
    const deck = new THREE.Mesh(midEndGeo, concreteMat);
    deck.position.set(xSide * (midEndX + midConcourseD / 2), midDeckY, 0);
    const ribbon = new THREE.Mesh(midEndFasciaGeo, fasciaMat);
    ribbon.position.set(xSide * (midEndX + 0.14), midDeckY + 0.35, 0);
    group.add(deck, ribbon);
  }
  for (const xSign of [-1, 1] as Array<-1 | 1>) {
    for (const zSign of [-1, 1] as Array<-1 | 1>) {
      const cDeckGeo = createCornerBandGeometry(
        xSign,
        zSign,
        midEndX,
        midEndX + midConcourseD,
        midSideZ,
        midSideZ + midConcourseD,
        xJoin,
        zJoin,
        0.55,
      );
      const cDeck = new THREE.Mesh(cDeckGeo, concreteMat);
      cDeck.position.y = midDeckY - 0.275;
      const cRibbonGeo = createCornerBandGeometry(
        xSign,
        zSign,
        midEndX,
        midEndX + 0.26,
        midSideZ,
        midSideZ + 0.26,
        xJoin,
        zJoin,
        0.55,
      );
      const cRibbon = new THREE.Mesh(cRibbonGeo, fasciaMat);
      cRibbon.position.y = midDeckY + 0.075;
      disposables.push(cDeckGeo, cRibbonGeo);
      group.add(cDeck, cRibbon);
    }
  }

  // Upper Seating Tier (6 steeper rows rising to y = 11.45m)
  const upperRows = 6;
  const upperStepD = 1.15;
  const upperStepH = 0.96;
  const upperBaseY = 5.20;
  const upperSideZ0 = midSideZ + midConcourseD; // 31.9
  const upperEndX0 = midEndX + midConcourseD;   // 43.9

  for (let t = 0; t < upperRows; t++) {
    const rowY = upperBaseY + (t + 1) * upperStepH;
    const zIn = upperSideZ0 + t * upperStepD;
    const xIn = upperEndX0 + t * upperStepD;
    const stepThick = 1.25;

    const sideGeo = new THREE.BoxGeometry(sideLen, stepThick, upperStepD);
    const endGeo = new THREE.BoxGeometry(upperStepD, stepThick, endLen);
    disposables.push(sideGeo, endGeo);

    for (const zSide of [-1, 1]) {
      const m = new THREE.Mesh(sideGeo, concreteMat);
      m.position.set(0, rowY - stepThick / 2, zSide * (zIn + upperStepD / 2));
      group.add(m);
    }
    for (const xSide of [-1, 1]) {
      const m = new THREE.Mesh(endGeo, concreteMat);
      m.position.set(xSide * (xIn + upperStepD / 2), rowY - stepThick / 2, 0);
      group.add(m);
    }
    for (const xSign of [-1, 1] as Array<-1 | 1>) {
      for (const zSign of [-1, 1] as Array<-1 | 1>) {
        const cGeo = createCornerBandGeometry(
          xSign,
          zSign,
          xIn,
          xIn + upperStepD,
          zIn,
          zIn + upperStepD,
          xJoin,
          zJoin,
          stepThick,
        );
        const cm = new THREE.Mesh(cGeo, concreteMat);
        cm.position.y = rowY - stepThick;
        disposables.push(cGeo);
        group.add(cm);
      }
    }
  }

  // VIP / Media Press Skybox Gallery above -Z Main Stand (visible in broadcast camera!)
  const skyboxBackGeo = new THREE.BoxGeometry(44, 2.5, 2.2);
  const skyboxGlassGeo = new THREE.BoxGeometry(44, 1.9, 0.10);
  const skyboxMullionGeo = new THREE.BoxGeometry(0.16, 2.0, 0.18);
  disposables.push(skyboxBackGeo, skyboxGlassGeo, skyboxMullionGeo);
  const skyboxZ = -(upperSideZ0 + upperRows * upperStepD - 0.6); // -38.2
  const skyboxBack = new THREE.Mesh(skyboxBackGeo, warmConcourseMat);
  skyboxBack.position.set(0, 12.6, skyboxZ - 1.15);
  const skyboxGlass = new THREE.Mesh(skyboxGlassGeo, dugoutGlassMat);
  skyboxGlass.position.set(0, 12.5, skyboxZ);
  group.add(skyboxBack, skyboxGlass);
  for (let mx = -21; mx <= 21; mx += 3.5) {
    const mullion = new THREE.Mesh(skyboxMullionGeo, trussMat);
    mullion.position.set(mx, 12.5, skyboxZ + 0.04);
    group.add(mullion);
  }

  // Rear Bowl Enclosing Walls & Exterior Facade Structural Buttresses
  const rearSideZ = upperSideZ0 + upperRows * upperStepD; // 38.8
  const rearEndX = upperEndX0 + upperRows * upperStepD;   // 50.8
  const rearWallH = 14.8;
  const rearSideWallGeo = new THREE.BoxGeometry(sideLen, rearWallH, 0.9);
  const rearEndWallGeo = new THREE.BoxGeometry(0.9, rearWallH, endLen);
  disposables.push(rearSideWallGeo, rearEndWallGeo);

  for (const zSide of [-1, 1]) {
    const wall = new THREE.Mesh(rearSideWallGeo, exteriorWallMat);
    wall.position.set(0, rearWallH / 2, zSide * (rearSideZ + 0.45));
    group.add(wall);
  }
  for (const xSide of [-1, 1]) {
    const wall = new THREE.Mesh(rearEndWallGeo, exteriorWallMat);
    wall.position.set(xSide * (rearEndX + 0.45), rearWallH / 2, 0);
    group.add(wall);
  }
  for (const xSign of [-1, 1] as Array<-1 | 1>) {
    for (const zSign of [-1, 1] as Array<-1 | 1>) {
      const cRearGeo = createCornerBandGeometry(
        xSign,
        zSign,
        rearEndX,
        rearEndX + 0.9,
        rearSideZ,
        rearSideZ + 0.9,
        xJoin,
        zJoin,
        rearWallH,
      );
      disposables.push(cRearGeo);
      group.add(new THREE.Mesh(cRearGeo, exteriorWallMat));
    }
  }

  // Instanced Exterior Architectural Facade Columns (1 draw call)
  const extPillarGeo = new THREE.BoxGeometry(0.85, 15.4, 1.35);
  disposables.push(extPillarGeo);
  const extColPos: Array<[number, number, number]> = [];
  for (const zSide of [-1, 1]) {
    for (let x = -30; x <= 30; x += 6) {
      extColPos.push([x, zSide * (rearSideZ + 1.15), 0]);
    }
  }
  for (const xSide of [-1, 1]) {
    for (let z = -18; z <= 18; z += 6) {
      extColPos.push([xSide * (rearEndX + 1.15), z, Math.PI / 2]);
    }
  }
  const extPillars = new THREE.InstancedMesh(extPillarGeo, trussMat, extColPos.length);
  const extDummy = new THREE.Object3D();
  extColPos.forEach(([px, pz, ry], idx) => {
    extDummy.position.set(px, 7.7, pz);
    extDummy.rotation.set(0, ry, 0);
    extDummy.updateMatrix();
    extPillars.setMatrixAt(idx, extDummy.matrix);
  });
  extPillars.instanceMatrix.needsUpdate = true;
  extPillars.computeBoundingSphere();
  group.add(extPillars);

  // Recessed Access Vomitory Portals (open cheek walls + lintel framing warm lit concourse)
  const portalCheekGeo = new THREE.BoxGeometry(0.28, 1.38, 1.45);
  const portalLintelGeo = new THREE.BoxGeometry(2.64, 0.28, 1.45);
  const tunnelBackGeo = new THREE.BoxGeometry(2.08, 1.24, 0.14);
  disposables.push(portalCheekGeo, portalLintelGeo, tunnelBackGeo);

  const addVomitoryPortal = (x: number, y: number, z: number, rotY: number, depthSign: number, alongX: boolean) => {
    const portal = new THREE.Group();
    portal.position.set(x, y, z);
    portal.rotation.y = rotY;
    const leftCheek = new THREE.Mesh(portalCheekGeo, tunnelFrameMat);
    leftCheek.position.set(-1.18, 0, 0);
    const rightCheek = new THREE.Mesh(portalCheekGeo, tunnelFrameMat);
    rightCheek.position.set(1.18, 0, 0);
    const lintel = new THREE.Mesh(portalLintelGeo, tunnelFrameMat);
    lintel.position.set(0, 0.69, 0);
    const glowDoor = new THREE.Mesh(tunnelBackGeo, warmConcourseMat);
    glowDoor.position.set(0, -0.04, 0.64);
    portal.add(leftCheek, rightCheek, lintel, glowDoor);
    void depthSign;
    void alongX;
    group.add(portal);
  };

  for (const zSide of [-1, 1]) {
    const rotY = zSide === -1 ? Math.PI : 0; // local +Z points away from pitch into the stand
    for (const vx of [-20, 0, 20]) {
      addVomitoryPortal(vx, 6.75, zSide * (upperSideZ0 + 0.72), rotY, zSide, false);
      addVomitoryPortal(vx, 1.92, zSide * (sideZ0 + 0.72), rotY, zSide, false);
    }
  }
  for (const xSide of [-1, 1]) {
    const rotY = xSide === 1 ? Math.PI / 2 : -Math.PI / 2; // local +Z points away from pitch
    for (const vz of [-11, 11]) {
      addVomitoryPortal(xSide * (upperEndX0 + 0.72), 6.75, vz, rotY, xSide, true);
    }
  }

  // Sweeping Cantilever Stadium Roof (sloped UPWARD toward pitch) + Inner Skylight Ring + Under-Roof LED Strip + Radial Trusses
  const roofY = 15.6;
  const roofSlope = 0.07;
  const roofSideDepth = 16.5;
  const roofEndDepth = 16.5;
  const sideCanopyGeo = new THREE.BoxGeometry(sideLen, 0.42, roofSideDepth - 3.0);
  const endCanopyGeo = new THREE.BoxGeometry(roofEndDepth - 3.0, 0.42, endLen);
  const sideSkylightGeo = new THREE.BoxGeometry(sideLen, 0.14, 3.2);
  const endSkylightGeo = new THREE.BoxGeometry(3.2, 0.14, endLen);
  const sideRoofBeamGeo = new THREE.BoxGeometry(sideLen, 0.54, 0.38);
  const endRoofBeamGeo = new THREE.BoxGeometry(0.38, 0.54, endLen);
  const sideLedGeo = new THREE.BoxGeometry(sideLen, 0.14, 0.22);
  const endLedGeo = new THREE.BoxGeometry(0.22, 0.14, endLen);
  const roofLedMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xdbeafe,
    emissiveIntensity: 1.55,
    roughness: 0.25,
  });
  disposables.push(
    sideCanopyGeo,
    endCanopyGeo,
    sideSkylightGeo,
    endSkylightGeo,
    sideRoofBeamGeo,
    endRoofBeamGeo,
    sideLedGeo,
    endLedGeo,
    roofLedMat,
  );

  for (const zSide of [-1, 1]) {
    const canopy = new THREE.Mesh(sideCanopyGeo, roofMat);
    canopy.position.set(0, roofY, zSide * 33.4);
    canopy.rotation.x = zSide * roofSlope;

    const skyEdge = new THREE.Mesh(sideSkylightGeo, polycarbonateMat);
    skyEdge.position.set(0, roofY + (33.4 - 25.15) * roofSlope + 0.04, zSide * 25.15);
    skyEdge.rotation.x = zSide * roofSlope;

    const innerFascia = new THREE.Mesh(sideRoofBeamGeo, trussMat);
    innerFascia.position.set(0, roofY + (33.4 - 23.55) * roofSlope, zSide * 23.55);

    const roofLed = new THREE.Mesh(sideLedGeo, roofLedMat);
    roofLed.position.set(0, roofY + (33.4 - 23.75) * roofSlope - 0.26, zSide * 23.75);

    group.add(canopy, skyEdge, innerFascia, roofLed);
  }
  for (const xSide of [-1, 1]) {
    const canopy = new THREE.Mesh(endCanopyGeo, roofMat);
    canopy.position.set(xSide * 45.4, roofY, 0);
    canopy.rotation.z = xSide * -roofSlope;

    const skyEdge = new THREE.Mesh(endSkylightGeo, polycarbonateMat);
    skyEdge.position.set(xSide * 37.15, roofY + (45.4 - 37.15) * roofSlope + 0.04, 0);
    skyEdge.rotation.z = xSide * -roofSlope;

    const innerFascia = new THREE.Mesh(endRoofBeamGeo, trussMat);
    innerFascia.position.set(xSide * 35.55, roofY + (45.4 - 35.55) * roofSlope, 0);

    const roofLed = new THREE.Mesh(endLedGeo, roofLedMat);
    roofLed.position.set(xSide * 35.75, roofY + (45.4 - 35.75) * roofSlope - 0.26, 0);

    group.add(canopy, skyEdge, innerFascia, roofLed);
  }

  const slopeCornerRoofGeometry = (geo: THREE.BufferGeometry, yOffset = 0, fixUvs = false) => {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const dy = Math.min(45.4 - Math.abs(vx), 33.4 - Math.abs(vz)) * roofSlope;
      pos.setY(i, pos.getY(i) + dy + yOffset);
      if (fixUvs && uv) {
        uv.setXY(i, vx * 0.015, vz * 0.075);
      }
    }
    geo.computeVertexNormals();
  };

  for (const xSign of [-1, 1] as Array<-1 | 1>) {
    for (const zSign of [-1, 1] as Array<-1 | 1>) {
      const cRoofGeo = createCornerBandGeometry(xSign, zSign, 38.75, 52.15, 26.75, 40.15, xJoin, zJoin, 0.42);
      slopeCornerRoofGeometry(cRoofGeo, -0.21, true);
      const cRoof = new THREE.Mesh(cRoofGeo, roofMat);
      cRoof.position.y = roofY;

      const cSkyGeo = createCornerBandGeometry(xSign, zSign, 35.65, 38.75, 23.65, 26.75, xJoin, zJoin, 0.14);
      slopeCornerRoofGeometry(cSkyGeo, -0.03);
      const cSky = new THREE.Mesh(cSkyGeo, polycarbonateMat);
      cSky.position.y = roofY;

      const cBeamGeo = createCornerBandGeometry(xSign, zSign, 35.36, 35.74, 23.36, 23.74, xJoin, zJoin, 0.54);
      slopeCornerRoofGeometry(cBeamGeo, -0.27);
      const cBeam = new THREE.Mesh(cBeamGeo, trussMat);
      cBeam.position.y = roofY;

      const cLedGeo = createCornerBandGeometry(xSign, zSign, 35.64, 35.86, 23.64, 23.86, xJoin, zJoin, 0.14);
      slopeCornerRoofGeometry(cLedGeo, -0.33);
      const cLed = new THREE.Mesh(cLedGeo, roofLedMat);
      cLed.position.y = roofY;

      disposables.push(cRoofGeo, cSkyGeo, cBeamGeo, cLedGeo);
      group.add(cRoof, cSky, cBeam, cLed);
    }
  }

  // Instanced Primary Radial Roof Cantilever Trusses (1 draw call)
  const trussBeamGeo = new THREE.BoxGeometry(0.38, 0.78, 16.2);
  disposables.push(trussBeamGeo);
  const trussList: Array<[number, number, number, number]> = [];
  for (const zSide of [-1, 1]) {
    for (let x = -30; x <= 30; x += 7.5) {
      trussList.push([x, zSide * 32.0, 0, zSide * roofSlope]);
    }
  }
  for (const xSide of [-1, 1]) {
    for (let z = -18; z <= 18; z += 9) {
      trussList.push([xSide * 44.0, z, Math.PI / 2, xSide * -roofSlope]);
    }
  }
  const trussesMesh = new THREE.InstancedMesh(trussBeamGeo, trussMat, trussList.length);
  const trussDummy = new THREE.Object3D();
  trussList.forEach(([tx, tz, ry, tilt], idx) => {
    const dy = (ry === 0 ? 33.4 - Math.abs(tz) : 45.4 - Math.abs(tx)) * roofSlope;
    trussDummy.position.set(tx, roofY + dy - 0.36, tz);
    trussDummy.rotation.set(0, ry, 0);
    if (ry === 0) trussDummy.rotation.x = tilt;
    else trussDummy.rotation.z = tilt;
    trussDummy.updateMatrix();
    trussesMesh.setMatrixAt(idx, trussDummy.matrix);
  });
  trussesMesh.instanceMatrix.needsUpdate = true;
  trussesMesh.computeBoundingSphere();
  group.add(trussesMesh);

  // 9. Instanced Contoured Stadium Seats across Lower + Upper + Corner Tiers (1 draw call)
  const seatGeo = createSeatGeometry();
  const seatMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0.08,
  });
  disposables.push(seatGeo, seatMat);

  interface SeatSpot {
    x: number;
    y: number;
    z: number;
    ry: number;
    color: number;
  }
  const seatSpots: SeatSpot[] = [];

  const isSideAisle = (x: number) => Math.abs((x + 33) % 11 - 5.5) < 0.65;
  const isEndAisle = (z: number) => Math.abs((z + 22) % 11 - 5.5) < 0.65;

  // Lower & Upper Sideline seats
  for (const zSide of [-1, 1]) {
    const ry = zSide === -1 ? 0 : Math.PI;
    for (let t = 0; t < lowerRows; t++) {
      const sy = lowerBaseY + (t + 1) * lowerStepH + 0.02;
      const sz = zSide * (sideZ0 + t * lowerStepD + lowerStepD * 0.5);
      for (let c = 0; c < 76; c++) {
        const sx = -32.8 + (c / 75) * 65.6;
        if (isSideAisle(sx)) continue;
        if (t < 2 && (Math.abs(sx) < 1.5 || Math.abs(Math.abs(sx) - 20) < 1.5)) continue;
        const col = t === 3 ? 0xd97706 : c % 9 === 0 ? 0x334155 : 0x1e40af;
        seatSpots.push({ x: sx, y: sy, z: sz, ry, color: col });
      }
    }
    for (let t = 0; t < upperRows; t++) {
      const sy = upperBaseY + (t + 1) * upperStepH + 0.02;
      const sz = zSide * (upperSideZ0 + t * upperStepD + upperStepD * 0.5);
      for (let c = 0; c < 76; c++) {
        const sx = -32.8 + (c / 75) * 65.6;
        if (isSideAisle(sx)) continue;
        if (t < 2 && (Math.abs(sx) < 1.5 || Math.abs(Math.abs(sx) - 20) < 1.5)) continue;
        const col = t === 2 ? 0xd97706 : c % 8 === 0 ? 0x334155 : 0x1e3a8a;
        seatSpots.push({ x: sx, y: sy, z: sz, ry, color: col });
      }
    }
  }

  // Lower & Upper Endline seats (Home -X blue/gold, Away +X red/white)
  for (const xSide of [-1, 1]) {
    const ry = xSide === -1 ? Math.PI / 2 : -Math.PI / 2;
    const isAwayEnd = xSide === 1;
    for (let t = 0; t < lowerRows; t++) {
      const sy = lowerBaseY + (t + 1) * lowerStepH + 0.02;
      const sx = xSide * (endX0 + t * lowerStepD + lowerStepD * 0.5);
      for (let c = 0; c < 50; c++) {
        const sz = -20.8 + (c / 49) * 41.6;
        if (isEndAisle(sz)) continue;
        const col = isAwayEnd
          ? t === 3 ? 0xf8fafc : 0x991b1b
          : t === 3 ? 0xd97706 : 0x1e40af;
        seatSpots.push({ x: sx, y: sy, z: sz, ry, color: col });
      }
    }
    for (let t = 0; t < upperRows; t++) {
      const sy = upperBaseY + (t + 1) * upperStepH + 0.02;
      const sx = xSide * (upperEndX0 + t * upperStepD + upperStepD * 0.5);
      for (let c = 0; c < 50; c++) {
        const sz = -20.8 + (c / 49) * 41.6;
        if (isEndAisle(sz)) continue;
        if (t < 2 && Math.abs(Math.abs(sz) - 11) < 1.5) continue;
        const col = isAwayEnd
          ? t === 2 ? 0xf8fafc : 0x7f1d1d
          : t === 2 ? 0xd97706 : 0x1e3a8a;
        seatSpots.push({ x: sx, y: sy, z: sz, ry, color: col });
      }
    }
  }

  // Corner Quadrant Seats
  for (const xSign of [-1, 1] as Array<-1 | 1>) {
    for (const zSign of [-1, 1] as Array<-1 | 1>) {
      const isAwayCorner = xSign === 1;
      for (let t = 0; t < lowerRows; t++) {
        const sy = lowerBaseY + (t + 1) * lowerStepH + 0.02;
        const xBase = endX0 + t * lowerStepD + lowerStepD * 0.5;
        const zBase = sideZ0 + t * lowerStepD + lowerStepD * 0.5;
        for (let k = 1; k <= 6; k++) {
          const u = k / 7;
          const sx = xSign * (xJoin + (xBase - xJoin) * u);
          const sz = zSign * (zBase + (zJoin - zBase) * u);
          const ry = Math.atan2(-sx, -sz);
          const col = isAwayCorner ? 0x991b1b : 0x1e40af;
          seatSpots.push({ x: sx, y: sy, z: sz, ry, color: col });
        }
      }
      for (let t = 0; t < upperRows; t++) {
        const sy = upperBaseY + (t + 1) * upperStepH + 0.02;
        const xBase = upperEndX0 + t * upperStepD + upperStepD * 0.5;
        const zBase = upperSideZ0 + t * upperStepD + upperStepD * 0.5;
        for (let k = 1; k <= 7; k++) {
          const u = k / 8;
          const sx = xSign * (xJoin + (xBase - xJoin) * u);
          const sz = zSign * (zBase + (zJoin - zBase) * u);
          const ry = Math.atan2(-sx, -sz);
          const col = isAwayCorner ? 0x7f1d1d : 0x1e3a8a;
          seatSpots.push({ x: sx, y: sy, z: sz, ry, color: col });
        }
      }
    }
  }

  const seatsMesh = new THREE.InstancedMesh(seatGeo, seatMat, seatSpots.length);
  seatsMesh.frustumCulled = false;
  const seatDummy = new THREE.Object3D();
  const seatCol = new THREE.Color();
  for (let i = 0; i < seatSpots.length; i++) {
    const s = seatSpots[i];
    seatDummy.position.set(s.x, s.y, s.z);
    seatDummy.rotation.set(0, s.ry, 0);
    seatDummy.updateMatrix();
    seatsMesh.setMatrixAt(i, seatDummy.matrix);
    seatCol.setHex(s.color);
    seatsMesh.setColorAt(i, seatCol);
  }
  seatsMesh.instanceMatrix.needsUpdate = true;
  if (seatsMesh.instanceColor) seatsMesh.instanceColor.needsUpdate = true;
  seatsMesh.computeBoundingSphere();
  group.add(seatsMesh);

  // 10. Sculpted Varied Spectator Crowd (capacity 1900; crowdMesh.count scales 480 / 1150 / 1900 cleanly!)
  const crowdGeo = createSpectatorGeometry();
  const crowdMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.04,
  });
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, MAX_CROWD_COUNT);
  crowdMesh.frustumCulled = false;
  disposables.push(crowdGeo, crowdMat);

  // Deterministically shuffle seat indices so any subset count (480 / 1150 / 1900) covers the whole stadium
  const rng = createSeededRng(2026);
  const shuffledIdx = new Int32Array(seatSpots.length);
  for (let i = 0; i < seatSpots.length; i++) shuffledIdx[i] = i;
  for (let i = seatSpots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = shuffledIdx[i];
    shuffledIdx[i] = shuffledIdx[j];
    shuffledIdx[j] = tmp;
  }

  const crowdBasePositions = new Float32Array(MAX_CROWD_COUNT * 3);
  const crowdBaseScales = new Float32Array(MAX_CROWD_COUNT);
  const crowdBaseYaws = new Float32Array(MAX_CROWD_COUNT);
  const dummy = new THREE.Object3D();
  const cColor = new THREE.Color();
  const homePalette = [0x1d4ed8, 0x2563eb, 0xfacc15, 0xf8fafc, 0x1e293b, 0x334155, 0x0ea5e9, 0x475569];
  const awayPalette = [0xdc2626, 0xb91c1c, 0xf8fafc, 0x1e293b, 0x475569, 0xfef2f2];

  for (let i = 0; i < MAX_CROWD_COUNT; i++) {
    const seat = seatSpots[shuffledIdx[i % seatSpots.length]];
    const jx = (rng() - 0.5) * 0.16;
    const jz = (rng() - 0.5) * 0.16;
    const cx = seat.x + jx;
    const cy = seat.y + 0.08;
    const cz = seat.z + jz;
    const scale = 0.86 + rng() * 0.28;
    const yaw = seat.ry + (rng() - 0.5) * 0.36;

    crowdBasePositions[i * 3] = cx;
    crowdBasePositions[i * 3 + 1] = cy;
    crowdBasePositions[i * 3 + 2] = cz;
    crowdBaseScales[i] = scale;
    crowdBaseYaws[i] = yaw;

    dummy.position.set(cx, cy, cz);
    dummy.scale.set(scale * (0.92 + rng() * 0.16), scale, scale);
    dummy.rotation.set(0, yaw, 0);
    dummy.updateMatrix();
    crowdMesh.setMatrixAt(i, dummy.matrix);

    const isAwayZone = seat.x > 33.5;
    const pal = isAwayZone ? awayPalette : homePalette;
    cColor.setHex(pal[Math.floor(rng() * pal.length)]);
    crowdMesh.setColorAt(i, cColor);
  }
  crowdMesh.instanceMatrix.needsUpdate = true;
  if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
  crowdMesh.computeBoundingSphere();

  const initialCrowdCount =
    quality === 'High' ? MAX_CROWD_COUNT : quality === 'Medium' ? MEDIUM_CROWD_COUNT : LOW_CROWD_COUNT;
  crowdMesh.count = initialCrowdCount;
  group.add(crowdMesh);

  // 11. 4 Tall Architectural Corner Floodlight Towers (30m) + Lamp Arrays + Halos + Volumetric Cones + High-only SpotLights
  const pylonBaseGeo = new THREE.BoxGeometry(2.1, 2.2, 2.1);
  const pylonLowerGeo = new THREE.CylinderGeometry(0.55, 0.78, 16.0, 12);
  const pylonUpperGeo = new THREE.CylinderGeometry(0.36, 0.54, 13.0, 12);
  const gantryGeo = new THREE.BoxGeometry(3.2, 0.24, 1.4);
  const frameGeo = new THREE.BoxGeometry(5.6, 2.7, 0.48);
  const lampCellGeo = new THREE.BoxGeometry(0.95, 0.62, 0.18);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 3.0,
    roughness: 0.14,
  });

  const coneCanvas = document.createElement('canvas');
  coneCanvas.width = 64;
  coneCanvas.height = 128;
  const coneCtx = coneCanvas.getContext('2d')!;
  const coneGrad = coneCtx.createLinearGradient(0, 0, 0, 128);
  coneGrad.addColorStop(0.0, '#ffffff');
  coneGrad.addColorStop(0.35, '#707070');
  coneGrad.addColorStop(0.75, '#1e1e1e');
  coneGrad.addColorStop(1.0, '#000000');
  coneCtx.fillStyle = coneGrad;
  coneCtx.fillRect(0, 0, 64, 128);
  const coneTex = new THREE.CanvasTexture(coneCanvas);

  const haloCanvas = document.createElement('canvas');
  haloCanvas.width = 128;
  haloCanvas.height = 128;
  const haloCtx = haloCanvas.getContext('2d')!;
  const haloGrad = haloCtx.createRadialGradient(64, 64, 2, 64, 64, 64);
  haloGrad.addColorStop(0.0, 'rgba(255, 251, 235, 0.90)');
  haloGrad.addColorStop(0.24, 'rgba(254, 243, 199, 0.34)');
  haloGrad.addColorStop(0.62, 'rgba(147, 197, 253, 0.08)');
  haloGrad.addColorStop(1.0, 'rgba(147, 197, 253, 0.0)');
  haloCtx.fillStyle = haloGrad;
  haloCtx.fillRect(0, 0, 128, 128);
  const haloTex = new THREE.CanvasTexture(haloCanvas);
  haloTex.colorSpace = THREE.SRGBColorSpace;

  const haloMat = new THREE.SpriteMaterial({
    map: haloTex,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const coneGeo = new THREE.ConeGeometry(5.2, 15.0, 20, 1, true);
  const coneMat = new THREE.MeshBasicMaterial({
    color: 0xfef9c3,
    alphaMap: coneTex,
    transparent: true,
    opacity: 0.055,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(
    pylonBaseGeo,
    pylonLowerGeo,
    pylonUpperGeo,
    gantryGeo,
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
  const floodlightSpotLights: THREE.SpotLight[] = [];
  const towerPositions: Array<[number, number]> = [
    [-46.5, -34.5],
    [46.5, -34.5],
    [-46.5, 34.5],
    [46.5, 34.5],
  ];

  towerPositions.forEach(([tx, tz], idx) => {
    const tower = new THREE.Group();
    tower.position.set(tx, 0, tz);

    const base = new THREE.Mesh(pylonBaseGeo, exteriorWallMat);
    base.position.y = 1.1;
    const lowerMast = new THREE.Mesh(pylonLowerGeo, trussMat);
    lowerMast.position.y = 9.0;
    const upperMast = new THREE.Mesh(pylonUpperGeo, trussMat);
    upperMast.position.y = 22.8;
    const gantry = new THREE.Mesh(gantryGeo, goalCollarMat);
    gantry.position.y = 28.4;
    tower.add(base, lowerMast, upperMast, gantry);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 30.0, 0);
    headGroup.lookAt(0, 0, 0);

    const backing = new THREE.Mesh(frameGeo, goalCollarMat);
    headGroup.add(backing);

    for (let r = -1; r <= 1; r++) {
      for (let c = -1.5; c <= 1.5; c += 1) {
        const cell = new THREE.Mesh(lampCellGeo, lampMat);
        cell.position.set(c * 1.24, r * 0.76, 0.26);
        headGroup.add(cell);
      }
    }
    tower.add(headGroup);

    const halo = new THREE.Sprite(haloMat);
    halo.position.set(0, 30.0, 0);
    halo.scale.set(13.5, 13.5, 1);
    tower.add(halo);

    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.set(0, 29.8, 0);
    const dirToCenter = new THREE.Vector3(-tx, -30, -tz).normalize();
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dirToCenter);
    cone.position.addScaledVector(dirToCenter, 7.5);
    tower.add(cone);
    floodlightCones.push(cone);

    // Optional High-quality diagonal SpotLights on opposite corners (no shadows, skipped on software GL)
    if (idx === 0 || idx === 3) {
      const spot = new THREE.SpotLight(0xfff5e0, 0, 95, Math.PI / 4, 0.65, 1.2);
      spot.position.set(tx, 30.0, tz);
      spot.target.position.set(tx > 0 ? 10 : -10, 0, 0);
      spot.castShadow = false;
      spot.visible = false;
      group.add(spot, spot.target);
      floodlightSpotLights.push(spot);
      disposables.push(spot);
    }

    group.add(tower);
  });

  const result: StadiumBuildResult = {
    group,
    crowdMesh,
    crowdBasePositions,
    crowdBaseScales,
    crowdBaseYaws,
    crowdCount: initialCrowdCount,
    maxCrowdCount: MAX_CROWD_COUNT,
    floodlightCones,
    floodlightSpotLights,
    cornerFlags,
    applyQuality: (nextQuality: QualityLevel, isSoftwareGl: boolean) => {
      const targetCrowd =
        nextQuality === 'High'
          ? MAX_CROWD_COUNT
          : nextQuality === 'Medium'
            ? MEDIUM_CROWD_COUNT
            : LOW_CROWD_COUNT;
      result.crowdCount = targetCrowd;
      crowdMesh.count = targetCrowd;

      const showCones = nextQuality !== 'Low';
      for (const cone of floodlightCones) {
        cone.visible = showCones;
      }

      const enableSpots = nextQuality === 'High' && !isSoftwareGl;
      for (const spot of floodlightSpotLights) {
        spot.visible = enableSpots;
        spot.intensity = enableSpots ? 140 : 0;
      }

      // Grass PBR normal & roughness detail maps on Medium/High; lightweight fallback on Low
      const useGrassDetail = nextQuality !== 'Low';
      const wantedNormal = useGrassDetail ? turfNormalMap : null;
      const wantedRough = useGrassDetail ? turfRoughnessMap : null;
      if (pitchMat.normalMap !== wantedNormal || pitchMat.roughnessMap !== wantedRough) {
        pitchMat.normalMap = wantedNormal;
        pitchMat.roughnessMap = wantedRough;
        pitchMat.roughness = useGrassDetail ? 1.0 : 0.86;
        pitchMat.needsUpdate = true;
      }
    },
    dispose: () => {
      for (const item of disposables) item.dispose();
    },
  };

  return result;
}
