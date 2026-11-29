#!/usr/bin/env node
// 急诊沟通卡 · 二维码回读闸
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

/* ④ 改名残留：旧品牌/旧路径出现在"活文件"里，就是一处死链或一个错名字。
      CHANGELOG 与 tasks/ 下的历史记录**允许**保留旧名（那是事实记录），故按白名单排除。

      ⚠️ 这里踩过一次坑：曾经把 `emergency-handoff-card` 当旧 token，而它正是现名
      `emergency-handoff-card-workbench` 的**前缀**，结果每个活文件都命中、闸门永远红。
      所以下面加了一条「旧 token 不能是现名的子串」的自检 —— 改这张表时它会拦住同类错误。 */
const CURRENT_SLUG = 'emergency-handoff-card-workbench';
const OLD_TOKENS = [
  ['小急宝', '旧品牌名（v0.1）'],
  ['小胰宝', '旧品牌名（v0.2）'],
  ['xiaoyibao', '旧仓库路径（v0.2）'],
];
for (const [token, label] of OLD_TOKENS) {
  if (CURRENT_SLUG.includes(token) || currentBrand().includes(token)) {
    errors.push(`检查器自身的旧名表有误：「${token}」（${label}）是现名的子串，会让本闸门永远红`);
  }
}
function currentBrand() {
  try {
    return readFileSync(join(ROOT, 'README.md'), 'utf8').match(/^#\s*(.+)$/m)?.[1] ?? '';
  } catch {
    return '';
  }
}
const LIVE_FILES = [
  'README.md',
  'SKILL.md',
  'AGENTS.md',
  'DEPLOY.md',
  'package.json',
  'deploy.config.json',
  'templates/handoff-card.html',
  'templates/card-inline.html',
  'templates/deploy.template.md',
  'schema/tier-fields.mjs',
];
for (const file of LIVE_FILES) {
  let body;
  try {
    body = readFileSync(join(ROOT, file), 'utf8');
  } catch {
    continue;
  }
  for (const [token, label] of OLD_TOKENS) {
    if (body.includes(token)) errors.push(`${file} 残留${label}「${token}」—— 改名不彻底会造成死链或错名`);
  }
}

/* ⑤ 也不许出现指向另一个仓库的「急诊沟通卡」地址（换域名/换仓时最容易漏） */
const otherRepo = new RegExp(
  `https:\\/\\/github\\.com\\/(?!xyb-openharness-dsh-plugins\\/${CURRENT_SLUG}\\b)[A-Za-z0-9_.-]+\\/${CURRENT_SLUG}[A-Za-z0-9_.-]*`,
  'g',
);
for (const file of LIVE_FILES) {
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
