#!/usr/bin/env node
// 急诊沟通卡 · 生成分发二维码（中心挂品牌 logo）
//
//   node scripts/gen-qr.mjs
//
// 为什么用 H 级纠错：中心要盖 logo，盖住的部分靠纠错冗余"猜"回来。
// H 级可容忍约 30% 的面积损坏，我们只盖 7% 左右，留足余量。
//
// 产物提交进仓库（assets/qr-deploy.png）。用户扫的是这张图，不是本地生成的，
// 所以 check-qr.mjs 会**解码这张图**并与 deploy.config.json 的 url 逐字比对。

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { PNG } from 'pngjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CFG = JSON.parse(readFileSync(join(ROOT, 'deploy.config.json'), 'utf8'));

const { url, logo: logoPath, out, qr } = CFG;
if (!/^https:\/\//.test(url)) throw new Error(`deploy.config.json 的 url 必须是 https 链接：${url}`);

/* ── 1. 生成模块矩阵 ─────────────────────────────────────── */
const qrObj = QRCode.create(url, { errorCorrectionLevel: qr.ecc });
const size = qrObj.modules.size;
const modules = qrObj.modules.data; // Uint8Array，1 = 深色
const margin = qr.marginModules;
const scale = qr.moduleScale;
const total = (size + margin * 2) * scale;

/* ── 2. 画到 RGBA 画布 ───────────────────────────────────── */
const canvas = Buffer.alloc(total * total * 4, 255); // 白底
const dark = [0x1a, 0x24, 0x23, 255]; // 用墨色而不是纯黑：印在纸上也好看

function setPx(x, y, rgba) {
  if (x < 0 || y < 0 || x >= total || y >= total) return;
  const i = (y * total + x) * 4;
  canvas[i] = rgba[0];
  canvas[i + 1] = rgba[1];
  canvas[i + 2] = rgba[2];
  canvas[i + 3] = 255;
}

for (let row = 0; row < size; row++) {
  for (let col = 0; col < size; col++) {
    if (!modules[row * size + col]) continue;
    const x0 = (col + margin) * scale;
    const y0 = (row + margin) * scale;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) setPx(x0 + dx, y0 + dy, dark);
  }
}

/* ── 3. 中心 logo 区 ─────────────────────────────────────── */
const logo = PNG.sync.read(readFileSync(join(ROOT, logoPath)));
const boxSize = Math.round(total * qr.logoBoxRatio);
const logoSize = Math.round(total * qr.logoRatio);
const boxX = Math.round((total - boxSize) / 2);
const boxY = boxX;

// 白色圆角底板（把 logo 与码点隔开，避免"码点压在脸上"的观感）
const radius = Math.round(boxSize * 0.18);
const inRounded = (dx, dy) => {
  const rx = Math.min(dx, boxSize - 1 - dx);
  const ry = Math.min(dy, boxSize - 1 - dy);
  if (rx >= radius || ry >= radius) return true;
  const cx = radius - rx;
  const cy = radius - ry;
  return cx * cx + cy * cy <= radius * radius;
};
for (let dy = 0; dy < boxSize; dy++) {
  for (let dx = 0; dx < boxSize; dx++) {
    if (inRounded(dx, dy)) setPx(boxX + dx, boxY + dy, [255, 255, 255, 255]);
  }
}

// logo 按最近邻缩放 + alpha 合成到白底上
const ox = Math.round((total - logoSize) / 2);
const oy = ox;
for (let dy = 0; dy < logoSize; dy++) {
  for (let dx = 0; dx < logoSize; dx++) {
    const sx = Math.min(logo.width - 1, Math.floor((dx / logoSize) * logo.width));
    const sy = Math.min(logo.height - 1, Math.floor((dy / logoSize) * logo.height));
    const si = (sy * logo.width + sx) * 4;
    const a = logo.data[si + 3] / 255;
    if (a < 0.05) continue;
    const ti = ((oy + dy) * total + (ox + dx)) * 4;
    for (let c = 0; c < 3; c++) canvas[ti + c] = Math.round(logo.data[si + c] * a + 255 * (1 - a));
    canvas[ti + 3] = 255;
  }
}

/* ── 4. 写 PNG ──────────────────────────────────────────── */
const png = new PNG({ width: total, height: total });
canvas.copy(png.data);
const pngPath = join(ROOT, out.png);
mkdirSync(dirname(pngPath), { recursive: true });
writeFileSync(pngPath, PNG.sync.write(png));

/* ── 5. 写 SVG（矢量，用于印刷/放大）───────────────────── */
const logoSvg = readFileSync(join(ROOT, logoPath)).toString('base64');
const rects = [];
for (let row = 0; row < size; row++) {
  for (let col = 0; col < size; col++) {
    if (modules[row * size + col]) rects.push(`<rect x="${col + margin}" y="${row + margin}" width="1" height="1"/>`);
  }
}
const vb = size + margin * 2;
const boxVb = (boxSize / scale).toFixed(3);
const logoVb = (logoSize / scale).toFixed(3);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${total}" height="${total}" viewBox="0 0 ${vb} ${vb}" shape-rendering="crispEdges">
<title>${escapeXml(CFG.label)} · ${escapeXml(url)}</title>
<rect width="${vb}" height="${vb}" fill="#ffffff"/>
<g fill="#1a2423">${rects.join('')}</g>
<rect x="${((vb - Number(boxVb)) / 2).toFixed(3)}" y="${((vb - Number(boxVb)) / 2).toFixed(3)}" width="${boxVb}" height="${boxVb}" rx="${(Number(boxVb) * 0.18).toFixed(3)}" fill="#ffffff"/>
<image x="${((vb - Number(logoVb)) / 2).toFixed(3)}" y="${((vb - Number(logoVb)) / 2).toFixed(3)}" width="${logoVb}" height="${logoVb}" xlink:href="data:image/png;base64,${logoSvg}"/>
</svg>
`;
writeFileSync(join(ROOT, out.svg), svg, 'utf8');

console.log(`✅ 二维码已生成（${qr.ecc} 级纠错 · ${size}×${size} 模块 · ${total}px）`);
console.log(`   内容：${url}`);
console.log(`   → ${out.png}`);
console.log(`   → ${out.svg}`);

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
