// KineAtlas 3D — High-Speed DataTexture Anatomical Palette, Surgical Peeling & GPU Pick-ID Engine
// Replaces 4,096 Canvas2D fillRect() calls with direct Uint8Array DataTexture writes (< 0.15ms).

import * as THREE from 'three';

const CELLS = 512;
const CELL_PX = 4;
const ROWS = 8;
const WIDTH = CELLS * CELL_PX; // 2048
const HEIGHT = ROWS;           // 8

// Deeper, richer medical crimson base so complementary Electric Cyan-White force lines pop effortlessly!
const COLOR_BONE = [232, 224, 204];
const COLOR_CONNECTIVE = [220, 224, 232];
const COLOR_SHELL = [165, 180, 202];

const COLOR_MUSCLE_NATURAL = [154, 46, 52];     // Rich deep anatomical crimson
const COLOR_MUSCLE_MUTED = [96, 54, 62];        // Calm muted rose-slate when focusing another muscle
const COLOR_MUSCLE_ISOLATE_BG = [48, 56, 72];   // Cool dark slate in Isolate / X-ray mode
const COLOR_MUSCLE_SELECTED = [212, 54, 52];    // Deep vivid crimson-red (keeps high contrast under cyan force lines!)
const COLOR_MUSCLE_SIBLING = [172, 62, 60];     // Sibling heads of same muscle group
const COLOR_MUSCLE_HOVER = [235, 128, 72];      // Crisp hover feedback

// Movement recruitment heatmap colors
const COLOR_HEAT_DRIVE = [224, 62, 54];         // Agonist concentric warm crimson
const COLOR_HEAT_ECCENTRIC = [118, 78, 198];    // Eccentric active cool indigo-violet
const COLOR_HEAT_ASSIST = [214, 134, 48];       // Synergist warm amber
const COLOR_HEAT_HOLD = [66, 126, 202];         // Stabilizer cool slate-blue

// Planner weekly/daily volume heatmap colors (Schoenfeld / RP Landmarks)
const COLOR_VOL_NONE = [48, 58, 76];            // 0 sets — cool dark slate
const COLOR_VOL_LOW = [56, 152, 224];           // < MEV — sky blue (under-trained)
const COLOR_VOL_OPT = [16, 185, 129];           // MEV..MAV — vivid emerald (sweet spot)
const COLOR_VOL_HIGH = [245, 158, 11];          // MAV..MRV — warm amber (high load)
const COLOR_VOL_EXCESS = [239, 68, 68];         // > MRV — bright coral (overreach)

// Subtle per-head warmth/luminance accents so multi-head selections separate cleanly!
const MULTI_HEAD_TINTS = [
  [234, 68, 62],
  [216, 98, 58],
  [200, 56, 102],
  [238, 132, 60],
];

// Precompute vertical shading row ramp (rows 0..7)
function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

function lerpRGB(out, a, b, t) {
  out[0] = (a[0] + (b[0] - a[0]) * t) | 0;
  out[1] = (a[1] + (b[1] - a[1]) * t) | 0;
  out[2] = (a[2] + (b[2] - a[2]) * t) | 0;
}

export class PaletteEngine {
  constructor(meta) {
    this.meta = meta;
    this.structuresByCell = new Map();
    this.structureById = new Map();
    this.cellsByBase = new Map();
    this.muscleStructures = [];

    for (const s of meta.structures) {
      this.structuresByCell.set(s.cell, s);
      this.structureById.set(s.id, s);
      if (!this.cellsByBase.has(s.base)) this.cellsByBase.set(s.base, []);
      this.cellsByBase.get(s.base).push(s.cell);
      if (s.layer === 'muscles') this.muscleStructures.push(s);
    }

    // 1. Albedo DataTexture (2048 x 8 RGBA)
    this.albedoData = new Uint8Array(WIDTH * HEIGHT * 4);
    this.albedoTexture = new THREE.DataTexture(this.albedoData, WIDTH, HEIGHT, THREE.RGBAFormat);
    this.albedoTexture.flipY = false;
    this.albedoTexture.colorSpace = THREE.SRGBColorSpace;
    this.albedoTexture.minFilter = THREE.LinearFilter;
    this.albedoTexture.magFilter = THREE.LinearFilter;
    this.albedoTexture.generateMipmaps = false;
    this.albedoTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.albedoTexture.wrapT = THREE.ClampToEdgeWrapping;

    // 2. Emissive DataTexture (2048 x 8 RGBA)
    this.emissiveData = new Uint8Array(WIDTH * HEIGHT * 4);
    this.emissiveTexture = new THREE.DataTexture(this.emissiveData, WIDTH, HEIGHT, THREE.RGBAFormat);
    this.emissiveTexture.flipY = false;
    this.emissiveTexture.colorSpace = THREE.SRGBColorSpace;
    this.emissiveTexture.minFilter = THREE.LinearFilter;
    this.emissiveTexture.magFilter = THREE.LinearFilter;
    this.emissiveTexture.generateMipmaps = false;
    this.emissiveTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.emissiveTexture.wrapT = THREE.ClampToEdgeWrapping;

    // 3. GPU Color-ID Pick DataTexture (512 x 1 RGBA, exact linear ID encoding!)
    this.pickData = new Uint8Array(CELLS * 4);
    this.pickTexture = new THREE.DataTexture(this.pickData, CELLS, 1, THREE.RGBAFormat);
    this.pickTexture.flipY = false;
    this.pickTexture.colorSpace = THREE.NoColorSpace;
    this.pickTexture.minFilter = THREE.NearestFilter;
    this.pickTexture.magFilter = THREE.NearestFilter;
    this.pickTexture.generateMipmaps = false;
    this.pickTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.pickTexture.wrapT = THREE.ClampToEdgeWrapping;

    // Pre-initialize pick IDs for all 512 cells
    for (let c = 0; c < CELLS; c++) {
      const pi = c * 4;
      this.pickData[pi] = c & 255;
      this.pickData[pi + 1] = (c >> 8) & 255;
      this.pickData[pi + 2] = 255;
      this.pickData[pi + 3] = 255;
    }

    // Pre-initialize static non-muscle cells (bones, connective, shell) once
    for (let c = 0; c < CELLS; c++) {
      if (c <= 111) {
        this._writeCell(this.albedoData, c, COLOR_BONE[0], COLOR_BONE[1], COLOR_BONE[2], 255, 0.56);
        this._writeCell(this.emissiveData, c, 0, 0, 0, 255, 1.0);
      } else if (c >= 384 && c <= 419) {
        this._writeCell(this.albedoData, c, COLOR_CONNECTIVE[0], COLOR_CONNECTIVE[1], COLOR_CONNECTIVE[2], 255, 0.62);
        this._writeCell(this.emissiveData, c, 0, 0, 0, 255, 1.0);
      } else if (c >= 480 && c <= 495) {
        this._writeCell(this.albedoData, c, COLOR_SHELL[0], COLOR_SHELL[1], COLOR_SHELL[2], 255, 0.68);
        this._writeCell(this.emissiveData, c, 0, 0, 0, 255, 1.0);
      } else {
        this._writeCell(this.albedoData, c, COLOR_MUSCLE_NATURAL[0], COLOR_MUSCLE_NATURAL[1], COLOR_MUSCLE_NATURAL[2], 255, 0.40);
        this._writeCell(this.emissiveData, c, 0, 0, 0, 255, 1.0);
      }
    }

    this._tmpRGB = [0, 0, 0];
    this._pickChanged = true;
    this.peeledCells = new Set();
    this.theme = 'dark';
  }

  setTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
  }

  _writeCell(buf, cell, r, g, b, a, shadeMin) {
    const xBase = cell * CELL_PX;
    const inv = 1.0 / (ROWS - 1);
    const span = 1.0 - shadeMin;
    for (let row = 0; row < ROWS; row++) {
      const shade = shadeMin + span * (row * inv);
      const rr = clampByte(r * shade);
      const gg = clampByte(g * shade);
      const bb = clampByte(b * shade);
      const rowOffset = row * WIDTH;
      for (let px = 0; px < CELL_PX; px++) {
        const idx = (rowOffset + xBase + px) * 4;
        buf[idx] = rr;
        buf[idx + 1] = gg;
        buf[idx + 2] = bb;
        buf[idx + 3] = a;
      }
    }
  }

  _copyCell(buf, dstCell, srcCell) {
    const dx = dstCell * CELL_PX;
    const sx = srcCell * CELL_PX;
    for (let row = 0; row < ROWS; row++) {
      const rowOffset = row * WIDTH;
      for (let px = 0; px < CELL_PX; px++) {
        const di = (rowOffset + dx + px) * 4;
        const si = (rowOffset + sx + px) * 4;
        buf[di] = buf[si];
        buf[di + 1] = buf[si + 1];
        buf[di + 2] = buf[si + 2];
        buf[di + 3] = buf[si + 3];
      }
    }
  }

  update(opts) {
    const {
      mode,
      viewMode,
      selectedBases,      // Set of selected muscle base names
      siblingBases,       // Set of sibling head base names
      peeledBases,        // Set of superficial muscle bases to peel away (alpha = 0!)
      hoveredBase,        // string | null
      recruitByBase,      // Map<base, { role, weight }>
      volumeByBase,       // Map<base, { sets, status, bucketId }>
      recoveryByBase,     // Map<base, { status, remainingH, bucketId }>
      phaseMode,          // 'static' | 'concentric' | 'eccentric' | 'isometric'
      pulse,              // 0..1 gentle contraction pulse
    } = opts;

    const isLight = this.theme === 'light';
    const isIsolate = viewMode === 'isolate' || viewMode === 'xray';
    const volNone = isLight ? [124, 138, 158] : COLOR_VOL_NONE;
    const isolateBg = isLight ? [132, 146, 166] : COLOR_MUSCLE_ISOLATE_BG;
    const hasSelection = selectedBases && selectedBases.size > 0;
    const selectedOrder = hasSelection ? [...selectedBases] : [];
    const bgColor = isIsolate
      ? isolateBg
      : mode === 'planner'
      ? volNone
      : mode === 'movement'
      ? (isLight ? [116, 86, 94] : [76, 50, 58])
      : hasSelection
      ? (isLight ? [126, 86, 94] : COLOR_MUSCLE_MUTED)
      : COLOR_MUSCLE_NATURAL;
    const bgShade = isIsolate ? (isLight ? 0.62 : 0.50) : mode === 'planner' ? (isLight ? 0.68 : 0.56) : (isLight ? 0.50 : 0.40);
    const tmp = this._tmpRGB;

    this.peeledCells.clear();
    let pickDirty = false;

    for (let i = 0; i < this.muscleStructures.length; i++) {
      const s = this.muscleStructures[i];
      const cell = s.cell;
      const base = s.base;
      const isSelected = selectedBases && selectedBases.has(base);
      // Explicit hiding/peeling strictly takes precedence over selection!
      const isPeeled = Boolean(peeledBases && peeledBases.has(base));

      // Update pick texture alpha for surgical pass-through clicking!
      const pi = cell * 4;
      const targetPickA = isPeeled ? 0 : 255;
      if (this.pickData[pi + 3] !== targetPickA) {
        this.pickData[pi + 3] = targetPickA;
        pickDirty = true;
      }

      if (isPeeled) {
        this.peeledCells.add(cell);
        this._writeCell(this.albedoData, cell, 0, 0, 0, 0, 1.0);
        this._writeCell(this.emissiveData, cell, 0, 0, 0, 255, 1.0);
        continue;
      }

      const isHovered = hoveredBase && base === hoveredBase;

      if (mode === 'planner' && recoveryByBase) {
        const rec = recoveryByBase.get(base);
        if (rec) {
          let target = COLOR_VOL_OPT;
          let glow = 0.18;
          if (rec.status === 'caution') { target = COLOR_VOL_HIGH; glow = 0.26; }
          else if (rec.status === 'fatigued') { target = COLOR_VOL_EXCESS; glow = 0.34; }
          lerpRGB(tmp, volNone, target, isSelected ? 1.0 : 0.86);
          if (isHovered) lerpRGB(tmp, tmp, [255, 255, 255], 0.28);
          if (isSelected) glow += 0.16;
          this._writeCell(this.albedoData, cell, tmp[0], tmp[1], tmp[2], 255, 0.62);
          this._writeCell(this.emissiveData, cell, target[0] * glow, target[1] * glow, target[2] * glow, 255, 0.58);
          continue;
        }
        if (isSelected) {
          this._writeCell(this.albedoData, cell, 96, 125, 168, 255, 0.62);
          this._writeCell(this.emissiveData, cell, 36, 72, 118, 255, 0.55);
          continue;
        }
      } else if (mode === 'planner' && volumeByBase) {
        const vol = volumeByBase.get(base);
        if (vol && vol.status !== 'none') {
          let target = COLOR_VOL_LOW;
          let glow = 0.16;
          if (vol.status === 'optimal') { target = COLOR_VOL_OPT; glow = 0.24; }
          else if (vol.status === 'high') { target = COLOR_VOL_HIGH; glow = 0.28; }
          else if (vol.status === 'excess') { target = COLOR_VOL_EXCESS; glow = 0.34; }
          lerpRGB(tmp, volNone, target, isSelected ? 1.0 : 0.84);
          if (isHovered) lerpRGB(tmp, tmp, [255, 255, 255], 0.28);
          if (isSelected) glow += 0.16;
          this._writeCell(this.albedoData, cell, tmp[0], tmp[1], tmp[2], 255, 0.62);
          this._writeCell(this.emissiveData, cell, target[0] * glow, target[1] * glow, target[2] * glow, 255, 0.58);
          continue;
        }
        if (isSelected) {
          this._writeCell(this.albedoData, cell, 96, 125, 168, 255, 0.62);
          this._writeCell(this.emissiveData, cell, 36, 72, 118, 255, 0.55);
          continue;
        }
      } else if (mode === 'movement' && recruitByBase) {
        const rec = recruitByBase.get(base);
        if (rec) {
          const intensity = Math.min(1, rec.weight);
          let er = 0, eg = 0, eb = 0;
          if (rec.role === 'drives') {
            const target = phaseMode === 'eccentric' ? COLOR_HEAT_ECCENTRIC : COLOR_HEAT_DRIVE;
            lerpRGB(tmp, [156, 58, 60], target, 0.45 + 0.55 * intensity);
            const glow = 0.18 + 0.22 * intensity + 0.08 * pulse;
            er = target[0] * glow;
            eg = target[1] * glow;
            eb = target[2] * glow;
          } else if (rec.role === 'assists') {
            lerpRGB(tmp, [148, 76, 50], COLOR_HEAT_ASSIST, 0.35 + 0.65 * intensity);
            const glow = 0.11 + 0.14 * intensity;
            er = COLOR_HEAT_ASSIST[0] * glow;
            eg = COLOR_HEAT_ASSIST[1] * glow;
            eb = COLOR_HEAT_ASSIST[2] * glow;
          } else {
            lerpRGB(tmp, [68, 96, 138], COLOR_HEAT_HOLD, 0.45 + 0.55 * intensity);
            const glow = 0.08 + 0.12 * intensity;
            er = COLOR_HEAT_HOLD[0] * glow;
            eg = COLOR_HEAT_HOLD[1] * glow;
            eb = COLOR_HEAT_HOLD[2] * glow;
          }
          if (isHovered) lerpRGB(tmp, tmp, COLOR_MUSCLE_HOVER, 0.38);
          this._writeCell(this.albedoData, cell, tmp[0], tmp[1], tmp[2], 255, 0.58);
          this._writeCell(this.emissiveData, cell, er, eg, eb, 255, 0.55);
          continue;
        }
      } else {
        if (isSelected) {
          const headIdx = selectedOrder.length > 1 ? selectedOrder.indexOf(base) : -1;
          const baseCol = headIdx >= 0 ? MULTI_HEAD_TINTS[headIdx % MULTI_HEAD_TINTS.length] : COLOR_MUSCLE_SELECTED;
          if (isHovered) lerpRGB(tmp, baseCol, COLOR_MUSCLE_HOVER, 0.3);
          else { tmp[0] = baseCol[0]; tmp[1] = baseCol[1]; tmp[2] = baseCol[2]; }
          const glow = 0.16 + 0.08 * pulse;
          this._writeCell(this.albedoData, cell, tmp[0], tmp[1], tmp[2], 255, 0.62);
          this._writeCell(this.emissiveData, cell, tmp[0] * glow, tmp[1] * glow, tmp[2] * glow, 255, 0.55);
          continue;
        }
        if (siblingBases && siblingBases.has(base)) {
          const c = isHovered ? COLOR_MUSCLE_HOVER : COLOR_MUSCLE_SIBLING;
          this._writeCell(this.albedoData, cell, c[0], c[1], c[2], 255, 0.50);
          this._writeCell(this.emissiveData, cell, 32, 12, 12, 255, 0.5);
          continue;
        }
      }

      if (isHovered) {
        this._writeCell(this.albedoData, cell, COLOR_MUSCLE_HOVER[0], COLOR_MUSCLE_HOVER[1], COLOR_MUSCLE_HOVER[2], 255, 0.62);
        this._writeCell(this.emissiveData, cell, 64, 34, 16, 255, 0.5);
      } else {
        const jitter = ((cell * 37) % 13) - 6;
        this._writeCell(
          this.albedoData,
          cell,
          clampByte(bgColor[0] + jitter),
          clampByte(bgColor[1] + (jitter >> 1)),
          clampByte(bgColor[2] + (jitter >> 1)),
          255,
          bgShade
        );
        this._writeCell(this.emissiveData, cell, 0, 0, 0, 255, 1.0);
      }
    }

    // Handle overlap patch cells cleanly (if covering muscle is peeled, also peel the patch!)
    if (this.meta.patches) {
      for (let i = 0; i < this.meta.patches.length; i++) {
        const patch = this.meta.patches[i];
        const cover = this.structureById.get(patch.covering);
        if (!cover) continue;
        this._copyCell(this.albedoData, patch.cell, cover.cell);
        this._copyCell(this.emissiveData, patch.cell, cover.cell);
        const dpi = patch.cell * 4;
        const spi = cover.cell * 4;
        if (this.pickData[dpi + 3] !== this.pickData[spi + 3]) {
          this.pickData[dpi] = this.pickData[spi];
          this.pickData[dpi + 1] = this.pickData[spi + 1];
          this.pickData[dpi + 3] = this.pickData[spi + 3];
          pickDirty = true;
        }
      }
    }

    this.albedoTexture.needsUpdate = true;
    this.emissiveTexture.needsUpdate = true;
    if (pickDirty || this._pickChanged) {
      this.pickTexture.needsUpdate = true;
      this._pickChanged = false;
    }
  }

  getStructureByCell(cell) {
    const s = this.structuresByCell.get(cell);
    if (s) return s;
    if (this.meta.patches) {
      const p = this.meta.patches.find((x) => x.cell === cell);
      if (p) return this.structureById.get(p.covering) || null;
    }
    return null;
  }
}
