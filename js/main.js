// Muscle Atlas 3D — Medical-Grade PBR Studio App Controller
// Features:
//  - 16 Exercises (9 Procedural Gym Apparatus + 7 Studio-Baked Bodyweight Clips)
//  - 24 Major & Small/Deep Muscles with Auto Surgical Peeling & Single-Muscle Functional Demos
//  - < 0.3ms GPU 1x1 Color-ID Picking (passes right through peeled superficial muscles!)
//  - Zero-GC Pooled Skin-Tight Force Lines + On-Demand 1024px Shadows
//  - Device-Adapted Trackpad / Mouse / Touch Ergonomics (Rotate/Pan toggle, Zoom +/-, Auto-Turntable)

import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';

import {
  FITNESS_MUSCLES,
  FITNESS_MUSCLE_MAP,
  BASE_TO_GROUP,
  EXTRA_MUSCLE_ZH,
  RIGGED_EXERCISES,
  RIGGED_EXERCISE_MAP,
} from './fitnessCatalog.js';
import { PaletteEngine } from './paletteEngine.js';
import { ForceLineEngine } from './forceLines.js';
import { PoseSolver, GymPropsRig } from './poseSolver.js';

// Application State
const state = {
  mode: 'anatomy',                // 'anatomy' | 'movement'
  viewMode: 'full',               // 'full' | 'isolate' | 'xray'
  regionFilter: 'all',            // 'all' | 'small' | 'chest_shoulder' | 'back' | 'arms' | 'core' | 'lower'
  searchQuery: '',

  selectedGroupId: 'pectoralis_major',
  selectedHeadBase: null,
  customStructureBase: null,
  hoveredStructure: null,

  // Small-muscle interactive lab state (Anatomy Mode)
  peelSuperficial: false,
  demoActive: false,
  demoPlaying: false,
  demoPhase: 0.25,                // 0..1 smooth oscillation cycle

  // Movement Mode state (16 Exercises)
  selectedExerciseId: 'bench_press',
  playing: true,
  speed: 0.75,
  repPhase: 0.22,                 // 0..1

  // Ergonomics state
  dragTool: 'rotate',             // 'rotate' | 'pan'
  autoRotate: false,
  legendCollapsed: false,
  mobileDrawer: null,             // null | 'left' | 'right'

  layers: {
    forceLines: true,
    pins: true,
    bones: true,
    connective: true,
    shell: true,
  },
};

// Core 3D Runtime References
let renderer, scene, camera, controls;
let rigRoot, mixer, animationsMap = {};
let poseSolver = null;
let gymProps = null;
let meshMuscles, meshBones, meshConnective, meshShell;
let pullupBarProp = null;
let floorGroup = null;
let meta = null;
let paletteEngine = null;
let forceEngine = null;
let activeAction = null;

// GPU 1x1 Picking resources
let pickRT = null;
let pickMat = null;
const pickPixel = new Uint8Array(4);

// Cached strain & framing profiles
let exerciseStrainProfile = null;
let exerciseAutoCamera = null;
let currentPhaseMode = 'static';
let poseDirty = true;
let lastRenderedPhaseMode = 'static';
let camLerp = null;

// DOM Cache
const dom = {};

function cacheDom() {
  dom.app = document.getElementById('app');
  dom.workspace = document.querySelector('.workspace');
  dom.leftPanel = document.getElementById('leftPanel');
  dom.rightPanel = document.getElementById('rightPanel');
  dom.canvas = document.getElementById('glCanvas');
  dom.loadingOverlay = document.getElementById('loadingOverlay');
  dom.loadingProgress = document.getElementById('loadingProgress');
  dom.loadingText = document.getElementById('loadingText');
  dom.pinsLayer = document.getElementById('pinsLayer');
  dom.hoverTooltip = document.getElementById('hoverTooltip');
  dom.htDot = dom.hoverTooltip.querySelector('.ht-dot');
  dom.htName = dom.hoverTooltip.querySelector('.ht-name');
  dom.htEn = dom.hoverTooltip.querySelector('.ht-en');
  dom.catalogList = document.getElementById('catalogList');
  dom.inspectorContent = document.getElementById('inspectorContent');
  dom.searchInput = document.getElementById('searchInput');
  dom.transportBar = document.getElementById('transportBar');
  dom.playPauseBtn = document.getElementById('playPauseBtn');
  dom.playPauseIcon = document.getElementById('playPauseIcon');
  dom.speedBtn = document.getElementById('speedBtn');
  dom.phaseSlider = document.getElementById('phaseSlider');
  dom.phaseBadge = document.getElementById('phaseBadge');
  dom.telemetryInline = document.getElementById('telemetryInline');
  dom.activeContextText = document.getElementById('activeContextText');
  dom.activeContextBadge = document.getElementById('activeContextBadge');
  dom.legendCard = document.getElementById('legendCard');
  dom.drawerBackdrop = document.getElementById('drawerBackdrop');
  dom.dragRotateBtn = document.getElementById('dragRotateBtn');
  dom.dragPanBtn = document.getElementById('dragPanBtn');
  dom.autoRotateBtn = document.getElementById('autoRotateBtn');
  dom.zoomInBtn = document.getElementById('zoomInBtn');
  dom.zoomOutBtn = document.getElementById('zoomOutBtn');
  dom.toggleLeftBtn = document.getElementById('toggleLeftBtn');
  dom.toggleRightBtn = document.getElementById('toggleRightBtn');
}

function markShadowDirty() {
  if (renderer) renderer.shadowMap.needsUpdate = true;
}

function getMuscleZhName(base, fallbackEn) {
  const grp = BASE_TO_GROUP[base];
  if (grp) {
    const head = grp.heads.find((h) => h.base === base);
    if (grp.heads.length > 1 && head) return `${grp.name}（${head.name}）`;
    return grp.name;
  }
  return EXTRA_MUSCLE_ZH[base] || fallbackEn || base;
}

// --- Studio Three.js Scene Setup ---
function initThreeStudio() {
  const rect = dom.canvas.parentElement.getBoundingClientRect();

  renderer = new THREE.WebGLRenderer({
    canvas: dom.canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(rect.width, rect.height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // On-demand shadow maps for silky 60fps!
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.65;
  pmrem.dispose();

  camera = new THREE.PerspectiveCamera(36, rect.width / Math.max(rect.height, 1), 0.05, 30);
  camera.position.set(0.55, 1.38, 1.85);

  // Device-adapted smooth OrbitControls (ideal for Mac trackpad, mouse & touch)
  controls = new OrbitControls(camera, dom.canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.10;
  controls.screenSpacePanning = true;
  controls.rotateSpeed = 0.72;
  controls.zoomSpeed = 0.62;
  controls.panSpeed = 0.85;
  controls.minDistance = 0.45;
  controls.maxDistance = 4.6;
  controls.minPolarAngle = 0.08;
  controls.maxPolarAngle = Math.PI * 0.88;
  controls.autoRotate = false;
  controls.autoRotateSpeed = 1.6;
  controls.target.set(0, 1.12, 0.08);
  controls.addEventListener('start', () => {
    camLerp = null;
  });

  // Three-Point Studio Medical Lighting
  scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.56));

  const keyLight = new THREE.DirectionalLight(0xfff5e8, 1.82);
  keyLight.position.set(2.4, 3.8, 2.8);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 10;
  const d = 1.85;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d + 0.5;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.radius = 3;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x60a5fa, 1.10);
  rimLight.position.set(-2.6, 2.0, -2.2);
  scene.add(rimLight);

  const fillLight = new THREE.DirectionalLight(0xfde68a, 0.40);
  fillLight.position.set(-1.5, 0.7, 2.2);
  scene.add(fillLight);

  // Architectural Studio Floor
  floorGroup = new THREE.Group();
  const shadowGeo = new THREE.CircleGeometry(2.8, 64);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowFloor = new THREE.Mesh(shadowGeo, new THREE.ShadowMaterial({ opacity: 0.45 }));
  shadowFloor.receiveShadow = true;
  shadowFloor.position.y = 0.0005;
  floorGroup.add(shadowFloor);

  const discGeo = new THREE.CircleGeometry(2.3, 64);
  discGeo.rotateX(-Math.PI / 2);
  const disc = new THREE.Mesh(
    discGeo,
    new THREE.MeshStandardMaterial({ color: 0x0b1220, roughness: 0.85, metalness: 0.15, transparent: true, opacity: 0.78 })
  );
  disc.receiveShadow = true;
  floorGroup.add(disc);

  for (const r of [0.55, 1.1, 1.65]) {
    const ringGeo = new THREE.RingGeometry(r - 0.004, r + 0.004, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: r === 0.55 ? 0.28 : 0.14, depthWrite: false })
    );
    ring.position.y = 0.002;
    floorGroup.add(ring);
  }

  const gridHelper = new THREE.PolarGridHelper(1.65, 12, 3, 64, 0x1e3a5f, 0x17253d);
  gridHelper.position.y = 0.0015;
  gridHelper.material.transparent = true;
  gridHelper.material.opacity = 0.26;
  floorGroup.add(gridHelper);
  scene.add(floorGroup);

  // GPU 1x1 Picking RenderTarget
  pickRT = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    type: THREE.UnsignedByteType,
  });

  window.addEventListener('resize', handleResize);
}

const LEGEND_STORAGE_KEY = 'kineatlas_legend_collapsed';

function isMobileViewport() {
  return window.innerWidth <= 900;
}

function setLegendCollapsed(collapsed, persist = true) {
  state.legendCollapsed = Boolean(collapsed);
  if (dom.legendCard) {
    dom.legendCard.classList.toggle('collapsed', state.legendCollapsed);
    dom.legendCard.setAttribute('aria-expanded', state.legendCollapsed ? 'false' : 'true');
    dom.legendCard.setAttribute('title', state.legendCollapsed ? '点击展开图例' : '点击收起图例');
  }
  if (persist) {
    try {
      localStorage.setItem(LEGEND_STORAGE_KEY, state.legendCollapsed ? '1' : '0');
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }
}

function updateToggleButtonStates() {
  if (!dom.toggleLeftBtn || !dom.toggleRightBtn) return;
  if (isMobileViewport()) {
    dom.toggleLeftBtn.classList.toggle('active', state.mobileDrawer === 'left');
    dom.toggleRightBtn.classList.toggle('active', state.mobileDrawer === 'right');
  } else {
    dom.toggleLeftBtn.classList.toggle('active', !dom.workspace.classList.contains('left-collapsed'));
    dom.toggleRightBtn.classList.toggle('active', !dom.workspace.classList.contains('right-collapsed'));
  }
}

function openMobileDrawer(side) {
  if (!isMobileViewport()) return;
  state.mobileDrawer = side;
  dom.leftPanel.classList.toggle('mobile-open', side === 'left');
  dom.rightPanel.classList.toggle('mobile-open', side === 'right');
  if (dom.drawerBackdrop) dom.drawerBackdrop.hidden = !side;
  updateToggleButtonStates();
}

function closeMobileDrawers() {
  state.mobileDrawer = null;
  if (dom.leftPanel) dom.leftPanel.classList.remove('mobile-open');
  if (dom.rightPanel) dom.rightPanel.classList.remove('mobile-open');
  if (dom.drawerBackdrop) dom.drawerBackdrop.hidden = true;
  updateToggleButtonStates();
}

function syncResponsiveUI() {
  if (!isMobileViewport()) {
    closeMobileDrawers();
  }
  updateToggleButtonStates();
}

function handleResize() {
  if (!renderer || !camera) return;
  const rect = dom.canvas.parentElement.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  renderer.setSize(rect.width, rect.height, false);
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
  if (controls) controls.maxDistance = camera.aspect < 0.9 ? 5.8 : 4.6;
  syncResponsiveUI();
}

// --- Load Real BodyParts3D Rig & Metadata ---
async function loadAnatomyAssets() {
  dom.loadingText.textContent = '正在载入 BodyParts3D 医学解剖数据与 3D 骨骼肌肉模型...';

  const metaResp = await fetch('./assets/human-muscle-rig.json');
  meta = await metaResp.json();
  paletteEngine = new PaletteEngine(meta);

  // GPU Pick material reading linear cell IDs with alphaTest for pass-through peeling!
  pickMat = new THREE.MeshBasicMaterial({
    map: paletteEngine.pickTexture,
    alphaTest: 0.5,
    toneMapped: false,
  });

  const loader = new GLTFLoader();
  const gltf = await new Promise((resolve, reject) => {
    loader.load(
      './assets/human-muscle-rig.male.glb',
      resolve,
      (xhr) => {
        if (xhr.total > 0) {
          const pct = Math.min(98, Math.round((xhr.loaded / xhr.total) * 100));
          dom.loadingProgress.style.width = `${pct}%`;
          dom.loadingText.textContent = `正在加载高精度 3D 肌肉解剖模型 (${pct}%)...`;
        }
      },
      reject
    );
  });

  rigRoot = gltf.scene;
  scene.add(rigRoot);

  rigRoot.traverse((obj) => {
    if (!obj.isSkinnedMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    obj.frustumCulled = false;

    const matName = obj.material?.name || '';
    if (matName === 'muscles') {
      meshMuscles = obj;
      obj.material = new THREE.MeshPhysicalMaterial({
        map: paletteEngine.albedoTexture,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: paletteEngine.emissiveTexture,
        emissiveIntensity: 0.50,
        alphaTest: 0.5,
        roughness: 0.46,
        metalness: 0.02,
        clearcoat: 0.22,
        clearcoatRoughness: 0.38,
        sheen: 0.18,
        sheenColor: new THREE.Color(0xffb4a2),
      });
    } else if (matName === 'bones') {
      meshBones = obj;
      obj.material = new THREE.MeshStandardMaterial({
        map: paletteEngine.albedoTexture,
        roughness: 0.62,
        metalness: 0.04,
      });
    } else if (matName === 'connective') {
      meshConnective = obj;
      obj.material = new THREE.MeshPhysicalMaterial({
        map: paletteEngine.albedoTexture,
        roughness: 0.34,
        metalness: 0.04,
        clearcoat: 0.30,
        clearcoatRoughness: 0.28,
      });
    } else if (matName === 'shell') {
      meshShell = obj;
      obj.material = new THREE.MeshPhysicalMaterial({
        color: 0x94a3b8,
        roughness: 0.48,
        metalness: 0.08,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });
      obj.castShadow = false;
    }
  });

  // Initialize AnimationMixer & 118-bone procedural PoseSolver + GymPropsRig
  mixer = new THREE.AnimationMixer(rigRoot);
  for (const clip of gltf.animations) {
    animationsMap[clip.name] = clip;
  }

  poseSolver = new PoseSolver(rigRoot, meta);
  gymProps = new GymPropsRig();
  scene.add(gymProps.group);

  // Load matched 3D Pull-Up Bar prop (for chin_up)
  try {
    const barGltf = await new Promise((res, rej) => loader.load('./assets/setup.pullup_bar.glb', res, undefined, rej));
    pullupBarProp = barGltf.scene;
    pullupBarProp.visible = false;
    pullupBarProp.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.material = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.34, metalness: 0.78 });
      }
    });
    scene.add(pullupBarProp);
  } catch (e) {
    console.warn('Pullup bar prop load skipped:', e);
  }

  poseSolver.resetToRest();

  // Initialize Zero-GC Pooled Skin-Tight Force-Line Engine
  forceEngine = new ForceLineEngine(meshMuscles, meta);
  scene.add(forceEngine.group);

  applyViewModeMaterials();
  refreshPalette(0);
  poseDirty = true;
  markShadowDirty();
  focusCurrentSelection(true);

  dom.loadingProgress.style.width = '100%';
  setTimeout(() => dom.loadingOverlay.classList.add('hidden'), 150);
}

// --- Material & View Mode Sync (critical alphaTest guard for X-ray mode!) ---
function applyViewModeMaterials() {
  if (!meshMuscles) return;
  const isXray = state.viewMode === 'xray';
  meshMuscles.material.transparent = isXray;
  meshMuscles.material.opacity = isXray ? 0.26 : 1.0;
  meshMuscles.material.depthWrite = !isXray;
  // Critical: keep alphaTest low in X-ray so 0.26 opacity muscles remain visible while peeled alpha=0 cells disappear!
  meshMuscles.material.alphaTest = isXray ? 0.05 : 0.5;
  meshMuscles.material.needsUpdate = true;

  if (meshBones) meshBones.visible = state.layers.bones;
  if (meshConnective) {
    meshConnective.visible = state.layers.connective;
    meshConnective.material.transparent = isXray;
    meshConnective.material.opacity = isXray ? 0.35 : 1.0;
    meshConnective.material.depthWrite = !isXray;
  }
  if (meshShell) meshShell.visible = state.layers.shell;
  markShadowDirty();
}

// --- Active Selection, Peeling & Recruitment Sets ---
function getActiveSelectionInfo() {
  const peeledBases = new Set();

  if (state.mode === 'movement') {
    const ex = RIGGED_EXERCISE_MAP[state.selectedExerciseId];
    const recruitByBase = new Map();

    if (ex.source === 'procedural' && ex.recruitment) {
      for (const role of ['drives', 'assists', 'holds']) {
        const entries = ex.recruitment[role] || {};
        for (const [base, weight] of Object.entries(entries)) {
          const cells = paletteEngine.cellsByBase.get(base);
          const struct = cells && cells.length ? paletteEngine.structuresByCell.get(cells[0]) : null;
          if (!struct) continue;
          recruitByBase.set(base, { role, weight, base, struct });
        }
      }
    } else if (ex.source === 'clip') {
      const clipMeta = meta.clips.find((c) => c.name === ex.clipName);
      if (clipMeta && clipMeta.use) {
        for (const role of ['drives', 'assists', 'holds']) {
          const entries = clipMeta.use[role] || {};
          for (const [structId, weight] of Object.entries(entries)) {
            const s = paletteEngine.structureById.get(structId);
            if (!s) continue;
            const prev = recruitByBase.get(s.base);
            if (!prev || weight > prev.weight) {
              recruitByBase.set(s.base, { role, weight, base: s.base, struct: s });
            }
          }
        }
      }
    }
    return { ex, recruitByBase, selectedBases: new Set(), siblingBases: new Set(), peeledBases };
  }

  // Anatomy mode
  const selectedBases = new Set();
  const siblingBases = new Set();

  if (state.customStructureBase) {
    selectedBases.add(state.customStructureBase);
  } else {
    const grp = FITNESS_MUSCLE_MAP[state.selectedGroupId];
    if (grp) {
      for (const h of grp.heads) {
        if (!state.selectedHeadBase || h.base === state.selectedHeadBase) {
          selectedBases.add(h.base);
        } else {
          siblingBases.add(h.base);
        }
      }
      if (state.peelSuperficial && grp.coveredBy) {
        for (const b of grp.coveredBy) peeledBases.add(b);
      }
    }
  }
  return { ex: null, recruitByBase: null, selectedBases, siblingBases, peeledBases };
}

function refreshPalette(pulse = 0) {
  if (!paletteEngine) return;
  const info = getActiveSelectionInfo();
  paletteEngine.update({
    mode: state.mode,
    viewMode: state.viewMode,
    selectedBases: info.selectedBases,
    siblingBases: info.siblingBases,
    peeledBases: info.peeledBases,
    hoveredBase: state.hoveredStructure ? state.hoveredStructure.base : null,
    recruitByBase: info.recruitByBase,
    phaseMode: currentPhaseMode,
    pulse,
  });
}

// --- Pre-sample Strain Curve & Dynamic Auto-Camera Bounding Box (works for BOTH procedural & clip exercises!) ---
function computeExerciseProfile(exercise) {
  if (!forceEngine || !poseSolver) return null;
  const cells = paletteEngine.cellsByBase.get(exercise.primaryBase) || [];
  const leftCell = cells.find((c) => paletteEngine.structuresByCell.get(c)?.side === 'left') ?? cells[0];
  if (leftCell === undefined) return null;

  const sampleCount = 56;
  const strains = new Float32Array(sampleCount + 1);
  const box = new THREE.Box3();
  const trackNames = ['head', 'pelvis', 'spine_03', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'shin_l', 'shin_r', 'upper_arm_l', 'upper_arm_r'];
  const trackBones = trackNames.map((n) => poseSolver.bones.get(n)).filter(Boolean);
  const tmpV = new THREE.Vector3();

  let duration = 3.2;
  if (exercise.source === 'clip') {
    const clip = animationsMap[exercise.clipName];
    if (!clip) return null;
    duration = Math.max(0.001, clip.duration);
    mixer.stopAllAction();
    const action = mixer.clipAction(clip);
    action.reset();
    action.play();
    action.paused = true;
    for (let i = 0; i <= sampleCount; i++) {
      action.time = (i / sampleCount) * duration;
      mixer.update(0);
      rigRoot.position.set(0, 0, 0);
      rigRoot.updateMatrixWorld(true);
      strains[i] = forceEngine.measureCellStrain(leftCell);
      if (i % 4 === 0) {
        for (const b of trackBones) { b.getWorldPosition(tmpV); box.expandByPoint(tmpV); }
      }
    }
  } else {
    // Procedural Gym Exercise: smooth cosine cycle 0 (poseA) -> 0.5 (poseB) -> 1.0 (poseA)
    for (let i = 0; i <= sampleCount; i++) {
      const u = i / sampleCount;
      const blend = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
      poseSolver.applyBlendedPose(exercise.poseA, exercise.poseB, blend, exercise.ikSpec);
      strains[i] = forceEngine.measureCellStrain(leftCell);
      if (i % 4 === 0) {
        for (const b of trackBones) { b.getWorldPosition(tmpV); box.expandByPoint(tmpV); }
      }
    }
  }

  // Pad bounding box for apparatus props
  if (exercise.prop === 'pullup_bar') {
    box.expandByPoint(new THREE.Vector3(-0.62, 2.34, 0));
    box.expandByPoint(new THREE.Vector3(0.62, 2.34, 0));
  } else if (exercise.prop === 'barbell_flat_bench') {
    box.expandByPoint(new THREE.Vector3(-0.75, 0.42, -0.10));
    box.expandByPoint(new THREE.Vector3(0.75, 1.05, 0.96));
  } else if (exercise.prop === 'dumbbells_incline_bench') {
    box.expandByPoint(new THREE.Vector3(-0.48, 0.42, -0.18));
    box.expandByPoint(new THREE.Vector3(0.48, 1.42, 0.72));
  } else if (exercise.prop === 'barbell') {
    box.expandByPoint(new THREE.Vector3(-0.78, 0.65, 0));
    box.expandByPoint(new THREE.Vector3(0.78, 1.25, 0));
  }

  box.min.addScalar(-0.14);
  box.max.addScalar(0.14);

  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  center.y = Math.max(0.32, center.y - 0.06);

  const maxDim = Math.max(size.x * 0.85, size.y * 1.12, size.z);
  const fovRad = (camera.fov * Math.PI) / 180;
  const autoDist = Math.max(2.05, Math.min(3.55, (maxDim * 0.56) / Math.tan(fovRad * 0.5) * 1.16));
  exerciseAutoCamera = { target: [center.x, center.y, center.z], distance: autoDist };

  let minS = Infinity, maxS = -Infinity;
  for (let i = 0; i <= sampleCount; i++) {
    if (strains[i] < minS) minS = strains[i];
    if (strains[i] > maxS) maxS = strains[i];
  }
  return { strains, minS, maxS, cell: leftCell, duration };
}

function getPhaseFromProfile(profile, normTime) {
  if (!profile) return { phaseMode: 'concentric', strain: 0, normContraction: 0.5 };
  const arr = profile.strains;
  const N = arr.length - 1;
  const idxF = normTime * N;
  const i0 = Math.floor(idxF) % N;
  const i1 = (i0 + 1) % (N + 1);
  const iPrev = (i0 - 1 + N) % N;
  const iNext = (i0 + 2) % N;
  const frac = idxF - Math.floor(idxF);
  const strain = arr[i0] + (arr[i1] - arr[i0]) * frac;
  const dStrain = arr[iNext] - arr[iPrev];

  const eps = Math.max(0.0020, (profile.maxS - profile.minS) * 0.032);
  let phaseMode = 'isometric';
  if (dStrain < -eps) phaseMode = 'concentric';
  else if (dStrain > eps) phaseMode = 'eccentric';

  const span = Math.max(0.001, profile.maxS - profile.minS);
  const normContraction = 1 - Math.max(0, Math.min(1, (strain - profile.minS) / span));
  return { phaseMode, strain, normContraction };
}

// --- Smooth Camera Presets & Ergonomics ---
function setCameraGoal(azimuthDeg, elevationDeg, distance, targetArr, instant = false) {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  const aspect = camera ? camera.aspect : 1;
  const portraitScale = aspect < 0.9 ? Math.min(1.62, 0.92 / Math.max(aspect, 0.44)) : 1;
  const maxDist = aspect < 0.9 ? 5.8 : 4.6;
  if (controls) controls.maxDistance = maxDist;
  const adjustedDist = Math.min(maxDist, distance * portraitScale);
  const tgt = new THREE.Vector3(targetArr[0], targetArr[1], targetArr[2]);
  const pos = new THREE.Vector3(
    tgt.x + adjustedDist * Math.cos(el) * Math.sin(az),
    tgt.y + adjustedDist * Math.sin(el),
    tgt.z + adjustedDist * Math.cos(el) * Math.cos(az)
  );
  if (instant) {
    camera.position.copy(pos);
    controls.target.copy(tgt);
    controls.update();
    camLerp = null;
  } else {
    camLerp = { pos, tgt };
  }
}

function focusCurrentSelection(instant = false) {
  if (state.mode === 'movement') {
    const ex = RIGGED_EXERCISE_MAP[state.selectedExerciseId];
    if (ex && ex.camera) {
      const target = exerciseAutoCamera ? exerciseAutoCamera.target : ex.camera.target;
      const dist = exerciseAutoCamera ? exerciseAutoCamera.distance : ex.camera.distance;
      setCameraGoal(ex.camera.azimuth, ex.camera.elevation, dist, target, instant);
      return;
    }
  }
  if (state.customStructureBase && forceEngine) {
    const cells = paletteEngine.cellsByBase.get(state.customStructureBase) || [];
    const tpl = cells.length ? forceEngine.getTemplate(cells[0]) : null;
    if (tpl) {
      const mid = tpl.originSample.bindPos.clone().lerp(tpl.insertSample.bindPos, 0.5);
      mid.y += rigRoot.position.y;
      const az = mid.z < 0.07 ? 160 : 22;
      setCameraGoal(az, 10, 1.32, [mid.x * 0.4, mid.y, mid.z], instant);
      return;
    }
  }
  const grp = FITNESS_MUSCLE_MAP[state.selectedGroupId];
  if (grp && grp.focusCamera) {
    const fc = grp.focusCamera;
    setCameraGoal(fc.azimuth, fc.elevation, fc.distance, fc.target, instant);
  } else {
    setCameraGoal(20, 10, 2.38, [0, 0.88, 0.08], instant);
  }
}

function applyCameraPreset(preset) {
  const isMove = state.mode === 'movement';
  const tgt = isMove && exerciseAutoCamera ? exerciseAutoCamera.target : [0, 0.88, 0.08];
  const dist = isMove && exerciseAutoCamera ? exerciseAutoCamera.distance : 2.38;
  if (preset === 'front') setCameraGoal(0, 10, dist, tgt);
  else if (preset === 'side') setCameraGoal(84, 10, dist, tgt);
  else if (preset === 'back') setCameraGoal(180, 10, dist, tgt);
  else if (preset === 'focus') focusCurrentSelection(false);
  else if (preset === 'reset') setCameraGoal(22, 12, isMove ? dist * 1.06 : 2.48, tgt);
}

function zoomStep(factor) {
  const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
  const nextLen = Math.max(controls.minDistance, Math.min(controls.maxDistance, dir.length() * factor));
  dir.setLength(nextLen);
  camLerp = { pos: controls.target.clone().add(dir), tgt: controls.target.clone() };
}

function setDragTool(tool) {
  state.dragTool = tool;
  if (tool === 'pan') {
    controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    controls.touches.ONE = THREE.TOUCH.PAN;
  } else {
    controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
  }
  dom.dragRotateBtn.classList.toggle('active', tool === 'rotate');
  dom.dragPanBtn.classList.toggle('active', tool === 'pan');
}

// --- Mode Switching & Exercise / Muscle Selection ---
function setMode(newMode) {
  state.mode = newMode;
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    const active = btn.dataset.mode === newMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  dom.transportBar.hidden = newMode !== 'movement';

  if (newMode === 'anatomy') {
    if (mixer) mixer.stopAllAction();
    activeAction = null;
    exerciseStrainProfile = null;
    exerciseAutoCamera = null;
    state.demoActive = false;
    state.demoPlaying = false;
    currentPhaseMode = 'static';
    if (pullupBarProp) pullupBarProp.visible = false;
    if (gymProps) gymProps.hideAll();
    if (poseSolver) poseSolver.resetToRest();
    poseDirty = true;
    markShadowDirty();
  } else {
    state.demoActive = false;
    state.demoPlaying = false;
    activateExercise(state.selectedExerciseId);
    return;
  }

  refreshPalette(0);
  renderCatalog();
  renderInspector();
  focusCurrentSelection(false);
}

function activateExercise(exerciseId) {
  const ex = RIGGED_EXERCISE_MAP[exerciseId];
  if (!ex || !poseSolver) return;
  state.selectedExerciseId = exerciseId;
  state.mode = 'movement';
  dom.transportBar.hidden = false;
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    const active = btn.dataset.mode === 'movement';
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  if (mixer) mixer.stopAllAction();
  activeAction = null;
  if (gymProps) gymProps.hideAll();
  if (pullupBarProp) pullupBarProp.visible = ex.prop === 'pullup_bar';

  // Compute exact 3D muscle strain curve & dynamic camera bounding box!
  exerciseStrainProfile = computeExerciseProfile(ex);
  state.repPhase = 0.22;
  state.playing = true;
  dom.playPauseIcon.textContent = '❚❚';

  if (ex.source === 'clip') {
    const clip = animationsMap[ex.clipName];
    if (clip) {
      rigRoot.position.set(0, 0, 0);
      activeAction = mixer.clipAction(clip);
      activeAction.reset();
      activeAction.setLoop(THREE.LoopRepeat, Infinity);
      activeAction.play();
      activeAction.time = state.repPhase * clip.duration;
      activeAction.paused = false;
      mixer.update(0);
    }
  } else {
    const blend = 0.5 - 0.5 * Math.cos(state.repPhase * Math.PI * 2);
    poseSolver.applyBlendedPose(ex.poseA, ex.poseB, blend, ex.ikSpec);
    if (gymProps) gymProps.update(ex.prop, poseSolver);
  }

  const pInfo = getPhaseFromProfile(exerciseStrainProfile, state.repPhase);
  currentPhaseMode = pInfo.phaseMode;
  poseDirty = true;
  markShadowDirty();
  refreshPalette(0);
  renderCatalog();
  renderInspector();
  focusCurrentSelection(false);
}

function selectMuscleGroup(groupId, headBase = null, focusCam = true) {
  const grp = FITNESS_MUSCLE_MAP[groupId];
  if (!grp) return;
  state.selectedGroupId = groupId;
  state.selectedHeadBase = headBase;
  state.customStructureBase = null;
  // Auto-peel superficial covering muscles whenever user selects a deep/small muscle!
  state.peelSuperficial = Boolean(grp.coveredBy && grp.coveredBy.length > 0);
  state.demoActive = false;
  state.demoPlaying = false;
  state.demoPhase = 0.25;
  currentPhaseMode = 'static';

  if (state.mode !== 'anatomy') {
    setMode('anatomy');
  } else {
    if (poseSolver) poseSolver.resetToRest();
    poseDirty = true;
    markShadowDirty();
    refreshPalette(0);
    renderCatalog();
    renderInspector();
    if (focusCam) focusCurrentSelection(false);
  }
}

function selectAnyStructure(struct) {
  const grp = BASE_TO_GROUP[struct.base];
  if (grp) {
    const matchingHead = grp.heads.find((h) => h.base === struct.base);
    selectMuscleGroup(grp.id, grp.heads.length > 1 && matchingHead ? matchingHead.base : null, false);
    return;
  }
  state.customStructureBase = struct.base;
  state.peelSuperficial = false;
  state.demoActive = false;
  state.demoPlaying = false;
  currentPhaseMode = 'static';
  if (state.mode !== 'anatomy') {
    setMode('anatomy');
  } else {
    if (poseSolver) poseSolver.resetToRest();
    poseDirty = true;
    markShadowDirty();
    refreshPalette(0);
    renderCatalog();
    renderInspector();
  }
}

// --- Left Catalog & Right Inspector Rendering ---
function renderCatalog() {
  const q = state.searchQuery.trim().toLowerCase();
  const reg = state.regionFilter;
  let html = '';

  if (state.mode === 'anatomy') {
    const filtered = FITNESS_MUSCLES.filter((m) => {
      if (reg === 'small') {
        if (!m.isSmall) return false;
      } else if (reg !== 'all' && m.region !== reg) {
        return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.enName.toLowerCase().includes(q) ||
        m.heads.some((h) => h.name.toLowerCase().includes(q) || h.enName.toLowerCase().includes(q))
      );
    });

    if (!filtered.length) {
      html = `<div class="empty-msg">未找到匹配肌群，也可直接在 3D 模型上点击任意肌肉查看。</div>`;
    } else {
      for (const m of filtered) {
        const active = !state.customStructureBase && m.id === state.selectedGroupId ? 'active' : '';
        const headTags =
          m.heads.length > 1
            ? `<div class="cat-heads">${m.heads.map((h) => `<span class="cat-head-tag">${h.name.split('·')[0].split('（')[0].trim()}</span>`).join('')}</div>`
            : '';
        const smallChip = m.coveredBy
          ? `<span class="cat-badge small">可剥离深层</span>`
          : `<span class="cat-badge">${m.regionLabel}</span>`;
        html += `
          <div class="cat-card ${active}" data-group-id="${m.id}">
            <div class="cat-row">
              <div class="cat-title-wrap">
                <span class="cat-dot" style="background:${m.accentHex};box-shadow:0 0 8px ${m.accentHex}88"></span>
                <span class="cat-name">${m.name}</span>
              </div>
              ${smallChip}
            </div>
            <div class="cat-sub">${m.enName}</div>
            ${headTags}
          </div>`;
      }
    }
  } else {
    const filtered = RIGGED_EXERCISES.filter((ex) => {
      if (reg === 'small') {
        const g = FITNESS_MUSCLE_MAP[ex.primaryMuscleGroup];
        if (!g?.isSmall && ex.id !== 'face_pull' && ex.id !== 'lateral_raise') return false;
      } else if (reg !== 'all' && ex.region !== reg) {
        return false;
      }
      if (!q) return true;
      return ex.name.toLowerCase().includes(q) || ex.enName.toLowerCase().includes(q) || ex.type.toLowerCase().includes(q);
    });

    if (!filtered.length) {
      html = `<div class="empty-msg">未找到匹配动作</div>`;
    } else {
      for (const ex of filtered) {
        const active = ex.id === state.selectedExerciseId ? 'active' : '';
        const prim = FITNESS_MUSCLE_MAP[ex.primaryMuscleGroup];
        const tag = ex.source === 'procedural' ? (ex.prop ? '器械模拟' : '标准模拟') : ex.prop ? '含3D单杠' : '动捕动作';
        html += `
          <div class="cat-card ${active}" data-exercise-id="${ex.id}">
            <div class="cat-row">
              <div class="cat-title-wrap">
                <span class="cat-dot" style="background:${prim ? prim.accentHex : '#06b6d4'}"></span>
                <span class="cat-name">${ex.name}</span>
              </div>
              <span class="cat-badge">${tag}</span>
            </div>
            <div class="cat-sub">${ex.type} · ${ex.equipmentLabel}</div>
          </div>`;
      }
    }
  }

  dom.catalogList.innerHTML = html;
}

function buildClipStrainSVG() {
  if (!exerciseStrainProfile) return '';
  const { strains, minS, maxS } = exerciseStrainProfile;
  const span = Math.max(0.001, maxS - minS);
  const w = 280, h = 86, padL = 10, padR = 10, padT = 12, padB = 18;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const pts = [];
  for (let i = 0; i < strains.length; i++) {
    const u = i / (strains.length - 1);
    const val = 1 - (strains[i] - minS) / span;
    const x = padL + u * plotW;
    const y = padT + (1 - val) * plotH;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const linePath = 'M ' + pts.join(' L ');
  const areaPath = `${linePath} L ${(padL + plotW).toFixed(1)},${(padT + plotH).toFixed(1)} L ${padL},${(padT + plotH).toFixed(1)} Z`;

  return `
    <svg viewBox="0 0 ${w} ${h}" id="strainSvg">
      <defs>
        <linearGradient id="sGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#06b6d4" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#a855f7" stop-opacity="0.06"/>
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.22)" stroke-width="1"/>
      <line x1="${padL}" y1="${padT + plotH * 0.5}" x2="${padL + plotW}" y2="${padT + plotH * 0.5}" stroke="rgba(148,163,184,0.12)" stroke-dasharray="3 3" stroke-width="1"/>
      <path d="${areaPath}" fill="url(#sGrad)"/>
      <path d="${linePath}" fill="none" stroke="#22d3ee" stroke-width="2.2" stroke-linecap="round"/>
      <line id="chartPlayheadLine" x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#a855f7" stroke-width="1.3" stroke-dasharray="2 2"/>
      <circle id="chartPlayheadDot" cx="${padL}" cy="${padT + plotH * 0.5}" r="4.5" fill="#67e8f9" stroke="#0f172a" stroke-width="1.5"/>
      <text x="${padL}" y="${h - 4}" fill="#64748b" font-size="9.5">0% 起始</text>
      <text x="${w * 0.5}" y="${h - 4}" text-anchor="middle" fill="#64748b" font-size="9.5">高点=向心短缩 · 低点=拉伸</text>
      <text x="${w - padR}" y="${h - 4}" text-anchor="end" fill="#64748b" font-size="9.5">100%</text>
    </svg>`;
}

function renderInspector() {
  if (state.mode === 'anatomy') {
    if (state.customStructureBase && meta) {
      const s = meta.structures.find((x) => x.base === state.customStructureBase);
      if (s) {
        const zhName = getMuscleZhName(s.base, s.names.en);
        dom.activeContextText.textContent = `${zhName} · 3D 表面力线`;
        dom.inspectorContent.innerHTML = `
          <div class="insp-hero">
            <div class="insp-title-row">
              <h2 class="insp-title">${zhName}</h2>
              <span class="insp-tag">医学解剖结构</span>
            </div>
            <div class="insp-en">${s.names.en} · <em>${s.names.la || ''}</em></div>
          </div>
          <div class="insp-section">
            <div class="insp-sec-title"><span>3D 实时表面力线分析</span></div>
            <p class="body-copy">已直接基于 BodyParts3D 真实高精度肌肉网格自动提取该肌束中心表面力线，青色箭头显示收缩牵拉方向。</p>
            <div class="cue-box">💡 提示：切换到左侧「小肌群/深层」标签可一键剥离表层覆盖肌并交互试动常见深层小肌！</div>
          </div>
          <div class="insp-section">
            <div class="insp-sec-title"><span>解剖元数据</span></div>
            <div class="oi-grid">
              <div class="oi-card"><span class="oi-label">拉丁解剖学名</span><span class="oi-text">${s.names.la || s.names.en}</span></div>
              <div class="oi-card insertion"><span class="oi-label">所属解剖肌群 / FMA 编号</span><span class="oi-text">${s.group || 'skeletal_muscle'} · ${(s.fma || []).join(', ')}</span></div>
            </div>
          </div>`;
        return;
      }
    }

    const m = FITNESS_MUSCLE_MAP[state.selectedGroupId];
    if (!m) return;

    const activeHead = state.selectedHeadBase ? m.heads.find((h) => h.base === state.selectedHeadBase) : null;
    dom.activeContextText.textContent = `${m.name} · ${activeHead ? activeHead.name : state.peelSuperficial ? '已剥离表层' : '表面力线观测'}`;

    const headPills =
      m.heads.length > 1
        ? `<div class="head-pills">
            <button class="head-pill ${!state.selectedHeadBase ? 'active' : ''}" data-head-base="">全部束 (${m.heads.length})</button>
            ${m.heads.map((h) => `<button class="head-pill ${state.selectedHeadBase === h.base ? 'active' : ''}" data-head-base="${h.base}">${h.name}</button>`).join('')}
          </div>`
        : '';

    // Surgical Peel Toggle Button for deep/small muscles!
    const peelControl = m.coveredBy && m.coveredBy.length > 0
      ? `<button class="peel-btn ${state.peelSuperficial ? 'active' : ''}" id="togglePeelBtn">
          ${state.peelSuperficial ? '✓ 已剥离表层遮挡肌（点击还原）' : '切开 / 剥离表层遮挡肌'}
        </button>`
      : '';

    // Interactive Single-Muscle Functional Action Lab Card!
    const demoCard = m.demoAction
      ? `<div class="insp-section demo-card">
          <div class="insp-sec-title">
            <span>单肌主功能交互试动</span>
            <span class="demo-phase-tag" id="demoPhaseTag">${state.demoActive ? (currentPhaseMode === 'eccentric' ? '离心拉长' : '向心收缩') : '静止解剖位'}</span>
          </div>
          <div class="demo-controls">
            <button class="demo-btn ${state.demoPlaying ? 'playing' : ''}" id="demoPlayBtn">
              ${state.demoPlaying ? '❚❚ 暂停试动' : `▶ 试动：${m.demoAction.label}`}
            </button>
            <button class="demo-reset-btn" id="demoResetBtn" title="复位至标准站姿">↺ 复位</button>
          </div>
          <div class="demo-slider-wrap">
            <input type="range" id="demoSlider" min="0" max="1000" value="${Math.round((state.demoActive ? 0.5 - 0.5 * Math.cos(state.demoPhase * Math.PI * 2) : 0) * 1000)}" aria-label="关节活动进度" />
            <div class="demo-ticks"><span>起始伸展</span><span>发力中段</span><span>顶峰收缩</span></div>
          </div>
        </div>`
      : '';

    const recCards = (m.recommendedExercises || [])
      .map((exId) => RIGGED_EXERCISE_MAP[exId])
      .filter(Boolean)
      .map(
        (ex) => `
        <button class="rec-ex-btn" data-launch-exercise="${ex.id}">
          <div class="rec-ex-info">
            <span class="rec-ex-name">${ex.name}</span>
            <span class="rec-ex-meta">${ex.type} · ${ex.equipmentLabel}</span>
          </div>
          <span class="rec-ex-play">▶ 3D演示</span>
        </button>`
      )
      .join('');

    dom.inspectorContent.innerHTML = `
      <div class="insp-hero">
        <div class="insp-title-row">
          <h2 class="insp-title">${m.name}</h2>
          <span class="insp-tag ${m.isSmall ? 'small' : ''}">${m.regionLabel}</span>
        </div>
        <div class="insp-en">${m.enName}</div>
        ${headPills}
        ${peelControl}
      </div>

      ${demoCard}

      <div class="insp-section">
        <div class="insp-sec-title">
          <span>起止点与骨骼锚定</span>
          <span style="color:var(--text-muted);font-weight:500">Origin → Insertion</span>
        </div>
        <div class="oi-grid">
          <div class="oi-card">
            <span class="oi-label">● 起点 Origin（相对固定端）</span>
            <span class="oi-text">${m.originText}</span>
          </div>
          <div class="oi-card insertion">
            <span class="oi-label">◆ 止点 Insertion（被牵拉端）</span>
            <span class="oi-text">${m.insertionText}</span>
          </div>
        </div>
      </div>

      <div class="insp-section">
        <div class="insp-sec-title"><span>肌纤维走向与力线法则</span></div>
        <p class="body-copy">${m.fiberDirection}</p>
        <div class="action-tags">${m.actions.map((a) => `<span class="action-tag">${a}</span>`).join('')}</div>
        <div class="cue-box">💡 <strong>健身力线法则：</strong>${m.biomechCue}</div>
      </div>

      <div class="insp-section">
        <div class="insp-sec-title"><span>关联 3D 动作演示</span></div>
        <div class="rec-ex-list">${recCards}</div>
      </div>`;
  } else {
    const ex = RIGGED_EXERCISE_MAP[state.selectedExerciseId];
    if (!ex) return;

    dom.activeContextText.textContent = `${ex.name} · 实时力线分析`;
    const info = getActiveSelectionInfo();

    const list = [];
    if (info.recruitByBase) {
      for (const [base, rec] of info.recruitByBase.entries()) {
        list.push({
          base,
          role: rec.role,
          roleLabel: rec.role === 'drives' ? '主动肌' : rec.role === 'assists' ? '协同肌' : '稳定肌',
          roleCls: rec.role === 'drives' ? 'agonist' : rec.role === 'assists' ? 'synergist' : 'stabilizer',
          weight: rec.weight,
          name: getMuscleZhName(base, rec.struct.names.en),
        });
      }
    }
    const roleOrder = { drives: 0, assists: 1, holds: 2 };
    list.sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || b.weight - a.weight);

    const recruitRows = list
      .slice(0, 12)
      .map(
        (r) => `
        <div class="recruit-row" data-inspect-base="${r.base}">
          <div class="recruit-top">
            <span><span class="recruit-role ${r.roleCls}">${r.roleLabel}</span>${r.name}</span>
            <span class="recruit-pct">${Math.round(r.weight * 100)}%</span>
          </div>
          <div class="recruit-track">
            <div class="recruit-fill ${r.roleCls}" style="width:${Math.round(r.weight * 100)}%"></div>
          </div>
        </div>`
      )
      .join('');

    dom.inspectorContent.innerHTML = `
      <div class="insp-hero">
        <div class="insp-title-row">
          <h2 class="insp-title">${ex.name}</h2>
          <span class="insp-tag" style="background:rgba(6,182,212,0.18);color:#67e8f9;border-color:rgba(6,182,212,0.4)">${ex.type}</span>
        </div>
        <div class="insp-en">${ex.enName} · ${ex.equipmentLabel}</div>
      </div>

      <div class="insp-section">
        <div class="insp-sec-title">
          <span>真实肌纤维伸缩曲线（3D实测）</span>
          <span style="color:#67e8f9;font-weight:600" id="liveStrainVal">肌长 0.0%</span>
        </div>
        <div class="oi-card" style="border-left-color:#38bdf8">
          <span class="oi-label">${ex.resistanceDir[1] > 0.35 ? '↑' : Math.abs(ex.resistanceDir[2]) > 0.35 ? '←' : '↓'} 外力阻力与生物力学链</span>
          <span class="oi-text">${ex.resistanceLabel}</span>
        </div>
        <div class="chart-box">${buildClipStrainSVG()}</div>
      </div>

      <div class="insp-section">
        <div class="insp-sec-title">
          <span>参与肌群热力募集（共 ${list.length} 束）</span>
          <span style="color:var(--text-muted);font-weight:500">点击切入解剖</span>
        </div>
        <div class="recruit-group">${recruitRows}</div>
      </div>

      <div class="insp-section">
        <div class="insp-sec-title"><span>动作力线要点与代偿预警</span></div>
        <ul class="cue-list">${ex.cues.map((c) => `<li>${c}</li>`).join('')}</ul>
        <div class="mistake-box">⚠️ ${ex.mistakes}</div>
      </div>`;
  }
}

// --- Live 3D Pin Projection with De-Overlap ---
function update3DPins() {
  if (!state.layers.pins || !forceEngine) {
    dom.pinsLayer.innerHTML = '';
    return;
  }

  const rect = dom.canvas.getBoundingClientRect();
  const pins = [];
  const proj = new THREE.Vector3();

  for (let i = 0; i < forceEngine.livePins.length; i++) {
    const p = forceEngine.livePins[i];
    proj.copy(p.worldPos).project(camera);
    if (proj.z >= -1 && proj.z <= 1 && Math.abs(proj.x) <= 1.15 && Math.abs(proj.y) <= 1.15) {
      pins.push({
        x: (proj.x * 0.5 + 0.5) * rect.width,
        y: (1 - (proj.y * 0.5 + 0.5)) * rect.height,
        cls: p.cls,
        text: p.text,
      });
    }
  }

  // Screen-space collision de-overlap
  pins.sort((a, b) => a.y - b.y);
  for (let i = 1; i < pins.length; i++) {
    for (let j = 0; j < i; j++) {
      const dx = Math.abs(pins[i].x - pins[j].x);
      const dy = pins[i].y - pins[j].y;
      if (dx < 142 && dy < 28) {
        pins[i].y = pins[j].y + 28;
      }
    }
  }

  while (dom.pinsLayer.children.length > pins.length) {
    dom.pinsLayer.removeChild(dom.pinsLayer.lastChild);
  }
  while (dom.pinsLayer.children.length < pins.length) {
    const el = document.createElement('div');
    el.className = 'pin-3d';
    el.innerHTML = '<span class="pin-dot"></span><span class="pin-text"></span>';
    dom.pinsLayer.appendChild(el);
  }

  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    const el = dom.pinsLayer.children[i];
    el.className = `pin-3d ${p.cls}`;
    el.style.left = `${p.x.toFixed(1)}px`;
    el.style.top = `${p.y.toFixed(1)}px`;
    el.querySelector('.pin-text').textContent = p.text;
  }
}

// --- Clean Clutter-Free Active Cells List ---
function getActiveForceCells() {
  if (!paletteEngine) return [];
  const info = getActiveSelectionInfo();
  const out = [];

  if (state.mode === 'movement' && info.recruitByBase) {
    // Hero primary driver on both sides + top 1 secondary driver on left side only (zero clutter!)
    const heroBase = info.ex.primaryBase;
    const heroCells = paletteEngine.cellsByBase.get(heroBase) || [];
    for (const c of heroCells) {
      const st = paletteEngine.structuresByCell.get(c);
      out.push({
        cell: c,
        role: 'primary',
        showPins: st?.side === 'left',
        label: getMuscleZhName(heroBase, st?.names.en),
      });
    }

    const secondary = [...info.recruitByBase.values()]
      .filter((r) => r.role === 'drives' && r.base !== heroBase)
      .sort((a, b) => b.weight - a.weight)[0];
    if (secondary) {
      const sCells = paletteEngine.cellsByBase.get(secondary.base) || [];
      const leftCell = sCells.find((c) => paletteEngine.structuresByCell.get(c)?.side === 'left');
      if (leftCell !== undefined) {
        out.push({ cell: leftCell, role: 'secondary', showPins: false });
      }
    }
    return out;
  }

  // Anatomy mode: 1 crisp centerline trajectory per selected head (left pinned, right mirrored)
  let pinnedOnce = false;
  for (const base of info.selectedBases) {
    const cells = paletteEngine.cellsByBase.get(base) || [];
    for (const c of cells) {
      const st = paletteEngine.structuresByCell.get(c);
      const isLeft = st?.side === 'left';
      const showPins = isLeft && !pinnedOnce;
      if (showPins) pinnedOnce = true;
      out.push({
        cell: c,
        role: 'primary',
        showPins,
        label: getMuscleZhName(base, st?.names.en),
      });
    }
  }
  return out;
}

// --- Ultra-Fast < 0.3ms GPU 1x1 Pixel Color-ID Picking (handles peeled alphaTest pass-through!) ---
function pickAt(clientX, clientY) {
  if (!meshMuscles || !paletteEngine || !pickRT || !pickMat) return null;
  const rect = dom.canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  const cx = clientX - rect.left;
  const cy = clientY - rect.top;
  if (cx < 0 || cy < 0 || cx >= rect.width || cy >= rect.height) return null;

  // Save state
  const prevMat = meshMuscles.material;
  const prevTM = renderer.toneMapping;
  const prevRT = renderer.getRenderTarget();
  const prevBonesVis = meshBones ? meshBones.visible : false;
  const prevConnVis = meshConnective ? meshConnective.visible : false;
  const prevShellVis = meshShell ? meshShell.visible : false;
  const prevForceVis = forceEngine.group.visible;
  const prevPropsVis = gymProps ? gymProps.group.visible : false;
  const prevBarVis = pullupBarProp ? pullupBarProp.visible : false;
  const prevFloorVis = floorGroup ? floorGroup.visible : false;

  // Isolate muscles with Pick-ID texture
  meshMuscles.material = pickMat;
  if (meshBones) meshBones.visible = false;
  if (meshConnective) meshConnective.visible = false;
  if (meshShell) meshShell.visible = false;
  forceEngine.group.visible = false;
  if (gymProps) gymProps.group.visible = false;
  if (pullupBarProp) pullupBarProp.visible = false;
  if (floorGroup) floorGroup.visible = false;

  camera.setViewOffset(rect.width, rect.height, cx, cy, 1, 1);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(pickRT);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.readRenderTargetPixels(pickRT, 0, 0, 1, 1, pickPixel);

  // Restore state immediately
  renderer.setRenderTarget(prevRT);
  renderer.toneMapping = prevTM;
  camera.clearViewOffset();
  meshMuscles.material = prevMat;
  if (meshBones) meshBones.visible = prevBonesVis;
  if (meshConnective) meshConnective.visible = prevConnVis;
  if (meshShell) meshShell.visible = prevShellVis;
  forceEngine.group.visible = prevForceVis;
  if (gymProps) gymProps.group.visible = prevPropsVis;
  if (pullupBarProp) pullupBarProp.visible = prevBarVis;
  if (floorGroup) floorGroup.visible = prevFloorVis;

  if (pickPixel[3] < 128) return null;
  const cell = pickPixel[0] + (pickPixel[1] << 8);
  const st = paletteEngine.getStructureByCell(cell);
  return st && st.layer === 'muscles' ? st : null;
}

// --- Event Binding ---
function bindEvents() {
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.viewMode = btn.dataset.viewmode;
      document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      applyViewModeMaterials();
      refreshPalette(0);
    });
  });

  document.querySelectorAll('.chip-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const layer = btn.dataset.layer;
      state.layers[layer] = !state.layers[layer];
      btn.classList.toggle('active', state.layers[layer]);
      applyViewModeMaterials();
    });
  });

  document.getElementById('regionTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.region-tab');
    if (!btn) return;
    state.regionFilter = btn.dataset.region;
    document.querySelectorAll('.region-tab').forEach((b) => b.classList.toggle('active', b === btn));
    renderCatalog();
  });

  dom.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderCatalog();
  });

  dom.catalogList.addEventListener('click', (e) => {
    const card = e.target.closest('.cat-card');
    if (!card) return;
    if (card.dataset.groupId) selectMuscleGroup(card.dataset.groupId, null, true);
    else if (card.dataset.exerciseId) activateExercise(card.dataset.exerciseId);
    if (isMobileViewport()) closeMobileDrawers();
  });

  // Inspector delegations (heads, peel toggle, single-muscle demo lab, launch exercise)
  dom.inspectorContent.addEventListener('click', (e) => {
    const headBtn = e.target.closest('.head-pill');
    if (headBtn) {
      state.selectedHeadBase = headBtn.dataset.headBase || null;
      refreshPalette(0);
      renderInspector();
      return;
    }
    if (e.target.closest('#togglePeelBtn')) {
      state.peelSuperficial = !state.peelSuperficial;
      refreshPalette(0);
      markShadowDirty();
      renderInspector();
      return;
    }
    if (e.target.closest('#demoPlayBtn')) {
      state.demoActive = true;
      state.demoPlaying = !state.demoPlaying;
      renderInspector();
      if (isMobileViewport() && state.demoPlaying) closeMobileDrawers();
      return;
    }
    if (e.target.closest('#demoResetBtn')) {
      state.demoActive = false;
      state.demoPlaying = false;
      state.demoPhase = 0;
      currentPhaseMode = 'static';
      if (poseSolver) poseSolver.resetToRest();
      poseDirty = true;
      markShadowDirty();
      refreshPalette(0);
      renderInspector();
      return;
    }
    const exBtn = e.target.closest('[data-launch-exercise]');
    if (exBtn) {
      activateExercise(exBtn.dataset.launchExercise);
      if (isMobileViewport()) closeMobileDrawers();
      return;
    }
    const inspBase = e.target.closest('[data-inspect-base]');
    if (inspBase) {
      const base = inspBase.dataset.inspectBase;
      const st = meta.structures.find((x) => x.base === base);
      if (st) selectAnyStructure(st);
    }
  });

  dom.inspectorContent.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'demoSlider') {
      const frac = Number(e.target.value) / 1000;
      const m = FITNESS_MUSCLE_MAP[state.selectedGroupId];
      if (!m || !m.demoAction) return;
      state.demoActive = true;
      state.demoPlaying = false;
      state.demoPhase = Math.acos(1 - 2 * Math.max(0, Math.min(1, frac))) / (Math.PI * 2);
      currentPhaseMode = frac > 0.05 ? 'concentric' : 'static';
      poseSolver.applyBlendedPose(m.demoAction.poseA, m.demoAction.poseB, frac);
      poseDirty = true;
      markShadowDirty();
      const pb = document.getElementById('demoPlayBtn');
      if (pb) {
        pb.classList.remove('playing');
        pb.textContent = `▶ 试动：${m.demoAction.label}`;
      }
      const tag = document.getElementById('demoPhaseTag');
      if (tag) tag.textContent = `手动关节角度 ${Math.round(frac * 100)}%`;
    }
  });

  // Camera & Ergonomics toolbar
  document.querySelectorAll('.cam-btn[data-cam]').forEach((btn) => {
    btn.addEventListener('click', () => applyCameraPreset(btn.dataset.cam));
  });
  dom.dragRotateBtn.addEventListener('click', () => setDragTool('rotate'));
  dom.dragPanBtn.addEventListener('click', () => setDragTool('pan'));
  dom.zoomInBtn.addEventListener('click', () => zoomStep(0.78));
  dom.zoomOutBtn.addEventListener('click', () => zoomStep(1.28));
  dom.autoRotateBtn.addEventListener('click', () => {
    state.autoRotate = !state.autoRotate;
    controls.autoRotate = state.autoRotate;
    dom.autoRotateBtn.classList.toggle('active', state.autoRotate);
  });

  // Collapsible legend card (click card or floating orb to toggle)
  if (dom.legendCard) {
    dom.legendCard.addEventListener('click', () => {
      setLegendCollapsed(!state.legendCollapsed, true);
    });
    dom.legendCard.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        setLegendCollapsed(!state.legendCollapsed, true);
      }
    });
  }

  // Collapsible side drawers (desktop grid collapse / mobile slide-over & bottom sheet)
  dom.toggleLeftBtn.addEventListener('click', () => {
    if (isMobileViewport()) {
      if (state.mobileDrawer === 'left') closeMobileDrawers();
      else openMobileDrawer('left');
      return;
    }
    dom.workspace.classList.toggle('left-collapsed');
    updateToggleButtonStates();
    setTimeout(handleResize, 220);
  });
  dom.toggleRightBtn.addEventListener('click', () => {
    if (isMobileViewport()) {
      if (state.mobileDrawer === 'right') closeMobileDrawers();
      else openMobileDrawer('right');
      return;
    }
    dom.workspace.classList.toggle('right-collapsed');
    updateToggleButtonStates();
    setTimeout(handleResize, 220);
  });

  if (dom.drawerBackdrop) {
    dom.drawerBackdrop.addEventListener('click', closeMobileDrawers);
  }
  document.querySelectorAll('[data-close-drawer]').forEach((btn) => {
    btn.addEventListener('click', closeMobileDrawers);
  });
  if (dom.activeContextBadge) {
    dom.activeContextBadge.addEventListener('click', () => {
      if (isMobileViewport()) openMobileDrawer('right');
    });
  }

  // Movement Transport Bar
  dom.playPauseBtn.addEventListener('click', () => {
    state.playing = !state.playing;
    if (activeAction) activeAction.paused = !state.playing;
    dom.playPauseIcon.textContent = state.playing ? '❚❚' : '▶';
  });

  const speeds = [0.25, 0.5, 0.75, 1.0, 1.5];
  dom.speedBtn.textContent = '0.75x';
  dom.speedBtn.addEventListener('click', () => {
    const idx = (speeds.indexOf(state.speed) + 1) % speeds.length;
    state.speed = speeds[idx];
    dom.speedBtn.textContent = state.speed.toFixed(2).replace(/\.00$/, '.0').replace(/(\.\d)0$/, '$1') + 'x';
  });

  dom.phaseSlider.addEventListener('input', (e) => {
    state.playing = false;
    dom.playPauseIcon.textContent = '▶';
    state.repPhase = Number(e.target.value) / 1000;
    const ex = RIGGED_EXERCISE_MAP[state.selectedExerciseId];
    if (ex.source === 'clip' && activeAction && exerciseStrainProfile) {
      activeAction.paused = true;
      activeAction.time = state.repPhase * exerciseStrainProfile.duration;
      mixer.update(0);
    } else if (ex.source === 'procedural' && poseSolver) {
      const blend = 0.5 - 0.5 * Math.cos(state.repPhase * Math.PI * 2);
      poseSolver.applyBlendedPose(ex.poseA, ex.poseB, blend, ex.ikSpec);
      if (gymProps) gymProps.update(ex.prop, poseSolver);
    }
    poseDirty = true;
    markShadowDirty();
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (state.mode === 'movement') {
        dom.playPauseBtn.click();
      } else {
        const pb = document.getElementById('demoPlayBtn');
        if (pb) pb.click();
      }
    } else if (e.key === 'r' || e.key === 'R') {
      applyCameraPreset('reset');
    } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
      const sph = new THREE.Spherical().setFromVector3(offset);
      if (e.code === 'ArrowLeft') sph.theta -= 0.14;
      if (e.code === 'ArrowRight') sph.theta += 0.14;
      if (e.code === 'ArrowUp') sph.phi = Math.max(0.12, sph.phi - 0.12);
      if (e.code === 'ArrowDown') sph.phi = Math.min(Math.PI * 0.85, sph.phi + 0.12);
      offset.setFromSpherical(sph);
      camLerp = { pos: controls.target.clone().add(offset), tgt: controls.target.clone() };
    }
  });

  // Throttled GPU Hover, Click & Double-Click Focus on Canvas
  let downPos = { x: 0, y: 0 };
  let lastHoverPos = { x: -99, y: -99 };
  let isDragging = false;
  let lastHoverCheck = 0;

  dom.canvas.addEventListener('pointerdown', (e) => {
    isDragging = true;
    downPos = { x: e.clientX, y: e.clientY };
    dom.hoverTooltip.hidden = true;
  });

  dom.canvas.addEventListener('pointermove', (e) => {
    if (isDragging || e.pointerType === 'touch') return;
    const now = performance.now();
    if (now - lastHoverCheck < 75) return;
    if (Math.hypot(e.clientX - lastHoverPos.x, e.clientY - lastHoverPos.y) < 3) return;
    lastHoverCheck = now;
    lastHoverPos = { x: e.clientX, y: e.clientY };

    const st = pickAt(e.clientX, e.clientY);
    const prevBase = state.hoveredStructure?.base || null;
    const nextBase = st?.base || null;
    state.hoveredStructure = st;

    if (prevBase !== nextBase) refreshPalette(0);

    if (st) {
      const rect = dom.canvas.getBoundingClientRect();
      const grp = BASE_TO_GROUP[st.base];
      dom.canvas.style.cursor = 'pointer';
      dom.hoverTooltip.hidden = false;
      dom.hoverTooltip.style.left = `${e.clientX - rect.left}px`;
      dom.hoverTooltip.style.top = `${e.clientY - rect.top}px`;
      dom.htDot.style.background = grp ? grp.accentHex : '#22d3ee';
      dom.htName.textContent = getMuscleZhName(st.base, st.names.en);
      dom.htEn.textContent = st.names.en;
    } else {
      dom.canvas.style.cursor = state.dragTool === 'pan' ? 'move' : 'grab';
      dom.hoverTooltip.hidden = true;
    }
  });

  dom.canvas.addEventListener('pointerup', (e) => {
    isDragging = false;
    if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) < 5) {
      const st = pickAt(e.clientX, e.clientY);
      if (st) selectAnyStructure(st);
    }
  });

  dom.canvas.addEventListener('dblclick', (e) => {
    const st = pickAt(e.clientX, e.clientY);
    if (st) {
      selectAnyStructure(st);
      focusCurrentSelection(false);
    } else {
      applyCameraPreset('reset');
    }
  });

  dom.canvas.addEventListener('pointerleave', () => {
    if (state.hoveredStructure) {
      state.hoveredStructure = null;
      refreshPalette(0);
    }
    dom.hoverTooltip.hidden = true;
  });
}

// --- Main 60 FPS Animation Loop ---
const clock = new THREE.Clock();
let totalTime = 0;
let palettePulseTimer = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  totalTime += dt;

  // Smooth camera fly-to
  if (camLerp) {
    const f = 1 - Math.exp(-8.5 * dt);
    camera.position.lerp(camLerp.pos, f);
    controls.target.lerp(camLerp.tgt, f);
    if (camera.position.distanceTo(camLerp.pos) < 0.004 && controls.target.distanceTo(camLerp.tgt) < 0.004) {
      camLerp = null;
    }
  }
  controls.update();

  let resistanceAnchor = null;
  let resistanceDir = null;

  if (state.mode === 'movement' && exerciseStrainProfile) {
    const ex = RIGGED_EXERCISE_MAP[state.selectedExerciseId];
    if (state.playing) {
      if (ex.source === 'clip' && activeAction) {
        mixer.update(dt * state.speed);
        const dur = Math.max(0.001, exerciseStrainProfile.duration);
        state.repPhase = (activeAction.time % dur) / dur;
      } else {
        // Smooth ~3.4s procedural rep cycle
        state.repPhase = (state.repPhase + (dt * state.speed) / 3.4) % 1.0;
        const blend = 0.5 - 0.5 * Math.cos(state.repPhase * Math.PI * 2);
        poseSolver.applyBlendedPose(ex.poseA, ex.poseB, blend, ex.ikSpec);
        if (gymProps) gymProps.update(ex.prop, poseSolver);
      }
      dom.phaseSlider.value = Math.round(state.repPhase * 1000);
      poseDirty = true;
      markShadowDirty();
    }

    const pInfo = getPhaseFromProfile(exerciseStrainProfile, state.repPhase);
    currentPhaseMode = pInfo.phaseMode;

    // Update phase badge & SVG playhead
    if (currentPhaseMode === 'concentric') {
      dom.phaseBadge.textContent = '向心收缩 Concentric';
      dom.phaseBadge.className = 'phase-badge';
    } else if (currentPhaseMode === 'eccentric') {
      dom.phaseBadge.textContent = '离心拉长 Eccentric';
      dom.phaseBadge.className = 'phase-badge eccentric';
    } else {
      dom.phaseBadge.textContent = '顶峰 / 转换 Isometric';
      dom.phaseBadge.className = 'phase-badge peak';
    }

    const strainPct = (pInfo.strain * 100).toFixed(1);
    const sign = pInfo.strain > 0 ? '+' : '';
    dom.telemetryInline.textContent = `${ex.jointName} · 主肌长度 ${sign}${strainPct}%`;

    const sv = document.getElementById('liveStrainVal');
    if (sv) sv.textContent = `实测肌长 ${sign}${strainPct}%`;

    const dot = document.getElementById('chartPlayheadDot');
    const line = document.getElementById('chartPlayheadLine');
    if (dot && line) {
      const padL = 10, padR = 10, padT = 12, padB = 18;
      const plotW = 280 - padL - padR;
      const plotH = 86 - padT - padB;
      const x = padL + state.repPhase * plotW;
      const y = padT + (1 - pInfo.normContraction) * plotH;
      dot.setAttribute('cx', x.toFixed(1));
      dot.setAttribute('cy', y.toFixed(1));
      dot.setAttribute('fill', currentPhaseMode === 'eccentric' ? '#c084fc' : '#67e8f9');
      line.setAttribute('x1', x.toFixed(1));
      line.setAttribute('x2', x.toFixed(1));
    }

    palettePulseTimer += dt;
    if (lastRenderedPhaseMode !== currentPhaseMode || palettePulseTimer > 0.14) {
      lastRenderedPhaseMode = currentPhaseMode;
      palettePulseTimer = 0;
      refreshPalette(0.5 + 0.5 * Math.sin(totalTime * 4.5));
    }

    // Offset resistance vector neatly beside torso
    const spine = poseSolver.bones.get('spine_03') || poseSolver.bones.get('pelvis');
    if (spine) {
      resistanceAnchor = new THREE.Vector3();
      spine.getWorldPosition(resistanceAnchor);
      resistanceAnchor.x -= 0.34;
      resistanceDir = ex.resistanceDir;
    }
  } else if (state.demoActive && state.demoPlaying) {
    // Interactive Single-Muscle Functional Demo Loop inside Anatomy Mode!
    const m = FITNESS_MUSCLE_MAP[state.selectedGroupId];
    if (m && m.demoAction) {
      const prevFrac = 0.5 - 0.5 * Math.cos(state.demoPhase * Math.PI * 2);
      state.demoPhase = (state.demoPhase + dt * 0.38) % 1.0;
      const nextFrac = 0.5 - 0.5 * Math.cos(state.demoPhase * Math.PI * 2);
      currentPhaseMode = nextFrac >= prevFrac ? 'concentric' : 'eccentric';
      poseSolver.applyBlendedPose(m.demoAction.poseA, m.demoAction.poseB, nextFrac);
      poseDirty = true;
      markShadowDirty();

      const sl = document.getElementById('demoSlider');
      if (sl) sl.value = Math.round(nextFrac * 1000);
      const tag = document.getElementById('demoPhaseTag');
      if (tag) {
        tag.textContent = currentPhaseMode === 'eccentric' ? '离心拉长 Eccentric' : '向心收缩 Concentric';
        tag.className = 'demo-phase-tag ' + currentPhaseMode;
      }
    }
  }

  // Update Zero-GC Pooled Skin-Tight Force Lines
  if (forceEngine && meshMuscles) {
    forceEngine.update({
      visible: state.layers.forceLines,
      xrayMode: state.viewMode === 'xray',
      activeCells: getActiveForceCells(),
      phaseMode: currentPhaseMode,
      time: totalTime,
      poseDirty,
      resistanceAnchor,
      resistanceDir,
    });
  }
  poseDirty = false;

  renderer.render(scene, camera);
  update3DPins();
}

// --- Offline PWA Registration, Install Prompt & Auto-Update Notification ---
function initPWA() {
  const installBtn = document.getElementById('installAppBtn');
  const toast = document.getElementById('pwaToast');
  const toastText = document.getElementById('pwaToastText');
  const toastBtn = document.getElementById('pwaToastBtn');
  const toastClose = document.getElementById('pwaToastClose');
  const modal = document.getElementById('iosInstallModal');
  const modalClose = document.getElementById('pwaModalClose');

  let deferredPrompt = null;
  let waitingWorker = null;
  let refreshing = false;
  let hideTimer = null;

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);

  const showToast = (msg, actionLabel = null, onAction = null, autoHideMs = 0) => {
    if (!toast || !toastText) return;
    if (hideTimer) clearTimeout(hideTimer);
    toastText.textContent = msg;
    if (toastBtn) {
      toastBtn.hidden = !actionLabel;
      toastBtn.textContent = actionLabel || '';
      toastBtn.onclick = onAction || null;
    }
    toast.hidden = false;
    if (autoHideMs > 0) {
      hideTimer = setTimeout(() => {
        toast.hidden = true;
      }, autoHideMs);
    }
  };

  if (toastClose) {
    toastClose.addEventListener('click', () => {
      if (hideTimer) clearTimeout(hideTimer);
      if (toast) toast.hidden = true;
    });
  }
  if (modalClose && modal) {
    modalClose.addEventListener('click', () => { modal.hidden = true; });
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.hidden = true;
    });
  }

  // Show manual install guide button on iOS Safari / mobile browsers not yet installed
  if (installBtn && !isStandalone && (isIOS || isMobile)) {
    installBtn.hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (installBtn && !isStandalone) installBtn.hidden = false;
  });

  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        try {
          await deferredPrompt.userChoice;
        } catch {
          // ignore
        }
        deferredPrompt = null;
        return;
      }
      if (modal) modal.hidden = false;
    });
  }

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    if (installBtn) installBtn.hidden = true;
    if (modal) modal.hidden = true;
    showToast('✓ 已安装 Muscle Atlas 3D，可从桌面离线启动', null, null, 3400);
  });

  // Register Service Worker for offline caching & one-click version updates
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  const promptUpdate = (worker) => {
    waitingWorker = worker;
    showToast('发现新版本，点击即可升级', '立即更新', () => {
      if (waitingWorker) waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    });
  };

  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((reg) => {
      if (reg.waiting) promptUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed') {
            if (navigator.serviceWorker.controller) {
              promptUpdate(nw);
            } else {
              showToast('✓ 离线 3D 模型已就绪，断网也可使用', null, null, 3200);
            }
          }
        });
      });
    })
    .catch((err) => {
      console.warn('[PWA] ServiceWorker register skipped:', err);
    });
}

// --- Bootstrap ---
window.addEventListener('DOMContentLoaded', async () => {
  cacheDom();
  initPWA();
  let savedLegend = null;
  try {
    savedLegend = localStorage.getItem(LEGEND_STORAGE_KEY);
  } catch {
    savedLegend = null;
  }
  setLegendCollapsed(savedLegend !== null ? savedLegend === '1' : window.innerWidth <= 1220, false);
  syncResponsiveUI();
  initThreeStudio();
  bindEvents();
  renderCatalog();
  renderInspector();
  try {
    await loadAnatomyAssets();
    renderInspector();
    animate();
  } catch (err) {
    console.error('Failed to initialize Muscle Atlas 3D:', err);
    dom.loadingText.textContent = `模型加载失败：${err.message}（请通过本地 HTTP 服务访问）`;
  }
});
