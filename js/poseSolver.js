// KineAtlas 3D — Anatomical 118-Bone PoseSolver with Exact 2-Bone Arm IK, Fist Grip & Aligned 3D Gym Props
// Drives the real BodyParts3D SkinnedMesh using exact clinical DOF axes from human-muscle-rig.json,
// ensuring straight/J-curve barbell & cable trajectories, proper pronated/neutral/supinated fist grips,
// smooth ease-bone twist distribution, scapulohumeral rhythm, and grounded feet.

import * as THREE from 'three';

const DEG2RAD = Math.PI / 180;
const IDENTITY_Q = new THREE.Quaternion();
const X_AXIS = new THREE.Vector3(1, 0, 0);

const EASE_MAP = [
  { main: 'upper_arm_l', eases: [{ name: 'upper_arm_ease1_l', w: 0.34 }, { name: 'upper_arm_ease2_l', w: 0.67 }] },
  { main: 'upper_arm_r', eases: [{ name: 'upper_arm_ease1_r', w: 0.34 }, { name: 'upper_arm_ease2_r', w: 0.67 }] },
  { main: 'forearm_l', eases: [{ name: 'forearm_ease1_l', w: 0.5 }] },
  { main: 'forearm_r', eases: [{ name: 'forearm_ease1_r', w: 0.5 }] },
  { main: 'radius_l', eases: [{ name: 'radius_ease1_l', w: 0.34 }, { name: 'radius_ease2_l', w: 0.67 }] },
  { main: 'radius_r', eases: [{ name: 'radius_ease1_r', w: 0.34 }, { name: 'radius_ease2_r', w: 0.67 }] },
  { main: 'thigh_l', eases: [{ name: 'thigh_ease1_l', w: 0.34 }, { name: 'thigh_ease2_l', w: 0.67 }] },
  { main: 'thigh_r', eases: [{ name: 'thigh_ease1_r', w: 0.34 }, { name: 'thigh_ease2_r', w: 0.67 }] },
  { main: 'shin_l', eases: [{ name: 'shin_ease1_l', w: 0.5 }] },
  { main: 'shin_r', eases: [{ name: 'shin_ease1_r', w: 0.5 }] },
];

const DOF_ORDER = [
  'side_bend', 'horizontal', 'flexion', 'abduction', 'dorsiflexion',
  'inversion', 'upward', 'elevation', 'protraction', 'lift', 'turn',
  'level', 'rotation', 'supination',
];

const SPINE_WEIGHTS = [0.16, 0.22, 0.24, 0.22, 0.16];

const GRIP_PRESETS = {
  pronated: -155,
  semi_pronated: -125,
  neutral: -85,
  supinated: 0,
};

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function makeRightHandedBasis(xVec, yHintVec, outMat) {
  const x = xVec.clone().normalize();
  const y = yHintVec.clone().addScaledVector(x, -yHintVec.dot(x));
  if (y.lengthSq() < 1e-8) {
    y.set(Math.abs(x.y) < 0.9 ? 0 : 1, Math.abs(x.y) < 0.9 ? 1 : 0, 0);
    y.addScaledVector(x, -y.dot(x));
  }
  y.normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  outMat.makeBasis(x, y, z);
  return outMat;
}

export class PoseSolver {
  constructor(rigRoot, meta) {
    this.rigRoot = rigRoot;
    this.meta = meta;
    this.bones = new Map();
    this.restQuats = new Map();
    this.restPos = new Map();
    this.jointDofs = new Map();

    for (const j of meta.joints) {
      this.jointDofs.set(j.name, j.dof || {});
    }

    rigRoot.traverse((obj) => {
      if (obj.isBone || this.jointDofs.has(obj.name)) {
        this.bones.set(obj.name, obj);
        this.restQuats.set(obj.name, obj.quaternion.clone());
        this.restPos.set(obj.name, obj.position.clone());
      }
    });

    // Scratch math objects
    this._qTmp = new THREE.Quaternion();
    this._qDelta = new THREE.Quaternion();
    this._qParent = new THREE.Quaternion();
    this._axis = new THREE.Vector3();
    this._vA = new THREE.Vector3();
    this._vB = new THREE.Vector3();
    this._vC = new THREE.Vector3();
    this._vD = new THREE.Vector3();
    this._vE = new THREE.Vector3();
    this._vShoulderMid = new THREE.Vector3();
    this._vQuery = new THREE.Vector3();
    this._mWant = new THREE.Matrix4();
    this._mDelta = new THREE.Matrix4();

    // Cache bind-pose world arm geometry for exact 2-bone analytical IK on both sides
    this.resetToRest();
    this.armIKCache = {};
    for (const side of ['l', 'r']) {
      const ua = this.bones.get(`upper_arm_${side}`);
      const fa = this.bones.get(`forearm_${side}`);
      const m1 = this.bones.get(`middle_01_${side}`) || this.bones.get(`hand_${side}`);
      if (!ua || !fa || !m1) continue;

      const pS = ua.getWorldPosition(new THREE.Vector3());
      const pE = fa.getWorldPosition(new THREE.Vector3());
      const pT = m1.getWorldPosition(new THREE.Vector3());
      const L1 = pS.distanceTo(pE);
      const L2 = pE.distanceTo(pT);
      const uRest = new THREE.Vector3().subVectors(pE, pS).normalize();
      const fRest = new THREE.Vector3().subVectors(pT, pE).normalize();

      const hSpec = this.jointDofs.get(`forearm_${side}`)?.flexion || [-1, 0, 0];
      const hRest = new THREE.Vector3(hSpec[0], hSpec[1], hSpec[2]).normalize();
      const restBasisMat = makeRightHandedBasis(uRest, hRest, new THREE.Matrix4());
      const restBasisInv = restBasisMat.clone().invert();
      const bindWorldQuatUA = ua.getWorldQuaternion(new THREE.Quaternion());

      this.armIKCache[side] = { L1, L2, uRest, fRest, hRest, restBasisInv, bindWorldQuatUA };
    }
  }

  resetToRest() {
    for (const [name, bone] of this.bones.entries()) {
      bone.quaternion.copy(this.restQuats.get(name));
      bone.position.copy(this.restPos.get(name));
    }
    this.rigRoot.position.set(0, 0.074, 0);
    this.rigRoot.updateMatrixWorld(true);
  }

  _applyJointDof(jointName, dofAngles) {
    const bone = this.bones.get(jointName);
    const dofSpec = this.jointDofs.get(jointName);
    if (!bone || !dofSpec) return;

    const restQ = this.restQuats.get(jointName);
    this._qDelta.identity();

    for (let i = 0; i < DOF_ORDER.length; i++) {
      const key = DOF_ORDER[i];
      const deg = dofAngles[key];
      if (!deg) continue;
      const ax = dofSpec[key];
      if (!ax) continue;
      this._axis.set(ax[0], ax[1], ax[2]).normalize();
      this._qTmp.setFromAxisAngle(this._axis, deg * DEG2RAD);
      this._qDelta.multiply(this._qTmp);
    }

    bone.quaternion.copy(restQ).multiply(this._qDelta);
  }

  // Curl all 5 fingers naturally around bars, dumbbells, and cable handles
  applyFistGrip(side, strength = 1.0) {
    const s = clamp(strength, 0, 1.2);
    if (s < 0.02) return;
    for (const f of ['index', 'middle', 'ring', 'little']) {
      this._applyJointDof(`${f}_01_${side}`, { flexion: 76 * s });
      this._applyJointDof(`${f}_02_${side}`, { flexion: 88 * s });
      this._applyJointDof(`${f}_03_${side}`, { flexion: 62 * s });
    }
    this._applyJointDof(`thumb_01_${side}`, { abduction: 32 * s, flexion: 42 * s });
    this._applyJointDof(`thumb_02_${side}`, { flexion: 42 * s });
    this._applyJointDof(`thumb_03_${side}`, { flexion: 46 * s });
  }

  _distributeEaseBones() {
    for (let i = 0; i < EASE_MAP.length; i++) {
      const entry = EASE_MAP[i];
      const mainBone = this.bones.get(entry.main);
      if (!mainBone) continue;
      const restMain = this.restQuats.get(entry.main);
      this._qDelta.copy(restMain).invert().multiply(mainBone.quaternion);
      for (let j = 0; j < entry.eases.length; j++) {
        const ez = entry.eases[j];
        const ezBone = this.bones.get(ez.name);
        if (!ezBone) continue;
        this._qTmp.copy(IDENTITY_Q).slerp(this._qDelta, ez.w);
        ezBone.quaternion.copy(this.restQuats.get(ez.name)).multiply(this._qTmp);
      }
    }
  }

  // Exact 2-Bone Analytical Arm IK solving shoulder + elbow + wrist + fist cleanly in world space!
  solveArmIK(side, targetWorld, poleDirWorld, gripCfg = {}) {
    const cache = this.armIKCache[side];
    if (!cache) return;
    const ua = this.bones.get(`upper_arm_${side}`);
    const fa = this.bones.get(`forearm_${side}`);
    const m1 = this.bones.get(`middle_01_${side}`) || this.bones.get(`hand_${side}`);
    if (!ua || !fa || !m1) return;

    this.rigRoot.updateMatrixWorld(true);
    const S = ua.getWorldPosition(this._vA);
    ua.parent.getWorldQuaternion(this._qParent);

    const { L1, L2, restBasisInv, bindWorldQuatUA } = cache;
    const diff = this._vB.subVectors(targetWorld, S);
    const rawDist = diff.length();
    const minD = Math.abs(L1 - L2) + 0.03;
    const maxD = L1 + L2 - 0.008;
    const d = clamp(rawDist, minD, maxD);
    const dirST = rawDist > 1e-5 ? diff.divideScalar(rawDist) : new THREE.Vector3(0, -1, 0);

    // Law of cosines for shoulder angle beta
    const cosBeta = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
    const sinBeta = Math.sqrt(Math.max(0, 1 - cosBeta * cosBeta));

    const bendDir = this._vC.copy(poleDirWorld).addScaledVector(dirST, -poleDirWorld.dot(dirST));
    if (bendDir.lengthSq() < 1e-6) {
      bendDir.set(side === 'l' ? 1 : -1, 0, -0.5);
      bendDir.addScaledVector(dirST, -bendDir.dot(dirST));
    }
    bendDir.normalize();

    // Solved elbow world position E and clamped target T
    const clampedT = this._vD.copy(S).addScaledVector(dirST, d);
    const E = this._vE.copy(S).addScaledVector(dirST, L1 * cosBeta).addScaledVector(bendDir, L1 * sinBeta);

    const uWant = new THREE.Vector3().subVectors(E, S).normalize();
    const fWant = new THREE.Vector3().subVectors(clampedT, E).normalize();

    // Anatomical elbow hinge axis: cross(uWant, fWant) aligns with forearm.dof.flexion (~ -X on both sides!)
    const hWant = new THREE.Vector3().crossVectors(uWant, fWant);
    if (hWant.lengthSq() < 1e-5) {
      hWant.crossVectors(uWant, bendDir.clone().negate());
    }
    hWant.normalize();

    makeRightHandedBasis(uWant, hWant, this._mWant);
    this._mDelta.multiplyMatrices(this._mWant, restBasisInv);
    this._qDelta.setFromRotationMatrix(this._mDelta);

    // Apply exact world-space rotation to upper_arm relative to its live scapula parent
    this._qTmp.copy(this._qDelta).multiply(bindWorldQuatUA);
    ua.quaternion.copy(this._qParent).invert().multiply(this._qTmp);

    // Reset forearm to rest so we measure exact signed elbow flexion angle
    fa.quaternion.copy(this.restQuats.get(`forearm_${side}`));
    this.rigRoot.updateMatrixWorld(true);

    const pE_live = fa.getWorldPosition(this._vA);
    const pM_live = m1.getWorldPosition(this._vB);
    const fCurr = new THREE.Vector3().subVectors(pM_live, pE_live).normalize();
    const hSpec = this.jointDofs.get(`forearm_${side}`).flexion;
    const hLocal = new THREE.Vector3(hSpec[0], hSpec[1], hSpec[2]).normalize();
    const faWorldQ = fa.getWorldQuaternion(this._qTmp);
    const hWorld = hLocal.clone().applyQuaternion(faWorldQ).normalize();

    const crossF = new THREE.Vector3().crossVectors(fCurr, fWant);
    const elbowRad = Math.atan2(crossF.dot(hWorld), clamp(fCurr.dot(fWant), -1, 1));
    const elbowDeg = clamp(elbowRad / DEG2RAD, 0, 146);
    this._applyJointDof(`forearm_${side}`, { flexion: elbowDeg });

    // Apply exact grip supination/pronation via radius bone (supports per-side overrides!)
    const sideGrip = gripCfg[`grip_${side}`] ?? gripCfg.grip;
    const sideSup = gripCfg[`supinationDeg_${side}`] ?? gripCfg.supinationDeg;
    const sideWrist = gripCfg[`wristFlexDeg_${side}`] ?? gripCfg.wristFlexDeg;
    const sideFist = gripCfg[`fist_${side}`] ?? gripCfg.fist ?? 1.0;

    let supDeg = 0;
    if (typeof sideSup === 'number') supDeg = sideSup;
    else if (typeof sideGrip === 'string' && GRIP_PRESETS[sideGrip] !== undefined) {
      supDeg = GRIP_PRESETS[sideGrip];
    }
    this._applyJointDof(`radius_${side}`, { supination: supDeg });

    // Optional wrist flexion/extension & natural closed fist grip
    if (sideWrist) {
      this._applyJointDof(`hand_${side}`, { flexion: sideWrist });
    }
    this.applyFistGrip(side, sideFist);
  }

  // Blend two anatomical pose definitions smoothly (t ∈ [0, 1]) + optional exact 2-bone arm IK trajectory!
  applyBlendedPose(poseA, poseB, t, ikSpec = null) {
    // 1. Reset all bones to neutral rest pose
    for (const [name, bone] of this.bones.entries()) {
      bone.quaternion.copy(this.restQuats.get(name));
      bone.position.copy(this.restPos.get(name));
    }

    // 2. Collect merged DOF angles between poseA and poseB
    const resolved = {};
    const mergeSide = (pose, weight) => {
      if (!pose || weight === 0) return;
      if (pose.bilateral) {
        for (const [base, dofs] of Object.entries(pose.bilateral)) {
          for (const suf of ['_l', '_r']) {
            const jn = base + suf;
            let dst = resolved[jn];
            if (!dst) resolved[jn] = dst = {};
            for (const [k, v] of Object.entries(dofs)) {
              dst[k] = (dst[k] || 0) + v * weight;
            }
          }
        }
      }
      if (pose.spine) {
        for (let i = 0; i < 5; i++) {
          const jn = `spine_0${i + 1}`;
          let dst = resolved[jn];
          if (!dst) resolved[jn] = dst = {};
          const w = SPINE_WEIGHTS[i] * weight;
          for (const [k, v] of Object.entries(pose.spine)) {
            dst[k] = (dst[k] || 0) + v * w;
          }
        }
      }
      if (pose.joints) {
        for (const [jn, dofs] of Object.entries(pose.joints)) {
          let dst = resolved[jn];
          if (!dst) resolved[jn] = dst = {};
          for (const [k, v] of Object.entries(dofs)) {
            dst[k] = (dst[k] || 0) + v * weight;
          }
        }
      }
    };

    mergeSide(poseA, 1 - t);
    mergeSide(poseB, t);

    // 3. Automatic scapulohumeral rhythm for non-IK arm elevation
    if (!ikSpec) {
      for (const suf of ['_l', '_r']) {
        const ua = resolved['upper_arm' + suf];
        if (ua) {
          const elev = Math.max(ua.abduction || 0, ua.flexion || 0);
          if (elev > 30) {
            const rhythm = Math.min(44, (elev - 30) * 0.30);
            const scName = 'scapula' + suf;
            if (!resolved[scName]) resolved[scName] = {};
            resolved[scName].upward = (resolved[scName].upward || 0) + rhythm * 0.65;
            const glName = 'girdle' + suf;
            if (!resolved[glName]) resolved[glName] = {};
            resolved[glName].lift = (resolved[glName].lift || 0) + rhythm * 0.35;
          }
        }
      }
    }

    // 4. Apply resolved torso/scapula/leg/arm rotations
    for (const [jn, dofs] of Object.entries(resolved)) {
      this._applyJointDof(jn, dofs);
    }

    // 5. Optional automatic fist grip for non-IK exercises (bicep_curl, lateral_raise, tricep_pushdown)
    const fistStrength = (poseA?.fist ?? 0) * (1 - t) + (poseB?.fist ?? poseA?.fist ?? 0) * t;
    if (!ikSpec && fistStrength > 0.02) {
      this.applyFistGrip('l', fistStrength);
      this.applyFistGrip('r', fistStrength);
    }

    // 6. Position root smoothly
    const offA = poseA?.rootOffset || [0, 0.074, 0];
    const offB = poseB?.rootOffset || offA;
    this.rigRoot.position.set(
      offA[0] + (offB[0] - offA[0]) * t,
      offA[1] + (offB[1] - offA[1]) * t,
      offA[2] + (offB[2] - offA[2]) * t
    );
    this.rigRoot.updateMatrixWorld(true);

    // 7. Auto-ground feet flush onto studio floor y = 0 (supports unilateral & elevated block!)
    const grounded = poseA?.grounded ?? poseB?.grounded ?? true;
    if (grounded) {
      const groundSide = poseA?.groundSide ?? poseB?.groundSide ?? 'both';
      const soleOffsets =
        groundSide === 'l'
          ? [['foot_l', 0.064], ['toes_l', 0.013]]
          : groundSide === 'r'
          ? [['foot_r', 0.064], ['toes_r', 0.013]]
          : groundSide === 'toes_elevated'
          ? [['toes_l', 0.093], ['toes_r', 0.093]]
          : [
              ['foot_l', 0.064], ['foot_r', 0.064],
              ['toes_l', 0.013], ['toes_r', 0.013],
            ];
      let clearance = Infinity;
      for (const [bName, restSoleY] of soleOffsets) {
        const b = this.bones.get(bName);
        if (!b) continue;
        b.getWorldPosition(this._vA);
        const c = this._vA.y - restSoleY;
        if (c < clearance) clearance = c;
      }
      if (clearance < Infinity) {
        this.rigRoot.position.y -= clearance;
        this.rigRoot.updateMatrixWorld(true);
      }
    }

    const pinFootZ = poseA?.pinFootZ ?? poseB?.pinFootZ ?? null;
    if (pinFootZ !== null) {
      const pinBone = poseA?.pinBone ?? poseB?.pinBone ?? 'both';
      if (pinBone === 'l' || pinBone === 'r') {
        const f = this.bones.get(`foot_${pinBone}`);
        if (f) {
          f.getWorldPosition(this._vA);
          this.rigRoot.position.z -= (this._vA.z - pinFootZ);
          this.rigRoot.updateMatrixWorld(true);
        }
      } else {
        const fL = this.bones.get('foot_l');
        const fR = this.bones.get('foot_r');
        if (fL && fR) {
          fL.getWorldPosition(this._vA);
          fR.getWorldPosition(this._vB);
          const avgZ = (this._vA.z + this._vB.z) * 0.5;
          this.rigRoot.position.z -= (avgZ - pinFootZ);
          this.rigRoot.updateMatrixWorld(true);
        }
      }
    }

    // 8. Run Exact 2-Bone Analytical Arm IK (and optional analytical lower-limb overrides) if provided!
    if (ikSpec) {
      const sL = this.getBoneWorldPos('upper_arm_l', this._vA);
      const sR = this.getBoneWorldPos('upper_arm_r', this._vB);
      this._vShoulderMid.copy(sL).add(sR).multiplyScalar(0.5);

      const solved = ikSpec(t, this._vShoulderMid, this);
      if (solved && solved.bilateral) {
        for (const [base, dofs] of Object.entries(solved.bilateral)) {
          this._applyJointDof(`${base}_l`, dofs);
          this._applyJointDof(`${base}_r`, dofs);
        }
        this.rigRoot.updateMatrixWorld(true);
      }
      if (solved && solved.targetL && solved.poleL) {
        const tL = new THREE.Vector3(solved.targetL[0], solved.targetL[1], solved.targetL[2]);
        const pL = new THREE.Vector3(solved.poleL[0], solved.poleL[1], solved.poleL[2]);
        const tR = solved.targetR
          ? new THREE.Vector3(solved.targetR[0], solved.targetR[1], solved.targetR[2])
          : new THREE.Vector3(-tL.x, tL.y, tL.z);
        const pR = solved.poleR
          ? new THREE.Vector3(solved.poleR[0], solved.poleR[1], solved.poleR[2])
          : new THREE.Vector3(-pL.x, pL.y, pL.z);

        this.solveArmIK('l', tL, pL, solved);
        this.solveArmIK('r', tR, pR, solved);
      }
    }

    // 9. Distribute twists cleanly into all ease helper bones & update final matrices
    this._distributeEaseBones();
    this.rigRoot.updateMatrixWorld(true);
  }

  getBoneWorldPos(name, out = new THREE.Vector3()) {
    const b = this.bones.get(name);
    if (!b) return out.set(0, 1, 0);
    return b.getWorldPosition(out);
  }

  getBoneWorldZ(name) {
    return this.getBoneWorldPos(name, this._vQuery).z;
  }
}

// --- Sleek Reusable 3D Gym Apparatus Props (Hand-Aligned & Zero Per-Frame Allocations) ---
export class GymPropsRig {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'GymProps';

    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.88 });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48, metalness: 0.55 });
    const accentMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.35, metalness: 0.65 });
    const benchPadMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72, metalness: 0.15 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.75 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85, metalness: 0.15 });
    const stackMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.58, metalness: 0.45 });
    const pinMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.30, metalness: 0.42, emissive: 0x78350f, emissiveIntensity: 0.28 });
    const cableMat = new THREE.LineBasicMaterial({ color: 0x94a3b8 });
    this._upAxis = new THREE.Vector3(0, 1, 0);
    this._vTmp1 = new THREE.Vector3();
    this._vTmp2 = new THREE.Vector3();
    this._vTmp3 = new THREE.Vector3();
    this._vTmp4 = new THREE.Vector3();
    this._qAlign = new THREE.Quaternion();

    // 1. Barbell (bar + plates)
    this.barbell = new THREE.Group();
    const barGeo = new THREE.CylinderGeometry(0.014, 0.014, 1.72, 14);
    barGeo.rotateZ(Math.PI / 2);
    const barMesh = new THREE.Mesh(barGeo, chromeMat);
    barMesh.castShadow = true;
    this.barbell.add(barMesh);
    for (const s of [-1, 1]) {
      const p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.036, 24), plateMat);
      p1.rotation.z = Math.PI / 2;
      p1.position.x = s * 0.66;
      p1.castShadow = true;
      this.barbell.add(p1);
      const p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.028, 20), accentMat);
      p2.rotation.z = Math.PI / 2;
      p2.position.x = s * 0.71;
      this.barbell.add(p2);
    }
    this.barbell.visible = false;
    this.group.add(this.barbell);

    // 2. Pair of Hand-Oriented Dumbbells (handle along local X matching knuckle grip axis!)
    const makeDumbbell = () => {
      const g = new THREE.Group();
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 10), chromeMat);
      handle.rotation.z = Math.PI / 2;
      g.add(handle);
      for (const s of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.05, 14), plateMat);
        w.rotation.z = Math.PI / 2;
        w.position.x = s * 0.09;
        w.castShadow = true;
        g.add(w);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.004, 8, 16), accentMat);
        rim.rotation.y = Math.PI / 2;
        rim.position.x = s * 0.115;
        g.add(rim);
      }
      g.visible = false;
      return g;
    };
    this.dbL = makeDumbbell();
    this.dbR = makeDumbbell();
    this.group.add(this.dbL, this.dbR);

    // 3. Flat Bench (dynamically aligned straight under live supine pelvis & thorax, legs flush to y = 0!)
    this.flatBench = new THREE.Group();
    this.flatPad = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.065, 1.24), benchPadMat);
    this.flatPad.position.set(0, 0.42, 0);
    this.flatPad.castShadow = true;
    this.flatPad.receiveShadow = true;
    this.flatBench.add(this.flatPad);
    this.flatLegs = [];
    this.flatFeet = [];
    for (const zPos of [-0.46, 0.46]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.39, 0.06), frameMat);
      leg.position.set(0, 0.23, zPos);
      this.flatBench.add(leg);
      this.flatLegs.push(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.035, 0.06), frameMat);
      foot.position.set(0, 0.0175, zPos);
      this.flatBench.add(foot);
      this.flatFeet.push(foot);
    }
    this.flatBench.visible = false;
    this.group.add(this.flatBench);

    // 4. 30° Incline Bench (dynamically aligned directly behind live reclined pelvis->spine!)
    this.inclineBench = new THREE.Group();
    this.incSeat = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.06, 0.36), benchPadMat);
    this.incBack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.86), benchPadMat);
    this.incBack.castShadow = true;
    this.incLegF = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.06), frameMat);
    this.incLegB = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.68, 0.06), frameMat);
    this.incBaseBar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.86), frameMat);
    this.inclineBench.add(this.incSeat, this.incBack, this.incLegF, this.incLegB, this.incBaseBar);
    this.inclineBench.visible = false;
    this.group.add(this.inclineBench);

    // 5. Lat Pulldown Seat + Thigh Lock Roller + Wide Bar + Twin Face-Pull Rope Attachment
    this.cableSeat = new THREE.Group();
    this.cPad = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.065, 0.42), benchPadMat);
    this.cPad.position.set(0, 0.44, 0.05);
    this.cLeg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.44, 0.07), frameMat);
    this.cLeg.position.set(0, 0.22, 0.05);
    this.cFoot = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.035, 0.14), frameMat);
    this.cFoot.position.set(0, 0.0175, 0.05);
    const rollerGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.44, 14);
    rollerGeo.rotateZ(Math.PI / 2);
    this.cThighRoller = new THREE.Mesh(rollerGeo, benchPadMat);
    this.cThighRoller.castShadow = true;
    this.cRollerPost = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.56, 0.05), frameMat);
    this.cableSeat.add(this.cPad, this.cLeg, this.cFoot, this.cThighRoller, this.cRollerPost);
    this.cableSeat.visible = false;
    this.group.add(this.cableSeat);

    this.cableBar = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 1.0, 10), chromeMat);
    this.cableBar.rotation.z = Math.PI / 2;
    this.cableBar.visible = false;
    this.group.add(this.cableBar);

    // Twin rope halves for authentic Face Pull!
    const ropeGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(), new THREE.Vector3(),
      new THREE.Vector3(), new THREE.Vector3(),
    ]);
    this.ropeLines = new THREE.Group();
    const ropeCylGeo = new THREE.CylinderGeometry(0.011, 0.011, 1.0, 8);
    ropeCylGeo.rotateX(Math.PI / 2);
    this.ropeL = new THREE.Mesh(ropeCylGeo, ropeMat);
    this.ropeR = new THREE.Mesh(ropeCylGeo, ropeMat);
    this.ropeNode = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), plateMat);
    this.ropeLines.add(this.ropeL, this.ropeR, this.ropeNode);
    this.ropeLines.visible = false;
    this.group.add(this.ropeLines);
    this._ropeGeoUnused = ropeGeo;

    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 2, 0)]);
    this.cableLine = new THREE.Line(lineGeo, cableMat);
    this.cableLine.visible = false;
    this.group.add(this.cableLine);

    // 6. Parallel Dip Bars (rails at x = ±0.28, y = 1.18, grounded flush to y = 0)
    this.dipBars = new THREE.Group();
    const railGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.86, 12);
    railGeo.rotateX(Math.PI / 2);
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, chromeMat);
      rail.position.set(s * 0.28, 1.18, 0.14);
      rail.castShadow = true;
      this.dipBars.add(rail);
      for (const zP of [-0.24, 0.52]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.18, 0.05), frameMat);
        post.position.set(s * 0.28, 0.59, zP);
        post.castShadow = true;
        this.dipBars.add(post);
      }
      const baseRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.92), frameMat);
      baseRail.position.set(s * 0.28, 0.02, 0.14);
      this.dipBars.add(baseRail);
    }
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.04, 0.06), frameMat);
    crossBar.position.set(0, 0.02, -0.24);
    this.dipBars.add(crossBar);
    this.dipBars.visible = false;
    this.group.add(this.dipBars);

    // 7. Seated Cable Row Bench + Angled Footplate
    this.rowBench = new THREE.Group();
    this.rowPad = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.065, 0.82), benchPadMat);
    this.rowPad.castShadow = true;
    this.rowLegF = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.06), frameMat);
    this.rowLegB = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.06), frameMat);
    this.rowBase = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 1.10), frameMat);
    this.rowFootplate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.28, 0.04), frameMat);
    this.rowFootplate.rotation.x = -0.22;
    this.rowBench.add(this.rowPad, this.rowLegF, this.rowLegB, this.rowBase, this.rowFootplate);
    this.rowBench.visible = false;
    this.group.add(this.rowBench);

    // 8. Calf Raise Forefoot Elevation Block (8cm high)
    this.calfBlock = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.24), frameMat);
    this.calfBlock.castShadow = true;
    this.calfBlock.receiveShadow = true;
    this.calfBlock.visible = false;
    this.group.add(this.calfBlock);

    // 9. Single Heavy Vertical Dumbbell (for goblet squat & overhead tricep extension)
    this.singleDb = new THREE.Group();
    const sHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.26, 12), chromeMat);
    this.singleDb.add(sHandle);
    for (const s of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.062, 18), plateMat);
      sw.position.y = s * 0.11;
      sw.castShadow = true;
      this.singleDb.add(sw);
      const sRim = new THREE.Mesh(new THREE.TorusGeometry(0.070, 0.005, 8, 18), accentMat);
      sRim.rotation.x = Math.PI / 2;
      sRim.position.y = s * 0.141;
      this.singleDb.add(sRim);
    }
    this.singleDb.visible = false;
    this.group.add(this.singleDb);

    // 10. Dual Fly Cables + Side Pallof Cable
    this.dualCableL = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      cableMat
    );
    this.dualCableR = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      cableMat
    );
    this.dualCableL.visible = false;
    this.dualCableR.visible = false;
    this.group.add(this.dualCableL, this.dualCableR);

    this.sideCableLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      cableMat
    );
    this.sideCableLine.visible = false;
    this.group.add(this.sideCableLine);

    // 11. Pec Deck / Reverse Pec Deck Commercial Machine (serves both fly & rear delt!)
    this.pecDeckMachine = new THREE.Group();
    this.pdTower = this._buildWeightStack(chromeMat, stackMat, frameMat, pinMat);
    this.pdBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.045, 0.96), frameMat);
    this.pdSeat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.065, 0.40), benchPadMat);
    this.pdSeatPost = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.42, 0.065), frameMat);
    this.pdPad = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.52, 0.075), benchPadMat);
    this.pdPad.castShadow = true;
    this.pdOverhead = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.055, 0.065), frameMat);
    this.pdTopTie = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 0.70), frameMat);
    const hubGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.06, 16);
    this.pdHubL = new THREE.Mesh(hubGeo, pinMat);
    this.pdHubR = new THREE.Mesh(hubGeo, pinMat);
    const armSegGeo = new THREE.CylinderGeometry(0.019, 0.019, 1.0, 10);
    this.pdArmL = new THREE.Mesh(armSegGeo, chromeMat);
    this.pdArmR = new THREE.Mesh(armSegGeo, chromeMat);
    const gripGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.16, 10);
    this.pdGripL = new THREE.Mesh(gripGeo, plateMat);
    this.pdGripR = new THREE.Mesh(gripGeo, plateMat);
    this.pecDeckMachine.add(
      this.pdTower, this.pdBase, this.pdSeat, this.pdSeatPost, this.pdPad,
      this.pdOverhead, this.pdTopTie, this.pdHubL, this.pdHubR,
      this.pdArmL, this.pdArmR, this.pdGripL, this.pdGripR
    );
    this.pecDeckMachine.visible = false;
    this.group.add(this.pecDeckMachine);

    // 12. Seated Machine Chest Press (converging overhead pivot arms + rear weight tower)
    this.chestPressMachine = new THREE.Group();
    this.cpTower = this._buildWeightStack(chromeMat, stackMat, frameMat, pinMat);
    this.cpBase = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.045, 1.05), frameMat);
    this.cpSeat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.065, 0.40), benchPadMat);
    this.cpSeatPost = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.42, 0.065), frameMat);
    this.cpBack = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.56, 0.075), benchPadMat);
    this.cpBack.castShadow = true;
    this.cpOverhead = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.86), frameMat);
    this.cpAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.64, 14), frameMat);
    this.cpAxle.rotation.z = Math.PI / 2;
    this.cpHubL = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.055, 16), pinMat);
    this.cpHubL.rotation.z = Math.PI / 2;
    this.cpHubR = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.055, 16), pinMat);
    this.cpHubR.rotation.z = Math.PI / 2;
    this.cpArmL = new THREE.Mesh(armSegGeo, chromeMat);
    this.cpArmR = new THREE.Mesh(armSegGeo, chromeMat);
    const hGripGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.16, 10);
    hGripGeo.rotateZ(Math.PI / 2);
    this.cpGripL = new THREE.Mesh(hGripGeo, plateMat);
    this.cpGripR = new THREE.Mesh(hGripGeo, plateMat);
    this.chestPressMachine.add(
      this.cpTower, this.cpBase, this.cpSeat, this.cpSeatPost, this.cpBack,
      this.cpOverhead, this.cpAxle, this.cpHubL, this.cpHubR,
      this.cpArmL, this.cpArmR, this.cpGripL, this.cpGripR
    );
    this.chestPressMachine.visible = false;
    this.group.add(this.chestPressMachine);

    // 13. Machine Chest-Supported Row (front tower + angled chest pad + dual hinged neutral handles)
    this.chestRowMachine = new THREE.Group();
    this.crTower = this._buildWeightStack(chromeMat, stackMat, frameMat, pinMat);
    this.crBase = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.045, 1.15), frameMat);
    this.crSeat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.065, 0.40), benchPadMat);
    this.crSeatPost = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.42, 0.065), frameMat);
    this.crChestPad = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.48, 0.075), benchPadMat);
    this.crChestPad.castShadow = true;
    this.crPadPost = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.90, 0.06), frameMat);
    this.crFootplateL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.04), frameMat);
    this.crFootplateR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.04), frameMat);
    this.crHubL = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.055, 14), pinMat);
    this.crHubL.rotation.z = Math.PI / 2;
    this.crHubR = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.055, 14), pinMat);
    this.crHubR.rotation.z = Math.PI / 2;
    this.crArmL = new THREE.Mesh(armSegGeo, chromeMat);
    this.crArmR = new THREE.Mesh(armSegGeo, chromeMat);
    this.crGripL = new THREE.Mesh(gripGeo, plateMat);
    this.crGripR = new THREE.Mesh(gripGeo, plateMat);
    this.chestRowMachine.add(
      this.crTower, this.crBase, this.crSeat, this.crSeatPost, this.crChestPad, this.crPadPost,
      this.crFootplateL, this.crFootplateR, this.crHubL, this.crHubR,
      this.crArmL, this.crArmR, this.crGripL, this.crGripR
    );
    this.chestRowMachine.visible = false;
    this.group.add(this.chestRowMachine);

    // 14. Seated Leg Extension / Leg Curl Dual Machine (highlighted knee pivot + ankle roller + curl thigh restraint)
    this.legMachine = new THREE.Group();
    this.lmTower = this._buildWeightStack(chromeMat, stackMat, frameMat, pinMat);
    this.lmBase = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.045, 0.85), frameMat);
    this.lmSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.44), benchPadMat);
    this.lmSeat.castShadow = true;
    this.lmSeatPost = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.40, 0.075), frameMat);
    this.lmBack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.56, 0.075), benchPadMat);
    this.lmBack.castShadow = true;
    this.lmPivotHub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.08, 18), pinMat);
    this.lmPivotHub.rotation.z = Math.PI / 2;
    this.lmPivotRing = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.011, 8, 24), accentMat);
    this.lmPivotRing.rotation.y = Math.PI / 2;
    this.lmCrossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.58, 12), frameMat);
    this.lmCrossBar.rotation.z = Math.PI / 2;
    this.lmLeverArm = new THREE.Mesh(armSegGeo, chromeMat);
    const foamGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.52, 16);
    foamGeo.rotateZ(Math.PI / 2);
    this.lmAnkleRoller = new THREE.Mesh(foamGeo, benchPadMat);
    this.lmAnkleRoller.castShadow = true;
    this.lmAnkleCapL = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.008, 8, 18), accentMat);
    this.lmAnkleCapL.rotation.y = Math.PI / 2;
    this.lmAnkleCapR = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.008, 8, 18), accentMat);
    this.lmAnkleCapR.rotation.y = Math.PI / 2;
    // Side handles for Leg Extension
    this.lmSideHandleL = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 10), plateMat);
    this.lmSideHandleL.rotation.x = Math.PI / 2;
    this.lmSideHandleR = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 10), plateMat);
    this.lmSideHandleR.rotation.x = Math.PI / 2;
    // Thigh restraint roller + top handles for Seated Leg Curl
    this.lmThighRoller = new THREE.Mesh(foamGeo, benchPadMat);
    this.lmThighRoller.castShadow = true;
    this.lmThighPost = new THREE.Mesh(armSegGeo, frameMat);
    this.lmCurlHandleL = new THREE.Mesh(hGripGeo, plateMat);
    this.lmCurlHandleR = new THREE.Mesh(hGripGeo, plateMat);
    this.legMachine.add(
      this.lmTower, this.lmBase, this.lmSeat, this.lmSeatPost, this.lmBack,
      this.lmPivotHub, this.lmPivotRing, this.lmCrossBar, this.lmLeverArm,
      this.lmAnkleRoller, this.lmAnkleCapL, this.lmAnkleCapR,
      this.lmSideHandleL, this.lmSideHandleR,
      this.lmThighRoller, this.lmThighPost, this.lmCurlHandleL, this.lmCurlHandleR
    );
    this.legMachine.visible = false;
    this.group.add(this.legMachine);

    // 15. Commercial 45° Linear Leg Press (grounded twin-runner chassis + 35° backrest + tilted seat + safety levers + LOW twin 45° chrome rails + sliding sled carriage with elevated diamond footplate & low weight horns!)
    this.legPressMachine = new THREE.Group();
    // Welded floor base runners & 4 transverse crossbeams
    const lpRunnerGeo = new THREE.BoxGeometry(0.065, 0.06, 2.04);
    this.lpRunnerL = new THREE.Mesh(lpRunnerGeo, frameMat);
    this.lpRunnerR = new THREE.Mesh(lpRunnerGeo, frameMat);
    this.lpRunnerL.castShadow = true;
    this.lpRunnerR.castShadow = true;
    this.lpCrossBeams = [];
    for (let i = 0; i < 4; i++) {
      const cb = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.055, 0.065), frameMat);
      cb.receiveShadow = true;
      this.lpCrossBeams.push(cb);
      this.legPressMachine.add(cb);
    }
    // Reclined 35° backrest + headrest + seamless angled seat + structural spine & struts
    this.lpBack = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.78, 0.08), benchPadMat);
    this.lpBack.castShadow = true;
    this.lpHeadrest = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.09), benchPadMat);
    this.lpHeadrest.castShadow = true;
    this.lpBackSpine = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.84, 0.06), frameMat);
    this.lpBackPost = new THREE.Mesh(armSegGeo, frameMat);
    this.lpSeat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.075, 0.34), benchPadMat);
    this.lpSeat.castShadow = true;
    this.lpSeatPost = new THREE.Mesh(armSegGeo, frameMat);
    // Rigid side grip handle posts + handles + yellow safety catch levers
    this.lpHandlePostL = new THREE.Mesh(armSegGeo, frameMat);
    this.lpHandlePostR = new THREE.Mesh(armSegGeo, frameMat);
    this.lpHandleL = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 10), plateMat);
    this.lpHandleL.rotation.x = Math.PI / 2;
    this.lpHandleR = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 10), plateMat);
    this.lpHandleR.rotation.x = Math.PI / 2;
    this.lpSafetyLeverL = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.032, 0.22), pinMat);
    this.lpSafetyLeverR = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.032, 0.22), pinMat);
    // Low twin parallel 45° chrome guide rails (x = ±0.26) + bottom brackets + rubber bumpers + front stanchion columns + diagonal braces
    const lpRailGeo = new THREE.CylinderGeometry(0.022, 0.022, 1.48, 12);
    this.lpRailL = new THREE.Mesh(lpRailGeo, chromeMat);
    this.lpRailR = new THREE.Mesh(lpRailGeo, chromeMat);
    this.lpRailL.rotation.x = 45 * DEG2RAD;
    this.lpRailR.rotation.x = 45 * DEG2RAD;
    this.lpRailBotL = new THREE.Mesh(armSegGeo, frameMat);
    this.lpRailBotR = new THREE.Mesh(armSegGeo, frameMat);
    const lpStopGeo = new THREE.CylinderGeometry(0.038, 0.038, 0.04, 12);
    this.lpStopL = new THREE.Mesh(lpStopGeo, plateMat);
    this.lpStopR = new THREE.Mesh(lpStopGeo, plateMat);
    this.lpStopL.rotation.x = 45 * DEG2RAD;
    this.lpStopR.rotation.x = 45 * DEG2RAD;
    this.lpFrontPostL = new THREE.Mesh(armSegGeo, frameMat);
    this.lpFrontPostR = new THREE.Mesh(armSegGeo, frameMat);
    this.lpFrontBraceL = new THREE.Mesh(armSegGeo, frameMat);
    this.lpFrontBraceR = new THREE.Mesh(armSegGeo, frameMat);
    this.lpRailTopCap = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.075, 0.09), frameMat);
    // Sliding Linear Sled Carriage (rotation.x = +45°: local +Y slides up-forward along rails, local -Z rises to footplate!)
    this.lpSled = new THREE.Group();
    this.lpSled.rotation.x = 45 * DEG2RAD;
    for (const s of [-1, 1]) {
      // Twin linear bearing sleeve blocks wrapping directly around the 45° rails
      for (const yOff of [-0.18, 0.18]) {
        const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.12, 0.095), frameMat);
        sleeve.position.set(s * 0.26, yOff, 0);
        sleeve.castShadow = true;
        this.lpSled.add(sleeve);
      }
      // Carriage side beam & cross ties
      const cSide = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.56, 0.06), frameMat);
      cSide.position.set(s * 0.26, 0, -0.045);
      this.lpSled.add(cSide);
      // Angled triangular riser struts linking carriage chassis (z=0) cleanly up to elevated footplate (z=-0.46)
      const riserA = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.48), frameMat);
      riserA.position.set(s * 0.22, -0.13, -0.24);
      riserA.rotation.x = -24 * DEG2RAD;
      const riserB = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.48), frameMat);
      riserB.position.set(s * 0.22, 0.13, -0.24);
      riserB.rotation.x = 24 * DEG2RAD;
      this.lpSled.add(riserA, riserB);
      // Low side Olympic plate-loading horns & 20kg plates (mounted LOW below footplate so legs stay 100% visible!)
      const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.28, 12), chromeMat);
      horn.rotation.z = Math.PI / 2;
      horn.position.set(s * 0.44, -0.02, -0.08);
      const disc1 = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.042, 24), plateMat);
      disc1.rotation.z = Math.PI / 2;
      disc1.position.set(s * 0.42, -0.02, -0.08);
      disc1.castShadow = true;
      const disc2 = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.032, 20), accentMat);
      disc2.rotation.z = Math.PI / 2;
      disc2.position.set(s * 0.465, -0.02, -0.08);
      this.lpSled.add(horn, disc1, disc2);
    }
    for (const yOff of [-0.20, 0.20]) {
      const cCross = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 0.055), frameMat);
      cCross.position.set(0, yOff, -0.045);
      this.lpSled.add(cCross);
    }
    // Large diamond-tread steel footplate (world tilt = +45° - 87° = -42°, front face normal = (-0.743 Z, -0.669 Y))
    this.lpFootplateGroup = new THREE.Group();
    this.lpFootplateGroup.position.set(0, 0, -0.48);
    this.lpFootplateGroup.rotation.x = -87 * DEG2RAD;
    const lpPlateFace = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.54, 0.045), frameMat);
    lpPlateFace.castShadow = true;
    const lpPlateRim = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.56, 0.018), accentMat);
    lpPlateRim.position.z = 0.016;
    this.lpFootplateGroup.add(lpPlateFace, lpPlateRim);
    for (let i = -2; i <= 2; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.016, 0.012), chromeMat);
      rib.position.set(0, i * 0.105, -0.024);
      this.lpFootplateGroup.add(rib);
    }
    this.lpSled.add(this.lpFootplateGroup);
    this.legPressMachine.add(
      this.lpRunnerL, this.lpRunnerR,
      this.lpBack, this.lpHeadrest, this.lpBackSpine, this.lpBackPost,
      this.lpSeat, this.lpSeatPost,
      this.lpHandlePostL, this.lpHandlePostR, this.lpHandleL, this.lpHandleR,
      this.lpSafetyLeverL, this.lpSafetyLeverR,
      this.lpRailL, this.lpRailR, this.lpRailBotL, this.lpRailBotR,
      this.lpStopL, this.lpStopR,
      this.lpFrontPostL, this.lpFrontPostR, this.lpFrontBraceL, this.lpFrontBraceR,
      this.lpRailTopCap, this.lpSled
    );
    this.legPressMachine.visible = false;
    this.group.add(this.legPressMachine);

    // 16. Preacher Curl Machine (seat + 45° arm pad + compact front tower + EZ lever bar)
    this.preacherMachine = new THREE.Group();
    this.pmTower = this._buildWeightStack(chromeMat, stackMat, frameMat, pinMat);
    this.pmTower.scale.set(0.86, 0.78, 0.86);
    this.pmBase = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.045, 1.02), frameMat);
    this.pmSeat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.065, 0.36), benchPadMat);
    this.pmSeatPost = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.42, 0.065), frameMat);
    this.pmPad = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.38, 0.065), benchPadMat);
    this.pmPad.castShadow = true;
    this.pmPadPost = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.86, 0.065), frameMat);
    this.pmHubL = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.055, 14), pinMat);
    this.pmHubL.rotation.z = Math.PI / 2;
    this.pmHubR = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.055, 14), pinMat);
    this.pmHubR.rotation.z = Math.PI / 2;
    this.pmArmL = new THREE.Mesh(armSegGeo, chromeMat);
    this.pmArmR = new THREE.Mesh(armSegGeo, chromeMat);
    this.pmCurlBar = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.56, 12), chromeMat);
    this.pmCurlBar.rotation.z = Math.PI / 2;
    this.preacherMachine.add(
      this.pmTower, this.pmBase, this.pmSeat, this.pmSeatPost,
      this.pmPad, this.pmPadPost, this.pmHubL, this.pmHubR,
      this.pmArmL, this.pmArmR, this.pmCurlBar
    );
    this.preacherMachine.visible = false;
    this.group.add(this.preacherMachine);

    this._pL = new THREE.Vector3();
    this._pR = new THREE.Vector3();
    this._mid = new THREE.Vector3();
    this._barDir = new THREE.Vector3();
    this._knuckleA = new THREE.Vector3();
    this._knuckleB = new THREE.Vector3();
    this._gripAxis = new THREE.Vector3();
  }

  hideAll() {
    this.barbell.visible = false;
    this.dbL.visible = false;
    this.dbR.visible = false;
    this.flatBench.visible = false;
    this.flatBench.rotation.set(0, 0, 0);
    this.inclineBench.visible = false;
    this.cableSeat.visible = false;
    this.cableBar.visible = false;
    this.ropeLines.visible = false;
    this.cableLine.visible = false;
    this.dipBars.visible = false;
    this.rowBench.visible = false;
    this.calfBlock.visible = false;
    this.singleDb.visible = false;
    this.dualCableL.visible = false;
    this.dualCableR.visible = false;
    this.sideCableLine.visible = false;
    this.pecDeckMachine.visible = false;
    this.chestPressMachine.visible = false;
    this.chestRowMachine.visible = false;
    this.legMachine.visible = false;
    this.legPressMachine.visible = false;
    this.preacherMachine.visible = false;
  }

  _buildWeightStack(chromeMat, stackMat, frameMat, pinMat) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.24), frameMat);
    base.position.y = 0.025;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.24), frameMat);
    cap.position.y = 1.62;
    g.add(base, cap);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.60, 0.06), frameMat);
      post.position.set(s * 0.19, 0.82, 0);
      post.castShadow = true;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.54, 8), chromeMat);
      rod.position.set(s * 0.095, 0.82, 0);
      g.add(post, rod);
    }
    for (let i = 0; i < 9; i++) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.068, 0.14), stackMat);
      plate.position.y = 0.18 + i * 0.095;
      plate.castShadow = true;
      g.add(plate);
    }
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 8), pinMat);
    pin.rotation.x = Math.PI / 2;
    pin.position.set(0, 0.18 + 4 * 0.095, 0.09);
    g.add(pin);
    return g;
  }

  _alignSegment(mesh, pA, pB) {
    this._vTmp1.subVectors(pB, pA);
    const len = this._vTmp1.length();
    if (len < 1e-4) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    mesh.position.copy(pA).addScaledVector(this._vTmp1, 0.5);
    this._vTmp1.divideScalar(len);
    this._qAlign.setFromUnitVectors(this._upAxis, this._vTmp1);
    mesh.quaternion.copy(this._qAlign);
    mesh.scale.set(1, len, 1);
  }

  _orientDumbbellToHand(db, side, poseSolver) {
    const mBone = poseSolver.bones.has(`middle_01_${side}`) ? `middle_01_${side}` : `hand_${side}`;
    const iBone = poseSolver.bones.has(`index_01_${side}`) ? `index_01_${side}` : mBone;
    const lBone = poseSolver.bones.has(`little_01_${side}`) ? `little_01_${side}` : mBone;

    poseSolver.getBoneWorldPos(mBone, this._mid);
    poseSolver.getBoneWorldPos(iBone, this._knuckleA);
    poseSolver.getBoneWorldPos(lBone, this._knuckleB);
    this._gripAxis.subVectors(this._knuckleA, this._knuckleB);
    if (this._gripAxis.lengthSq() > 1e-6) {
      this._gripAxis.normalize();
      db.quaternion.setFromUnitVectors(X_AXIS, this._gripAxis);
    }
    db.position.copy(this._mid);
  }

  _alignBarBetweenPalms(barObj) {
    this._barDir.subVectors(this._pL, this._pR);
    const len = this._barDir.length();
    if (len > 1e-4) {
      this._barDir.divideScalar(len);
      // Cylinder rotated along Z->X needs alignment from X_AXIS to _barDir
      barObj.quaternion.setFromUnitVectors(X_AXIS, this._barDir);
    }
    barObj.position.copy(this._mid);
    return len;
  }

  _alignCableBar(barW) {
    this._barDir.subVectors(this._pL, this._pR);
    const span = this._barDir.length();
    this.cableBar.scale.set(1, barW, 1);
    if (span > 1e-4) {
      this._barDir.divideScalar(span);
      const qAlign = new THREE.Quaternion().setFromUnitVectors(X_AXIS, this._barDir);
      const qCyl = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
      this.cableBar.quaternion.copy(qAlign).multiply(qCyl);
    }
    this.cableBar.position.copy(this._mid);
    return span;
  }

  _positionRopeHalf(mesh, pStart, pEnd) {
    const d = this._barDir.subVectors(pEnd, pStart);
    const len = Math.max(0.05, d.length());
    mesh.position.copy(pStart).addScaledVector(d, 0.5);
    mesh.lookAt(pEnd);
    mesh.scale.set(1, 1, len);
  }

  update(propType, poseSolver) {
    this.hideAll();
    if (!propType || !poseSolver) return;

    const pBoneL = poseSolver.bones.has('middle_01_l') ? 'middle_01_l' : 'hand_l';
    const pBoneR = poseSolver.bones.has('middle_01_r') ? 'middle_01_r' : 'hand_r';
    poseSolver.getBoneWorldPos(pBoneL, this._pL);
    poseSolver.getBoneWorldPos(pBoneR, this._pR);
    this._mid.copy(this._pL).add(this._pR).multiplyScalar(0.5);

    if (propType === 'barbell_flat_bench') {
      // Auto-align flat bench pad strictly beneath supine pelvis -> head, legs grounded flush to y = 0!
      const pel = poseSolver.getBoneWorldPos('pelvis', new THREE.Vector3());
      const hed = poseSolver.getBoneWorldPos('head', new THREE.Vector3());
      const midZ = (pel.z + hed.z) * 0.5;
      const topY = Math.min(pel.y, hed.y) - 0.065;
      const padY = topY - 0.0325;
      this.flatBench.position.set(0, 0, midZ);
      this.flatPad.position.set(0, padY, 0);
      const legH = Math.max(0.18, padY - 0.0325 - 0.035);
      for (let i = 0; i < this.flatLegs.length; i++) {
        this.flatLegs[i].scale.set(1, legH / 0.39, 1);
        this.flatLegs[i].position.y = 0.035 + legH * 0.5;
        this.flatFeet[i].position.y = 0.0175;
      }
      this.flatBench.visible = true;
      this.barbell.visible = true;
      this._alignBarBetweenPalms(this.barbell);
    } else if (propType === 'dumbbells_incline_bench' || propType === 'dumbbells_high_bench') {
      // Auto-align 30° incline or 78° shoulder-press backrest strictly BEHIND live pelvis -> spine_05!
      const pel = poseSolver.getBoneWorldPos('pelvis', new THREE.Vector3());
      const sp5 = poseSolver.getBoneWorldPos('spine_05', new THREE.Vector3());
      const dir = new THREE.Vector3().subVectors(sp5, pel).normalize();
      const backNorm = new THREE.Vector3(0, -dir.z, dir.y).normalize();
      if (backNorm.z > 0) backNorm.negate();

      const backMid = pel.clone().addScaledVector(sp5, 1).multiplyScalar(0.5).addScaledVector(backNorm, 0.115);
      this.incBack.position.copy(backMid);
      this.incBack.lookAt(backMid.clone().add(dir));

      this.incSeat.position.set(0, pel.y - 0.115, pel.z + 0.08);
      this.incSeat.rotation.set(10 * DEG2RAD, 0, 0);

      const frontLegH = Math.max(0.18, this.incSeat.position.y - 0.02);
      this.incLegF.scale.set(1, frontLegH / 0.42, 1);
      this.incLegF.position.set(0, frontLegH * 0.5, this.incSeat.position.z);

      const backSupportZ = sp5.z - 0.14;
      const backSupportH = Math.max(0.22, sp5.y - 0.12);
      this.incLegB.scale.set(1, backSupportH / 0.68, 1);
      this.incLegB.position.set(0, backSupportH * 0.5, backSupportZ);

      this.incBaseBar.position.set(0, 0.02, (this.incSeat.position.z + backSupportZ) * 0.5);
      this.incBaseBar.scale.set(1, 1, Math.max(0.6, Math.abs(this.incSeat.position.z - backSupportZ) + 0.18) / 0.86);

      this.inclineBench.visible = true;
      this.dbL.visible = true;
      this.dbR.visible = true;
      this._orientDumbbellToHand(this.dbL, 'l', poseSolver);
      this._orientDumbbellToHand(this.dbR, 'r', poseSolver);
    } else if (propType === 'barbell_back_squat') {
      // Bar rests across upper trapezius behind neck while hands grip wide
      const sp5 = poseSolver.getBoneWorldPos('spine_05', new THREE.Vector3());
      const hd = poseSolver.getBoneWorldPos('head', new THREE.Vector3());
      const neckDir = new THREE.Vector3().subVectors(hd, sp5).normalize();
      const backZ = sp5.z - 0.095 - neckDir.z * 0.04;
      const trapY = (this._pL.y + this._pR.y) * 0.5;
      this.barbell.position.set(0, Math.max(sp5.y + 0.08, trapY - 0.02), backZ);
      this.barbell.quaternion.identity();
      this.barbell.visible = true;
    } else if (propType === 'dip_bars') {
      this.dipBars.visible = true;
    } else if (propType === 'single_dumbbell_overhead' || propType === 'single_dumbbell_goblet') {
      this.singleDb.position.copy(this._mid);
      this.singleDb.rotation.set(propType === 'single_dumbbell_goblet' ? 0.12 : 0.0, 0, 0);
      this.singleDb.visible = true;
    } else if (propType === 'cable_fly_dual') {
      const shL = poseSolver.getBoneWorldPos('upper_arm_l', new THREE.Vector3());
      const shR = poseSolver.getBoneWorldPos('upper_arm_r', new THREE.Vector3());
      const shMidY = (shL.y + shR.y) * 0.5;
      const shMidZ = (shL.z + shR.z) * 0.5;
      const pArrL = this.dualCableL.geometry.attributes.position.array;
      pArrL[0] = this._pL.x; pArrL[1] = this._pL.y; pArrL[2] = this._pL.z;
      pArrL[3] = 1.32; pArrL[4] = shMidY + 0.16; pArrL[5] = shMidZ - 0.18;
      this.dualCableL.geometry.attributes.position.needsUpdate = true;

      const pArrR = this.dualCableR.geometry.attributes.position.array;
      pArrR[0] = this._pR.x; pArrR[1] = this._pR.y; pArrR[2] = this._pR.z;
      pArrR[3] = -1.32; pArrR[4] = shMidY + 0.16; pArrR[5] = shMidZ - 0.18;
      this.dualCableR.geometry.attributes.position.needsUpdate = true;

      this.dualCableL.visible = true;
      this.dualCableR.visible = true;
    } else if (propType === 'cable_seated_row') {
      const pel = poseSolver.getBoneWorldPos('pelvis', new THREE.Vector3());
      const fL = poseSolver.getBoneWorldPos('foot_l', new THREE.Vector3());
      // Seat pad cleanly BELOW hamstrings/glutes; footplate flush against soles!
      const seatY = Math.max(0.24, pel.y - 0.145);
      const padZ = pel.z + 0.18;
      this.rowPad.position.set(0, seatY, padZ);
      const legH = Math.max(0.14, seatY - 0.0325 - 0.035);
      this.rowLegF.scale.set(1, legH / 0.34, 1);
      this.rowLegF.position.set(0, 0.035 + legH * 0.5, padZ + 0.28);
      this.rowLegB.scale.set(1, legH / 0.34, 1);
      this.rowLegB.position.set(0, 0.035 + legH * 0.5, padZ - 0.28);
      this.rowFootplate.rotation.x = -0.34;
      this.rowFootplate.position.set(0, Math.max(0.12, fL.y + 0.02), fL.z + 0.06);
      this.rowBase.position.set(0, 0.02, (padZ - 0.28 + fL.z + 0.08) * 0.5);
      this.rowBase.scale.set(1, 1, Math.max(0.8, (fL.z + 0.12 - (padZ - 0.32))) / 1.10);
      this.rowBench.visible = true;

      this.cableBar.visible = true;
      this._alignCableBar(0.26);

      this.cableLine.visible = true;
      const arr = this.cableLine.geometry.attributes.position.array;
      arr[0] = this._mid.x; arr[1] = this._mid.y; arr[2] = this._mid.z;
      arr[3] = 0; arr[4] = this._mid.y; arr[5] = fL.z + 0.58;
      this.cableLine.geometry.attributes.position.needsUpdate = true;
    } else if (propType === 'single_db_bench_row') {
      // Crosswise bench strictly IN FRONT of the athlete's planted feet supporting left palm cleanly (zero leg clipping!)
      const topY = Math.max(0.32, this._pL.y - 0.025);
      const padY = topY - 0.0325;
      this.flatBench.rotation.set(0, Math.PI / 2, 0);
      this.flatBench.position.set(0, 0, this._pL.z + 0.02);
      this.flatPad.position.set(0, padY, 0);
      const legH = Math.max(0.18, padY - 0.0325 - 0.035);
      for (let i = 0; i < this.flatLegs.length; i++) {
        this.flatLegs[i].scale.set(1, legH / 0.39, 1);
        this.flatLegs[i].position.y = 0.035 + legH * 0.5;
        this.flatFeet[i].position.y = 0.0175;
      }
      this.flatBench.visible = true;
      this.dbR.visible = true;
      this._orientDumbbellToHand(this.dbR, 'r', poseSolver);
    } else if (propType === 'dumbbells_rear_bench') {
      // Stationary crosswise bench beneath athlete's elevated right foot
      const fR = poseSolver.getBoneWorldPos('foot_r', this._vTmp2);
      const topY = 0.40;
      const padY = topY - 0.0325;
      this.flatBench.rotation.set(0, Math.PI / 2, 0);
      this.flatBench.position.set(0, 0, fR.z - 0.04);
      this.flatPad.position.set(0, padY, 0);
      const legH = Math.max(0.14, padY - 0.0325 - 0.035);
      for (let i = 0; i < this.flatLegs.length; i++) {
        this.flatLegs[i].scale.set(1, legH / 0.39, 1);
        this.flatLegs[i].position.y = 0.035 + legH * 0.5;
        this.flatFeet[i].position.y = 0.0175;
      }
      this.flatBench.visible = true;
      this.dbL.visible = true;
      this.dbR.visible = true;
      this._orientDumbbellToHand(this.dbL, 'l', poseSolver);
      this._orientDumbbellToHand(this.dbR, 'r', poseSolver);
    } else if (propType === 'barbell_hip_thrust') {
      // Stationary crosswise bench supporting upper back/scapulae + barbell resting over hips
      const sp5 = poseSolver.getBoneWorldPos('spine_05', this._vTmp2);
      const pel = poseSolver.getBoneWorldPos('pelvis', this._vTmp3);
      const topY = 0.42;
      const padY = topY - 0.0325;
      this.flatBench.rotation.set(0, Math.PI / 2, 0);
      this.flatBench.position.set(0, 0, sp5.z - 0.14);
      this.flatPad.position.set(0, padY, 0);
      const legH = Math.max(0.16, padY - 0.0325 - 0.035);
      for (let i = 0; i < this.flatLegs.length; i++) {
        this.flatLegs[i].scale.set(1, legH / 0.39, 1);
        this.flatLegs[i].position.y = 0.035 + legH * 0.5;
        this.flatFeet[i].position.y = 0.0175;
      }
      this.flatBench.visible = true;
      this.barbell.position.set(0, pel.y + 0.095, pel.z + 0.08);
      this.barbell.quaternion.identity();
      this.barbell.visible = true;
    } else if (propType === 'calf_block_dumbbells') {
      const tL = poseSolver.getBoneWorldPos('toes_l', new THREE.Vector3());
      const tR = poseSolver.getBoneWorldPos('toes_r', new THREE.Vector3());
      this.calfBlock.position.set(0, 0.04, (tL.z + tR.z) * 0.5 + 0.01);
      this.calfBlock.visible = true;
      this.dbL.visible = true;
      this.dbR.visible = true;
      this._orientDumbbellToHand(this.dbL, 'l', poseSolver);
      this._orientDumbbellToHand(this.dbR, 'r', poseSolver);
    } else if (propType === 'cable_pallof_side') {
      this.cableBar.visible = true;
      this._alignCableBar(0.22);
      const sArr = this.sideCableLine.geometry.attributes.position.array;
      sArr[0] = this._mid.x; sArr[1] = this._mid.y; sArr[2] = this._mid.z;
      sArr[3] = 1.28; sArr[4] = this._mid.y; sArr[5] = this._mid.z;
      this.sideCableLine.geometry.attributes.position.needsUpdate = true;
      this.sideCableLine.visible = true;
    } else if (propType === 'dumbbells') {
      this.dbL.visible = true;
      this.dbR.visible = true;
      this._orientDumbbellToHand(this.dbL, 'l', poseSolver);
      this._orientDumbbellToHand(this.dbR, 'r', poseSolver);
    } else if (propType === 'barbell') {
      this.barbell.visible = true;
      this._alignBarBetweenPalms(this.barbell);
    } else if (propType === 'cable_pulldown') {
      // Align seat beneath live pelvis & thigh-lock roller directly over live mid-thighs
      const pel = poseSolver.getBoneWorldPos('pelvis', new THREE.Vector3());
      const thL = poseSolver.getBoneWorldPos('thigh_l', new THREE.Vector3());
      const shL = poseSolver.getBoneWorldPos('shin_l', new THREE.Vector3());
      const spL = poseSolver.getBoneWorldPos('upper_arm_l', new THREE.Vector3());
      const spR = poseSolver.getBoneWorldPos('upper_arm_r', new THREE.Vector3());
      const shMidZ = (spL.z + spR.z) * 0.5;

      const seatY = Math.max(0.32, pel.y - 0.095);
      const seatZ = pel.z + 0.04;
      this.cPad.position.set(0, seatY, seatZ);
      const cLegH = Math.max(0.18, seatY - 0.0325 - 0.035);
      this.cLeg.scale.set(1, cLegH / 0.44, 1);
      this.cLeg.position.set(0, 0.035 + cLegH * 0.5, seatZ);
      this.cFoot.position.set(0, 0.0175, seatZ);

      const thighMidY = (thL.y + shL.y) * 0.5;
      const thighMidZ = (thL.z + shL.z) * 0.5;
      const rollerY = thighMidY + 0.065;
      const rollerZ = thighMidZ + 0.04;
      this.cThighRoller.position.set(0, rollerY, rollerZ);
      const postH = Math.max(0.24, rollerY);
      this.cRollerPost.scale.set(1, postH / 0.56, 1);
      this.cRollerPost.position.set(0, postH * 0.5, rollerZ + 0.04);
      this.cableSeat.visible = true;

      this.cableBar.visible = true;
      this._barDir.subVectors(this._pL, this._pR);
      const barW = Math.max(0.95, this._barDir.length() + 0.34);
      this._alignCableBar(barW);

      // Stationary overhead pulley directly above vertical bar path!
      this.cableLine.visible = true;
      const arr = this.cableLine.geometry.attributes.position.array;
      arr[0] = this._mid.x; arr[1] = this._mid.y; arr[2] = this._mid.z;
      arr[3] = 0; arr[4] = 2.32; arr[5] = shMidZ + 0.15;
      this.cableLine.geometry.attributes.position.needsUpdate = true;
    } else if (propType === 'cable_pushdown') {
      const elL = poseSolver.getBoneWorldPos('forearm_l', new THREE.Vector3());
      const elR = poseSolver.getBoneWorldPos('forearm_r', new THREE.Vector3());
      const elbowMidZ = (elL.z + elR.z) * 0.5;

      this.cableBar.visible = true;
      this._alignCableBar(0.48);

      // Stationary overhead pulley centered over pushdown arc!
      this.cableLine.visible = true;
      const arr = this.cableLine.geometry.attributes.position.array;
      arr[0] = this._mid.x; arr[1] = this._mid.y; arr[2] = this._mid.z;
      arr[3] = 0; arr[4] = 2.08; arr[5] = elbowMidZ + 0.24;
      this.cableLine.geometry.attributes.position.needsUpdate = true;
    } else if (propType === 'cable_face_pull') {
      this.ropeLines.visible = true;
      // Stationary horizontal front pulley at eye/face height so cable stays horizontal along +Z!
      const headPos = poseSolver.getBoneWorldPos('head', new THREE.Vector3());
      const spL = poseSolver.getBoneWorldPos('upper_arm_l', new THREE.Vector3());
      const spR = poseSolver.getBoneWorldPos('upper_arm_r', new THREE.Vector3());
      const cableY = (spL.y + spR.y) * 0.5 + 0.06;
      const hub = new THREE.Vector3(0, cableY, Math.max(headPos.z + 0.42, this._mid.z + 0.24));
      this.ropeNode.position.copy(hub);
      this._positionRopeHalf(this.ropeL, hub, this._pL);
      this._positionRopeHalf(this.ropeR, hub, this._pR);

      this.cableLine.visible = true;
      const arr = this.cableLine.geometry.attributes.position.array;
      arr[0] = hub.x; arr[1] = hub.y; arr[2] = hub.z;
      arr[3] = 0; arr[4] = cableY; arr[5] = headPos.z + 1.15;
      this.cableLine.geometry.attributes.position.needsUpdate = true;
    } else if (propType === 'pec_deck_machine' || propType === 'reverse_pec_deck_machine') {
      const isRev = propType === 'reverse_pec_deck_machine';
      const pel = poseSolver.getBoneWorldPos('pelvis', this._vTmp2);
      const sp3 = poseSolver.getBoneWorldPos('spine_03', this._vTmp3);
      const shY = (poseSolver.getBoneWorldPos('upper_arm_l', this._vTmp4).y + poseSolver.getBoneWorldPos('upper_arm_r', this._vTmp1).y) * 0.5;
      const seatY = Math.max(0.32, pel.y - 0.13);
      const padZ = isRev ? sp3.z + 0.16 : sp3.z - 0.16;
      const towerZ = isRev ? sp3.z + 0.72 : sp3.z - 0.68;

      this.pdTower.position.set(0, 0, towerZ);
      this.pdBase.position.set(0, 0.0225, (pel.z + towerZ) * 0.5);
      this.pdBase.scale.set(1, 1, Math.max(0.7, Math.abs(towerZ - pel.z) + 0.34) / 0.96);
      this.pdSeat.position.set(0, seatY, pel.z + 0.06);
      this.pdSeatPost.scale.set(1, Math.max(0.2, seatY) / 0.42, 1);
      this.pdSeatPost.position.set(0, seatY * 0.5, pel.z + 0.06);
      this.pdPad.position.set(0, sp3.y + 0.02, padZ);
      this.pdPad.rotation.set((isRev ? 6 : -6) * DEG2RAD, 0, 0);

      const overheadY = Math.max(1.56, shY + 0.38);
      const pivotZ = sp3.z + (isRev ? 0.06 : -0.02);
      this.pdOverhead.position.set(0, overheadY, pivotZ);
      this.pdTopTie.position.set(0, overheadY, (pivotZ + towerZ) * 0.5);
      this.pdTopTie.scale.set(1, 1, Math.max(0.5, Math.abs(towerZ - pivotZ) + 0.1) / 0.70);

      this.pdHubL.position.set(0.26, overheadY, pivotZ);
      this.pdHubR.position.set(-0.26, overheadY, pivotZ);
      this.pdGripL.position.copy(this._pL);
      this.pdGripR.position.copy(this._pR);
      this._alignSegment(this.pdArmL, this.pdHubL.position, this._pL);
      this._alignSegment(this.pdArmR, this.pdHubR.position, this._pR);
      this.pecDeckMachine.visible = true;
    } else if (propType === 'chest_press_machine') {
      const pel = poseSolver.getBoneWorldPos('pelvis', this._vTmp2);
      const sp3 = poseSolver.getBoneWorldPos('spine_03', this._vTmp3);
      const shY = (poseSolver.getBoneWorldPos('upper_arm_l', this._vTmp4).y + poseSolver.getBoneWorldPos('upper_arm_r', this._vTmp1).y) * 0.5;
      const seatY = Math.max(0.32, pel.y - 0.13);
      const towerZ = sp3.z - 0.72;

      this.cpTower.position.set(0, 0, towerZ);
      this.cpBase.position.set(0, 0.0225, (pel.z + towerZ) * 0.5);
      this.cpSeat.position.set(0, seatY, pel.z + 0.06);
      this.cpSeatPost.scale.set(1, Math.max(0.2, seatY) / 0.42, 1);
      this.cpSeatPost.position.set(0, seatY * 0.5, pel.z + 0.06);
      this.cpBack.position.set(0, sp3.y + 0.02, sp3.z - 0.16);
      this.cpBack.rotation.set(-8 * DEG2RAD, 0, 0);

      const overheadY = Math.max(1.56, shY + 0.40);
      const pivotZ = sp3.z + 0.06;
      this.cpOverhead.position.set(0, overheadY, (pivotZ + towerZ) * 0.5);
      this.cpOverhead.scale.set(1, 1, Math.max(0.6, Math.abs(pivotZ - towerZ) + 0.12) / 0.86);
      this.cpAxle.position.set(0, overheadY, pivotZ);
      this.cpHubL.position.set(0.26, overheadY, pivotZ);
      this.cpHubR.position.set(-0.26, overheadY, pivotZ);

      this.cpGripL.position.copy(this._pL);
      this.cpGripR.position.copy(this._pR);
      this._alignSegment(this.cpArmL, this.cpHubL.position, this._pL);
      this._alignSegment(this.cpArmR, this.cpHubR.position, this._pR);
      this.chestPressMachine.visible = true;
    } else if (propType === 'chest_row_machine') {
      const pel = poseSolver.getBoneWorldPos('pelvis', this._vTmp2);
      const sp3 = poseSolver.getBoneWorldPos('spine_03', this._vTmp3);
      const fL = poseSolver.getBoneWorldPos('foot_l', this._vTmp4);
      const seatY = Math.max(0.32, pel.y - 0.13);
      const towerZ = sp3.z + 0.80;

      this.crTower.position.set(0, 0, towerZ);
      this.crBase.position.set(0, 0.0225, (pel.z + towerZ) * 0.5);
      this.crSeat.position.set(0, seatY, pel.z + 0.04);
      this.crSeatPost.scale.set(1, Math.max(0.2, seatY) / 0.42, 1);
      this.crSeatPost.position.set(0, seatY * 0.5, pel.z + 0.04);
      this.crChestPad.position.set(0, sp3.y + 0.02, sp3.z + 0.155);
      this.crChestPad.rotation.set(8 * DEG2RAD, 0, 0);
      const padPostH = Math.max(0.4, sp3.y - 0.08);
      this.crPadPost.scale.set(1, padPostH / 0.90, 1);
      this.crPadPost.position.set(0, padPostH * 0.5, sp3.z + 0.22);

      this.crFootplateL.position.set(0.18, Math.max(0.12, fL.y + 0.04), fL.z + 0.08);
      this.crFootplateR.position.set(-0.18, Math.max(0.12, fL.y + 0.04), fL.z + 0.08);
      this.crFootplateL.rotation.set(-22 * DEG2RAD, 0, 0);
      this.crFootplateR.rotation.set(-22 * DEG2RAD, 0, 0);

      const hingeY = sp3.y - 0.30;
      const hingeZ = sp3.z + 0.64;
      this.crHubL.position.set(0.26, hingeY, hingeZ);
      this.crHubR.position.set(-0.26, hingeY, hingeZ);
      this.crGripL.position.copy(this._pL);
      this.crGripR.position.copy(this._pR);
      this._alignSegment(this.crArmL, this.crHubL.position, this._pL);
      this._alignSegment(this.crArmR, this.crHubR.position, this._pR);
      this.chestRowMachine.visible = true;
    } else if (propType === 'leg_extension_machine' || propType === 'leg_curl_machine') {
      const isCurl = propType === 'leg_curl_machine';
      const pel = poseSolver.getBoneWorldPos('pelvis', this._vTmp2);
      const sp3 = poseSolver.getBoneWorldPos('spine_03', this._vTmp3);
      const thL = poseSolver.getBoneWorldPos('thigh_l', this._vTmp4);
      const shL = poseSolver.getBoneWorldPos('shin_l', new THREE.Vector3());
      const ftL = poseSolver.getBoneWorldPos('foot_l', new THREE.Vector3());
      const shR = poseSolver.getBoneWorldPos('shin_r', new THREE.Vector3());
      const ftR = poseSolver.getBoneWorldPos('foot_r', new THREE.Vector3());

      const seatY = Math.max(0.32, pel.y - 0.13);
      const seatZ = pel.z + 0.16;
      this.lmSeat.position.set(0, seatY, seatZ);
      this.lmSeatPost.scale.set(1, Math.max(0.2, seatY) / 0.40, 1);
      this.lmSeatPost.position.set(0, seatY * 0.5, seatZ);
      this.lmBack.position.set(0, sp3.y + 0.02, sp3.z - 0.16);
      this.lmBack.rotation.set(-10 * DEG2RAD, 0, 0);

      // Weight stack tower cleanly on the -X side so hero camera sightlines stay wide open!
      this.lmTower.position.set(-0.62, 0, seatZ - 0.08);
      this.lmBase.position.set(-0.22, 0.0225, seatZ - 0.02);

      // Highlighted knee-axis pivot hub dynamically aligned to live knee joint!
      const kneeY = (shL.y + shR.y) * 0.5;
      const kneeZ = (shL.z + shR.z) * 0.5;
      this.lmPivotHub.position.set(-0.26, kneeY, kneeZ);
      this.lmPivotRing.position.set(-0.295, kneeY, kneeZ);
      this.lmCrossBar.position.set(-0.26, kneeY, kneeZ);

      // Cylindrical ankle/shin roller positioned 78% down the shin (front for ext, behind for curl)
      const rYL = shL.y + (ftL.y - shL.y) * 0.78;
      const rZL = shL.z + (ftL.z - shL.z) * 0.78;
      const rYR = shR.y + (ftR.y - shR.y) * 0.78;
      const rZR = shR.z + (ftR.z - shR.z) * 0.78;
      const shinDirY = ftL.y - shL.y;
      const shinDirZ = ftL.z - shL.z;
      const shinLen = Math.max(1e-4, Math.hypot(shinDirY, shinDirZ));
      // Normal perpendicular to shin in YZ plane pointing forward (+Z when shin hangs down)
      const normY = -shinDirZ / shinLen;
      const normZ = shinDirY / shinLen;
      const sideSign = isCurl ? 0.075 : -0.075;
      const rollerY = (rYL + rYR) * 0.5 + normY * sideSign;
      const rollerZ = (rZL + rZR) * 0.5 + normZ * sideSign;

      this.lmAnkleRoller.position.set(0, rollerY, rollerZ);
      this.lmAnkleCapL.position.set(0.26, rollerY, rollerZ);
      this.lmAnkleCapR.position.set(-0.26, rollerY, rollerZ);
      this._vTmp1.set(-0.26, rollerY, rollerZ);
      this._alignSegment(this.lmLeverArm, this.lmPivotHub.position, this._vTmp1);

      // Mode-specific handles & curl thigh restraint pad
      this.lmSideHandleL.visible = !isCurl;
      this.lmSideHandleR.visible = !isCurl;
      this.lmThighRoller.visible = isCurl;
      this.lmThighPost.visible = isCurl;
      this.lmCurlHandleL.visible = isCurl;
      this.lmCurlHandleR.visible = isCurl;

      if (!isCurl) {
        this.lmSideHandleL.position.copy(this._pL);
        this.lmSideHandleR.position.copy(this._pR);
      } else {
        const thMidY = (thL.y + shL.y) * 0.5 + 0.115;
        const thMidZ = (thL.z + shL.z) * 0.5;
        this.lmThighRoller.position.set(0, thMidY, thMidZ);
        this._vTmp1.set(-0.26, thMidY, thMidZ);
        this._alignSegment(this.lmThighPost, this.lmPivotHub.position, this._vTmp1);
        this.lmCurlHandleL.position.copy(this._pL);
        this.lmCurlHandleR.position.copy(this._pR);
      }
      this.legMachine.visible = true;
    } else if (propType === 'leg_press_machine') {
      const pel = poseSolver.getBoneWorldPos('pelvis', this._vTmp2);
      const sp3 = poseSolver.getBoneWorldPos('spine_03', this._vTmp3);
      const hd = poseSolver.getBoneWorldPos('head', this._vTmp4);
      const fL = poseSolver.getBoneWorldPos('foot_l', this._vTmp1);

      // Floor chassis spanning cleanly beneath seat & front rail stanchion
      const zMin = pel.z - 0.68;
      const zMax = pel.z + 1.36;
      const zMid = (zMin + zMax) * 0.5;
      this.lpRunnerL.position.set(0.38, 0.03, zMid);
      this.lpRunnerR.position.set(-0.38, 0.03, zMid);
      const cbZs = [zMin + 0.06, pel.z + 0.04, pel.z + 0.30, zMax - 0.04];
      for (let i = 0; i < 4; i++) {
        this.lpCrossBeams[i].position.set(0, 0.0275, cbZs[i]);
      }

      // 35° reclined backrest (rotation.x = -55°), headrest & seamless tilted seat (rotation.x = -18° front UP)
      const backNormY = -0.5736; // perpendicular down-back to -55° torso
      const backNormZ = -0.8192;
      const backY = sp3.y + 0.115 * backNormY;
      const backZ = sp3.z + 0.115 * backNormZ;
      this.lpBack.position.set(0, backY, backZ);
      this.lpBack.rotation.set(-55 * DEG2RAD, 0, 0);
      this.lpBackSpine.position.set(0, backY + 0.06 * backNormY, backZ + 0.06 * backNormZ);
      this.lpBackSpine.rotation.set(-55 * DEG2RAD, 0, 0);
      // Seamless headrest extending right from upper edge of backrest along torso axis (-0.819 Z, +0.574 Y)
      this.lpHeadrest.position.set(0, backY + 0.43 * 0.5736, backZ - 0.43 * 0.8192);
      this.lpHeadrest.rotation.set(-55 * DEG2RAD, 0, 0);

      // Seat pad cradling pelvis cleanly with ZERO gap & ZERO glute clipping
      const seatY = pel.y - 0.135;
      const seatZ = pel.z + 0.08;
      this.lpSeat.position.set(0, seatY, seatZ);
      this.lpSeat.rotation.set(-18 * DEG2RAD, 0, 0);

      // Grounded structural struts for backrest & seat
      this._vTmp1.set(0, 0.03, zMin + 0.14);
      this._knuckleA.set(0, backY + 0.07 * backNormY, backZ + 0.07 * backNormZ);
      this._alignSegment(this.lpBackPost, this._vTmp1, this._knuckleA);
      this._vTmp1.set(0, 0.03, pel.z + 0.04);
      this._knuckleA.set(0, seatY - 0.02, seatZ - 0.02);
      this._alignSegment(this.lpSeatPost, this._vTmp1, this._knuckleA);

      // Side grip handles mounted on rigid steel posts + yellow safety catch levers
      this.lpHandleL.position.copy(this._pL);
      this.lpHandleR.position.copy(this._pR);
      this._vTmp1.set(0.38, 0.03, this._pL.z);
      this._alignSegment(this.lpHandlePostL, this._vTmp1, this._pL);
      this._vTmp1.set(-0.38, 0.03, this._pR.z);
      this._alignSegment(this.lpHandlePostR, this._vTmp1, this._pR);
      this.lpSafetyLeverL.position.set(this._pL.x, this._pL.y + 0.025, this._pL.z + 0.09);
      this.lpSafetyLeverR.position.set(this._pR.x, this._pR.y + 0.025, this._pR.z + 0.09);
      this.lpSafetyLeverL.rotation.set(-18 * DEG2RAD, 0, 0);
      this.lpSafetyLeverR.rotation.set(-18 * DEG2RAD, 0, 0);

      // Twin LOW 45° chrome guide rails strictly below shins/feet
      const zBot = pel.z + 0.30;
      const yBot = 0.22;
      const railLen = 1.48;
      const u = 0.70710678;
      const zCenter = zBot + railLen * 0.5 * u;
      const yCenter = yBot + railLen * 0.5 * u;
      const zTop = zBot + railLen * u;
      const yTop = yBot + railLen * u;
      this.lpRailL.position.set(0.26, yCenter, zCenter);
      this.lpRailR.position.set(-0.26, yCenter, zCenter);
      this.lpStopL.position.set(0.26, yBot + 0.04 * u, zBot + 0.04 * u);
      this.lpStopR.position.set(-0.26, yBot + 0.04 * u, zBot + 0.04 * u);
      this.lpRailTopCap.position.set(0, yTop, zTop);

      // Rail floor brackets & front tall stanchions + diagonal front braces
      for (const s of [1, -1]) {
        const xR = s * 0.26;
        this._vTmp1.set(s * 0.38, 0.03, zBot);
        this._knuckleA.set(xR, yBot, zBot);
        this._alignSegment(s > 0 ? this.lpRailBotL : this.lpRailBotR, this._vTmp1, this._knuckleA);
        this._vTmp1.set(s * 0.38, 0.03, zTop);
        this._knuckleA.set(xR, yTop, zTop);
        this._alignSegment(s > 0 ? this.lpFrontPostL : this.lpFrontPostR, this._vTmp1, this._knuckleA);
        this._vTmp1.set(s * 0.38, 0.03, zTop - 0.34);
        this._knuckleA.set(xR, yTop - 0.42, zTop);
        this._alignSegment(s > 0 ? this.lpFrontBraceL : this.lpFrontBraceR, this._vTmp1, this._knuckleA);
      }

      // Exact 1-DOF rail-locked carriage positioning so diamond footplate sits flush against live soles!
      const fR = poseSolver.getBoneWorldPos('foot_r', this._knuckleA);
      const tL = poseSolver.getBoneWorldPos('toes_l', this._knuckleB);
      const tR = poseSolver.getBoneWorldPos('toes_r', this._gripAxis);
      const nz = 0.743145; // cos(42°)
      const ny = 0.669131; // sin(42°)
      // Live mid-sole surface approximation (ankles offset 0.045m toward heel normal + toes offset 0.013m)
      const ankMidY = (fL.y + fR.y) * 0.5;
      const ankMidZ = (fL.z + fR.z) * 0.5;
      const toeMidY = (tL.y + tR.y) * 0.5;
      const toeMidZ = (tL.z + tR.z) * 0.5;
      const soleMidY = (ankMidY + toeMidY) * 0.5 + ny * 0.038;
      const soleMidZ = (ankMidZ + toeMidZ) * 0.5 + nz * 0.038;

      const zOff = 0.48;
      // Solve plate face plane (plateCenter - soleMid) . (nz, ny) = 0.0225 (half footplate thickness)
      const targetY = soleMidY + ny * 0.0225;
      const targetZ = soleMidZ + nz * 0.0225;
      const sRailRaw = ((targetZ - zBot + zOff * u) * nz + (targetY - yBot - zOff * u) * ny) / (u * (nz + ny));
      const sRail = clamp(sRailRaw, 0.24, railLen - 0.24);
      this.lpSled.position.set(0, yBot + sRail * u, zBot + sRail * u);
      this.legPressMachine.visible = true;
    } else if (propType === 'preacher_curl_machine') {
      const pel = poseSolver.getBoneWorldPos('pelvis', this._vTmp2);
      const sp3 = poseSolver.getBoneWorldPos('spine_03', this._vTmp3);
      const uaL = poseSolver.getBoneWorldPos('upper_arm_l', this._vTmp4);
      const faL = poseSolver.getBoneWorldPos('forearm_l', this._vTmp1);
      const seatY = Math.max(0.32, pel.y - 0.13);
      const towerZ = sp3.z + 0.68;

      this.pmTower.position.set(0, 0, towerZ);
      this.pmBase.position.set(0, 0.0225, (pel.z + towerZ) * 0.5);
      this.pmSeat.position.set(0, seatY, pel.z + 0.02);
      this.pmSeatPost.scale.set(1, Math.max(0.2, seatY) / 0.42, 1);
      this.pmSeatPost.position.set(0, seatY * 0.5, pel.z + 0.02);

      // 45° angled preacher arm pad resting flush beneath live upper arms!
      const armMidY = (uaL.y + faL.y) * 0.5;
      const armMidZ = (uaL.z + faL.z) * 0.5;
      const dy = faL.y - uaL.y;
      const dz = faL.z - uaL.z;
      const padAngle = Math.atan2(dy, dz);
      this.pmPad.position.set(0, armMidY - 0.048, armMidZ + 0.032);
      this.pmPad.rotation.set(padAngle + Math.PI * 0.5, 0, 0);
      const postH = Math.max(0.3, armMidY - 0.09);
      this.pmPadPost.scale.set(1, postH / 0.86, 1);
      this.pmPadPost.position.set(0, postH * 0.5, armMidZ + 0.05);

      const hubY = faL.y - 0.02;
      const hubZ = faL.z + 0.08;
      this.pmHubL.position.set(0.25, hubY, hubZ);
      this.pmHubR.position.set(-0.25, hubY, hubZ);
      this._alignSegment(this.pmArmL, this.pmHubL.position, this._pL);
      this._alignSegment(this.pmArmR, this.pmHubR.position, this._pR);
      this.pmCurlBar.position.copy(this._mid);
      this.pmCurlBar.scale.set(1, Math.max(0.55, this._pL.distanceTo(this._pR) + 0.16) / 0.56, 1);
      this.preacherMachine.visible = true;
    }
  }
}
