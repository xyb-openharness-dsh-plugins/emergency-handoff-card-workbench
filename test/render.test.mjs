// 渲染契约：未记录必须如实显示、首屏三件不许各写一套、模板不许漏占位符。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCard, renderHtml, HOT_KEYS, MISSING, DISCLAIMER, CALL_120_BASELINE } from '../engine/render.mjs';
import { FIELDS, fieldsForTier } from '../schema/tier-fields.mjs';
import { validate } from '../engine/validate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TPL = readFileSync(join(ROOT, 'templates', 'handoff-card.html'), 'utf8');
const CARD_SCHEMA = JSON.parse(readFileSync(join(ROOT, 'schema', 'card.schema.json'), 'utf8'));
const load = (n) => JSON.parse(readFileSync(join(ROOT, 'examples', `${n}.profile.json`), 'utf8'));

const EMPTY = { meta: { tier: 'T0' }, identity: { name: '测试' } };

test('空档案出卡：不崩，且每个缺口都渲染成「未记录」而不是留白', () => {
  const card = buildCard(EMPTY);
  const html = renderHtml(card, TPL);
  assert.ok(card.meta.gaps.length > 0);
  const missingRows = card.sections.flatMap((s) => s.rows).filter((r) => r.state === 'missing');
  assert.ok(missingRows.length > 0);
  for (const row of missingRows) assert.equal(row.value, MISSING, `${row.label} 的状态是 missing，值却不是「未记录」`);
  // 每个 missing 行在 HTML 里都出现徽标（悬停可数：hot 区会重复 3 项，所以用 >=）
  const badges = (html.match(/class="na"/g) || []).length;
  assert.ok(badges >= missingRows.length, `未记录徽标 ${badges} 个，少于缺失行 ${missingRows.length} 个`);
  assert.ok(html.includes('未记录'));
});

test('任何一行的 value 都不许是空串（空值必须走 missing 分支）', () => {
  for (const n of ['minimal', 'standard', 'full']) {
    const card = buildCard(load(n));
    for (const s of card.sections) {
      for (const r of s.rows) {
        assert.notEqual(String(r.value).trim(), '', `${n} 的「${r.label}」渲染成了空串`);
        if (r.state === 'filled') assert.notEqual(r.value, MISSING, `${n} 的「${r.label}」标了 filled 却写着未记录`);
      }
    }
  }
});

test('卡面四类呈现互补：身份 + 首屏三件 + 分区 + 就医去向 = 该档全部字段（不重复、不遗漏）', () => {
  for (const n of ['minimal', 'standard', 'full']) {
    const profile = load(n);
    const tier = profile.meta.tier;
    const fields = fieldsForTier(tier);
    const card = buildCard(profile, { now: '2026-11-29T19:40:00+08:00' });

    const identityCount = fields.filter((f) => f.section === 'identity').length;
    const contactCount = fields.filter((f) => f.section === 'contact').length;
    const sectionRows = card.sections.flatMap((s) => s.rows);

    assert.equal(
      identityCount + card.hot.length + sectionRows.length + contactCount,
      fields.length,
      `${n}：身份 ${identityCount} + 首屏 ${card.hot.length} + 分区 ${sectionRows.length} + 就医去向 ${contactCount} ≠ 该档 ${fields.length} 项`,
    );
    // 身份由顶层 identity 承载、就医去向由急救预案右侧承载 —— 都不该再出现在分区里
    assert.ok(!card.sections.some((s) => s.id === 'identity'), `${n}：分区里又出现了一遍身份表`);
    assert.ok(!card.sections.some((s) => s.id === 'contact'), `${n}：分区里又出现了一遍就医去向`);
    const labels = [...card.hot.map((h) => h.label), ...sectionRows.map((r) => r.label)];
    assert.equal(new Set(labels).size, labels.length, `${n}：卡上出现了两个同名行`);
  }
});

test('首屏三件的值与分区同源（同一份数据，不许各算一遍）', () => {
  // 换个角度看：首屏项的 label 必须能在字段表里找到，否则说明有人手写了一份标签
  const fieldLabels = new Set(FIELDS.map((f) => f.label));
  for (const h of buildCard(load('standard')).hot) {
    assert.ok(fieldLabels.has(h.label), `首屏项「${h.label}」不是字段表里的标签`);
  }
});

test('首屏三件固定是过敏 / 抗凝 / 基础病（AGENTS.md 硬规则）', () => {
  const card = buildCard(load('standard'));
  assert.deepEqual(card.hot.map((h) => h.id), ['allergy', 'anticoagulant', 'conditions']);
});

test('身份未经确认时，卡片必须出现警告条', () => {
  const card = buildCard({ meta: { tier: 'T0' }, identity: { name: '测试' } });
  assert.equal(card.identity.name_confirmed, false);
  assert.ok(renderHtml(card, TPL).includes('未完成身份终确认'));

  const confirmed = buildCard({ ...load('minimal') });
  assert.equal(confirmed.identity.name_confirmed, true);
  assert.ok(!renderHtml(confirmed, TPL).includes('未完成身份终确认'));
});

test('模板占位符必须全部替换（漏一个就抛错，不许生成带 {{}} 的卡）', () => {
  const card = buildCard(load('standard'));
  const html = renderHtml(card, TPL);
  assert.equal(html.match(/\{\{[A-Z_]+\}\}/g), null);
  // 反向验证：故意留一个占位符的模板必须抛错
  assert.throws(() => renderHtml(card, TPL + '{{NOT_REPLACED}}'), /未替换的占位符/);
});

test('固定免责与 120 清单每次都在，不依赖档案内容', () => {
  const card = buildCard(EMPTY);
  assert.equal(card.redline.disclaimer, DISCLAIMER);
  assert.deepEqual(card.redline.call_120, CALL_120_BASELINE);
  const html = renderHtml(card, TPL);
  assert.ok(html.includes('不构成诊断或治疗建议'));
  assert.ok(html.includes('立即拨 120'));
});

test('卡片是自包含单文件：无外链脚本、无外链样式、无远程图片', () => {
  const html = renderHtml(buildCard(load('full')), TPL);
  assert.equal(html.match(/<script[^>]+src=/i), null, '不许引入外部脚本');
  assert.equal(html.match(/<link[^>]+rel=["']stylesheet/i), null, '不许引入外部样式表');
  assert.equal(html.match(/<img[^>]+src=["']https?:/i), null, '不许引用远程图片');
  assert.ok(html.includes('<style>'), '样式必须内联');
});

test('三档卡片都符合 card.schema.json', () => {
  for (const n of ['minimal', 'standard', 'full']) {
    const card = buildCard(load(n));
    const r = validate(card, CARD_SCHEMA);
    assert.ok(r.valid, `${n} 的卡片不合契约：\n  ${r.errors.join('\n  ')}`);
  }
});

test('T0 卡片不包含 T1/T2 才有的字段（极简档就该短）', () => {
  const html = renderHtml(buildCard(load('minimal')), TPL);
  for (const later of ['信息提供者', '最近的生命体征', '近期化验', '医生交代过的事']) {
    assert.ok(!html.includes(`>${later}<`), `T0 卡片里混进了 ${later}`);
  }
});

test('红线档位体现在卡面措辞上，且 none 不暗示安全', () => {
  const act = renderHtml(buildCard(load('standard')), TPL);
  assert.ok(act.includes('直接拨 120'));
  const none = renderHtml(buildCard(load('minimal')), TPL);
  assert.ok(none.includes('这不等于安全'));
});

test('watch 档卡面不得判断严重度或预后（评审 P0-3）', () => {
  const watchProfile = {
    meta: { tier: 'T0' },
    identity: { name: '示例·测试', age: 70, sex: '女', verified_at: '2026-11-29T19:00:00+08:00' },
    chief_complaint: { symptom: '发烧一天' },
    vitals: { temp: 38.6 },
    medications: { anticoagulant: '没在吃' },
    allergy: { status: 'none_reported' },
    history: { conditions: ['高血压'] },
  };
  const card = buildCard(watchProfile, { now: '2026-11-29T19:40:00+08:00' });
  assert.equal(card.redflag.level, 'watch');
  const html = renderHtml(card, TPL);
  for (const banned of ['危及生命', '今天之内', '不太严重', '问题不大', '可以观察']) {
    assert.ok(!html.includes(banned), `watch 卡面出现了「${banned}」—— 这是医生才能下的判断`);
  }
  assert.ok(html.includes('尽快就医'));
  assert.ok(html.includes('这不等于安全'));
});

test('身份确认有 7 天时效：沿用旧时间戳必须触发警告（评审 P1-11）', () => {
  const base = load('minimal');
  const fresh = buildCard(base, { now: '2026-11-30T09:00:00+08:00' });
  assert.equal(fresh.identity.name_confirmed, true);

  const stale = buildCard(base, { now: '2026-12-20T09:00:00+08:00' });
  assert.equal(stale.identity.name_confirmed, false, '两周前的确认不能算今天确认过');
  assert.ok(renderHtml(stale, TPL).includes('未完成身份终确认'));

  const noTime = buildCard({ meta: { tier: 'T0' }, identity: { name: '测试' } });
  assert.equal(noTime.identity.name_confirmed, false);
});

test('家属代述必须标注（AGENTS.md 阶段 0 第 3 条）', () => {
  const card = buildCard(load('standard'), { now: '2026-11-29T19:40:00+08:00' });
  assert.ok(card.identity.reporter.includes('代述'), `信息提供者未标注代述：${card.identity.reporter}`);
  const self = buildCard(
    { ...load('minimal'), identity: { ...load('minimal').identity, reporter: '本人', relation: '' } },
    { now: '2026-11-29T19:40:00+08:00' },
  );
  assert.ok(!self.identity.reporter.includes('代述'), '本人陈述不该标代述');
});
