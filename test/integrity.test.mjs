// 完整性引擎边界测试：分数不许骗人（脚手架 35 号）
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkIntegrity, isFilled } from '../engine/integrity.mjs';

const T0_FULL = {
  meta: { tier: 'T0' },
  identity: { name: '张三', age: 74, sex: '女' },
  chief_complaint: { symptom: '黑便两天', onset: '前天晚上' },
  medications: { anticoagulant: ['利伐沙班 20mg qd'] },
  allergy: { status: 'known', items: ['青霉素'] },
  history: { conditions: ['高血压'] },
};

test('空档案：0 分，缺口数 = 该档字段数', () => {
  const r = checkIntegrity({}, 'T0');
  assert.equal(r.score_percent, 0);
  assert.equal(r.total, 8);
  assert.equal(r.gaps.length, 8);
});

test('T0 全填：100 分且无缺口', () => {
  const r = checkIntegrity(T0_FULL);
  assert.equal(r.score_percent, 100);
  assert.deepEqual(r.gaps, []);
});

test('unknown 与各种「不知道」写法都不算已填', () => {
  for (const token of ['unknown', '未记录', '不知道', '不清楚', '记不清', '未测', '']) {
    assert.equal(isFilled(token), false, `「${token}」不应算已填`);
  }
});

test('明确否认是有效信息：「没在吃抗凝药」算已填', () => {
  assert.equal(isFilled('没在吃抗凝药'), true);
  assert.equal(isFilled('没有'), true);
});

test('空数组 / 空对象不算已填（结构占位不是数据）', () => {
  assert.equal(isFilled([]), false);
  assert.equal(isFilled({}), false);
  assert.equal(isFilled({ date: '', values: [] }), false);
});

test('Number(null)===0 陷阱：null 不能被判成已填', () => {
  assert.equal(isFilled(null), false);
  assert.equal(isFilled(undefined), false);
  assert.equal(isFilled(0), true); // 0 本身是真实测量值（如体温不会，但数值语义上合法）
});

test('allergy 三态：known/none_reported 算已问，unknown 不算', () => {
  assert.equal(isFilled({ status: 'known', items: ['青霉素'] }), true);
  assert.equal(isFilled({ status: 'none_reported', items: [] }), true);
  assert.equal(isFilled({ status: 'unknown' }), false);
});

test('说「有过敏」但说不出对什么过敏 → 不算已填（评审 P1-12）', () => {
  assert.equal(isFilled({ status: 'known', items: [] }), false);
  assert.equal(isFilled({ status: 'known', items: ['', '  '] }), false);
  const r = checkIntegrity({ meta: { tier: 'T0' }, identity: { name: 'x' }, allergy: { status: 'known', items: [] } }, 'T0');
  assert.ok(r.gaps.includes('药物过敏史'), '卡面会写「未记录」，计分就必须也算未填，两处不能不一致');
});

test('vitals 只有测量时间、没有数值 → 不算量过（评审 P1-12）', () => {
  assert.equal(isFilled({ measured_at: '今天 8 点' }), false);
  assert.equal(isFilled({ measured_at: '今天 8 点', sbp: 150 }), true);
});

test('vitals 只要有一个真实数值就算已填，全空则不算', () => {
  assert.equal(isFilled({ sbp: 150 }), true);
  assert.equal(isFilled({ sbp: '', hr: 'unknown' }), false);
});

test('跨档不混算：同一份 T0 档案在 T1 档得分必然 < 100', () => {
  const t0 = checkIntegrity(T0_FULL, 'T0');
  const t1 = checkIntegrity(T0_FULL, 'T1');
  assert.equal(t0.score_percent, 100);
  assert.ok(t1.score_percent < 100, 'T1 档同一份档案不可能满分');
  assert.equal(t1.total, 12);
});

test('阶梯反映每档完成度，并指出升档还差几项', () => {
  const r = checkIntegrity(T0_FULL, 'T0');
  assert.equal(r.ladder.length, 3);
  assert.deepEqual(r.ladder.map((l) => l.total), [8, 12, 20]);
  assert.equal(r.next_tier, 'T1');
  assert.equal(r.next_tier_gaps.length, 4); // T1 新增 4 项，T0 档案一项都没有
});

test('百分比取整不会超过 100，也不会小于 0', () => {
  const r = checkIntegrity(T0_FULL, 'T0');
  assert.ok(r.score_percent >= 0 && r.score_percent <= 100);
  assert.equal(r.filled, r.details.filter((d) => d.filled).length);
});
