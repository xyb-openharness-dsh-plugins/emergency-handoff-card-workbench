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

/**
 * 带重试的抓取。
 * 为什么要重试：这台机器实测会遇到 ECONNRESET 随机出现（同一 URL 前一分钟 200、后一分钟
 * 直接断），curl 也一样 —— 说明是本机到镜像之间的网络在抖，不是对方挂了。
 * 只失败一次就判死，会把这个脚本变成狼来了。
 */
async function grab(url, attempts = 3) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    const started = Date.now();
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: 'follow' });
      const body = await res.text();
      return { ok: true, status: res.status, body, ms: Date.now() - started, attempts: i };
    } catch (err) {
      lastErr = err;
      if (i < attempts) await new Promise((r) => setTimeout(r, 700 * i));
    }
  }
  return { ok: false, ms: 0, attempts, error: String(lastErr?.cause?.code ?? lastErr?.message ?? 'unknown') };
}

/* ── 采样模式：--samples N 连打 N 轮，用成功率说话 ────────────
   单次通不通说明不了问题（实测同一地址一分钟内 200 → ECONNRESET）。
   要选"二维码指向哪条"，必须看成功率与中位耗时，不能看运气。 */
const samplesArg = process.argv.indexOf('--samples');
const SAMPLES = samplesArg > 0 ? Math.max(1, Math.min(20, Number(process.argv[samplesArg + 1]) || 1)) : 1;

if (SAMPLES > 1) {
  console.log(`每条采样 ${SAMPLES} 轮（间隔 400ms），看成功率而不是单次运气\n`);
  const stat = [];
  for (const t of targets) {
    const runs = [];
    for (let i = 0; i < SAMPLES; i++) {
      const r = await grab(t.url, 1); // 采样模式不重试，如实反映每次
      runs.push(r);
      await new Promise((r2) => setTimeout(r2, 400));
    }
    const okRuns = runs.filter((r) => r.ok && r.status >= 200 && r.status < 300);
    const times = okRuns.map((r) => r.ms).sort((a, b) => a - b);
    const median = times.length ? times[Math.floor(times.length / 2)] : 0;
    stat.push({ t, ok: okRuns.length, n: SAMPLES, median });
  }
  // 排序：成功率优先，其次中位耗时
  stat.sort((a, b) => b.ok - a.ok || a.median - b.median);
  for (const s of stat) {
    const rate = `${s.ok}/${s.n}`;
    const tag = s.ok === 0 ? '✗' : s.ok === s.n ? '✓' : '⚠';
    console.log(`${tag} 成功 ${rate.padEnd(5)} 中位 ${String(s.median).padStart(5)}ms  ${s.t.label}`);
    console.log(`     ${s.t.url}`);
  }
  const best = stat.find((s) => s.ok > 0);
  console.log(`\n→ 采样结论：最稳的是「${best?.t.label ?? '无'}」（${best?.ok}/${SAMPLES}）。`);
  console.log('  二维码应指向它；其余作为备线列在 README 与指令图上。');
  process.exit(stat.every((s) => s.ok === 0) ? 1 : 0);
}

for (const t of targets) {
  const r = await grab(t.url);
  if (!r.ok) {
    bad++;
    console.log(`✗          FAIL  ${t.label}  （重试 ${r.attempts} 次：${r.error}）`);
    console.log(`        ${t.url}`);
    console.log('        提示：同一 URL 隔一会儿常常又能开，先别急着从配置里删——本机网络抖动也会长这样。');
    continue;
  }
  const ok = r.status >= 200 && r.status < 300 && r.body.includes(NEEDLE);
  if (!ok) {
    bad++;
    console.log(`✗ ${String(r.ms).padStart(5)}ms  ${r.status}  ${t.label}`);
    console.log(`        ${t.url}\n        响应里没有「${NEEDLE}」，可能拿到了错误页`);
    continue;
  }
  // 是否与本机 DEPLOY.md 同版本：镜像有缓存，滞后是常态，所以只提示不判死。
  // 只有指向 DEPLOY.md 的入口才有可比性；原仓库那条是 HTML 首页，不能拿它比 markdown。
  const comparable = t.url.endsWith('/DEPLOY.md');
  const fresh = !comparable || r.body.replace(/\r\n/g, '\n').trim() === LOCAL;
  if (!fresh) stale++;
  const tag = fresh ? '✓' : '⚠';
  const extra = fresh ? (r.attempts > 1 ? `  （第 ${r.attempts} 次才通）` : '') : '  ← 内容滞后（镜像缓存）';
  console.log(`${tag} ${String(r.ms).padStart(5)}ms  ${r.status}  ${t.label}${extra}`);
}

console.log(
  bad === 0
    ? `\n✓ ${targets.length} 条链路全部可用（内容含「${NEEDLE}」）${stale ? `，其中 ${stale} 条内容滞后于本机` : '，且全部与本机 DEPLOY.md 一致'}`
    : `\n✗ ${bad}/${targets.length} 条链路本次不可用 —— 先重跑一次确认；连续多次都失败，再从 deploy.config.json 删掉并更新 README 入口表`,
);
if (stale) console.log('  滞后不算故障：jsDelivr 分支缓存最长约 12 小时。要看最新，用 README 里标「实时」的代理。');
process.exit(bad === 0 ? 0 : 1);
