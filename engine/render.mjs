// 急诊沟通卡 · 卡片渲染（profile → card 对象 → 自包含 HTML）
//
// 三条不可让步：
//   ① 未记录 ≠ 留白：缺失字段的 value 固定为「未记录」，state = missing，卡片上有醒目徽标；
//   ② 卡片上的每个数字都来自 profile，不由渲染器"顺手算一下"（除了完整性得分，那是引擎算的）；
//   ③ 红线档位由 engine/redflags.mjs 判定，渲染器不参与判断 —— 渲染器只负责排版。

import { FIELDS, SECTION_ORDER, SECTION_TITLES, TIER_META, fieldsForTier, FIELD_BY_KEY } from '../schema/tier-fields.mjs';
import { checkIntegrity, isFilled } from './integrity.mjs';
import { classify, LEVEL_META, num, parseBP } from './redflags.mjs';

export const MISSING = '未记录';

export const VERSION = '0.3.0';

/** 固定免责：每次出卡都带，不依赖档案内容。 */
export const DISCLAIMER =
  '本卡由患者/家属依据口述与既有记录整理，只做信息汇总，不构成诊断或治疗建议；' +
  '不替代任何院内检查。急症处置以现场医生与 120 判断为准。未记录项已如实标注，未作猜测填充。';

/**
 * 标准 120 红线清单（通用项，与具体档案无关）。
 * 个人化的追加项来自 profile.redlines.personal 与红线引擎命中项。
 */
export const CALL_120_BASELINE = [
  '意识改变、叫不醒、突然答非所问',
  '口角歪斜、一侧手脚无力或麻木、说话含糊（卒中征象）',
  '胸痛胸闷持续不缓解、喘不上气、口唇发紫',
  '呕血、黑便、便血，或出血止不住',
  '剧烈头痛（尤其突然发生、爆炸样）',
  '抽搐、口吐白沫、意识丧失',
  '跌倒撞到头（在吃抗凝药者尤其如此）',
  '高热寒战伴精神差（化疗/免疫抑制/留置管路者尤其如此）',
];

/* ── 取值与格式化 ─────────────────────────────────────────── */

function pick(profile, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), profile);
}

function joinList(v) {
  if (Array.isArray(v)) return v.filter((x) => isFilled(x)).join('；');
  return isFilled(v) ? String(v) : '';
}

function fmtAge(v) {
  if (!isFilled(v)) return MISSING;
  const s = String(v).trim();
  if (/^\d+$/.test(s)) return `${s} 岁`;
  if (/岁/.test(s)) return s;
  return s;
}

function fmtAllergy(a) {
  if (!a || typeof a !== 'object') return MISSING;
  if (a.status === 'none_reported') {
    return a.items?.length ? `家属确认无已知过敏（${a.items.join('；')}）` : '家属确认无已知过敏';
  }
  if (a.status === 'known') {
    if (!isFilled(a.items)) return MISSING;
    const items = a.items.filter((x) => isFilled(x)).join('；');
    return a.reaction ? `${items}（反应：${a.reaction}）` : items;
  }
  return MISSING; // unknown
}

function fmtVitals(v) {
  if (!v || typeof v !== 'object') return MISSING;
  const parts = [];
  const { sbp, dbp } = parseBP(v.sbp, v.dbp);
  if (sbp != null || dbp != null) parts.push(`血压 ${sbp ?? '—'}/${dbp ?? '—'} mmHg`);
  const hr = num(v.hr);
  if (hr != null) parts.push(`心率 ${hr} 次/分`);
  const t = num(v.temp);
  if (t != null) parts.push(`体温 ${t}℃`);
  const s = num(v.spo2);
  if (s != null) parts.push(`血氧 ${s}%`);
  const g = num(v.glucose);
  if (g != null) parts.push(`血糖 ${g} mmol/L`);
  if (!parts.length) return MISSING;
  if (isFilled(v.measured_at)) parts.push(`（${String(v.measured_at).trim()} 测）`);
  return parts.join(' · ');
}

function fmtLabs(l) {
  if (!l || typeof l !== 'object') return MISSING;
  const head = isFilled(l.date) ? String(l.date).trim() : '';
  const vals = (l.values || [])
    .filter((x) => x && isFilled(x.item))
    .map((x) => `${x.item} ${isFilled(x.value) ? x.value : MISSING}`)
    .join('；');
  if (!vals) return head ? `${head}（未记录具体项目）` : MISSING;
  return head ? `${head} · ${vals}` : vals;
}

/** 每个字段的取值格式化器。新增字段时在这里补一行，否则会走默认分支。 */
const FORMATTERS = {
  'identity.name': (p) => (isFilled(p.identity?.name) ? String(p.identity.name).trim() : MISSING),
  'identity.age': (p) => fmtAge(p.identity?.age),
  'identity.sex': (p) => (isFilled(p.identity?.sex) && p.identity.sex !== 'unknown' ? p.identity.sex : MISSING),
  'identity.reporter': (p) => {
    const r = p.identity?.reporter;
    const rel = p.identity?.relation;
    if (!isFilled(r) && !isFilled(rel)) return MISSING;
    let out = isFilled(r) && isFilled(rel) && !String(r).includes(String(rel)) ? `${r}（${rel}）` : String(r || rel);
    // 代述必须标出来：医生据此判断信息可靠度（AGENTS.md 阶段 0 第 3 条）
    if (!/本人|患者自己/.test(out)) out += '（代述）';
    return out;
  },
  'medications.anticoagulant': (p) => joinList(p.medications?.anticoagulant) || MISSING,
  'medications.regular': (p) => joinList(p.medications?.regular) || MISSING,
  allergy: (p) => fmtAllergy(p.allergy),
  'history.conditions': (p) => joinList(p.history?.conditions) || MISSING,
  'chief_complaint.symptom': (p) => (isFilled(p.chief_complaint?.symptom) ? String(p.chief_complaint.symptom).trim() : MISSING),
  'chief_complaint.onset': (p) => (isFilled(p.chief_complaint?.onset) ? String(p.chief_complaint.onset).trim() : MISSING),
  'chief_complaint.course': (p) => (isFilled(p.chief_complaint?.course) ? String(p.chief_complaint.course).trim() : MISSING),
  vitals: (p) => fmtVitals(p.vitals),
  'redlines.personal': (p) => joinList(p.redlines?.personal) || MISSING,
  'history.surgeries': (p) => joinList(p.history?.surgeries) || MISSING,
  'medications.insulin': (p) => joinList(p.medications?.insulin) || MISSING,
  'medications.recent_changes': (p) => joinList(p.medications?.recent_changes) || MISSING,
  labs: (p) => fmtLabs(p.labs),
  'identity.blood_type': (p) => (isFilled(p.identity?.blood_type) ? String(p.identity.blood_type).trim() : MISSING),
  'history.infection_flags': (p) => joinList(p.history?.infection_flags) || MISSING,
  'contacts.preferred_hospital': (p) => (isFilled(p.contacts?.preferred_hospital) ? String(p.contacts.preferred_hospital).trim() : MISSING),
};

function format(key, profile) {
  const fn = FORMATTERS[key];
  if (!fn) return MISSING; // 没写格式化器的字段一律按未记录处理：宁可少写，不可猜
  const v = fn(profile);
  return isFilled(v) && v !== MISSING ? v : MISSING;
}

/* ── 组装 card 对象 ───────────────────────────────────────── */

/** 首屏三件：过敏 / 抗凝 / 基础病（AGENTS.md 硬规则：必须在首屏显眼位置）。 */
export const HOT_KEYS = [
  { id: 'allergy', key: 'allergy' },
  { id: 'anticoagulant', key: 'medications.anticoagulant' },
  { id: 'conditions', key: 'history.conditions' },
];

/**
 * 身份确认的时效。**"上周确认过是同一个人"不能代替"今天确认"。**
 * 只看有没有时间戳会被"沿用旧档案"绕过（评审 P1-11），所以加 7 天有效期。
 */
export const CONFIRM_TTL_DAYS = 7;

export function isRecentlyConfirmed(profile, refTime) {
  const v = profile?.identity?.verified_at;
  if (!isFilled(v)) return false;
  const t = new Date(String(v)).getTime();
  if (Number.isNaN(t)) return false;
  const now = refTime ? new Date(refTime).getTime() : Date.now();
  if (Number.isNaN(now)) return false;
  return now - t <= CONFIRM_TTL_DAYS * 86400_000;
}

export function buildCard(profile, opts = {}) {
  const tier = opts.tier || profile.meta?.tier || 'T0';
  const integrity = checkIntegrity(profile, tier);
  const redflag = classify(profile);
  const visible = fieldsForTier(tier);

  const rowsByKey = new Map(
    visible.map((f) => [f.key, { label: f.label, value: format(f.key, profile), state: isFilled(pick(profile, f.key)) ? 'filled' : 'missing' }]),
  );

  // 分区：按 SECTION_ORDER 排，空分区不出现（避免"整块未记录"占版面）。
  //
  // 三类不重复呈现：
  //   ① 首屏三件已单独呈现；
  //   ② 身份字段由顶层 `identity` 对象承载（卡面顶部的大字号姓名 + 徽标条）；
  //   ③ 就医去向由「急救预案」右侧那一格承载（`redline.target_hospital`）。
  // 同一句话在卡上出现两次，医生会以为漏了什么 —— 而卡面空间在急诊场景里很贵。
  const hotKeys = new Set(HOT_KEYS.map((h) => h.key));
  const RENDERED_ELSEWHERE = new Set(['identity', 'contact']);
  const sections = SECTION_ORDER.filter((sid) => !RENDERED_ELSEWHERE.has(sid))
    .map((sid) => {
      const rows = visible
        .filter((f) => f.section === sid && !hotKeys.has(f.key))
        .map((f) => rowsByKey.get(f.key));
      return rows.length ? { id: sid, title: SECTION_TITLES[sid], rows } : null;
    })
    .filter(Boolean);

  // 首屏三件的标签直接取字段表 —— 单一口径，避免"首屏叫过敏史、分区叫药物过敏史"
  const hot = HOT_KEYS.map(({ id, key }) => {
    const field = FIELD_BY_KEY.get(key);
    const row = rowsByKey.get(key) || { value: MISSING, state: 'missing' };
    return { id, label: field ? field.label : key, value: row.value, state: row.state };
  });

  const name = isFilled(profile.identity?.name) ? String(profile.identity.name).trim() : MISSING;
  const nameConfirmed = isRecentlyConfirmed(profile, opts.now);

  return {
    meta: {
      version: opts.version || VERSION,
      generated_at: opts.now || new Date().toISOString(),
      tier,
      integrity: { score_percent: integrity.score_percent, filled: integrity.filled, total: integrity.total },
      gaps: integrity.gaps,
    },
    identity: {
      name,
      name_confirmed: nameConfirmed,
      age_display: format('identity.age', profile),
      sex_display: format('identity.sex', profile),
      reporter: format('identity.reporter', profile),
      verified_at: isFilled(profile.identity?.verified_at) ? String(profile.identity.verified_at) : MISSING,
      blood_type: format('identity.blood_type', profile),
    },
    redflag: { level: redflag.level, summary: LEVEL_META[redflag.level].label, items: redflag.items },
    hot,
    sections,
    redline: {
      call_120: CALL_120_BASELINE,
      target_hospital: format('contacts.preferred_hospital', profile),
      disclaimer: DISCLAIMER,
    },
  };
}

/* ── HTML 渲染 ───────────────────────────────────────────── */

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** ISO 时间 → 卡面可读的本地时间。JSON 里仍保留 ISO（给程序用），只在这里换成人看得懂的。 */
export function fmtDateTime(v) {
  if (!isFilled(v)) return MISSING;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function escAttr(s) {
  return esc(s).replace(/'/g, '&#39;');
}

const NA = '<span class="na">未记录</span>';

function rowHtml(row) {
  const value = row.state === 'filled' ? esc(row.value) : NA;
  return `<div class="kv-row"><span class="k">${esc(row.label)}</span><span class="v${row.state === 'filled' ? '' : ' is-missing'}">${value}</span></div>`;
}

function redflagHtml(card) {
  const { level, summary, items } = card.redflag;
  const tone = LEVEL_META[level].tone;
  const headline =
    level === 'act'
      ? `<b>${esc(summary)}</b> —— 下面这些表现已经出现，不要再等，直接拨 120。`
      : level === 'watch'
        ? `<b>${esc(summary)}</b> —— 尽快就医；在见到医生之前每 2 小时复测一次。<b>这不等于安全</b>，症状加重或出现下列任一条，立刻拨 120。`
        : `<b>${esc(summary)}</b> —— 这不等于安全。症状一变、或出现下方任一条，立刻拨 120。`;
  const list = items.length
    ? `<ul class="rf-list">${items.map((it) => `<li><span class="rf-lv ${it.level}">${it.level === 'act' ? '立即' : '关注'}</span>${esc(it.label)}<em>${esc(it.why)}</em></li>`).join('')}</ul>`
    : '';
  return `<div class="redflag ${tone}"><div class="rf-head">红线判定（由代码按阈值表计算，非模型判断）</div><p class="rf-line">${headline}</p>${list}</div>`;
}

function hotHtml(card) {
  return card.hot
    .map(
      (h) => `<div class="hot ${h.state === 'missing' ? 'is-missing' : ''}">
  <div class="hot-label">${esc(h.label)}</div>
  <div class="hot-value">${h.state === 'filled' ? esc(h.value) : NA}</div>
</div>`,
    )
    .join('\n');
}

function sectionsHtml(card) {
  return card.sections
    .map(
      (s) => `<section>
  <h2 class="sec">${esc(s.title)}</h2>
  <div class="card"><div class="kv">${s.rows.map(rowHtml).join('')}</div></div>
</section>`,
    )
    .join('\n');
}

function gapsHtml(card) {
  if (!card.meta.gaps.length) {
    return `<p class="all-clear">✅ 本档必录字段已全部录入（${card.meta.integrity.filled}/${card.meta.integrity.total}）</p>`;
  }
  return `<p class="gaps-hint">以下 ${card.meta.gaps.length} 项为<b>未记录</b>，接诊医生如需可现场询问家属，或家属补充后重新生成（本卡没有替患者猜填）：</p>
<div class="chips">${card.meta.gaps.map((g) => `<span class="chip">${esc(g)}</span>`).join('')}</div>`;
}

function identityWarn(card) {
  if (card.identity.name_confirmed) return '';
  return `<div class="warn-band">⚠ 本次未完成身份终确认（没有确认时间，或上次确认已超过 ${CONFIRM_TTL_DAYS} 天）。使用前请本人/家属再次核对姓名是否为本人，避免把他人病史出示给医生。</div>`;
}

/**
 * 渲染成自包含 HTML。
 * @param {object} card buildCard 的产物
 * @param {string} template templates/handoff-card.html 的内容
 */
export function renderHtml(card, template) {
  const tierMeta = TIER_META[card.meta.tier] || TIER_META.T0;
  const map = {
    '{{VERSION}}': esc(card.meta.version),
    '{{TIER}}': esc(card.meta.tier),
    '{{TIER_LABEL}}': esc(tierMeta.label),
    '{{PATIENT_NAME}}': esc(card.identity.name),
    '{{SEX}}': esc(card.identity.sex_display),
    '{{AGE}}': esc(card.identity.age_display),
    // 血型缺失时整块徽标不出现：身份条上挂一个「血型 未记录」既占地方又没信息量，
    // 真正缺什么由下方「信息缺口」清单统一交代。
    '{{BLOOD_BADGE}}':
      card.identity.blood_type === MISSING ? '' : `<span class="badge">血型 ${esc(card.identity.blood_type)}</span>`,
    '{{REPORTER}}': esc(card.identity.reporter),
    '{{VERIFIED_AT}}': esc(fmtDateTime(card.identity.verified_at)),
    '{{GENERATED_AT}}': esc(fmtDateTime(card.meta.generated_at)),
    '{{IDENTITY_WARN}}': identityWarn(card),
    '{{REDFLAG}}': redflagHtml(card),
    '{{HOT}}': hotHtml(card),
    '{{SECTIONS}}': sectionsHtml(card),
    '{{GAPS}}': gapsHtml(card),
    '{{CALL_120}}': card.redline.call_120.map((x) => `<li>${esc(x)}</li>`).join(''),
    '{{TARGET_HOSPITAL}}':
      card.redline.target_hospital === MISSING
        ? `${NA}<div class="hint">急救优先就近前往有急诊科的医院；有卒中中心 / 胸痛中心的优先</div>`
        : esc(card.redline.target_hospital),
    '{{DISCLAIMER}}': esc(card.redline.disclaimer),
    '{{SCORE}}': String(card.meta.integrity.score_percent),
    '{{FILLED}}': String(card.meta.integrity.filled),
    '{{TOTAL}}': String(card.meta.integrity.total),
    '{{TITLE_ATTR}}': escAttr(card.identity.name),
  };

  let html = template;
  for (const [k, v] of Object.entries(map)) html = html.split(k).join(v);

  // 残留占位符必须让构建失败，而不是悄悄留一张带 {{}} 的卡
  const leftovers = html.match(/\{\{[A-Z_]+\}\}/g);
  if (leftovers) throw new Error(`模板有未替换的占位符：${[...new Set(leftovers)].join(', ')}`);
  return html;
}
