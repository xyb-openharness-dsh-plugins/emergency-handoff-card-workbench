// 急诊沟通卡 · 完整性引擎（确定性，智能体禁止心算）
//
// 纪律来源：社区脚手架 35 号「分数不许骗人」——
//   得分由代码算并带边界测试；智能体不得自行估算或美化得分。
//
// 与 v0.1.0-demo 的差别：得分按**档位**分别算，不跨档比较。
//   T0 的 8/8 和 T2 的 8/20 不是一回事，混成一个数字就会让人以为"已经完整"。
//   所以输出的是阶梯（ladder），每一档各自一格。

import { fieldsForTier, TIERS, TIER_META } from '../schema/tier-fields.mjs';

/** 明确表示「问过但没得到答案」的写法。这些一律不算已填。 */
const UNKNOWN_TOKENS = new Set([
  'unknown', '未记录', '不知道', '不清楚', '不记得', '记不清', '未测', '没测',
  '未问', '待补', 'na', 'n/a', '-', '—',
]);

/** 取值：'a.b' 路径。 */
export function get(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/**
 * 是否算「已填」。
 * 注意三件容易搞错的事：
 *   ① `Number(null) === 0`，所以绝不能先把值丢进 Number 再判真假；
 *   ② 空数组 / 空对象不算填了（`vitals: {}` 是结构占位，不是数据）；
 *   ③ 「明确否认」是有效信息 —— 「没在吃抗凝药」算已填，「不知道」不算。
 */
export function isFilled(v) {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') {
    const s = v.trim();
    if (s === '') return false;
    return !UNKNOWN_TOKENS.has(s.toLowerCase());
  }
  if (typeof v === 'number') return Number.isFinite(v);
  if (typeof v === 'boolean') return true;
  if (Array.isArray(v)) return v.filter((x) => isFilled(x)).length > 0;
  if (typeof v === 'object') {
    // allergy：三态字段。known 必须真的写出药名才算填了 —— 「说过敏但说不出对什么过敏」
    // 对医生没有用，而卡面会显示「未记录」，两处不一致就是分数骗人（评审 P1-12）。
    if ('status' in v) {
      if (!v.status || v.status === 'unknown') return false;
      if (v.status === 'known') return isFilled(v.items);
      return true; // none_reported：「家属确认没有过敏」是有价值的信息
    }
    // vitals：必须有一个真实数值。只有 measured_at（"今天 8 点量的"）不算量过。
    const VITAL_KEYS = ['sbp', 'dbp', 'hr', 'temp', 'spo2', 'glucose'];
    if (VITAL_KEYS.some((k) => k in v) || 'measured_at' in v) {
      return VITAL_KEYS.some((k) => isFilled(v[k]));
    }
    // labs：日期或任一数值
    if ('date' in v || 'values' in v) {
      return isFilled(v.date) || (Array.isArray(v.values) && v.values.length > 0);
    }
    return Object.values(v).some((x) => isFilled(x));
  }
  return true;
}

/**
 * 完整性检查。
 * @param {object} profile 患者档案
 * @param {string} [tierOverride] 强制按某档计分（默认取 profile.meta.tier，缺省 T0）
 */
export function checkIntegrity(profile, tierOverride) {
  const declared = tierOverride || profile?.meta?.tier || 'T0';
  const tier = TIERS.includes(declared) ? declared : 'T0';

  const fields = fieldsForTier(tier);
  const details = fields.map((f) => ({
    field: f.key,
    label: f.label,
    tier: f.tier,
    section: f.section,
    filled: isFilled(get(profile, f.key)),
  }));

  const filled = details.filter((d) => d.filled).length;
  const total = details.length;
  // 整数百分比。四舍五入在这里是安全的：分母固定，且卡片同时显示 n/total。
  const score_percent = total === 0 ? 100 : Math.round((filled / total) * 100);

  const gaps = details.filter((d) => !d.filled).map((d) => d.label);

  // 阶梯：每一档各自的完成度，让人看见"离下一档还差几项"。
  const ladder = TIERS.map((t) => {
    const fs = fieldsForTier(t);
    const f = fs.filter((x) => isFilled(get(profile, x.key))).length;
    return { tier: t, label: TIER_META[t].label, filled: f, total: fs.length, percent: Math.round((f / fs.length) * 100) };
  });

  const nextTier = TIERS[TIERS.indexOf(tier) + 1] || null;
  const nextGaps = nextTier
    ? fieldsForTier(nextTier)
        .filter((x) => TIERS.indexOf(x.tier) === TIERS.indexOf(nextTier))
        .filter((x) => !isFilled(get(profile, x.key)))
        .map((x) => x.label)
    : [];

  return {
    tier,
    score_percent,
    filled,
    total,
    details,
    gaps,
    ladder,
    next_tier: nextTier,
    next_tier_gaps: nextGaps,
  };
}

/** 人类可读明细（打印用，不参与机读）。 */
export function renderHuman(result) {
  const lines = [
    `完整性（${result.tier}）：${result.score_percent}%（${result.filled}/${result.total} 必录字段）`,
    ...result.details.map((d) => `  ${d.filled ? '✅' : '⬜'} [${d.tier}] ${d.label}`),
    '',
    '各档完成度：' + result.ladder.map((l) => `${l.tier} ${l.filled}/${l.total}`).join(' · '),
  ];
  if (result.gaps.length) {
    lines.push('', `本档缺口（补问这几项即可）：`, ...result.gaps.map((g) => `  - ${g}`));
  } else {
    lines.push('', '✅ 本档必录字段已齐');
  }
  if (result.next_tier && result.next_tier_gaps.length) {
    lines.push('', `升到 ${result.next_tier} 还差 ${result.next_tier_gaps.length} 项：${result.next_tier_gaps.join('、')}`);
  }
  return lines.join('\n');
}

// CLI：node engine/integrity.mjs <profile.json> [--tier T1]
// 判「是不是主模块」用文件名后缀，不用 import.meta.url 拼字符串 —— Windows 盘符
// 拼出来的 file:///E:/... 与 URL 规范化后的形式容易对不上，会静默不执行。
const invokedAsScript = process.argv[1] && /integrity\.mjs$/.test(process.argv[1].replace(/\\/g, '/'));
if (invokedAsScript) {
  const { readFileSync } = await import('node:fs');
  const file = process.argv[2];
  if (!file) {
    console.error('用法：node engine/integrity.mjs <profile.json> [--tier T0|T1|T2]');
    process.exit(2);
  }
  const i = process.argv.indexOf('--tier');
  const tierArg = i > 0 ? process.argv[i + 1] : undefined;
  const profile = JSON.parse(readFileSync(file, 'utf8'));
  const result = checkIntegrity(profile, tierArg);
  console.log(renderHuman(result));
  console.log('__JSON__');
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.gaps.length ? 1 : 0); // 有缺口 exit 1：供智能体判断是否进入补问轮
}
