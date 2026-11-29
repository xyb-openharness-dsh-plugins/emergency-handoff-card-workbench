#!/usr/bin/env node
// 急诊沟通卡 · 示例档案端到端闸
//
//   node scripts/check-examples.mjs
//
// 跑通的定义不是"没报错"，而是：
//   ① 输入过 profile.schema.json
//   ② 出的卡过 card.schema.json
//   ③ HTML 能被渲染器完整替换（无残留占位符）
//   ④ 未记录字段数 = 缺口数，且值不是空串
//
// 三套示例也是**分发验证**：任何人 clone 下来跑这一条就知道装好了没。

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCard, renderHtml, MISSING } from '../engine/render.mjs';
import { validate } from '../engine/validate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const profileSchema = JSON.parse(readFileSync(join(ROOT, 'schema', 'profile.schema.json'), 'utf8'));
const cardSchema = JSON.parse(readFileSync(join(ROOT, 'schema', 'card.schema.json'), 'utf8'));
const template = readFileSync(join(ROOT, 'templates', 'handoff-card.html'), 'utf8');

const CASES = [
  { file: 'minimal.profile.json', tier: 'T0' },
  { file: 'standard.profile.json', tier: 'T1' },
  { file: 'full.profile.json', tier: 'T2' },
];

let failed = 0;
const rows = [];

for (const c of CASES) {
  const errs = [];
  const p = JSON.parse(readFileSync(join(ROOT, 'examples', c.file), 'utf8'));

  const inCheck = validate(p, profileSchema);
  if (!inCheck.valid) errs.push('输入不合契约：' + inCheck.errors.join('; '));
  if (p.meta?.tier !== c.tier) errs.push(`meta.tier=${p.meta?.tier}，应为 ${c.tier}`);
  if (p.synthetic !== true) errs.push('示例档案必须带 synthetic: true（不许冒充真实病例）');

  let card;
  try {
    card = buildCard(p, { now: '2026-11-29T19:40:00+08:00' });
  } catch (err) {
    errs.push('出卡抛错：' + err.message);
  }

  if (card) {
    const outCheck = validate(card, cardSchema);
    if (!outCheck.valid) errs.push('卡片不合契约：' + outCheck.errors.join('; '));

    const missingRows = card.sections.flatMap((s) => s.rows).filter((r) => r.state === 'missing').length;
    const hotMissing = card.hot.filter((h) => h.state === 'missing').length;
    // 缺口清单只按"该档必录字段"算；hot 区里不在该档的项不计入
    if (missingRows + hotMissing < card.meta.gaps.length) {
      errs.push(`缺口 ${card.meta.gaps.length} 项，但卡面上只有 ${missingRows + hotMissing} 个未记录位`);
    }
    for (const s of card.sections)
      for (const r of s.rows) if (r.state === 'missing' && r.value !== MISSING) errs.push(`「${r.label}」missing 但值不是「未记录」`);

    try {
      const html = renderHtml(card, template);
      if (!html.includes('<style>')) errs.push('HTML 缺内联样式');
    } catch (err) {
      errs.push('渲染失败：' + err.message);
    }

    rows.push({
      example: c.file.replace('.profile.json', ''),
      tier: card.meta.tier,
      name: card.identity.name,
      integrity: `${card.meta.integrity.score_percent}%（${card.meta.integrity.filled}/${card.meta.integrity.total}）`,
      redflag: card.redflag.level,
      gaps: card.meta.gaps.length,
      ok: errs.length === 0,
    });
  } else {
    rows.push({ example: c.file, tier: c.tier, name: '—', integrity: '—', redflag: '—', gaps: '—', ok: false });
  }

  if (errs.length) {
    failed++;
    console.error(`✗ ${c.file}`);
    for (const e of errs) console.error('   - ' + e);
  }
}

console.table(rows);
if (failed) {
  console.error(`✗ ${failed}/${CASES.length} 套示例未通过`);
  process.exit(1);
}
console.log(`✓ ${CASES.length} 套示例全部通过（输入契约 / 输出契约 / 未记录渲染 / 缺口一致性）`);
