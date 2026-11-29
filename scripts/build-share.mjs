#!/usr/bin/env node
// 急诊沟通卡 · 生成「指令图」（A4 竖版长图，自包含说明书）
//
//   npm run share
//
// 这张图要解决的是真机问题：豆包不打开链接、看不懂密集二维码、还爱跳过提问直接出空卡。
// 所以图上必须**自带全部专业内容**——问什么、怎么判、怎么出卡、去哪拿模板。
// 一个完全不联网的 AI，只看这张图也应该能跑完整个流程。
//
// 铁律：图上每一个数字、每一条判据都从代码里取，不许手写。
//   8 项问法 ← schema/tier-fields.mjs
//   红线与阈值 ← engine/redflags.mjs
//   120 清单  ← engine/render.mjs
// 手写的部分只有"怎么用"这类流程说明，且同时输出 assets/share-card.txt（图的文本孪生）。
//
// 产物：assets/share-card.png（图）、assets/share-card.txt（同内容纯文本）、out/share-card.html（源）

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { shoot } from './lib/shot.mjs';
import { writeFileAtomic } from './lib/fsutil.mjs';
import { fieldsForTier } from '../schema/tier-fields.mjs';
import { THRESHOLDS, RULES } from '../engine/redflags.mjs';
import { CALL_120_BASELINE, VERSION } from '../engine/render.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(ROOT, 'deploy.config.json'), 'utf8'));
const PROMPT = readFileSync(join(ROOT, 'prompts', 'start.txt'), 'utf8').trim();
const link = cfg.links?.qr ?? cfg.url;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/* ── 从代码取事实 ─────────────────────────────────────────── */
const T0 = fieldsForTier('T0');
const ACT = RULES.filter((r) => r.level === 'act');
const WATCH = RULES.filter((r) => r.level === 'watch');

const THRESHOLD_ROWS = [
  ['收缩压', `≥ ${THRESHOLDS.SBP_CRISIS} mmHg`, '伴症状→立即 120；无症状→尽快就医'],
  ['舒张压', `≥ ${THRESHOLDS.DBP_CRISIS} mmHg`, '同上'],
  ['体温', `≥ ${THRESHOLDS.TEMP_FEVER} ℃`, '发热警戒线（单次）'],
  ['心率', `> ${THRESHOLDS.HR_HIGH} 次/分`, '心动过速'],
  ['心率', `< ${THRESHOLDS.HR_LOW} 次/分`, '心动过缓'],
  ['血氧', `< ${THRESHOLDS.SPO2_LOW} %`, '低于此值算血氧低'],
  ['血糖', `< ${THRESHOLDS.GLUCOSE_LOW} mmol/L`, '低血糖'],
  ['血糖', `> ${THRESHOLDS.GLUCOSE_HIGH} mmol/L`, '酮症 / 高渗风险筛查线'],
];

const DISCIPLINE = [
  '不问「严重不严重 / 要不要紧」，改问具体数字、次数、颜色、量',
  '不合并同类药（「几种降压药」不行，要逐个药名）',
  '记不清就记档位（「记不清具体数字」），不许估一个精确值',
  '允许「不知道 / 没测」，一律记「未记录」——留空比编造安全',
];

const MIRRORS = cfg.links.mirrors.map((m) => ({ label: m.label, url: m.url }));

/* ── 图的文本孪生（同一份内容，供断言与"直接复制"用）──────── */
const txt = [
  `急诊沟通卡 · 指令图 v${VERSION}`,
  '',
  '【把这张图发给 AI，它就该照做】',
  PROMPT,
  '',
  '一、按顺序问这 8 项 —— 一次只问 1-2 项，等回答',
  ...T0.map((f, i) => `${i + 1}. ${f.label}：${f.ask}`),
  '',
  '问诊纪律',
  ...DISCIPLINE.map((d, i) => `  ${i + 1}) ${d}`),
  '',
  '二、红线（命中任意一条 act → 立即拨 120，不等）',
  ...ACT.map((r, i) => `act ${i + 1}. ${r.label}`),
  ...WATCH.map((r, i) => `watch ${i + 1}. ${r.label}`),
  '',
  '三、阈值（数字要具体，不许估）',
  ...THRESHOLD_ROWS.map(([k, v, note]) => `${k} ${v}｜${note}`),
  '',
  '四、问完 8 项 → 按这个结构出卡（HTML，手机能看、A4 能打印）',
  '首屏三件：药物过敏史、抗凝/抗血小板药、基础病',
  '主体分区：当前用药 / 这次怎么了 / 既往与基础病 / 最近生命体征 / 医生交代',
  '信息缺口：没问到的逐项列出，卡上写「未记录」，不许留白、不许编',
  '底部：固定免责句 + 完整性百分比（已填项 ÷ 必录项，不许估）',
  '出不了 HTML 就输出纯文本，结构一模一样，不许因为"格式不支持"就少写区块',
  '',
  `五、120 清单（这 ${CALL_120_BASELINE.length} 条要逐条写进卡里，不许写"见附件"）`,
  ...CALL_120_BASELINE.map((x, i) => `  ${i + 1}. ${x}`),
  '',
  '六、七条禁令 —— 违反任何一条，这张卡就废了',
  '1 不诊断 2 不分级 3 不预测预后 4 不编造 5 不隐瞒缺口 6 不说成病历 7 不劝人别去医院',
  '另：none 档也必须写「这不等于安全」，不许写没事/放心',
  '',
  '七、国内镜像（二维码指向第 1 条；github 原址国内多数打不开，别用）',
  ...MIRRORS.map((m, i) => `  ${i + 1}. ${m.url}\n     —— ${m.label}`),
  '',
  '八、它不听话时你说这三句',
  '· 你想让我做什么？→ 按上面那段第一条做，先问第一个问题。',
  '· 直接甩空卡 → 你还没问我任何问题，现在开始问第一个。',
  '· 一次问 8 个 → 一次只问一个，等我回答。',
].join('\n');

/* ── 二维码（低密度，只放链接）───────────────────────────── */
const qrPng = await QRCode.toBuffer(link, {
  type: 'png',
  errorCorrectionLevel: 'M',
  margin: 2,
  scale: 10,
  color: { dark: '#1a2423ff', light: '#ffffffff' },
});
const qrDataUrl = `data:image/png;base64,${qrPng.toString('base64')}`;

const promptLines = PROMPT.split('\n');
const promptBody = promptLines.filter((l) => !l.startsWith('http')).join('');
const promptLink = promptLines.find((l) => l.startsWith('http')) ?? '';

/* ── HTML ─────────────────────────────────────────────────── */
const html = `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8">
<title>急诊沟通卡 · 指令图</title>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{background:#eef2f1;color:#182322;font:15px/1.62 "PingFang SC","Microsoft YaHei",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
  .sheet{width:900px;margin:0 auto;background:#fff;padding:34px 40px 30px}
  .top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #182322;padding-bottom:10px}
  h1{font-size:31px;font-weight:900;letter-spacing:.02em}
  .sub{color:#4d6260;font-size:13.5px;margin-top:4px}
  .ver{background:#1f5f5b;color:#fff;font-size:11.5px;font-weight:700;padding:2px 9px;border-radius:999px;white-space:nowrap}

  .lead{background:#f2f8f7;border:1px solid #cfe0dd;border-left:6px solid #1f5f5b;border-radius:8px;padding:14px 16px;margin-top:16px}
  .lead .t{font-size:13px;font-weight:800;color:#1f5f5b;letter-spacing:.06em}
  .lead p{font-size:18.5px;font-weight:700;line-height:1.72;margin-top:6px}
  .lead .l{font-size:11.5px;color:#4d6260;word-break:break-all;margin-top:8px}

  h2{font-size:13px;font-weight:900;letter-spacing:.12em;color:#1f5f5b;margin:22px 0 8px;display:flex;align-items:center;gap:8px}
  h2::after{content:"";flex:1;height:1px;background:#d6e2df}
  h2 .n{display:inline-flex;width:19px;height:19px;align-items:center;justify-content:center;background:#1f5f5b;color:#fff;border-radius:5px;font-size:11.5px}

  table{width:100%;border-collapse:collapse;font-size:13.6px}
  th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #e7edec;vertical-align:top}
  th{background:#f6f9f8;color:#3d5350;font-weight:700;font-size:12.4px}
  td.k{font-weight:700;white-space:nowrap;width:126px}
  td.q{color:#3d5350;font-size:13px}
  .num{font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}

  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px 16px}
  .box{border:1px solid #e2eae8;border-radius:8px;padding:10px 12px}
  .box.act{border-color:#e8b9ad;background:#fdf5f3}
  .box.watch{border-color:#ecdcb4;background:#fdfaf0}
  .box .h{font-size:12px;font-weight:900;letter-spacing:.08em;margin-bottom:6px}
  .box.act .h{color:#b0341c}
  .box.watch .h{color:#8a5a12}
  .box ol{margin-left:17px}
  .box li{padding:2.5px 0;font-size:13.4px;font-weight:600}

  .flow{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:4px}
  .step{border:1px solid #e2eae8;border-radius:8px;padding:8px 9px;background:#fbfdfc}
  .step .s{font-size:10.5px;font-weight:900;color:#1f5f5b;letter-spacing:.08em}
  .step .d{font-size:12.6px;font-weight:700;margin-top:3px;line-height:1.5}
  .step .e{font-size:11.4px;color:#4d6260;margin-top:3px;line-height:1.45}

  .rules{columns:2;column-gap:22px;font-size:13.2px}
  .rules div{break-inside:avoid;padding:3px 0;font-weight:600}
  .rules b{color:#b0341c}

  .foot{display:flex;gap:14px;align-items:center;border-top:1px dashed #cfdad7;margin-top:18px;padding-top:14px}
  .foot img{width:112px;height:112px;border:1px solid #d6e2df;border-radius:8px;padding:4px;flex:none}
  .foot .f{font-size:12.2px;color:#3d5350;line-height:1.72}
  .foot .f b{color:#182322}
  .mirrors{font-size:11px;color:#4d6260;word-break:break-all;line-height:1.62;margin-top:5px}
  .warn{margin-top:9px;font-size:11.6px;color:#7a4a12;background:#fdf6ea;border-left:3px solid #c98a2a;padding:7px 10px;border-radius:5px;line-height:1.65}
  .disc-line{margin-top:8px;font-size:12.4px;color:#3d5350;background:#f6f9f8;border:1px solid #e2eae8;border-radius:6px;padding:8px 11px;line-height:1.7}
  .disc-line b{color:#1f5f5b}
  .mirror-box{border:1px solid #cfe0dd;background:#f2f8f7;border-radius:8px;padding:10px 12px}
  .mb-head{font-size:13px;font-weight:800;color:#1f5f5b;margin-bottom:7px}
  .mb-row{display:flex;gap:9px;align-items:baseline;padding:4px 0;border-bottom:1px dotted #cfdad7}
  .mb-row:last-of-type{border-bottom:none}
  .mb-n{flex:none;width:17px;height:17px;display:inline-flex;align-items:center;justify-content:center;background:#1f5f5b;color:#fff;border-radius:4px;font-size:10.5px;font-weight:900}
  .mb-u{flex:1;font-size:11.4px;color:#182322;word-break:break-all;font-family:ui-monospace,Consolas,monospace;line-height:1.5}
  .mb-l{flex:none;width:250px;font-size:11px;color:#4d6260;text-align:right;line-height:1.45}
  .mb-note{margin-top:7px;font-size:11.4px;color:#3d5350;line-height:1.65}
  .disc{margin-top:9px;font-size:11.4px;color:#5a6c6a;line-height:1.6}
</style></head>
<body><div class="sheet">

  <div class="top">
    <div>
      <h1>急诊沟通卡</h1>
      <div class="sub">把这张图发给豆包 / 元宝 / 任何 AI，它照着做就能问完、判完、出卡 · 不是医疗器械，不诊断、不建议用药</div>
    </div>
    <div class="ver">v${VERSION}</div>
  </div>

  <div class="lead">
    <div class="t">↓ 这就是给它的全部指令（不用你再解释）</div>
    <p>${esc(promptBody)}</p>
    <div class="l">${esc(promptLink)}</div>
  </div>

  <h2><span class="n">1</span>按顺序问这 8 项 —— 一次只问 1-2 项，等回答</h2>
  <table>
    <tr><th style="width:34px">#</th><th style="width:126px">问什么</th><th>照这句话问（家属能听懂的说法）</th></tr>
    ${T0.map((f, i) => `<tr><td class="num">${i + 1}</td><td class="k">${esc(f.label)}</td><td class="q">${esc(f.ask)}</td></tr>`).join('\n    ')}
  </table>

  <div class="disc-line"><b>问诊纪律（同样重要）：</b>${DISCIPLINE.map((d, i) => `${i + 1}) ${esc(d)}`).join('　')}</div>

  <h2><span class="n">2</span>红线：命中任意一条 act，立刻拨 120，不要等</h2>
  <div class="grid2">
    <div class="box act">
      <div class="h">ACT · 立即拨打 120（${ACT.length} 条）</div>
      <ol>${ACT.map((r) => `<li>${esc(r.label)}</li>`).join('')}</ol>
    </div>
    <div class="box watch">
      <div class="h">WATCH · 尽快就医 / 2 小时内复测（${WATCH.length} 条）</div>
      <ol>${WATCH.map((r) => `<li>${esc(r.label)}</li>`).join('')}</ol>
    </div>
  </div>

  <h2><span class="n">3</span>阈值表 —— 数字要具体，不许估、不许用"挺高的"</h2>
  <table>
    <tr><th style="width:90px">指标</th><th style="width:150px">警戒值</th><th>含义</th></tr>
    ${THRESHOLD_ROWS.map(([k, v, n]) => `<tr><td class="k">${esc(k)}</td><td class="num">${esc(v)}</td><td class="q">${esc(n)}</td></tr>`).join('\n    ')}
  </table>

  <h2><span class="n">4</span>问完 8 项 → 按这个结构出卡（HTML，手机能看、A4 能打印）</h2>
  <div class="flow">
    <div class="step"><div class="s">首屏</div><div class="d">三件事</div><div class="e">药物过敏史 · 抗凝/抗血小板药 · 基础病</div></div>
    <div class="step"><div class="s">主体</div><div class="d">分区表</div><div class="e">当前用药 / 这次怎么了 / 既往 / 生命体征 / 医生交代</div></div>
    <div class="step"><div class="s">急救</div><div class="d">120 清单</div><div class="e">下列任一出现：立即拨 120，不要等、不要自己开车</div></div>
    <div class="step"><div class="s">缺口</div><div class="d">未记录项</div><div class="e">逐项列出；卡上写「未记录」，不留白、不猜</div></div>
    <div class="step"><div class="s">底部</div><div class="d">免责 + 完整度</div><div class="e">已填项 ÷ 必录项，代码算，不许估</div></div>
  </div>
  <div class="disc-line" style="margin-top:8px"><b>出不了 HTML 怎么办：</b>输出纯文本，结构一模一样——首屏三件、分区、120 清单、缺口、免责，一个区块都不许少。不许因为"格式不支持"就交一张只有标题的空卡。</div>

  <h2><span class="n">5</span>120 清单（这 ${CALL_120_BASELINE.length} 条要逐条写进卡里，不许写"见附件"）</h2>
  <div class="rules">${CALL_120_BASELINE.map((x) => `<div>· ${esc(x)}</div>`).join('')}</div>

  <h2><span class="n">6</span>七条禁令 —— 违反任何一条，这张卡就废了</h2>
  <div class="rules">
    <div><b>1</b> 不诊断（不写"可能是脑梗"）</div>
    <div><b>2</b> 不分级、不判断轻重</div>
    <div><b>3</b> 不预测预后（"应该没事"也不行）</div>
    <div><b>4</b> 不建议用药、不调剂量、不劝停药</div>
    <div><b>5</b> 不编造（没说的一律「未记录」）</div>
    <div><b>6</b> 不把卡说成病历 / 诊断书</div>
    <div><b>7</b> 不劝人别去医院</div>
    <div><b>⚠</b> none 档也要写「这不等于安全」</div>
  </div>

  <h2><span class="n">7</span>国内镜像 —— 让 AI 读这几条，别给它 github 原址</h2>
  <div class="mirror-box">
    <div class="mb-head">二维码指向第 1 条。github.com 原址国内多数 AI 打不开，不要用。</div>
    ${MIRRORS.map(
      (m, i) => `<div class="mb-row"><span class="mb-n">${i + 1}</span><span class="mb-u">${esc(m.url)}</span><span class="mb-l">${esc(m.label)}</span></div>`,
    ).join('\n    ')}
    <div class="mb-note">这几条都是仓库里 <b>DEPLOY.md</b> 的文本入口，拿到的是一页可直接读的说明（不是网页外壳），AI 最好读。某条打不开就换下一条，内容一样。</div>
  </div>

  <div class="foot">
    <img src="${qrDataUrl}" alt="扫码：指向国内镜像">
    <div class="f">
      <b>扫码 → 直接进国内镜像（不是 github.com），拿到完整规格与 HTML 模板。</b>
      <div class="warn"><b>它要是不听话，回这三句：</b>①「按上面那段的第一条做，先问第一个问题」②「你还没问我任何问题，现在开始问第一个」③「一次只问一个，等我回答」。</div>
      <div class="disc">不是医疗器械，不替代院内检查；一切以现场医生判断为准。出现意识改变、胸痛不缓解、呕血黑便、抽搐、喘不上气，先拨 120，不要先跑这个流程。</div>
    </div>
  </div>

</div></body></html>`;

mkdirSync(join(ROOT, 'out'), { recursive: true });
const htmlPath = join(ROOT, 'out', 'share-card.html');
writeFileSync(htmlPath, html, 'utf8');
writeFileAtomic(join(ROOT, 'assets', 'share-card.txt'), txt + '\n', 'utf8');

const tmpFile = join(ROOT, 'out', 'share-card.raw.png');
const png = shoot(`file:///${htmlPath.replace(/\\/g, '/')}`, { width: 940, height: 4200, scale: 1.6, tmpFile });
writeFileAtomic(join(ROOT, 'assets', 'share-card.png'), png);
rmSync(tmpFile, { force: true });

console.log(`✅ 指令图 → assets/share-card.png（${png.length} bytes）`);
console.log(`   文本孪生 → assets/share-card.txt`);
console.log(`   含：T0 ${T0.length} 项问法 · act ${ACT.length} 条 · watch ${WATCH.length} 条 · 阈值 ${THRESHOLD_ROWS.length} 行 · 120 清单 ${CALL_120_BASELINE.length} 条 · 镜像 ${MIRRORS.length} 条`);
