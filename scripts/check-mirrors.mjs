#!/usr/bin/env node
// 急诊沟通卡 · 镜像存活检查（联网，不挂在默认 check 链上）
//
//   npm run check:mirrors
//
// 为什么单列：默认的 `npm run check` 必须离线可跑（别人 clone 下来没网也能验）。
// 但"国内能不能打开"只能联网验，所以做成可选步骤，并在结果里给每条链路的实测耗时。
//
// 判据不是"返回 200"就够了，还要**内容对**：代理站返回一个 200 的错误页很常见。

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(ROOT, 'deploy.config.json'), 'utf8'));
const NEEDLE = '急诊沟通卡'; // 只要响应里出现这个词，就说明拿到的确实是我们的文件
const LOCAL = readFileSync(join(ROOT, 'DEPLOY.md'), 'utf8').replace(/\r\n/g, '\n').trim();

const targets = [
  { label: '原仓库（GitHub，国内多半打不开）', url: cfg.links.canonical },
  ...cfg.links.mirrors,
];

let bad = 0;
let stale = 0;
for (const t of targets) {
  const started = Date.now();
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    const res = await fetch(t.url, { signal: ctrl.signal, redirect: 'follow' });
    clearTimeout(timer);
    const body = await res.text();
    const ms = Date.now() - started;
    const ok = res.ok && body.includes(NEEDLE);
    if (!ok) bad++;
    // 是否与本机 DEPLOY.md 同版本：镜像有缓存，滞后是常态，所以只提示不判死。
    // 只有指向 DEPLOY.md 的入口才有可比性；原仓库那条是 HTML 首页，不能拿它比 markdown。
    const comparable = t.url.endsWith('/DEPLOY.md');
    const fresh = ok && (!comparable || body.replace(/\r\n/g, '\n').trim() === LOCAL);
    if (ok && !fresh) stale++;
    const tag = !ok ? '✗' : fresh ? '✓' : '⚠';
    console.log(`${tag} ${String(ms).padStart(5)}ms  ${res.status}  ${t.label}${fresh || !ok ? '' : '  ← 内容滞后（镜像缓存）'}`);
    if (!ok) console.log(`        ${t.url}\n        响应里没有「${NEEDLE}」，可能拿到了错误页`);
  } catch (err) {
    bad++;
    console.log(`✗ ${String(Date.now() - started).padStart(5)}ms  FAIL  ${t.label}`);
    console.log(`        ${t.url}\n        ${String(err.message).split('\n')[0]}`);
  }
}

console.log(
  bad === 0
    ? `\n✓ ${targets.length} 条链路全部可用（内容含「${NEEDLE}」）${stale ? `，其中 ${stale} 条内容滞后于本机` : '，且全部与本机 DEPLOY.md 一致'}`
    : `\n✗ ${bad}/${targets.length} 条链路不可用 —— 从 deploy.config.json 里删掉失效条目，并更新 README 的入口表`,
);
if (stale) console.log('  滞后不算故障：jsDelivr 分支缓存最长约 12 小时。要看最新，用 README 里标「实时」的代理。');
process.exit(bad === 0 ? 0 : 1);
