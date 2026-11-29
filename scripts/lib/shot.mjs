// 截图小工具：找浏览器 + 截 + 裁白边。
// 抽出来是因为 shoot.mjs（卡片截图）和 build-share.mjs（分享图）都要用同一套，
// 各写一份迟早两边不一致（比如一处改了 scale，另一处没改）。
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';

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

export function findChrome() {
  return CANDIDATES.find((p) => existsSync(p)) ?? null;
}

/** 用 headless 浏览器截一张整页图，返回 PNG Buffer（已裁掉底部空白）。 */
export function shoot(url, { width = 1040, height = 2000, scale = 2, tmpFile } = {}) {
  const chrome = findChrome();
  if (!chrome) throw new Error('没找到 Chrome/Edge：设 CHROME_PATH，或跳过（截图不是构建必需）');
  execFileSync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      `--force-device-scale-factor=${scale}`,
      '--default-background-color=00000000',
      `--window-size=${width},${height}`,
      `--screenshot=${tmpFile}`,
      url,
    ],
    { stdio: 'ignore', timeout: 60_000 },
  );
  return trimBottom(readFileSync(tmpFile));
}

/** 裁掉底部与左上角同色的空白行。 */
export function trimBottom(fileOrBuffer) {
  const png = PNG.sync.read(Buffer.isBuffer(fileOrBuffer) ? fileOrBuffer : readFileSync(fileOrBuffer));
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
  const cut = Math.min(height, last + 24);
  const out = new PNG({ width, height: cut });
  data.copy(out.data, 0, 0, width * cut * 4);
  return PNG.sync.write(out);
}
