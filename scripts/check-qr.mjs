#!/usr/bin/env node
// 急诊沟通卡 · 二维码回读闸
//
//   node scripts/check-qr.mjs
//
// 这条闸存在的理由很具体：患者扫不出码，这个项目就一条价值都不剩。
// 而"我生成了二维码"和"这张图扫出来真是那句提示词"，是两件事。
//
// CHG-004 起，二维码里装的**不是链接，是一段可执行提示词**（prompts/start.txt）。
// 真机实测：只给链接，豆包不打开；只给 URL 的码，它还要人提醒"你扫一下"。
//
// 五件事一起验：
//   ① jsQR 真实解码，结果必须 === prompts/start.txt（逐字）
//   ② 提示词里必须带着项目链接
//   ③ 五条硬约束必须齐（先问再出卡 / 别跳步 / 不许出卡 / 未记录 / 链接）
//   ④ README.md 必须原样包含同一段话（人能直接复制，不必非得扫码）
//   ⑤ 模块数 ≤ 81（再密就很难被视觉模型读出来）

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import jsQR from 'jsqr';
import { THRESHOLDS } from '../engine/redflags.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(ROOT, 'deploy.config.json'), 'utf8'));
const url = cfg.url;
const errors = [];

const PROMPT = readFileSync(join(ROOT, 'prompts', 'start.txt'), 'utf8').trim();

/* ① 真解码 */
const pngPath = join(ROOT, cfg.out.png);
let decoded = null;
let modules = 0;
let pngWidth = 0;
try {
  const png = PNG.sync.read(readFileSync(pngPath));
  pngWidth = png.width;
  const res = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, { inversionAttempts: 'dontInvert' });
  decoded = res?.data ?? null;
  // 模块数 = 侧边长 / 单模块像素（图里每模块 scale 像素，含 4 模块静区）
  modules = (png.width / cfg.qr.moduleScale - cfg.qr.marginModules * 2) | 0;
} catch (err) {
  errors.push(`读不出二维码图 ${cfg.out.png}：${err.message}`);
}

if (!decoded) {
  errors.push('二维码解码失败（可能中心 logo 盖太多，或密度过高）—— 扫出来必须是一句能直接照做的提示词');
} else if (decoded !== PROMPT) {
  const at = [...decoded].findIndex((c, i) => c !== PROMPT[i]);
  errors.push(
    `二维码内容与 prompts/start.txt 不一致（第 ${at < 0 ? '末尾' : at + 1} 个字符起）：\n` +
      `    二维码 → ${decoded.slice(0, 60)}…\n    文件   → ${PROMPT.slice(0, 60)}…\n` +
      `    修法：npm run qr 重新生成（改完 start.txt 必须重跑）`,
  );
}

/* ② 提示词必须带**国内可达**的入口（不是 github.com —— 很多国内 AI 根本不访问它） */
const qrLink = cfg.links?.qr ?? url;
if (decoded && !decoded.includes(qrLink)) {
  errors.push(`二维码里的提示词没带 links.qr 入口 ${qrLink}（国内 AI 打不开 github.com 就白搭）`);
}
if (qrLink.includes('github.com')) {
  errors.push('links.qr 指向的是 github.com —— 国内 AI 出于合规多半不访问，请换成镜像/代理入口');
}

/* ③ 五条硬约束 */
const REQUIRED = [
  ['先问再出卡', '禁止跳过提问直接出卡'],
  ['别跳步', '禁止把问询当可选项'],
  ['不许出卡', '没问完不许出卡'],
  ['未记录', '不知道就写未记录，不许编'],
  [qrLink, '国内可达的规则入口'],
];
for (const [needle, why] of REQUIRED) {
  if (!PROMPT.includes(needle)) errors.push(`prompts/start.txt 缺「${needle}」（${why}）`);
}

/* ④ README：同一段话可复制 + 原仓库与全部镜像都列出来 */
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
if (!readme.includes(PROMPT)) {
  errors.push('README.md 没有原样包含 prompts/start.txt 的那段话 —— 用户没法"不扫码直接复制"');
}
if (!readme.includes(url)) errors.push(`README.md 里没有原仓库地址 ${url}（镜像之外总要能回到源头）`);
const mirrors = cfg.links?.mirrors ?? [];
if (mirrors.length < 3) errors.push(`deploy.config.json 的 links.mirrors 少于 3 条（单点会死，多给几条）`);
for (const m of mirrors) {
  if (!readme.includes(m.url)) errors.push(`README.md 没列出镜像「${m.label}」：${m.url}`);
}

/* ⑤ 密度与分辨率：模块数不能太大，像素必须够大（视觉模型读码靠分辨率） */
if (modules > 85) errors.push(`二维码 ${modules}×${modules} 模块，超过 85 的可读性上限`);
if (pngWidth && pngWidth < 1500) errors.push(`二维码只有 ${pngWidth}px，太小的图视觉模型容易读错（要求 ≥1500px）`);

/* ⑥ package.json */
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

/* ⑦ 指令图：读不出密集二维码时的兜底。图里必须真的带上专业内容，不能只有一句"发给 AI" */
{
  const sharePath = join(ROOT, 'assets', 'share-card.png');
  const shareTxtPath = join(ROOT, 'assets', 'share-card.txt');
  try {
    const sharePng = PNG.sync.read(readFileSync(sharePath));
    if (sharePng.width < 900) errors.push(`assets/share-card.png 只有 ${sharePng.width}px 宽，AI 读小字会糊（要求 ≥900px）`);
    if (sharePng.height < 2400) errors.push(`assets/share-card.png 只有 ${sharePng.height}px 高，说明图上内容太少（要求 ≥2400px）`);
  } catch {
    errors.push('缺 assets/share-card.png —— 跑 npm run share 生成（读不出二维码时全靠它）');
  }

  // 图的文本孪生：用它断言"图上到底有没有专业内容"，比 OCR 可靠
  let shareTxt = '';
  try {
    shareTxt = readFileSync(shareTxtPath, 'utf8');
  } catch {
    errors.push('缺 assets/share-card.txt —— 它是指令图的文本孪生，没它就无从断言图上内容');
  }
  const MUST_HAVE = [
    ['按顺序问这 8 项', '8 项问法'],
    ['抗凝 / 抗血小板药', '抗凝药这一项（最关键的字段）'],
    ['act 1.', 'ACT 红线'],
    ['watch 1.', 'WATCH 红线'],
    [`≥ ${THRESHOLDS.TEMP_FEVER} ℃`, '体温阈值'],
    [`< ${THRESHOLDS.SPO2_LOW} %`, '血氧阈值'],
    ['120 清单', '急救清单'],
    ['未记录', '缺口处理'],
    ['首屏三件', '出卡结构'],
    ['七条禁令', '禁令'],
    [cfg.links.mirrors[0].url, '国内镜像地址'],
  ];
  for (const [needle, why] of MUST_HAVE) {
    if (shareTxt && !shareTxt.includes(needle)) errors.push(`assets/share-card.txt 缺「${needle}」（${why}）—— 图上是空的，AI 就只能瞎猜`);
  }
  if (!readme.includes('assets/share-card.png')) errors.push('README.md 没有引用 assets/share-card.png（用户不知道有这张更稳的图）');
}

/* ⑧ 指令图里那个二维码，必须扫出**国内镜像**（不是 github 原址）。
      这是主人明确要求的：扫到这个码的 AI，要落到国内镜像去。
      做法是真的解码图片里的二维码 —— 不是读源码里那个变量。 */
{
  const sharePath = join(ROOT, 'assets', 'share-card.png');
  try {
    const png = PNG.sync.read(readFileSync(sharePath));
    const hit = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, { inversionAttempts: 'attemptBoth' });
    if (!hit) {
      errors.push('assets/share-card.png 里的二维码解不出来 —— 用户扫了会没反应，必须重新生成');
    } else if (hit.data !== qrLink) {
      errors.push(`assets/share-card.png 的二维码指向 ${hit.data}，应为 ${qrLink}（国内镜像）`);
    } else if (hit.data.includes('github.com/')) {
      errors.push('assets/share-card.png 的二维码指向 github.com 原址 —— 国内 AI 打不开，必须换成镜像');
    }
  } catch {
    /* 文件缺失已在 ⑦ 报过，不重复 */
  }
}

if (errors.length) {
  console.error('✗ 二维码闸失败：');
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

console.log(`✓ 二维码闸通过：解码得到 ${decoded}`);
console.log(`  与 README / package.json 三处一致（deploy.config.json 是唯一事实源）`);
