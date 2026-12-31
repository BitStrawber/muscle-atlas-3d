// Muscle Atlas 3D — 100% Offline Theme-Adaptive Gym Equipment Blueprints & Setup Guides
// Uses CSS custom properties (--eq-*) so every SVG diagram stays crisp in both Dark & Light themes.

const SVG_BG = `<rect width="320" height="148" rx="10" fill="var(--eq-bg)"/><g stroke="var(--eq-grid)" stroke-width="0.7" opacity="0.65"><line x1="0" y1="37" x2="320" y2="37"/><line x1="0" y1="74" x2="320" y2="74"/><line x1="0" y1="111" x2="320" y2="111"/><line x1="64" y1="0" x2="64" y2="148"/><line x1="128" y1="0" x2="128" y2="148"/><line x1="192" y1="0" x2="192" y2="148"/><line x1="256" y1="0" x2="256" y2="148"/></g><line x1="16" y1="132" x2="304" y2="132" stroke="var(--eq-frame)" stroke-width="1.6"/>`;

function stackSvg(x, y, h = 76) {
  const plates = [];
  const count = 8;
  const gap = h / count;
  for (let i = 0; i < count; i++) {
    const py = y + i * gap + 1.5;
    plates.push(`<rect x="${x}" y="${py.toFixed(1)}" width="28" height="${(gap - 2.6).toFixed(1)}" rx="1.2" fill="var(--eq-stack)" stroke="var(--eq-frame)" stroke-width="0.7"/>`);
  }
  const pinY = (y + gap * 4 + gap * 0.5).toFixed(1);
  return `<g>
    <rect x="${x - 3}" y="${y - 4}" width="34" height="${h + 10}" rx="2" fill="none" stroke="var(--eq-frame)" stroke-width="2"/>
    <line x1="${x + 6}" y1="${y - 3}" x2="${x + 6}" y2="${y + h + 5}" stroke="var(--eq-chrome)" stroke-width="1.4"/>
    <line x1="${x + 22}" y1="${y - 3}" x2="${x + 22}" y2="${y + h + 5}" stroke="var(--eq-chrome)" stroke-width="1.4"/>
    ${plates.join('')}
    <line x1="${x + 14}" y1="${pinY}" x2="${x + 34}" y2="${pinY}" stroke="var(--eq-pivot)" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="${x + 35}" cy="${pinY}" r="2.6" fill="var(--eq-pivot)"/>
  </g>`;
}

export const EQUIPMENT_GUIDES = {
  pec_deck: {
    id: 'pec_deck',
    name: '蝴蝶机夹胸器（正向）',
    enName: 'Pec Deck Fly Machine',
    categoryTag: '固定器械 · 水平内收孤立',
    summary: '采用双侧独立凸轮杠杆设计，相比哑铃飞鸟在双手合拢的顶峰收缩位仍能保持持续恒定阻力，极大提升胸大肌中束安全孤立效率。',
    setupSteps: [
      '调节座椅高度：坐稳后握把中心与胸大肌中束（乳头连线）基本齐平，避免过高耸肩。',
      '调节起始角度插销：将双臂起始位置设在胸部轻微舒适拉伸位（略在身体平面前方），保护肩前囊。',
      '上背与头轻贴靠垫，微屈肘 15°–25° 锁定角度，沿水平弧线向胸前合拢并停顿 1 秒。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="蝴蝶机夹胸器结构与调节示意图">
      ${SVG_BG}
      <!-- Top view schematic on left + Side view seat alignment on right -->
      <text x="18" y="18" font-size="9.5" font-weight="700" fill="var(--eq-muted)">俯视夹胸轨迹</text>
      <circle cx="96" cy="54" r="10" fill="var(--eq-pad)" stroke="var(--eq-frame)" stroke-width="1.4"/>
      <rect x="74" y="42" width="44" height="10" rx="4" fill="var(--eq-frame)"/>
      <circle cx="72" cy="48" r="5" fill="none" stroke="var(--eq-pivot)" stroke-width="2"/>
      <circle cx="120" cy="48" r="5" fill="none" stroke="var(--eq-pivot)" stroke-width="2"/>
      <circle cx="72" cy="48" r="2" fill="var(--eq-pivot)"/>
      <circle cx="120" cy="48" r="2" fill="var(--eq-pivot)"/>
      <!-- Lever arms -->
      <line x1="72" y1="48" x2="36" y2="86" stroke="var(--eq-chrome)" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="120" y1="48" x2="156" y2="86" stroke="var(--eq-chrome)" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="36" cy="86" r="4.5" fill="var(--eq-accent)"/>
      <circle cx="156" cy="86" r="4.5" fill="var(--eq-accent)"/>
      <!-- Motion arc -->
      <path d="M 40 90 Q 96 122 152 90" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 88 106 L 95 110 L 89 114" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 104 106 L 97 110 L 103 114" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="58" y="34" font-size="9" fill="var(--eq-pivot)" font-weight="600">凸轮双转轴</text>
      <text x="64" y="125" font-size="9" fill="var(--eq-text)">微屈肘弧线合拢</text>
      <!-- Divider -->
      <line x1="184" y1="18" x2="184" y2="128" stroke="var(--eq-grid)" stroke-width="1" stroke-dasharray="3 3"/>
      <!-- Side view -->
      <text x="196" y="18" font-size="9.5" font-weight="700" fill="var(--eq-muted)">侧视配重与椅高</text>
      ${stackSvg(268, 42, 76)}
      <line x1="208" y1="92" x2="264" y2="92" stroke="var(--eq-frame)" stroke-width="3"/>
      <line x1="230" y1="92" x2="230" y2="132" stroke="var(--eq-frame)" stroke-width="4"/>
      <rect x="206" y="86" width="38" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <rect x="241" y="42" width="10" height="44" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <line x1="200" y1="62" x2="262" y2="62" stroke="var(--eq-pivot)" stroke-width="1.4" stroke-dasharray="3 2"/>
      <circle cx="204" cy="62" r="3" fill="var(--eq-pivot)"/>
      <text x="194" y="55" font-size="8.8" fill="var(--eq-pivot)" font-weight="600">把手齐中胸</text>
      <text x="196" y="114" font-size="8.5" fill="var(--eq-muted)">座椅升降</text>
    </svg>`,
  },

  reverse_pec_deck: {
    id: 'reverse_pec_deck',
    name: '蝴蝶机反向飞鸟（后束模式）',
    enName: 'Reverse Pec Deck Machine',
    categoryTag: '固定器械 · 后束与上背孤立',
    summary: '将蝴蝶机双臂旋至前方并反坐面朝胸垫，借助胸垫彻底卸除下背借力，精准孤立三角肌后束、菱形肌与斜方肌中束。',
    setupSteps: [
      '把双侧杠杆臂调至最前方的反向档位，反向坐上器械并让胸骨贴紧前胸垫。',
      '调整座椅高度，使握手或前臂施力点与肩关节基本齐平（过低易斜方肌代偿）。',
      '保持微屈肘与沉肩姿态，沿水平面向两侧后展至躯干平面附近，顶峰挤压 1 秒。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="蝴蝶机反向飞鸟俯视轨迹与调节示意图">
      ${SVG_BG}
      <text x="18" y="18" font-size="9.5" font-weight="700" fill="var(--eq-muted)">俯视反向外展轨迹</text>
      <rect x="78" y="88" width="38" height="10" rx="4" fill="var(--eq-pad)" stroke="var(--eq-pivot)" stroke-width="1.4"/>
      <circle cx="97" cy="108" r="10" fill="var(--eq-frame)"/>
      <line x1="74" y1="88" x2="74" y2="52" stroke="var(--eq-chrome)" stroke-width="3.2" stroke-linecap="round"/>
      <line x1="120" y1="88" x2="120" y2="52" stroke="var(--eq-chrome)" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="74" cy="52" r="4.5" fill="var(--eq-accent)"/>
      <circle cx="120" cy="52" r="4.5" fill="var(--eq-accent)"/>
      <path d="M 70 50 Q 34 66 36 104" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 124 50 Q 160 66 158 104" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 32 97 L 36 105 L 42 98" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M 162 97 L 158 105 L 152 98" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="64" y="34" font-size="9" fill="var(--eq-accent)" font-weight="600">手臂调至最前档位</text>
      <text x="74" y="81" font-size="8.8" fill="var(--eq-pivot)" font-weight="600">胸垫贴紧</text>
      <line x1="184" y1="18" x2="184" y2="128" stroke="var(--eq-grid)" stroke-width="1" stroke-dasharray="3 3"/>
      <text x="196" y="18" font-size="9.5" font-weight="700" fill="var(--eq-muted)">侧视反坐支撑</text>
      ${stackSvg(270, 42, 76)}
      <line x1="230" y1="92" x2="230" y2="132" stroke="var(--eq-frame)" stroke-width="4"/>
      <rect x="208" y="86" width="38" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <rect x="242" y="46" width="9" height="40" rx="3" fill="var(--eq-pad)" stroke="var(--eq-pivot)" stroke-width="1.2"/>
      <line x1="196" y1="54" x2="256" y2="54" stroke="var(--eq-pivot)" stroke-width="1.4" stroke-dasharray="3 2"/>
      <text x="194" y="47" font-size="8.8" fill="var(--eq-pivot)" font-weight="600">握把齐肩高</text>
      <text x="194" y="114" font-size="8.5" fill="var(--eq-muted)">防耸肩沉肩拉</text>
    </svg>`,
  },

  chest_press_machine: {
    id: 'chest_press_machine',
    name: '坐姿固定推胸机',
    enName: 'Seated Machine Chest Press',
    categoryTag: '固定器械 · 汇聚轨道推举',
    summary: '双臂独立汇聚式推胸轨道贴合胸大肌内收力学轨迹，减少稳定肌消耗，适合大重量渐进超负荷或力竭收尾训练。',
    setupSteps: [
      '调整座椅高度，确保握把中心落于中胸水平线上，双脚平踩地面保持核心张力。',
      '先轻踩辅助踏板（如有）将把手略前推再上手，避免肩关节在最底端过度被动牵拉。',
      '肩胛后缩贴紧靠背，沿汇聚弧线向前推起，顶端留微屈避免肘关节硬锁死。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="坐姿固定推胸机结构与调节示意图">
      ${SVG_BG}
      ${stackSvg(262, 34, 86)}
      <!-- Overhead frame + pivot -->
      <path d="M 276 30 L 146 30 L 146 46" fill="none" stroke="var(--eq-frame)" stroke-width="4" stroke-linejoin="round"/>
      <line x1="186" y1="98" x2="186" y2="132" stroke="var(--eq-frame)" stroke-width="4"/>
      <line x1="138" y1="128" x2="262" y2="128" stroke="var(--eq-frame)" stroke-width="3"/>
      <!-- Seat & Backrest -->
      <rect x="150" y="92" width="44" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <rect x="192" y="48" width="11" height="48" rx="3" transform="rotate(8 197 72)" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <!-- Pivot hub & press arm -->
      <circle cx="146" cy="36" r="6" fill="var(--eq-bg)" stroke="var(--eq-pivot)" stroke-width="2.2"/>
      <circle cx="146" cy="36" r="2.2" fill="var(--eq-pivot)"/>
      <line x1="146" y1="36" x2="124" y2="78" stroke="var(--eq-chrome)" stroke-width="3.4" stroke-linecap="round"/>
      <circle cx="124" cy="78" r="5" fill="var(--eq-accent)"/>
      <!-- Converging arc -->
      <path d="M 148 76 L 80 76" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 88 71 L 79 76 L 88 81" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Labels -->
      <text x="16" y="40" font-size="9.5" font-weight="700" fill="var(--eq-muted)">汇聚式前推轨迹</text>
      <text x="18" y="66" font-size="9" fill="var(--eq-accent)" font-weight="600">推至微屈不锁肘</text>
      <text x="18" y="96" font-size="9" fill="var(--eq-pivot)" font-weight="600">握把对齐中胸</text>
      <line x1="88" y1="88" x2="122" y2="80" stroke="var(--eq-pivot)" stroke-width="1" stroke-dasharray="2 2"/>
      <text x="128" y="23" font-size="8.8" fill="var(--eq-pivot)" font-weight="600">顶部摆臂转轴</text>
    </svg>`,
  },

  chest_row_machine: {
    id: 'chest_row_machine',
    name: '固定器械俯胸划船',
    enName: 'Chest-Supported Row Machine',
    categoryTag: '固定器械 · 水平拉护腰',
    summary: '斜向胸垫将胸骨与躯干牢牢固定，彻底消除俯身杠铃划船对腰椎的剪切力与甩腰借力，可高度专注背阔肌与中下斜方肌收缩。',
    setupSteps: [
      '调整座椅高度，使胸垫上缘恰落于锁骨下方、胸骨上部，确保呼吸顺畅且不卡喉。',
      '双脚踩实前方踏板，身体前贴胸垫并微收核心，双臂伸直充分前伸肩胛骨。',
      '对握（手肘贴近躯干约 45°）偏向背阔肌；宽正握（外展约 75°）偏向三角肌后束与菱形肌。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="固定器械俯胸划船结构与调节示意图">
      ${SVG_BG}
      ${stackSvg(28, 36, 84)}
      <!-- Frame -->
      <line x1="42" y1="128" x2="254" y2="128" stroke="var(--eq-frame)" stroke-width="3"/>
      <line x1="112" y1="128" x2="112" y2="70" stroke="var(--eq-frame)" stroke-width="3.6"/>
      <line x1="212" y1="128" x2="212" y2="96" stroke="var(--eq-frame)" stroke-width="3.8"/>
      <!-- Footplate -->
      <line x1="94" y1="124" x2="116" y2="104" stroke="var(--eq-chrome)" stroke-width="4" stroke-linecap="round"/>
      <!-- Chest pad & Seat -->
      <rect x="128" y="48" width="12" height="46" rx="3" transform="rotate(-10 134 71)" fill="var(--eq-pad)" stroke="var(--eq-pivot)" stroke-width="1.3"/>
      <rect x="184" y="88" width="44" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <!-- Hinged arm -->
      <circle cx="96" cy="96" r="5" fill="var(--eq-bg)" stroke="var(--eq-pivot)" stroke-width="2"/>
      <line x1="96" y1="96" x2="132" y2="66" stroke="var(--eq-chrome)" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="132" cy="66" r="4.5" fill="var(--eq-accent)"/>
      <!-- Pull arrow -->
      <path d="M 118 66 L 194 74" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 186 68 L 195 74 L 185 78" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Labels -->
      <text x="114" y="34" font-size="9" fill="var(--eq-pivot)" font-weight="600">胸骨贴紧胸垫（零腰压）</text>
      <text x="192" y="64" font-size="9" fill="var(--eq-accent)" font-weight="600">肘沿45°后拉</text>
      <text x="180" y="114" font-size="8.6" fill="var(--eq-muted)">座椅升降对齐</text>
      <text x="64" y="112" font-size="8.4" fill="var(--eq-muted)">脚踏</text>
    </svg>`,
  },

  leg_extension: {
    id: 'leg_extension',
    name: '坐姿腿屈伸机',
    enName: 'Seated Leg Extension Machine',
    categoryTag: '固定器械 · 股四头肌孤立',
    summary: '单关节开链伸膝黄金动作，能单独充分刺激深蹲中易受限制的股直肌。机械转轴与膝关节轴心精准同轴是最关键的安全前提。',
    setupSteps: [
      '调整靠背前后档位：使器械的旋转轴心（黄色圆环）与膝关节外侧中点精准对齐。',
      '调整小腿滚垫高度：让泡棉滚垫压在胫骨最下端、脚踝上方 2–3cm 处，避免顶到脚背。',
      '双手紧抓座椅两侧把手将臀部钉在坐垫上，平稳伸膝至接近伸直停 1 秒，切忌甩腿弹膝。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="坐姿腿屈伸机转轴对齐示意图">
      ${SVG_BG}
      ${stackSvg(258, 36, 84)}
      <!-- Frame + Seat -->
      <line x1="88" y1="128" x2="254" y2="128" stroke="var(--eq-frame)" stroke-width="3"/>
      <line x1="158" y1="90" x2="158" y2="128" stroke="var(--eq-frame)" stroke-width="4"/>
      <rect x="128" y="84" width="60" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <rect x="188" y="42" width="11" height="46" rx="3" transform="rotate(10 193 65)" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <!-- Knee pivot highlighted -->
      <circle cx="122" cy="88" r="8" fill="var(--eq-bg)" stroke="var(--eq-pivot)" stroke-width="2.4"/>
      <circle cx="122" cy="88" r="3" fill="var(--eq-pivot)"/>
      <!-- Rotating lever arm + ankle roller -->
      <line x1="122" y1="88" x2="88" y2="114" stroke="var(--eq-chrome)" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="88" cy="110" r="6" fill="var(--eq-accent)" stroke="var(--eq-bg)" stroke-width="1.4"/>
      <!-- Swing arc -->
      <path d="M 80 108 A 42 42 0 0 1 78 68" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 74 75 L 78 67 L 83 75" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Labels -->
      <text x="18" y="40" font-size="9.5" font-weight="700" fill="var(--eq-muted)">开链单关节伸膝</text>
      <text x="18" y="64" font-size="9" fill="var(--eq-accent)" font-weight="600">滚垫压脚踝上方</text>
      <line x1="88" y1="104" x2="62" y2="68" stroke="var(--eq-accent)" stroke-width="0.9" stroke-dasharray="2 2"/>
      <text x="86" y="70" font-size="9.2" fill="var(--eq-pivot)" font-weight="700">转轴对齐膝盖</text>
      <line x1="118" y1="73" x2="122" y2="80" stroke="var(--eq-pivot)" stroke-width="1.1"/>
      <text x="172" y="114" font-size="8.6" fill="var(--eq-muted)">靠背前后可调</text>
    </svg>`,
  },

  leg_curl: {
    id: 'leg_curl',
    name: '坐姿腿弯举机',
    enName: 'Seated Leg Curl Machine',
    categoryTag: '固定器械 · 腘绳肌拉长位强化',
    summary: '相比俯卧腿弯举，坐姿屈髋约 85° 让跨双关节的腘绳肌在起点处预拉伸，运动科学研究表明增肌效率更优。',
    setupSteps: [
      '调整靠背前后使机械转轴对准膝外侧，踝滚垫置于跟腱上方、小腿肚最下沿。',
      '放下并卡紧上方大腿压垫，紧紧扣住大腿防止屈膝发力时骨盆抬离坐垫。',
      '双手抓住压垫把手，呼气脚后跟向下向后用力勾卷至极限停 1 秒，再 3 秒控制回放。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="坐姿腿弯举机双滚垫固定示意图">
      ${SVG_BG}
      ${stackSvg(258, 36, 84)}
      <line x1="88" y1="128" x2="254" y2="128" stroke="var(--eq-frame)" stroke-width="3"/>
      <line x1="158" y1="90" x2="158" y2="128" stroke="var(--eq-frame)" stroke-width="4"/>
      <rect x="128" y="84" width="60" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <rect x="188" y="42" width="11" height="46" rx="3" transform="rotate(10 193 65)" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <!-- Thigh restraint roller -->
      <line x1="146" y1="54" x2="146" y2="84" stroke="var(--eq-frame)" stroke-width="2.6"/>
      <circle cx="146" cy="68" r="6.5" fill="var(--eq-pivot)" stroke="var(--eq-bg)" stroke-width="1.2"/>
      <!-- Knee pivot -->
      <circle cx="122" cy="88" r="8" fill="var(--eq-bg)" stroke="var(--eq-pivot)" stroke-width="2.4"/>
      <circle cx="122" cy="88" r="2.8" fill="var(--eq-pivot)"/>
      <!-- Lever arm starting extended & curling under -->
      <line x1="122" y1="88" x2="72" y2="74" stroke="var(--eq-chrome)" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="72" cy="78" r="5.5" fill="var(--eq-accent)" stroke="var(--eq-bg)" stroke-width="1.3"/>
      <path d="M 68 84 A 48 48 0 0 0 112 124" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 105 119 L 113 124 L 104 127" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Labels -->
      <text x="16" y="40" font-size="9.5" font-weight="700" fill="var(--eq-muted)">预拉伸屈膝孤立</text>
      <text x="114" y="46" font-size="8.9" fill="var(--eq-pivot)" font-weight="700">压紧大腿防起身</text>
      <text x="16" y="66" font-size="8.8" fill="var(--eq-accent)" font-weight="600">跟腱上方勾卷</text>
      <text x="118" y="114" font-size="8.5" fill="var(--eq-muted)">转轴对膝</text>
    </svg>`,
  },

  leg_press: {
    id: 'leg_press',
    name: '45° 倒蹬机',
    enName: '45° Incline Leg Press',
    categoryTag: '固定器械 · 下肢高负荷复合',
    summary: '45° 斜向靠背完全卸载脊柱轴向压迫，支持安全突破股四头肌、臀大肌与大收肌的大重量负荷，且可借脚位微调发力侧重。',
    setupSteps: [
      '坐深并让尾骨、下背与头完全贴实靠背；双手紧抓座椅两侧手柄防止腰臀滑移。',
      '双脚略宽于肩踩在踏板中部（脚偏下偏窄重股四头；偏上偏宽重臀与腘绳肌），膝对脚尖。',
      '核心铁律：下放至“尾骨即将卷离靠背”前立刻止步推起！顶端微屈留力，严禁硬锁膝关节。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="45度倒蹬机双轨滑车结构与脚位示意图">
      ${SVG_BG}
      <!-- Welded floor runners & front stanchion -->
      <line x1="34" y1="130" x2="262" y2="130" stroke="var(--eq-frame)" stroke-width="4" stroke-linecap="round"/>
      <line x1="252" y1="130" x2="252" y2="28" stroke="var(--eq-frame)" stroke-width="4.2"/>
      <line x1="216" y1="130" x2="252" y2="76" stroke="var(--eq-frame)" stroke-width="2.4"/>
      <line x1="56" y1="130" x2="56" y2="88" stroke="var(--eq-frame)" stroke-width="3.4"/>
      <line x1="106" y1="130" x2="106" y2="106" stroke="var(--eq-frame)" stroke-width="3"/>
      <!-- Low twin 45 deg chrome guide rails -->
      <line x1="134" y1="120" x2="252" y2="30" stroke="var(--eq-chrome)" stroke-width="4.4" stroke-linecap="round"/>
      <line x1="134" y1="120" x2="134" y2="130" stroke="var(--eq-frame)" stroke-width="4"/>
      <!-- 35 deg reclined backrest + tilted seat + safety lever -->
      <rect x="44" y="48" width="12" height="58" rx="3" transform="rotate(-52 50 77)" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1.1"/>
      <rect x="82" y="96" width="38" height="9" rx="3" transform="rotate(-18 101 100)" fill="var(--eq-pad)" stroke="var(--eq-pivot)" stroke-width="1.2"/>
      <line x1="94" y1="90" x2="118" y2="82" stroke="var(--eq-pivot)" stroke-width="3.2" stroke-linecap="round"/>
      <!-- Sliding carriage on low rail + low weight plate + elevated riser & diamond footplate -->
      <g transform="translate(194,74) rotate(-37)">
        <rect x="-24" y="-5" width="48" height="10" rx="2" fill="var(--eq-frame)" stroke="var(--eq-chrome)" stroke-width="1"/>
        <!-- Riser struts up to elevated footplate -->
        <line x1="-14" y1="-5" x2="-4" y2="-42" stroke="var(--eq-frame)" stroke-width="3"/>
        <line x1="14" y1="-5" x2="4" y2="-42" stroke="var(--eq-frame)" stroke-width="3"/>
        <!-- Elevated large diamond footplate facing soles -->
        <rect x="-6" y="-66" width="10" height="48" rx="2" transform="rotate(-5)" fill="var(--eq-frame)" stroke="var(--eq-accent)" stroke-width="1.5"/>
        <!-- Low Olympic weight plate mounted below footplate -->
        <circle cx="0" cy="-6" r="14" fill="var(--eq-stack)" stroke="var(--eq-accent)" stroke-width="1.4"/>
        <circle cx="0" cy="-6" r="3" fill="var(--eq-chrome)"/>
      </g>
      <!-- 45 deg travel vector -->
      <path d="M 148 64 L 180 40" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 172 39 L 181 39 L 178 47" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Labels -->
      <text x="14" y="18" font-size="9.2" font-weight="700" fill="var(--eq-muted)">底层 45° 双轨滑车 + 抬高大踏板</text>
      <text x="148" y="28" font-size="8.8" fill="var(--eq-accent)" font-weight="600">微屈不锁膝</text>
      <text x="16" y="120" font-size="8.6" fill="var(--eq-pivot)" font-weight="700">尾骨贴紧勿卷离</text>
      <text x="176" y="118" font-size="8.2" fill="var(--eq-muted)">低置挂片不挡腿</text>
      <text x="260" y="92" font-size="8.2" fill="var(--eq-muted)">前立柱</text>
      <text x="260" y="105" font-size="8.2" fill="var(--eq-muted)">斜撑架</text>
    </svg>`,
  },

  preacher_curl: {
    id: 'preacher_curl',
    name: '牧师凳二头弯举机',
    enName: 'Preacher Curl Machine',
    categoryTag: '固定器械 · 肱二头短头孤立',
    summary: '45° 斜面臂垫完全锁定上臂消除前后晃动借力，机械凸轮在底端和顶峰提供均衡持续阻力，精准孤立肱二头肌短头与肱肌。',
    setupSteps: [
      '调整座椅高度，使腋窝舒适贴合牧师凳斜垫上缘，双脚全脚掌踩实地面稳定躯干。',
      '大臂后侧（肱三头肌）全程平贴斜垫不离垫；肘关节位置略低于斜垫转轴延长线。',
      '顺势旋后握把缓慢离心下放至手臂接近伸直（留 10° 微屈保护肘韧带），再专注屈肘卷起。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="牧师凳二头弯举机臂垫贴合示意图">
      ${SVG_BG}
      ${stackSvg(36, 42, 78)}
      <line x1="68" y1="128" x2="254" y2="128" stroke="var(--eq-frame)" stroke-width="3"/>
      <line x1="186" y1="90" x2="186" y2="128" stroke="var(--eq-frame)" stroke-width="4"/>
      <line x1="126" y1="74" x2="126" y2="128" stroke="var(--eq-frame)" stroke-width="3.6"/>
      <rect x="166" y="84" width="42" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <!-- 45 deg Preacher pad -->
      <rect x="108" y="42" width="12" height="50" rx="3" transform="rotate(38 114 67)" fill="var(--eq-pad)" stroke="var(--eq-pivot)" stroke-width="1.4"/>
      <!-- Pivot + curl bar arc -->
      <circle cx="98" cy="84" r="6" fill="var(--eq-bg)" stroke="var(--eq-pivot)" stroke-width="2"/>
      <line x1="98" y1="84" x2="82" y2="52" stroke="var(--eq-chrome)" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="82" cy="52" r="4.5" fill="var(--eq-accent)"/>
      <path d="M 86 50 A 38 38 0 0 1 128 38" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 121 34 L 129 38 L 122 43" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <!-- Labels -->
      <text x="148" y="34" font-size="9" fill="var(--eq-accent)" font-weight="600">腋窝贴垫顶 · 大臂不离垫</text>
      <text x="146" y="64" font-size="8.8" fill="var(--eq-pivot)" font-weight="600">45° 斜垫锁死借力</text>
      <text x="160" y="114" font-size="8.6" fill="var(--eq-muted)">留10°微屈护肘</text>
    </svg>`,
  },

  lat_pulldown: {
    id: 'lat_pulldown',
    name: '高位下拉拉力器',
    enName: 'Lat Pulldown Station',
    categoryTag: '绳索滑轮 · 垂直拉复合',
    summary: '垂直钢索拉力配合大腿固定滚垫，能模拟引体向上路径并精准定量调节负荷，高效训练背阔肌与大圆肌。',
    setupSteps: [
      '调整大腿压垫高度，坐下后将压垫紧锁大腿上部，防止大重量拉起身体。',
      '略宽于肩正握横杆，入座后躯干微后倾 10°–15° 并保持胸骨微挺。',
      '启动先下沉肩胛骨，再引导手肘沿身体两侧下压拉向锁骨上方。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="高位下拉拉力器结构示意图">
      ${SVG_BG}
      ${stackSvg(46, 36, 84)}
      <path d="M 60 22 L 184 22 L 184 32" fill="none" stroke="var(--eq-frame)" stroke-width="4"/>
      <line x1="184" y1="26" x2="184" y2="56" stroke="var(--eq-accent)" stroke-width="1.8" stroke-dasharray="3 2"/>
      <line x1="148" y1="56" x2="220" y2="56" stroke="var(--eq-chrome)" stroke-width="3.6" stroke-linecap="round"/>
      <rect x="162" y="92" width="46" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <line x1="184" y1="101" x2="184" y2="132" stroke="var(--eq-frame)" stroke-width="4"/>
      <circle cx="152" cy="78" r="6" fill="var(--eq-pivot)"/>
      <line x1="152" y1="84" x2="152" y2="132" stroke="var(--eq-frame)" stroke-width="3.5"/>
      <path d="M 206 58 L 206 84" fill="none" stroke="var(--eq-accent)" stroke-width="2"/>
      <path d="M 201 77 L 206 85 L 211 77" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round"/>
      <text x="90" y="72" font-size="9" fill="var(--eq-pivot)" font-weight="600">滚垫锁紧大腿</text>
      <text x="216" y="72" font-size="9" fill="var(--eq-accent)" font-weight="600">直拉锁骨上方</text>
      <text x="96" y="18" font-size="8.8" fill="var(--eq-muted)">高位垂直滑轮钢索</text>
    </svg>`,
  },

  seated_cable_row: {
    id: 'seated_cable_row',
    name: '坐姿绳索划船台',
    enName: 'Seated Cable Row Station',
    categoryTag: '绳索滑轮 · 水平拉中背',
    summary: '水平低位滑轮配合 angled 脚踏板，既可在拉伸位充分展宽背阔肌，也能在拉至下胸时彻底夹紧菱形肌与斜方肌中束。',
    setupSteps: [
      '双脚踩稳斜脚踏，坐远后保持膝关节微屈 15°–20°，切勿完全锁死膝盖。',
      '保持躯干竖直（脊柱中立微挺胸），避免大幅前后摇摆借力。',
      '用肘尖带动把手向肚脐/下胸方向平拉，顶峰夹背 1 秒后慢放伸展肩胛。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="坐姿绳索划船台结构示意图">
      ${SVG_BG}
      ${stackSvg(36, 36, 84)}
      <line x1="68" y1="126" x2="256" y2="126" stroke="var(--eq-frame)" stroke-width="3.2"/>
      <line x1="112" y1="126" x2="128" y2="86" stroke="var(--eq-chrome)" stroke-width="4.5" stroke-linecap="round"/>
      <rect x="150" y="92" width="96" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <line x1="170" y1="101" x2="170" y2="126" stroke="var(--eq-frame)" stroke-width="3.5"/>
      <line x1="226" y1="101" x2="226" y2="126" stroke="var(--eq-frame)" stroke-width="3.5"/>
      <line x1="68" y1="74" x2="174" y2="74" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M 166 69 L 175 74 L 166 79" fill="none" stroke="var(--eq-accent)" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="136" cy="74" r="4" fill="var(--eq-pivot)"/>
      <text x="86" y="64" font-size="9" fill="var(--eq-accent)" font-weight="600">水平拉向肚脐/下胸</text>
      <text x="108" y="116" font-size="8.6" fill="var(--eq-muted)">斜踏微屈膝</text>
      <text x="166" y="116" font-size="8.6" fill="var(--eq-muted)">脊柱保持中立</text>
    </svg>`,
  },

  cable_station: {
    id: 'cable_station',
    name: '多功能龙门架滑轮站',
    enName: 'Adjustable Dual Cable Station',
    categoryTag: '绳索滑轮 · 恒定张力孤立',
    summary: '滑轮高度自由可调，能与任何肌纤维力线实现“垂直 90°”匹配，广泛用于绳索夹胸、面拉、三头下压与 Pallof 抗旋推举。',
    setupSteps: [
      '按目标动作调整滑轮高度：面拉调至眼眉高；夹胸调至胸高；Pallof 推调至胸腹中线；下压调至头顶高位。',
      '更换对应把手（绳索/直杆/D把），先站稳前后弓步或核心锁紧再拉开钢索进入起始位。',
      '让前臂或阻力方向尽可能贴合钢索走向，避免钢索摩擦手臂或躯干。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="龙门架可调滑轮站示意图">
      ${SVG_BG}
      <line x1="68" y1="22" x2="252" y2="22" stroke="var(--eq-frame)" stroke-width="4"/>
      <line x1="68" y1="22" x2="68" y2="132" stroke="var(--eq-frame)" stroke-width="4.5"/>
      <line x1="252" y1="22" x2="252" y2="132" stroke="var(--eq-frame)" stroke-width="4.5"/>
      <!-- Adjustable carriages -->
      <rect x="61" y="54" width="14" height="14" rx="2" fill="var(--eq-pivot)"/>
      <rect x="245" y="54" width="14" height="14" rx="2" fill="var(--eq-pivot)"/>
      <line x1="75" y1="61" x2="146" y2="86" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <line x1="245" y1="61" x2="174" y2="86" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="4 3"/>
      <circle cx="148" cy="86" r="4" fill="var(--eq-accent)"/>
      <circle cx="172" cy="86" r="4" fill="var(--eq-accent)"/>
      <text x="118" y="42" font-size="9.5" font-weight="700" fill="var(--eq-muted)">高度滑轮可无级调节</text>
      <text x="86" y="108" font-size="9" fill="var(--eq-pivot)" font-weight="600">对齐肌纤维走向 · 全程恒定张力</text>
    </svg>`,
  },

  barbell_bench_rack: {
    id: 'barbell_bench_rack',
    name: '奥林匹克杠铃与深蹲/卧推架',
    enName: 'Olympic Barbell & Rack Setup',
    categoryTag: '自由杠铃 · 多关节复合',
    summary: '健身房核心大重量复合器械，杠铃垂直重力轨迹清晰，对主动肌与全身核心稳定链提供最高的力学传递效率。',
    setupSteps: [
      '调整挂钩高度至肩/胸易出杠位，并务必把安全保护杆调至动作最低点下方 2–3cm。',
      '双侧配重对称并套紧卡扣，全握（拇指绕杠）锁住掌根，手腕保持中立竖直。',
      '深蹲/硬拉保持杠铃贴近人体重心垂线（足中部正上方）上下运动；卧推走标准 J 型弧线。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="奥林匹克杠铃与安全保护架示意图">
      ${SVG_BG}
      <!-- Upright rack -->
      <line x1="92" y1="24" x2="92" y2="132" stroke="var(--eq-frame)" stroke-width="4.5"/>
      <line x1="228" y1="24" x2="228" y2="132" stroke="var(--eq-frame)" stroke-width="4.5"/>
      <line x1="88" y1="92" x2="232" y2="92" stroke="var(--eq-pivot)" stroke-width="2" stroke-dasharray="4 3"/>
      <!-- Barbell -->
      <line x1="48" y1="64" x2="272" y2="64" stroke="var(--eq-chrome)" stroke-width="4" stroke-linecap="round"/>
      <rect x="64" y="42" width="11" height="44" rx="2" fill="var(--eq-stack)" stroke="var(--eq-accent)" stroke-width="1.2"/>
      <rect x="245" y="42" width="11" height="44" rx="2" fill="var(--eq-stack)" stroke="var(--eq-accent)" stroke-width="1.2"/>
      <line x1="160" y1="42" x2="160" y2="122" stroke="var(--eq-accent)" stroke-width="1.6" stroke-dasharray="3 3"/>
      <text x="114" y="40" font-size="9" fill="var(--eq-accent)" font-weight="600">重心垂线对齐足中</text>
      <text x="116" y="108" font-size="9" fill="var(--eq-pivot)" font-weight="600">安全保护杆（必设）</text>
    </svg>`,
  },

  dumbbell_bench: {
    id: 'dumbbell_bench',
    name: '多角度可调卧推凳与哑铃',
    enName: 'Adjustable Bench & Dumbbells',
    categoryTag: '自由哑铃 · 对称与稳定',
    summary: '哑铃双侧独立承重能自动暴露并纠正左右肌力失衡，结合 0°/30°/78° 多档斜凳即可高效覆盖胸肩背与手臂训练。',
    setupSteps: [
      '调整靠背卡销并确认牢固锁定：平板 0° 主攻中胸；上斜 30° 主攻上胸；高斜 78° 主攻肩推。',
      '双脚略宽于髋平踩地面，拿取较重哑铃时先坐稳放于大腿面再借膝盖顺势顶起入位。',
      '单侧动作（如单臂划船/保加利亚分腿蹲）注意骨盆保持水平，先弱侧后强侧同次数。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="可调卧推凳角度挡位示意图">
      ${SVG_BG}
      <!-- Multi-angle backrest ghosts -->
      <rect x="118" y="92" width="44" height="9" rx="3" fill="var(--eq-pad)" stroke="var(--eq-chrome)" stroke-width="1"/>
      <line x1="138" y1="101" x2="138" y2="132" stroke="var(--eq-frame)" stroke-width="4"/>
      <line x1="162" y1="96" x2="232" y2="96" stroke="var(--eq-muted)" stroke-width="5" stroke-linecap="round" opacity="0.5"/>
      <line x1="162" y1="96" x2="218" y2="62" stroke="var(--eq-accent)" stroke-width="6" stroke-linecap="round"/>
      <line x1="162" y1="96" x2="178" y2="30" stroke="var(--eq-pivot)" stroke-width="5" stroke-linecap="round" opacity="0.75"/>
      <!-- Dumbbell icon -->
      <g transform="translate(52,66)">
        <line x1="-18" y1="0" x2="18" y2="0" stroke="var(--eq-chrome)" stroke-width="4"/>
        <rect x="-24" y="-12" width="9" height="24" rx="2" fill="var(--eq-stack)" stroke="var(--eq-accent)" stroke-width="1.2"/>
        <rect x="15" y="-12" width="9" height="24" rx="2" fill="var(--eq-stack)" stroke="var(--eq-accent)" stroke-width="1.2"/>
      </g>
      <text x="236" y="100" font-size="8.8" fill="var(--eq-muted)">0° 平板中胸</text>
      <text x="224" y="64" font-size="9" fill="var(--eq-accent)" font-weight="600">30° 上斜上胸</text>
      <text x="184" y="34" font-size="8.8" fill="var(--eq-pivot)" font-weight="600">78° 坐姿肩推</text>
      <text x="26" y="104" font-size="8.6" fill="var(--eq-muted)">双侧独立平衡</text>
    </svg>`,
  },

  dip_pullup_station: {
    id: 'dip_pullup_station',
    name: '引体单杠与平行双杠综合架',
    enName: 'Pull-Up Bar & Parallel Dip Station',
    categoryTag: '闭链框架 · 自重黄金复合',
    summary: '闭链自重悬垂与支撑动作高度符合人类自然肩胛节律，可通过前倾角度或反/正握法精准偏向背阔肌或胸大肌下束。',
    setupSteps: [
      '选与肩同宽或略宽的握距；身高不足时先踩踏板稳住再屈膝悬垂，切勿猛跳拉伤肩关节。',
      '悬垂举腿与引体向上启动先做“主动沉肩”；双杠撑起锁稳肩带绝不缩颈塌肩。',
      '力竭后缓慢落地，需要降低难度时可搭配弹力带或选择辅助引体/双杠器械。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="单杠与平行双杠综合架示意图">
      ${SVG_BG}
      <!-- Pull-up bar on left -->
      <line x1="48" y1="28" x2="128" y2="28" stroke="var(--eq-chrome)" stroke-width="4.2" stroke-linecap="round"/>
      <line x1="48" y1="28" x2="48" y2="132" stroke="var(--eq-frame)" stroke-width="4"/>
      <line x1="128" y1="28" x2="128" y2="132" stroke="var(--eq-frame)" stroke-width="4"/>
      <path d="M 88 38 L 88 64" fill="none" stroke="var(--eq-accent)" stroke-width="2" stroke-dasharray="3 2"/>
      <text x="58" y="84" font-size="9" fill="var(--eq-accent)" font-weight="600">先沉肩再拉</text>
      <!-- Parallel dip bars on right -->
      <line x1="192" y1="74" x2="274" y2="74" stroke="var(--eq-chrome)" stroke-width="4" stroke-linecap="round"/>
      <line x1="192" y1="74" x2="192" y2="132" stroke="var(--eq-frame)" stroke-width="4"/>
      <line x1="274" y1="74" x2="274" y2="132" stroke="var(--eq-frame)" stroke-width="4"/>
      <circle cx="233" cy="60" r="5" fill="var(--eq-pivot)"/>
      <text x="192" y="102" font-size="9" fill="var(--eq-pivot)" font-weight="600">前倾20°偏下胸</text>
      <text x="64" y="18" font-size="9" fill="var(--eq-muted)">单杠垂直拉</text>
      <text x="206" y="18" font-size="9" fill="var(--eq-muted)">平行双杠撑</text>
    </svg>`,
  },

  bodyweight_mat: {
    id: 'bodyweight_mat',
    name: '自重训练区 / 瑜伽垫',
    enName: 'Bodyweight Floor Space / Mat',
    categoryTag: '徒手闭链 · 随时可练',
    summary: '无需器械即可建立扎实的核心腹内压、肩胛稳定与基础动作模式，是热身激活与居家高效训练的基础。',
    setupSteps: [
      '确保脚底与手掌防滑，周围留出约 2m × 2m 无障碍伸展空间。',
      '俯卧撑与折刀肩推全掌抓地，耳-肩-髋-踝保持刚性连线。',
      '卷腹与下肢徒手动作注重 2–3 秒受控离心与呼气收肋，避免靠惯性反弹。',
    ],
    svg: `<svg class="eq-blueprint-svg" viewBox="0 0 320 148" role="img" aria-label="自重闭链训练垫示意图">
      ${SVG_BG}
      <polygon points="56,118 264,118 288,100 80,100" fill="var(--eq-pad)" stroke="var(--eq-accent)" stroke-width="1.6"/>
      <circle cx="164" cy="54" r="10" fill="none" stroke="var(--eq-accent)" stroke-width="2"/>
      <line x1="164" y1="64" x2="164" y2="96" stroke="var(--eq-pivot)" stroke-width="2.2" stroke-dasharray="4 3"/>
      <circle cx="164" cy="96" r="3.5" fill="var(--eq-pivot)"/>
      <text x="98" y="34" font-size="9.5" font-weight="700" fill="var(--eq-muted)">防滑平面 · 闭链核心张力</text>
      <text x="108" y="84" font-size="9" fill="var(--eq-pivot)" font-weight="600">重心投影落在支撑面内</text>
    </svg>`,
  },
};

// Explicit 1-to-1 mapping covering all 46 exercises
export const EXERCISE_EQUIPMENT_MAP = {
  // 8 Commercial Gym Machines
  pec_deck_fly: 'pec_deck',
  reverse_pec_deck: 'reverse_pec_deck',
  machine_chest_press: 'chest_press_machine',
  chest_supported_row: 'chest_row_machine',
  leg_extension: 'leg_extension',
  seated_leg_curl: 'leg_curl',
  leg_press: 'leg_press',
  preacher_curl: 'preacher_curl',

  // 6 Cable Station Exercises
  lat_pulldown: 'lat_pulldown',
  underhand_lat_pulldown: 'lat_pulldown',
  seated_cable_row: 'seated_cable_row',
  cable_fly: 'cable_station',
  face_pull: 'cable_station',
  tricep_pushdown: 'cable_station',
  pallof_press: 'cable_station',

  // 6 Barbell Exercises
  bench_press: 'barbell_bench_rack',
  overhead_press: 'barbell_bench_rack',
  barbell_row: 'barbell_bench_rack',
  barbell_squat: 'barbell_bench_rack',
  rdl: 'barbell_bench_rack',
  hip_thrust: 'barbell_bench_rack',

  // 12 Dumbbell Exercises
  incline_press: 'dumbbell_bench',
  incline_push_up: 'dumbbell_bench',
  dumbbell_shoulder_press: 'dumbbell_bench',
  lateral_raise: 'dumbbell_bench',
  bicep_curl: 'dumbbell_bench',
  hammer_curl: 'dumbbell_bench',
  overhead_tricep_ext: 'dumbbell_bench',
  single_arm_db_row: 'dumbbell_bench',
  rear_delt_fly: 'dumbbell_bench',
  goblet_squat: 'dumbbell_bench',
  bulgarian_split_squat: 'dumbbell_bench',
  forward_lunge: 'dumbbell_bench',
  standing_calf_raise: 'dumbbell_bench',

  // 9 Bodyweight / Bar Exercises
  chest_dip: 'dip_pullup_station',
  chin_up: 'dip_pullup_station',
  hanging_leg_raise: 'dip_pullup_station',
  push_up: 'bodyweight_mat',
  pike_push_up: 'bodyweight_mat',
  squat: 'bodyweight_mat',
  crunch: 'bodyweight_mat',
  reverse_crunch: 'bodyweight_mat',
  dead_bug: 'bodyweight_mat',
  bird_dog: 'bodyweight_mat',
  side_bend: 'bodyweight_mat',
  jumping_jack: 'bodyweight_mat',
};

export function getEquipmentGuideForExercise(exerciseId) {
  const key = EXERCISE_EQUIPMENT_MAP[exerciseId] || 'bodyweight_mat';
  return EQUIPMENT_GUIDES[key] || EQUIPMENT_GUIDES.bodyweight_mat;
}
