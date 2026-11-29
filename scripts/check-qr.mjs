#!/usr/bin/env node
// 小急宝 · 二维码回读闸
//
//   node scripts/check-qr.mjs
//
// 这条闸存在的理由很具体：患者扫不出码，这个项目就一条价值都不剩。
// 而"我生成了二维码"和"这张图能扫出正确链接"是两件事——
// 中心盖了 logo 之后到底还能不能解码，只有真的解码一次才知道。
//
// 四件事一起验：
//   ① 用 jsQR 真实解码 assets/qr-deploy.png，结果必须 === deploy.config.json.url
//   ② README.md 里声明的链接与二维码内容逐字一致（否则扫码和白纸黑字是两回事）
//   ③ package.json 的 homepage / repository 指向同一个仓库
//   ④ 源代码树里不存在三个 url 各自的"手写版本"

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(ROOT, 'deploy.config.json'), 'utf8'));
const url = cfg.url;
const errors = [];

/* ① 真解码 */
const pngPath = join(ROOT, cfg.out.png);
let decoded = null;
try {
  const png = PNG.sync.read(readFileSync(pngPath));
  const res = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, { inversionAttempts: 'dontInvert' });
  decoded = res?.data ?? null;
} catch (err) {
  errors.push(`读不出二维码图 ${cfg.out.png}：${err.message}`);
}

if (!decoded) {
  errors.push('二维码解码失败（可能中心 logo 盖太多，或图被裁过）—— 扫码出来的必须是链接');
} else if (decoded !== url) {
  errors.push(`二维码内容与 deploy.config.json 不一致：\n    二维码 → ${decoded}\n    配置   → ${url}\n    修法：npm run qr 重新生成`);
}

/* ② README */
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
if (!readme.includes(url)) errors.push(`README.md 里没有出现声明链接 ${url}（扫码后指向的地址必须能白纸黑字对上）`);

/* ③ package.json */
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const repoUrl = pkg.repository?.url || '';
const homeUrl = pkg.homepage || '';
if (!homeUrl.includes(url.replace(/^https:\/\//, ''))) errors.push(`package.json homepage 与分发地址不一致：${homeUrl}`);
if (!repoUrl.includes(url.replace(/^https:\/\//, ''))) errors.push(`package.json repository 与分发地址不一致：${repoUrl}`);

/* ④ 不许在别处硬编码另一个仓库地址（换仓库时最容易漏的地方） */
const otherRepo = /https:\/\/github\.com\/(?!xyb-openharness-dsh-plugins\/emergency-handoff-card)[A-Za-z0-9_.-]+\/emergency[A-Za-z0-9_.-]*/g;
for (const file of ['README.md', 'SKILL.md', 'AGENTS.md', 'DEPLOY.md']) {
  let body;
  try {
    body = readFileSync(join(ROOT, file), 'utf8');
  } catch {
    continue;
  }
  const hit = body.match(otherRepo);
  if (hit) errors.push(`${file} 里出现了另一个仓库地址：${[...new Set(hit)].join(', ')}`);
}

if (errors.length) {
  console.error('✗ 二维码闸失败：');
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

console.log(`✓ 二维码闸通过：解码得到 ${decoded}`);
console.log(`  与 README / package.json 三处一致（deploy.config.json 是唯一事实源）`);
