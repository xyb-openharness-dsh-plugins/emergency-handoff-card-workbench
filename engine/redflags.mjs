// 急诊沟通卡 · 急诊红线判定（阈值类逻辑的唯一实现）
//
// 纪律来源：社区脚手架 38 号「医学判定口径的断言化」——
//   阈值必须抽成纯函数、返回值必须带 why、多档而不是布尔、断言要覆盖
//   边界值 + 无效值 + 元断言（把错误写法装回去必须让用例失败）。
//
// 两档不够用：真实急诊里最常被忽略的是中间那档「未达红线但要复测」。
// 所以三档：act（现在打 120）/ watch（尽快就医或复测）/ none（未命中）。
//
// ⚠️ 这里的阈值是**公开的临床警戒线整理**，不是诊断标准。判成 act 不代表
//    一定是急症，判成 none 也绝不代表安全。卡面固定印这句免责。
//    阈值出处与不确定性见 docs/RED-FLAGS.md。
//
// CHG-002 返修要点（评审 P0-4/P0-5/P1-1/P1-2/P1-7）：
//   ① 否定词只收「没有/没/未见/未/无/否认/排除/不伴」，**不再收单字「不」**——
//      它把「我不舒服，胸痛」判成否定，是真事故；
//   ② 正则分支与关键词分支**共用同一套否定判定**（原来正则绕过了它，「没有吐血」被判 act）；
//   ③ 关键词覆盖口语（动不了、没劲、迷糊、压着块石头…）；
//   ④ `match`（给人读的判据）由 `keywords` 派生，避免"文档说有、代码没有"。

/** 具名阈值常量：不写字面量，改一处即可（38 号 §4「阈值散落多处」反模式）。 */
export const THRESHOLDS = {
  SBP_CRISIS: 180, // mmHg，高血压 3 级 / 高血压急症筛查起点
  DBP_CRISIS: 110, // mmHg
  TEMP_FEVER: 38.3, // ℃
  HR_HIGH: 120, // 次/分
  HR_LOW: 50, // 次/分
  SPO2_LOW: 93, // %
  GLUCOSE_LOW: 3.9, // mmol/L，低血糖定义线（< 3.9）
  GLUCOSE_HIGH: 16.7, // mmol/L，酮症/高渗风险筛查线（> 16.7）
};

export const LEVELS = ['act', 'watch', 'none'];

export const LEVEL_META = {
  act: { rank: 2, label: '立即拨打 120', short: '现在就该打 120', tone: 'danger' },
  watch: { rank: 1, label: '尽快就医 / 2 小时内复测', short: '尽快就医或复测', tone: 'warn' },
  // none 的措辞不许暗示安全 —— 由 test/render.test.mjs 与文案闸共同看守
  none: { rank: 0, label: '未见已知警戒项（这不等于安全）', short: '未见已知警戒项', tone: 'calm' },
};

/* ── 取值与归一化 ─────────────────────────────────────────── */

/** 从 profile 按 'a.b' 取值。 */
export function pick(profile, path) {
  if (!profile || typeof profile !== 'object') return undefined;
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), profile);
}

/**
 * 转数字。三个坑：
 *   ① 空值先挡掉再 Number()——`Number(null) === 0` 会把"没填"变成"填了 0"；
 *   ② `"120/80"` 是**二元组不是单值**，拼成 12080 会让血压规则误报；
 *   ③ 带单位的字符串（`38.5℃`）要能取到数。
 */
export function num(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s0 = String(v).trim();
  if (s0 === '') return null;
  if (s0.includes('/')) return null; // 血压二元组：交给 parseBP
  const s = s0.replace(/[^\d.-]/g, '');
  if (s === '' || s === '-' || s === '.') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * 血压解析：支持 "160/90"、"160 / 90 mmHg"、"160"、{sbp,dbp}。
 * @returns {{sbp:number|null, dbp:number|null}}
 */
export function parseBP(sbpRaw, dbpRaw) {
  const dbpGiven = num(dbpRaw);
  const direct = num(sbpRaw);
  if (direct != null) return { sbp: direct, dbp: dbpGiven };
  const s = sbpRaw == null ? '' : String(sbpRaw);
  const m = s.match(/(\d{2,3})\s*\/\s*(\d{2,3})/);
  if (m) return { sbp: Number(m[1]), dbp: dbpGiven ?? Number(m[2]) };
  return { sbp: null, dbp: dbpGiven };
}

/** 把任意文本字段拼成一段用于关键词匹配的文本。 */
function textOf(profile, paths) {
  return paths
    .map((p) => {
      const v = pick(profile, p);
      if (v == null) return '';
      if (Array.isArray(v)) return v.map(asText).join(' ');
      return asText(v);
    })
    .filter(Boolean)
    .join(' ');
}

function asText(v) {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map(asText).join(' ');
  if (typeof v === 'object') return Object.values(v).map(asText).join(' ');
  return String(v);
}

/**
 * 否定词。**刻意不含单字「不」**：`「我不舒服，胸痛」` 里的「不」会把真正的胸痛否掉。
 * 真实否定由「没有/没/未见/未/无/否认/排除/不伴」覆盖，窗口 3 个字符。
 */
const NEGATIONS = ['没有', '未见', '否认', '排除', '不伴', '没', '未', '无'];
const NEG_WINDOW = 3;

function negatedBefore(text, index) {
  const before = text.slice(Math.max(0, index - NEG_WINDOW), index);
  return NEGATIONS.some((n) => before.includes(n));
}

/** 关键词命中，返回命中位置，未命中返回 -1。 */
export function findKw(text, kw) {
  if (!text) return -1;
  let from = 0;
  for (;;) {
    const i = text.indexOf(kw, from);
    if (i < 0) return -1;
    if (!negatedBefore(text, i)) return i;
    from = i + kw.length;
  }
}

/** 兼容旧签名：布尔版。 */
export function hasKw(text, kw) {
  return findKw(text, kw) >= 0;
}

/** 正则命中（沿用同一套否定判定 —— 这是 P0-5 的根因）。 */
export function findPattern(text, re) {
  if (!text) return null;
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  for (const m of text.matchAll(g)) {
    if (!negatedBefore(text, m.index)) return m;
  }
  return null;
}

/**
 * 取命中处的一小段原文当依据。
 * 只报一个词（「柏油」）对医生没有信息量；报出原句片段才看得出家属到底说了什么。
 * 省略号放在引号**外面**——「…都是黑色的…」读起来像原文里有省略号。
 */
export function snippet(text, index, len, before = 8, after = 14) {
  if (!text || index < 0) return '';
  const start = Math.max(0, index - before);
  const end = Math.min(text.length, index + len + after);
  const body = text
    .slice(start, end)
    .replace(/\s+/g, ' ')
    .replace(/^[，。；、,.;:：!?！？\s]+/, '')
    .replace(/[，。；、,.;:：\s]+$/, '');
  return `${start > 0 ? '…' : ''}「${body}」${end < text.length ? '…' : ''}`;
}

/* ── 规则表 ──────────────────────────────────────────────── */
//
// 每条规则：
//   id       稳定标识（断言与文档引用都用它）
//   level    命中后的档位
//   label    卡面显示的一句话
//   scope    规则作用的字段（DEPLOY.md 的「依据字段」列）
//   matchBase 人读的判据（关键词表会自动附在后面，见 deriveMatch）
//   keywords 关键词（覆盖常见口语）
//   patterns 词形不固定的（如「吐了一口血」）
//   evaluate 纯函数 (profile) => null | {why}

const SYMPTOM_SCOPE = ['chief_complaint.symptom', 'chief_complaint.course'];

/**
 * 「血压很高 + 有这些症状」才算高血压急症。两条规则共用同一份词表 ——
 * 各写一份的后果是两边都漏同一个词（实测漏过「看东西模糊」），
 * 而且文档会跟代码分叉（评审 P1-1 就是这么来的）。
 */
const BP_SYMPTOM_KEYWORDS = ['头痛', '头晕', '视物模糊', '看东西模糊', '看不清', '胸痛', '胸闷', '气促', '喘', '呕吐', '恶心'];

/** 胸痛的「危险特征」——有其一就按 act 处理，见 docs/RED-FLAGS.md。 */
const CHEST_DANGER = ['不缓解', '没缓解', '一直', '越来越', '加重', '持续', '小时', '出冷汗', '大汗', '冷汗', '放射', '左臂', '后背', '喘不上气', '憋'];

export const RULES = [
  // ── act：现在就该打 120 ──────────────────────────────────
  {
    id: 'act-consciousness',
    level: 'act',
    label: '意识改变 / 叫不醒',
    scope: SYMPTOM_SCOPE,
    matchBase: '主诉或经过里出现：意识不清、叫不醒、昏迷、昏睡、嗜睡、迷糊、糊涂、答非所问、突然发呆发愣',
    keywords: ['意识不清', '意识模糊', '意识障碍', '叫不醒', '叫不应', '昏迷', '昏睡', '嗜睡', '迷糊', '糊里糊涂', '糊涂', '答非所问', '呼之不应', '不清醒'],
  },
  {
    id: 'act-stroke',
    level: 'act',
    label: '口角歪斜 / 一侧无力 / 说话含糊（FAST）',
    scope: SYMPTOM_SCOPE,
    matchBase: '出现：口角歪斜、一侧手脚无力/麻木/动不了/没劲、说话含糊说不清、突然听不懂、视物成双、走路跑偏',
    keywords: [
      '口角歪', '嘴歪', '一侧无力', '单侧无力', '一侧麻', '半身麻', '半边不遂', '偏瘫',
      '右边手脚', '左边手脚', '右手右脚', '左手左脚', '手脚动不了', '动不了', '抬不起来',
      '说话含糊', '口齿不清', '说不出话', '言语不清', '大舌头', '视物成双', '看东西重影',
    ],
  },
  {
    id: 'act-chest-pain',
    level: 'act',
    label: '胸痛 / 胸闷（持续或伴危险特征）',
    scope: SYMPTOM_SCOPE,
    matchBase:
      '出现胸痛/胸闷/胸口压着块石头/胸骨后不适，且伴随任一危险特征：持续不缓解、加重、超过 1 小时、出冷汗、放射到左臂或后背、伴喘不上气',
    keywords: ['胸痛', '胸闷', '胸口疼', '心口疼', '胸口发闷', '压榨', '胸骨后', '压着块石头', '压块石头', '胸口压着'],
    evaluate(profile) {
      const t = textOf(profile, SYMPTOM_SCOPE);
      const where = this.keywords.find((k) => findKw(t, k) >= 0);
      if (!where) return null;
      const danger = CHEST_DANGER.find((k) => findKw(t, k) >= 0);
      if (!danger) return null;
      return { why: `主诉出现「${where}」，并伴随「${danger}」——按危险特征处理` };
    },
  },
  {
    id: 'act-dyspnea',
    level: 'act',
    label: '呼吸困难 / 喘不上气',
    scope: SYMPTOM_SCOPE,
    matchBase: '出现：喘不上气、呼吸困难、呼吸费力、憋气、窒息感、口唇发紫、不能平躺',
    keywords: ['喘不上气', '呼吸困难', '呼吸费力', '喘不动', '憋气', '窒息', '口唇发紫', '嘴唇发紫', '不能平躺', '端坐呼吸'],
  },
  {
    id: 'act-bleeding',
    level: 'act',
    label: '呕血 / 黑便 / 大量出血',
    scope: SYMPTOM_SCOPE,
    matchBase: '出现：呕血、吐出血或咖啡色物、黑便、柏油便、便血、血尿、出血不止',
    keywords: ['呕血', '黑便', '柏油', '便血', '血尿', '出血不止', '血便', '咖啡色'],
    // 中文里「吐了一口血」「解了两次黑便」没有固定词形，靠关键词会漏。
    // 否定判定由 findPattern 统一处理（「没有吐血」不算）。
    patterns: [/(?:吐|呕)[^，。；、,.\s]{0,10}血/, /解[^，。；、,.\s]{0,6}黑(?:色)?(?:的)?便/, /大便[^，。；、,.\s]{0,8}黑/],
  },
  {
    id: 'act-thunderclap',
    level: 'act',
    label: '剧烈头痛（雷击样）',
    scope: SYMPTOM_SCOPE,
    matchBase: '出现：剧烈头痛、爆炸样或雷击样头痛、突然最厉害的头痛、伴喷射性呕吐',
    keywords: ['剧烈头痛', '雷击', '爆炸样', '炸裂', '最厉害的头疼', '最厉害的头痛', '喷射性呕吐'],
  },
  {
    id: 'act-seizure',
    level: 'act',
    label: '抽搐 / 癫痫发作',
    scope: SYMPTOM_SCOPE,
    matchBase: '出现：抽搐、抽风、四肢强直、口吐白沫、翻白眼、意识丧失伴抽动',
    keywords: ['抽搐', '抽风', '口吐白沫', '翻白眼', '四肢强直', '惊厥'],
  },
  {
    id: 'act-head-trauma-on-anticoagulant',
    level: 'act',
    label: '跌倒撞头 + 正在抗凝',
    scope: [...SYMPTOM_SCOPE, 'medications.anticoagulant'],
    matchBase: '出现跌倒/摔/撞到头的描述，且「抗凝/抗血小板药」一栏有内容（不是"没吃"）',
    evaluate(profile) {
      const t = textOf(profile, SYMPTOM_SCOPE);
      const fell = ['跌倒', '摔倒', '摔了', '摔跤', '撞到头', '磕到头', '头部着地'].filter((k) => findKw(t, k) >= 0);
      if (!fell.length) return null;
      if (!onAnticoagulant(profile)) return null;
      return { why: `出现「${fell[0]}」，且正在使用抗凝/抗血小板药` };
    },
  },
  {
    id: 'act-bp-crisis-symptomatic',
    level: 'act',
    label: `血压 ≥${THRESHOLDS.SBP_CRISIS}/${THRESHOLDS.DBP_CRISIS} 且伴症状`,
    scope: ['vitals', ...SYMPTOM_SCOPE],
    matchBase: `收缩压 ≥ ${THRESHOLDS.SBP_CRISIS} 或 舒张压 ≥ ${THRESHOLDS.DBP_CRISIS}，同时出现下列任一项：${BP_SYMPTOM_KEYWORDS.join('、')}`,
    evaluate(profile) {
      const { sbp, dbp } = readBP(profile);
      const hi = (sbp != null && sbp >= THRESHOLDS.SBP_CRISIS) || (dbp != null && dbp >= THRESHOLDS.DBP_CRISIS);
      if (!hi) return null;
      const t = textOf(profile, SYMPTOM_SCOPE);
      const sym = BP_SYMPTOM_KEYWORDS.filter((k) => findKw(t, k) >= 0);
      if (!sym.length) return null;
      return { why: `血压 ${sbp ?? '—'}/${dbp ?? '—'} mmHg 达到警戒线，同时有「${sym[0]}」` };
    },
  },

  // ── watch：尽快就医或复测 ────────────────────────────────
  {
    id: 'watch-fever',
    level: 'watch',
    label: `体温 ≥${THRESHOLDS.TEMP_FEVER}℃`,
    scope: ['vitals.temp'],
    matchBase: `体温 ≥ ${THRESHOLDS.TEMP_FEVER}℃`,
    evaluate(profile) {
      const t = num(pick(profile, 'vitals.temp'));
      if (t == null || t < THRESHOLDS.TEMP_FEVER) return null;
      return { why: `体温 ${t}℃，达到发热警戒线 ${THRESHOLDS.TEMP_FEVER}℃` };
    },
  },
  {
    id: 'watch-bp-crisis-asymptomatic',
    level: 'watch',
    label: `血压 ≥${THRESHOLDS.SBP_CRISIS}/${THRESHOLDS.DBP_CRISIS}（无明显症状）`,
    scope: ['vitals'],
    matchBase: `收缩压 ≥ ${THRESHOLDS.SBP_CRISIS} 或 舒张压 ≥ ${THRESHOLDS.DBP_CRISIS}，但未出现上面列的那些伴随症状`,
    evaluate(profile) {
      const { sbp, dbp } = readBP(profile);
      const hi = (sbp != null && sbp >= THRESHOLDS.SBP_CRISIS) || (dbp != null && dbp >= THRESHOLDS.DBP_CRISIS);
      if (!hi) return null;
      const t = textOf(profile, SYMPTOM_SCOPE);
      const sym = BP_SYMPTOM_KEYWORDS.filter((k) => findKw(t, k) >= 0);
      if (sym.length) return null; // 有症状归 act 那条
      return { why: `血压 ${sbp ?? '—'}/${dbp ?? '—'} mmHg 达到警戒线，未描述伴随症状，需尽快复测并就医` };
    },
  },
  {
    id: 'watch-tachycardia',
    level: 'watch',
    label: `心率 > ${THRESHOLDS.HR_HIGH} 次/分`,
    scope: ['vitals.hr'],
    matchBase: `心率 > ${THRESHOLDS.HR_HIGH} 次/分`,
    evaluate(profile) {
      const hr = num(pick(profile, 'vitals.hr'));
      if (hr == null || hr <= THRESHOLDS.HR_HIGH) return null; // 边界：恰好 120 不算超
      return { why: `心率 ${hr} 次/分，超过 ${THRESHOLDS.HR_HIGH}` };
    },
  },
  {
    id: 'watch-bradycardia',
    level: 'watch',
    label: `心率 < ${THRESHOLDS.HR_LOW} 次/分`,
    scope: ['vitals.hr'],
    matchBase: `心率 < ${THRESHOLDS.HR_LOW} 次/分`,
    evaluate(profile) {
      const hr = num(pick(profile, 'vitals.hr'));
      if (hr == null || hr >= THRESHOLDS.HR_LOW) return null; // 边界：恰好 50 不算低
      return { why: `心率 ${hr} 次/分，低于 ${THRESHOLDS.HR_LOW}` };
    },
  },
  {
    id: 'watch-hypoxia',
    level: 'watch',
    label: `血氧 < ${THRESHOLDS.SPO2_LOW}%`,
    scope: ['vitals.spo2'],
    matchBase: `血氧饱和度 < ${THRESHOLDS.SPO2_LOW}%`,
    evaluate(profile) {
      const s = num(pick(profile, 'vitals.spo2'));
      if (s == null || s >= THRESHOLDS.SPO2_LOW) return null; // 边界：恰好 93 不算低
      return { why: `血氧 ${s}%，低于 ${THRESHOLDS.SPO2_LOW}%` };
    },
  },
  {
    id: 'watch-hypoglycemia',
    level: 'watch',
    label: `血糖 < ${THRESHOLDS.GLUCOSE_LOW} mmol/L`,
    scope: ['vitals.glucose'],
    matchBase: `血糖 < ${THRESHOLDS.GLUCOSE_LOW} mmol/L（低血糖定义线是 < ${THRESHOLDS.GLUCOSE_LOW}）`,
    evaluate(profile) {
      const g = num(pick(profile, 'vitals.glucose'));
      if (g == null || g >= THRESHOLDS.GLUCOSE_LOW) return null;
      return { why: `血糖 ${g} mmol/L，低于低血糖定义线 ${THRESHOLDS.GLUCOSE_LOW}` };
    },
  },
  {
    id: 'watch-hyperglycemia',
    level: 'watch',
    label: `血糖 > ${THRESHOLDS.GLUCOSE_HIGH} mmol/L`,
    scope: ['vitals.glucose'],
    matchBase: `血糖 > ${THRESHOLDS.GLUCOSE_HIGH} mmol/L（酮症/高渗风险筛查线是 > ${THRESHOLDS.GLUCOSE_HIGH}）`,
    evaluate(profile) {
      const g = num(pick(profile, 'vitals.glucose'));
      if (g == null || g <= THRESHOLDS.GLUCOSE_HIGH) return null;
      return { why: `血糖 ${g} mmol/L，高于 ${THRESHOLDS.GLUCOSE_HIGH}` };
    },
  },
  {
    id: 'watch-fall',
    level: 'watch',
    label: '跌倒（未在抗凝）',
    scope: SYMPTOM_SCOPE,
    matchBase: '出现跌倒/摔倒，但未在吃抗凝或抗血小板药（吃了就归上面那条 act，见上）',
    evaluate(profile) {
      const t = textOf(profile, SYMPTOM_SCOPE);
      const fell = ['跌倒', '摔倒', '摔了', '摔跤'].filter((k) => findKw(t, k) >= 0);
      if (!fell.length) return null;
      if (onAnticoagulant(profile)) return null; // 已在吃抗凝：由 act 那条判，档位更高
      return { why: '出现跌倒，老年人需排查骨折与迟发颅内出血' };
    },
  },
];

function onAnticoagulant(profile) {
  const acText = asText(pick(profile, 'medications.anticoagulant')).trim();
  if (!acText) return false;
  return !/^(没|无|未|没有|none|unknown|不知道|否认)/.test(acText);
}

function readBP(profile) {
  return parseBP(pick(profile, 'vitals.sbp'), pick(profile, 'vitals.dbp'));
}

/**
 * 让人读的判据（match）由 keywords 派生，末尾附关键词表。
 * 目的：路径 A 读的是 match、路径 B 跑的是 keywords/evaluate；
 * 两者若各写一份，迟早出现"文档提了、代码没有"（评审 P1-1/P1-7）。
 * 派生之后，加一个关键词就等于同时改了文档与代码。
 */
for (const rule of RULES) {
  const base = rule.matchBase ?? rule.match ?? '';
  const kw = rule.keywords?.length ? `（关键词：${rule.keywords.join('、')}）` : '';
  rule.match = `${base}${kw}`;
}

/* ── 判定入口 ────────────────────────────────────────────── */

/**
 * 判定红线档位。
 * @returns {{level:'act'|'watch'|'none', items:Array<{id,level,label,why}>, summary:string}}
 */
export function classify(profile) {
  const items = [];
  for (const rule of RULES) {
    let hit = null;
    if (typeof rule.evaluate === 'function') {
      hit = rule.evaluate(profile);
    } else {
      const t = textOf(profile, rule.scope);
      for (const kw of rule.keywords || []) {
        const idx = findKw(t, kw);
        if (idx >= 0) {
          hit = { why: `家属原话 ${snippet(t, idx, kw.length)}` };
          break;
        }
      }
      if (!hit) {
        for (const re of rule.patterns || []) {
          const m = findPattern(t, re);
          if (m) {
            hit = { why: `家属原话 ${snippet(t, m.index, m[0].length)}` };
            break;
          }
        }
      }
    }
    if (hit) items.push({ id: rule.id, level: rule.level, label: rule.label, why: hit.why });
  }

  // 同一主诉可能同时命中多档规则；取最高档，但保留全部条目供卡片逐条展示。
  const level = items.reduce((acc, it) => (LEVEL_META[it.level].rank > LEVEL_META[acc].rank ? it.level : acc), 'none');
  return { level, items, summary: LEVEL_META[level].label };
}

/** 是否需要立即拨打 120。 */
export function needAmbulance(profile) {
  return classify(profile).level === 'act';
}
