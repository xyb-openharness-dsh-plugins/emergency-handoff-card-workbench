#!/usr/bin/env node
// 小急宝 · IO 与版本同源闸
//
//   node scripts/check-io.mjs
//
// 管四件测试管不到、但真实会出错的事：
//   ① 两个模板（完整版 / 给 AI 抄的紧凑版）的占位符集合必须一致
//      —— 少一个，AI 照着紧凑版写出来的卡就会缺块
//   ② 模板里不许出现渲染器认识的之外的占位符（写错一个字就静默成空白）
//   ③ VERSION 四处同源（VERSION 文件 / package.json / engine/render.mjs / AGENTS.md）
//   ④ DEPLOY.md 与代码同源（转调 build-deploy --check）

import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const errs = [];

const placeholders = (text) => new Set((text.match(/\{\{[A-Z0-9_]+\}\}/g) || []));

/* ① 两个模板的占位符集合 */
const full = readFileSync(join(ROOT, 'templates', 'handoff-card.html'), 'utf8');
const compact = readFileSync(join(ROOT, 'templates', 'card-inline.html'), 'utf8');
const pH = placeholders(full);
const pC = placeholders(compact);
const onlyFull = [...pH].filter((x) => !pC.has(x));
if (onlyFull.length) errs.push(`紧凑模板缺占位符（AI 照它写会缺块）：${onlyFull.join(', ')}`);
// 紧凑版可以有更少的占位符？（不允许：两边必须等价，否则两种产物不一致）
const onlyCompact = [...pC].filter((x) => !pH.has(x));
if (onlyCompact.length) errs.push(`完整模板缺占位符（两版不一致）：${onlyCompact.join(', ')}`);

/* ② 占位符必须都是渲染器认识的 */
const renderSrc = readFileSync(join(ROOT, 'engine', 'render.mjs'), 'utf8');
const known = new Set((renderSrc.match(/'(\{\{[A-Z0-9_]+\}\})'\s*:/g) || []).map((s) => s.match(/\{\{[A-Z0-9_]+\}\}/)[0]));
const unknown = [...pH].filter((x) => !known.has(x));
if (unknown.length) errs.push(`模板里有渲染器不认识的占位符（会静默变空白）：${unknown.join(', ')}`);

/* ③ VERSION 四处同源 */
const versionFile = readFileSync(join(ROOT, 'VERSION'), 'utf8').trim();
const pkgVersion = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const renderVersion = (renderSrc.match(/export const VERSION = '([^']+)'/) || [])[1];
const agentsVersion = (readFileSync(join(ROOT, 'AGENTS.md'), 'utf8').match(/\*\*版本\*\*：([\d.]+)/) || [])[1];
const four = [
  ['VERSION', versionFile],
  ['package.json', pkgVersion],
  ['engine/render.mjs', renderVersion],
  ['AGENTS.md', agentsVersion],
];
const uniq = new Set(four.map(([, v]) => v));
if (uniq.size !== 1) errs.push(`版本四处不同源：${four.map(([k, v]) => `${k}=${v}`).join(' · ')}`);

/* ④ DEPLOY.md 与代码同源 */
if (!existsSync(join(ROOT, 'DEPLOY.md'))) {
  errs.push('DEPLOY.md 不存在：AI 拿到的链接就没有可读的说明书');
} else {
  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'build-deploy.mjs'), '--check'], { cwd: ROOT, stdio: 'pipe' });
  } catch (err) {
    const msg = String(err.stdout || '') + String(err.stderr || '');
    errs.push('DEPLOY.md 与代码不同源 —— 跑 npm run deploy:build 后重新提交\n      ' + msg.trim().split('\n').pop());
  }
}

if (errs.length) {
  console.error('✗ IO 同源闸失败：');
  for (const e of errs) console.error('  - ' + e);
  process.exit(1);
}

console.log(`✓ IO 同源闸通过：模板占位符 ${pH.size} 个两版一致 · VERSION ${versionFile} 四处同源 · DEPLOY.md 与代码同步`);
