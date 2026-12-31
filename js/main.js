// Muscle Atlas 3D — Medical-Grade PBR Studio App Controller
// Features:
//  - 41 Exercises (35 Procedural Gym Machines/Apparatus + 6 Studio-Baked Clips) + Offline Blueprints & NSCA Form Norms
//  - 28 Major & Small/Deep Muscles with Interactive Superficial Layer Hiding & Single-Muscle Functional Demos
//  - Weekly Workout Planner with Smart Templates, Set Check-off, Rest Timer & 3D RP Volume Heatmap
//  - < 0.3ms GPU 1x1 Color-ID Picking + Zero-GC Force Lines + 1-Finger Pan / 2-Finger Rotate Touch Ergonomics

import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';

import {
  FITNESS_MUSCLES,
  FITNESS_MUSCLE_MAP,
  BASE_TO_GROUP,
  EXTRA_MUSCLE_ZH,
  MUSCLE_ZH_BY_BASE,
  SUPERFICIAL_LAYER_BASES,
  RIGGED_EXERCISES,
  RIGGED_EXERCISE_MAP,
} from './fitnessCatalog.js';
import { EXERCISE_FORM_GUIDES } from './formGuides.js';
import { getEquipmentGuideForExercise } from './equipmentGuides.js';
import {
  DAY_LABELS,
  GOAL_OPTIONS,
  EQUIPMENT_OPTIONS,
  VOLUME_LANDMARKS,
  generatePlan,
  computePlanVolume,
  computePlanRecovery,
  getBucketIdForBase,
  getExerciseReadinessInfo,
  loadPlannerState,
  savePlannerState,
  createBlankPlan,
  exportPlanJSON,
  importPlanJSON,
  makeWorkoutItem,
} from './planner.js';
import { PaletteEngine } from './paletteEngine.js';
import { ForceLineEngine } from './forceLines.js';
import { PoseSolver, GymPropsRig } from './poseSolver.js';

// Application State
const state = {
  mode: 'anatomy',                // 'anatomy' | 'movement' | 'planner'
  viewMode: 'full',               // 'full' | 'isolate' | 'xray'
  regionFilter: 'all',            // 'all' | 'small' | 'chest_shoulder' | 'back' | 'arms' | 'core' | 'lower'
  searchQuery: '',

  selectedGroupId: 'pectoralis_major',
  selectedHeadBase: null,
  selectedHeadId: null,
  customStructureBase: null,
  hoveredStructure: null,

  // Interactive superficial layer hiding state (works across ALL modes!)
  globalPeelDepth: 0,             // 0 = normal, 1 = peel SUPERFICIAL_LAYER_BASES
  autoPeeledBases: new Set(),     // active coveredBy set when viewing a deep muscle
  manualHiddenBases: new Set(),   // user-hidden superficial muscle bases
  manualShownBases: new Set(),    // explicit user-restored bases overriding global peel
  peelSuperficial: false,
  demoActive: false,
  demoPlaying: false,
  demoPhase: 0.25,                // 0..1 smooth oscillation cycle

  // Movement Mode state (41 Exercises)
  selectedExerciseId: 'bench_press',
  equipFilter: 'all',             // 'all' | 'machine' | 'cable' | 'barbell' | 'dumbbell' | 'bodyweight'
  movementTab: 'guide',           // 'guide' | 'biomech'
  playing: true,
  speed: 0.75,
  repPhase: 0.22,                 // 0..1
  forceDetail: 'focused',         // 'focused' | 'full'

  // Weekly Planner state
  plannerState: null,
  activeDayIndex: 0,
  plannerTab: 'workout',          // 'workout' | 'volume'
  plannerManageOpen: false,
  plannerHeatmapScope: 'week',    // 'week' | 'day'
  plannerSelectedBucketId: null,
  planNavContext: null,           // { dayIndex, itemIdx } | null
  pickerRegion: 'all',
  pickerQuery: '',
  pickerAddedThisSession: 0,

  // Theme & Built-in Rest Countdown Timer
  theme: 'dark',                  // 'dark' | 'light'
  restTimer: { remaining: 0, total: 0, intervalId: null, label: '' },

  // Ergonomics state (User-requested default: 1-finger/left-drag PAN, 2-finger/right-drag ROTATE!)
  dragTool: 'pan',                // 'pan' | 'rotate'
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
let studioLights = null;
let studioFloor = null;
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
  dom.legendBody = document.getElementById('legendBody');
  dom.pinsOrbBtn = document.getElementById('pinsOrbBtn');
  dom.depthPeelBtn = document.getElementById('depthPeelBtn');
  dom.hiddenLayersPill = document.getElementById('hiddenLayersPill');
  dom.hiddenLayersText = document.getElementById('hiddenLayersText');
  dom.forceDetailBtn = document.getElementById('forceDetailBtn');
  dom.panelHeader = document.querySelector('.panel-left .panel-header');
  dom.equipTabs = document.getElementById('equipTabs');
  dom.restTimerBar = document.getElementById('restTimerBar');
  dom.restTimerLabel = document.getElementById('restTimerLabel');
  dom.restTimerValue = document.getElementById('restTimerValue');
  dom.restTimerMinusBtn = document.getElementById('restTimerMinusBtn');
  dom.restTimerPlusBtn = document.getElementById('restTimerPlusBtn');
  dom.restTimerSkipBtn = document.getElementById('restTimerSkipBtn');
  dom.exercisePickerModal = document.getElementById('exercisePickerModal');
  dom.pickerModalClose = document.getElementById('pickerModalClose');
  dom.pickerModalSub = document.getElementById('pickerModalSub');
  dom.pickerSearchInput = document.getElementById('pickerSearchInput');
  dom.pickerFilterChips = document.getElementById('pickerFilterChips');
  dom.pickerExerciseList = document.getElementById('pickerExerciseList');
  dom.pickerAddedCount = document.getElementById('pickerAddedCount');
  dom.pickerDoneBtn = document.getElementById('pickerDoneBtn');
  dom.planGeneratorModal = document.getElementById('planGeneratorModal');
  dom.planGenClose = document.getElementById('planGenClose');
  dom.genGoalSelect = document.getElementById('genGoalSelect');
  dom.genDaysSelect = document.getElementById('genDaysSelect');
  dom.genEquipSelect = document.getElementById('genEquipSelect');
  dom.generatePlanBtn = document.getElementById('generatePlanBtn');
  dom.themeToggleBtn = document.getElementById('themeToggleBtn');
  dom.addToPlanModal = document.getElementById('addToPlanModal');
  dom.addPlanClose = document.getElementById('addPlanClose');
  dom.addPlanExerciseName = document.getElementById('addPlanExerciseName');
  dom.addPlanDaySelect = document.getElementById('addPlanDaySelect');
  dom.addPlanSets = document.getElementById('addPlanSets');
  dom.addPlanReps = document.getElementById('addPlanReps');
  dom.addPlanRest = document.getElementById('addPlanRest');
  dom.addPlanConfirmBtn = document.getElementById('addPlanConfirmBtn');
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
  return EXTRA_MUSCLE_ZH[base] || MUSCLE_ZH_BY_BASE[base] || fallbackEn || base;
}

function getShortMuscleZh(base) {
  return MUSCLE_ZH_BY_BASE[base] || EXTRA_MUSCLE_ZH[base] || base;
}

function getActivePlan() {
  if (!state.plannerState || !state.plannerState.plans.length) return null;
  return (
    state.plannerState.plans.find((p) => p.id === state.plannerState.activePlanId) ||
    state.plannerState.plans[0]
  );
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showAppNotice(msg, autoHideMs = 3200) {
  const toast = document.getElementById('pwaToast');
  const toastText = document.getElementById('pwaToastText');
  const toastBtn = document.getElementById('pwaToastBtn');
  if (!toast || !toastText) return;
  toastText.textContent = msg;
  if (toastBtn) toastBtn.hidden = true;
  toast.hidden = false;
  if (autoHideMs > 0) setTimeout(() => { toast.hidden = true; }, autoHideMs);
}

function persistPlanner() {
  if (!state.plannerState) return;
  const plan = getActivePlan();
  if (plan) plan.updatedAt = new Date().toISOString();
  const ok = savePlannerState(state.plannerState);
  if (!ok) showAppNotice('⚠️ 本地存储不可用或已满，当前修改可能未保存', 4200);
}

function getCurrentVolumeSummary() {
  const plan = getActivePlan();
  if (!plan) return null;
  const dayIdx = state.plannerHeatmapScope === 'day' ? state.activeDayIndex : null;
  return computePlanVolume(plan, RIGGED_EXERCISE_MAP, dayIdx);
}

function getCurrentRecoverySummary() {
  const plan = getActivePlan();
  if (!plan) return null;
  return computePlanRecovery(plan, RIGGED_EXERCISE_MAP, state.activeDayIndex);
}

function getExerciseReadiness(ex, rec) {
  return getExerciseReadinessInfo(ex, rec);
}

function getActiveCoveredBy(grp, headBase) {
  if (!grp) return [];
  if (headBase) {
    const head = grp.heads.find((h) => h.base === headBase);
    if (head && head.coveredBy && head.coveredBy.length > 0) return head.coveredBy;
  }
  return grp.coveredBy && grp.coveredBy.length > 0 ? grp.coveredBy : [];
}

function syncAutoPeelForSelection(grp, headBase) {
  state.autoPeeledBases.clear();
  const covered = getActiveCoveredBy(grp, headBase);
  if (covered.length > 0) {
    state.peelSuperficial = true;
    covered.forEach((b) => {
      state.manualShownBases.delete(b);
      state.autoPeeledBases.add(b);
    });
  } else {
    state.peelSuperficial = false;
  }
}

function getEffectivePeeledBases() {
  const out = new Set();
  if (state.globalPeelDepth === 1) {
    for (const b of SUPERFICIAL_LAYER_BASES) {
      if (!state.manualShownBases.has(b)) out.add(b);
    }
  }
  for (const b of state.autoPeeledBases) {
    if (!state.manualShownBases.has(b)) out.add(b);
  }
  for (const b of state.manualHiddenBases) out.add(b);
  return out;
}

function updateHiddenLayersUI() {
  const hiddenCount = getEffectivePeeledBases().size;
  if (dom.depthPeelBtn) dom.depthPeelBtn.classList.toggle('active', state.globalPeelDepth === 1);
  if (dom.hiddenLayersPill && dom.hiddenLayersText) {
    dom.hiddenLayersPill.hidden = hiddenCount === 0;
    dom.hiddenLayersText.textContent = `已隐藏 ${hiddenCount} 块上层肌`;
  }
}

function restoreAllHiddenLayers() {
  state.globalPeelDepth = 0;
  state.peelSuperficial = false;
  state.autoPeeledBases.clear();
  state.manualHiddenBases.clear();
  state.manualShownBases.clear();
  updateHiddenLayersUI();
  refreshPalette(0);
  markShadowDirty();
  renderInspector();
}

const PINS_STORAGE_KEY = 'muscle_atlas_pins_visible';
function setPinsVisible(visible, persist = true) {
  state.layers.pins = Boolean(visible);
  if (dom.pinsOrbBtn) {
    dom.pinsOrbBtn.classList.toggle('active', state.layers.pins);
    dom.pinsOrbBtn.setAttribute('aria-pressed', state.layers.pins ? 'true' : 'false');
    dom.pinsOrbBtn.setAttribute('title', state.layers.pins ? '点击一键隐藏 3D 力线文字标注' : '点击重新显示 3D 力线文字标注');
    const txtEl = dom.pinsOrbBtn.querySelector('.ptp-text');
    if (txtEl) txtEl.textContent = state.layers.pins ? '文字标注' : '已隐文字';
    else dom.pinsOrbBtn.textContent = state.layers.pins ? '文字标注' : '已隐文字';
  }
  const topChip = document.querySelector('.chip-toggle[data-layer="pins"]');
  if (topChip) topChip.classList.toggle('active', state.layers.pins);
  if (!state.layers.pins && dom.pinsLayer) dom.pinsLayer.innerHTML = '';
  if (persist) {
    try { localStorage.setItem(PINS_STORAGE_KEY, state.layers.pins ? '1' : '0'); } catch {}
  }
}

function renderLegend() {
  if (!dom.legendBody) return;
  if (state.mode === 'planner' && state.plannerHeatmapScope === 'recovery') {
    dom.legendBody.innerHTML = `
      <div class="legend-item"><span class="lg-swatch rec-ready"></span>完全恢复 · 今日可练</div>
      <div class="legend-item"><span class="lg-swatch rec-caution"></span>基本恢复 · 余 ≤12h（可轻练）</div>
      <div class="legend-item"><span class="lg-swatch rec-fatigued"></span>恢复中 · 建议避开</div>
      <div class="legend-item"><span class="lg-swatch vol-none"></span>辅助 / 未纳入统计</div>
    `;
  } else if (state.mode === 'planner') {
    dom.legendBody.innerHTML = `
      <div class="legend-item"><span class="lg-swatch vol-none"></span>0 组 · 未安排</div>
      <div class="legend-item"><span class="lg-swatch vol-low"></span>低于 MEV · 偏少</div>
      <div class="legend-item"><span class="lg-swatch vol-opt"></span>MEV–MAV · 黄金区</div>
      <div class="legend-item"><span class="lg-swatch vol-high"></span>MAV–MRV · 高负荷</div>
      <div class="legend-item"><span class="lg-swatch vol-excess"></span>超过 MRV · 易疲劳</div>
    `;
  } else {
    dom.legendBody.innerHTML = `
      <div class="legend-item"><span class="lg-swatch origin"></span>起点 Origin（固定端）</div>
      <div class="legend-item"><span class="lg-swatch insertion"></span>止点 Insertion（牵拉端）</div>
      <div class="legend-item"><span class="lg-swatch concentric"></span>向心收缩力线（止点→起点）</div>
      <div class="legend-item"><span class="lg-swatch eccentric"></span>离心拉长力线（受控回放）</div>
      <div class="legend-item"><span class="lg-swatch occluded"></span>深层/被遮挡段透视线</div>
    `;
  }
}

function formatTimer(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function playRestChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.38);
  } catch {}
}

function stopRestTimer() {
  if (state.restTimer.intervalId) {
    clearInterval(state.restTimer.intervalId);
    state.restTimer.intervalId = null;
  }
  state.restTimer.remaining = 0;
  if (dom.restTimerBar) dom.restTimerBar.hidden = true;
}

function startRestTimer(seconds, label = '组间休息') {
  stopRestTimer();
  const total = Math.max(10, Math.round(Number(seconds) || 90));
  state.restTimer.remaining = total;
  state.restTimer.total = total;
  state.restTimer.label = label;
  if (dom.restTimerBar) dom.restTimerBar.hidden = false;
  if (dom.restTimerLabel) dom.restTimerLabel.textContent = label;
  if (dom.restTimerValue) dom.restTimerValue.textContent = formatTimer(total);
  state.restTimer.intervalId = setInterval(() => {
    state.restTimer.remaining -= 1;
    if (state.restTimer.remaining <= 0) {
      stopRestTimer();
      playRestChime();
      if (dom.restTimerBar) {
        dom.restTimerLabel.textContent = '✓ 休息结束 · 开始下一组';
        dom.restTimerValue.textContent = '00:00';
        dom.restTimerBar.hidden = false;
        setTimeout(() => { if (!state.restTimer.intervalId && dom.restTimerBar) dom.restTimerBar.hidden = true; }, 3500);
      }
      return;
    }
    if (dom.restTimerValue) dom.restTimerValue.textContent = formatTimer(state.restTimer.remaining);
  }, 1000);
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

  // Apply user-preferred touch & mouse gesture swap: 1-finger/left-drag PAN, 2-finger/right-drag ROTATE!
  setDragTool(state.dragTool);

  // Three-Point Studio Medical Lighting
  const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.56);
  scene.add(hemiLight);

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

  studioLights = { hemi: hemiLight, key: keyLight, rim: rimLight, fill: fillLight };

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

  const rings = [];
  for (const r of [0.55, 1.1, 1.65]) {
    const ringGeo = new THREE.RingGeometry(r - 0.004, r + 0.004, 72);
    ringGeo.rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: r === 0.55 ? 0.28 : 0.14, depthWrite: false })
    );
    ring.position.y = 0.002;
    floorGroup.add(ring);
    rings.push(ring);
  }

  const gridHelper = new THREE.PolarGridHelper(1.65, 12, 3, 64, 0x1e3a5f, 0x17253d);
  gridHelper.position.y = 0.0015;
  gridHelper.material.transparent = true;
  gridHelper.material.opacity = 0.26;
  floorGroup.add(gridHelper);
  scene.add(floorGroup);

  studioFloor = { shadowFloor, disc, rings, grid: gridHelper };
  applyThemeToScene();

  // GPU 1x1 Picking RenderTarget
  pickRT = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    type: THREE.UnsignedByteType,
  });

  window.addEventListener('resize', handleResize);
}

const THEME_STORAGE_KEY = 'muscle_atlas_theme';

function applyThemeToScene() {
  const isLight = state.theme === 'light';
  if (scene) {
    scene.environmentIntensity = isLight ? 0.78 : 0.65;
  }
  if (studioLights) {
    studioLights.hemi.color.setHex(isLight ? 0xffffff : 0xdbeafe);
    studioLights.hemi.groundColor.setHex(isLight ? 0xcbd5e1 : 0x1e293b);
    studioLights.hemi.intensity = isLight ? 0.85 : 0.56;
    studioLights.key.intensity = isLight ? 1.55 : 1.82;
    studioLights.rim.color.setHex(isLight ? 0x93c5fd : 0x60a5fa);
    studioLights.rim.intensity = isLight ? 0.78 : 1.10;
    studioLights.fill.intensity = isLight ? 0.55 : 0.40;
  }
  if (studioFloor) {
    studioFloor.shadowFloor.material.opacity = isLight ? 0.20 : 0.45;
    studioFloor.disc.material.color.setHex(isLight ? 0xe6edf5 : 0x0b1220);
    studioFloor.disc.material.opacity = isLight ? 0.88 : 0.78;
    studioFloor.disc.material.roughness = isLight ? 0.92 : 0.85;
    studioFloor.rings.forEach((ring, idx) => {
      ring.material.color.setHex(isLight ? 0x0284c7 : 0x38bdf8);
      ring.material.opacity = isLight ? (idx === 0 ? 0.22 : 0.10) : (idx === 0 ? 0.28 : 0.14);
    });
    studioFloor.grid.material.opacity = isLight ? 0.16 : 0.26;
  }
  if (forceEngine) forceEngine.setTheme(state.theme);
  if (paletteEngine) paletteEngine.setTheme(state.theme);
}

function setTheme(theme, persist = true) {
  state.theme = theme === 'light' ? 'light' : 'dark';
  const isLight = state.theme === 'light';
  document.documentElement.dataset.theme = state.theme;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isLight ? '#eef3f9' : '#090d16');
  if (dom.themeToggleBtn) {
    dom.themeToggleBtn.textContent = isLight ? '🌙' : '☀';
    dom.themeToggleBtn.setAttribute('title', isLight ? '切换为夜间配色' : '切换为日间配色');
  }
  applyThemeToScene();
  if (paletteEngine) refreshPalette(0);
  markShadowDirty();
  if (persist) {
    try { localStorage.setItem(THEME_STORAGE_KEY, state.theme); } catch {}
  }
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
  applyThemeToScene();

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
  if (state.mode === 'planner') {
    const isRecMode = state.plannerHeatmapScope === 'recovery';
    const vol = isRecMode ? null : getCurrentVolumeSummary();
    const rec = isRecMode ? getCurrentRecoverySummary() : null;
    const selectedBases = new Set();
    if (state.plannerSelectedBucketId) {
      const b = VOLUME_LANDMARKS.find((x) => x.id === state.plannerSelectedBucketId);
      if (b) b.bases.forEach((base) => selectedBases.add(base));
    }
    const peeledBases = getEffectivePeeledBases();
    return {
      ex: null,
      recruitByBase: null,
      volumeByBase: vol ? vol.volumeByBase : null,
      recoveryByBase: rec ? rec.recoveryByBase : null,
      selectedBases,
      siblingBases: new Set(),
      peeledBases,
    };
  }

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
    const peeledBases = getEffectivePeeledBases();
    return { ex, recruitByBase, volumeByBase: null, selectedBases: new Set(), siblingBases: new Set(), peeledBases };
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
    }
  }
  const peeledBases = getEffectivePeeledBases();
  return { ex: null, recruitByBase: null, volumeByBase: null, selectedBases, siblingBases, peeledBases };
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
    volumeByBase: info.volumeByBase,
    recoveryByBase: info.recoveryByBase || null,
    phaseMode: currentPhaseMode,
    pulse,
  });
  updateHiddenLayersUI();
}

function applyProceduralPhase(ex, repPhase) {
  if (ex.poseBAlt) {
    const secondHalf = repPhase >= 0.5;
    const localU = secondHalf ? (repPhase - 0.5) * 2 : repPhase * 2;
    const blend = 0.5 - 0.5 * Math.cos(localU * Math.PI * 2);
    const pB = secondHalf ? ex.poseBAlt : ex.poseB;
    const ik = secondHalf ? (ex.ikSpecAlt || ex.ikSpec) : ex.ikSpec;
    poseSolver.applyBlendedPose(ex.poseA, pB, blend, ik);
    return;
  }
  const blend = 0.5 - 0.5 * Math.cos(repPhase * Math.PI * 2);
  poseSolver.applyBlendedPose(ex.poseA, ex.poseB, blend, ex.ikSpec);
}

// --- Pre-sample Strain Curve & Dynamic Auto-Camera Bounding Box (works for BOTH procedural & clip exercises!) ---
function computeExerciseProfile(exercise) {
  if (!forceEngine || !poseSolver) return null;
  const cells = paletteEngine.cellsByBase.get(exercise.primaryBase) || [];
  const prefSide = exercise.workingSide || 'left';
  const leftCell = cells.find((c) => paletteEngine.structuresByCell.get(c)?.side === prefSide) ?? cells[0];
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
      applyProceduralPhase(exercise, u);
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
  } else if (exercise.prop === 'dumbbells_incline_bench' || exercise.prop === 'dumbbells_high_bench') {
    box.expandByPoint(new THREE.Vector3(-0.48, 0.42, -0.18));
    box.expandByPoint(new THREE.Vector3(0.48, 1.56, 0.72));
  } else if (exercise.prop === 'barbell' || exercise.prop === 'barbell_back_squat' || exercise.prop === 'barbell_hip_thrust') {
    box.expandByPoint(new THREE.Vector3(-0.78, 0.45, -0.25));
    box.expandByPoint(new THREE.Vector3(0.78, 1.45, 0.35));
  } else if (exercise.prop === 'dip_bars') {
    box.expandByPoint(new THREE.Vector3(-0.38, 0.0, -0.28));
    box.expandByPoint(new THREE.Vector3(0.38, 1.85, 0.56));
  } else if (exercise.prop === 'cable_seated_row') {
    box.expandByPoint(new THREE.Vector3(-0.36, 0.0, -0.24));
    box.expandByPoint(new THREE.Vector3(0.36, 1.08, 0.92));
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
    // 1-finger / left-drag PAN, 2-finger / right-drag ROTATE + ZOOM
    controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    controls.touches.ONE = THREE.TOUCH.PAN;
    controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
  } else {
    // Optional classic swap: 1-finger / left-drag ROTATE, 2-finger / right-drag PAN + ZOOM
    controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
    controls.touches.ONE = THREE.TOUCH.ROTATE;
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
  }
  if (dom.dragRotateBtn) dom.dragRotateBtn.classList.toggle('active', tool === 'rotate');
  if (dom.dragPanBtn) dom.dragPanBtn.classList.toggle('active', tool === 'pan');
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
  if (dom.panelHeader) dom.panelHeader.style.display = '';
  if (dom.equipTabs) dom.equipTabs.hidden = newMode === 'anatomy';
  if (dom.searchInput) {
    dom.searchInput.placeholder =
      newMode === 'planner' ? '搜索动作直接加入当日计划...' : '搜索肌肉、小肌群或动作...';
  }

  if (newMode === 'anatomy' || newMode === 'planner') {
    if (mixer) mixer.stopAllAction();
    activeAction = null;
    exerciseStrainProfile = null;
    exerciseAutoCamera = null;
    state.demoActive = false;
    state.demoPlaying = false;
    if (newMode === 'anatomy') state.planNavContext = null;
    currentPhaseMode = 'static';
    if (pullupBarProp) pullupBarProp.visible = false;
    if (gymProps) gymProps.hideAll();
    if (poseSolver) poseSolver.resetToRest();
    poseDirty = true;
    markShadowDirty();
  } else {
    state.demoActive = false;
    state.demoPlaying = false;
    renderLegend();
    activateExercise(state.selectedExerciseId);
    return;
  }

  renderLegend();
  refreshPalette(0);
  renderCatalog();
  renderInspector();
  if (newMode === 'planner') {
    setCameraGoal(20, 10, 2.55, [0, 0.88, 0.08], false);
    if (isMobileViewport()) openMobileDrawer('right');
  } else {
    focusCurrentSelection(false);
  }
}

function activateExercise(exerciseId) {
  const ex = RIGGED_EXERCISE_MAP[exerciseId];
  if (!ex || !poseSolver) return;
  state.selectedExerciseId = exerciseId;
  state.mode = 'movement';
  state.autoPeeledBases.clear();
  state.peelSuperficial = false;
  dom.transportBar.hidden = false;
  if (dom.panelHeader) dom.panelHeader.style.display = '';
  if (dom.equipTabs) dom.equipTabs.hidden = false;
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    const active = btn.dataset.mode === 'movement';
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  renderLegend();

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
    const anchorT = ex.propAnchorT ?? 0;
    poseSolver.applyBlendedPose(ex.poseA, ex.poseB, anchorT, ex.ikSpec);
    if (gymProps) gymProps.lockStationaryProps(ex.prop, poseSolver, ex.id);
    applyProceduralPhase(ex, state.repPhase);
    if (gymProps) gymProps.update(ex.prop, poseSolver, ex.id);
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

function selectMuscleGroup(groupId, headBase = null, focusCam = true, headId = null) {
  const grp = FITNESS_MUSCLE_MAP[groupId];
  if (!grp) return;
  state.selectedGroupId = groupId;
  state.selectedHeadBase = headBase;
  state.selectedHeadId = headId || headBase || null;
  state.customStructureBase = null;
  // Auto-peel superficial covering muscles whenever user selects a deep/small muscle or head!
  syncAutoPeelForSelection(grp, headBase);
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
  if (state.mode === 'planner') {
    const bucket = VOLUME_LANDMARKS.find((b) => b.bases.includes(struct.base));
    if (bucket) {
      state.plannerSelectedBucketId = state.plannerSelectedBucketId === bucket.id ? null : bucket.id;
      if (state.plannerHeatmapScope === 'recovery' || state.plannerTab === 'recovery') {
        state.plannerTab = 'recovery';
        const rec = getCurrentRecoverySummary();
        const rb = rec?.bucketStatusById.get(bucket.id);
        if (rb) {
          const msg = rb.remainingH > 0
            ? `${rb.name}：还需约 ${rb.remainingH}h 恢复（${rb.readyDayLabel}可练）`
            : `${rb.name}：已完全恢复，今日可练`;
          showAppNotice(msg, 2400);
        }
      } else {
        state.plannerTab = 'volume';
        const vol = getCurrentVolumeSummary();
        const bInfo = vol?.buckets.find((x) => x.id === bucket.id);
        if (bInfo) {
          const sMap = { none: '未安排', low: '偏少', optimal: '黄金区', high: '高负荷', excess: '偏多' };
          showAppNotice(`${bucket.name}：${bInfo.sets.toFixed(1)} 组（${sMap[bInfo.status] || bInfo.status}）`, 2200);
        }
      }
      refreshPalette(0);
      renderInspector();
    }
    return;
  }
  const grp = BASE_TO_GROUP[struct.base];
  if (grp) {
    const matchingHead = grp.heads.find((h) => h.base === struct.base);
    selectMuscleGroup(grp.id, grp.heads.length > 1 && matchingHead ? matchingHead.base : null, false);
    return;
  }
  state.customStructureBase = struct.base;
  state.autoPeeledBases.clear();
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

// --- Left Quick-Add Exercise Bank (Planner Mode) ---
function renderPlannerLeft() {
  const plan = getActivePlan();
  const day = plan?.days[state.activeDayIndex];
  const rec = getCurrentRecoverySummary();
  const dayLabel = day ? `${DAY_LABELS[state.activeDayIndex]}（${escapeHtml(day.title)}）` : DAY_LABELS[state.activeDayIndex];
  const countInDay = {};
  if (day) {
    for (const it of day.items) countInDay[it.exerciseId] = (countInDay[it.exerciseId] || 0) + 1;
  }

  const q = state.searchQuery.trim().toLowerCase();
  const reg = state.regionFilter;
  const eqF = state.equipFilter;
  const filtered = RIGGED_EXERCISES.filter((ex) => {
    if (eqF !== 'all' && ex.equipmentType !== eqF) return false;
    if (reg === 'small') {
      const g = FITNESS_MUSCLE_MAP[ex.primaryMuscleGroup];
      if (!g?.isSmall && ex.id !== 'face_pull' && ex.id !== 'lateral_raise') return false;
    } else if (reg !== 'all' && ex.region !== reg) {
      return false;
    }
    if (!q) return true;
    return (
      ex.name.toLowerCase().includes(q) ||
      ex.enName.toLowerCase().includes(q) ||
      ex.type.toLowerCase().includes(q) ||
      ex.equipmentLabel.toLowerCase().includes(q)
    );
  });

  const rows = filtered.length
    ? filtered
        .map((ex) => {
          const prim = FITNESS_MUSCLE_MAP[ex.primaryMuscleGroup];
          const primZh = getShortMuscleZh(ex.primaryBase);
          const cnt = countInDay[ex.id] || 0;
          const rInfo = getExerciseReadiness(ex, rec);
          const recTag = rInfo
            ? rInfo.status === 'fatigued'
              ? `<span class="qadd-rec-tag fatigued" title="${escapeHtml(`${rInfo.isAux ? '辅助肌群' : '主动肌'}「${rInfo.name}」还需约 ${rInfo.remainingH}h 恢复`)}">${rInfo.isAux ? '辅肌' : ''}需休${rInfo.remainingH}h</span>`
              : rInfo.status === 'caution'
              ? `<span class="qadd-rec-tag caution" title="${escapeHtml(`${rInfo.isAux ? '辅助肌群' : '主动肌'}「${rInfo.name}」还需约 ${rInfo.remainingH}h 满血`)}">${rInfo.isAux ? '辅肌' : ''}余${rInfo.remainingH}h</span>`
              : `<span class="qadd-rec-tag ready">可练</span>`
            : '';
          return `
            <div class="qadd-card ${cnt > 0 ? 'in-day' : ''}">
              <div class="qadd-info">
                <div class="qadd-title-row">
                  <span class="cat-dot" style="background:${prim ? prim.accentHex : '#10b981'}"></span>
                  <span>${escapeHtml(ex.name)}</span>
                  ${cnt > 0 ? `<span class="qadd-count">已加×${cnt}</span>` : ''}
                </div>
                <div class="qadd-sub">${recTag} ${escapeHtml(primZh)} · ${escapeHtml(ex.equipmentLabel)}</div>
              </div>
              <div class="qadd-actions">
                <button type="button" class="qadd-3d-btn" data-qadd-preview="${ex.id}" title="在 3D 视图预览标准动作">3D</button>
                <button type="button" class="qadd-btn" data-qadd-ex="${ex.id}">＋ 加入</button>
              </div>
            </div>`;
        })
        .join('')
    : '<div class="empty-msg">未找到匹配动作</div>';

  return `
    <div class="qadd-header">
      <span>快速加入 → <strong>${dayLabel}</strong></span>
      <span style="color:var(--text-muted)">${filtered.length} 项</span>
    </div>
    <div class="qadd-list">${rows}</div>`;
}

let _lastCatalogKey = '';
function renderCatalog() {
  const nextKey = state.mode;
  const keepScroll = nextKey === _lastCatalogKey;
  const prevScroll = keepScroll ? dom.catalogList.scrollTop : 0;
  _lastCatalogKey = nextKey;

  if (state.mode === 'planner') {
    dom.catalogList.innerHTML = renderPlannerLeft();
    if (keepScroll) dom.catalogList.scrollTop = prevScroll;
    return;
  }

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
    const eqF = state.equipFilter;
    const filtered = RIGGED_EXERCISES.filter((ex) => {
      if (eqF !== 'all' && ex.equipmentType !== eqF) return false;
      if (reg === 'small') {
        const g = FITNESS_MUSCLE_MAP[ex.primaryMuscleGroup];
        if (!g?.isSmall && ex.id !== 'face_pull' && ex.id !== 'lateral_raise') return false;
      } else if (reg !== 'all' && ex.region !== reg) {
        return false;
      }
      if (!q) return true;
      return ex.name.toLowerCase().includes(q) || ex.enName.toLowerCase().includes(q) || ex.type.toLowerCase().includes(q) || ex.equipmentLabel.toLowerCase().includes(q);
    });

    if (!filtered.length) {
      html = `<div class="empty-msg">未找到匹配动作</div>`;
    } else {
      const equipBadgeLabel = {
        machine: '固定器械',
        cable: '绳索器械',
        barbell: '杠铃',
        dumbbell: '哑铃',
        bodyweight: '徒手/杠',
      };
      for (const ex of filtered) {
        const active = ex.id === state.selectedExerciseId ? 'active' : '';
        const prim = FITNESS_MUSCLE_MAP[ex.primaryMuscleGroup];
        const isMachine = ex.equipmentType === 'machine';
        const tag = equipBadgeLabel[ex.equipmentType] || (ex.source === 'procedural' ? '器械模拟' : '动捕动作');
        html += `
          <div class="cat-card ${active}" data-exercise-id="${ex.id}">
            <div class="cat-row">
              <div class="cat-title-wrap">
                <span class="cat-dot" style="background:${prim ? prim.accentHex : '#06b6d4'}"></span>
                <span class="cat-name">${ex.name}</span>
              </div>
              <span class="cat-badge ${isMachine ? 'machine' : ''}">${tag}</span>
            </div>
            <div class="cat-sub">${ex.type} · ${ex.equipmentLabel}</div>
          </div>`;
      }
    }
  }

  dom.catalogList.innerHTML = html;
  if (keepScroll) dom.catalogList.scrollTop = prevScroll;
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

function renderPlannerInspector() {
  const plan = getActivePlan();
  if (!plan) return '';
  const day = plan.days[state.activeDayIndex] || plan.days[0];
  const vol = getCurrentVolumeSummary();
  const rec = getCurrentRecoverySummary();
  const scopeLabel = state.plannerHeatmapScope === 'recovery'
    ? `${DAY_LABELS[state.activeDayIndex]}恢复状态`
    : state.plannerHeatmapScope === 'day'
    ? `${DAY_LABELS[state.activeDayIndex]}肌群`
    : '本周总容量';
  dom.activeContextText.textContent = `${escapeHtml(plan.name)} · ${scopeLabel}热力图`;

  const planOpts = state.plannerState.plans
    .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === plan.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
    .join('');
  const dayShort = ['一', '二', '三', '四', '五', '六', '日'];
  const weekStrip = plan.days
    .map((d, idx) => {
      const total = d.items.reduce((s, it) => s + (Number(it.sets) || 0), 0);
      const done = d.items.reduce((s, it) => s + (it.completedSets ? it.completedSets.length : 0), 0);
      const isDone = total > 0 && done >= total;
      const isRest = d.isRest || total === 0;
      const hasAlert = Boolean(rec?.dayHasAlert?.[idx]);
      const metaText = isRest ? '休' : isDone ? '✓完' : `${total}组`;
      return `
        <button type="button" class="pws-day ${idx === state.activeDayIndex ? 'active' : ''} ${isDone ? 'done' : ''} ${isRest ? 'rest' : ''} ${hasAlert ? 'has-alert' : ''}" data-plan-day="${idx}" title="${DAY_LABELS[idx]} · ${escapeHtml(d.title)}${hasAlert ? '（存在恢复/负荷冲突提醒）' : ''}">
          ${hasAlert ? '<span class="pws-alert-dot" aria-hidden="true">!</span>' : ''}
          <span class="pws-label">${dayShort[idx]}</span>
          <span class="pws-meta">${metaText}</span>
        </button>`;
    })
    .join('');

  const copyOpts = DAY_LABELS.map((lbl, idx) =>
    idx === state.activeDayIndex ? '' : `<option value="${idx}">${lbl}</option>`
  ).join('');

  const manageDrawer = state.plannerManageOpen
    ? `<div class="planner-manage-drawer">
        <div class="planner-manage-actions">
          <button type="button" class="planner-ghost-btn" id="newBlankPlanBtn">＋ 空白</button>
          <button type="button" class="planner-ghost-btn" id="renamePlanBtn">重命名</button>
          <button type="button" class="planner-ghost-btn" id="resetWeekChecksBtn">清空本周打卡</button>
          <button type="button" class="planner-ghost-btn" id="exportPlanBtn">导出</button>
          <button type="button" class="planner-ghost-btn" id="importPlanBtn">导入</button>
          <button type="button" class="planner-ghost-btn danger" id="deletePlanBtn" ${state.plannerState.plans.length <= 1 ? 'disabled style="opacity:0.4"' : ''}>删除</button>
        </div>
        <div class="planner-copy-row">
          <span>复制${DAY_LABELS[state.activeDayIndex]}到</span>
          <select id="copyDayTargetSelect">${copyOpts}</select>
          <button type="button" class="planner-ghost-btn" id="copyDayConfirmBtn" style="flex:0 0 auto">执行复制</button>
        </div>
        <input type="file" id="importPlanFile" accept=".json,application/json" hidden />
      </div>`
    : '';

  const dayTotalSets = day.items.reduce((s, it) => s + Math.max(1, Number(it.sets) || 3), 0);
  const dayDoneSets = day.items.reduce((s, it) => s + (Array.isArray(it.completedSets) ? it.completedSets.length : 0), 0);
  const estMin = dayTotalSets > 0
    ? Math.round(day.items.reduce((s, it) => s + (Math.max(1, Number(it.sets) || 3) * ((Number(it.restSec) || 90) + 45)), 0) / 60)
    : 0;
  const pctDay = dayTotalSets > 0 ? Math.min(100, Math.round((dayDoneSets / dayTotalSets) * 100)) : 0;

  const statusText = { none: '未练', low: '偏少', optimal: '黄金区', high: '高负荷', excess: '偏多' };

  const itemsHtml = day.isRest
    ? `<div class="empty-msg">今天是休息日，肌肉在恢复中生长。<br/>点击上方「设为训练日」即可自由编排动作。</div>`
    : day.items.length === 0
    ? `<div class="empty-msg">暂未添加动作。<br/>可从左侧动作库点击 <b>「＋ 加入」</b>，或点击上方 <b>「＋ 批量添加」</b>。</div>`
    : day.items
        .map((it, idx) => {
          const ex = RIGGED_EXERCISE_MAP[it.exerciseId];
          const exName = ex ? ex.name : it.exerciseId;
          const setsCount = Math.max(1, Number(it.sets) || 3);
          const doneArr = Array.isArray(it.completedSets) ? it.completedSets : [];
          const allDone = doneArr.length >= setsCount;
          const weightDisplay = Number(it.weightKg) > 0 ? String(it.weightKg) : '';

          const assistNames = ex?.recruitment?.assists
            ? Object.keys(ex.recruitment.assists).slice(0, 2).map((b) => getShortMuscleZh(b))
            : [];
          const rInfoItem = ex ? getExerciseReadiness(ex, rec) : null;
          const recItemTag = rInfoItem && rInfoItem.remainingH > 0
            ? `<span class="pi-mtag ${rInfoItem.status === 'fatigued' ? 'rec-err' : 'rec-warn'}">⚠️ ${rInfoItem.isAux ? '辅' : '主'}「${escapeHtml(rInfoItem.name)}」余${rInfoItem.remainingH}h</span>`
            : '';
          const muscleTags = ex
            ? `<div class="pi-muscle-tags">
                <span class="pi-mtag">主：${escapeHtml(getShortMuscleZh(ex.primaryBase))}</span>
                ${assistNames.map((n) => `<span class="pi-mtag assist">协：${escapeHtml(n)}</span>`).join('')}
                ${recItemTag}
              </div>`
            : '';

          const circles = Array.from({ length: setsCount }, (_, si) => {
            const isDone = doneArr.includes(si);
            return `<button type="button" class="set-circle-btn ${isDone ? 'done' : ''}" data-toggle-set="${it.uid}:${si}" title="第 ${si + 1} 组">${isDone ? '✓' : si + 1}</button>`;
          }).join('');

          return `
            <div class="planner-item-card" data-uid="${it.uid}">
              <div class="pi-head">
                <button type="button" class="pi-name" data-open-ex="${it.exerciseId}" data-plan-idx="${idx}" title="查看 3D 力线与规范">${escapeHtml(exName)}</button>
                <div class="pi-actions">
                  <button type="button" class="pi-3d-btn" data-open-ex="${it.exerciseId}" data-plan-idx="${idx}">3D示范</button>
                  <button type="button" class="pi-icon-btn" data-move-item="${it.uid}:-1" title="上移">↑</button>
                  <button type="button" class="pi-icon-btn" data-move-item="${it.uid}:1" title="下移">↓</button>
                  <button type="button" class="pi-icon-btn del" data-del-item="${it.uid}" title="删除">✕</button>
                </div>
              </div>
              ${muscleTags}
              <div class="pi-fields">
                <label>组数
                  <div class="pi-stepper">
                    <button type="button" class="pi-step-btn" data-step-sets="${it.uid}:-1" aria-label="减一组">−</button>
                    <span class="pi-step-val">${setsCount}</span>
                    <button type="button" class="pi-step-btn" data-step-sets="${it.uid}:1" aria-label="加一组">+</button>
                  </div>
                </label>
                <label>次数<input type="text" value="${escapeHtml(it.reps || '8-12')}" data-edit-field="${escapeHtml(it.uid)}:reps" /></label>
                <label>重量kg<input type="text" value="${escapeHtml(weightDisplay)}" placeholder="自重" data-edit-field="${escapeHtml(it.uid)}:weightKg" /></label>
                <label>休息s<input type="number" min="15" max="300" step="15" value="${Number(it.restSec) || 90}" data-edit-field="${escapeHtml(it.uid)}:restSec" /></label>
              </div>
              <div class="pi-sets-bar">
                <div class="pi-circles">${circles}</div>
                <button type="button" class="pi-check-next-btn" data-check-next="${it.uid}" ${allDone ? 'disabled' : ''}>${allDone ? '✓ 已完成' : '✓ 打卡'}</button>
              </div>
            </div>`;
        })
        .join('');

  const volRows = vol
    ? vol.buckets
        .map((b) => {
          const pct = Math.min(100, Math.round((b.sets / Math.max(1, state.plannerHeatmapScope === 'day' ? 10 : b.mrv)) * 100));
          const active = state.plannerSelectedBucketId === b.id ? 'style="outline:1px solid #10b981"' : '';
          const gapChips =
            b.status === 'low' || b.status === 'none'
              ? `<div class="gap-chip-row">${(b.suggestedExercises || []).slice(0, 3).map((eid) => {
                  const ex = RIGGED_EXERCISE_MAP[eid];
                  return ex ? `<button type="button" class="gap-add-btn" data-quick-add="${eid}">＋ ${escapeHtml(ex.name)}</button>` : '';
                }).join('')}</div>`
              : '';
          const targetStr = state.plannerHeatmapScope === 'day' ? `${b.sets.toFixed(1)} 组` : `${b.sets.toFixed(1)} / ${b.mev}–${b.mav} 组`;
          const freqPill = state.plannerHeatmapScope !== 'day' && b.freq > 0
            ? `<span class="freq-pill ${b.freq >= 2 ? 'hi' : ''}">${b.freq}次/周</span>`
            : '';
          return `
            <div class="vol-row" data-bucket-id="${b.id}" ${active}>
              <div class="vol-top">
                <span><strong>${escapeHtml(b.name)}</strong> ${freqPill} <span style="color:var(--text-muted)">${targetStr}</span></span>
                <span class="vol-badge ${b.status}">${statusText[b.status] || b.status}</span>
              </div>
              <div class="vol-track"><div class="vol-fill ${b.status}" style="width:${pct}%"></div></div>
              ${gapChips}
            </div>`;
        })
        .join('')
    : '';

  const alertBanner = rec && rec.dayAlerts.length > 0
    ? `<div class="planner-alert-box">
        <div class="pab-head">
          <span>⚠️ 恢复与负荷提醒（${rec.dayAlerts.length}）</span>
          <button type="button" class="alert-jump-btn" data-planner-tab="recovery">恢复时间表 →</button>
        </div>
        ${rec.dayAlerts.map((a) => `<div class="pab-item ${a.severity}">• ${escapeHtml(a.message)}</div>`).join('')}
      </div>`
    : !day.isRest && day.items.length > 0
    ? `<div class="planner-ok-strip">
        <span>✓ 恢复节奏合理 · 今日肌群均已就绪</span>
        ${rec && rec.weekAlerts.length > 0 ? `<button type="button" class="alert-jump-btn" data-planner-tab="recovery">全周有 ${rec.weekAlerts.length} 项提醒</button>` : ''}
      </div>`
    : '';

  const recRows = rec
    ? rec.buckets
        .map((b) => {
          const active = state.plannerSelectedBucketId === b.id ? 'style="outline:1px solid #10b981"' : '';
          const badgeLabel = b.status === 'fatigued' ? `还需 ${b.remainingH}h` : b.status === 'caution' ? `余 ${b.remainingH}h` : '可训练';
          const contextText = b.status !== 'ready'
            ? `${b.sourceDayLabel}练 ${b.sourceSets.toFixed(1)} 组 · 需 ${b.neededH}h · 建议${b.readyDayLabel}练`
            : b.lastTrainedDayLabel
            ? `距${b.lastTrainedDayLabel}已过 ${b.elapsedH}h · 基准周期 ${b.baseRecoveryH}h`
            : `本周暂未高负荷刺激 · 基准周期 ${b.baseRecoveryH}h`;
          const quickPicks = b.status === 'ready' && b.suggestedExercises?.length
            ? `<div class="gap-chip-row">${b.suggestedExercises.slice(0, 2).map((eid) => {
                const ex = RIGGED_EXERCISE_MAP[eid];
                return ex ? `<button type="button" class="gap-add-btn" data-quick-add="${eid}">＋ ${escapeHtml(ex.name)}</button>` : '';
              }).join('')}</div>`
            : '';
          return `
            <div class="rec-row" data-bucket-id="${b.id}" ${active}>
              <div class="vol-top">
                <span><strong>${escapeHtml(b.name)}</strong> <span style="color:var(--text-muted)">${b.setsToday > 0 ? `今日${b.setsToday.toFixed(1)}组` : `周期${b.baseRecoveryH}h`}</span></span>
                <span class="rec-badge ${b.status}">${badgeLabel}</span>
              </div>
              <div class="rec-meta">${escapeHtml(contextText)}</div>
              <div class="vol-track"><div class="rec-fill ${b.status}" style="width:${b.recoveryPct}%"></div></div>
              ${quickPicks}
            </div>`;
        })
        .join('')
    : '';

  const weekAlertCard = rec && rec.weekAlerts.length > 0
    ? `<div class="planner-card">
        <div class="planner-card-title">
          <span>⚠️ 本周排期冲突与风险</span>
          <span style="color:#f87171">${rec.weekAlerts.length} 项</span>
        </div>
        <div class="week-alert-list">
          ${rec.weekAlerts.map((a) => `
            <div class="week-alert-item ${a.severity}">
              <span>${escapeHtml(a.message)}</span>
              ${a.type !== 'no_rest' ? `<button type="button" class="alert-jump-btn" data-jump-alert-day="${a.dayIndex}">去${DAY_LABELS[a.dayIndex]}</button>` : ''}
            </div>`).join('')}
        </div>
      </div>`
    : `<div class="planner-ok-strip"><span>✓ 本周全部训练日恢复间隔合理，无背靠背撞车！</span></div>`;

  const balanceCard = state.plannerHeatmapScope !== 'day' && vol?.balance
    ? (() => {
        const bal = vol.balance;
        const ppText = bal.pushPullRatio !== null ? `1 : ${bal.pushPullRatio}` : '待补充';
        const ppLabel = bal.pushPullStatus === 'optimal' ? '护肩均衡' : bal.pushPullStatus === 'push_heavy' ? '偏推补背' : bal.pushPullStatus === 'pull_heavy' ? '偏拉补胸' : '待完善';
        const qhText = bal.quadHamRatio !== null ? `1 : ${bal.quadHamRatio}` : '待补充';
        const qhLabel = bal.quadHamStatus === 'optimal' ? '前后均衡' : bal.quadHamStatus === 'quad_heavy' ? '补后链' : bal.quadHamStatus === 'ham_heavy' ? '补股四' : '待完善';
        const fOk = bal.chestFreq >= 2 && bal.backFreq >= 2;
        return `<div class="planner-card">
          <div class="planner-card-title">
            <span>⚖️ 结构平衡与频率诊断</span>
            <span style="color:var(--text-muted)">拮抗护关节</span>
          </div>
          <div class="balance-diag-grid">
            <div class="bd-cell">
              <span class="bd-label">胸背推拉比</span>
              <strong class="bd-val">${ppText}</strong>
              <span class="bd-tag ${bal.pushPullStatus === 'optimal' ? 'ok' : 'warn'}">${ppLabel}</span>
            </div>
            <div class="bd-cell">
              <span class="bd-label">股四/腘绳比</span>
              <strong class="bd-val">${qhText}</strong>
              <span class="bd-tag ${bal.quadHamStatus === 'optimal' ? 'ok' : 'warn'}">${qhLabel}</span>
            </div>
            <div class="bd-cell">
              <span class="bd-label">胸背周频率</span>
              <strong class="bd-val">胸 ${bal.chestFreq}次 · 背 ${bal.backFreq}次</strong>
              <span class="bd-tag ${fOk ? 'ok' : 'warn'}">${fOk ? '高频促增长' : '可拆2次/周'}</span>
            </div>
          </div>
        </div>`;
      })()
    : '';

  const tabBody = state.plannerTab === 'recovery'
    ? `<div class="planner-card">
        <div class="planner-btn-row">
          <button type="button" class="planner-ghost-btn ${state.plannerHeatmapScope === 'recovery' ? 'active' : ''}" data-hm-scope="recovery">3D 今日恢复</button>
          <button type="button" class="planner-ghost-btn ${state.plannerHeatmapScope === 'week' ? 'active' : ''}" data-hm-scope="week">3D 本周容量</button>
          <button type="button" class="planner-ghost-btn ${state.plannerHeatmapScope === 'day' ? 'active' : ''}" data-hm-scope="day">3D 今日肌群</button>
        </div>
      </div>
      ${weekAlertCard}
      <div class="planner-card">
        <div class="planner-card-title">
          <span>${DAY_LABELS[state.activeDayIndex]}各肌群恢复状态</span>
          <span style="color:var(--text-muted)">点 3D 联动</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px">${recRows}</div>
      </div>`
    : state.plannerTab === 'volume'
    ? `${balanceCard}
      <div class="planner-card">
        <div class="planner-btn-row">
          <button type="button" class="planner-ghost-btn ${state.plannerHeatmapScope === 'week' ? 'active' : ''}" data-hm-scope="week">3D 本周总容量</button>
          <button type="button" class="planner-ghost-btn ${state.plannerHeatmapScope === 'day' ? 'active' : ''}" data-hm-scope="day">3D 今日肌群</button>
          <button type="button" class="planner-ghost-btn ${state.plannerHeatmapScope === 'recovery' ? 'active' : ''}" data-hm-scope="recovery">3D 今日恢复</button>
        </div>
        <div class="planner-card-title">
          <span>${state.plannerHeatmapScope === 'day' ? '今日肌群有效组数' : '周容量平衡（RP MEV–MAV–MRV）'}</span>
          <span style="color:var(--text-muted)">点 3D 联动</span>
        </div>
        <div style="font-size:11px;color:var(--text-muted);line-height:1.45;margin-bottom:6px">有效组折算：主动肌 1.0 · 主要协同肌 0.5 · 大重量脊柱稳定 0.25（普通体态维持不计入；徒手卷腹/体侧屈按 0.5–0.6 折算，填负重后按 1.0 计）。</div>
        <div style="display:flex;flex-direction:column;gap:5px">${volRows}</div>
      </div>`
    : `<div class="planner-card">
        <div style="display:flex;gap:6px">
          <input type="text" class="planner-input" id="planDayTitleInput" value="${escapeHtml(day.title)}" placeholder="如：上肢推 / 背部厚度" />
          <button type="button" class="planner-ghost-btn" id="toggleRestDayBtn" style="flex:0 0 auto">${day.isRest ? '设为训练日' : '设为休息日'}</button>
        </div>
        <button type="button" class="planner-primary-btn" id="openPickerBtn" ${day.isRest ? 'disabled style="opacity:0.45"' : ''}>＋ 批量添加动作</button>
        ${dayTotalSets > 0 ? `<div class="planner-summary-bar">
          <div class="psb-top">
            <span>预计用时 <strong>~${estMin} 分钟</strong> · 共 ${dayTotalSets} 组</span>
            <span>已完成 <strong>${dayDoneSets}/${dayTotalSets}</strong></span>
          </div>
          <div class="psb-track"><div class="psb-fill" style="width:${pctDay}%"></div></div>
        </div>` : ''}
      </div>
      ${alertBanner}
      ${itemsHtml}`;

  const alertCountBadge = rec && rec.weekAlerts.length > 0 ? `<span class="subtab-badge">${rec.weekAlerts.length}</span>` : '';

  return `
    <div class="planner-right-wrap">
      <div class="planner-card">
        <div class="planner-top-row">
          <select class="planner-input" id="planSelect">${planOpts}</select>
          <button type="button" class="planner-chip-btn accent" id="openGenModalBtn" title="智能生成周训练模板">✨ 模板</button>
          <button type="button" class="planner-chip-btn" id="togglePlanManageBtn">${state.plannerManageOpen ? '收起 ▴' : '管理 ▾'}</button>
          <button type="button" class="planner-chip-btn mobile-only" id="viewHeatmapMobileBtn">3D 热图</button>
        </div>
        ${manageDrawer}
        <div class="planner-week-strip">${weekStrip}</div>
        <div class="planner-subtabs planner-subtabs-3">
          <button type="button" class="planner-subtab ${state.plannerTab === 'workout' ? 'active' : ''}" data-planner-tab="workout">📋 训练(${day.items.length})</button>
          <button type="button" class="planner-subtab ${state.plannerTab === 'recovery' ? 'active' : ''}" data-planner-tab="recovery">🔋 恢复${alertCountBadge}</button>
          <button type="button" class="planner-subtab ${state.plannerTab === 'volume' ? 'active' : ''}" data-planner-tab="volume">📊 容量</button>
        </div>
      </div>
      ${tabBody}
    </div>`;
}

let _lastInspectorKey = '';
function renderInspector() {
  const nextKey = state.mode === 'planner'
    ? `planner:${state.activeDayIndex}:${state.plannerTab}`
    : `${state.mode}:${state.selectedGroupId}:${state.selectedExerciseId}`;
  const keepScroll = nextKey === _lastInspectorKey;
  const prevScroll = keepScroll ? dom.inspectorContent.scrollTop : 0;
  _lastInspectorKey = nextKey;

  if (state.mode === 'planner') {
    dom.inspectorContent.innerHTML = renderPlannerInspector();
    if (keepScroll) dom.inspectorContent.scrollTop = prevScroll;
    return;
  }

  if (state.mode === 'anatomy') {
    if (state.customStructureBase && meta) {
      const s = meta.structures.find((x) => x.base === state.customStructureBase);
      if (s) {
        const zhName = getMuscleZhName(s.base, s.names.en);
        const isHiddenSelf = state.manualHiddenBases.has(s.base);
        dom.activeContextText.textContent = `${zhName} · 3D 表面力线`;
        dom.inspectorContent.innerHTML = `
          <div class="insp-hero">
            <div class="insp-title-row">
              <h2 class="insp-title">${zhName}</h2>
              <span class="insp-tag">医学解剖结构</span>
            </div>
            <div class="insp-en">${s.names.en} · <em>${s.names.la || ''}</em></div>
            <button type="button" class="hide-surface-btn ${isHiddenSelf ? 'active' : ''}" data-toggle-manual-hide="${s.base}">
              ${isHiddenSelf ? '✓ 已隐藏此肌（点击恢复显示）' : '👁 隐藏此上层肌（观察下方深层）'}
            </button>
          </div>
          <div class="insp-section">
            <div class="insp-sec-title"><span>3D 实时表面力线分析</span></div>
            <p class="body-copy">已直接基于 BodyParts3D 真实高精度肌肉网格自动提取该肌束中心表面力线，青色箭头显示收缩牵拉方向。</p>
            <div class="cue-box">💡 提示：点击上方「隐藏此上层肌」或顶部「剥离表层」，可直接查看并点击下方的深层小肌群！</div>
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

    const activeHead = state.selectedHeadId ? m.heads.find((h) => (h.id || h.base) === state.selectedHeadId) : null;
    const effectivePeeled = getEffectivePeeledBases();
    dom.activeContextText.textContent = `${m.name} · ${activeHead ? activeHead.name : effectivePeeled.size > 0 ? `已隐藏 ${effectivePeeled.size} 块` : '表面力线观测'}`;

    const headPills =
      m.heads.length > 1
        ? `<div class="head-pills">
            <button class="head-pill ${!state.selectedHeadId ? 'active' : ''}" data-head-base="" data-head-id="">全部束 (${m.heads.length})</button>
            ${m.heads.map((h) => {
              const hid = h.id || h.base;
              return `<button class="head-pill ${state.selectedHeadId === hid ? 'active' : ''}" data-head-base="${h.base}" data-head-id="${hid}">${h.name}</button>`;
            }).join('')}
          </div>`
        : '';

    const coreLayers = [
      { id: 'rectus_abdominis', label: '1 · 表层腹直肌' },
      { id: 'obliques', label: '2 · 腹内外斜肌' },
      { id: 'transversus_abdominis', label: '3 · 深层腹横肌' },
      { id: 'quadratus_lumborum_multifidus', label: '4 · 后壁腰方/多裂肌' },
    ];
    const coreLayerCard = m.coreLayer
      ? `<div class="insp-section">
          <div class="insp-sec-title">
            <span>腹壁四层解剖层次（浅→深）</span>
            <span style="color:var(--text-muted);font-weight:500">${m.coreLayerLabel || ''}</span>
          </div>
          <div class="head-pills">
            ${coreLayers.map((cl) => `<button type="button" class="head-pill ${m.id === cl.id ? 'active' : ''}" data-jump-muscle="${cl.id}">${cl.label}</button>`).join('')}
          </div>
        </div>`
      : '';

    // Per-covering-muscle interactive hide chips for deep/small muscles & deep heads!
    let peelControl = '';
    const activeCoveredBy = getActiveCoveredBy(m, state.selectedHeadBase);
    if (activeCoveredBy.length > 0) {
      const anyHidden = activeCoveredBy.some((b) => effectivePeeled.has(b));
      const chips = activeCoveredBy
        .map((b) => {
          const isHid = effectivePeeled.has(b);
          return `<button type="button" class="peel-chip ${isHid ? 'hidden-layer' : ''}" data-toggle-cover="${b}" title="点击单独隐藏/恢复此上层覆盖肌">${isHid ? '已隐 ' : ''}${getShortMuscleZh(b)}</button>`;
        })
        .join('');
      peelControl = `
        <button class="peel-btn ${anyHidden ? 'active' : ''}" id="togglePeelBtn">
          ${anyHidden ? '✓ 已隐藏上层遮挡肌（点击一键恢复）' : '切开 / 隐藏全部上层遮挡肌'}
        </button>
        <div class="peel-chip-row">${chips}</div>`;
    } else {
      const targetBases = state.selectedHeadBase ? [state.selectedHeadBase] : m.heads.map((h) => h.base);
      const isAllHidden = targetBases.every((b) => effectivePeeled.has(b));
      peelControl = `
        <button type="button" class="hide-surface-btn ${isAllHidden ? 'active' : ''}" data-toggle-group-hide="${targetBases.join(',')}">
          ${isAllHidden ? '✓ 已隐藏此上层肌（点击恢复）' : '👁 隐藏此上层肌（查看下方深层）'}
        </button>`;
    }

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

    const recIds = activeHead?.recommendedExercises?.length
      ? activeHead.recommendedExercises
      : (m.recommendedExercises || []);
    const recCards = recIds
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

    const activeCueText = activeHead?.cue
      ? `<strong>${activeHead.name}：</strong>${activeHead.cue}`
      : `<strong>健身力线法则：</strong>${m.biomechCue}`;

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

      ${coreLayerCard}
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
        <div class="cue-box">💡 ${activeCueText}</div>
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

    const fg = EXERCISE_FORM_GUIDES[ex.id] || null;
    const planNav =
      state.planNavContext && getActivePlan()
        ? (() => {
            const pDay = getActivePlan().days[state.planNavContext.dayIndex];
            const hasNext = pDay && state.planNavContext.itemIdx + 1 < pDay.items.length;
            return `<div class="plan-nav-strip">
              <button type="button" class="plan-nav-btn" id="backToPlanBtn">← 返回${DAY_LABELS[state.planNavContext.dayIndex]}计划</button>
              ${hasNext ? `<button type="button" class="plan-nav-btn" id="nextPlanExBtn">下一个动作 →</button>` : `<span style="font-size:10.5px;color:#6ee7b7">当日最后一个</span>`}
            </div>`;
          })()
        : '';

    const formGuideHtml = fg
      ? `<div class="insp-section">
          <div class="insp-sec-title"><span>NSCA / ExRx 动作规范参考</span><span style="color:#6ee7b7">标准指南</span></div>
          <div class="form-guide-grid">
            <div class="fg-cell wide"><span class="fg-label">准备姿态 Setup</span><span class="fg-val">${fg.setup}</span></div>
            <div class="fg-cell"><span class="fg-label">标准节奏 Tempo</span><span class="fg-val">${fg.tempo}</span></div>
            <div class="fg-cell"><span class="fg-label">组间休息</span><span class="fg-val">建议 ${fg.restSec} 秒</span></div>
            <div class="fg-cell wide"><span class="fg-label">呼吸与腹内压</span><span class="fg-val">${fg.breathing}</span></div>
            <div class="fg-cell wide"><span class="fg-label">最大外力矩峰值</span><span class="fg-val">${fg.biomechPeak}</span></div>
            <div class="fg-cell"><span class="fg-label">增肌组次</span><span class="fg-val">${fg.repsHypertrophy}</span></div>
            <div class="fg-cell"><span class="fg-label">力量/稳定</span><span class="fg-val">${fg.repsStrength}</span></div>
          </div>
          <div class="error-fix-list">${(fg.commonErrors || []).map((ce) => `<div class="error-fix-card"><span class="ef-wrong">✗ ${ce.wrong}</span><span class="ef-fix">✓ 纠错：${ce.fix}</span></div>`).join('')}</div>
        </div>`
      : '';

    const resArrow =
      ex.resistanceDir[1] > 0.35
        ? '↑'
        : Math.abs(ex.resistanceDir[0]) > 0.35
        ? '←'
        : Math.abs(ex.resistanceDir[2]) > 0.35
        ? '←'
        : '↓';

    const eqGuide = getEquipmentGuideForExercise(ex.id);
    const eqCardHtml = eqGuide
      ? `<div class="eq-guide-card">
          <div class="eq-guide-head">
            <div>
              <div class="eq-guide-title">${escapeHtml(eqGuide.name)}</div>
              <div class="eq-guide-en">${escapeHtml(eqGuide.enName)}</div>
            </div>
            <span class="eq-cat-badge">${escapeHtml(eqGuide.categoryTag)}</span>
          </div>
          <div class="eq-blueprint-wrap">${eqGuide.svg}</div>
          <p class="eq-summary">${escapeHtml(eqGuide.summary)}</p>
          <ol class="eq-setup-list">${(eqGuide.setupSteps || []).map((step, i) => `<li><span class="eq-step-num">${i + 1}</span><span>${escapeHtml(step)}</span></li>`).join('')}</ol>
        </div>`
      : '';

    const mvTabsHtml = `<div class="planner-subtabs movement-subtabs" role="tablist" aria-label="动作详解分页">
        <button type="button" class="planner-subtab ${state.movementTab === 'guide' ? 'active' : ''}" data-movement-tab="guide" role="tab" aria-selected="${state.movementTab === 'guide'}">📐 规范与器械</button>
        <button type="button" class="planner-subtab ${state.movementTab === 'biomech' ? 'active' : ''}" data-movement-tab="biomech" role="tab" aria-selected="${state.movementTab === 'biomech'}">⚡ 力线与募集</button>
      </div>`;

    const guidePanelHtml = `${eqCardHtml}${formGuideHtml}`;
    const biomechPanelHtml = `
      <div class="insp-section">
        <div class="insp-sec-title">
          <span>真实肌纤维伸缩曲线（3D实测）</span>
          <span style="color:#67e8f9;font-weight:600" id="liveStrainVal">肌长 0.0%</span>
        </div>
        <div class="oi-card" style="border-left-color:#38bdf8">
          <span class="oi-label">${resArrow} 外力阻力与生物力学链</span>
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

    dom.inspectorContent.innerHTML = `
      ${planNav}
      <div class="insp-hero">
        <div class="insp-title-row">
          <h2 class="insp-title">${ex.name}</h2>
          <span class="insp-tag mv-tag">${ex.type}</span>
        </div>
        <div class="insp-en">${ex.enName} · ${ex.equipmentLabel}</div>
        <div class="mv-action-strip">
          <button type="button" class="add-to-plan-btn" id="openAddToPlanBtn">＋ 加入周训练计划</button>
        </div>
      </div>

      ${mvTabsHtml}
      ${state.movementTab === 'biomech' ? biomechPanelHtml : guidePanelHtml}`;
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
      let rawX = (proj.x * 0.5 + 0.5) * rect.width;
      let rawY = (1 - (proj.y * 0.5 + 0.5)) * rect.height;

      // Gently nudge origin/insertion pins outward away from muscle belly / force line!
      if (p.midWorldPos) {
        const midProj = proj.copy(p.midWorldPos).project(camera);
        const mx = (midProj.x * 0.5 + 0.5) * rect.width;
        const my = (1 - (midProj.y * 0.5 + 0.5)) * rect.height;
        const dx = rawX - mx;
        const dy = rawY - my;
        const dist = Math.hypot(dx, dy);
        if (dist > 4) {
          rawX += (dx / dist) * 24;
          rawY += (dy / dist) * 22;
        } else {
          rawY += p.cls === 'origin' ? -20 : 20;
        }
      } else if (p.cls === 'origin') {
        rawY -= 16;
      } else if (p.cls === 'insertion') {
        rawY += 18;
      }

      pins.push({
        x: Math.max(66, Math.min(rect.width - 66, rawX)),
        y: Math.max(58, Math.min(rect.height - 118, rawY)),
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
  if (!paletteEngine || state.mode === 'planner') return [];
  const info = getActiveSelectionInfo();
  const peeled = info.peeledBases || new Set();
  const out = [];

  if (state.mode === 'movement' && info.recruitByBase) {
    // Hero primary driver + secondary synergists (bilateral exercises stay 100% left-right symmetric!)
    const heroBase = info.ex.primaryBase;
    const unilateral = info.ex.workingSide || null;
    const prefSide = unilateral || 'left';
    const heroCells = paletteEngine.cellsByBase.get(heroBase) || [];
    for (const c of heroCells) {
      const st = paletteEngine.structuresByCell.get(c);
      if (peeled.has(st?.base)) continue;
      if (unilateral && st?.side !== unilateral) continue;
      out.push({
        cell: c,
        role: 'primary',
        solo: true,
        showPins: st?.side === prefSide,
        segment: info.ex.primaryBase === st?.base ? (info.ex.primarySegment || null) : null,
        label: getMuscleZhName(heroBase, st?.names.en),
      });
    }

    const limit = state.forceDetail === 'full' ? 4 : 1;
    const extras = [...info.recruitByBase.values()]
      .filter((r) => (state.forceDetail === 'full' ? r.role !== 'holds' : r.role === 'drives') && r.base !== heroBase && !peeled.has(r.base))
      .sort((a, b) => b.weight - a.weight)
      .slice(0, limit);
    for (const sec of extras) {
      const sCells = paletteEngine.cellsByBase.get(sec.base) || [];
      const secSeg = info.ex.id === 'dead_bug' && sec.base === 'rectus_abdominis' ? 'lower' : null;
      for (const sc of sCells) {
        const st = paletteEngine.structuresByCell.get(sc);
        if (unilateral && st?.side !== unilateral) continue;
        out.push({ cell: sc, role: 'secondary', segment: secSeg, showPins: false });
      }
    }
    return out;
  }

  // Anatomy mode: crisp surface-hugging multi-strand profiles (richer when viewing 1 head solo!)
  const grp = !state.customStructureBase ? FITNESS_MUSCLE_MAP[state.selectedGroupId] : null;
  const activeHead = grp && state.selectedHeadId ? grp.heads.find((h) => (h.id || h.base) === state.selectedHeadId) : null;
  const isSoloHead = info.selectedBases.size <= 1;
  let pinnedOnce = false;
  for (const base of info.selectedBases) {
    if (peeled.has(base)) continue;
    const cells = paletteEngine.cellsByBase.get(base) || [];
    for (const c of cells) {
      const st = paletteEngine.structuresByCell.get(c);
      const isLeft = st?.side === 'left';
      const showPins = isLeft && !pinnedOnce;
      if (showPins) pinnedOnce = true;
      out.push({
        cell: c,
        role: 'primary',
        solo: isSoloHead,
        showPins,
        segment: activeHead && activeHead.base === base ? (activeHead.segment || null) : null,
        label: activeHead && activeHead.base === base ? activeHead.name : getMuscleZhName(base, st?.names.en),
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

  document.querySelectorAll('.chip-toggle[data-layer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const layer = btn.dataset.layer;
      if (layer === 'pins') {
        setPinsVisible(!state.layers.pins, true);
        return;
      }
      state.layers[layer] = !state.layers[layer];
      btn.classList.toggle('active', state.layers[layer]);
      applyViewModeMaterials();
    });
  });

  if (dom.pinsOrbBtn) {
    dom.pinsOrbBtn.addEventListener('click', () => setPinsVisible(!state.layers.pins, true));
  }
  if (dom.depthPeelBtn) {
    dom.depthPeelBtn.addEventListener('click', () => {
      state.globalPeelDepth = state.globalPeelDepth === 1 ? 0 : 1;
      refreshPalette(0);
      markShadowDirty();
      renderInspector();
    });
  }
  if (dom.hiddenLayersPill) {
    dom.hiddenLayersPill.addEventListener('click', restoreAllHiddenLayers);
  }
  if (dom.forceDetailBtn) {
    dom.forceDetailBtn.addEventListener('click', () => {
      state.forceDetail = state.forceDetail === 'focused' ? 'full' : 'focused';
      dom.forceDetailBtn.textContent = state.forceDetail === 'full' ? '全链线' : '精简线';
      dom.forceDetailBtn.classList.toggle('active', state.forceDetail === 'full');
      poseDirty = true;
    });
  }
  if (dom.themeToggleBtn) {
    dom.themeToggleBtn.addEventListener('click', () => setTheme(state.theme === 'light' ? 'dark' : 'light', true));
  }
  const adjustRestTimer = (deltaSec) => {
    if (!state.restTimer.intervalId) return;
    state.restTimer.remaining = Math.max(5, Math.min(600, state.restTimer.remaining + deltaSec));
    if (dom.restTimerValue) dom.restTimerValue.textContent = formatTimer(state.restTimer.remaining);
  };
  if (dom.restTimerMinusBtn) dom.restTimerMinusBtn.addEventListener('click', () => adjustRestTimer(-15));
  if (dom.restTimerPlusBtn) dom.restTimerPlusBtn.addEventListener('click', () => adjustRestTimer(15));
  if (dom.restTimerSkipBtn) {
    dom.restTimerSkipBtn.addEventListener('click', stopRestTimer);
  }

  document.getElementById('regionTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.region-tab');
    if (!btn) return;
    state.regionFilter = btn.dataset.region;
    document.querySelectorAll('.region-tab').forEach((b) => b.classList.toggle('active', b === btn));
    renderCatalog();
  });

  if (dom.equipTabs) {
    dom.equipTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.equip-tab');
      if (!btn) return;
      state.equipFilter = btn.dataset.equip;
      dom.equipTabs.querySelectorAll('.equip-tab').forEach((b) => b.classList.toggle('active', b === btn));
      renderCatalog();
    });
  }

  dom.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderCatalog();
  });

  // Left panel catalog + Planner quick-add exercise bank
  dom.catalogList.addEventListener('click', (e) => {
    const qaddBtn = e.target.closest('[data-qadd-ex]');
    if (qaddBtn) {
      const eid = qaddBtn.dataset.qaddEx;
      const day = getActivePlan()?.days[state.activeDayIndex];
      if (day) {
        day.isRest = false;
        if (day.title === '休息日') day.title = '自定义训练日';
        const fg = EXERCISE_FORM_GUIDES[eid];
        day.items.push(makeWorkoutItem(eid, fg ? { restSec: fg.restSec } : {}));
        persistPlanner();
        refreshPalette(0);
        renderCatalog();
        renderInspector();
        const ex = RIGGED_EXERCISE_MAP[eid];
        const rInfo = getExerciseReadiness(ex, getCurrentRecoverySummary());
        if (rInfo && rInfo.remainingH > 0) {
          const kind = rInfo.isAux ? '辅助肌群' : '主动肌';
          showAppNotice(`⚠️ 已加入「${ex ? ex.name : eid}」，但${kind}「${rInfo.name}」还需约 ${rInfo.remainingH}h 恢复（建议${rInfo.readyDayLabel}）`, 3800);
        } else {
          showAppNotice(`✓ 已将「${ex ? ex.name : eid}」加入${DAY_LABELS[state.activeDayIndex]}`, 2000);
        }
      }
      return;
    }
    const qprevBtn = e.target.closest('[data-qadd-preview]');
    if (qprevBtn) {
      state.planNavContext = null;
      activateExercise(qprevBtn.dataset.qaddPreview);
      if (isMobileViewport()) closeMobileDrawers();
      return;
    }
    const card = e.target.closest('.cat-card');
    if (!card) return;
    if (card.dataset.groupId) selectMuscleGroup(card.dataset.groupId, null, true);
    else if (card.dataset.exerciseId) {
      state.planNavContext = null;
      activateExercise(card.dataset.exerciseId);
    }
    if (isMobileViewport()) closeMobileDrawers();
  });

  // Plan Generator Modal
  const openGeneratorModal = () => {
    if (!dom.planGeneratorModal) return;
    const plan = getActivePlan();
    if (dom.genGoalSelect) {
      dom.genGoalSelect.innerHTML = GOAL_OPTIONS.map((g) => `<option value="${g.id}" ${plan?.goal === g.id ? 'selected' : ''}>${g.label}</option>`).join('');
    }
    if (dom.genDaysSelect) {
      dom.genDaysSelect.innerHTML = [2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${(plan?.daysPerWeek || 4) === n ? 'selected' : ''}>每周 ${n} 练</option>`).join('');
    }
    if (dom.genEquipSelect) {
      dom.genEquipSelect.innerHTML = EQUIPMENT_OPTIONS.map((eq) => `<option value="${eq.id}" ${plan?.equipment === eq.id ? 'selected' : ''}>${eq.label}</option>`).join('');
    }
    dom.planGeneratorModal.hidden = false;
  };
  if (dom.planGenClose) dom.planGenClose.addEventListener('click', () => { dom.planGeneratorModal.hidden = true; });
  if (dom.planGeneratorModal) {
    dom.planGeneratorModal.addEventListener('click', (e) => {
      if (e.target === dom.planGeneratorModal) dom.planGeneratorModal.hidden = true;
    });
  }
  if (dom.generatePlanBtn) {
    dom.generatePlanBtn.addEventListener('click', () => {
      const goal = dom.genGoalSelect?.value || 'hypertrophy';
      const daysPerWeek = Number(dom.genDaysSelect?.value) || 4;
      const equipment = dom.genEquipSelect?.value || 'gym';
      const newPlan = generatePlan({ goal, daysPerWeek, equipment });
      state.plannerState.plans.unshift(newPlan);
      state.plannerState.activePlanId = newPlan.id;
      state.activeDayIndex = newPlan.days.findIndex((d) => !d.isRest);
      if (state.activeDayIndex < 0) state.activeDayIndex = 0;
      state.plannerTab = 'workout';
      persistPlanner();
      if (dom.planGeneratorModal) dom.planGeneratorModal.hidden = true;
      refreshPalette(0);
      renderCatalog();
      renderInspector();
      showAppNotice(`✨ 已生成「${newPlan.name}」`, 2600);
    });
  }

  // Exercise Picker (Multi-Add Batch Mode!) & Quick Add-to-Plan Modals
  const renderPickerList = () => {
    if (!dom.pickerExerciseList) return;
    const day = getActivePlan()?.days[state.activeDayIndex];
    const inDay = {};
    if (day) for (const it of day.items) inDay[it.exerciseId] = (inDay[it.exerciseId] || 0) + 1;
    const q = state.pickerQuery.trim().toLowerCase();
    const list = RIGGED_EXERCISES.filter((ex) => {
      if (state.pickerRegion !== 'all' && ex.region !== state.pickerRegion) return false;
      if (!q) return true;
      return ex.name.toLowerCase().includes(q) || ex.enName.toLowerCase().includes(q) || ex.equipmentLabel.toLowerCase().includes(q);
    });
    const rec = getCurrentRecoverySummary();
    dom.pickerExerciseList.innerHTML = list
      .map((ex) => {
        const cnt = inDay[ex.id] || 0;
        const rInfo = getExerciseReadiness(ex, rec);
        const recTag = rInfo
          ? rInfo.status === 'fatigued'
            ? `<span class="qadd-rec-tag fatigued" title="${escapeHtml(`${rInfo.isAux ? '辅助肌群' : '主动肌'}「${rInfo.name}」还需约 ${rInfo.remainingH}h 恢复`)}">${rInfo.isAux ? '辅肌' : ''}需休${rInfo.remainingH}h</span>`
            : rInfo.status === 'caution'
            ? `<span class="qadd-rec-tag caution" title="${escapeHtml(`${rInfo.isAux ? '辅助肌群' : '主动肌'}「${rInfo.name}」还需约 ${rInfo.remainingH}h 满血`)}">${rInfo.isAux ? '辅肌' : ''}余${rInfo.remainingH}h</span>`
            : `<span class="qadd-rec-tag ready">可练</span>`
          : '';
        return `<button type="button" class="picker-item ${cnt > 0 ? 'added' : ''}" data-pick-ex="${ex.id}">
          <div><div><strong>${escapeHtml(ex.name)}</strong> ${recTag}</div><div class="picker-item-sub">${escapeHtml(ex.type)} · ${escapeHtml(ex.equipmentLabel)}</div></div>
          <span class="picker-item-add">${cnt > 0 ? `✓ 已加 (${cnt})` : '＋ 添加'}</span>
        </button>`;
      })
      .join('') || '<div class="empty-msg">未找到匹配动作</div>';
    if (dom.pickerAddedCount) {
      dom.pickerAddedCount.textContent = state.pickerAddedThisSession > 0
        ? `本次已加入 ${state.pickerAddedThisSession} 个动作（可继续多选）`
        : '点击动作即可连续加入，可多选';
    }
  };

  if (dom.pickerModalClose) dom.pickerModalClose.addEventListener('click', () => { dom.exercisePickerModal.hidden = true; });
  if (dom.pickerDoneBtn) dom.pickerDoneBtn.addEventListener('click', () => { dom.exercisePickerModal.hidden = true; });
  if (dom.exercisePickerModal) {
    dom.exercisePickerModal.addEventListener('click', (e) => {
      if (e.target === dom.exercisePickerModal) dom.exercisePickerModal.hidden = true;
      const pick = e.target.closest('[data-pick-ex]');
      if (pick) {
        const plan = getActivePlan();
        const day = plan?.days[state.activeDayIndex];
        if (day) {
          day.isRest = false;
          if (day.title === '休息日') day.title = '自定义训练日';
          const fg = EXERCISE_FORM_GUIDES[pick.dataset.pickEx];
          day.items.push(makeWorkoutItem(pick.dataset.pickEx, fg ? { restSec: fg.restSec } : {}));
          state.pickerAddedThisSession += 1;
          persistPlanner();
          refreshPalette(0);
          renderCatalog();
          renderInspector();
          renderPickerList();
        }
      }
    });
  }
  if (dom.pickerSearchInput) {
    dom.pickerSearchInput.addEventListener('input', (e) => {
      state.pickerQuery = e.target.value;
      renderPickerList();
    });
  }
  if (dom.pickerFilterChips) {
    dom.pickerFilterChips.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-pregion]');
      if (!chip) return;
      state.pickerRegion = chip.dataset.pregion;
      dom.pickerFilterChips.querySelectorAll('.picker-chip').forEach((c) => c.classList.toggle('active', c === chip));
      renderPickerList();
    });
  }

  if (dom.addPlanClose) dom.addPlanClose.addEventListener('click', () => { dom.addToPlanModal.hidden = true; });
  if (dom.addToPlanModal) {
    dom.addToPlanModal.addEventListener('click', (e) => {
      if (e.target === dom.addToPlanModal) dom.addToPlanModal.hidden = true;
    });
  }
  if (dom.addPlanConfirmBtn) {
    dom.addPlanConfirmBtn.addEventListener('click', () => {
      const plan = getActivePlan();
      if (!plan) return;
      const dayIdx = Number(dom.addPlanDaySelect.value) || 0;
      const day = plan.days[dayIdx];
      if (!day) return;
      day.isRest = false;
      if (day.title === '休息日') day.title = '自定义训练日';
      day.items.push(
        makeWorkoutItem(state.selectedExerciseId, {
          sets: Math.max(1, Number(dom.addPlanSets.value) || 3),
          reps: dom.addPlanReps.value.trim() || '8-12',
          restSec: Math.max(15, Number(dom.addPlanRest.value) || 90),
        })
      );
      persistPlanner();
      dom.addToPlanModal.hidden = true;
    });
  }

  // Inspector delegations (heads, per-layer peel chips, superficial hide, demo lab, form/planner actions)
  dom.inspectorContent.addEventListener('click', (e) => {
    const jumpBtn = e.target.closest('[data-jump-muscle]');
    if (jumpBtn) {
      selectMuscleGroup(jumpBtn.dataset.jumpMuscle, null, true);
      return;
    }
    const headBtn = e.target.closest('.head-pill');
    if (headBtn) {
      state.selectedHeadBase = headBtn.dataset.headBase || null;
      state.selectedHeadId = headBtn.dataset.headId || state.selectedHeadBase || null;
      syncAutoPeelForSelection(FITNESS_MUSCLE_MAP[state.selectedGroupId], state.selectedHeadBase);
      refreshPalette(0);
      markShadowDirty();
      renderInspector();
      return;
    }
    const coverChip = e.target.closest('[data-toggle-cover]');
    if (coverChip) {
      const base = coverChip.dataset.toggleCover;
      const eff = getEffectivePeeledBases();
      if (eff.has(base)) {
        state.autoPeeledBases.delete(base);
        state.manualHiddenBases.delete(base);
        state.manualShownBases.add(base);
      } else {
        state.manualShownBases.delete(base);
        state.manualHiddenBases.add(base);
      }
      refreshPalette(0);
      markShadowDirty();
      renderInspector();
      return;
    }
    const hideSelfBtn = e.target.closest('[data-toggle-manual-hide]');
    if (hideSelfBtn) {
      const base = hideSelfBtn.dataset.toggleManualHide;
      const eff = getEffectivePeeledBases();
      if (eff.has(base)) {
        state.manualHiddenBases.delete(base);
        state.autoPeeledBases.delete(base);
        state.manualShownBases.add(base);
      } else {
        state.manualShownBases.delete(base);
        state.manualHiddenBases.add(base);
      }
      refreshPalette(0);
      markShadowDirty();
      renderInspector();
      return;
    }
    const hideGroupBtn = e.target.closest('[data-toggle-group-hide]');
    if (hideGroupBtn) {
      const bases = hideGroupBtn.dataset.toggleGroupHide.split(',').filter(Boolean);
      const eff = getEffectivePeeledBases();
      const allHidden = bases.every((b) => eff.has(b));
      bases.forEach((b) => {
        if (allHidden) {
          state.manualHiddenBases.delete(b);
          state.autoPeeledBases.delete(b);
          state.manualShownBases.add(b);
        } else {
          state.manualShownBases.delete(b);
          state.manualHiddenBases.add(b);
        }
      });
      refreshPalette(0);
      markShadowDirty();
      renderInspector();
      return;
    }
    if (e.target.closest('#togglePeelBtn')) {
      const m = FITNESS_MUSCLE_MAP[state.selectedGroupId];
      const activeCoveredBy = getActiveCoveredBy(m, state.selectedHeadBase);
      if (activeCoveredBy.length > 0) {
        const eff = getEffectivePeeledBases();
        const anyHidden = activeCoveredBy.some((b) => eff.has(b));
        if (anyHidden) {
          activeCoveredBy.forEach((b) => {
            state.autoPeeledBases.delete(b);
            state.manualHiddenBases.delete(b);
            state.manualShownBases.add(b);
          });
          state.peelSuperficial = false;
        } else {
          activeCoveredBy.forEach((b) => {
            state.manualShownBases.delete(b);
            state.autoPeeledBases.add(b);
          });
          state.peelSuperficial = true;
        }
      }
      refreshPalette(0);
      markShadowDirty();
      renderInspector();
      return;
    }
    if (e.target.closest('#openAddToPlanBtn')) {
      const plan = getActivePlan();
      const ex = RIGGED_EXERCISE_MAP[state.selectedExerciseId];
      const fg = EXERCISE_FORM_GUIDES[state.selectedExerciseId];
      if (plan && ex && dom.addToPlanModal) {
        dom.addPlanExerciseName.textContent = `${ex.name} · ${ex.equipmentLabel}`;
        dom.addPlanDaySelect.innerHTML = plan.days
          .map((d, i) => `<option value="${i}" ${i === state.activeDayIndex ? 'selected' : ''}>${DAY_LABELS[i]}（${d.title}）</option>`)
          .join('');
        dom.addPlanRest.value = fg ? fg.restSec : 90;
        dom.addToPlanModal.hidden = false;
      }
      return;
    }
    if (e.target.closest('#backToPlanBtn')) {
      state.mode = 'planner';
      setMode('planner');
      return;
    }
    if (e.target.closest('#nextPlanExBtn') && state.planNavContext) {
      const day = getActivePlan()?.days[state.planNavContext.dayIndex];
      const nextIdx = state.planNavContext.itemIdx + 1;
      if (day && day.items[nextIdx]) {
        state.planNavContext.itemIdx = nextIdx;
        activateExercise(day.items[nextIdx].exerciseId);
      }
      return;
    }
    if (e.target.closest('#openPickerBtn')) {
      if (dom.exercisePickerModal) {
        dom.pickerModalSub.textContent = `添加到 ${DAY_LABELS[state.activeDayIndex]}（支持连续多选）`;
        state.pickerQuery = '';
        state.pickerAddedThisSession = 0;
        if (dom.pickerSearchInput) dom.pickerSearchInput.value = '';
        renderPickerList();
        dom.exercisePickerModal.hidden = false;
      }
      return;
    }
    if (e.target.closest('#openGenModalBtn')) {
      openGeneratorModal();
      return;
    }
    if (e.target.closest('#togglePlanManageBtn')) {
      state.plannerManageOpen = !state.plannerManageOpen;
      renderInspector();
      return;
    }
    if (e.target.closest('#viewHeatmapMobileBtn')) {
      closeMobileDrawers();
      return;
    }
    const dayPill = e.target.closest('[data-plan-day]');
    if (dayPill) {
      state.activeDayIndex = Number(dayPill.dataset.planDay) || 0;
      state.plannerSelectedBucketId = null;
      refreshPalette(0);
      renderCatalog();
      renderInspector();
      return;
    }
    const mvTab = e.target.closest('[data-movement-tab]');
    if (mvTab) {
      state.movementTab = mvTab.dataset.movementTab;
      renderInspector();
      return;
    }
    const pTab = e.target.closest('[data-planner-tab]');
    if (pTab) {
      state.plannerTab = pTab.dataset.plannerTab;
      if (state.plannerTab === 'recovery') {
        state.plannerHeatmapScope = 'recovery';
      } else if (state.plannerTab === 'volume' && state.plannerHeatmapScope === 'recovery') {
        state.plannerHeatmapScope = 'week';
      }
      renderLegend();
      refreshPalette(0);
      renderInspector();
      return;
    }
    const jumpDayBtn = e.target.closest('[data-jump-alert-day]');
    if (jumpDayBtn) {
      state.activeDayIndex = Number(jumpDayBtn.dataset.jumpAlertDay) || 0;
      state.plannerSelectedBucketId = null;
      state.plannerTab = 'workout';
      refreshPalette(0);
      renderCatalog();
      renderInspector();
      return;
    }
    if (e.target.closest('#newBlankPlanBtn')) {
      const bp = createBlankPlan(`自定义计划 ${state.plannerState.plans.length + 1}`);
      state.plannerState.plans.unshift(bp);
      state.plannerState.activePlanId = bp.id;
      state.activeDayIndex = 0;
      persistPlanner();
      refreshPalette(0);
      renderCatalog();
      renderInspector();
      return;
    }
    if (e.target.closest('#renamePlanBtn')) {
      const plan = getActivePlan();
      if (!plan) return;
      const next = prompt('输入新的周计划名称：', plan.name);
      if (next && next.trim()) {
        plan.name = next.trim().slice(0, 60);
        persistPlanner();
        renderInspector();
      }
      return;
    }
    if (e.target.closest('#resetWeekChecksBtn')) {
      const plan = getActivePlan();
      if (!plan) return;
      plan.days.forEach((d) => d.items.forEach((it) => { it.completedSets = []; }));
      persistPlanner();
      renderInspector();
      showAppNotice('✓ 已清空本周全部打卡记录', 2200);
      return;
    }
    if (e.target.closest('#deletePlanBtn')) {
      if (state.plannerState.plans.length <= 1) return;
      const plan = getActivePlan();
      if (!plan || !confirm(`确定删除周计划「${plan.name}」吗？`)) return;
      state.plannerState.plans = state.plannerState.plans.filter((p) => p.id !== plan.id);
      state.plannerState.activePlanId = state.plannerState.plans[0].id;
      state.activeDayIndex = 0;
      persistPlanner();
      refreshPalette(0);
      renderCatalog();
      renderInspector();
      return;
    }
    if (e.target.closest('#exportPlanBtn')) {
      const plan = getActivePlan();
      if (!plan) return;
      const blob = new Blob([exportPlanJSON(plan)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${plan.name.replace(/\s+/g, '_')}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (e.target.closest('#importPlanBtn')) {
      document.getElementById('importPlanFile')?.click();
      return;
    }
    if (e.target.closest('#copyDayConfirmBtn')) {
      const plan = getActivePlan();
      const targetIdx = Number(document.getElementById('copyDayTargetSelect')?.value);
      const src = plan?.days[state.activeDayIndex];
      const dst = plan?.days[targetIdx];
      if (src && dst && src !== dst) {
        dst.title = src.title;
        dst.isRest = src.isRest;
        dst.items = src.items.map((it) => makeWorkoutItem(it.exerciseId, {
          sets: it.sets,
          reps: it.reps,
          restSec: it.restSec,
          weightKg: it.weightKg,
          note: it.note,
          completedSets: [],
        }));
        state.activeDayIndex = targetIdx;
        persistPlanner();
        refreshPalette(0);
        renderCatalog();
        renderInspector();
        showAppNotice(`✓ 已将训练内容复制到${DAY_LABELS[targetIdx]}`, 2400);
      }
      return;
    }
    const stepBtn = e.target.closest('[data-step-sets]');
    if (stepBtn) {
      const [uid, dStr] = stepBtn.dataset.stepSets.split(':');
      const item = getActivePlan()?.days[state.activeDayIndex]?.items.find((x) => x.uid === uid);
      if (item) {
        item.sets = Math.max(1, Math.min(12, (Number(item.sets) || 3) + Number(dStr)));
        item.completedSets = (item.completedSets || []).filter((i) => i < item.sets);
        persistPlanner();
        refreshPalette(0);
        renderInspector();
      }
      return;
    }
    const checkNextBtn = e.target.closest('[data-check-next]');
    if (checkNextBtn) {
      const uid = checkNextBtn.dataset.checkNext;
      const item = getActivePlan()?.days[state.activeDayIndex]?.items.find((x) => x.uid === uid);
      if (item) {
        if (!Array.isArray(item.completedSets)) item.completedSets = [];
        const total = Math.max(1, Number(item.sets) || 3);
        let nextIdx = -1;
        for (let i = 0; i < total; i++) {
          if (!item.completedSets.includes(i)) { nextIdx = i; break; }
        }
        if (nextIdx >= 0) {
          item.completedSets.push(nextIdx);
          const ex = RIGGED_EXERCISE_MAP[item.exerciseId];
          startRestTimer(item.restSec || 90, `${ex ? ex.name : ''} · 休息`);
          persistPlanner();
          renderInspector();
        }
      }
      return;
    }
    if (e.target.closest('#toggleRestDayBtn')) {
      const day = getActivePlan()?.days[state.activeDayIndex];
      if (day) {
        day.isRest = !day.isRest;
        if (day.isRest) day.title = '休息日';
        else if (day.title === '休息日') day.title = '自定义训练日';
        persistPlanner();
        refreshPalette(0);
        renderCatalog();
        renderInspector();
      }
      return;
    }
    const hmScope = e.target.closest('[data-hm-scope]');
    if (hmScope) {
      state.plannerHeatmapScope = hmScope.dataset.hmScope;
      renderLegend();
      refreshPalette(0);
      renderInspector();
      return;
    }
    const openEx = e.target.closest('[data-open-ex]');
    if (openEx) {
      state.planNavContext = { dayIndex: state.activeDayIndex, itemIdx: Number(openEx.dataset.planIdx) || 0 };
      activateExercise(openEx.dataset.openEx);
      if (isMobileViewport()) closeMobileDrawers();
      return;
    }
    const moveBtn = e.target.closest('[data-move-item]');
    if (moveBtn) {
      const [uid, dirStr] = moveBtn.dataset.moveItem.split(':');
      const day = getActivePlan()?.days[state.activeDayIndex];
      if (day) {
        const idx = day.items.findIndex((x) => x.uid === uid);
        const ni = idx + Number(dirStr);
        if (idx >= 0 && ni >= 0 && ni < day.items.length) {
          [day.items[idx], day.items[ni]] = [day.items[ni], day.items[idx]];
          persistPlanner();
          renderInspector();
        }
      }
      return;
    }
    const delBtn = e.target.closest('[data-del-item]');
    if (delBtn) {
      const day = getActivePlan()?.days[state.activeDayIndex];
      if (day) {
        day.items = day.items.filter((x) => x.uid !== delBtn.dataset.delItem);
        persistPlanner();
        refreshPalette(0);
        renderCatalog();
        renderInspector();
      }
      return;
    }
    const setBtn = e.target.closest('[data-toggle-set]');
    if (setBtn) {
      const [uid, siStr] = setBtn.dataset.toggleSet.split(':');
      const si = Number(siStr);
      const day = getActivePlan()?.days[state.activeDayIndex];
      const item = day?.items.find((x) => x.uid === uid);
      if (item) {
        if (!Array.isArray(item.completedSets)) item.completedSets = [];
        const pos = item.completedSets.indexOf(si);
        if (pos >= 0) item.completedSets.splice(pos, 1);
        else {
          item.completedSets.push(si);
          const ex = RIGGED_EXERCISE_MAP[item.exerciseId];
          startRestTimer(item.restSec || 90, `${ex ? ex.name : ''} · 休息`);
        }
        persistPlanner();
        renderCatalog();
        renderInspector();
      }
      return;
    }
    const quickAdd = e.target.closest('[data-quick-add]');
    if (quickAdd) {
      const eid = quickAdd.dataset.quickAdd;
      const day = getActivePlan()?.days[state.activeDayIndex];
      if (day) {
        day.isRest = false;
        if (day.title === '休息日') day.title = '补齐强化日';
        const fg = EXERCISE_FORM_GUIDES[eid];
        day.items.push(makeWorkoutItem(eid, fg ? { restSec: fg.restSec } : {}));
        persistPlanner();
        refreshPalette(0);
        renderCatalog();
        renderInspector();
        const ex = RIGGED_EXERCISE_MAP[eid];
        const rInfo = getExerciseReadiness(ex, getCurrentRecoverySummary());
        if (rInfo && rInfo.remainingH > 0) {
          const kind = rInfo.isAux ? '辅助肌群' : '主动肌';
          showAppNotice(`⚠️ 已加入「${ex ? ex.name : eid}」，但${kind}「${rInfo.name}」还需约 ${rInfo.remainingH}h 恢复（建议${rInfo.readyDayLabel}）`, 3800);
        } else {
          showAppNotice(`✓ 已将「${ex ? ex.name : eid}」加入${DAY_LABELS[state.activeDayIndex]}`, 2000);
        }
      }
      return;
    }
    const bucketRow = e.target.closest('[data-bucket-id]');
    if (bucketRow) {
      const bid = bucketRow.dataset.bucketId;
      state.plannerSelectedBucketId = state.plannerSelectedBucketId === bid ? null : bid;
      refreshPalette(0);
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
      state.planNavContext = null;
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

  dom.inspectorContent.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'planSelect') {
      state.plannerState.activePlanId = e.target.value;
      state.activeDayIndex = 0;
      persistPlanner();
      refreshPalette(0);
      renderCatalog();
      renderInspector();
      return;
    }
    if (e.target && e.target.id === 'importPlanFile') {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = importPlanJSON(String(reader.result));
          state.plannerState.plans.unshift(imported);
          state.plannerState.activePlanId = imported.id;
          state.activeDayIndex = 0;
          persistPlanner();
          refreshPalette(0);
          renderCatalog();
          renderInspector();
          showAppNotice(`✓ 已导入「${imported.name}」`, 2400);
        } catch (err) {
          alert(`导入失败：${err.message}`);
        }
      };
      reader.readAsText(file);
      return;
    }
    if (e.target && e.target.id === 'planDayTitleInput') {
      const day = getActivePlan()?.days[state.activeDayIndex];
      if (day) {
        day.title = e.target.value.trim() || DAY_LABELS[state.activeDayIndex];
        persistPlanner();
        renderCatalog();
      }
      return;
    }
    const fieldSpec = e.target?.dataset?.editField;
    if (fieldSpec) {
      const [uid, field] = fieldSpec.split(':');
      const day = getActivePlan()?.days[state.activeDayIndex];
      const item = day?.items.find((x) => x.uid === uid);
      if (item) {
        if (field === 'sets') {
          item.sets = Math.max(1, Math.min(12, Math.round(Number(e.target.value) || 3)));
          item.completedSets = (item.completedSets || []).filter((i) => i < item.sets);
        } else if (field === 'restSec') {
          item.restSec = Math.max(15, Math.min(300, Number(e.target.value) || 90));
        } else if (field === 'weightKg') {
          item.weightKg = e.target.value.trim();
        } else if (field === 'reps') {
          item.reps = e.target.value.trim() || '8-12';
        }
        persistPlanner();
        refreshPalette(0);
        renderCatalog();
        renderInspector();
      }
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
      applyProceduralPhase(ex, state.repPhase);
      if (gymProps) gymProps.update(ex.prop, poseSolver, ex.id);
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

  // Throttled GPU Hover, Primary-Only Tap Pick & Double-Click Focus on Canvas
  const activePointers = new Map();
  let primaryPointerId = null;
  let multiTouchGesture = false;
  let downPos = { x: 0, y: 0 };
  let lastHoverPos = { x: -99, y: -99 };
  let isDragging = false;
  let lastHoverCheck = 0;

  dom.canvas.addEventListener('pointerdown', (e) => {
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      primaryPointerId = e.pointerId;
      multiTouchGesture = false;
      downPos = { x: e.clientX, y: e.clientY };
    } else {
      multiTouchGesture = true;
    }
    isDragging = true;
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
    const isPrimaryTap =
      !multiTouchGesture &&
      e.pointerId === primaryPointerId &&
      e.button === 0 &&
      Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) < 5;
    activePointers.delete(e.pointerId);
    if (activePointers.size === 0) {
      isDragging = false;
      primaryPointerId = null;
      multiTouchGesture = false;
    }
    if (isPrimaryTap) {
      const st = pickAt(e.clientX, e.clientY);
      if (st) selectAnyStructure(st);
    }
  });

  dom.canvas.addEventListener('pointercancel', (e) => {
    activePointers.delete(e.pointerId);
    if (activePointers.size === 0) {
      isDragging = false;
      primaryPointerId = null;
      multiTouchGesture = false;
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
        // Smooth procedural rep cycle (5.2s full L+R cycle for alternating core drills)
        const cycleDur = ex.poseBAlt ? 5.2 : 3.4;
        state.repPhase = (state.repPhase + (dt * state.speed) / cycleDur) % 1.0;
        applyProceduralPhase(ex, state.repPhase);
        if (gymProps) gymProps.update(ex.prop, poseSolver, ex.id);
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

    // Anchor resistance vector near the loaded segment (lower leg/foot for leg machines, torso otherwise)
    const isShinLoaded = ex.prop === 'leg_extension_machine' || ex.prop === 'leg_curl_machine';
    const anchorBoneName =
      isShinLoaded ? 'shin_l' : ex.prop === 'leg_press_machine' ? 'foot_l' : 'spine_03';
    const anchorBone = poseSolver.bones.get(anchorBoneName) || poseSolver.bones.get('spine_03') || poseSolver.bones.get('pelvis');
    if (anchorBone) {
      resistanceAnchor = new THREE.Vector3();
      anchorBone.getWorldPosition(resistanceAnchor);
      if (isShinLoaded) {
        resistanceAnchor.x += 0.24;
      } else if (ex.prop === 'leg_press_machine') {
        resistanceAnchor.x += 0.28;
        resistanceAnchor.y += 0.14;
      } else {
        resistanceAnchor.x -= 0.34;
      }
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
  state.plannerState = loadPlannerState();
  let savedTheme = null;
  try { savedTheme = localStorage.getItem(THEME_STORAGE_KEY); } catch { savedTheme = null; }
  setTheme(savedTheme === 'light' ? 'light' : 'dark', false);
  let savedPins = null;
  try { savedPins = localStorage.getItem(PINS_STORAGE_KEY); } catch { savedPins = null; }
  setPinsVisible(savedPins !== null ? savedPins === '1' : true, false);
  let savedLegend = null;
  try {
    savedLegend = localStorage.getItem(LEGEND_STORAGE_KEY);
  } catch {
    savedLegend = null;
  }
  setLegendCollapsed(savedLegend !== null ? savedLegend === '1' : window.innerWidth <= 1220, false);
  renderLegend();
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
