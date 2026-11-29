#!/usr/bin/env node
// 急诊沟通卡 · 路径 A 自包含闸
//
//   node scripts/check-selfcontained.mjs
//
// 背景（评审 P0-1/P0-2）：DEPLOY.md 是"给只能读文本、不能执行代码的 AI"看的唯一说明书。
// 它一旦出现「见模板」「见脚本」这类跨文件指路，路径 A 就在那一处断掉——
// 而断掉的表现不是报错，是 AI 默默跳过那一段，卡上留一个空块。
//
// 三条判据：
//   ① 不许指路到别的文件（DEPLOY.md 必须自带全部内容）
//   ② 8 条 120 原文必须逐条出现（不是"共 8 条，见下方"）
//   ③ 每个块级占位符都必须有「怎么填 / 没有内容时」的说明

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CALL_120_BASELINE } from '../engine/render.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEPLOY = readFileSync(join(ROOT, 'DEPLOY.md'), 'utf8');
const errs = [];

/* ① 跨文件指路 */
const CROSS_REFS = [
  [/见\s*`?(?:templates|engine|scripts|schema)\//, '指路到仓库内其他目录'],
  [/参考\s*`?(?:templates|engine|scripts|schema)\//, '指路到仓库内其他目录'],
  [/详见\s*`?(?:docs|tasks)\//, '指路到仓库内其他目录'],
  [/见\s*(?:README|AGENTS|SKILL)\.md/, '指路到其他根文档'],
];
for (const [re, why] of CROSS_REFS) {
  const m = DEPLOY.match(re);
  if (m) errs.push(`DEPLOY.md 出现跨文件指路「${m[0]}」（${why}）—— 读到这一句的 AI 会断在这里`);
}

/* ② 120 原文 */
const missing = CALL_120_BASELINE.filter((item) => !DEPLOY.includes(item));
if (missing.length) errs.push(`DEPLOY.md 缺 ${missing.length} 条 120 原文：${missing.join(' / ')}`);
if (/共\s*\d+\s*条[，,]\s*见/.test(DEPLOY)) errs.push('DEPLOY.md 用「共 N 条，见…」代替了 120 原文');

/* ③ 块级占位符的填法 */
const BLOCK_TOKENS = ['{{REDFLAG}}', '{{HOT}}', '{{SECTIONS}}', '{{GAPS}}', '{{IDENTITY_WARN}}', '{{BLOOD_BADGE}}', '{{TARGET_HOSPITAL}}'];
for (const token of BLOCK_TOKENS) {
  const rows = DEPLOY.split('\n').filter((l) => l.startsWith('| `' + token + '`'));
  if (!rows.length) {
    errs.push(`DEPLOY.md 没有给 ${token} 的填法说明（AI 会把占位符原样留在卡里）`);
    continue;
  }
  if (rows[0].split('|').length < 5) errs.push(`${token} 的说明不完整：需要「怎么填」与「没有内容时」两列`);
}

if (errs.length) {
  console.error('✗ 路径 A 自包含闸失败：');
  for (const e of errs) console.error('  - ' + e);
  process.exit(1);
}

console.log(`✓ 路径 A 自包含闸通过：0 处跨文件指路 · 120 清单 ${CALL_120_BASELINE.length} 条齐全 · ${BLOCK_TOKENS.length} 个块级占位符都有填法`);
