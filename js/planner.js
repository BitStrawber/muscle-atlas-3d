// 周计划只存训练记录。肌肉热图和容量建议随动作库及计划实时计算。
export const STORAGE_KEY = 'muscle_atlas_planner_v2';
export const DEFAULT_PLAN_ID = 'default_user_custom_v6';
const DEFAULT_SEED_KEY = 'muscle_atlas_default_user_custom_v6_seeded';
export const DAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const GOAL_OPTIONS = [
  { id: 'hypertrophy', label: '增肌塑形' },
  { id: 'antagonist', label: '胸背互配（主辅拮抗）' },
  { id: 'strength', label: '力量强化' },
  { id: 'fat_loss', label: '减脂保持' },
  { id: 'rehab_posture', label: '体态与肩髋稳定' },
];
export const EQUIPMENT_OPTIONS = [
  { id: 'gym', label: '健身房全器械' },
  { id: 'dumbbell', label: '家用哑铃' },
  { id: 'bodyweight', label: '徒手/单杠' },
];

function landmark(id, name, mev, mav, mrv, bases, suggestedExercises, baseRecoveryH = 48) {
  return { id, name, mev, mav, mrv, bases, suggestedExercises, baseRecoveryH };
}

// 每周有效组数参考值与基础恢复周期（小时）。依据 NSCA / Schoenfeld / RP 指南。
export const VOLUME_LANDMARKS = [
  landmark('chest', '胸肌', 8, 14, 22, [
    'pectoralis_major_clavicular', 'pectoralis_major_sternocostal',
    'pectoralis_major_abdominal', 'pectoralis_minor',
  ], ['bench_press', 'incline_press', 'incline_push_up', 'pec_deck_fly', 'machine_chest_press', 'cable_fly', 'push_up'], 48),
  landmark('back', '背部', 10, 16, 24, [
    'latissimus_dorsi', 'trapezius_upper', 'trapezius_middle', 'trapezius_lower',
    'rhomboids', 'teres_major',
  ], ['lat_pulldown', 'underhand_lat_pulldown', 'chest_supported_row', 'barbell_row', 'single_arm_db_row', 'chin_up'], 48),
  landmark('delts', '肩部与肩袖', 6, 14, 22, [
    'deltoid_anterior', 'deltoid_lateral', 'deltoid_posterior', 'supraspinatus',
    'infraspinatus', 'teres_minor', 'subscapularis',
  ], ['overhead_press', 'lateral_raise', 'reverse_pec_deck', 'face_pull', 'pike_push_up'], 36),
  landmark('biceps', '二头/屈肘', 6, 12, 20, [
    'biceps_brachii_long', 'biceps_brachii_short', 'brachialis', 'brachioradialis',
  ], ['bicep_curl', 'hammer_curl', 'underhand_lat_pulldown', 'chin_up'], 36),
  landmark('triceps', '肱三头肌', 6, 12, 20, [
    'triceps_long', 'triceps_lateral', 'triceps_medial',
  ], ['tricep_pushdown', 'overhead_tricep_ext', 'chest_dip', 'push_up'], 42),
  landmark('quads', '股四头肌', 6, 12, 20, [
    'rectus_femoris', 'vastus_lateralis', 'vastus_medialis', 'vastus_intermedius',
  ], ['barbell_squat', 'leg_press', 'leg_extension', 'goblet_squat', 'bulgarian_split_squat', 'squat'], 60),
  landmark('hamstrings', '腘绳肌', 4, 10, 16, [
    'biceps_femoris_long', 'biceps_femoris_short', 'semitendinosus', 'semimembranosus',
  ], ['rdl', 'seated_leg_curl', 'hip_thrust', 'bulgarian_split_squat', 'squat'], 60),
  landmark('glutes', '臀肌与髋稳定', 4, 10, 18, [
    'gluteus_maximus', 'gluteus_medius', 'gluteus_minimus', 'piriformis', 'deep_hip_rotators',
  ], ['hip_thrust', 'bulgarian_split_squat', 'forward_lunge', 'squat'], 54),
  landmark('calves', '小腿肌群', 6, 12, 20, [
    'gastrocnemius_medial', 'gastrocnemius_lateral', 'soleus', 'tibialis_anterior',
    'fibularis_longus', 'fibularis_brevis', 'tibialis_posterior',
  ], ['standing_calf_raise', 'jumping_jack', 'squat'], 24),
  landmark('core', '核心与竖脊肌', 4, 16, 24, [
    'rectus_abdominis', 'external_oblique', 'internal_oblique', 'transversus_abdominis',
    'quadratus_lumborum', 'deep_spinal_muscles', 'pelvic_floor', 'erector_spinae',
  ], ['reverse_crunch', 'dead_bug', 'bird_dog', 'pallof_press', 'hanging_leg_raise'], 24),
  landmark('adductors', '髋内收/前锯稳定', 0, 6, 12, [
    'adductor_magnus', 'adductor_longus', 'adductor_brevis', 'pectineus', 'gracilis', 'serratus_anterior',
  ], ['squat', 'push_up', 'pike_push_up'], 36),
];

// 这里的键也是导入时的动作白名单。负重由使用者填写，0 表示徒手或尚未记录。
function defaults(sets, reps, restSec, primaryBase) {
  return { sets, reps, restSec, primaryBase };
}

const EXERCISES = {
  bench_press: defaults(4, 8, 120, 'pectoralis_major_sternocostal'),
  incline_press: defaults(4, 10, 90, 'pectoralis_major_clavicular'),
  overhead_press: defaults(3, 8, 120, 'deltoid_anterior'),
  dumbbell_shoulder_press: defaults(3, 10, 90, 'deltoid_anterior'),
  cable_fly: defaults(3, 12, 60, 'pectoralis_major_sternocostal'),
  chest_dip: defaults(3, 8, 90, 'pectoralis_major_abdominal'),
  push_up: defaults(4, 12, 60, 'pectoralis_major_sternocostal'),
  pike_push_up: defaults(3, 8, 90, 'deltoid_lateral'),
  lateral_raise: defaults(3, 12, 60, 'deltoid_lateral'),
  bicep_curl: defaults(3, 10, 60, 'biceps_brachii_long'),
  hammer_curl: defaults(3, 10, 60, 'brachialis'),
  tricep_pushdown: defaults(3, 12, 60, 'triceps_lateral'),
  overhead_tricep_ext: defaults(3, 12, 60, 'triceps_long'),
  lat_pulldown: defaults(4, 10, 90, 'latissimus_dorsi'),
  chin_up: defaults(4, 8, 120, 'latissimus_dorsi'),
  barbell_row: defaults(4, 8, 120, 'latissimus_dorsi'),
  seated_cable_row: defaults(3, 10, 90, 'latissimus_dorsi'),
  single_arm_db_row: defaults(4, 10, 90, 'latissimus_dorsi'),
  face_pull: defaults(3, 15, 60, 'infraspinatus'),
  rear_delt_fly: defaults(3, 12, 60, 'deltoid_posterior'),
  barbell_squat: defaults(4, 8, 150, 'vastus_lateralis'),
  squat: defaults(4, 12, 60, 'vastus_lateralis'),
  goblet_squat: defaults(4, 10, 90, 'vastus_medialis'),
  rdl: defaults(4, 8, 120, 'biceps_femoris_long'),
  hip_thrust: defaults(3, 10, 90, 'gluteus_maximus'),
  bulgarian_split_squat: defaults(3, 10, 90, 'gluteus_maximus'),
  forward_lunge: defaults(3, 10, 90, 'rectus_femoris'),
  standing_calf_raise: defaults(3, 15, 60, 'gastrocnemius_medial'),
  jumping_jack: defaults(2, 20, 30, 'deltoid_lateral'),
  crunch: defaults(3, 15, 45, 'rectus_abdominis'),
  hanging_leg_raise: defaults(3, 10, 60, 'rectus_abdominis'),
  pallof_press: defaults(3, 12, 60, 'transversus_abdominis'),
  side_bend: defaults(3, 12, 45, 'external_oblique'),
  pec_deck_fly: defaults(3, 12, 75, 'pectoralis_major_sternocostal'),
  reverse_pec_deck: defaults(3, 15, 60, 'deltoid_posterior'),
  machine_chest_press: defaults(3, 10, 90, 'pectoralis_major_sternocostal'),
  chest_supported_row: defaults(4, 10, 90, 'latissimus_dorsi'),
  leg_extension: defaults(3, 12, 75, 'rectus_femoris'),
  seated_leg_curl: defaults(3, 12, 75, 'biceps_femoris_long'),
  leg_press: defaults(4, 10, 120, 'vastus_lateralis'),
  preacher_curl: defaults(3, 12, 60, 'biceps_brachii_short'),
  incline_push_up: defaults(3, 12, 60, 'pectoralis_major_sternocostal'),
  underhand_lat_pulldown: defaults(4, 10, 90, 'latissimus_dorsi'),
  reverse_crunch: defaults(3, 12, 45, 'rectus_abdominis'),
  dead_bug: defaults(3, 10, 45, 'transversus_abdominis'),
  bird_dog: defaults(2, 10, 45, 'deep_spinal_muscles'),
};

const validExercise = id => typeof id === 'string' && Object.hasOwn(EXERCISES, id);
const hasOption = (options, id) => options.some(option => option.id === id);
let sequence = 0;

function newId() {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${(++sequence).toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function numberInRange(value, fallback, min, max, integer = true) {
  if (typeof value === 'string' && value.trim()) value = Number(value);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, integer ? Math.round(value) : value));
}

function cleanText(value, fallback, limit) {
  if (typeof value !== 'string') return fallback;
  return value.replace(/[<>]/g, '').replace(/"/g, '＂').trim().slice(0, limit) || fallback;
}

// 编辑器既可填写单个次数，也可填写 8-12 之类的范围。
function cleanReps(value, fallback) {
  if (typeof value === 'string') {
    const range = value.trim().match(/^(\d{1,4})\s*[-–~至]\s*(\d{1,4})$/);
    if (range) {
      const low = Number(range[1]);
      const high = Number(range[2]);
      return low > 0 && high >= low && high <= 1000 ? `${low}-${high}` : fallback;
    }
  }
  return numberInRange(value, fallback, 1, 1000);
}

// 编辑器以从零开始的组索引记录完成情况。导入时也接受布尔勾选数组。
function completedList(value, sets) {
  if (!Array.isArray(value)) return [];
  if (value.every(flag => typeof flag === 'boolean')) {
    return value.slice(0, sets).flatMap((done, index) => done ? [index] : []);
  }
  return [...new Set(value.filter(n => Number.isInteger(n) && n >= 0 && n < sets))];
}

export function makeWorkoutItem(exerciseId, overrides = {}) {
  if (!validExercise(exerciseId)) throw new Error('动作编号无效，请检查动作库。');
  const base = EXERCISES[exerciseId];
  const sets = numberInRange(overrides.sets, base.sets, 1, 100);
  return {
    uid: newId(),
    exerciseId,
    sets,
    reps: cleanReps(overrides.reps, base.reps),
    restSec: numberInRange(overrides.restSec, base.restSec, 0, 3600),
    weightKg: numberInRange(overrides.weightKg, 0, 0, 2000, false),
    note: cleanText(overrides.note, '', 2000),
    completedSets: completedList(overrides.completedSets, sets),
  };
}

export function createBlankPlan(name = '自定义周计划') {
  return {
    id: newId(),
    name: cleanText(name, '自定义周计划', 120),
    goal: 'hypertrophy',
    equipment: 'gym',
    daysPerWeek: 4,
    updatedAt: new Date().toISOString(),
    days: DAY_LABELS.map((label, index) => ({
      index, label, title: '休息日', isRest: true, items: [],
    })),
  };
}

// 空位为休息日。五练由推拉腿和上、下肢组成，六练交替使用两套推拉腿。
const SCHEDULES = {
  2: ['fullA', null, null, 'fullB'],
  3: ['pushA', null, 'pullA', null, 'legsA'],
  4: ['upperA', 'lowerA', null, 'upperB', 'lowerB'],
  5: ['pushA', 'pullA', 'legsA', null, 'upperB', 'lowerB'],
  6: ['pushA', 'pullA', 'legsA', 'pushB', 'pullB', 'legsB'],
};

const TITLES = {
  fullA: '全身 A', fullB: '全身 B',
  upperA: '上肢 A', upperB: '上肢 B',
  lowerA: '下肢 A', lowerB: '下肢 B',
  pushA: '推 A · 胸肩与三头', pushB: '推 B · 胸肩与三头',
  pullA: '拉 A · 背部与屈肘', pullB: '拉 B · 背部与屈肘',
  legsA: '腿 A · 下肢与核心', legsB: '腿 B · 下肢与核心',
};

const GYM = {
  fullA: ['barbell_squat', 'bench_press', 'barbell_row', 'hip_thrust', 'lateral_raise', 'crunch'],
  fullB: ['rdl', 'incline_press', 'lat_pulldown', 'bulgarian_split_squat', 'standing_calf_raise', 'pallof_press'],
  upperA: ['bench_press', 'barbell_row', 'overhead_press', 'lat_pulldown', 'bicep_curl', 'tricep_pushdown'],
  upperB: ['incline_press', 'seated_cable_row', 'chin_up', 'lateral_raise', 'rear_delt_fly', 'overhead_tricep_ext'],
  lowerA: ['barbell_squat', 'rdl', 'forward_lunge', 'standing_calf_raise', 'crunch'],
  lowerB: ['hip_thrust', 'bulgarian_split_squat', 'standing_calf_raise', 'pallof_press'],
  pushA: ['bench_press', 'overhead_press', 'cable_fly', 'lateral_raise', 'tricep_pushdown'],
  pushB: ['incline_press', 'dumbbell_shoulder_press', 'chest_dip', 'overhead_tricep_ext'],
  pullA: ['barbell_row', 'lat_pulldown', 'face_pull', 'bicep_curl', 'hanging_leg_raise'],
  pullB: ['chin_up', 'single_arm_db_row', 'rear_delt_fly', 'hammer_curl', 'side_bend'],
  legsA: ['barbell_squat', 'rdl', 'bulgarian_split_squat', 'standing_calf_raise', 'crunch'],
  legsB: ['hip_thrust', 'forward_lunge', 'goblet_squat', 'standing_calf_raise', 'pallof_press'],
};

const DUMBBELL = {
  fullA: ['goblet_squat', 'push_up', 'single_arm_db_row', 'bulgarian_split_squat', 'lateral_raise', 'crunch'],
  fullB: ['bulgarian_split_squat', 'dumbbell_shoulder_press', 'single_arm_db_row', 'push_up', 'standing_calf_raise', 'side_bend'],
  upperA: ['push_up', 'single_arm_db_row', 'dumbbell_shoulder_press', 'rear_delt_fly', 'bicep_curl'],
  upperB: ['single_arm_db_row', 'incline_press', 'lateral_raise', 'hammer_curl', 'overhead_tricep_ext'],
  lowerA: ['goblet_squat', 'forward_lunge', 'standing_calf_raise', 'crunch'],
  lowerB: ['bulgarian_split_squat', 'squat', 'standing_calf_raise', 'side_bend'],
  pushA: ['push_up', 'dumbbell_shoulder_press', 'lateral_raise', 'overhead_tricep_ext'],
  pushB: ['dumbbell_shoulder_press', 'push_up', 'overhead_tricep_ext'],
  pullA: ['single_arm_db_row', 'rear_delt_fly', 'bicep_curl', 'crunch'],
  pullB: ['single_arm_db_row', 'rear_delt_fly', 'hammer_curl', 'side_bend'],
};

const BODYWEIGHT = {
  fullA: ['squat', 'push_up', 'chin_up', 'crunch'],
  fullB: ['chin_up', 'squat', 'pike_push_up', 'hanging_leg_raise', 'side_bend'],
  upperA: ['push_up', 'chin_up', 'pike_push_up'],
  upperB: ['chin_up', 'push_up', 'hanging_leg_raise'],
  lowerA: ['squat', 'jumping_jack', 'crunch'],
  lowerB: ['squat', 'jumping_jack', 'side_bend'],
  pushA: ['push_up', 'pike_push_up', 'crunch'],
  pushB: ['pike_push_up', 'push_up', 'side_bend'],
  pullA: ['chin_up', 'hanging_leg_raise', 'side_bend'],
  pullB: ['chin_up', 'hanging_leg_raise', 'crunch'],
};

const TEMPLATES = { gym: GYM, dumbbell: DUMBBELL, bodyweight: BODYWEIGHT };

// 稳定训练优先安排肩胛控制、单腿支撑和核心训练。家庭版用可用器械替换绳索动作。
function postureSessions(equipment) {
  const gym = equipment === 'gym';
  if (equipment === 'bodyweight') {
    return {
      ...BODYWEIGHT,
      lowerA: ['squat', 'side_bend', 'crunch'],
      lowerB: ['squat', 'hanging_leg_raise', 'side_bend'],
    };
  }
  const hips = gym ? 'hip_thrust' : 'forward_lunge';
  const pull = gym ? 'face_pull' : 'rear_delt_fly';
  const row = gym ? 'rear_delt_fly' : 'single_arm_db_row';
  const push = gym ? 'cable_fly' : 'push_up';
  const core = gym ? 'pallof_press' : 'side_bend';
  const abs = gym ? 'hanging_leg_raise' : 'crunch';
  return {
    fullA: [pull, push, 'bulgarian_split_squat', hips, core],
    fullB: [row, 'push_up', 'forward_lunge', 'standing_calf_raise', abs],
    upperA: [pull, push, row, core],
    upperB: [row, 'push_up', pull, abs],
    lowerA: ['bulgarian_split_squat', hips, 'standing_calf_raise', 'crunch'],
    lowerB: [hips, 'squat', 'standing_calf_raise', core],
  };
}

// 高频计划把周训练量分散到更多训练日，优先保留主项的组数。
function sessionSets(id, index, main, goal, days) {
  if (goal === 'rehab_posture') {
    if (days <= 4) return index < 2 ? 3 : 2;
    return days === 6 && index >= 2 ? 1 : 2;
  }
  if (goal === 'fat_loss') {
    if (days <= 3 && main) return 3;
    return days >= 5 && index >= 2 ? 1 : 2;
  }
  if (id === 'standing_calf_raise') return days <= 3 ? 4 : 3;
  if (days >= 5) {
    if (index === 0 && id !== 'squat') return 3;
    return index < 2 ? 2 : 1;
  }
  if (days === 4) return main ? 3 : 2;
  if (goal === 'strength') return main ? 4 : 2;
  if (days === 2 && ['bench_press', 'barbell_row', 'lat_pulldown'].includes(id)) return 4;
  return Math.min(3, EXERCISES[id].sets);
}

function sessionItems(key, templates, { goal, equipment, daysPerWeek }) {
  const ids = [...(templates[key] ?? templates[key.replace('legs', 'lower')])];
  if (goal === 'fat_loss') {
    if (/^(full|lower|legs)/.test(key) && !ids.includes('jumping_jack')) ids.push('jumping_jack');
    if (equipment === 'gym' && key === 'pushB') ids[1] = 'pike_push_up';
  }

  return ids.map((id, index) => {
    const base = EXERCISES[id];
    const main = index < 2 && (base.sets >= 4 || base.restSec >= 90);
    const sets = sessionSets(id, index, main, goal, daysPerWeek);
    if (goal === 'strength') {
      return makeWorkoutItem(id, {
        sets, reps: main ? 5 : 8, restSec: main ? 180 : 120,
        note: main ? '选择能稳定完成目标次数的较大负重。' : '',
      });
    }
    if (goal === 'fat_loss') return makeWorkoutItem(id, { sets, reps: main ? 12 : 15, restSec: 60 });
    if (goal === 'rehab_posture') {
      return makeWorkoutItem(id, { sets, reps: 12, restSec: 60, note: '控制节奏，保持动作稳定。' });
    }
    return makeWorkoutItem(id, { sets, reps: Math.min(12, base.reps), restSec: 90 });
  });
}

export function generatePlan({ goal = 'hypertrophy', daysPerWeek = 4, equipment = 'gym' } = {}) {
  const option = GOAL_OPTIONS.find(entry => entry.id === goal);
  if (!option || !hasOption(EQUIPMENT_OPTIONS, equipment)) throw new Error('训练目标或器械类型无效。');
  daysPerWeek = Number(daysPerWeek);
  if (!Number.isInteger(daysPerWeek) || !SCHEDULES[daysPerWeek]) throw new Error('每周训练天数应为 2 至 6 天。');

  const posture = goal === 'rehab_posture';
  const antagonist = goal === 'antagonist';

  if (antagonist) {
    if (daysPerWeek === 5 && equipment === 'gym') {
      const plan = createDefaultWeeklyPlan();
      plan.id = newId();
      plan.name = '胸背互配（主辅拮抗） · 每周5练';
      return plan;
    }
    const plan = createBlankPlan(`胸背互配（主辅拮抗） · 每周${daysPerWeek}练`);
    Object.assign(plan, { goal, equipment, daysPerWeek });
    const cbSets = {
      gym: {
        cbPull: [['lat_pulldown', 4, '8-12', 90], ['barbell_row', 3, '8-10', 120], ['incline_push_up', 4, '10-15', 60], ['bicep_curl', 2, '10-12', 60]],
        cbPush: [['bench_press', 4, '6-10', 120], ['pec_deck_fly', 3, '12-15', 75], ['underhand_lat_pulldown', 4, '8-12', 90], ['seated_cable_row', 2, '10-12', 90], ['tricep_pushdown', 3, '10-12', 60]],
        cbLegs: [['barbell_squat', 3, '6-8', 150], ['rdl', 3, '8-10', 120], ['leg_press', 3, '10-12', 120], ['seated_leg_curl', 2, '10-12', 75], ['standing_calf_raise', 6, '12-15', 60], ['chin_up', 2, '6-10', 90], ['lateral_raise', 2, '12-15', 60], ['pallof_press', 2, '12-15', 60]],
        cbCoreA: [['reverse_crunch', 3, '12-15', 45], ['dead_bug', 3, '10-12', 45], ['bird_dog', 2, '10-12', 45]],
        cbCoreB: [['reverse_crunch', 2, '12-15', 45], ['dead_bug', 2, '10-12', 45], ['bird_dog', 2, '10-12', 45]],
      },
      dumbbell: {
        cbPush: [['incline_press', 3, '8-12', 90], ['push_up', 3, '10-15', 60], ['single_arm_db_row', 3, '10-12', 90], ['lateral_raise', 2, '12-15', 60], ['overhead_tricep_ext', 2, '10-12', 60]],
        cbPull: [['single_arm_db_row', 3, '8-12', 90], ['rear_delt_fly', 3, '12-15', 60], ['incline_press', 2, '10-12', 90], ['hammer_curl', 3, '10-12', 60]],
        cbLegs: [['goblet_squat', 3, '8-12', 90], ['bulgarian_split_squat', 3, '8-10', 90], ['forward_lunge', 2, '10-12', 90], ['standing_calf_raise', 4, '12-15', 60]],
        cbCoreA: [['reverse_crunch', 3, '12-15', 45], ['dead_bug', 3, '10-12', 45], ['bird_dog', 2, '10-12', 45]],
        cbCoreB: [['reverse_crunch', 2, '12-15', 45], ['dead_bug', 2, '10-12', 45], ['bird_dog', 2, '10-12', 45]],
      },
      bodyweight: {
        cbPush: [['push_up', 4, '10-15', 60], ['chest_dip', 3, '8-12', 90], ['chin_up', 2, '6-10', 90], ['pike_push_up', 2, '8-12', 90]],
        cbPull: [['chin_up', 4, '6-10', 120], ['push_up', 3, '10-15', 60], ['hanging_leg_raise', 2, '10-12', 60]],
        cbLegs: [['squat', 4, '12-20', 60], ['jumping_jack', 2, '20-30', 45], ['standing_calf_raise', 3, '15-20', 45]],
        cbCoreA: [['reverse_crunch', 3, '12-15', 45], ['dead_bug', 3, '10-12', 45], ['bird_dog', 2, '10-12', 45]],
        cbCoreB: [['reverse_crunch', 2, '12-15', 45], ['dead_bug', 2, '10-12', 45], ['bird_dog', 2, '10-12', 45]],
      },
    }[equipment];
    const cbTitles = {
      cbPush: '胸主导 + 辅背平衡',
      cbPull: '背主导 + 辅胸平衡',
      cbLegs: '下肢腿臀 + 肩中束',
      cbCoreA: '核心激活与恢复',
      cbCoreB: '核心强化与恢复',
    };
    const cbSched = {
      2: ['cbPull', null, null, 'cbPush'],
      3: ['cbPull', null, 'cbPush', null, 'cbLegs'],
      4: ['cbPull', 'cbLegs', null, 'cbPush', 'cbCoreA'],
      5: ['cbPull', 'cbCoreA', 'cbPush', 'cbCoreB', 'cbLegs'],
      6: ['cbPull', 'cbCoreA', 'cbPush', 'cbLegs', 'cbPull', 'cbPush'],
    }[daysPerWeek];
    cbSched.forEach((key, index) => {
      if (!key) return;
      const day = plan.days[index];
      day.title = cbTitles[key];
      day.isRest = false;
      const list = cbSets[key] || cbSets.cbCoreA;
      day.items = list.map(([id, sets, reps, restSec]) => makeWorkoutItem(id, { sets, reps, restSec }));
    });
    return plan;
  }

  const split = posture ? '肩髋稳定' : ['全身', '推拉腿', '上下肢', '推拉腿与上下肢', '双循环推拉腿'][daysPerWeek - 2];
  const plan = createBlankPlan(`${option.label} · 每周${daysPerWeek}练 · ${split}`);
  Object.assign(plan, { goal, equipment, daysPerWeek });
  // 稳定训练保持上下肢交替，奇数天以全身训练收尾。
  let schedule = SCHEDULES[daysPerWeek];
  if (posture && daysPerWeek >= 3) {
    schedule = {
      3: ['upperA', null, 'lowerA', null, 'fullB'],
      4: SCHEDULES[4],
      5: ['upperA', 'lowerA', null, 'upperB', 'lowerB', null, 'fullA'],
      6: ['upperA', 'lowerA', 'upperB', 'lowerB', 'upperA', 'lowerA'],
    }[daysPerWeek];
  }
  const templates = posture ? postureSessions(equipment) : TEMPLATES[equipment];
  schedule.forEach((key, index) => {
    if (!key) return;
    const day = plan.days[index];
    day.title = posture ? `${TITLES[key]} · 稳定训练` : TITLES[key];
    day.isRest = false;
    day.items = sessionItems(key, templates, plan);
  });
  return plan;
}

// 由 human-muscle-rig.json 的 clips[].use 合并左右侧，仅保留容量分组内的肌肉。
const CLIP_VOLUME_MAP = {
  side_bend: {
    drives: { external_oblique: 1, internal_oblique: 0.91, quadratus_lumborum: 0.6 },
    assists: { erector_spinae: 0.3 },
    holds: { rectus_abdominis: 0.46, transversus_abdominis: 0.24, gluteus_medius: 0.43 },
  },
  chin_up: {
    drives: {
      latissimus_dorsi: 1.0, teres_major: 0.82, brachialis: 0.85,
      biceps_brachii_long: 0.78, biceps_brachii_short: 0.76,
    },
    assists: { rhomboids: 0.62, trapezius_lower: 0.58, pectoralis_major_abdominal: 0.42 },
    holds: { rectus_abdominis: 0.54, gluteus_maximus: 0.23 },
  },
  push_up: {
    drives: {
      pectoralis_major_clavicular: 0.6, pectoralis_major_sternocostal: 0.88, deltoid_anterior: 0.78,
      triceps_long: 0.6, triceps_lateral: 0.78, triceps_medial: 0.74,
    },
    assists: { serratus_anterior: 0.73, pectoralis_major_abdominal: 0.6, pectoralis_minor: 0.3 },
    holds: {
      rectus_abdominis: 0.52, external_oblique: 0.45, internal_oblique: 0.25, transversus_abdominis: 0.25,
      erector_spinae: 0.25, gluteus_maximus: 0.25,
    },
  },
  jumping_jack: {
    drives: {
      deltoid_lateral: 0.71, gluteus_medius: 0.6, rectus_femoris: 0.6, vastus_lateralis: 0.6,
      vastus_medialis: 0.6, vastus_intermedius: 0.6, gastrocnemius_medial: 0.62, gastrocnemius_lateral: 0.6,
      soleus: 1,
    },
    assists: {
      latissimus_dorsi: 0.3, pectoralis_major_clavicular: 0.3, pectoralis_major_sternocostal: 0.3,
      pectoralis_major_abdominal: 0.3, teres_major: 0.36, trapezius_upper: 0.75, deltoid_anterior: 0.3,
      supraspinatus: 0.48, gluteus_maximus: 0.3, gluteus_minimus: 0.3, adductor_longus: 0.3,
      adductor_magnus: 0.3, gracilis: 0.3,
    },
    holds: { rectus_abdominis: 0.25, external_oblique: 0.25, erector_spinae: 0.27 },
  },
  pike_push_up: {
    drives: {
      deltoid_anterior: 0.86, deltoid_lateral: 1.0, triceps_long: 0.6, triceps_lateral: 0.78,
      triceps_medial: 0.74,
    },
    assists: {
      serratus_anterior: 0.75, pectoralis_major_clavicular: 0.49, trapezius_lower: 0.3, trapezius_upper: 0.75,
    },
    holds: {
      rectus_abdominis: 0.25, supraspinatus: 0.25, infraspinatus: 0.25, teres_minor: 0.25,
      subscapularis: 0.25,
    },
  },
  squat: {
    drives: {
      gluteus_maximus: 0.86, vastus_lateralis: 1, vastus_medialis: 0.86, vastus_intermedius: 0.80,
      adductor_magnus: 0.61,
    },
    assists: {
      gluteus_medius: 0.3, rectus_femoris: 0.66, adductor_longus: 0.46, gastrocnemius_medial: 0.3,
      gastrocnemius_lateral: 0.3, soleus: 0.36,
    },
    holds: {
      rectus_abdominis: 0.25, transversus_abdominis: 0.25, serratus_anterior: 0.32, erector_spinae: 0.65,
      trapezius_upper: 0.39, deltoid_anterior: 0.38, biceps_femoris_long: 0.25, semitendinosus: 0.25,
      semimembranosus: 0.52, tibialis_anterior: 0.25,
    },
  },
};

const BUCKET_BY_BASE = new Map();
const GROUP_BASES = new Map(VOLUME_LANDMARKS.map(bucket => [bucket.id, bucket.bases]));
for (const bucket of VOLUME_LANDMARKS) {
  for (const base of bucket.bases) BUCKET_BY_BASE.set(base, bucket);
}

// 动作库的部分肌群名称对应多个肌头。单独给出的肌肉基名始终优先。
const MUSCLE_GROUPS = {
  pectoralis_major: ['pectoralis_major_clavicular', 'pectoralis_major_sternocostal', 'pectoralis_major_abdominal'],
  deltoid: ['deltoid_anterior', 'deltoid_lateral', 'deltoid_posterior'],
  trapezius: ['trapezius_upper', 'trapezius_middle', 'trapezius_lower'],
  infraspinatus_teres_minor: ['infraspinatus', 'teres_minor'],
  biceps_brachii: ['biceps_brachii_long', 'biceps_brachii_short'],
  triceps_brachii: GROUP_BASES.get('triceps'),
  quadriceps: GROUP_BASES.get('quads'),
  gastrocnemius: ['gastrocnemius_medial', 'gastrocnemius_lateral'],
  obliques: ['external_oblique', 'internal_oblique'],
  deep_core: ['transversus_abdominis', 'quadratus_lumborum'],
  hip_adductors: ['adductor_magnus', 'adductor_longus', 'gracilis'],
  gluteus_minimus_tfl: ['gluteus_minimus'],
};
for (const [group, bases] of Object.entries(MUSCLE_GROUPS)) GROUP_BASES.set(group, bases);

// 轻负荷徒手核心/有氧在未填写负重时按肌肥大刺激强度折算；填负重后按 1.0 计。
function exerciseIntensityFactor(id, weightKg) {
  if (Number(weightKg) > 0) return 1.0;
  if (id === 'reverse_crunch') return 0.75;
  if (id === 'dead_bug') return 0.70;
  if (id === 'bird_dog') return 0.60;
  if (id === 'crunch') return 0.60;
  if (id === 'side_bend') return 0.50;
  if (id === 'jumping_jack') return 0.35;
  return 1.0;
}

function recruitmentCredits(id, exercise, { includeStabilizers = false } = {}) {
  const credits = new Map();
  function record(name, credit) {
    if (credit <= 0) return;
    const bases = GROUP_BASES.get(name) ?? [name];
    for (const base of bases) {
      if (BUCKET_BY_BASE.has(base)) credits.set(base, Math.max(credits.get(base) ?? 0, credit));
    }
  }

  function readRecruitment(recruitment) {
    if (!recruitment) return;
    for (const role of ['drives', 'assists', 'holds']) {
      for (const [base, weight] of Object.entries(recruitment?.[role] ?? {})) {
        let credit = 0;
        if (role === 'drives') {
          credit = weight >= 0.85 ? 1.0 : weight >= 0.60 ? 0.5 : 0.25;
        } else if (role === 'assists') {
          credit = weight >= 0.65 ? 0.5 : weight >= 0.55 ? 0.25 : 0;
        } else {
          // 普通体态维持不计入肌肥大有效组；仅大重量脊柱稳定 (≥0.80) 计 0.25 组。
          credit = includeStabilizers
            ? (weight >= 0.50 ? 0.25 : 0)
            : (weight >= 0.80 ? 0.25 : 0);
        }
        record(base, credit);
      }
    }
  }

  const sourceRec = CLIP_VOLUME_MAP[id] || exercise?.recruitment;
  if (exercise?.primaryBase) record(exercise.primaryBase, 1.0);
  else if (exercise?.primaryMuscleGroup) record(exercise.primaryMuscleGroup, 1.0);
  readRecruitment(sourceRec);
  if (!credits.size) record(EXERCISES[id].primaryBase, 1.0);
  return credits;
}

function volumeStatus(sets, bucket, daily) {
  if (sets === 0) return 'none';
  if (daily ? sets <= 2.5 : sets < (bucket.mev || 2)) return 'low';
  if (sets <= (daily ? 7 : bucket.mav)) return 'optimal';
  if (sets <= (daily ? 10 : bucket.mrv)) return 'high';
  return 'excess';
}

const HOME_EXERCISES = {
  bodyweight: new Set([...Object.values(BODYWEIGHT).flat(), 'chest_dip']),
  dumbbell: new Set([...Object.values(DUMBBELL).flat(), 'jumping_jack']),
};

export function computePlanVolume(plan, exercisesMap, dayIndex = null) {
  const daily = dayIndex !== null;
  if (daily && (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex > 6)) {
    throw new Error('日期索引应为 0 至 6。');
  }
  const volumeByBase = new Map();
  for (const [base, bucket] of BUCKET_BY_BASE) {
    volumeByBase.set(base, { sets: 0, status: 'none', bucketId: bucket.id });
  }
  const totals = new Map();
  const dayBucketSets = !daily ? buildDayBucketSets(plan, exercisesMap, { includeStabilizers: false }) : null;
  let totalSets = 0;
  let totalCompletedSets = 0;

  const days = daily ? [plan.days[dayIndex]] : plan.days;
  for (const day of days) {
    // 切换休息日时编辑器会保留原动作，恢复训练后再纳入统计。
    if (day?.isRest) continue;
    for (const item of day?.items ?? []) {
      const id = item.exerciseId;
      if (!validExercise(id)) continue;
      const sets = numberInRange(item.sets, 0, 0, 100);
      totalSets += sets;
      totalCompletedSets += completedList(item.completedSets, sets).length;
      const effSets = sets * exerciseIntensityFactor(id, item.weightKg);
      const exercise = exercisesMap instanceof Map ? exercisesMap.get(id) : exercisesMap?.[id];
      const credits = recruitmentCredits(id, exercise, { includeStabilizers: false });

      // 各肌头独立着色。同一组在同一肌群只取最高贡献，避免多肌头重复计数。
      const perBucket = new Map();
      for (const [base, credit] of credits) {
        const entry = volumeByBase.get(base);
        entry.sets += effSets * credit;
        perBucket.set(entry.bucketId, Math.max(perBucket.get(entry.bucketId) ?? 0, credit));
      }
      for (const [bucketId, credit] of perBucket) {
        totals.set(bucketId, (totals.get(bucketId) ?? 0) + effSets * credit);
      }
    }
  }

  const available = HOME_EXERCISES[plan.equipment];
  const buckets = VOLUME_LANDMARKS.map(bucket => {
    const sets = totals.get(bucket.id) ?? 0;
    const freq = dayBucketSets
      ? dayBucketSets.reduce((n, m) => n + ((m.get(bucket.id) ?? 0) >= 2.0 ? 1 : 0), 0)
      : 0;
    for (const base of bucket.bases) {
      const entry = volumeByBase.get(base);
      entry.status = volumeStatus(entry.sets, bucket, daily);
    }
    return {
      ...bucket,
      suggestedExercises: bucket.suggestedExercises.filter(id => !available || available.has(id)),
      sets,
      freq,
      status: volumeStatus(sets, bucket, daily),
      ratio: Math.min(1, sets / (daily ? 10 : bucket.mrv)),
    };
  });

  // MEV 为零的辅助分组没有必补目标。单日预览以 3 组为参考。
  const gaps = buckets
    .filter(bucket => bucket.mev > 0 && (daily ? bucket.sets <= 2.5 : bucket.sets < bucket.mev))
    .map(bucket => ({
      ...bucket,
      deficit: (daily ? 3 : bucket.mev) - bucket.sets,
    }))
    .sort((a, b) => b.deficit - a.deficit || b.mev - a.mev);

  let balance = null;
  if (!daily) {
    const chestSets = totals.get('chest') ?? 0;
    const backSets = totals.get('back') ?? 0;
    const quadSets = totals.get('quads') ?? 0;
    const hamSets = totals.get('hamstrings') ?? 0;
    const pushPullRatio = chestSets > 0 ? +(backSets / chestSets).toFixed(2) : null;
    const pushPullStatus = chestSets > 0 && backSets > 0
      ? backSets < chestSets * 0.9 ? 'push_heavy' : backSets > chestSets * 1.65 ? 'pull_heavy' : 'optimal'
      : 'incomplete';
    const quadHamRatio = quadSets > 0 ? +(hamSets / quadSets).toFixed(2) : null;
    const quadHamStatus = quadSets > 0 && hamSets > 0
      ? hamSets < quadSets * 0.65 ? 'quad_heavy' : hamSets > quadSets * 1.55 ? 'ham_heavy' : 'optimal'
      : 'incomplete';
    const chestFreq = buckets.find(b => b.id === 'chest')?.freq ?? 0;
    const backFreq = buckets.find(b => b.id === 'back')?.freq ?? 0;
    balance = { chestSets, backSets, pushPullRatio, pushPullStatus, quadSets, hamSets, quadHamRatio, quadHamStatus, chestFreq, backFreq };
  }

  return { totalSets, totalCompletedSets, buckets, volumeByBase, gaps, balance };
}

// --- Muscle Recovery Period & Schedule Conflict Analysis (NSCA / Schoenfeld / RP) ---
export function getBucketIdForBase(base) {
  return BUCKET_BY_BASE.get(base)?.id ?? null;
}

// 同时校验主动肌与协同/辅助肌（credit ≥ 0.5 严格校验，稳定肌 credit ≥ 0.25 在余 >12h 时预警）
export function getExerciseReadinessInfo(exercise, rec) {
  if (!exercise || !rec?.bucketStatusById) return null;
  const primaryBId = getBucketIdForBase(exercise.primaryBase);
  const credits = recruitmentCredits(exercise.id, exercise, { includeStabilizers: true });
  const perBucket = new Map();
  for (const [base, credit] of credits) {
    const bId = BUCKET_BY_BASE.get(base)?.id;
    if (!bId) continue;
    perBucket.set(bId, Math.max(perBucket.get(bId) ?? 0, credit));
  }
  if (primaryBId && !perBucket.has(primaryBId)) perBucket.set(primaryBId, 1);

  let worst = primaryBId ? rec.bucketStatusById.get(primaryBId) || null : null;
  let worstIsAux = false;

  for (const [bId, credit] of perBucket) {
    if (bId === primaryBId) continue;
    const status = rec.bucketStatusById.get(bId);
    if (!status || status.remainingH <= 0) continue;
    if (credit < 0.5 && !(credit >= 0.25 && status.remainingH >= 12)) continue;
    if (!worst || status.remainingH > worst.remainingH) {
      worst = status;
      worstIsAux = true;
    }
  }

  return worst ? { ...worst, isAux: worstIsAux, auxConflict: worstIsAux && worst.remainingH > 0 } : null;
}

export function requiredRecoveryHours(bucket, sessionSets, isStrength = false) {
  if (!bucket || sessionSets < 2.0) return 0;
  let mult = 1.0;
  if (sessionSets < 4) mult = 0.78;
  else if (sessionSets <= 7) mult = 1.0;
  else if (sessionSets <= 10) mult = 1.20;
  else mult = 1.35;
  let h = (bucket.baseRecoveryH ?? 48) * mult;
  if (isStrength && (bucket.baseRecoveryH ?? 48) >= 48) h += 6;
  h = Math.max(24, Math.min(84, h));
  return Math.round(h / 12) * 12;
}

function buildDayBucketSets(plan, exercisesMap, { includeStabilizers = false } = {}) {
  return plan.days.map((day) => {
    const map = new Map();
    if (day?.isRest) return map;
    for (const item of day?.items ?? []) {
      const id = item.exerciseId;
      if (!validExercise(id)) continue;
      const sets = numberInRange(item.sets, 0, 0, 100);
      if (sets <= 0) continue;
      const effSets = sets * exerciseIntensityFactor(id, item.weightKg);
      const exercise = exercisesMap instanceof Map ? exercisesMap.get(id) : exercisesMap?.[id];
      const credits = recruitmentCredits(id, exercise, { includeStabilizers });
      const perBucket = new Map();
      for (const [base, credit] of credits) {
        const bId = BUCKET_BY_BASE.get(base)?.id;
        if (!bId) continue;
        perBucket.set(bId, Math.max(perBucket.get(bId) ?? 0, credit));
      }
      for (const [bId, credit] of perBucket) {
        map.set(bId, (map.get(bId) ?? 0) + effSets * credit);
      }
    }
    return map;
  });
}

function evalDayBucketReadiness(bucket, d, dayBucketSets, isStrength) {
  let remainingH = 0;
  let neededH = 0;
  let sourceDayIdx = -1;
  let sourceSets = 0;
  let lastTrainedDayIdx = -1;
  let lastDaysAgo = -1;
  let lastSets = 0;

  for (let offset = 1; offset <= 6; offset++) {
    const prevIdx = (d - offset + 7) % 7;
    const prevSets = dayBucketSets[prevIdx]?.get(bucket.id) ?? 0;
    if (prevSets < 2.0) continue;
    if (lastTrainedDayIdx === -1) {
      lastTrainedDayIdx = prevIdx;
      lastDaysAgo = offset;
      lastSets = prevSets;
    }
    if (offset <= 3) {
      const need = requiredRecoveryHours(bucket, prevSets, isStrength);
      const rem = Math.max(0, need - offset * 24);
      if (rem > remainingH || (rem > 0 && rem === remainingH && sourceDayIdx === -1)) {
        remainingH = rem;
        neededH = need;
        sourceDayIdx = prevIdx;
        sourceSets = prevSets;
      }
    }
  }

  const status = remainingH > 12 ? 'fatigued' : remainingH > 0 ? 'caution' : 'ready';
  const readyDayIndex = remainingH > 0 ? (d + Math.ceil(remainingH / 24)) % 7 : d;
  const elapsedH = sourceDayIdx >= 0 ? ((d - sourceDayIdx + 7) % 7) * 24 : lastDaysAgo > 0 ? lastDaysAgo * 24 : null;
  const recoveryPct = remainingH === 0 ? 100 : Math.max(10, Math.round(((neededH - remainingH) / Math.max(1, neededH)) * 100));

  return {
    id: bucket.id,
    name: bucket.name,
    baseRecoveryH: bucket.baseRecoveryH ?? 48,
    suggestedExercises: bucket.suggestedExercises,
    setsToday: dayBucketSets[d]?.get(bucket.id) ?? 0,
    status,
    remainingH,
    neededH,
    elapsedH,
    recoveryPct,
    sourceDayIdx,
    sourceDayLabel: sourceDayIdx >= 0 ? DAY_LABELS[sourceDayIdx] : null,
    sourceSets,
    lastTrainedDayIdx,
    lastTrainedDayLabel: lastTrainedDayIdx >= 0 ? DAY_LABELS[lastTrainedDayIdx] : null,
    lastDaysAgo,
    lastSets,
    readyDayIndex,
    readyDayLabel: DAY_LABELS[readyDayIndex],
  };
}

export function computePlanRecovery(plan, exercisesMap, dayIndex = 0) {
  const safeDay = Number.isInteger(dayIndex) && dayIndex >= 0 && dayIndex <= 6 ? dayIndex : 0;
  const isStrength = plan?.goal === 'strength';
  const available = HOME_EXERCISES[plan?.equipment];
  const fatigueDaySets = buildDayBucketSets(plan, exercisesMap, { includeStabilizers: false });
  const demandDaySets = buildDayBucketSets(plan, exercisesMap, { includeStabilizers: true });

  const weekAlerts = [];
  const dayHasAlert = [false, false, false, false, false, false, false];
  let activeDays = 0;

  for (let d = 0; d < 7; d++) {
    const day = plan.days[d];
    if (day?.isRest || !(day?.items?.length)) continue;
    activeDays++;
    for (const bucket of VOLUME_LANDMARKS) {
      const fatigueSetsToday = fatigueDaySets[d].get(bucket.id) ?? 0;
      const setsToday = demandDaySets[d].get(bucket.id) ?? 0;
      const r = evalDayBucketReadiness(bucket, d, fatigueDaySets, isStrength);
      if (setsToday >= 3.5 && r.remainingH > 12) {
        weekAlerts.push({
          type: 'recovery',
          severity: 'error',
          dayIndex: d,
          bucketId: bucket.id,
          bucketName: bucket.name,
          remainingH: r.remainingH,
          readyDayLabel: r.readyDayLabel,
          message: `${DAY_LABELS[d]}安排了「${bucket.name}」${setsToday.toFixed(1)} 组，但${r.sourceDayLabel}刚练过 ${r.sourceSets.toFixed(1)} 组，还需约 ${r.remainingH}h 恢复（建议${r.readyDayLabel}再练）`,
        });
        dayHasAlert[d] = true;
      } else if (setsToday >= 1.5 && r.remainingH > 12) {
        weekAlerts.push({
          type: 'aux_recovery',
          severity: 'warn',
          dayIndex: d,
          bucketId: bucket.id,
          bucketName: bucket.name,
          remainingH: r.remainingH,
          readyDayLabel: r.readyDayLabel,
          message: `${DAY_LABELS[d]}训练需「${bucket.name}」协同/辅助（${setsToday.toFixed(1)} 组），但${r.sourceDayLabel}刚练过 ${r.sourceSets.toFixed(1)} 组，还需约 ${r.remainingH}h 恢复（建议${r.readyDayLabel}再练）`,
        });
        dayHasAlert[d] = true;
      } else if (setsToday >= 1.5 && r.remainingH > 0 && r.remainingH <= 12) {
        weekAlerts.push({
          type: 'aux_recovery',
          severity: 'warn',
          dayIndex: d,
          bucketId: bucket.id,
          bucketName: bucket.name,
          remainingH: r.remainingH,
          readyDayLabel: r.readyDayLabel,
          message: `${DAY_LABELS[d]}需「${bucket.name}」参与（${setsToday.toFixed(1)} 组），距${r.sourceDayLabel}还差约 ${r.remainingH}h 满血恢复，建议调序或减量`,
        });
        dayHasAlert[d] = true;
      }
      if (fatigueSetsToday > 10.5) {
        weekAlerts.push({
          type: 'junk_volume',
          severity: 'warn',
          dayIndex: d,
          bucketId: bucket.id,
          bucketName: bucket.name,
          remainingH: 0,
          readyDayLabel: DAY_LABELS[d],
          message: `${DAY_LABELS[d]}「${bucket.name}」单次达 ${fatigueSetsToday.toFixed(1)} 组，超过单日推荐上限（8–10 组），建议拆分到其他训练日`,
        });
        dayHasAlert[d] = true;
      }
    }
  }

  if (activeDays === 7) {
    weekAlerts.push({
      type: 'no_rest',
      severity: 'warn',
      dayIndex: safeDay,
      bucketId: null,
      bucketName: '全局恢复',
      remainingH: 0,
      readyDayLabel: null,
      message: '本周 7 天均安排了训练，缺乏完整休息日，建议至少保留 1–2 天主动恢复',
    });
  }

  const buckets = VOLUME_LANDMARKS.map((bucket) => {
    const entry = evalDayBucketReadiness(bucket, safeDay, fatigueDaySets, isStrength);
    entry.suggestedExercises = bucket.suggestedExercises.filter((id) => !available || available.has(id));
    return entry;
  });

  const bucketStatusById = new Map();
  const recoveryByBase = new Map();
  for (const b of buckets) {
    bucketStatusById.set(b.id, b);
    const lm = VOLUME_LANDMARKS.find((x) => x.id === b.id);
    if (!lm) continue;
    for (const base of lm.bases) {
      recoveryByBase.set(base, {
        status: b.status,
        remainingH: b.remainingH,
        bucketId: b.id,
      });
    }
  }

  const dayAlerts = weekAlerts.filter((a) => a.dayIndex === safeDay && a.type !== 'no_rest');
  const order = { fatigued: 0, caution: 1, ready: 2 };
  const sortedBuckets = [...buckets].sort((a, b) => order[a.status] - order[b.status] || b.remainingH - a.remainingH);

  return {
    dayIndex: safeDay,
    buckets: sortedBuckets,
    bucketStatusById,
    recoveryByBase,
    weekAlerts,
    dayAlerts,
    dayHasAlert,
  };
}

export function exportPlanJSON(plan) {
  return JSON.stringify(plan, null, 2);
}

// 导入建立独立副本。本地恢复保留稳定标识，方便界面继续编辑原计划。
function readPlan(raw, restore = false) {
  if (!Array.isArray(raw?.days) || raw.days.length !== 7) {
    throw new Error('计划必须包含周一至周日共 7 天的记录。');
  }
  const plan = createBlankPlan(raw.name);
  if (restore) {
    plan.id = cleanText(raw.id, plan.id, 128);
    if (typeof raw.updatedAt === 'string' || Number.isFinite(raw.updatedAt)) {
      const date = new Date(raw.updatedAt);
      if (Number.isFinite(date.getTime())) plan.updatedAt = date.toISOString();
    }
  }
  if (hasOption(GOAL_OPTIONS, raw.goal)) plan.goal = raw.goal;
  if (hasOption(EQUIPMENT_OPTIONS, raw.equipment)) plan.equipment = raw.equipment;
  plan.daysPerWeek = numberInRange(raw.daysPerWeek, 4, 2, 6);

  const seenDays = new Set();
  const seenItems = new Set();
  raw.days.forEach((source, position) => {
    const index = source?.index ?? position;
    if (!Number.isInteger(index) || index < 0 || index > 6 || seenDays.has(index)) {
      throw new Error('计划中的日期索引无效或重复。');
    }
    seenDays.add(index);
    const day = plan.days[index];
    if (!Array.isArray(source?.items)) throw new Error(`${day.label}缺少有效的动作列表。`);
    day.items = source.items.map((item, i) => {
      if (!validExercise(item?.exerciseId)) {
        throw new Error(`${day.label}第 ${i + 1} 个动作编号无效，请检查动作库。`);
      }
      const result = makeWorkoutItem(item.exerciseId, item);
      if (restore) {
        const uid = cleanText(item.uid, result.uid, 128);
        if (!seenItems.has(uid)) result.uid = uid;
        seenItems.add(result.uid);
      }
      return result;
    });
    day.isRest = typeof source.isRest === 'boolean' ? source.isRest : day.items.length === 0;
    day.title = cleanText(source.title, day.isRest ? '休息日' : '训练日', 120);
    if (!day.isRest && day.title === '休息日') day.title = '训练日';
  });
  return plan;
}

export function importPlanJSON(jsonStr) {
  let raw;
  try {
    raw = JSON.parse(jsonStr);
  } catch {
    throw new Error('无法解析计划，请检查 JSON 格式。');
  }
  return readPlan(raw);
}

export function savePlannerState(state) {
  try {
    const { activePlanId, plans } = state;
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify({ activePlanId, plans }));
    return true;
  } catch {
    // 隐私模式、存储配额不足或不可序列化时，调用方仍可保留内存中的计划。
    return false;
  }
}

export function createDefaultWeeklyPlan() {
  const plan = createBlankPlan('默认周计划 · 专属背/胸互配 + 腿 + 核心');
  plan.id = DEFAULT_PLAN_ID;
  plan.goal = 'antagonist';
  plan.equipment = 'gym';
  plan.daysPerWeek = 5;

  // 周一：背主导 + 辅胸平衡（正手高位下拉4组 + 杠铃划船 + 退阶俯卧撑4组 + 二头弯举）
  plan.days[0].isRest = false;
  plan.days[0].title = '背主导 + 辅胸平衡';
  plan.days[0].items = [
    makeWorkoutItem('lat_pulldown', { sets: 4, reps: '8-12', restSec: 90 }),
    makeWorkoutItem('barbell_row', { sets: 3, reps: '8-10', restSec: 120 }),
    makeWorkoutItem('incline_push_up', { sets: 4, reps: '10-15', restSec: 60 }),
    makeWorkoutItem('bicep_curl', { sets: 2, reps: '10-12', restSec: 60 }),
  ];

  // 周二：核心激活与稳定（反向卷腹 + 动态死虫式 + 鸟狗式）
  plan.days[1].isRest = false;
  plan.days[1].title = '核心激活与稳定';
  plan.days[1].items = [
    makeWorkoutItem('reverse_crunch', { sets: 3, reps: '12-15', restSec: 45 }),
    makeWorkoutItem('dead_bug', { sets: 3, reps: '10-12', restSec: 45 }),
    makeWorkoutItem('bird_dog', { sets: 2, reps: '10-12', restSec: 45 }),
  ];

  // 周三：胸主导 + 辅背平衡（杠铃卧推 + 蝴蝶机夹胸 + 反手高位下拉4组 + 坐姿划船，胸总量≤7组确保周五满血）
  plan.days[2].isRest = false;
  plan.days[2].title = '胸主导 + 辅背平衡';
  plan.days[2].items = [
    makeWorkoutItem('bench_press', { sets: 4, reps: '6-10', restSec: 120 }),
    makeWorkoutItem('pec_deck_fly', { sets: 3, reps: '12-15', restSec: 75 }),
    makeWorkoutItem('underhand_lat_pulldown', { sets: 4, reps: '8-12', restSec: 90 }),
    makeWorkoutItem('seated_cable_row', { sets: 2, reps: '10-12', restSec: 90 }),
    makeWorkoutItem('tricep_pushdown', { sets: 3, reps: '10-12', restSec: 60 }),
  ];

  // 周四：核心强化与稳定（反向卷腹 + 动态死虫式 + 鸟狗式）
  plan.days[3].isRest = false;
  plan.days[3].title = '核心强化与稳定';
  plan.days[3].items = [
    makeWorkoutItem('reverse_crunch', { sets: 2, reps: '12-15', restSec: 45 }),
    makeWorkoutItem('dead_bug', { sets: 2, reps: '10-12', restSec: 45 }),
    makeWorkoutItem('bird_dog', { sets: 2, reps: '10-12', restSec: 45 }),
  ];

  // 周五：下肢腿臀 + 引体/肩中束（不含牧师凳，全部主动肌与辅助肌 100% 满血就绪）
  plan.days[4].isRest = false;
  plan.days[4].title = '下肢腿臀 + 引体/肩中束';
  plan.days[4].items = [
    makeWorkoutItem('barbell_squat', { sets: 3, reps: '6-8', restSec: 150 }),
    makeWorkoutItem('rdl', { sets: 3, reps: '8-10', restSec: 120 }),
    makeWorkoutItem('leg_press', { sets: 3, reps: '10-12', restSec: 120 }),
    makeWorkoutItem('seated_leg_curl', { sets: 2, reps: '10-12', restSec: 75 }),
    makeWorkoutItem('standing_calf_raise', { sets: 6, reps: '12-15', restSec: 60 }),
    makeWorkoutItem('chin_up', { sets: 2, reps: '6-10', restSec: 90 }),
    makeWorkoutItem('lateral_raise', { sets: 2, reps: '12-15', restSec: 60 }),
    makeWorkoutItem('pallof_press', { sets: 2, reps: '12-15', restSec: 60 }),
  ];

  // 周六、周日：休息日
  return plan;
}

export function loadPlannerState() {
  const plans = [];
  const ids = new Set();
  let activePlanId;
  let alreadySeeded = false;
  try {
    alreadySeeded = globalThis.localStorage.getItem(DEFAULT_SEED_KEY) === '1';
    const saved = JSON.parse(globalThis.localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved?.plans)) {
      activePlanId = saved.activePlanId;
      for (const raw of saved.plans) {
        try {
          const plan = readPlan(raw, true);
          if (ids.has(plan.id)) plan.id = newId();
          ids.add(plan.id);
          plans.push(plan);
        } catch {
          // 一份损坏的计划不应影响其他计划。
        }
      }
    }
  } catch {
    // 首次启动、存储被禁用或内容损坏时使用默认计划。
  }

  if (plans.length) {
    if (!alreadySeeded && !ids.has(DEFAULT_PLAN_ID)) {
      const defPlan = createDefaultWeeklyPlan();
      const prevIdx = plans.findIndex((p) => p.id === 'default_user_custom_v5' || p.id === 'default_user_custom_v4' || p.id === 'default_antag_bc_v3' || p.id === 'default_antag_bc_v2' || p.id === 'default_antag_cb_v1');
      const prevDoneSets = prevIdx >= 0
        ? plans[prevIdx].days.reduce((s, d) => s + d.items.reduce((a, it) => a + (it.completedSets?.length || 0), 0), 0)
        : -1;
      if (prevIdx >= 0 && prevDoneSets === 0) {
        plans[prevIdx] = defPlan;
      } else {
        plans.unshift(defPlan);
      }
      const state = { activePlanId: defPlan.id, plans };
      savePlannerState(state);
      try { globalThis.localStorage.setItem(DEFAULT_SEED_KEY, '1'); } catch {}
      return state;
    }
    return { activePlanId: ids.has(activePlanId) ? activePlanId : plans[0].id, plans };
  }
  const plan = createDefaultWeeklyPlan();
  const state = { activePlanId: plan.id, plans: [plan] };
  savePlannerState(state);
  try { globalThis.localStorage.setItem(DEFAULT_SEED_KEY, '1'); } catch {}
  return state;
}
