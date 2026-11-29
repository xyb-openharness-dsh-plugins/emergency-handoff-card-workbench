#!/usr/bin/env node
// 急诊沟通卡 · 卡片截图（README 用）
//
//   node scripts/shoot.mjs
//
// 用本机 Chrome 的 headless 模式截图，不引入 playwright：
// 这个仓库的卖点是"拿到就能用"，不该为了生成一张 README 图让使用者装浏览器驱动。
// 浏览器查找与裁白边在 scripts/lib/shot.mjs（分享图也用它）。

import { writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome, shoot } from './lib/shot.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

if (!findChrome()) {
  console.error('✗ 没找到 Chrome/Edge。设 CHROME_PATH 环境变量指向浏览器可执行文件，或跳过本步骤（截图不是构建必需）。');
  process.exit(2);
}

const SHOTS = [
  { profile: 'standard', name: 'card-standard', width: 1040, height: 2400, label: 'T1 标准卡（红线 act）' },
  { profile: 'minimal', name: 'card-minimal', width: 1040, height: 1800, label: 'T0 一分钟卡' },
  { profile: 'full', name: 'card-full', width: 1040, height: 2800, label: 'T2 完整卡' },
];

const outDir = join(ROOT, 'docs', 'screenshots');
mkdirSync(outDir, { recursive: true });
const tmp = join(ROOT, 'out', 'shots');
mkdirSync(tmp, { recursive: true });

for (const shot of SHOTS) {
  const cardHtml = join(ROOT, 'out', 'demo', `${shot.profile}.profile.card.html`);
  if (!existsSync(cardHtml)) {
    console.error(`✗ 缺少 ${cardHtml}，先跑 npm run demo:all`);
    process.exit(1);
  }
  const raw = join(tmp, `${shot.name}.png`);
  const trimmed = shoot(`file:///${cardHtml.replace(/\\/g, '/')}`, {
    width: shot.width,
    height: shot.height,
    scale: 1.5,
    tmpFile: raw,
  });
  writeFileSync(join(outDir, `${shot.name}.png`), trimmed);
  console.log(`✅ ${shot.label} → docs/screenshots/${shot.name}.png (${trimmed.length} bytes)`);
  rmSync(raw, { force: true });
}
