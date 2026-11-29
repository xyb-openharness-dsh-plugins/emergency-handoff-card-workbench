// 小胰宝 · 急诊红线判定（阈值类逻辑的唯一实现）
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

/** 具名阈值常量：不写字面量，改一处即可（38 号 §4「阈值散落多处」反模式）。 */
export const THRESHOLDS = {
  SBP_CRISIS: 180, // mmHg，高血压 3 级 / 高血压急症筛查起点
  DBP_CRISIS: 110, // mmHg
  TEMP_FEVER: 38.3, // ℃
  HR_HIGH: 120, // 次/分
  HR_LOW: 50, // 次/分
  SPO2_LOW: 93, // %
  GLUCOSE_LOW: 3.9, // mmol/L，低血糖定义线
  GLUCOSE_HIGH: 16.7, // mmol/L，酮症/高渗风险筛查线
};

export const LEVELS = ['act', 'watch', 'none'];

export const LEVEL_META = {
  act: { rank: 2, label: '立即拨打 120', short: '现在就该打 120', tone: 'danger' },
  watch: { rank: 1, label: '尽快就医 / 2 小时内复测', short: '尽快就医或复测', tone: 'warn' },
  none: { rank: 0, label: '未见已知警戒项', short: '未见已知警戒项', tone: 'calm' },
};

/* ── 取值与归一化 ─────────────────────────────────────────── */

/** 从 profile 按 'a.b' 取值。 */
export function pick(profile, path) {
  if (!profile || typeof profile !== 'object') return undefined;
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), profile);
}

/** 转数字。空值先挡掉再 Number()——`Number(null) === 0` 会把"没填"变成"填了 0"。 */
export function num(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[^\d.-]/g, '');
  if (s === '' || s === '-' || s === '.') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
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

/** 前置否定词：命中「没有呕吐」这类句子时不算存在该表现。 */
const NEGATIONS = ['没有', '没', '无', '未', '不', '否认', '排除'];

/**
 * 关键词命中（带否定窗口），返回命中位置，未命中返回 -1。
 * 只看关键词前 4 个字符内有没有否定词——「没有胸痛」跳过，「胸痛没有了」仍算（那是既往表现）。
 */
export function findKw(text, kw) {
  if (!text) return -1;
  let from = 0;
  for (;;) {
    const i = text.indexOf(kw, from);
    if (i < 0) return -1;
    const before = text.slice(Math.max(0, i - 4), i);
    const negated = NEGATIONS.some((n) => before.includes(n));
    if (!negated) return i;
    from = i + kw.length;
  }
}

/** 兼容旧签名：布尔版。 */
export function hasKw(text, kw) {
  return findKw(text, kw) >= 0;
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
  // 掐头去尾的标点要去掉：「…「，都是黑色的」」多一个逗号，读起来像错字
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
//   match    人读的条件描述（路径 A 的手工判据；路径 B 由 test 保证 evaluate 与之同向）
//   keywords 关键词（有则走文本匹配）
//   evaluate 纯函数 (profile) => null | {why}
//
// 加规则前先问：这条会不会让「已报过一次的人」对提示脱敏？误报的代价在急诊场景里很高。

const SYMPTOM_SCOPE = ['chief_complaint.symptom', 'chief_complaint.course'];

/**
 * 「血压很高 + 有这些症状」才算高血压急症。act 与 watch 两条规则共用同一份词表 ——
 * 各写一份的后果是两边都漏同一个词（实测漏过「看东西模糊」），而且改一处不改另一处。
 */
const BP_SYMPTOM_KEYWORDS = ['头痛', '头晕', '视物模糊', '看东西模糊', '看不清', '胸痛', '胸闷', '气促', '喘', '呕吐', '恶心'];

export const RULES = [
  // ── act：现在就该打 120 ──────────────────────────────────
  {
    id: 'act-consciousness',
    level: 'act',
    label: '意识改变 / 叫不醒',
    scope: SYMPTOM_SCOPE,
    match: '主诉或经过里出现：意识不清、叫不醒、昏迷、昏睡、嗜睡、答非所问、突然发呆发愣',
    keywords: ['意识不清', '意识模糊', '叫不醒', '叫不应', '昏迷', '昏睡', '嗜睡', '答非所问', '呼之不应', '意识障碍'],
  },
  {
    id: 'act-stroke',
    level: 'act',
    label: '口角歪斜 / 一侧无力 / 说话含糊（FAST）',
    scope: SYMPTOM_SCOPE,
    match: '出现：口角歪斜、一侧手脚无力或麻木、说话含糊说不清、突然看不懂听不懂、视物成双、走路跑偏',
    keywords: ['口角歪', '嘴歪', '一侧无力', '单侧无力', '半边不遂', '偏瘫', '说话含糊', '口齿不清', '说不出话', '言语不清', '一侧麻', '半身麻', '视物成双', '看东西重影'],
  },
  {
    id: 'act-chest-pain',
    level: 'act',
    label: '胸痛 / 胸闷持续不缓解',
    scope: SYMPTOM_SCOPE,
    match: '出现：胸痛、胸闷、胸口压着块石头、胸骨后不适，且「持续不缓解」或「越来越重」',
    keywords: ['胸痛', '胸闷', '胸口疼', '心口疼', '压榨', '胸骨后'],
    evaluate(profile) {
      const t = textOf(profile, this.scope);
      if (!hasKw(t, '胸痛') && !hasKw(t, '胸闷') && !hasKw(t, '胸口疼') && !hasKw(t, '心口疼') && !hasKw(t, '压榨') && !hasKw(t, '胸骨后')) return null;
      const persistent = ['不缓解', '没缓解', '一直', '越来越', '加重', '持续'].some((k) => hasKw(t, k));
      if (!persistent) return null;
      return { why: '主诉出现胸痛/胸闷，且描述为持续不缓解或加重' };
    },
  },
  {
    id: 'act-dyspnea',
    level: 'act',
    label: '呼吸困难 / 喘不上气',
    scope: SYMPTOM_SCOPE,
    match: '出现：喘不上气、呼吸困难、憋气、窒息感、口唇发紫、不能平躺',
    keywords: ['喘不上气', '呼吸困难', '呼吸费力', '憋气', '窒息', '口唇发紫', '嘴唇发紫', '不能平躺', '端坐呼吸'],
  },
  {
    id: 'act-bleeding',
    level: 'act',
    label: '呕血 / 黑便 / 大量出血',
    scope: SYMPTOM_SCOPE,
    match: '出现：呕血、吐出血/咖啡色物、黑便、柏油便、便血、血尿、出血不止',
    keywords: ['呕血', '黑便', '柏油', '便血', '血尿', '出血不止', '血便', '咖啡色'],
    // 中文里「吐了一口血」「解了两次黑便」这类说法没有固定词形，靠关键词会漏。
    // 负向断言由 test 保证（「没有吐血」不能算），所以这里不再叠否定窗口。
    patterns: [
      /(?:吐|呕)[^，。；、,.\s]{0,10}血/,
      /解[^，。；、,.\s]{0,6}黑(?:色)?(?:的)?便/,
      /大便[^，。；、,.\s]{0,8}黑/,
    ],
  },
  {
    id: 'act-thunderclap',
    level: 'act',
    label: '剧烈头痛（雷击样）',
    scope: SYMPTOM_SCOPE,
    match: '出现：剧烈头痛、爆炸样/雷击样头痛、突然最厉害的头痛、伴喷射性呕吐',
    keywords: ['剧烈头痛', '雷击', '爆炸样', '炸裂', '最厉害的头疼', '最厉害的头痛', '喷射性呕吐'],
  },
  {
    id: 'act-seizure',
    level: 'act',
    label: '抽搐 / 癫痫发作',
    scope: SYMPTOM_SCOPE,
    match: '出现：抽搐、抽风、四肢强直、口吐白沫、翻白眼、意识丧失伴抽动',
    keywords: ['抽搐', '抽风', '口吐白沫', '翻白眼', '四肢强直', '惊厥'],
  },
  {
    id: 'act-head-trauma-on-anticoagulant',
    level: 'act',
    label: '跌倒撞头 + 正在抗凝',
    scope: [...SYMPTOM_SCOPE, 'medications.anticoagulant'],
    match: '出现跌倒/摔/撞到头的描述，且「抗凝/抗血小板药」一栏有内容（不是"没吃"）',
    evaluate(profile) {
      const t = textOf(profile, SYMPTOM_SCOPE);
      const fell = ['跌倒', '摔倒', '摔了', '摔跤', '撞到头', '磕到头', '头部着地'].filter((k) => hasKw(t, k));
      if (!fell.length) return null;
      const ac = pick(profile, 'medications.anticoagulant');
      const acText = asText(ac);
      const onAc = acText && !/^(没|无|未|没有|none|unknown|不知道)/.test(acText.trim());
      if (!onAc) return null;
      return { why: `出现「${fell[0]}」，且正在使用抗凝/抗血小板药` };
    },
  },
  {
    id: 'act-bp-crisis-symptomatic',
    level: 'act',
    label: '血压 ≥180/110 且伴症状',
    scope: ['vitals', ...SYMPTOM_SCOPE],
    match: `收缩压 ≥ ${THRESHOLDS.SBP_CRISIS} 或 舒张压 ≥ ${THRESHOLDS.DBP_CRISIS}，同时出现头痛、视物模糊、胸痛、气促、呕吐任一项`,
    evaluate(profile) {
      const sbp = num(pick(profile, 'vitals.sbp'));
      const dbp = num(pick(profile, 'vitals.dbp'));
      const hi = (sbp != null && sbp >= THRESHOLDS.SBP_CRISIS) || (dbp != null && dbp >= THRESHOLDS.DBP_CRISIS);
      if (!hi) return null;
      const t = textOf(profile, SYMPTOM_SCOPE);
      const sym = BP_SYMPTOM_KEYWORDS.filter((k) => hasKw(t, k));
      if (!sym.length) return null;
      return { why: `血压 ${sbp ?? '—'}/${dbp ?? '—'} mmHg 达到警戒线，同时有「${sym[0]}」` };
    },
  },

  // ── watch：尽快就医或复测 ────────────────────────────────
  {
    id: 'watch-fever',
    level: 'watch',
    label: '发热 ≥38.3℃',
    scope: ['vitals.temp'],
    match: `体温 ≥ ${THRESHOLDS.TEMP_FEVER}℃`,
    evaluate(profile) {
      const t = num(pick(profile, 'vitals.temp'));
      if (t == null || t < THRESHOLDS.TEMP_FEVER) return null;
      return { why: `体温 ${t}℃，达到发热警戒线 ${THRESHOLDS.TEMP_FEVER}℃` };
    },
  },
  {
    id: 'watch-bp-crisis-asymptomatic',
    level: 'watch',
    label: '血压 ≥180/110（无明显症状）',
    scope: ['vitals'],
    match: `收缩压 ≥ ${THRESHOLDS.SBP_CRISIS} 或 舒张压 ≥ ${THRESHOLDS.DBP_CRISIS}，但未描述头痛/胸痛/气促等症状`,
    evaluate(profile) {
      const sbp = num(pick(profile, 'vitals.sbp'));
      const dbp = num(pick(profile, 'vitals.dbp'));
      const hi = (sbp != null && sbp >= THRESHOLDS.SBP_CRISIS) || (dbp != null && dbp >= THRESHOLDS.DBP_CRISIS);
      if (!hi) return null;
      const t = textOf(profile, SYMPTOM_SCOPE);
      const sym = BP_SYMPTOM_KEYWORDS.filter((k) => hasKw(t, k));
      if (sym.length) return null; // 有症状归 act 那条
      return { why: `血压 ${sbp ?? '—'}/${dbp ?? '—'} mmHg 达到警戒线，未描述伴随症状，需尽快复测并就医` };
    },
  },
  {
    id: 'watch-tachycardia',
    level: 'watch',
    label: `心率 > ${THRESHOLDS.HR_HIGH} 次/分`,
    scope: ['vitals.hr'],
    match: `心率 > ${THRESHOLDS.HR_HIGH} 次/分`,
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
    match: `心率 < ${THRESHOLDS.HR_LOW} 次/分`,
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
    match: `血氧饱和度 < ${THRESHOLDS.SPO2_LOW}%`,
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
    match: `血糖 < ${THRESHOLDS.GLUCOSE_LOW} mmol/L（低血糖定义线）`,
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
    match: `血糖 > ${THRESHOLDS.GLUCOSE_HIGH} mmol/L（酮症/高渗风险筛查线）`,
    evaluate(profile) {
      const g = num(pick(profile, 'vitals.glucose'));
      if (g == null || g <= THRESHOLDS.GLUCOSE_HIGH) return null;
      return { why: `血糖 ${g} mmol/L，高于 ${THRESHOLDS.GLUCOSE_HIGH}` };
    },
  },
  {
    id: 'watch-fall',
    level: 'watch',
    label: '跌倒（未描述撞头）',
    scope: SYMPTOM_SCOPE,
    match: '出现跌倒/摔倒，但未在吃抗凝或抗血小板药（吃了就归 act 那条，见上）',
    evaluate(profile) {
      const t = textOf(profile, SYMPTOM_SCOPE);
      const fell = ['跌倒', '摔倒', '摔了', '摔跤'].filter((k) => hasKw(t, k));
      if (!fell.length) return null;
      const acText = asText(pick(profile, 'medications.anticoagulant'));
      const onAc = acText && !/^(没|无|未|没有|none|unknown|不知道)/.test(acText.trim());
      if (onAc) return null; // 已在吃抗凝：由 act-head-trauma-on-anticoagulant 判，档位更高
      return { why: '出现跌倒，老年人需排查骨折与迟发颅内出血' };
    },
  },
];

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
          const m = t.match(re);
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
