#!/usr/bin/env node
// 小急宝 · 生成 DEPLOY.md（给 AI 读的那份自包含说明）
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
import { buildCard, VERSION } from '../engine/render.mjs';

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
  return `**${tier} · ${meta.label}**（${rows.length} 项 · ${meta.minutes}）\n\n${head}\n${body}`;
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
    redline: { call_120: ['…（共 8 条，见下方 HTML）'], target_hospital: cardSample.redline.target_hospital, disclaimer: cardSample.redline.disclaimer },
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
  '{{SCORE_RULE}}': scoreRule(),
  '{{CARD_JSON}}': cardJson,
  '{{CARD_HTML}}': cardTemplate.trim(),
};

// 注意顺序：卡片模板里的 {{...}} 是**留给 AI 填的**，不能被当成"没替换干净"。
// 所以先把叙述部分的标记全部替换掉并校验，最后一步才注入卡片模板。
const narrative = { ...map };
delete narrative['{{CARD_HTML}}'];

const SENTINEL = '\u0000CARD_HTML\u0000';
let out = template.split('{{CARD_HTML}}').join(SENTINEL);
for (const [k, v] of Object.entries(narrative)) out = out.split(k).join(v);

const leftover = out.match(/\{\{[A-Z0-9_]+\}\}/g);
if (leftover) {
  console.error(`✗ 模板里还有未替换的标记：${[...new Set(leftover)].join(', ')}`);
  process.exit(1);
}

out = out.split(SENTINEL).join(map['{{CARD_HTML}}']);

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
