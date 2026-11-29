#!/usr/bin/env node
// 急诊沟通卡 · 脱敏闸（开源仓库铁律）
//
//   node scripts/check-sensitive.mjs            只扫"会被提交的文件"（git ls-files；非 git 仓库时退回扫描整棵树）
//   node scripts/check-sensitive.mjs --all      连未跟踪文件也扫（提交前用这个，更严）
//   node scripts/check-sensitive.mjs --self-test  造几个假样例，闸门必须报红
//
// 为什么不能把真实姓名写进仓内的黑名单：那本身又是一次泄漏。
// 所以本地黑名单放 `.sensitive.local`（gitignored），这个脚本只负责"读它并逐条扫"。
//
// 两类判据：
//   ① 通用形态：手机号、身份证、住院号、床号、绝对路径、内网 IP、邮箱、凭据、真实医院名
//   ② 本地黑名单：`.sensitive.local` 里一行一个词

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve, extname, relative } from 'node:path';
import { execFileSync } from 'node:child_process';

const positional = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const ROOT = resolve(positional[0] || '.');
const ALL = process.argv.includes('--all');
const SELF_TEST = process.argv.includes('--self-test');

const SKIP_DIRS = new Set(['node_modules', '.git', 'out', 'dist', '.idea', '.vscode']);
const SCAN_EXTS = new Set(['.mjs', '.js', '.json', '.md', '.html', '.css', '.yaml', '.yml', '.txt', '.svg', '.patch']);

/** 闸门自身的自检样例里带着"假的敏感串"，必须跳过，否则自己拦自己。 */
const SKIP_FILES = new Set(['scripts/check-sensitive.mjs']);

/**
 * 通用形态判据。每条都要能说清"为什么这是泄漏"。
 * 正则都刻意加了 lookbehind：`">=10.13.0"` 这种依赖版本号会被误判成 10.x 内网 IP。
 */
export const RULES = [
  ['手机号', /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)/, '真实手机号会随仓库公开'],
  ['身份证号', /(?<!\d)\d{17}[\dXx](?!\d)/, '身份证号是直接可识别信息'],
  ['住院号 / 病案号', /(?:住院号|病案号|门诊号|就诊号)\s*[:：]?\s*\d{4,}/, '住院号可与医院记录一对一反查到人'],
  ['床号', /(?<!\d)\d{1,3}\s*床(?!单)/, '床号 + 科室可定位到具体患者'],
  ['绝对路径', /(?:[A-Za-z]:\\Users\\[^\\\s"']+|\/home\/[a-z0-9_-]+\/|\/Users\/[^/\s"']+\/)/, '暴露开发者账户名与机器结构'],
  ['内网 / 公网 IP', /(?<![\w>=<.])(?:10|127|172\.(?:1[6-9]|2\d|3[01])|192\.168)(?:\.\d{1,3}){2,3}(?![\w.])/, '暴露内网拓扑'],
  ['邮箱', /(?<![\w.+-])[\w.+-]+@(?!example\.)[\w-]+\.[a-z]{2,}/i, '联系邮箱属个人信息'],
  ['密钥 / Token', /(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/, '凭据绝不入库'],
];

/**
 * 真实医院名。刻意排除匹配文本里含「示例」的（合成档案用），所以先匹配再过滤匹配文本，
 * 不能靠 lookbehind —— lookbehind 只看起点之前，管不到"整段匹配里含示例"。
 *
 * 覆盖两种最常见的命名：`XX省/市 + 人民/中心/第一…/中医… + 医院|院` 与 `XX大学…医院`。
 * 结尾允许单字「院」是为了「某省中医院」这类（"中医院"不是"中医院医院"）。
 */
const HOSPITAL_RES = [
  /[\u4e00-\u9fa5]{2,8}(?:省|市|县|区)(?:人民|中心|第一|第二|第三|第四|中医|医科|医学|附属|肿瘤|儿童|妇幼|口腔|精神|传染)[\u4e00-\u9fa5]{0,8}(?:医院|院)/g,
  /[\u4e00-\u9fa5]{2,10}大学[\u4e00-\u9fa5]{0,10}(?:医院|院)/g,
];

function scanLine(line, blacklist, onHit) {
  for (const [id, re, why] of RULES) {
    const m = line.match(re);
    if (m) onHit(id, why, m[0]);
  }
  for (const re of HOSPITAL_RES) {
    for (const m of line.matchAll(re)) {
      if (m[0].includes('示例')) continue; // 合成档案：示例市第一人民医院
      onHit('真实医院名', '医院名 + 时间可反查到具体住院记录', m[0]);
    }
  }
  for (const word of blacklist) {
    if (line.includes(word)) onHit('本地黑名单', `命中「${word}」（来自 .sensitive.local）`, word);
  }
}

function listFiles() {
  const gitOk = (() => {
    try {
      execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: ROOT, stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  })();

  if (gitOk && !ALL) {
    const listed = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
    return listed.filter((f) => SCAN_EXTS.has(extname(f)) && !SKIP_FILES.has(f.replace(/\\/g, '/')));
  }

  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (SKIP_DIRS.has(name) || name.startsWith('.sensitive') || name.startsWith('.selftest-')) continue;
      const full = join(dir, name);
      const rel = relative(ROOT, full).replace(/\\/g, '/');
      if (rel.startsWith('data/profiles')) continue; // 用户本地真实档案：已 gitignore
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (SCAN_EXTS.has(extname(name)) && !SKIP_FILES.has(rel)) out.push(rel);
    }
  };
  walk(ROOT);
  return out;
}

function localBlacklist() {
  const p = join(ROOT, '.sensitive.local');
  if (!existsSync(p)) return [];
  return readFileSync(p, 'utf8')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));
}

function scan(files, blacklist) {
  const hits = [];
  for (const rel of files) {
    let body;
    try {
      body = readFileSync(join(ROOT, rel), 'utf8');
    } catch {
      continue;
    }
    body.split(/\r?\n/).forEach((line, i) => {
      scanLine(line, blacklist, (id, why, text) => hits.push({ rel, line: i + 1, id, why, text: line.trim().slice(0, 120) }));
    });
  }
  return hits;
}

if (SELF_TEST) {
  // 样例目录放在仓库**内部**再用相对路径扫描：跨盘时 path.relative 会返回绝对路径，
  // join(ROOT, 绝对路径) 就什么都读不到 —— 这个坑会让自检安静地"全绿"。
  const dir = join(ROOT, '.selftest-sensitive');
  mkdirSync(dir, { recursive: true });
  // 手机号从片段拼出来：源码里出现完整 11 位号码，会被别的闸当成真号。
  const fakePhone = ['138', '1765', '4321'].join('');
  const lines = [
    '患者姓名：张三',
    `联系电话 ${fakePhone}`,
    '住院号：' + ['77', '482913'].join(''),
    '上次在' + '甘肃' + '省中' + '医院诊治',
    '路径 ' + 'C:' + '\\Users\\someone\\project',
    '护士站 IP ' + ['192', '168', '1', '20'].join('.'),
    '胸牌标注 ' + ['8', '床'].join(''),
  ];
  writeFileSync(join(dir, 'leak.md'), lines.join('\n'), 'utf8');
  const rel = relative(ROOT, join(dir, 'leak.md')).replace(/\\/g, '/');
  const hits = scan([rel], []);
  const ids = new Set(hits.map((h) => h.id));
  const want = ['手机号', '住院号 / 病案号', '绝对路径', '内网 / 公网 IP', '床号', '真实医院名'];
  const missing = want.filter((w) => !ids.has(w));
  rmSync(dir, { recursive: true, force: true });
  if (missing.length) {
    console.error(`✗ 自检失败：这些形态没被抓到 → ${missing.join('、')}（抓到的是 ${[...ids].join('、') || '无'}）`);
    process.exit(1);
  }
  console.log(`✓ 自检通过：${want.length} 类敏感形态全部命中（闸门不是摆设）`);
  process.exit(0);
}

/* ── --history：全史扫描 ─────────────────────────────────────
   工作区干净不代表历史干净。本项目就踩过：一行注释里用真实医院名举例，
   工作区扫描通过了（该文件在 SKIP_FILES 里），提交之后才被 -S 扫出来。
   本开关只覆盖**本地黑名单词**（通用形态无法用 -S 精确检索，且会命中检查器自身源码）；
   通用形态请用 --all 扫工作区。 */
if (process.argv.includes('--history')) {
  const blacklist = localBlacklist();
  if (!blacklist.length) {
    console.log('· 跳过历史扫描：没有 .sensitive.local（本地黑名单）');
    process.exit(0);
  }
  let bad = 0;
  for (const word of blacklist) {
    let out = '';
    try {
      out = execFileSync('git', ['log', '--all', `-S${word}`, '--oneline'], { cwd: ROOT, encoding: 'utf8' }).trim();
    } catch {
      console.error('✗ 不是 git 仓库，无法扫描历史');
      process.exit(1);
    }
    if (out) {
      bad++;
      console.error(`✗ 历史命中黑名单词「${word}」（${out.split('\n').length} 个提交）：`);
      for (const line of out.split('\n').slice(0, 5)) console.error('    ' + line);
    }
  }
  if (bad) {
    console.error('\n  修法：改掉内容后用 git commit --amend / git filter-repo 清除，再 force-push；');
    console.error('        只改最新提交不够——旧提交仍然可以被 -S 翻出来。');
    process.exit(1);
  }
  console.log(`✓ 历史扫描通过：${blacklist.length} 个黑名单词在全部提交里 0 命中`);
  console.log('  注意：本项只覆盖黑名单词；通用形态（手机号/住院号/路径…）请用 --all 扫工作区。');
  process.exit(0);
}

const files = listFiles();
const blacklist = localBlacklist();
const hits = scan(files, blacklist);

if (hits.length) {
  console.error(`✗ 脱敏闸失败：${hits.length} 处命中`);
  for (const h of hits.slice(0, 40)) {
    console.error(`  ${h.rel}:${h.line} [${h.id}] ${h.why}`);
    console.error(`      ${h.text}`);
  }
  if (hits.length > 40) console.error(`  …… 另有 ${hits.length - 40} 处`);
  console.error('  → 真实患者信息一律不入库；示例档案用「示例·XXX」「示例市…」，并带 synthetic: true');
  process.exit(1);
}

console.log(`✓ 脱敏闸通过：扫描 ${files.length} 个文件 · ${RULES.length + 1} 条通用规则 · 本地黑名单 ${blacklist.length} 词 · 0 命中`);
