#!/usr/bin/env node
// 急诊沟通卡 · 卡片截图（README 用）
//
//   node scripts/shoot.mjs
//
// 用本机 Chrome 的 headless 模式截图，不引入 playwright：
// 这个仓库的卖点是"拿到就能用"，不该为了生成一张 README 图让使用者装浏览器驱动。
// 截完自动裁掉底部空白——Chrome 的 --screenshot 只能固定视口高度，会留一大片白。

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

const chrome = CANDIDATES.find((p) => existsSync(p));
if (!chrome) {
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
  execFileSync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1.5',
      '--default-background-color=00000000',
      `--window-size=${shot.width},${shot.height}`,
      `--screenshot=${raw}`,
      `file:///${cardHtml.replace(/\\/g, '/')}`,
    ],
    { stdio: 'ignore', timeout: 60_000 },
  );
  const trimmed = trimBottom(raw);
  writeFileSync(join(outDir, `${shot.name}.png`), trimmed);
  console.log(`✅ ${shot.label} → docs/screenshots/${shot.name}.png (${trimmed.length} bytes)`);
  rmSync(raw, { force: true });
}

/** 裁掉底部与页面背景同色的空白行。 */
function trimBottom(file) {
  const png = PNG.sync.read(readFileSync(file));
  const { width, height, data } = png;
  const bg = [data[0], data[1], data[2]];
  const same = (y) => {
    for (let x = 0; x < width; x += 3) {
      const i = (y * width + x) * 4;
      if (Math.abs(data[i] - bg[0]) > 2 || Math.abs(data[i + 1] - bg[1]) > 2 || Math.abs(data[i + 2] - bg[2]) > 2) return false;
    }
    return true;
  };
  let last = height - 1;
  while (last > 0 && same(last)) last--;
  const cut = Math.min(height, last + 24); // 留一点下边距
  const out = new PNG({ width, height: cut });
  data.copy(out.data, 0, 0, width * cut * 4);
  return PNG.sync.write(out);
}
