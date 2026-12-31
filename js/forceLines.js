// Muscle Atlas 3D — Zero-GC Pooled, Surface-Conforming Dual-Pass 3D Muscle Force-Line Engine
// Key upgrades (v2.1):
//  1) ZERO per-frame geometry or material allocation (fixed pool updated in-place!)
//  2) True skin-tight surface hugging: per-vertex local outward axis, cylindrical wrap parameterization
//     for torso corset/oblique muscles, outer-normal filtering & post-Laplacian anti-clip clamping!
//  3) Dual-pass occlusion-safe rendering: solid comet stream in front + crisp dashed translucent
//     continuation behind neighboring muscles (ZERO abrupt vanishing!)
//  4) Balanced multi-strand profiles (1/2/3 lines for complex fan/wrap muscles, uncluttered!)
//  5) Detached green resultant vector removed — pure focus on anatomical trajectory readability!

import * as THREE from 'three';
import { BASE_PULL_DIR } from './fitnessCatalog.js';

const CELLS = 512;
const STATION_COUNT = 20;
const TUBE_SEGMENTS = 40;
const TUBE_RADIAL = 6;
const MAX_STRAND_SLOTS = 28;
const MAX_DART_SLOTS = 56;

const WRAP_TORSO_BASES = new Set([
  'transversus_abdominis',
  'external_oblique',
  'internal_oblique',
  'serratus_anterior',
]);

// Balanced anatomical strand profiles: { solo, group, mode: 'fan' | 'parallel' }
const STRAND_PROFILE = {
  // 3-strand broad / fan / wrapping muscles
  latissimus_dorsi: { solo: 3, group: 3, mode: 'fan' },
  gluteus_maximus: { solo: 3, group: 3, mode: 'parallel' },
  transversus_abdominis: { solo: 3, group: 3, mode: 'parallel' },
  external_oblique: { solo: 3, group: 2, mode: 'parallel' },
  serratus_anterior: { solo: 3, group: 3, mode: 'parallel' },
  pectoralis_major_sternocostal: { solo: 3, group: 2, mode: 'fan' },
  // 2-strand medium-broad converging muscles (1 per head in multi-head group view)
  deltoid_anterior: { solo: 2, group: 1, mode: 'fan' },
  deltoid_lateral: { solo: 2, group: 1, mode: 'fan' },
  deltoid_posterior: { solo: 2, group: 1, mode: 'fan' },
  pectoralis_major_clavicular: { solo: 2, group: 1, mode: 'fan' },
  pectoralis_major_abdominal: { solo: 2, group: 1, mode: 'fan' },
  trapezius_upper: { solo: 2, group: 1, mode: 'fan' },
  trapezius_middle: { solo: 2, group: 1, mode: 'fan' },
  trapezius_lower: { solo: 2, group: 1, mode: 'fan' },
  gluteus_medius: { solo: 2, group: 1, mode: 'fan' },
  infraspinatus: { solo: 2, group: 1, mode: 'fan' },
  subscapularis: { solo: 2, group: 1, mode: 'fan' },
  pectoralis_minor: { solo: 2, group: 1, mode: 'fan' },
  adductor_magnus: { solo: 2, group: 1, mode: 'fan' },
  vastus_lateralis: { solo: 2, group: 1, mode: 'fan' },
  vastus_medialis: { solo: 2, group: 1, mode: 'fan' },
  // 2-strand parallel sheet/strap muscles
  internal_oblique: { solo: 2, group: 1, mode: 'parallel' },
  rectus_abdominis: { solo: 2, group: 1, mode: 'parallel' },
  erector_spinae: { solo: 2, group: 1, mode: 'parallel' },
  rhomboids: { solo: 2, group: 1, mode: 'parallel' },
  quadratus_lumborum: { solo: 2, group: 1, mode: 'parallel' },
  deep_spinal_muscles: { solo: 2, group: 1, mode: 'parallel' },
  intercostals: { solo: 2, group: 1, mode: 'parallel' },
  soleus: { solo: 2, group: 1, mode: 'parallel' },
};

const DEFAULT_PROFILE = { solo: 1, group: 1, mode: 'parallel' };

// Precomputed tube index buffer (shared identically by every pooled strand slot!)
function createSharedTubeIndices() {
  const stride = TUBE_RADIAL + 1;
  const idx = new Uint16Array(TUBE_SEGMENTS * TUBE_RADIAL * 6);
  let k = 0;
  for (let i = 0; i < TUBE_SEGMENTS; i++) {
    for (let j = 0; j < TUBE_RADIAL; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = d;
      idx[k++] = a; idx[k++] = d; idx[k++] = b;
    }
  }
  return idx;
}

const SHARED_TUBE_INDICES = createSharedTubeIndices();

// Precomputed tube UVs (u ∈ [0, 1] along curve, v ∈ [0, 1] around tube)
function createSharedTubeUVs() {
  const stride = TUBE_RADIAL + 1;
  const uvs = new Float32Array((TUBE_SEGMENTS + 1) * stride * 2);
  let k = 0;
  for (let i = 0; i <= TUBE_SEGMENTS; i++) {
    const u = i / TUBE_SEGMENTS;
    for (let j = 0; j <= TUBE_RADIAL; j++) {
      uvs[k++] = u;
      uvs[k++] = j / TUBE_RADIAL;
    }
  }
  return uvs;
}

const SHARED_TUBE_UVS = createSharedTubeUVs();

// Asymmetric directional comet-pulse shader (sharp leading head + trailing tail -> unmistakable flow!)
const STREAM_VS = `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const STREAM_FS = `
  uniform vec3 uBaseColor;
  uniform vec3 uHeadColor;
  uniform float uTime;
  uniform float uFlowDir;   // -1 = Insertion->Origin (Concentric), +1 = Origin->Insertion (Eccentric)
  uniform float uOpacity;
  uniform float uFreq;
  uniform float uSpeed;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    float p = fract(vUv.x * uFreq - uTime * uSpeed * uFlowDir);
    float comet = uFlowDir < 0.0 ? (1.0 - p) : p;
    float headCut = 1.0 - smoothstep(0.90, 0.97, comet);
    float tail = pow(smoothstep(0.14, 0.90, comet), 1.65) * headCut;
    float hotTip = pow(smoothstep(0.72, 0.91, comet), 1.9) * headCut;

    float core = 0.72 + 0.28 * abs(dot(normalize(vNormal), normalize(vViewDir)));
    float endFade = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x);

    vec3 col = mix(uBaseColor * 0.55, uBaseColor, 0.35 + 0.65 * tail);
    col = mix(col, uHeadColor, hotTip * 0.92);
    col *= core;

    float alpha = uOpacity * (0.58 + 0.42 * tail) * endFade;
    gl_FragColor = vec4(col, alpha);
  }
`;

// Occluded-segment dashed X-ray continuation shader (renders cleanly where GreaterDepth fails!)
const GHOST_FS = `
  uniform vec3 uBaseColor;
  uniform float uTime;
  uniform float uFlowDir;
  uniform float uOpacity;
  uniform float uSpeed;
  varying vec2 vUv;

  void main() {
    float dashPhase = fract(vUv.x * 14.0 - uTime * uSpeed * uFlowDir * 1.4);
    float dash = smoothstep(0.38, 0.44, dashPhase) * (1.0 - smoothstep(0.92, 0.98, dashPhase));
    float endFade = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);
    float alpha = uOpacity * dash * endFade;
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(uBaseColor, alpha);
  }
`;

// Compute per-vertex outward radial direction away from the local skeleton/body centerline
function computeLocalOutward(x, y, z, base, sideSign, outVec) {
  let coreX = 0;
  let coreZ = 0.088;
  const isArm =
    Math.abs(x) > 0.155 &&
    y > 0.62 &&
    y < 1.38 &&
    !base.includes('pectoralis') &&
    !base.includes('latissimus') &&
    !base.includes('serratus') &&
    !base.includes('trapezius') &&
    !base.includes('intercostals');
  const isLeg = y <= 0.73 && !base.includes('pelvic_floor');

  if (isArm) {
    const tArm = Math.max(0, Math.min(1, (1.315 - y) / (1.315 - 0.81)));
    coreX = sideSign * (0.161 + tArm * (0.248 - 0.161));
    coreZ = tArm < 0.5 ? 0.075 - tArm * 0.02 : 0.065 + (tArm - 0.5) * 0.104;
  } else if (isLeg) {
    const tLeg = Math.max(0, Math.min(1, (0.811 - y) / 0.821));
    coreX = sideSign * (0.087 - tLeg * 0.017);
    coreZ = 0.079 - tLeg * 0.005;
  }

  outVec.set(x - coreX, 0, z - coreZ);
  if (base.includes('trapezius_upper') || base.includes('supraspinatus') || base === 'deltoid_lateral') {
    outVec.y = 0.06;
  } else if (base === 'pelvic_floor') {
    outVec.y = -0.08;
  }
  if (outVec.lengthSq() < 1e-6) outVec.set(sideSign * 0.3, 0, 1);
  return outVec.normalize();
}

function computeRestPCA(positions, indices, centroid, isRight = false) {
  const sX = isRight ? -1 : 1;
  let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
  for (let i = 0; i < indices.length; i++) {
    const k = indices[i] * 3;
    const x = (positions[k] - centroid.x) * sX;
    const y = positions[k + 1] - centroid.y;
    const z = positions[k + 2] - centroid.z;
    c00 += x * x; c01 += x * y; c02 += x * z;
    c11 += y * y; c12 += y * z; c22 += z * z;
  }
  const v = new THREE.Vector3(0.2, -0.9, 0.1).normalize();
  for (let iter = 0; iter < 8; iter++) {
    const nx = c00 * v.x + c01 * v.y + c02 * v.z;
    const ny = c01 * v.x + c11 * v.y + c12 * v.z;
    const nz = c02 * v.x + c12 * v.y + c22 * v.z;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-10) break;
    v.set(nx / len, ny / len, nz / len);
  }
  if (v.y > 0.15) v.negate();
  v.x *= sX;
  return v;
}

function createArrowheadGeometry(radius, length) {
  const geo = new THREE.ConeGeometry(radius, length, 10);
  geo.rotateX(Math.PI / 2);
  return geo;
}

export class ForceLineEngine {
  constructor(musclesMesh, meta) {
    this.musclesMesh = musclesMesh;
    this.meta = meta;
    this.group = new THREE.Group();
    this.group.name = 'ForceLinesOverlay';

    this.structuresByCell = new Map();
    for (const s of meta.structures) {
      if (s.layer === 'muscles') this.structuresByCell.set(s.cell, s);
    }

    this.cellVerts = new Map();
    this._indexVertices();
    this.templates = new Map();

    // --- Shared High-Contrast Complementary Materials ---
    this.matOutline = new THREE.MeshBasicMaterial({
      color: 0x020617,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.matCasing = new THREE.MeshBasicMaterial({
      color: 0x020617,
      transparent: true,
      opacity: 0.80,
      depthWrite: false,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    const makeStreamMat = (baseHex, headHex, opacity, freq, speed, flowDir) =>
      new THREE.ShaderMaterial({
        vertexShader: STREAM_VS,
        fragmentShader: STREAM_FS,
        uniforms: {
          uBaseColor: { value: new THREE.Color(baseHex) },
          uHeadColor: { value: new THREE.Color(headHex) },
          uTime: { value: 0 },
          uFlowDir: { value: flowDir },
          uOpacity: { value: opacity },
          uFreq: { value: freq },
          uSpeed: { value: speed },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        depthFunc: THREE.LessEqualDepth,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });

    const makeGhostMat = (baseHex, opacity, speed, flowDir) =>
      new THREE.ShaderMaterial({
        vertexShader: STREAM_VS,
        fragmentShader: GHOST_FS,
        uniforms: {
          uBaseColor: { value: new THREE.Color(baseHex) },
          uTime: { value: 0 },
          uFlowDir: { value: flowDir },
          uOpacity: { value: opacity },
          uSpeed: { value: speed },
        },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        depthFunc: THREE.GreaterDepth,
      });

    // Complementary Cyan-White vs crimson muscle!
    this.matStreamConcentric = makeStreamMat(0x06b6d4, 0xffffff, 0.98, 2.0, 0.95, -1.0);
    this.matStreamEccentric = makeStreamMat(0xa855f7, 0xffffff, 0.98, 2.0, 0.95, 1.0);
    this.matStreamSecondary = makeStreamMat(0x38bdf8, 0xe0f2fe, 0.72, 1.5, 0.80, -1.0);

    // Occluded dashed continuation materials (visible behind neighboring muscles)
    this.matGhostConcentric = makeGhostMat(0x22d3ee, 0.36, 0.95, -1.0);
    this.matGhostEccentric = makeGhostMat(0xc084fc, 0.38, 0.95, 1.0);
    this.matGhostSecondary = makeGhostMat(0x7dd3fc, 0.22, 0.80, -1.0);

    this.matDartConcentric = new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    this.matDartEccentric = new THREE.MeshBasicMaterial({ color: 0xf0abfc, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    this.matDartSecondary = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.90, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });

    this.matOrigin = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth });
    this.matInsert = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true, depthFunc: THREE.LessEqualDepth });
    this.matResist = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.96, depthWrite: false, depthTest: true });

    // --- Pre-allocated Reusable Geometry Pool (Zero GC!) ---
    this.strandSlots = [];
    const vertCount = (TUBE_SEGMENTS + 1) * (TUBE_RADIAL + 1);
    for (let i = 0; i < MAX_STRAND_SLOTS; i++) {
      const makeTubeMesh = (mat, renderOrder, sharedGeo = null) => {
        const geo = sharedGeo || new THREE.BufferGeometry();
        if (!sharedGeo) {
          geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3).setUsage(THREE.DynamicDrawUsage));
          geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3).setUsage(THREE.DynamicDrawUsage));
          geo.setAttribute('uv', new THREE.BufferAttribute(SHARED_TUBE_UVS, 2));
          geo.setIndex(new THREE.BufferAttribute(SHARED_TUBE_INDICES, 1));
        }
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.visible = false;
        mesh.renderOrder = renderOrder;
        this.group.add(mesh);
        return mesh;
      };
      const casingMesh = makeTubeMesh(this.matCasing, 9);
      const coreMesh = makeTubeMesh(this.matStreamConcentric, 10);
      const ghostMesh = makeTubeMesh(this.matGhostConcentric, 8, coreMesh.geometry);
      this.strandSlots.push({
        casingMesh,
        coreMesh,
        ghostMesh,
        curve: null,
        flowDir: -1.0,
        speed: 0.95,
        freq: 2.0,
        dartCount: 1,
        dartScale: 1.0,
        dartMat: this.matDartConcentric,
        strandOrder: 0,
        isPrimary: true,
        active: false,
      });
    }

    // Reusable sleek outlined dart arrowheads pool
    const coneGeo = createArrowheadGeometry(0.0050, 0.0195);
    const coneOutlineGeo = createArrowheadGeometry(0.0065, 0.0225);
    this.dartPool = [];
    for (let i = 0; i < MAX_DART_SLOTS; i++) {
      const grp = new THREE.Group();
      const out = new THREE.Mesh(coneOutlineGeo, this.matOutline);
      out.renderOrder = 11;
      const core = new THREE.Mesh(coneGeo, this.matDartConcentric);
      core.renderOrder = 12;
      grp.add(out, core);
      grp.visible = false;
      this.group.add(grp);
      this.dartPool.push({ grp, core });
    }

    // Reusable Origin & Insertion markers
    this.originMarker = this._makeMarker(
      new THREE.SphereGeometry(0.0076, 14, 10),
      new THREE.SphereGeometry(0.0100, 12, 8),
      this.matOrigin
    );
    this.insertMarker = this._makeMarker(
      new THREE.OctahedronGeometry(0.0090, 0),
      new THREE.OctahedronGeometry(0.0116, 0),
      this.matInsert
    );

    // External Load / Resistance Vector Arrow (Movement Mode only; green resultant arrow removed!)
    this.resistArrow = this._makeVectorArrow(this.matResist, 15);

    // Scratch math objects (zero allocations per frame)
    this._vTmp = new THREE.Vector3();
    this._vPos = new THREE.Vector3();
    this._vPrev = new THREE.Vector3();
    this._vNext = new THREE.Vector3();
    this._vTan = new THREE.Vector3();
    this._vNorm = new THREE.Vector3();
    this._vBinorm = new THREE.Vector3();
    this._vRef = new THREE.Vector3();

    this._lastSig = '';
    this.livePins = [];
    this.livePrimaryStrain = 0;
    this.theme = 'dark';
  }

  setTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
    const isLight = this.theme === 'light';
    if (isLight) {
      this.matStreamConcentric.uniforms.uBaseColor.value.setHex(0x0284c7);
      this.matStreamConcentric.uniforms.uHeadColor.value.setHex(0xe0f2fe);
      this.matStreamEccentric.uniforms.uBaseColor.value.setHex(0x7e22ce);
      this.matStreamEccentric.uniforms.uHeadColor.value.setHex(0xf5d0fe);
      this.matStreamSecondary.uniforms.uBaseColor.value.setHex(0x0369a1);
      this.matStreamSecondary.uniforms.uHeadColor.value.setHex(0xe0f2fe);
      this.matGhostConcentric.uniforms.uBaseColor.value.setHex(0x0284c7);
      this.matGhostConcentric.uniforms.uOpacity.value = 0.42;
      this.matGhostEccentric.uniforms.uBaseColor.value.setHex(0x7e22ce);
      this.matGhostEccentric.uniforms.uOpacity.value = 0.42;
      this.matGhostSecondary.uniforms.uBaseColor.value.setHex(0x0369a1);
      this.matGhostSecondary.uniforms.uOpacity.value = 0.28;
      this.matDartConcentric.color.setHex(0x0ea5e9);
      this.matDartEccentric.color.setHex(0xa855f7);
      this.matDartSecondary.color.setHex(0x0284c7);
      this.matResist.color.setHex(0x0284c7);
      this.matOrigin.color.setHex(0x0284c7);
      this.matInsert.color.setHex(0xd97706);
    } else {
      this.matStreamConcentric.uniforms.uBaseColor.value.setHex(0x06b6d4);
      this.matStreamConcentric.uniforms.uHeadColor.value.setHex(0xffffff);
      this.matStreamEccentric.uniforms.uBaseColor.value.setHex(0xa855f7);
      this.matStreamEccentric.uniforms.uHeadColor.value.setHex(0xffffff);
      this.matStreamSecondary.uniforms.uBaseColor.value.setHex(0x38bdf8);
      this.matStreamSecondary.uniforms.uHeadColor.value.setHex(0xe0f2fe);
      this.matGhostConcentric.uniforms.uBaseColor.value.setHex(0x22d3ee);
      this.matGhostConcentric.uniforms.uOpacity.value = 0.36;
      this.matGhostEccentric.uniforms.uBaseColor.value.setHex(0xc084fc);
      this.matGhostEccentric.uniforms.uOpacity.value = 0.38;
      this.matGhostSecondary.uniforms.uBaseColor.value.setHex(0x7dd3fc);
      this.matGhostSecondary.uniforms.uOpacity.value = 0.22;
      this.matDartConcentric.color.setHex(0x67e8f9);
      this.matDartEccentric.color.setHex(0xf0abfc);
      this.matDartSecondary.color.setHex(0xbae6fd);
      this.matResist.color.setHex(0x38bdf8);
      this.matOrigin.color.setHex(0x38bdf8);
      this.matInsert.color.setHex(0xfacc15);
    }
  }

  _makeMarker(coreGeo, outlineGeo, mat) {
    const grp = new THREE.Group();
    const out = new THREE.Mesh(outlineGeo, this.matOutline);
    out.renderOrder = 13;
    const core = new THREE.Mesh(coreGeo, mat);
    core.renderOrder = 14;
    grp.add(out, core);
    grp.visible = false;
    this.group.add(grp);
    return grp;
  }

  _makeVectorArrow(mat, renderOrder) {
    const grp = new THREE.Group();
    const shaftGeo = new THREE.CylinderGeometry(0.0038, 0.0038, 1.0, 10);
    shaftGeo.translate(0, 0.5, 0);
    shaftGeo.rotateX(Math.PI / 2);
    const shaftOutGeo = new THREE.CylinderGeometry(0.0056, 0.0056, 1.0, 8);
    shaftOutGeo.translate(0, 0.5, 0);
    shaftOutGeo.rotateX(Math.PI / 2);

    const headGeo = createArrowheadGeometry(0.011, 0.032);
    const headOutGeo = createArrowheadGeometry(0.0138, 0.037);

    const shaftOut = new THREE.Mesh(shaftOutGeo, this.matOutline);
    shaftOut.renderOrder = renderOrder;
    const shaft = new THREE.Mesh(shaftGeo, mat);
    shaft.renderOrder = renderOrder + 1;

    const headOut = new THREE.Mesh(headOutGeo, this.matOutline);
    headOut.renderOrder = renderOrder;
    const head = new THREE.Mesh(headGeo, mat);
    head.renderOrder = renderOrder + 1;

    grp.add(shaftOut, shaft, headOut, head);
    grp.visible = false;
    this.group.add(grp);
    return { grp, shaftOut, shaft, headOut, head };
  }

  _positionVectorArrow(arrow, start, dir, length, mat, scale = 1.0) {
    const headLen = 0.032 * scale;
    const shaftLen = Math.max(0.018, length - headLen * 0.72);
    const lookTgt = this._vTmp.copy(start).add(dir);

    arrow.shaft.material = mat;
    arrow.head.material = mat;

    arrow.shaftOut.position.copy(start);
    arrow.shaftOut.lookAt(lookTgt);
    arrow.shaftOut.scale.set(scale, scale, shaftLen);

    arrow.shaft.position.copy(start);
    arrow.shaft.lookAt(lookTgt);
    arrow.shaft.scale.set(scale, scale, shaftLen);

    const hp = this._vPos.copy(start).addScaledVector(dir, length - headLen * 0.42);
    const hLook = this._vPrev.copy(hp).add(dir);
    arrow.headOut.position.copy(hp);
    arrow.headOut.lookAt(hLook);
    arrow.headOut.scale.setScalar(scale);

    arrow.head.position.copy(hp);
    arrow.head.lookAt(hLook);
    arrow.head.scale.setScalar(scale);

    arrow.grp.visible = true;
    return this._vNext.copy(start).addScaledVector(dir, length);
  }

  // Fast zero-allocation in-place parallel-transport tube updater
  _updateTubeGeometryInPlace(geo, curve, radius) {
    const posAttr = geo.attributes.position;
    const nrmAttr = geo.attributes.normal;
    const pArr = posAttr.array;
    const nArr = nrmAttr.array;

    const pts = curve.getPoints(TUBE_SEGMENTS);
    // Initial orthonormal frame
    this._vTan.subVectors(pts[1], pts[0]).normalize();
    this._vRef.set(Math.abs(this._vTan.y) < 0.9 ? 0 : 1, Math.abs(this._vTan.y) < 0.9 ? 1 : 0, 0);
    this._vNorm.crossVectors(this._vTan, this._vRef).normalize();
    this._vBinorm.crossVectors(this._vTan, this._vNorm).normalize();

    let vi = 0;
    const twoPi = Math.PI * 2;
    for (let i = 0; i <= TUBE_SEGMENTS; i++) {
      const p = pts[i];
      const prev = pts[i > 0 ? i - 1 : 0];
      const next = pts[i < TUBE_SEGMENTS ? i + 1 : TUBE_SEGMENTS];
      this._vTan.subVectors(next, prev).normalize();

      // Parallel transport re-orthogonalization
      const dot = this._vNorm.dot(this._vTan);
      this._vNorm.addScaledVector(this._vTan, -dot);
      if (this._vNorm.lengthSq() < 1e-6) {
        this._vRef.set(Math.abs(this._vTan.y) < 0.9 ? 0 : 1, Math.abs(this._vTan.y) < 0.9 ? 1 : 0, 0);
        this._vNorm.crossVectors(this._vTan, this._vRef);
      }
      this._vNorm.normalize();
      this._vBinorm.crossVectors(this._vTan, this._vNorm).normalize();

      for (let j = 0; j <= TUBE_RADIAL; j++) {
        const ang = (j / TUBE_RADIAL) * twoPi;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const nx = this._vNorm.x * ca + this._vBinorm.x * sa;
        const ny = this._vNorm.y * ca + this._vBinorm.y * sa;
        const nz = this._vNorm.z * ca + this._vBinorm.z * sa;

        pArr[vi] = p.x + nx * radius;
        pArr[vi + 1] = p.y + ny * radius;
        pArr[vi + 2] = p.z + nz * radius;

        nArr[vi] = nx;
        nArr[vi + 1] = ny;
        nArr[vi + 2] = nz;
        vi += 3;
      }
    }

    posAttr.needsUpdate = true;
    nrmAttr.needsUpdate = true;
  }

  _indexVertices() {
    const uv = this.musclesMesh.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const cell = Math.max(0, Math.min(CELLS - 1, Math.floor(uv.getX(i) * CELLS)));
      let arr = this.cellVerts.get(cell);
      if (!arr) {
        arr = [];
        this.cellVerts.set(cell, arr);
      }
      arr.push(i);
    }
  }

  getTemplate(cell) {
    if (this.templates.has(cell)) return this.templates.get(cell);
    const verts = this.cellVerts.get(cell);
    const struct = this.structuresByCell.get(cell);
    if (!verts || verts.length < 18 || !struct) {
      this.templates.set(cell, null);
      return null;
    }

    const posArr = this.musclesMesh.geometry.attributes.position.array;
    const nrmArr = this.musclesMesh.geometry.attributes.normal.array;

    const centroid = new THREE.Vector3();
    for (let i = 0; i < verts.length; i++) {
      const k = verts[i] * 3;
      centroid.x += posArr[k];
      centroid.y += posArr[k + 1];
      centroid.z += posArr[k + 2];
    }
    centroid.divideScalar(verts.length);

    // True anatomical outward radial direction away from the body/limb skeleton centerline
    const sideSign = centroid.x >= 0 ? 1 : -1;
    const base = struct.base;
    const isWrapTorso = WRAP_TORSO_BASES.has(base);
    const profile = STRAND_PROFILE[base] || DEFAULT_PROFILE;

    const outAvg = computeLocalOutward(centroid.x, centroid.y, centroid.z, base, sideSign, new THREE.Vector3());

    let axisT;
    const hint = BASE_PULL_DIR[base];
    const isRight = struct.side === 'right';
    if (hint) {
      const sSign = isRight ? -1 : 1;
      axisT = new THREE.Vector3(hint[0] * sSign, hint[1], hint[2]).normalize();
    } else {
      axisT = computeRestPCA(posArr, verts, centroid, isRight);
    }

    const axisOut = outAvg.clone().addScaledVector(axisT, -outAvg.dot(axisT));
    if (axisOut.lengthSq() < 1e-5) {
      axisOut.set(0, 0, 1).addScaledVector(axisT, -axisT.z);
    }
    axisOut.normalize();
    // Cross product is a pseudovector under X-reflection; negate on right side for true L/R mirror symmetry!
    const axisW = new THREE.Vector3().crossVectors(axisT, axisOut).normalize();
    if (isRight) axisW.negate();

    let tMin = Infinity, tMax = -Infinity;
    let wMin = Infinity, wMax = -Infinity;
    const projT = new Float32Array(verts.length);
    const projW = new Float32Array(verts.length);
    const projO = new Float32Array(verts.length);
    const tmpOut = new THREE.Vector3();

    if (isWrapTorso) {
      // Cylindrical wrap parameterization around torso centerline (0, y, 0.088)
      const sSign = struct.side === 'right' ? -1 : 1;
      let rSum = 0;
      const rArr = new Float32Array(verts.length);
      const thArr = new Float32Array(verts.length);
      for (let i = 0; i < verts.length; i++) {
        const k = verts[i] * 3;
        const sx = posArr[k] * sSign;
        const dz = posArr[k + 2] - 0.088;
        const r = Math.hypot(sx, dz);
        let th = Math.atan2(sx, dz);
        if (th < -0.5) th += Math.PI * 2;
        rArr[i] = r;
        thArr[i] = th;
        rSum += r;
      }
      const avgR = Math.max(0.08, rSum / verts.length);

      for (let i = 0; i < verts.length; i++) {
        const k = verts[i] * 3;
        const y = posArr[k + 1];
        const arcLen = avgR * thArr[i];
        let t, w;
        if (base === 'transversus_abdominis') {
          t = -arcLen; // posterior/lateral origin -> anterior linea alba insertion
          w = y;
        } else if (base === 'external_oblique') {
          t = -0.62 * arcLen - 0.78 * y;
          w = 0.78 * arcLen - 0.62 * y;
        } else if (base === 'internal_oblique') {
          t = -0.62 * arcLen + 0.78 * y;
          w = -0.78 * arcLen - 0.62 * y;
        } else {
          // serratus_anterior: lateral ribs wrapping forward/backward cleanly
          t = 0.86 * arcLen + 0.51 * y;
          w = -0.51 * arcLen + 0.86 * y;
        }
        const o = rArr[i];
        projT[i] = t; projW[i] = w; projO[i] = o;
        if (t < tMin) tMin = t;
        if (t > tMax) tMax = t;
        if (w < wMin) wMin = w;
        if (w > wMax) wMax = w;
      }
    } else {
      for (let i = 0; i < verts.length; i++) {
        const k = verts[i] * 3;
        const x = posArr[k], y = posArr[k + 1], z = posArr[k + 2];
        const dx = x - centroid.x;
        const dy = y - centroid.y;
        const dz = z - centroid.z;
        computeLocalOutward(x, y, z, base, sideSign, tmpOut);
        const t = dx * axisT.x + dy * axisT.y + dz * axisT.z;
        const w = dx * axisW.x + dy * axisW.y + dz * axisW.z;
        const o = dx * tmpOut.x + dy * tmpOut.y + dz * tmpOut.z;
        projT[i] = t; projW[i] = w; projO[i] = o;
        if (t < tMin) tMin = t;
        if (t > tMax) tMax = t;
        if (w < wMin) wMin = w;
        if (w > wMax) wMax = w;
      }
    }

    const spanT = Math.max(0.02, tMax - tMin);
    const spanW = Math.max(0.01, wMax - wMin);

    const pickBestVert = (tTarget, wTarget, tTol, wTol, uFrac) => {
      let bestIdx = verts[0];
      let bestScore = -Infinity;
      for (let i = 0; i < verts.length; i++) {
        const dt = Math.abs(projT[i] - tTarget);
        const dw = Math.abs(projW[i] - wTarget);
        if (dt > tTol || dw > wTol) continue;
        const vi = verts[i];
        const k = vi * 3;
        computeLocalOutward(posArr[k], posArr[k + 1], posArr[k + 2], base, sideSign, tmpOut);
        const nDot = nrmArr[k] * tmpOut.x + nrmArr[k + 1] * tmpOut.y + nrmArr[k + 2] * tmpOut.z;
        // Reject/penalize inward-facing cavity wall vertices so lines stay on outer fascia!
        const normalBonus = nDot > 0.15 ? 0.12 : -0.14;
        const score = projO[i] * 2.1 + normalBonus - (dt / spanT) * 0.28 - (dw / spanW) * 0.32;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = vi;
        }
      }
      if (bestScore === -Infinity) {
        let bestDist = Infinity;
        for (let i = 0; i < verts.length; i++) {
          const d = Math.hypot((projT[i] - tTarget) / spanT, (projW[i] - wTarget) / spanW);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = verts[i];
          }
        }
      }
      const k = bestIdx * 3;
      const bindPos = new THREE.Vector3(posArr[k], posArr[k + 1], posArr[k + 2]);
      computeLocalOutward(bindPos.x, bindPos.y, bindPos.z, base, sideSign, tmpOut);
      const vNorm = new THREE.Vector3(nrmArr[k], nrmArr[k + 1], nrmArr[k + 2]).normalize();
      if (vNorm.dot(tmpOut) < 0) vNorm.negate();
      const liftDir = vNorm.lerp(tmpOut, 0.55).normalize();

      // Skin-tight fascia clearance (5.2mm -> 7.0mm): cleanly clears 2.2mm+1.0mm tube radius!
      const skinLift = 0.0052 + 0.0018 * Math.sin(uFrac * Math.PI);
      return {
        vIdx: bestIdx,
        bindPos,
        bindLifted: bindPos.clone().addScaledVector(liftDir, skinLift),
      };
    };

    const isFan = profile.mode === 'fan';
    const wCenter = (wMin + wMax) * 0.5;
    const buildStrandsForFracs = (fracs) => {
      const built = [];
      for (const wf of fracs) {
        const pts = [];
        for (let s = 0; s < STATION_COUNT; s++) {
          const u = 0.04 + (s / (STATION_COUNT - 1)) * 0.92;
          const tTarget = tMin + u * spanT;
          const taper = isFan ? 0.88 * (1 - u) + 0.16 * u : 0.74 + 0.12 * Math.sin(u * Math.PI);
          const wTarget = wCenter + wf * (spanW * 0.5) * taper;
          pts.push(pickBestVert(tTarget, wTarget, spanT * 0.12, spanW * 0.28, u));
        }
        built.push(pts);
      }
      return built;
    };

    // Always build true symmetric strand sets by count (never slice a prefix of a 3-strand array!)
    const centerStrand = buildStrandsForFracs([0.0])[0];
    const strandsByCount = { 1: [centerStrand] };
    const neededCounts = new Set([profile.solo, profile.group]);
    for (const cnt of neededCounts) {
      if (cnt === 1 || strandsByCount[cnt]) continue;
      if (cnt === 2) {
        strandsByCount[2] = spanW > 0.035 ? buildStrandsForFracs([-0.36, 0.36]) : [centerStrand];
      } else if (cnt >= 3) {
        strandsByCount[cnt] =
          spanW > 0.055
            ? [centerStrand, ...buildStrandsForFracs([-0.56, 0.56])]
            : spanW > 0.035
            ? buildStrandsForFracs([-0.36, 0.36])
            : [centerStrand];
      }
    }

    let restLength = 0;
    for (let i = 1; i < centerStrand.length; i++) {
      restLength += centerStrand[i - 1].bindPos.distanceTo(centerStrand[i].bindPos);
    }

    const template = {
      cell,
      struct,
      profile,
      centerStrand,
      strandsByCount,
      originSample: centerStrand[0],
      insertSample: centerStrand[centerStrand.length - 1],
      restLength: Math.max(restLength, 0.02),
    };
    this.templates.set(cell, template);
    return template;
  }

  _evalLiveSample(sample, outVec, useLifted = true) {
    outVec.copy(useLifted ? sample.bindLifted : sample.bindPos);
    this.musclesMesh.applyBoneTransform(sample.vIdx, outVec);
    outVec.applyMatrix4(this.musclesMesh.matrixWorld);
    return outVec;
  }

  measureCellStrain(cell) {
    const tpl = this.getTemplate(cell);
    if (!tpl) return 0;
    const center = tpl.centerStrand;
    let len = 0;
    const prev = new THREE.Vector3();
    const curr = new THREE.Vector3();
    for (let i = 0; i < center.length; i++) {
      curr.copy(center[i].bindPos);
      this.musclesMesh.applyBoneTransform(center[i].vIdx, curr);
      curr.applyMatrix4(this.musclesMesh.matrixWorld);
      if (i > 0) len += prev.distanceTo(curr);
      prev.copy(curr);
    }
    return (len - tpl.restLength) / tpl.restLength;
  }

  _hideAll() {
    for (let i = 0; i < MAX_STRAND_SLOTS; i++) {
      const slot = this.strandSlots[i];
      slot.active = false;
      slot.casingMesh.visible = false;
      slot.coreMesh.visible = false;
      slot.ghostMesh.visible = false;
    }
    for (let i = 0; i < MAX_DART_SLOTS; i++) {
      this.dartPool[i].grp.visible = false;
    }
    this.originMarker.visible = false;
    this.insertMarker.visible = false;
    this.resistArrow.grp.visible = false;
  }

  update(opts) {
    const {
      visible,
      xrayMode,
      activeCells,
      phaseMode,
      time,
      poseDirty,
      resistanceAnchor,
      resistanceDir,
    } = opts;

    // Always advance shader clock uniforms (cheap!)
    this.matStreamConcentric.uniforms.uTime.value = time;
    this.matStreamEccentric.uniforms.uTime.value = time;
    this.matStreamSecondary.uniforms.uTime.value = time;
    this.matGhostConcentric.uniforms.uTime.value = time;
    this.matGhostEccentric.uniforms.uTime.value = time;
    this.matGhostSecondary.uniforms.uTime.value = time;

    if (!visible || !activeCells || activeCells.length === 0) {
      this._hideAll();
      this.livePins = [];
      this.livePrimaryStrain = 0;
      this._lastSig = '';
      return;
    }

    // Build lightweight signature to detect selection/mode changes
    let sig = `${xrayMode ? 1 : 0}|${phaseMode}|`;
    for (let i = 0; i < activeCells.length; i++) {
      const ac = activeCells[i];
      sig += `${ac.cell}:${ac.role}:${ac.showPins ? 1 : 0}:${ac.solo === false ? 0 : 1}:${ac.segment || ''},`;
    }
    const needRebuild = poseDirty || sig !== this._lastSig;

    if (needRebuild) {
      this._lastSig = sig;
      this._hideAll();
      this.livePins = [];
      this.livePrimaryStrain = 0;
      this.musclesMesh.updateMatrixWorld(true);

      const depthTest = !xrayMode;
      this.matOutline.depthTest = depthTest;
      this.matCasing.depthTest = depthTest;
      this.matStreamConcentric.depthTest = depthTest;
      this.matStreamEccentric.depthTest = depthTest;
      this.matStreamSecondary.depthTest = depthTest;
      this.matDartConcentric.depthTest = depthTest;
      this.matDartEccentric.depthTest = depthTest;
      this.matDartSecondary.depthTest = depthTest;
      this.matOrigin.depthTest = depthTest;
      this.matInsert.depthTest = depthTest;
      this.matResist.depthTest = depthTest;

      const flowDir = phaseMode === 'eccentric' ? 1.0 : -1.0;
      let slotIdx = 0;

      const sliceSegment = (samples, seg) => {
        if (!seg || samples.length < 4) return samples;
        const mid = Math.floor((samples.length - 1) / 2);
        if (seg === 'upper') return samples.slice(mid);
        if (seg === 'lower') return samples.slice(0, mid + 1).reverse();
        return samples;
      };

      for (let a = 0; a < activeCells.length; a++) {
        const item = activeCells[a];
        const tpl = this.getTemplate(item.cell);
        if (!tpl) continue;

        const isPrimary = item.role === 'primary';
        const isEcc = phaseMode === 'eccentric' && isPrimary;
        const isSolo = item.solo !== false;
        const seg = item.segment || null;

        const streamMat = isEcc
          ? this.matStreamEccentric
          : isPrimary
          ? this.matStreamConcentric
          : this.matStreamSecondary;
        const ghostMat = isEcc
          ? this.matGhostEccentric
          : isPrimary
          ? this.matGhostConcentric
          : this.matGhostSecondary;
        const dartMat = isEcc
          ? this.matDartEccentric
          : isPrimary
          ? this.matDartConcentric
          : this.matDartSecondary;

        // Identical strand count, thickness, dart count & scale on BOTH left & right sides!
        const desired = isPrimary ? (isSolo ? tpl.profile.solo : tpl.profile.group) : 1;
        const strandList = tpl.strandsByCount[desired] || tpl.strandsByCount[1];
        const maxS = strandList.length;

        const isMulti = maxS >= 2;
        const radius = isPrimary ? (isMulti ? 0.0020 : 0.0023) : 0.0016;
        const casingRadius = radius + (isMulti ? 0.0010 : 0.0011);
        const dartCount = isPrimary ? (isMulti ? 1 : 2) : 1;
        const dartScale = isPrimary ? (isMulti ? 0.90 : 0.96) : 0.72;

        // Anchor pins & strain telemetry on the true centerline once per pinned muscle!
        if (item.showPins) {
          const cSamples = sliceSegment(tpl.centerStrand, seg);
          const cn = cSamples.length;
          let liveLen = 0;
          let prevBase = null;
          let originPt = null;
          let insertPt = null;
          let midPt = null;
          for (let i = 0; i < cn; i++) {
            const bPt = this._evalLiveSample(cSamples[i], new THREE.Vector3(), false);
            if (prevBase) liveLen += prevBase.distanceTo(bPt);
            prevBase = bPt;
            if (i === 0) originPt = this._evalLiveSample(cSamples[i], new THREE.Vector3(), true);
            else if (i === cn - 1) insertPt = this._evalLiveSample(cSamples[i], new THREE.Vector3(), true);
            else if (i === Math.floor(cn / 2)) midPt = this._evalLiveSample(cSamples[i], new THREE.Vector3(), true);
          }
          if (isPrimary) {
            const fullRef = seg ? Math.max(tpl.restLength * 0.5, 0.02) : tpl.restLength;
            this.livePrimaryStrain = (liveLen - fullRef) / fullRef;
          }
          if (originPt && insertPt && midPt) {
            this.originMarker.position.copy(originPt);
            this.originMarker.visible = true;
            this.insertMarker.position.copy(insertPt);
            this.insertMarker.visible = true;

            const originText =
              seg === 'upper'
                ? '起点 · 脐上固定端'
                : seg === 'lower'
                ? '起点 · 胸廓/脐部稳定端'
                : `起点 · ${item.label || tpl.struct.names.en}`;
            const insertText =
              seg === 'upper'
                ? '止点 · 肋骨/剑突（上腹卷曲）'
                : seg === 'lower'
                ? '止点 · 耻骨（下腹上卷）'
                : '止点 Insertion';

            this.livePins.push({
              worldPos: originPt,
              midWorldPos: midPt,
              cls: 'origin',
              text: originText,
            });
            this.livePins.push({
              worldPos: insertPt,
              midWorldPos: midPt,
              cls: 'insertion',
              text: insertText,
            });
          }
        }

        for (let sIdx = 0; sIdx < maxS; sIdx++) {
          if (slotIdx >= MAX_STRAND_SLOTS) break;
          const samples = sliceSegment(strandList[sIdx], seg);
          const n = samples.length;
          const livePts = new Array(n);
          const liveOutDir = new Array(n);
          for (let i = 0; i < n; i++) {
            const bPt = this._evalLiveSample(samples[i], new THREE.Vector3(), false);
            const lPt = this._evalLiveSample(samples[i], new THREE.Vector3(), true);
            livePts[i] = lPt;
            const outD = lPt.clone().sub(bPt);
            if (outD.lengthSq() > 1e-9) outD.normalize();
            else outD.set(0, 0, 1);
            liveOutDir[i] = outD;
          }

          // Gentle Laplacian smoothing + post-Laplacian outward anti-clip clamp!
          // Smooths lateral jitter while guaranteeing NO station ever sinks into a convex muscle belly.
          const smoothPts = new Array(n);
          for (let i = 0; i < n; i++) {
            if (i === 0 || i === n - 1) {
              smoothPts[i] = livePts[i].clone();
            } else {
              const sm = new THREE.Vector3()
                .addScaledVector(livePts[i - 1], 0.18)
                .addScaledVector(livePts[i], 0.64)
                .addScaledVector(livePts[i + 1], 0.18);
              const inward = this._vTmp.subVectors(sm, livePts[i]).dot(liveOutDir[i]);
              if (inward < 0) sm.addScaledVector(liveOutDir[i], -inward);
              smoothPts[i] = sm;
            }
          }

          const curve = new THREE.CatmullRomCurve3(smoothPts, false, 'centripetal', 0.5);

          const slot = this.strandSlots[slotIdx++];
          slot.active = true;
          slot.curve = curve;
          slot.flowDir = flowDir;
          slot.speed = streamMat.uniforms.uSpeed.value;
          slot.freq = streamMat.uniforms.uFreq.value;
          slot.dartCount = dartCount;
          slot.dartScale = dartScale;
          slot.dartMat = dartMat;
          slot.strandOrder = sIdx;
          slot.isPrimary = isPrimary;

          this._updateTubeGeometryInPlace(slot.casingMesh.geometry, curve, casingRadius);
          this._updateTubeGeometryInPlace(slot.coreMesh.geometry, curve, radius);
          slot.coreMesh.material = streamMat;
          slot.ghostMesh.material = ghostMat;
          slot.casingMesh.visible = true;
          slot.coreMesh.visible = true;
          slot.ghostMesh.visible = !xrayMode;
        }
      }

      // External Gravity / Resistance Vector Arrow in Movement Mode
      if (resistanceAnchor && resistanceDir) {
        const rDir = new THREE.Vector3(resistanceDir[0], resistanceDir[1], resistanceDir[2]).normalize();
        const rLen = 0.28 + 0.02 * Math.sin(time * 4.5);
        const rTip = this._positionVectorArrow(this.resistArrow, resistanceAnchor, rDir, rLen, this.matResist, 1.1);
        const rLabel =
          rDir.y > 0.35
            ? '↑ 钢索拉力阻力'
            : rDir.y < -0.35 && Math.abs(rDir.z) > 0.35
            ? '↙ 45° 滑车斜向阻力'
            : Math.abs(rDir.x) > 0.35
            ? '← 侧向抗旋转阻力'
            : Math.abs(rDir.z) > 0.35
            ? '← 水平拉力阻力'
            : '↓ 重力阻力方向';
        this.livePins.push({
          worldPos: rTip.clone().addScaledVector(rDir, 0.02),
          cls: 'resist',
          text: rLabel,
        });
      }
    } else if (resistanceAnchor && resistanceDir && this.resistArrow.grp.visible) {
      // Gently pulse resistance arrow even when pose didn't change
      const rDir = new THREE.Vector3(resistanceDir[0], resistanceDir[1], resistanceDir[2]).normalize();
      const rLen = 0.28 + 0.02 * Math.sin(time * 4.5);
      this._positionVectorArrow(this.resistArrow, resistanceAnchor, rDir, rLen, this.matResist, 1.1);
    }

    // --- Fast Per-Frame Arrowhead Slide along Cached Curves (< 0.08ms, zero GC!) ---
    let dartIdx = 0;
    for (let i = 0; i < MAX_STRAND_SLOTS; i++) {
      const slot = this.strandSlots[i];
      if (!slot.active || !slot.curve) continue;
      const arrowRate = slot.speed / slot.freq;
      // Sync stagger by strandOrder (NOT pool index i) so left & right mirrored arrowheads stay locked in phase!
      const stagger = (slot.strandOrder * 0.27) / slot.dartCount;

      for (let k = 0; k < slot.dartCount; k++) {
        if (dartIdx >= MAX_DART_SLOTS) break;
        let u = (k / slot.dartCount + stagger + time * arrowRate * slot.flowDir) % 1;
        if (u < 0) u += 1;
        u = 0.14 + u * 0.72;

        const pt = slot.curve.getPointAt(u, this._vPos);
        const tan = slot.curve.getTangentAt(u, this._vTan);
        if (slot.flowDir < 0) tan.negate();

        const d = this.dartPool[dartIdx++];
        d.core.material = slot.dartMat;
        d.grp.position.copy(pt);
        d.grp.lookAt(this._vTmp.copy(pt).add(tan));
        d.grp.scale.setScalar(slot.dartScale);
        d.grp.visible = true;
      }
    }
    for (let i = dartIdx; i < MAX_DART_SLOTS; i++) {
      this.dartPool[i].grp.visible = false;
    }
  }
}
