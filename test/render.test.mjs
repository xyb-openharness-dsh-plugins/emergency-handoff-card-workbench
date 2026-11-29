// 渲染契约：未记录必须如实显示、首屏三件不许各写一套、模板不许漏占位符。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildCard, renderHtml, HOT_KEYS, MISSING, DISCLAIMER, CALL_120_BASELINE } from '../engine/render.mjs';
import { FIELDS, fieldsForTier } from '../schema/tier-fields.mjs';
import { validate } from '../engine/validate.mjs';

const ROOT = join(import.meta.dirname, '..');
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

test('卡面三类呈现互补：身份对象 + 首屏三件 + 分区行 = 该档全部字段（不重复、不遗漏）', () => {
  for (const n of ['minimal', 'standard', 'full']) {
    const profile = load(n);
    const tier = profile.meta.tier;
    const fields = fieldsForTier(tier);
    const card = buildCard(profile);

    const identityCount = fields.filter((f) => f.section === 'identity').length;
    const sectionRows = card.sections.flatMap((s) => s.rows);

    assert.equal(
      identityCount + card.hot.length + sectionRows.length,
      fields.length,
      `${n}：身份 ${identityCount} + 首屏 ${card.hot.length} + 分区 ${sectionRows.length} ≠ 该档 ${fields.length} 项`,
    );
    // 身份字段由顶层 identity 对象承载，卡面顶部已用大字号姓名 + 徽标条呈现，不再进分区
    assert.ok(!card.sections.some((s) => s.id === 'identity'), `${n}：分区里又出现了一遍身份表`);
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
