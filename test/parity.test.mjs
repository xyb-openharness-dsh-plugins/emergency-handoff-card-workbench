// 文档 ↔ 引擎同源：给 AI 的那份说明书里写的每一条判据，都必须是引擎里真的有的东西。
//
// 反过来的失败长这样：引擎把 TEMP_FEVER 改成 38.0，文档还写着 38.3 ——
// 模型照文档判、代码照自己判，两条路径给出不同档位，而没有任何一处报错。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULES, THRESHOLDS, classify } from '../engine/redflags.mjs';
import { buildCard, renderHtml } from '../engine/render.mjs';
import { FIELDS } from '../schema/tier-fields.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEPLOY = readFileSync(join(ROOT, 'DEPLOY.md'), 'utf8');
const levelOf = (p) => classify({ identity: { name: '测试' }, ...p }).level;
const idsOf = (p) => classify({ identity: { name: '测试' }, ...p }).items.map((i) => i.id);

/** 每条规则最少一个能触发它的档案。新增规则而不补样例，这里会红。 */
const FIXTURES = {
  'act-consciousness': { chief_complaint: { symptom: '早上叫不醒，一直昏睡' } },
  'act-stroke': { chief_complaint: { symptom: '突然口角歪斜，一侧手脚无力' } },
  'act-chest-pain': { chief_complaint: { symptom: '胸痛持续不缓解' } },
  'act-dyspnea': { chief_complaint: { symptom: '喘不上气，口唇发紫' } },
  'act-bleeding': { chief_complaint: { symptom: '解黑便两次，像柏油' } },
  'act-thunderclap': { chief_complaint: { symptom: '突然剧烈头痛，爆炸样' } },
  'act-seizure': { chief_complaint: { symptom: '抽搐了一次，口吐白沫' } },
  'act-head-trauma-on-anticoagulant': {
    chief_complaint: { symptom: '跌倒撞到头' },
    medications: { anticoagulant: ['利伐沙班 20mg qd'] },
  },
  'act-bp-crisis-symptomatic': { vitals: { sbp: 190 }, chief_complaint: { symptom: '头痛' } },
  'watch-fever': { vitals: { temp: 38.5 } },
  'watch-bp-crisis-asymptomatic': { vitals: { dbp: 115 }, chief_complaint: { symptom: '没什么特别' } },
  'watch-tachycardia': { vitals: { hr: 130 } },
  'watch-bradycardia': { vitals: { hr: 45 } },
  'watch-hypoxia': { vitals: { spo2: 90 } },
  'watch-hypoglycemia': { vitals: { glucose: 3.2 } },
  'watch-hyperglycemia': { vitals: { glucose: 20.1 } },
  'watch-fall': { chief_complaint: { symptom: '昨晚在卫生间摔了一跤' }, medications: { anticoagulant: '没在吃' } },
};

test('每条红线规则都有可复现样例（新增规则不补样例就红）', () => {
  const covered = new Set(Object.keys(FIXTURES));
  const all = new Set(RULES.map((r) => r.id));
  const missing = [...all].filter((id) => !covered.has(id));
  assert.deepEqual(missing, [], `这些规则没有测试样例，等于永远不会有人发现它坏了：${missing.join('、')}`);
  const extra = [...covered].filter((id) => !all.has(id));
  assert.deepEqual(extra, [], `样例引用了不存在的规则 id：${extra.join('、')}`);
});

test('每个样例都能真的触发它对应的那条规则', () => {
  for (const [id, profile] of Object.entries(FIXTURES)) {
    assert.ok(idsOf(profile).includes(id), `${id} 的样例没触发它自己（说明规则写错了或样例不够具体）`);
  }
});

test('DEPLOY.md 里有每个字段的问法（AI 照着问得出来）', () => {
  const missing = FIELDS.filter((f) => !DEPLOY.includes(f.ask.replace(/\*\*/g, '').trim())).map((f) => f.label);
  assert.deepEqual(missing, [], `DEPLOY.md 缺这些字段的问法：${missing.join('、')}`);
});

test('DEPLOY.md 里有每条红线规则的判据（AI 照着判得出来）', () => {
  const missing = RULES.filter((r) => !DEPLOY.includes(r.match.replace(/\*\*/g, '').replace(/\|/g, '／').trim())).map((r) => r.id);
  assert.deepEqual(missing, [], `DEPLOY.md 缺这些规则的判据：${missing.join('、')}`);
});

test('关键词型规则的 match 由 keywords 派生（文档与代码不会各写一份）—— 评审 P1-7', () => {
  for (const rule of RULES) {
    if (!rule.keywords?.length) continue;
    assert.ok(rule.match.includes('（关键词：'), `${rule.id} 的 match 没有派生关键词表`);
    for (const kw of rule.keywords) {
      assert.ok(rule.match.includes(kw), `${rule.id} 的 keywords 里有「${kw}」，但 match 里没有 —— 文档会漏掉这个说法`);
    }
  }
  // 反向：DEPLOY 确实把关键词表印出来了（派生之后自动同步）
  for (const rule of RULES) {
    if (!rule.keywords?.length) continue;
    assert.ok(DEPLOY.includes(rule.keywords[0]), `DEPLOY 没印 ${rule.id} 的关键词`);
  }
});

test('DEPLOY.md 里的阈值数字与代码逐字一致', () => {
  for (const [key, value] of Object.entries(THRESHOLDS)) {
    assert.ok(DEPLOY.includes(`${key} | ${value}`), `DEPLOY.md 的阈值表里没有 ${key}=${value}（改了常量忘了重新生成？）`);
  }
});

test('DEPLOY.md 声明了三个档位的必录字段数', () => {
  for (const n of ['8', '12', '20']) assert.ok(DEPLOY.includes(`T${'012'[['8', '12', '20'].indexOf(n)]}=${n}`), `DEPLOY.md 没写 T 档字段数 ${n}`);
});

/* ── 路径 A 的硬证据：AI 抄的那份模板，我们自己能跑通 ──────────────
   这是"给了模板但跑不通"与"给了模板且可验证"的唯一分界线。
   如果哪天有人只在 templates/card-inline.html 里改了占位符、忘了同步渲染器，
   这条会立刻红——而不是等到某个家属在急诊走廊上发现卡片是空的。 */
test('DEPLOY.md 内嵌的 HTML 模板可被同一渲染器跑通（路径 A 不断链）', () => {
  const blocks = DEPLOY.match(/```html\n([\s\S]*?)```/g) || [];
  assert.equal(blocks.length, 1, 'DEPLOY.md 里应当有且仅有一个内嵌 HTML 模板');
  const embedded = blocks[0].replace(/^```html\n/, '').replace(/```$/, '');

  const card = buildCard(JSON.parse(readFileSync(join(ROOT, 'examples', 'standard.profile.json'), 'utf8')), {
    now: '2026-11-29T19:40:00+08:00',
  });
  let html;
  assert.doesNotThrow(() => {
    html = renderHtml(card, embedded);
  }, '内嵌模板里有渲染器不认识的占位符，照着抄的 AI 会输出一张缺块的卡');

  for (const must of ['急诊沟通卡', '未记录', '120', '不构成诊断或治疗建议', '信息缺口']) {
    assert.ok(html.includes(must), `渲染结果里缺「${must}」——模板没把这个区块留出来`);
  }
  assert.ok(!html.includes('{{'), '渲染后仍有未替换的占位符');
});
