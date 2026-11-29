#!/usr/bin/env node
// 急诊沟通卡 · 生成「分享图」
//
//   npm run share
//
// 为什么需要这张图（真机教训）：
//   二维码里装下了整段提示词，但 81×81 的密度对视觉模型不友好——豆包很可能
//   干脆读不出码。而**读一张图上的中文大字**，对所有视觉模型都比解二维码稳得多。
//   所以再出一张分享图：提示词原样印成大字，下面配一个**低密度**二维码（只放链接）。
//   用户把这张图发给 AI：能读字就读字，能扫就扫码，两条路都通。
//
// 产物：assets/share-card.png（README 首屏用）、out/share-card.html（源）

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { shoot } from './lib/shot.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(ROOT, 'deploy.config.json'), 'utf8'));
const PROMPT = readFileSync(join(ROOT, 'prompts', 'start.txt'), 'utf8').trim();
const link = cfg.links?.qr ?? cfg.url;

/* 低密度链接码：只装链接，37×37 级别，几乎不会被读错 */
const qrPng = await QRCode.toBuffer(link, {
  type: 'png',
  errorCorrectionLevel: 'M',
  margin: 3,
  scale: 12,
  color: { dark: '#1a2423ff', light: '#ffffffff' },
});
const qrDataUrl = `data:image/png;base64,${qrPng.toString('base64')}`;

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const [promptLine, linkLine] = (() => {
  const lines = PROMPT.split('\n');
  if (lines.length >= 2 && lines.at(-1).startsWith('http')) return [lines.slice(0, -1).join(' '), lines.at(-1)];
  return [PROMPT, ''];
})();

const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8">
<title>急诊沟通卡 · 分享图</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{background:#f4f7f6;color:#202d2c;font:20px/1.75 "PingFang SC","Microsoft YaHei",system-ui,sans-serif;padding:40px}
  .card{max-width:820px;margin:0 auto;background:#fff;border:1px solid #d7e2df;border-radius:16px;padding:36px 38px}
  h1{font-size:34px;font-weight:800;letter-spacing:.02em}
  .sub{color:#526664;font-size:17px;margin-top:6px}
  .lead{margin-top:22px;font-size:19px;font-weight:700;color:#1f5f5b}
  .prompt{margin-top:12px;background:#f7faf9;border:1px solid #d7e2df;border-left:5px solid #1f5f5b;border-radius:10px;padding:20px 22px;font-size:21px;line-height:1.95;font-weight:600}
  .link{margin-top:14px;font-size:13.5px;color:#526664;word-break:break-all;line-height:1.6}
  .qrbox{margin-top:24px;display:flex;gap:22px;align-items:center;border-top:1px dashed #d7e2df;padding-top:22px}
  .qrbox img{width:180px;height:180px;border:1px solid #d7e2df;border-radius:10px;background:#fff;padding:6px}
  .qrtext{font-size:15.5px;line-height:1.85;color:#526664}
  .qrtext b{color:#202d2c}
  .foot{margin-top:18px;font-size:13px;color:#6b7c7a}
</style></head>
<body><div class="card">
  <h1>急诊沟通卡</h1>
  <div class="sub">把这张图直接发给豆包 / 元宝 / 任何 AI，它会按上面的规矩开始问你</div>

  <div class="lead">↓ 图里的字就是给它的指令（不用你再解释）</div>
  <div class="prompt">${esc(promptLine)}</div>
  ${linkLine ? `<div class="link">${esc(linkLine)}</div>` : ''}

  <div class="qrbox">
    <img src="${qrDataUrl}" alt="扫码">
    <div class="qrtext">
      <b>扫不出码没关系。</b>这张图上的字，AI 直接读得懂。<br>
      它要是问"你想让我做什么"，回它一句：<b>按上面那段的第一条做，先问第一个问题。</b><br>
      它要是直接甩一张空卡，回它：<b>你还没问我任何问题，现在开始问第一个。</b>
    </div>
  </div>

  <div class="foot">不是医疗器械，不诊断、不分级、不建议用药。出现意识改变、胸痛不缓解、呕血黑便、抽搐等情况，先拨 120。</div>
</div></body></html>`;

mkdirSync(join(ROOT, 'out'), { recursive: true });
const htmlPath = join(ROOT, 'out', 'share-card.html');
writeFileSync(htmlPath, html, 'utf8');

const tmpFile = join(ROOT, 'out', 'share-card.raw.png');
const png = shoot(`file:///${htmlPath.replace(/\\/g, '/')}`, { width: 940, height: 1500, scale: 2, tmpFile });
writeFileSync(join(ROOT, 'assets', 'share-card.png'), png);
rmSync(tmpFile, { force: true });

console.log(`✅ 分享图 → assets/share-card.png（${png.length} bytes）`);
console.log('   图上印的是 prompts/start.txt 原文；二维码是低密度链接码（只放链接）');
