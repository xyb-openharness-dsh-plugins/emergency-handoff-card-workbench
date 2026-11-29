#!/usr/bin/env node
// jsDelivr 缓存刷新（尽力而为，不保证立即生效）
//
//   npm run purge:mirror
//
// 为什么需要它：二维码里那条链接走的是 jsDelivr 的 @main（分支）。
// 分支内容按 TTL 缓存（官方说法最长 12 小时），实测 purge 接口返回 finished
// 后边缘节点仍可能给旧内容。所以这个脚本只能"捅一下"，不能保证。
//
// 真正实时的入口是 README 里标了「实时」的两条代理（ghfast.top / gh-proxy.com），
// 它们每次都回源，实测立刻拿到新内容。

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(ROOT, 'deploy.config.json'), 'utf8'));
const repo = cfg.links.canonical.replace(/^https:\/\/github\.com\//, '');

// 只刷"会被 AI 读到"的那几个文件，别刷整仓（无意义且慢）
const FILES = [
  'DEPLOY.md',
  'README.md',
  'prompts/start.txt',
  'assets/qr-deploy.png',
  'assets/share-card.png',
  'assets/share-card.txt',
  'templates/card-inline.html',
];

let ok = 0;
for (const f of FILES) {
  const url = `https://purge.jsdelivr.net/gh/${repo}@main/${f}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(25_000) });
    const body = await res.json();
    const state = body?.status ?? 'unknown';
    if (res.ok && state === 'finished') ok++;
    console.log(`${res.ok ? '·' : '✗'} ${f.padEnd(28)} ${state}`);
  } catch (err) {
    console.log(`✗ ${f.padEnd(28)} ${String(err.message).split('\n')[0]}`);
  }
}

console.log(`\n送出 ${ok}/${FILES.length} 条刷新请求。`);
console.log('注意：jsDelivr 分支缓存是尽力刷新，边缘节点可能仍给旧内容（最长约 12 小时）。');
console.log('要给用户"立刻拿到新版"，用 README 里标了「实时」的 gh-proxy.com 那条（ghfast.top 已实测下线）。');
