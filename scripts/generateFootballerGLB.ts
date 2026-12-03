import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

// Polyfill FileReader for GLTFExporter binary export in Node.js
if (typeof globalThis.FileReader === 'undefined') {
  class NodeFileReader {
    public result: ArrayBuffer | string | null = null;
    public onloadend: (() => void) | null = null;
    public onload: (() => void) | null = null;
    public onerror: ((err: unknown) => void) | null = null;

    public readAsArrayBuffer(blob: Blob): void {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          this.onload?.();
          this.onloadend?.();
        })
        .catch((err) => {
          this.onerror?.(err);
          this.onloadend?.();
        });
    }

    public readAsDataURL(blob: Blob): void {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          this.onload?.();
          this.onloadend?.();
        })
        .catch((err) => {
          this.onerror?.(err);
          this.onloadend?.();
        });
    }
  }
  (globalThis as unknown as { FileReader: typeof NodeFileReader }).FileReader = NodeFileReader;
}

/**
 * Generates a real binary glTF 2.0 (.glb) 3D Football Athlete with:
 * - Unified continuous skinned mesh (8 material groups: Kit_Jersey, Kit_Shorts, Kit_Socks, Boots, Skin, Face, Hair, Gloves)
 * - 22-bone Mixamo/glTF-compatible humanoid skeleton
 * - 11 authored skeletal AnimationClips (Idle, Walk, Run, Sprint, Turn, Shoot, Pass, Tackle, Jump, GK_Dive, Goal_Celebration)
 */

const BONE_NAMES = [
  'Hips',          // 0
  'Spine',         // 1
  'Spine1',        // 2
  'Spine2',        // 3
  'Neck',          // 4
  'Head',          // 5
  'LeftShoulder',  // 6
  'LeftArm',       // 7
  'LeftForeArm',   // 8
  'LeftHand',      // 9
  'RightShoulder', // 10
  'RightArm',      // 11
  'RightForeArm',  // 12
  'RightHand',     // 13
  'LeftUpLeg',     // 14
  'LeftLeg',       // 15
  'LeftFoot',      // 16
  'LeftToeBase',   // 17
  'RightUpLeg',    // 18
  'RightLeg',      // 19
  'RightFoot',     // 20
  'RightToeBase',  // 21
] as const;

type BoneName = (typeof BONE_NAMES)[number];
const BONE_INDEX: Record<BoneName, number> = Object.fromEntries(
  BONE_NAMES.map((n, i) => [n, i]),
) as Record<BoneName, number>;

interface MeshBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  skinIndices: number[];
  skinWeights: number[];
  indices: number[];
  groups: Array<{ start: number; count: number; materialIndex: number }>;
}

interface RingDef {
  center: [number, number, number];
  rx: number;
  rz: number;
  v: number;
  bones: Array<[BoneName, number]>;
  shapeFn?: (theta: number) => { sx: number; sz: number; dz?: number; dy?: number };
  axisDir?: [number, number, number]; // optional bone tangent for limbs/arms
}

function createSkeleton(): { root: THREE.Group; bones: THREE.Bone[]; skeleton: THREE.Skeleton } {
  const root = new THREE.Group();
  root.name = 'FootballerArmature';

  const makeBone = (name: BoneName, x: number, y: number, z: number, parent?: THREE.Object3D): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent?.add(b);
    return b;
  };

  const hips = makeBone('Hips', 0, 0.94, 0, root);
  const spine = makeBone('Spine', 0, 0.11, 0, hips);
  const spine1 = makeBone('Spine1', 0, 0.17, 0, spine);
  const spine2 = makeBone('Spine2', 0, 0.16, 0, spine1);
  const neck = makeBone('Neck', 0, 0.10, 0.008, spine2);
  const head = makeBone('Head', 0, 0.11, 0.012, neck);

  // Relaxed athletic A-pose arms (~16 deg outward)
  const leftShoulder = makeBone('LeftShoulder', 0.065, 0.055, 0, spine2);
  const leftArm = makeBone('LeftArm', 0.135, -0.025, 0, leftShoulder);
  const leftForeArm = makeBone('LeftForeArm', 0.055, -0.255, 0.01, leftArm);
  const leftHand = makeBone('LeftHand', 0.035, -0.23, 0.012, leftForeArm);

  const rightShoulder = makeBone('RightShoulder', -0.065, 0.055, 0, spine2);
  const rightArm = makeBone('RightArm', -0.135, -0.025, 0, rightShoulder);
  const rightForeArm = makeBone('RightForeArm', -0.055, -0.255, 0.01, rightArm);
  const rightHand = makeBone('RightHand', -0.035, -0.23, 0.012, rightForeArm);

  // Legs
  const leftUpLeg = makeBone('LeftUpLeg', 0.096, -0.04, 0, hips);
  const leftLeg = makeBone('LeftLeg', 0, -0.41, 0.008, leftUpLeg);
  const leftFoot = makeBone('LeftFoot', 0, -0.41, -0.018, leftLeg);
  const leftToeBase = makeBone('LeftToeBase', 0, -0.055, 0.095, leftFoot);

  const rightUpLeg = makeBone('RightUpLeg', -0.096, -0.04, 0, hips);
  const rightLeg = makeBone('RightLeg', 0, -0.41, 0.008, rightUpLeg);
  const rightFoot = makeBone('RightFoot', 0, -0.41, -0.018, rightLeg);
  const rightToeBase = makeBone('RightToeBase', 0, -0.055, 0.095, rightFoot);

  const bones: THREE.Bone[] = [
    hips,
    spine,
    spine1,
    spine2,
    neck,
    head,
    leftShoulder,
    leftArm,
    leftForeArm,
    leftHand,
    rightShoulder,
    rightArm,
    rightForeArm,
    rightHand,
    leftUpLeg,
    leftLeg,
    leftFoot,
    leftToeBase,
    rightUpLeg,
    rightLeg,
    rightFoot,
    rightToeBase,
  ];

  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  return { root, bones, skeleton };
}

function normalizeWeights(bones: Array<[BoneName, number]>): { idx: [number, number, number, number]; w: [number, number, number, number] } {
  const idx: [number, number, number, number] = [0, 0, 0, 0];
  const w: [number, number, number, number] = [0, 0, 0, 0];
  let sum = 0;
  for (let i = 0; i < Math.min(4, bones.length); i++) {
    idx[i] = BONE_INDEX[bones[i][0]];
    w[i] = Math.max(0, bones[i][1]);
    sum += w[i];
  }
  if (sum > 1e-6) {
    for (let i = 0; i < 4; i++) w[i] /= sum;
  } else {
    w[0] = 1;
  }
  return { idx, w };
}

function appendLoftSection(
  buf: MeshBuffers,
  rings: RingDef[],
  radialSegs: number,
  materialIndex: number,
  options?: { capBottom?: boolean; capTop?: boolean; uOffset?: number; uFlip?: boolean; uRange?: [number, number] },
): void {
  const startIndex = buf.indices.length;
  const baseVert = buf.positions.length / 3;
  const ringStride = radialSegs + 1;
  const uOffset = options?.uOffset ?? 0;
  const uFlip = options?.uFlip ?? false;
  const [uMin, uMax] = options?.uRange ?? [0, 1];

  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const [cx, cy, cz] = ring.center;
    const { idx, w } = normalizeWeights(ring.bones);

    // Orthonormal cross-section basis
    const dir = new THREE.Vector3(...(ring.axisDir ?? [0, 1, 0])).normalize();
    const refForward = Math.abs(dir.z) > 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const tangentX = new THREE.Vector3().crossVectors(dir, refForward).normalize();
    const tangentZ = new THREE.Vector3().crossVectors(tangentX, dir).normalize();

    for (let s = 0; s <= radialSegs; s++) {
      const uFrac = s / radialSegs;
      const theta = (uFrac + uOffset) * Math.PI * 2;
      const shape = ring.shapeFn ? ring.shapeFn(theta) : { sx: 1, sz: 1, dz: 0, dy: 0 };

      const lx = Math.sin(theta) * ring.rx * shape.sx;
      const lz = Math.cos(theta) * ring.rz * shape.sz + (shape.dz ?? 0);
      const ly = shape.dy ?? 0;

      const px = cx + tangentX.x * lx + tangentZ.x * lz + dir.x * ly;
      const py = cy + tangentX.y * lx + tangentZ.y * lz + dir.y * ly;
      const pz = cz + tangentX.z * lx + tangentZ.z * lz + dir.z * ly;

      buf.positions.push(px, py, pz);
      buf.normals.push(0, 1, 0); // recomputed smoothly below
      const uVal = uFlip ? 1 - uFrac : uFrac;
      buf.uvs.push(uMin + uVal * (uMax - uMin), ring.v);
      buf.skinIndices.push(...idx);
      buf.skinWeights.push(...w);
    }
  }

  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = baseVert + r * ringStride + s;
      const b = baseVert + (r + 1) * ringStride + s;
      const c = baseVert + (r + 1) * ringStride + (s + 1);
      const d = baseVert + r * ringStride + (s + 1);
      // Outward CCW winding
      buf.indices.push(a, d, b);
      buf.indices.push(d, c, b);
    }
  }

  if (options?.capBottom && rings.length > 0) {
    const ring = rings[0];
    const { idx, w } = normalizeWeights(ring.bones);
    const centerIdx = buf.positions.length / 3;
    buf.positions.push(ring.center[0], ring.center[1], ring.center[2]);
    buf.normals.push(0, -1, 0);
    buf.uvs.push(0.5, ring.v);
    buf.skinIndices.push(...idx);
    buf.skinWeights.push(...w);
    for (let s = 0; s < radialSegs; s++) {
      buf.indices.push(centerIdx, baseVert + s, baseVert + s + 1);
    }
  }

  if (options?.capTop && rings.length > 0) {
    const lastR = rings.length - 1;
    const ring = rings[lastR];
    const { idx, w } = normalizeWeights(ring.bones);
    const centerIdx = buf.positions.length / 3;
    buf.positions.push(ring.center[0], ring.center[1], ring.center[2]);
    buf.normals.push(0, 1, 0);
    buf.uvs.push(0.5, ring.v);
    buf.skinIndices.push(...idx);
    buf.skinWeights.push(...w);
    const topBase = baseVert + lastR * ringStride;
    for (let s = 0; s < radialSegs; s++) {
      buf.indices.push(centerIdx, topBase + s + 1, topBase + s);
    }
  }

  const count = buf.indices.length - startIndex;
  buf.groups.push({ start: startIndex, count, materialIndex });
}

function buildFootballerGeometry(): THREE.BufferGeometry {
  const buf: MeshBuffers = {
    positions: [],
    normals: [],
    uvs: [],
    skinIndices: [],
    skinWeights: [],
    indices: [],
    groups: [],
  };

  // Material slots:
  // 0: Kit_Jersey, 1: Kit_Shorts, 2: Kit_Socks, 3: Boots, 4: Skin, 5: Face, 6: Hair, 7: Gloves

  // 1. Torso Jersey (Kit_Jersey = 0) with anatomical pectoral/lat/waist taper
  const torsoShape = (chestWeight: number) => (theta: number) => {
    const front = Math.max(0, Math.cos(theta));
    const back = Math.max(0, -Math.cos(theta));
    const side = Math.abs(Math.sin(theta));
    return {
      sx: 1 + side * 0.04 * chestWeight,
      sz: 1 + front * 0.14 * chestWeight - back * 0.06 * chestWeight,
      dz: 0.008 * chestWeight,
    };
  };

  appendLoftSection(
    buf,
    [
      { center: [0, 0.87, 0], rx: 0.165, rz: 0.112, v: 0.0, bones: [['Hips', 0.8], ['Spine', 0.2]] },
      { center: [0, 0.96, 0.005], rx: 0.158, rz: 0.106, v: 0.16, bones: [['Hips', 0.55], ['Spine', 0.45]] },
      { center: [0, 1.07, 0.008], rx: 0.165, rz: 0.112, v: 0.34, bones: [['Spine', 0.8], ['Spine1', 0.2]], shapeFn: torsoShape(0.35) },
      { center: [0, 1.22, 0.012], rx: 0.195, rz: 0.128, v: 0.62, bones: [['Spine', 0.2], ['Spine1', 0.7], ['Spine2', 0.1]], shapeFn: torsoShape(0.85) },
      { center: [0, 1.35, 0.012], rx: 0.212, rz: 0.130, v: 0.84, bones: [['Spine1', 0.25], ['Spine2', 0.75]], shapeFn: torsoShape(1.0) },
      { center: [0, 1.44, 0.006], rx: 0.162, rz: 0.105, v: 0.95, bones: [['Spine2', 0.85], ['Neck', 0.15]] },
      { center: [0, 1.468, 0.008], rx: 0.078, rz: 0.075, v: 1.0, bones: [['Spine2', 0.5], ['Neck', 0.5]] },
    ],
    28,
    0,
  );

  // Short athletic sleeves (Kit_Jersey = 0, mapped cleanly to solid jacquard fabric region)
  for (const side of [1, -1] as const) {
    const shName: BoneName = side > 0 ? 'LeftShoulder' : 'RightShoulder';
    const armName: BoneName = side > 0 ? 'LeftArm' : 'RightArm';
    const dirX = side * 0.27;
    const dirY = -0.96;
    appendLoftSection(
      buf,
      [
        { center: [side * 0.185, 1.425, 0.005], rx: 0.074, rz: 0.072, v: 0.90, axisDir: [dirX, dirY, 0], bones: [['Spine2', 0.45], [shName, 0.55]] },
        { center: [side * 0.215, 1.355, 0.006], rx: 0.068, rz: 0.066, v: 0.72, axisDir: [dirX, dirY, 0], bones: [[shName, 0.2], [armName, 0.8]] },
        { center: [side * 0.238, 1.265, 0.008], rx: 0.062, rz: 0.060, v: 0.52, axisDir: [dirX, dirY, 0], bones: [[armName, 1.0]] },
      ],
      16,
      0,
      { uRange: [0.14, 0.21] },
    );
  }

  // 2. Shorts Pelvis & Thigh Sleeves (Kit_Shorts = 1)
  appendLoftSection(
    buf,
    [
      { center: [0, 0.78, 0], rx: 0.188, rz: 0.128, v: 0.15, bones: [['Hips', 0.75], ['LeftUpLeg', 0.125], ['RightUpLeg', 0.125]] },
      { center: [0, 0.86, 0], rx: 0.184, rz: 0.124, v: 0.5, bones: [['Hips', 0.95], ['Spine', 0.05]] },
      { center: [0, 0.94, 0], rx: 0.172, rz: 0.116, v: 0.9, bones: [['Hips', 0.85], ['Spine', 0.15]] },
    ],
    22,
    1,
    { capBottom: true },
  );

  for (const side of [1, -1] as const) {
    const upLeg: BoneName = side > 0 ? 'LeftUpLeg' : 'RightUpLeg';
    appendLoftSection(
      buf,
      [
        { center: [side * 0.098, 0.56, 0.006], rx: 0.088, rz: 0.090, v: 0.1, bones: [[upLeg, 1.0]] },
        { center: [side * 0.098, 0.70, 0.005], rx: 0.098, rz: 0.102, v: 0.55, bones: [[upLeg, 0.9], ['Hips', 0.1]] },
        { center: [side * 0.098, 0.86, 0.0], rx: 0.108, rz: 0.112, v: 0.95, bones: [['Hips', 0.45], [upLeg, 0.55]] },
      ],
      18,
      1,
    );
  }

  // 3. Exposed Knees & Lower Thigh Skin (Skin = 4)
  for (const side of [1, -1] as const) {
    const upLeg: BoneName = side > 0 ? 'LeftUpLeg' : 'RightUpLeg';
    const leg: BoneName = side > 0 ? 'LeftLeg' : 'RightLeg';
    appendLoftSection(
      buf,
      [
        { center: [side * 0.098, 0.415, 0.008], rx: 0.062, rz: 0.066, v: 0.1, bones: [[upLeg, 0.15], [leg, 0.85]] },
        { center: [side * 0.098, 0.490, 0.014], rx: 0.065, rz: 0.070, v: 0.5, bones: [[upLeg, 0.5], [leg, 0.5]] },
        { center: [side * 0.098, 0.595, 0.008], rx: 0.078, rz: 0.082, v: 0.9, bones: [[upLeg, 0.92], [leg, 0.08]] },
      ],
      16,
      4,
    );
  }

  // 4. Athletic Football Socks with Calf Muscle Contour (Kit_Socks = 2)
  const calfShape = (theta: number) => {
    const backCalf = Math.max(0, -Math.cos(theta));
    return { sx: 1.0, sz: 1.0 + backCalf * 0.24, dz: -backCalf * 0.01 };
  };
  for (const side of [1, -1] as const) {
    const upLeg: BoneName = side > 0 ? 'LeftUpLeg' : 'RightUpLeg';
    const leg: BoneName = side > 0 ? 'LeftLeg' : 'RightLeg';
    const foot: BoneName = side > 0 ? 'LeftFoot' : 'RightFoot';
    appendLoftSection(
      buf,
      [
        { center: [side * 0.098, 0.08, -0.012], rx: 0.044, rz: 0.048, v: 0.05, bones: [[leg, 0.25], [foot, 0.75]] },
        { center: [side * 0.098, 0.20, -0.010], rx: 0.052, rz: 0.058, v: 0.35, bones: [[leg, 0.9], [foot, 0.1]] },
        { center: [side * 0.098, 0.32, -0.002], rx: 0.064, rz: 0.072, v: 0.68, bones: [[leg, 1.0]], shapeFn: calfShape },
        { center: [side * 0.098, 0.435, 0.006], rx: 0.065, rz: 0.068, v: 0.98, bones: [[leg, 0.85], [upLeg, 0.15]] },
      ],
      16,
      2,
    );
  }

  // 5. Sculpted Football Boots (Boots = 3), Sole Resting Strictly on y = 0.00
  for (const side of [1, -1] as const) {
    const leg: BoneName = side > 0 ? 'LeftLeg' : 'RightLeg';
    const foot: BoneName = side > 0 ? 'LeftFoot' : 'RightFoot';
    const toe: BoneName = side > 0 ? 'LeftToeBase' : 'RightToeBase';
    const bx = side * 0.098;
    // Sculpted longitudinal boot profile from heel (-Z) -> ankle/instep -> toebox (+Z)
    appendLoftSection(
      buf,
      [
        { center: [bx, 0.052, -0.075], rx: 0.040, rz: 0.040, v: 0.05, axisDir: [0, 0, 1], bones: [[foot, 1.0]] },
        { center: [bx, 0.062, -0.020], rx: 0.050, rz: 0.062, v: 0.3, axisDir: [0, 0, 1], bones: [[foot, 0.85], [leg, 0.15]] },
        { center: [bx, 0.046, 0.045], rx: 0.052, rz: 0.046, v: 0.58, axisDir: [0, 0, 1], bones: [[foot, 0.55], [toe, 0.45]] },
        { center: [bx, 0.032, 0.115], rx: 0.048, rz: 0.032, v: 0.84, axisDir: [0, 0, 1], bones: [[toe, 0.9], [foot, 0.1]] },
        { center: [bx, 0.022, 0.165], rx: 0.034, rz: 0.022, v: 0.98, axisDir: [0, 0, 1], bones: [[toe, 1.0]] },
      ],
      16,
      3,
      { capBottom: true, capTop: true },
    );
  }

  // 6. Continuous Arms (Skin = 4) + Hands (Skin = 4) + GK Gloves (Gloves = 7)
  for (const side of [1, -1] as const) {
    const arm: BoneName = side > 0 ? 'LeftArm' : 'RightArm';
    const foreArm: BoneName = side > 0 ? 'LeftForeArm' : 'RightForeArm';
    const hand: BoneName = side > 0 ? 'LeftHand' : 'RightHand';
    const dirX = side * 0.24;
    const dirY = -0.97;

    appendLoftSection(
      buf,
      [
        { center: [side * 0.290, 0.925, 0.022], rx: 0.030, rz: 0.028, v: 0.05, axisDir: [dirX, dirY, 0.06], bones: [[foreArm, 0.35], [hand, 0.65]] },
        { center: [side * 0.272, 1.045, 0.018], rx: 0.038, rz: 0.036, v: 0.35, axisDir: [dirX, dirY, 0.04], bones: [[foreArm, 0.95], [hand, 0.05]] },
        { center: [side * 0.255, 1.155, 0.010], rx: 0.043, rz: 0.042, v: 0.62, axisDir: [dirX, dirY, 0], bones: [[arm, 0.5], [foreArm, 0.5]] },
        { center: [side * 0.232, 1.280, 0.008], rx: 0.050, rz: 0.048, v: 0.92, axisDir: [dirX, dirY, 0], bones: [[arm, 0.92], [foreArm, 0.08]] },
      ],
      14,
      4,
    );

    // Sculpted palm/fingers (Skin = 4)
    appendLoftSection(
      buf,
      [
        { center: [side * 0.312, 0.785, 0.034], rx: 0.022, rz: 0.032, v: 0.1, axisDir: [dirX * 0.6, -0.98, 0.08], bones: [[hand, 1.0]] },
        { center: [side * 0.303, 0.855, 0.028], rx: 0.026, rz: 0.040, v: 0.5, axisDir: [dirX * 0.6, -0.98, 0.08], bones: [[hand, 1.0]] },
        { center: [side * 0.292, 0.922, 0.022], rx: 0.028, rz: 0.032, v: 0.9, axisDir: [dirX * 0.6, -0.98, 0.08], bones: [[hand, 0.8], [foreArm, 0.2]] },
      ],
      12,
      4,
      { capBottom: true },
    );

    // Goalkeeper padded gloves shell slightly enveloping hands (Gloves = 7; material hidden for outfielders!)
    appendLoftSection(
      buf,
      [
        { center: [side * 0.314, 0.778, 0.036], rx: 0.029, rz: 0.042, v: 0.1, axisDir: [dirX * 0.6, -0.98, 0.08], bones: [[hand, 1.0]] },
        { center: [side * 0.304, 0.860, 0.029], rx: 0.034, rz: 0.049, v: 0.55, axisDir: [dirX * 0.6, -0.98, 0.08], bones: [[hand, 1.0]] },
        { center: [side * 0.292, 0.935, 0.022], rx: 0.035, rz: 0.039, v: 0.95, axisDir: [dirX * 0.6, -0.98, 0.08], bones: [[hand, 0.8], [foreArm, 0.2]] },
      ],
      12,
      7,
      { capBottom: true, capTop: true },
    );
  }

  // 7. Neck (Skin = 4)
  appendLoftSection(
    buf,
    [
      { center: [0, 1.45, 0.008], rx: 0.062, rz: 0.062, v: 0.1, bones: [['Spine2', 0.55], ['Neck', 0.45]] },
      { center: [0, 1.52, 0.012], rx: 0.056, rz: 0.058, v: 0.55, bones: [['Neck', 0.75], ['Head', 0.25]] },
      { center: [0, 1.57, 0.015], rx: 0.060, rz: 0.065, v: 0.95, bones: [['Neck', 0.25], ['Head', 0.75]] },
    ],
    16,
    4,
  );

  // 8. Sculpted Head + Jaw + Brow + Nose Bridge (Face = 5, front mapped cleanly at u = 0.5)
  const headShape = (faceProfile: number) => (theta: number) => {
    // With uOffset=0.5, theta=PI is +Z (front face!), theta=0 is -Z (occiput)
    const front = Math.max(0, -Math.cos(theta));
    const back = Math.max(0, Math.cos(theta));
    const nose = Math.pow(front, 6) * (faceProfile > 0.35 && faceProfile < 0.65 ? 0.13 : 0.04);
    return {
      sx: 1.0 - Math.pow(front, 2) * 0.06 * (1 - faceProfile),
      sz: 1.0 + nose + back * 0.06 * faceProfile,
      dz: 0,
    };
  };

  appendLoftSection(
    buf,
    [
      { center: [0, 1.555, 0.025], rx: 0.064, rz: 0.072, v: 0.12, bones: [['Head', 0.85], ['Neck', 0.15]], shapeFn: headShape(0.15) },
      { center: [0, 1.605, 0.024], rx: 0.084, rz: 0.096, v: 0.32, bones: [['Head', 1.0]], shapeFn: headShape(0.45) },
      { center: [0, 1.660, 0.020], rx: 0.094, rz: 0.106, v: 0.54, bones: [['Head', 1.0]], shapeFn: headShape(0.70) },
      { center: [0, 1.718, 0.016], rx: 0.090, rz: 0.104, v: 0.74, bones: [['Head', 1.0]], shapeFn: headShape(0.85) },
      { center: [0, 1.764, 0.012], rx: 0.064, rz: 0.076, v: 0.90, bones: [['Head', 1.0]] },
      { center: [0, 1.785, 0.010], rx: 0.022, rz: 0.026, v: 0.98, bones: [['Head', 1.0]] },
    ],
    24,
    5,
    { capBottom: true, capTop: true, uOffset: 0.5, uFlip: true },
  );

  // Sculpted Ears (Skin = 4)
  for (const side of [1, -1] as const) {
    appendLoftSection(
      buf,
      [
        { center: [side * 0.092, 1.630, 0.016], rx: 0.012, rz: 0.018, v: 0.2, bones: [['Head', 1.0]] },
        { center: [side * 0.098, 1.652, 0.014], rx: 0.015, rz: 0.022, v: 0.5, bones: [['Head', 1.0]] },
        { center: [side * 0.092, 1.674, 0.016], rx: 0.010, rz: 0.016, v: 0.8, bones: [['Head', 1.0]] },
      ],
      10,
      4,
      { capBottom: true, capTop: true },
    );
  }

  // 9. Sculpted Athletic Layered Hair Cap (Hair = 6)
  appendLoftSection(
    buf,
    [
      { center: [0, 1.650, -0.008], rx: 0.092, rz: 0.098, v: 0.15, bones: [['Head', 1.0]] },
      { center: [0, 1.705, 0.002], rx: 0.098, rz: 0.110, v: 0.45, bones: [['Head', 1.0]] },
      { center: [0, 1.756, 0.014], rx: 0.088, rz: 0.104, v: 0.72, bones: [['Head', 1.0]] },
      { center: [0, 1.792, 0.018], rx: 0.056, rz: 0.072, v: 0.92, bones: [['Head', 1.0]] },
      { center: [0, 1.805, 0.014], rx: 0.018, rz: 0.024, v: 1.0, bones: [['Head', 1.0]] },
    ],
    20,
    6,
    { capTop: true },
  );

  // Re-bucket indices by materialIndex so there is exactly 1 draw call per material (8 total)
  const buckets = new Map<number, number[]>();
  for (const g of buf.groups) {
    let arr = buckets.get(g.materialIndex);
    if (!arr) {
      arr = [];
      buckets.set(g.materialIndex, arr);
    }
    for (let i = 0; i < g.count; i++) {
      arr.push(buf.indices[g.start + i]);
    }
  }

  const sortedIndices: number[] = [];
  const mergedGroups: Array<{ start: number; count: number; materialIndex: number }> = [];
  const sortedMatIds = Array.from(buckets.keys()).sort((a, b) => a - b);
  for (const matIdx of sortedMatIds) {
    const arr = buckets.get(matIdx)!;
    const start = sortedIndices.length;
    for (let i = 0; i < arr.length; i++) sortedIndices.push(arr[i]);
    mergedGroups.push({ start, count: arr.length, materialIndex: matIdx });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(buf.skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(buf.skinWeights, 4));
  geometry.setIndex(sortedIndices);

  for (const g of mergedGroups) {
    geometry.addGroup(g.start, g.count, g.materialIndex);
  }

  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function quatTrack(boneName: BoneName, times: number[], eulerDegTriplets: Array<[number, number, number]>): THREE.QuaternionKeyframeTrack {
  const values: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler(0, 0, 0, 'XYZ');
  for (const [rx, ry, rz] of eulerDegTriplets) {
    e.set(THREE.MathUtils.degToRad(rx), THREE.MathUtils.degToRad(ry), THREE.MathUtils.degToRad(rz));
    q.setFromEuler(e);
    values.push(q.x, q.y, q.z, q.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values);
}

function posTrack(boneName: BoneName, times: number[], xyzTriplets: Array<[number, number, number]>): THREE.VectorKeyframeTrack {
  const values: number[] = [];
  for (const [x, y, z] of xyzTriplets) {
    values.push(x, y, z);
  }
  return new THREE.VectorKeyframeTrack(`${boneName}.position`, times, values);
}

function buildAnimationClips(): THREE.AnimationClip[] {
  const clips: THREE.AnimationClip[] = [];

  // 1. Idle (2.0s breathing + relaxed stance)
  clips.push(
    new THREE.AnimationClip('Idle', 2.0, [
      posTrack('Hips', [0, 1.0, 2.0], [[0, 0.94, 0], [0, 0.948, 0], [0, 0.94, 0]]),
      quatTrack('Spine', [0, 1.0, 2.0], [[3, 0, 0], [1.5, 1.5, 0], [3, 0, 0]]),
      quatTrack('Spine1', [0, 1.0, 2.0], [[2, 0, 0], [-1, 0, 0], [2, 0, 0]]),
      quatTrack('Head', [0, 1.0, 2.0], [[0, 0, 0], [-2, 3, 0], [0, 0, 0]]),
      quatTrack('LeftArm', [0, 1.0, 2.0], [[4, 0, 4], [2, 0, 6], [4, 0, 4]]),
      quatTrack('RightArm', [0, 1.0, 2.0], [[4, 0, -4], [2, 0, -6], [4, 0, -4]]),
      quatTrack('LeftForeArm', [0, 1.0, 2.0], [[-14, 0, 0], [-18, 0, 0], [-14, 0, 0]]),
      quatTrack('RightForeArm', [0, 1.0, 2.0], [[-14, 0, 0], [-18, 0, 0], [-14, 0, 0]]),
      quatTrack('LeftUpLeg', [0, 1.0, 2.0], [[-4, 0, 0], [-6, 0, 0], [-4, 0, 0]]),
      quatTrack('RightUpLeg', [0, 1.0, 2.0], [[-4, 0, 0], [-2, 0, 0], [-4, 0, 0]]),
      quatTrack('LeftLeg', [0, 1.0, 2.0], [[8, 0, 0], [11, 0, 0], [8, 0, 0]]),
      quatTrack('RightLeg', [0, 1.0, 2.0], [[8, 0, 0], [5, 0, 0], [8, 0, 0]]),
    ]),
  );

  // 2. Walk (1.0s natural heel-toe stride)
  const wt = [0, 0.25, 0.5, 0.75, 1.0];
  clips.push(
    new THREE.AnimationClip('Walk', 1.0, [
      posTrack('Hips', wt, [[0, 0.935, 0], [0, 0.955, 0], [0, 0.935, 0], [0, 0.955, 0], [0, 0.935, 0]]),
      quatTrack('Hips', wt, [[2, 4, 0], [1, 0, 2], [2, -4, 0], [1, 0, -2], [2, 4, 0]]),
      quatTrack('Spine', wt, [[4, -4, 0], [4, 0, 0], [4, 4, 0], [4, 0, 0], [4, -4, 0]]),
      quatTrack('LeftUpLeg', wt, [[-24, 0, 0], [0, 0, 0], [22, 0, 0], [-10, 0, 0], [-24, 0, 0]]),
      quatTrack('RightUpLeg', wt, [[22, 0, 0], [-10, 0, 0], [-24, 0, 0], [0, 0, 0], [22, 0, 0]]),
      quatTrack('LeftLeg', wt, [[10, 0, 0], [14, 0, 0], [28, 0, 0], [44, 0, 0], [10, 0, 0]]),
      quatTrack('RightLeg', wt, [[28, 0, 0], [44, 0, 0], [10, 0, 0], [14, 0, 0], [28, 0, 0]]),
      quatTrack('LeftArm', wt, [[18, 0, 4], [2, 0, 4], [-18, 0, 4], [2, 0, 4], [18, 0, 4]]),
      quatTrack('RightArm', wt, [[-18, 0, -4], [2, 0, -4], [18, 0, -4], [2, 0, -4], [-18, 0, -4]]),
      quatTrack('LeftForeArm', wt, [[-18, 0, 0], [-24, 0, 0], [-30, 0, 0], [-22, 0, 0], [-18, 0, 0]]),
      quatTrack('RightForeArm', wt, [[-30, 0, 0], [-22, 0, 0], [-18, 0, 0], [-24, 0, 0], [-30, 0, 0]]),
    ]),
  );

  // 3. Run (0.68s athletic pitch run)
  const rt = [0, 0.17, 0.34, 0.51, 0.68];
  clips.push(
    new THREE.AnimationClip('Run', 0.68, [
      posTrack('Hips', rt, [[0, 0.90, 0], [0, 0.96, 0], [0, 0.90, 0], [0, 0.96, 0], [0, 0.90, 0]]),
      quatTrack('Spine', rt, [[12, -8, 0], [10, 0, 0], [12, 8, 0], [10, 0, 0], [12, -8, 0]]),
      quatTrack('LeftUpLeg', rt, [[-44, 0, 0], [-8, 0, 0], [34, 0, 0], [-28, 0, 0], [-44, 0, 0]]),
      quatTrack('RightUpLeg', rt, [[34, 0, 0], [-28, 0, 0], [-44, 0, 0], [-8, 0, 0], [34, 0, 0]]),
      quatTrack('LeftLeg', rt, [[18, 0, 0], [26, 0, 0], [64, 0, 0], [74, 0, 0], [18, 0, 0]]),
      quatTrack('RightLeg', rt, [[64, 0, 0], [74, 0, 0], [18, 0, 0], [26, 0, 0], [64, 0, 0]]),
      quatTrack('LeftFoot', rt, [[-12, 0, 0], [8, 0, 0], [20, 0, 0], [6, 0, 0], [-12, 0, 0]]),
      quatTrack('RightFoot', rt, [[20, 0, 0], [6, 0, 0], [-12, 0, 0], [8, 0, 0], [20, 0, 0]]),
      quatTrack('LeftArm', rt, [[40, 0, 6], [6, 0, 8], [-44, 0, 6], [4, 0, 8], [40, 0, 6]]),
      quatTrack('RightArm', rt, [[-44, 0, -6], [4, 0, -8], [40, 0, -6], [6, 0, -8], [-44, 0, -6]]),
      quatTrack('LeftForeArm', rt, [[-58, 0, 0], [-72, 0, 0], [-82, 0, 0], [-68, 0, 0], [-58, 0, 0]]),
      quatTrack('RightForeArm', rt, [[-82, 0, 0], [-68, 0, 0], [-58, 0, 0], [-72, 0, 0], [-82, 0, 0]]),
    ]),
  );

  // 4. Sprint (0.48s high-knee explosive sprint)
  const st = [0, 0.12, 0.24, 0.36, 0.48];
  clips.push(
    new THREE.AnimationClip('Sprint', 0.48, [
      posTrack('Hips', st, [[0, 0.87, 0], [0, 0.96, 0], [0, 0.87, 0], [0, 0.96, 0], [0, 0.87, 0]]),
      quatTrack('Spine', st, [[20, -11, 0], [18, 0, 0], [20, 11, 0], [18, 0, 0], [20, -11, 0]]),
      quatTrack('Spine1', st, [[8, -6, 0], [8, 0, 0], [8, 6, 0], [8, 0, 0], [8, -6, 0]]),
      quatTrack('LeftUpLeg', st, [[-64, 0, 0], [-12, 0, 0], [48, 0, 0], [-42, 0, 0], [-64, 0, 0]]),
      quatTrack('RightUpLeg', st, [[48, 0, 0], [-42, 0, 0], [-64, 0, 0], [-12, 0, 0], [48, 0, 0]]),
      quatTrack('LeftLeg', st, [[24, 0, 0], [34, 0, 0], [82, 0, 0], [92, 0, 0], [24, 0, 0]]),
      quatTrack('RightLeg', st, [[82, 0, 0], [92, 0, 0], [24, 0, 0], [34, 0, 0], [82, 0, 0]]),
      quatTrack('LeftArm', st, [[56, 0, 10], [4, 0, 12], [-62, 0, 10], [6, 0, 12], [56, 0, 10]]),
      quatTrack('RightArm', st, [[-62, 0, -10], [6, 0, -12], [56, 0, -10], [4, 0, -12], [-62, 0, -10]]),
      quatTrack('LeftForeArm', st, [[-82, 0, 0], [-95, 0, 0], [-102, 0, 0], [-90, 0, 0], [-82, 0, 0]]),
      quatTrack('RightForeArm', st, [[-102, 0, 0], [-90, 0, 0], [-82, 0, 0], [-95, 0, 0], [-102, 0, 0]]),
    ]),
  );

  // 5. Turn (0.45s sharp lateral plant & cut lean)
  const tt = [0, 0.22, 0.45];
  clips.push(
    new THREE.AnimationClip('Turn', 0.45, [
      posTrack('Hips', tt, [[0, 0.87, 0], [0, 0.84, 0], [0, 0.87, 0]]),
      quatTrack('Hips', tt, [[6, 0, 12], [8, 0, 16], [6, 0, 12]]),
      quatTrack('Spine', tt, [[12, -10, 8], [14, -14, 10], [12, -10, 8]]),
      quatTrack('Head', tt, [[-6, 12, -8], [-8, 16, -10], [-6, 12, -8]]),
      quatTrack('LeftArm', tt, [[12, 0, 26], [16, 0, 32], [12, 0, 26]]),
      quatTrack('RightArm', tt, [[-18, 0, -24], [-22, 0, -30], [-18, 0, -24]]),
      quatTrack('LeftForeArm', tt, [[-48, 0, 0], [-56, 0, 0], [-48, 0, 0]]),
      quatTrack('RightForeArm', tt, [[-52, 0, 0], [-60, 0, 0], [-52, 0, 0]]),
      quatTrack('LeftUpLeg', tt, [[-26, 0, 10], [-34, 0, 12], [-26, 0, 10]]),
      quatTrack('RightUpLeg', tt, [[16, 0, -10], [22, 0, -14], [16, 0, -10]]),
      quatTrack('LeftLeg', tt, [[36, 0, 0], [48, 0, 0], [36, 0, 0]]),
      quatTrack('RightLeg', tt, [[28, 0, 0], [38, 0, 0], [28, 0, 0]]),
    ]),
  );

  // 6. Shoot (0.55s plant + hip torque + explosive strike + follow-through)
  const sht = [0, 0.14, 0.28, 0.40, 0.55];
  clips.push(
    new THREE.AnimationClip('Shoot', 0.55, [
      posTrack('Hips', sht, [[0, 0.92, 0], [0, 0.86, 0], [0, 0.88, 0], [0, 0.95, 0], [0, 0.92, 0]]),
      quatTrack('Hips', sht, [[0, 0, 0], [4, -18, 6], [2, 8, -4], [-4, 22, -6], [0, 0, 0]]),
      quatTrack('Spine', sht, [[8, 0, 0], [14, -22, 10], [6, 12, -6], [-8, 18, -8], [6, 0, 0]]),
      quatTrack('LeftUpLeg', sht, [[-12, 0, 0], [-28, 0, 8], [-24, 0, 6], [16, 0, 4], [-6, 0, 0]]),
      quatTrack('LeftLeg', sht, [[18, 0, 0], [42, 0, 0], [36, 0, 0], [22, 0, 0], [12, 0, 0]]),
      quatTrack('RightUpLeg', sht, [[8, 0, 0], [58, 0, -8], [-64, 0, 6], [-78, 0, 10], [-10, 0, 0]]),
      quatTrack('RightLeg', sht, [[12, 0, 0], [88, 0, 0], [14, 0, 0], [8, 0, 0], [16, 0, 0]]),
      quatTrack('RightFoot', sht, [[0, 0, 0], [18, 0, 0], [34, 0, 0], [24, 0, 0], [0, 0, 0]]),
      quatTrack('LeftArm', sht, [[10, 0, 12], [-42, 0, 34], [24, 0, 26], [42, 0, 18], [8, 0, 8]]),
      quatTrack('RightArm', sht, [[-10, 0, -12], [28, 0, -28], [-22, 0, -24], [-34, 0, -20], [-8, 0, -8]]),
      quatTrack('LeftForeArm', sht, [[-30, 0, 0], [-52, 0, 0], [-65, 0, 0], [-58, 0, 0], [-24, 0, 0]]),
    ]),
  );

  // 7. Pass (0.42s crisp side-foot pass)
  const pt = [0, 0.12, 0.24, 0.42];
  clips.push(
    new THREE.AnimationClip('Pass', 0.42, [
      posTrack('Hips', pt, [[0, 0.92, 0], [0, 0.89, 0], [0, 0.91, 0], [0, 0.93, 0]]),
      quatTrack('Spine', pt, [[6, 0, 0], [8, -10, 4], [4, 8, -2], [4, 0, 0]]),
      quatTrack('LeftUpLeg', pt, [[-10, 0, 0], [-22, 0, 4], [-18, 0, 4], [-6, 0, 0]]),
      quatTrack('LeftLeg', pt, [[14, 0, 0], [32, 0, 0], [26, 0, 0], [10, 0, 0]]),
      quatTrack('RightUpLeg', pt, [[8, 0, 0], [32, -26, -10], [-42, -32, 6], [-6, 0, 0]]),
      quatTrack('RightLeg', pt, [[12, 0, 0], [48, 0, 0], [16, 0, 0], [10, 0, 0]]),
      quatTrack('LeftArm', pt, [[10, 0, 10], [-20, 0, 22], [14, 0, 18], [4, 0, 6]]),
      quatTrack('RightArm', pt, [[-10, 0, -10], [18, 0, -18], [-14, 0, -16], [-4, 0, -6]]),
    ]),
  );

  // 8. Tackle (0.60s low athletic lunge/block)
  const tkt = [0, 0.16, 0.38, 0.60];
  clips.push(
    new THREE.AnimationClip('Tackle', 0.60, [
      posTrack('Hips', tkt, [[0, 0.90, 0], [0, 0.48, 0.08], [0, 0.46, 0.10], [0, 0.88, 0]]),
      quatTrack('Hips', tkt, [[10, 0, 0], [-24, 14, -12], [-26, 16, -14], [4, 0, 0]]),
      quatTrack('Spine', tkt, [[12, 0, 0], [-14, -12, 8], [-16, -14, 10], [6, 0, 0]]),
      quatTrack('RightUpLeg', tkt, [[-20, 0, 0], [-74, 0, -6], [-78, 0, -6], [-8, 0, 0]]),
      quatTrack('RightLeg', tkt, [[25, 0, 0], [12, 0, 0], [14, 0, 0], [10, 0, 0]]),
      quatTrack('LeftUpLeg', tkt, [[10, 0, 0], [24, 0, 22], [26, 0, 24], [-4, 0, 0]]),
      quatTrack('LeftLeg', tkt, [[20, 0, 0], [92, 0, 0], [96, 0, 0], [10, 0, 0]]),
      quatTrack('LeftArm', tkt, [[12, 0, 16], [28, 0, 48], [32, 0, 52], [4, 0, 8]]),
      quatTrack('RightArm', tkt, [[-16, 0, -18], [-34, 0, -40], [-36, 0, -44], [-4, 0, -8]]),
    ]),
  );

  // 9. Jump (0.65s vertical leap / header jump)
  const jt = [0, 0.14, 0.34, 0.52, 0.65];
  clips.push(
    new THREE.AnimationClip('Jump', 0.65, [
      posTrack('Hips', jt, [[0, 0.94, 0], [0, 0.78, 0], [0, 1.42, 0], [0, 0.84, 0], [0, 0.94, 0]]),
      quatTrack('Spine', jt, [[4, 0, 0], [18, 0, 0], [-10, 0, 0], [12, 0, 0], [4, 0, 0]]),
      quatTrack('Head', jt, [[0, 0, 0], [8, 0, 0], [-14, 0, 0], [4, 0, 0], [0, 0, 0]]),
      quatTrack('LeftUpLeg', jt, [[-6, 0, 0], [-36, 0, 4], [-44, 0, 6], [-28, 0, 4], [-4, 0, 0]]),
      quatTrack('RightUpLeg', jt, [[-6, 0, 0], [-36, 0, -4], [-34, 0, -6], [-28, 0, -4], [-4, 0, 0]]),
      quatTrack('LeftLeg', jt, [[12, 0, 0], [64, 0, 0], [72, 0, 0], [48, 0, 0], [10, 0, 0]]),
      quatTrack('RightLeg', jt, [[12, 0, 0], [64, 0, 0], [58, 0, 0], [48, 0, 0], [10, 0, 0]]),
      quatTrack('LeftArm', jt, [[8, 0, 8], [32, 0, 18], [-115, 0, 26], [-28, 0, 18], [4, 0, 6]]),
      quatTrack('RightArm', jt, [[8, 0, -8], [32, 0, -18], [-115, 0, -26], [-28, 0, -18], [4, 0, -6]]),
    ]),
  );

  // 10. GK_Dive (0.72s full goalkeeper lateral dive + parry reach)
  const dt = [0, 0.14, 0.36, 0.56, 0.72];
  clips.push(
    new THREE.AnimationClip('GK_Dive', 0.72, [
      posTrack('Hips', dt, [[0, 0.86, 0], [0.22, 0.96, 0], [0.68, 0.84, 0.08], [0.55, 0.42, 0.04], [0, 0.90, 0]]),
      quatTrack('Hips', dt, [[8, 0, 0], [12, 0, -34], [10, 0, -76], [8, 0, -64], [4, 0, 0]]),
      quatTrack('Spine', dt, [[10, 0, 0], [-6, 0, -10], [-12, 0, -14], [4, 0, -6], [4, 0, 0]]),
      quatTrack('LeftArm', dt, [[-28, 0, 24], [-135, 0, 20], [-162, 0, 12], [-120, 0, 18], [-16, 0, 10]]),
      quatTrack('RightArm', dt, [[-28, 0, -24], [-125, 0, -10], [-152, 0, -6], [-110, 0, -12], [-16, 0, -10]]),
      quatTrack('LeftForeArm', dt, [[-55, 0, 0], [-18, 0, 0], [-8, 0, 0], [-24, 0, 0], [-36, 0, 0]]),
      quatTrack('RightForeArm', dt, [[-55, 0, 0], [-18, 0, 0], [-8, 0, 0], [-24, 0, 0], [-36, 0, 0]]),
      quatTrack('LeftUpLeg', dt, [[-18, 0, 6], [-24, 0, 14], [10, 0, 18], [6, 0, 12], [-4, 0, 0]]),
      quatTrack('RightUpLeg', dt, [[-18, 0, -6], [-12, 0, -10], [-26, 0, -8], [-22, 0, -6], [-4, 0, 0]]),
      quatTrack('LeftLeg', dt, [[32, 0, 0], [28, 0, 0], [16, 0, 0], [34, 0, 0], [10, 0, 0]]),
      quatTrack('RightLeg', dt, [[32, 0, 0], [42, 0, 0], [38, 0, 0], [48, 0, 0], [10, 0, 0]]),
    ]),
  );

  // 11. Goal_Celebration (1.2s stadium fist-pump / celebratory leap)
  const ct = [0, 0.3, 0.6, 0.9, 1.2];
  clips.push(
    new THREE.AnimationClip('Goal_Celebration', 1.2, [
      posTrack('Hips', ct, [[0, 0.94, 0], [0, 1.14, 0], [0, 0.92, 0], [0, 1.12, 0], [0, 0.94, 0]]),
      quatTrack('Spine', ct, [[-6, 0, 0], [-14, 6, 0], [-6, 0, 0], [-14, -6, 0], [-6, 0, 0]]),
      quatTrack('Head', ct, [[-8, 0, 0], [-18, 8, 0], [-8, 0, 0], [-18, -8, 0], [-8, 0, 0]]),
      quatTrack('LeftArm', ct, [[-125, 0, 26], [-156, 0, 34], [-118, 0, 24], [-156, 0, 34], [-125, 0, 26]]),
      quatTrack('RightArm', ct, [[-125, 0, -26], [-156, 0, -34], [-118, 0, -24], [-156, 0, -34], [-125, 0, -26]]),
      quatTrack('LeftForeArm', ct, [[-28, 0, 0], [-14, 0, 0], [-42, 0, 0], [-14, 0, 0], [-28, 0, 0]]),
      quatTrack('RightForeArm', ct, [[-28, 0, 0], [-14, 0, 0], [-42, 0, 0], [-14, 0, 0], [-28, 0, 0]]),
      quatTrack('LeftUpLeg', ct, [[-14, 0, 4], [-38, 0, 8], [-10, 0, 4], [-32, 0, 8], [-14, 0, 4]]),
      quatTrack('RightUpLeg', ct, [[-14, 0, -4], [-22, 0, -6], [-10, 0, -4], [-38, 0, -8], [-14, 0, -4]]),
      quatTrack('LeftLeg', ct, [[22, 0, 0], [56, 0, 0], [18, 0, 0], [46, 0, 0], [22, 0, 0]]),
      quatTrack('RightLeg', ct, [[22, 0, 0], [42, 0, 0], [18, 0, 0], [56, 0, 0], [22, 0, 0]]),
    ]),
  );

  return clips;
}

async function main(): Promise<void> {
  const { root, bones, skeleton } = createSkeleton();
  const geometry = buildFootballerGeometry();

  const materialDefs: Array<{ name: string; color: number; roughness: number; metalness: number }> = [
    { name: 'Kit_Jersey', color: 0x1d4ed8, roughness: 0.65, metalness: 0.04 },
    { name: 'Kit_Shorts', color: 0x0f172a, roughness: 0.68, metalness: 0.04 },
    { name: 'Kit_Socks', color: 0x1d4ed8, roughness: 0.72, metalness: 0.02 },
    { name: 'Boots', color: 0xfacc15, roughness: 0.34, metalness: 0.14 },
    { name: 'Skin', color: 0xe2ac7f, roughness: 0.62, metalness: 0.02 },
    { name: 'Face', color: 0xe2ac7f, roughness: 0.62, metalness: 0.02 },
    { name: 'Hair', color: 0x1c1714, roughness: 0.78, metalness: 0.05 },
    { name: 'Gloves', color: 0xf8fafc, roughness: 0.45, metalness: 0.05 },
  ];

  const materials = materialDefs.map((m) => {
    const mat = new THREE.MeshStandardMaterial({
      name: m.name,
      color: m.color,
      roughness: m.roughness,
      metalness: m.metalness,
    });
    return mat;
  });

  const skinnedMesh = new THREE.SkinnedMesh(geometry, materials);
  skinnedMesh.name = 'FootballerMesh';
  skinnedMesh.castShadow = true;
  skinnedMesh.receiveShadow = true;
  skinnedMesh.add(bones[0]); // Attach root Hips bone inside skinned mesh subtree
  skinnedMesh.bind(skeleton);

  const exportScene = new THREE.Scene();
  exportScene.name = 'FootballerScene';
  exportScene.add(root);
  root.add(skinnedMesh);

  const animations = buildAnimationClips();
  const exporter = new GLTFExporter();
  const glbBuffer = (await exporter.parseAsync(exportScene, {
    binary: true,
    animations,
  })) as ArrayBuffer;

  const outDir = path.resolve(process.cwd(), 'public/models');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'footballer_rig.glb');
  fs.writeFileSync(outPath, Buffer.from(glbBuffer));

  console.log(
    `Generated ${outPath} (${(glbBuffer.byteLength / 1024).toFixed(1)} KB), ` +
      `${bones.length} bones, ${animations.length} animation clips, ` +
      `${geometry.attributes.position.count} vertices.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
