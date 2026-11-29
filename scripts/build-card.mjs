#!/usr/bin/env node
// 急诊沟通卡 · 出卡（确定性路径 B）
//
//   node scripts/build-card.mjs <profile.json> [--tier T0|T1|T2] [--out-dir out] [--quiet]
//
// 它做四件事，顺序不能换：
//   ① 按 schema/profile.schema.json 校验输入 —— 结构不对就别往下走，否则卡片会缺块
//   ② 算完整性（引擎算，不是模型算）
//   ③ 判红线（阈值表算，不是模型算）
//   ④ 渲染 HTML + 写 JSON，并按 card.schema.json 校验输出 —— 输出也不许走形
//
// 有缺口不报错（exit 0）：T0 档本来就允许信息不全，缺口清单本身就是产品的一部分。
// 只有「输入非法 / 模板缺占位符 / 输出不合契约」才 exit 1。

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCard, renderHtml, VERSION } from '../engine/render.mjs';
import { validate } from '../engine/validate.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const argv = process.argv.slice(2);
const positional = argv.filter((a) => !a.startsWith('--'));
const flag = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : dflt;
};

const profilePath = positional[0];
if (!profilePath) {
  console.error('用法：node scripts/build-card.mjs <profile.json> [--tier T0|T1|T2] [--out-dir out]');
  process.exit(2);
}

const abs = resolve(ROOT, profilePath);
let profile;
try {
  profile = JSON.parse(readFileSync(abs, 'utf8'));
} catch (err) {
  console.error(`✗ 读不到或不是合法 JSON：${abs}\n  ${err.message}`);
  process.exit(1);
}

const profileSchema = JSON.parse(readFileSync(join(ROOT, 'schema', 'profile.schema.json'), 'utf8'));
const cardSchema = JSON.parse(readFileSync(join(ROOT, 'schema', 'card.schema.json'), 'utf8'));

const inCheck = validate(profile, profileSchema);
if (!inCheck.valid) {
  console.error('✗ 输入不符合 schema/profile.schema.json：');
  for (const e of inCheck.errors) console.error('  - ' + e);
  process.exit(1);
}

const card = buildCard(profile, { tier: flag('tier', profile.meta?.tier || 'T0'), version: VERSION });

const outCheck = validate(card, cardSchema);
if (!outCheck.valid) {
  console.error('✗ 输出不符合 schema/card.schema.json（这是我们自己的 bug，请提 issue）：');
  for (const e of outCheck.errors) console.error('  - ' + e);
  process.exit(1);
}

const template = readFileSync(join(ROOT, 'templates', 'handoff-card.html'), 'utf8');
let html;
try {
  html = renderHtml(card, template);
} catch (err) {
  console.error('✗ 渲染失败：' + err.message);
  process.exit(1);
}

const outDir = resolve(ROOT, flag('out-dir', 'out'));
mkdirSync(outDir, { recursive: true });
const base = basename(profilePath).replace(/\.json$/i, '');
const htmlPath = join(outDir, `${base}.card.html`);
const jsonPath = join(outDir, `${base}.card.json`);
writeFileSync(htmlPath, html, 'utf8');
writeFileSync(jsonPath, JSON.stringify(card, null, 2) + '\n', 'utf8');

if (!argv.includes('--quiet')) {
  const { integrity, gaps, tier } = card.meta;
  const lv = card.redflag.level;
  const lvText = { act: '立即拨打 120', watch: '尽快就医 / 复测', none: '未见已知警戒项' }[lv];
  console.log(`✅ ${card.identity.name} · ${tier} · ${card.meta.version}`);
  console.log(`   完整性 ${integrity.score_percent}%（${integrity.filled}/${integrity.total}）${gaps.length ? ` · 缺口 ${gaps.length} 项：${gaps.join('、')}` : ' · 无缺口'}`);
  console.log(`   红线判定 ${lv} → ${lvText}${card.redflag.items.length ? `（${card.redflag.items.length} 条命中）` : ''}`);
  console.log(`   → ${htmlPath.replace(ROOT + '\\', '').replace(ROOT + '/', '')}`);
  console.log(`   → ${jsonPath.replace(ROOT + '\\', '').replace(ROOT + '/', '')}`);
}
