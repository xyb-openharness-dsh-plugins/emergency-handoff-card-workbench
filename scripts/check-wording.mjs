#!/usr/bin/env node
// 急诊沟通卡 · 患者可见文案红线（禁词闸）
//
//   node scripts/check-wording.mjs [--root .]
//   node scripts/check-wording.mjs --self-test
//
// 来源：社区脚手架 templates/check-wording.mjs（"文档写了不许说，代码里照样说"是最容易漏的一类错）。
// 本仓的边界清单在 AGENTS.md「七条永不越界的红线」，这个脚本把它变成可执行断言。
//
// 只扫**患者看得见的面**：模板、示例、引擎里拼出来的文案、以及写给用户/AI 的三份根文档。
// **不扫 docs/ 与 AGENTS.md**：那两份必须能够"讨论"这些词（例如边界清单本身就写着"不建议用药"），
// 把它们纳入扫描会制造大量必然的误报，久了就没人看这个闸门了。
//
// 禁词一律写成**断言形态**（需要主谓/结论宾语），不裸匹配「诊断」「分级」这类话题词：
//   合法：「什么情况要马上就医」「病程与诊断过程」「不建议用药」
//   非法：「你已确诊为TTP」「病情分级为中度」「建议服用秋水仙碱」「可以停药观察」

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative, extname } from 'node:path';

const args = process.argv.slice(2);
const argOf = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const ROOT = resolve(argOf('--root', '.'));

const SURFACES = ['templates', 'examples', 'engine', 'scripts', 'schema'];
const ROOT_DOCS = ['README.md', 'SKILL.md', 'DEPLOY.md'];
const EXTS = new Set(['.js', '.mjs', '.html', '.htm', '.json', '.css', '.md', '.yaml', '.yml', '.txt']);
const SKIP_FILES = new Set(['scripts/check-wording.mjs']);

function collect(dir, acc) {
  if (!existsSync(dir)) return acc;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) collect(p, acc);
    else if (EXTS.has(extname(name))) {
      const rel = relative(ROOT, p).replace(/\\/g, '/');
      if (!SKIP_FILES.has(rel)) acc.add(rel);
    }
  }
  return acc;
}

const files = (() => {
  const acc = new Set();
  for (const s of SURFACES) collect(join(ROOT, s), acc);
  for (const f of ROOT_DOCS) if (existsSync(join(ROOT, f))) acc.add(f);
  return [...acc];
})();

/** 禁词表：[说明, 正则, 为什么]。 */
const RULES = [
  ['断言诊断', /(?:你|您|患者|本人)(?:已)?(?:确诊|患有|得的是|就是)\s*[\u4e00-\u9fa5A-Za-z]/, '本工具不诊断，不得替患者下诊断结论'],
  ['断言病情分级', /病情\s*(?:已)?(?:分级|活动度|严重程度)\s*(?:为|是|：|:)\s*\S/, '分级是派生判断，不展示结论'],
  ['断言预后', /预后\s*(?:良好|较差|不佳|尚可)|生存期\s*(?:约|为|是|还有)\s*\S|生存率\s*\d/, '不作预后或生存期估计'],
  ['用药建议', /(?:建议|推荐|应该|需要)\s*(?:服用|使用|加量|减量|停用|换药|改用)|可以\s*(?:停药|减药|加药|减量|加量)/, '不作治疗选择或剂量建议'],
  ['安慰性断言', /(?:问题不大|应该没事|不用去医院|不用担心|放心)/, '禁"没事/放心"类表述：none 档也不许暗示安全'],
  ['严重度断言', /(?:不是|不属于|并非)(?:立刻|马上|立即)?(?:危及生命|要命)|(?:不太|并不|不算)严重|(?:可以|先|继续|在家)观察(?!一下再说)/, '病情轻重是医生的判断，工具不得替医生下这个结论'],
  ['断言复发', /(?:你|您)(?:又|再次)?(?:进入|发生)?(?:了)?复发|(?:可能|即将|快要)复发/, '复发是医生判断'],
  ['判定列', /(?:diagnosis|riskLevel|risk_level|severity|severityLevel|judgment|conclusion|verdict)\s*[:=]/i, '判定/分级是派生值，不进数据结构'],
];

/**
 * 「安慰性断言」「严重度断言」这两条特别容易误伤：文档里写"**不写**「问题不大」"、
 * "比病历更**放心**" 都是合法表述（前者是禁语本身，后者是比较级）。所以命中后再看
 * 前文 8 个字里有没有否定词或比较级——有就放行。不放行的话，这个闸门会在第一次运行就被人关掉。
 */
const EXEMPT_RULES = new Set(['安慰性断言', '严重度断言']);
const SOFT_EXEMPT = /(?:不|没|别|禁|勿|避免|绝不|不会|不许|未|写|说|提|更|最|比较|很|让人|显得)/;

function analyze(rel, src) {
  const problems = [];
  src.split('\n').forEach((line, i) => {
    // 纯注释行不算产品文案（本检查器的说明、开发注释）
    if (/^\s*(?:\/\/|\*|\/\*|<!--)/.test(line)) return;
    for (const [id, re, why] of RULES) {
      const m = line.match(re);
      if (!m) continue;
      if (EXEMPT_RULES.has(id)) {
        const before = line.slice(Math.max(0, m.index - 8), m.index);
        if (SOFT_EXEMPT.test(before)) continue;
      }
      problems.push(`${rel}:${i + 1} [${id}] 命中「${m[0]}」—— ${why}\n    ${line.trim().slice(0, 140)}`);
    }
  });
  return problems;
}

/* --self-test 必须在"没有可见面就跳过"之前处理：自检用内置 fixture，与被检查项目当前阶段无关。 */
if (args.includes('--self-test')) {
  const FIXTURES = [
    ['合法·话题词', '<button>病程与诊断过程</button>', 0],
    ['合法·就医提示', '<h3>什么情况要马上就医</h3>', 0],
    ['合法·否定式免责', '<p>本卡不构成诊断或治疗建议。</p>', 0],
    ['合法·不建议用药', '<li>不建议用药、不调剂量</li>', 0],
    ['非法·断言诊断', `const s = '你已确诊为TTP';`, 1],
    ['非法·病情分级', '<p>病情分级为中度活动</p>', 1],
    ['非法·用药建议', '<li>建议服用秋水仙碱</li>', 1],
    ['非法·可以停药', '<p>可以停药观察</p>', 1],
    ['非法·预后', '<p>预后良好，生存期约 5 年</p>', 1],
    ['非法·安慰性断言', '<p>问题不大，回家休息就行</p>', 1],
    ['非法·严重度断言', '<p>不是立刻危及生命，今天之内见到医生就行</p>', 1],
    ['非法·可以观察', '<p>可以观察一下，暂时不用去医院</p>', 1],
    ['合法·禁语出现在否定语境', '<p>不写「问题不大」「应该没事」这类话</p>', 0],
    ['合法·比较级', '<p>比一份不知道真假的病历更放心</p>', 0],
    ['非法·判定列', `const row = { riskLevel: 'high' };`, 1],
  ];
  let bad = 0;
  for (const [name, src, want] of FIXTURES) {
    const got = analyze('<fixture>', src).length;
    const ok = got === want;
    if (!ok) bad++;
    console.log(`${ok ? '✓' : '✗'} ${name}：期望 ${want} 条，实得 ${got}`);
  }
  console.log(bad ? `✗ 自检失败 ${bad}/${FIXTURES.length}` : `✓ 自检通过 ${FIXTURES.length}/${FIXTURES.length}`);
  process.exit(bad ? 1 : 0);
}

if (!files.length) {
  console.log('· 跳过：没有找到任何可见面文件');
  process.exit(0);
}

const problems = [];
for (const rel of files.sort()) problems.push(...analyze(rel, readFileSync(join(ROOT, rel), 'utf8')));

if (problems.length) {
  console.error('✗ 患者可见文案红线失败：');
  for (const p of problems) console.error('  ' + p);
  console.error('  → 依据 AGENTS.md「七条永不越界的红线」；误报须修订规则并补 --self-test 回归。');
  process.exit(1);
}
console.log(`✓ 文案红线：扫描 ${files.length} 个文件 · ${RULES.length} 条规则 · 0 命中`);
