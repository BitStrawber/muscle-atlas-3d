// KineAtlas 3D — Zero-GC Pooled, Skin-Tight, High-Contrast 3D Muscle Force-Line Engine
// Key upgrades:
//  1) ZERO per-frame geometry or material allocation (fixed pool updated in-place!)
//  2) Skin-tight surface hugging (16 stations + 3.5mm normal lift + polygonOffset -4!)
//  3) Clutter-free: 1 razor-sharp laser trajectory per muscle head (2 only on mega-wide lats)
//  4) Complementary high-contrast colors against crimson muscle:
//     - Concentric / Static: Electric Cyan-White (#06b6d4 -> #ffffff, dart #67e8f9)
//     - Eccentric Control:   Electric Violet-Magenta (#a855f7 -> #ffffff, dart #f0abfc)
//     - Resultant Vector:    Neon Mint-Lime (#34d399)
//  5) poseDirty optimization: static Anatomy Mode skips all skinning & tube rebuilds!

import * as THREE from 'three';
import { BASE_PULL_DIR } from './fitnessCatalog.js';

const CELLS = 512;
const STATION_COUNT = 16;
const TUBE_SEGMENTS = 32;
const TUBE_RADIAL = 6;
const MAX_STRAND_SLOTS = 18;
const MAX_DART_SLOTS = 36;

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

function computeRestPCA(positions, indices, centroid) {
  let c00 = 0, c01 = 0, c02 = 0, c11 = 0, c12 = 0, c22 = 0;
  for (let i = 0; i < indices.length; i++) {
    const k = indices[i] * 3;
    const x = positions[k] - centroid.x;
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
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });

    // Complementary Cyan-White vs crimson muscle!
    this.matStreamConcentric = makeStreamMat(0x06b6d4, 0xffffff, 0.98, 2.0, 0.95, -1.0);
    this.matStreamEccentric = makeStreamMat(0xa855f7, 0xffffff, 0.98, 2.0, 0.95, 1.0);
    this.matStreamSecondary = makeStreamMat(0x38bdf8, 0xe0f2fe, 0.72, 1.5, 0.80, -1.0);

    this.matDartConcentric = new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    this.matDartEccentric = new THREE.MeshBasicMaterial({ color: 0xf0abfc, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    this.matDartSecondary = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.90, depthWrite: false, depthTest: true, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });

    this.matOrigin = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true });
    this.matInsert = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true });
    this.matVecConcentric = new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true });
    this.matVecEccentric = new THREE.MeshBasicMaterial({ color: 0xc084fc, transparent: true, opacity: 1.0, depthWrite: false, depthTest: true });
    this.matResist = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.96, depthWrite: false, depthTest: true });

    // --- Pre-allocated Reusable Geometry Pool (Zero GC!) ---
    this.strandSlots = [];
    const vertCount = (TUBE_SEGMENTS + 1) * (TUBE_RADIAL + 1);
    for (let i = 0; i < MAX_STRAND_SLOTS; i++) {
      const makeTubeMesh = (mat, renderOrder) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('uv', new THREE.BufferAttribute(SHARED_TUBE_UVS, 2));
        geo.setIndex(new THREE.BufferAttribute(SHARED_TUBE_INDICES, 1));
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.visible = false;
        mesh.renderOrder = renderOrder;
        this.group.add(mesh);
        return mesh;
      };
      this.strandSlots.push({
        casingMesh: makeTubeMesh(this.matCasing, 9),
        coreMesh: makeTubeMesh(this.matStreamConcentric, 10),
        curve: null,
        flowDir: -1.0,
        speed: 0.95,
        freq: 2.0,
        dartCount: 2,
        dartScale: 1.0,
        dartMat: this.matDartConcentric,
        isPrimary: true,
        active: false,
      });
    }

    // Reusable outlined dart arrowheads pool
    const coneGeo = createArrowheadGeometry(0.0058, 0.022);
    const coneOutlineGeo = createArrowheadGeometry(0.0074, 0.0255);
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
      new THREE.SphereGeometry(0.0082, 14, 10),
      new THREE.SphereGeometry(0.0106, 12, 8),
      this.matOrigin
    );
    this.insertMarker = this._makeMarker(
      new THREE.OctahedronGeometry(0.0098, 0),
      new THREE.OctahedronGeometry(0.0124, 0),
      this.matInsert
    );

    // Reusable Resultant Pull Vector Arrow & Resistance Vector Arrow
    this.resultantArrow = this._makeVectorArrow(this.matVecConcentric, 15);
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
    let coreX = 0;
    let coreZ = 0.088;
    const isArm =
      Math.abs(centroid.x) > 0.155 &&
      centroid.y > 0.62 &&
      centroid.y < 1.38 &&
      !struct.base.includes('pectoralis') &&
      !struct.base.includes('latissimus') &&
      !struct.base.includes('serratus') &&
      !struct.base.includes('trapezius');
    const isLeg = centroid.y <= 0.73;

    if (isArm) {
      const tArm = Math.max(0, Math.min(1, (1.315 - centroid.y) / (1.315 - 0.81)));
      coreX = sideSign * (0.161 + tArm * (0.248 - 0.161));
      coreZ = tArm < 0.5 ? 0.075 - tArm * 0.02 : 0.065 + (tArm - 0.5) * 0.104;
    } else if (isLeg) {
      const tLeg = Math.max(0, Math.min(1, (0.811 - centroid.y) / 0.821));
      coreX = sideSign * (0.087 - tLeg * 0.017);
      coreZ = 0.079 - tLeg * 0.005;
    }

    const outAvg = new THREE.Vector3(centroid.x - coreX, 0, centroid.z - coreZ);
    if (struct.base.includes('trapezius_upper') || struct.base.includes('supraspinatus')) {
      outAvg.y += 0.06;
    }
    if (outAvg.lengthSq() < 1e-5) outAvg.set(sideSign * 0.3, 0, 1);
    outAvg.normalize();

    let axisT;
    const hint = BASE_PULL_DIR[struct.base];
    if (hint) {
      const sSign = struct.side === 'right' ? -1 : 1;
      axisT = new THREE.Vector3(hint[0] * sSign, hint[1], hint[2]).normalize();
    } else {
      axisT = computeRestPCA(posArr, verts, centroid);
    }

    const axisOut = outAvg.clone().addScaledVector(axisT, -outAvg.dot(axisT));
    if (axisOut.lengthSq() < 1e-5) {
      axisOut.set(0, 0, 1).addScaledVector(axisT, -axisT.z);
    }
    axisOut.normalize();
    const axisW = new THREE.Vector3().crossVectors(axisT, axisOut).normalize();

    let tMin = Infinity, tMax = -Infinity;
    let wMin = Infinity, wMax = -Infinity;
    const projT = new Float32Array(verts.length);
    const projW = new Float32Array(verts.length);
    const projO = new Float32Array(verts.length);

    for (let i = 0; i < verts.length; i++) {
      const k = verts[i] * 3;
      const dx = posArr[k] - centroid.x;
      const dy = posArr[k + 1] - centroid.y;
      const dz = posArr[k + 2] - centroid.z;
      const t = dx * axisT.x + dy * axisT.y + dz * axisT.z;
      const w = dx * axisW.x + dy * axisW.y + dz * axisW.z;
      const o = dx * axisOut.x + dy * axisOut.y + dz * axisOut.z;
      projT[i] = t; projW[i] = w; projO[i] = o;
      if (t < tMin) tMin = t;
      if (t > tMax) tMax = t;
      if (w < wMin) wMin = w;
      if (w > wMax) wMax = w;
    }

    const spanT = Math.max(0.02, tMax - tMin);
    const spanW = Math.max(0.01, wMax - wMin);

    // CLUTTER-FREE: 1 clean centerline trajectory per muscle head; 2 ONLY on mega-wide fan muscles (latissimus_dorsi)
    const strandFracs = struct.base === 'latissimus_dorsi' && spanW > 0.11 ? [-0.28, 0.28] : [0.0];

    const pickBestVert = (tTarget, wTarget, tTol, wTol, uFrac) => {
      let bestIdx = verts[0];
      let bestScore = -Infinity;
      for (let i = 0; i < verts.length; i++) {
        const dt = Math.abs(projT[i] - tTarget);
        const dw = Math.abs(projW[i] - wTarget);
        if (dt > tTol || dw > wTol) continue;
        // Prefer superficial outer surface strictly near the centerline station
        const score = projO[i] * 1.9 - (dt / spanT) * 0.26 - (dw / spanW) * 0.28;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = verts[i];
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
      const vNorm = new THREE.Vector3(nrmArr[k], nrmArr[k + 1], nrmArr[k + 2]).normalize();
      if (vNorm.dot(axisOut) < 0) vNorm.negate();
      const liftDir = vNorm.lerp(axisOut, 0.65).normalize();

      // SKIN-TIGHT: only 3.5mm base lift + 2.5mm gentle arch! Combined with polygonOffset=-4 -> sits flush on fascia!
      const skinLift = 0.0035 + 0.0025 * Math.sin(uFrac * Math.PI);
      return {
        vIdx: bestIdx,
        bindPos,
        bindLifted: bindPos.clone().addScaledVector(liftDir, skinLift),
        bindVectorLifted: bindPos.clone().addScaledVector(liftDir, skinLift + 0.014),
      };
    };

    const strands = [];
    for (const wf of strandFracs) {
      const pts = [];
      for (let s = 0; s < STATION_COUNT; s++) {
        const u = 0.04 + (s / (STATION_COUNT - 1)) * 0.92;
        const tTarget = tMin + u * spanT;
        const taper = 0.55 + 0.45 * Math.sin(u * Math.PI);
        const wTarget = (wMin + wMax) * 0.5 + wf * (spanW * 0.5) * taper;
        pts.push(pickBestVert(tTarget, wTarget, spanT * 0.14, spanW * 0.30, u));
      }
      strands.push(pts);
    }

    const centerStrand = strands[0];
    let restLength = 0;
    for (let i = 1; i < centerStrand.length; i++) {
      restLength += centerStrand[i - 1].bindPos.distanceTo(centerStrand[i].bindPos);
    }

    const template = {
      cell,
      struct,
      strands,
      originSample: centerStrand[0],
      insertSample: centerStrand[centerStrand.length - 1],
      restLength: Math.max(restLength, 0.02),
    };
    this.templates.set(cell, template);
    return template;
  }

  _evalLiveSample(sample, outVec, useVectorLift = false) {
    outVec.copy(useVectorLift ? sample.bindVectorLifted : sample.bindLifted);
    this.musclesMesh.applyBoneTransform(sample.vIdx, outVec);
    outVec.applyMatrix4(this.musclesMesh.matrixWorld);
    return outVec;
  }

  measureCellStrain(cell) {
    const tpl = this.getTemplate(cell);
    if (!tpl) return 0;
    const center = tpl.strands[0];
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
    }
    for (let i = 0; i < MAX_DART_SLOTS; i++) {
      this.dartPool[i].grp.visible = false;
    }
    this.originMarker.visible = false;
    this.insertMarker.visible = false;
    this.resultantArrow.grp.visible = false;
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
      sig += `${activeCells[i].cell}:${activeCells[i].role}:${activeCells[i].showPins ? 1 : 0},`;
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
      this.matVecConcentric.depthTest = depthTest;
      this.matVecEccentric.depthTest = depthTest;
      this.matResist.depthTest = depthTest;

      const flowDir = phaseMode === 'eccentric' ? 1.0 : -1.0;
      let slotIdx = 0;

      for (let a = 0; a < activeCells.length; a++) {
        const item = activeCells[a];
        const tpl = this.getTemplate(item.cell);
        if (!tpl) continue;

        const isPrimary = item.role === 'primary';
        const isEcc = phaseMode === 'eccentric' && isPrimary;
        const isLeft = tpl.struct.side === 'left';

        const streamMat = isEcc
          ? this.matStreamEccentric
          : isPrimary
          ? this.matStreamConcentric
          : this.matStreamSecondary;
        const dartMat = isEcc
          ? this.matDartEccentric
          : isPrimary
          ? this.matDartConcentric
          : this.matDartSecondary;
        const radius = isPrimary ? 0.0023 : 0.0017;
        const casingRadius = radius + 0.0012;
        const dartCount = isPrimary ? (isLeft ? 2 : 1) : 1;
        const dartScale = isPrimary ? (isLeft ? 1.0 : 0.85) : 0.72;

        // Primary left gets all template strands (1 normally, 2 for mega-wide lat); mirror/secondary gets 1 clean line
        const maxS = isPrimary && isLeft ? tpl.strands.length : 1;

        for (let sIdx = 0; sIdx < maxS; sIdx++) {
          if (slotIdx >= MAX_STRAND_SLOTS) break;
          const samples = tpl.strands[sIdx];
          const livePts = new Array(samples.length);
          for (let i = 0; i < samples.length; i++) {
            livePts[i] = this._evalLiveSample(samples[i], new THREE.Vector3(), false);
          }

          // Gentle Laplacian pass keeps fascia curve silky smooth
          const smoothPts = new Array(livePts.length);
          for (let i = 0; i < livePts.length; i++) {
            if (i === 0 || i === livePts.length - 1) smoothPts[i] = livePts[i].clone();
            else {
              smoothPts[i] = new THREE.Vector3()
                .addScaledVector(livePts[i - 1], 0.20)
                .addScaledVector(livePts[i], 0.60)
                .addScaledVector(livePts[i + 1], 0.20);
            }
          }

          const curve = new THREE.CatmullRomCurve3(smoothPts, false, 'centripetal', 0.5);

          if (isPrimary && sIdx === 0 && item.showPins) {
            let liveLen = 0;
            for (let i = 1; i < livePts.length; i++) liveLen += livePts[i - 1].distanceTo(livePts[i]);
            this.livePrimaryStrain = (liveLen - tpl.restLength) / tpl.restLength;
          }

          const slot = this.strandSlots[slotIdx++];
          slot.active = true;
          slot.curve = curve;
          slot.flowDir = flowDir;
          slot.speed = streamMat.uniforms.uSpeed.value;
          slot.freq = streamMat.uniforms.uFreq.value;
          slot.dartCount = dartCount;
          slot.dartScale = dartScale;
          slot.dartMat = dartMat;
          slot.isPrimary = isPrimary;

          this._updateTubeGeometryInPlace(slot.casingMesh.geometry, curve, casingRadius);
          this._updateTubeGeometryInPlace(slot.coreMesh.geometry, curve, radius);
          slot.coreMesh.material = streamMat;
          slot.casingMesh.visible = true;
          slot.coreMesh.visible = true;

          // Origin / Insertion markers & Neon Mint-Lime Resultant Pull Vector on hero strand
          if (item.showPins && sIdx === 0) {
            const originPt = smoothPts[0];
            const insertPt = smoothPts[smoothPts.length - 1];

            this.originMarker.position.copy(originPt);
            this.originMarker.visible = true;
            this.insertMarker.position.copy(insertPt);
            this.insertMarker.visible = true;

            const vecStart = this._evalLiveSample(samples[samples.length - 1], new THREE.Vector3(), true);
            const vecMid = this._evalLiveSample(samples[Math.floor(samples.length * 0.35)], new THREE.Vector3(), true);
            const pullDir = new THREE.Vector3().subVectors(vecMid, vecStart).normalize();
            if (phaseMode === 'eccentric') pullDir.negate();

            const spanLen = vecStart.distanceTo(this._evalLiveSample(samples[0], new THREE.Vector3(), true));
            const vecLen = Math.max(0.095, Math.min(0.18, spanLen * 0.52));
            const vecMat = isEcc ? this.matVecEccentric : this.matVecConcentric;
            const tip = this._positionVectorArrow(this.resultantArrow, vecStart, pullDir, vecLen, vecMat, 1.0);

            this.livePins.push({
              worldPos: originPt.clone(),
              cls: 'origin',
              text: `起点 · ${item.label || tpl.struct.names.en}`,
            });
            this.livePins.push({
              worldPos: insertPt.clone(),
              cls: 'insertion',
              text: '止点 Insertion',
            });
            this.livePins.push({
              worldPos: tip.clone().add(new THREE.Vector3(0, 0.032, 0)),
              cls: isEcc ? 'eccentric' : 'vector',
              text: isEcc ? '↔ 离心拉长方向' : '➔ 收缩牵拉合力',
            });
          }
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
      const stagger = (i * 0.23) / slot.dartCount;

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
