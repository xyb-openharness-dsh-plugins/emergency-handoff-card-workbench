#!/usr/bin/env node
// 急诊沟通卡 · 生成 DEPLOY.md（给 AI 读的那份自包含说明）
//
//   node scripts/build-deploy.mjs           生成
//   node scripts/build-deploy.mjs --check   只校验，磁盘上的与重新生成的不一致就 exit 1
//
// 为什么用生成而不是手写：DEPLOY.md 里的字段表、红线表、阈值、JSON 契约、HTML 模板
// 全部来自代码（schema/tier-fields.mjs、engine/redflags.mjs、engine/render.mjs）。
// 手写的话，改一次引擎就要记得同步改文档 —— 而"记得"是最不可靠的机制。
// 生成 + --check 进 npm run check，漂移在提交前就被拦住。

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIELDS, fieldsForTier, TIER_META } from '../schema/tier-fields.mjs';
import { RULES, THRESHOLDS, LEVEL_META } from '../engine/redflags.mjs';
import { buildCard, VERSION, CALL_120_BASELINE } from '../engine/render.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');

const cfg = JSON.parse(readFileSync(join(ROOT, 'deploy.config.json'), 'utf8'));
const template = readFileSync(join(ROOT, 'templates', 'deploy.template.md'), 'utf8');
const cardTemplate = readFileSync(join(ROOT, 'templates', 'card-inline.html'), 'utf8');
const minimal = JSON.parse(readFileSync(join(ROOT, 'examples', 'minimal.profile.json'), 'utf8'));

/** 表格单元格里不能有竖线与换行，否则整张表会散架。 */
const cell = (s) =>
  String(s ?? '')
    .replace(/\|/g, '／')
    .replace(/\r?\n/g, ' ')
    .replace(/\*\*/g, '')
    .trim();

function fieldTable(tier) {
  const rows = fieldsForTier(tier).filter((f) => f.tier === tier || tier === 'T0');
  const head = '| # | 字段 | 怎么问（直接抄） | 答得含糊时追问 | 为什么急诊要知道 |\n|---|---|---|---|---|';
  const body = rows
    .map((f, i) => `| ${i + 1} | ${cell(f.label)} | ${cell(f.ask)} | ${cell(f.guide)} | ${cell(f.why)} |`)
    .join('\n');
  const meta = TIER_META[tier];
  const total = fieldsForTier(tier).length;
  // 「本档新增 N 项 · 累计 M 项」写清楚：只写"4 项"会让人以为 T1 一共只要 4 项
  return `**${tier} · ${meta.label}**（本档新增 ${rows.length} 项 · 累计 ${total} 项 · ${meta.minutes}）\n\n${head}\n${body}`;
}

function redflagTable() {
  const head = '| 级别 | 表现 | 手判依据（照这条判） | 规则 id |\n|---|---|---|---|';
  const order = { act: 0, watch: 1 };
  const rows = [...RULES]
    .sort((a, b) => order[a.level] - order[b.level])
    .map((r) => `| ${r.level === 'act' ? '**立即 120**' : '**关注**'} | ${cell(r.label)} | ${cell(r.match)} | \`${r.id}\` |`)
    .join('\n');
  return `${head}\n${rows}\n\n判定结果三档：\n\n` +
    Object.entries(LEVEL_META)
      .map(([k, v]) => `- \`${k}\` → **${v.label}**${v.short && v.short !== v.label ? `（${v.short}）` : ''}`)
      .join('\n');
}

function call120Numbered() {
  return CALL_120_BASELINE.map((x, i) => `${i + 1}. ${x}`).join('\n');
}

/**
 * 块级占位符的填法说明。
 * 只给模板不给填法，AI 会把 {{HOT}} 原样留在卡里，或者把空值处写成空白 ——
 * 这是评审 P0-1 抓到的真实断点（120 清单只写"见下方 HTML"，而 HTML 里是占位符）。
 */
const BLOCKS = [
  {
    token: '{{REDFLAG}}',
    how: '一个红框：小字「红线判定（由代码按阈值表计算，非模型判断）」+ 一句档位结论 + 命中的每一条（角标「立即」或「关注」+ 表现 + 依据）',
    empty: '**永不为空**。none 档也要输出，结论写「未见已知警戒项（这不等于安全）」',
  },
  {
    token: '{{HOT}}',
    how: '三个方块：过敏史 / 抗凝抗血小板 / 基础病，各写 `<div class="hot"><div class="hot-label">标签</div><div class="hot-value">值</div></div>`',
    empty: '**永不为空**；该档没有的项 `hot-value` 写「未记录」，并给外层 div 加 `is-missing`',
  },
  {
    token: '{{SECTIONS}}',
    how: '每个分区一段：`<section><h2 class="sec">分区名</h2><div class="card"><div class="kv">若干 .kv-row</div></div></section>`；每行是 `<div class="kv-row"><span class="k">字段名</span><span class="v">值</span></div>`',
    empty: '没有内容的分区**整块不输出**，不要留空分区标题',
  },
  {
    token: '{{GAPS}}',
    how: '一句「以下 N 项为未记录…」+ 一行 `<span class="chip">字段名</span>`',
    empty: '无缺口时输出 `<p class="all-clear">✅ 本档必录字段已全部录入（n/m）</p>`',
  },
  {
    token: '{{IDENTITY_WARN}}',
    how: '`<div class="warn-band">⚠ 本次未完成身份终确认…</div>`',
    empty: '身份已确认（`verified_at` 在 7 天内）时输出**空字符串**（连标签都不要留）',
  },
  {
    token: '{{BLOOD_BADGE}}',
    how: '`<span class="badge">血型 X</span>`',
    empty: '血型未记录时输出**空字符串**，不要写「血型 未记录」',
  },
  {
    token: '{{TARGET_HOSPITAL}}',
    how: '目标医院原文（含有没有卒中中心/胸痛中心）',
    empty: '未记录时输出 `<span class="na">未记录</span><div class="hint">急救优先就近前往有急诊科的医院；有卒中中心 / 胸痛中心的优先</div>`',
  },
];

function blockTable() {
  const head = '| 占位符 | 怎么填 | 没有内容时 |\n|---|---|---|';
  const rows = BLOCKS.map((b) => `| \`${b.token}\` | ${cell(b.how)} | ${cell(b.empty)} |`).join('\n');
  return `${head}\n${rows}`;
}

function thresholdTable() {
  const meaning = {
    SBP_CRISIS: '收缩压警戒线（高血压 3 级 / 高血压急症筛查起点）',
    DBP_CRISIS: '舒张压警戒线',
    TEMP_FEVER: '发热警戒线（单次测量）',
    HR_HIGH: '心动过速警戒线',
    HR_LOW: '心动过缓警戒线',
    SPO2_LOW: '低氧警戒线（低于此值算血氧低）',
    GLUCOSE_LOW: '低血糖定义线',
    GLUCOSE_HIGH: '酮症/高渗风险筛查线',
  };
  const unit = {
    SBP_CRISIS: 'mmHg', DBP_CRISIS: 'mmHg', TEMP_FEVER: '℃', HR_HIGH: '次/分',
    HR_LOW: '次/分', SPO2_LOW: '%', GLUCOSE_LOW: 'mmol/L', GLUCOSE_HIGH: 'mmol/L',
  };
  const head = '| 指标 | 警戒值 | 单位 | 含义 |\n|---|---|---|---|';
  const rows = Object.entries(THRESHOLDS)
    .map(([k, v]) => `| ${k} | ${v} | ${unit[k] ?? ''} | ${cell(meaning[k] ?? '')} |`)
    .join('\n');
  return `${head}\n${rows}`;
}

function scoreRule() {
  const counts = ['T0', 'T1', 'T2'].map((t) => `${t}=${fieldsForTier(t).length}`).join(' / ');
  // 这里刻意用数组拼行：字符串里要出现成对的反引号（markdown 行内代码），
  // 直接写模板字符串会被那三个反引号截断，报错位置还会指向后面几十行，很难查。
  const B = '\u0060';
  return [
    '### 完整性怎么算（照这个公式，不许估）',
    '',
    `${B}${B}${B}`,
    '得分 = 该档「已填字段数」 ÷ 该档「必录字段数」 × 100，四舍五入取整',
    `各档必录字段数：${counts}`,
    `${B}${B}${B}`,
    '',
    '**算「已填」的规则**（这三条最容易算错）：',
    '',
    `1. 写了「不知道 / 不清楚 / 未记录 / 未测」= **未填**。`,
    `2. 写了「没在吃」「明确没有过敏」= **已填**（明确否认是有效信息）。`,
    `3. 空数组、空对象 = **未填**（${B}{"vitals": {}}${B} 是结构不是数据）。`,
    '',
    '卡面要同时写清「百分比」和「已填/总数」，两个数一起给，才不会被误读成"已经完整"。',
  ].join('\n');
}

const cardSample = buildCard(minimal, { tier: 'T0', now: '2026-11-29T19:40:00+08:00', version: VERSION });
const cardJson = JSON.stringify(
  {
    meta: cardSample.meta,
    identity: cardSample.identity,
    redflag: cardSample.redflag,
    hot: cardSample.hot,
    sections: cardSample.sections.slice(0, 2),
    redline: { call_120: CALL_120_BASELINE, target_hospital: cardSample.redline.target_hospital, disclaimer: cardSample.redline.disclaimer },
  },
  null,
  2,
);

const map = {
  '{{VERSION}}': VERSION,
  '{{URL}}': cfg.url,
  '{{FIELD_TABLE_T0}}': fieldTable('T0'),
  '{{FIELD_TABLE_T1}}': fieldTable('T1'),
  '{{FIELD_TABLE_T2}}': fieldTable('T2'),
  '{{REDFLAG_TABLE}}': redflagTable(),
  '{{THRESHOLD_TABLE}}': thresholdTable(),
  '{{CALL_120_NUMBERED}}': call120Numbered(),
  '{{BLOCK_TABLE}}': blockTable(),
  '{{SCORE_RULE}}': scoreRule(),
  '{{CARD_JSON}}': cardJson,
  '{{CARD_HTML}}': cardTemplate.trim(),
};

// 注意顺序：卡片模板与块级填法表里都会出现 `{{...}}` 字面量（那是要教 AI 填的），
// 不能被当成"没替换干净"。所以先把它们换成哨兵，校验完再注回。
const narrative = { ...map };
delete narrative['{{CARD_HTML}}'];
delete narrative['{{BLOCK_TABLE}}'];

const SENTINEL_CARD = '\u0000CARD_HTML\u0000';
const SENTINEL_BLOCK = '\u0000BLOCK_TABLE\u0000';
let out = template.split('{{CARD_HTML}}').join(SENTINEL_CARD).split('{{BLOCK_TABLE}}').join(SENTINEL_BLOCK);
for (const [k, v] of Object.entries(narrative)) out = out.split(k).join(v);

const leftover = out.match(/\{\{[A-Z0-9_]+\}\}/g);
if (leftover) {
  console.error(`✗ 模板里还有未替换的标记：${[...new Set(leftover)].join(', ')}`);
  process.exit(1);
}

out = out.split(SENTINEL_CARD).join(map['{{CARD_HTML}}']).split(SENTINEL_BLOCK).join(map['{{BLOCK_TABLE}}']);

const target = join(ROOT, 'DEPLOY.md');
if (CHECK) {
  const current = readFileSync(target, 'utf8');
  if (current !== out) {
    console.error('✗ DEPLOY.md 与代码不一致（改了字段表/红线表/阈值后忘了重新生成）');
    console.error('  修法：npm run deploy:build，然后把 DEPLOY.md 一起提交');
    process.exit(1);
  }
  console.log(`✓ DEPLOY.md 与代码同源（${out.split('\n').length} 行 · ${FIELDS.length} 个字段 · ${RULES.length} 条红线规则）`);
} else {
  writeFileSync(target, out, 'utf8');
  console.log(`✅ 已生成 DEPLOY.md（${out.split('\n').length} 行）`);
  console.log(`   字段表 ${FIELDS.length} 项 · 红线规则 ${RULES.length} 条 · 阈值 ${Object.keys(THRESHOLDS).length} 个`);
}
