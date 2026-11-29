// 字段分级表自检：三档的包含关系与基数，"文档说 8 项、代码按 12 项算分"这类漂移必须能被抓住。
import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, TIERS, TIER_META, fieldsForTier, keysForTier } from '../schema/tier-fields.mjs';

test('三档基数固定为 8 / 12 / 20（改数字必须同步改 SPEC 与 README）', () => {
  assert.equal(fieldsForTier('T0').length, 8);
  assert.equal(fieldsForTier('T1').length, 12);
  assert.equal(fieldsForTier('T2').length, 20);
  for (const t of TIERS) assert.equal(TIER_META[t].fields, fieldsForTier(t).length, `${t} 的 TIER_META.fields 与真实字段数不一致`);
});

test('层级单调：T1 ⊇ T0，T2 ⊇ T1', () => {
  const t0 = new Set(keysForTier('T0'));
  const t1 = new Set(keysForTier('T1'));
  const t2 = new Set(keysForTier('T2'));
  for (const k of t0) assert.ok(t1.has(k), `T0 字段 ${k} 没有出现在 T1`);
  for (const k of t1) assert.ok(t2.has(k), `T1 字段 ${k} 没有出现在 T2`);
  assert.ok(t2.size > t1.size && t1.size > t0.size);
});

test('每个字段都能被问到、且写清了为什么问', () => {
  const keys = new Set();
  for (const f of FIELDS) {
    assert.ok(f.key, '字段缺 key');
    assert.ok(!keys.has(f.key), `字段 key 重复：${f.key}`);
    keys.add(f.key);
    for (const k of ['label', 'tier', 'section', 'ask', 'guide', 'why']) {
      assert.ok(f[k] && String(f[k]).trim().length > 0, `${f.key} 缺 ${k}`);
    }
    assert.ok(TIERS.includes(f.tier), `${f.key} 的 tier 非法：${f.tier}`);
    // 「别问严重不严重」是本产品的核心问法纪律，问句里出现即视为回归
    assert.ok(!/严重不严重|严不严重/.test(f.ask), `${f.key} 的问法是模糊的：「${f.ask}」`);
  }
});

test('T0 必须包含抗凝与过敏（急诊最高优先级两项）', () => {
  const t0 = keysForTier('T0');
  assert.ok(t0.includes('medications.anticoagulant'), 'T0 必须问抗凝药');
  assert.ok(t0.includes('allergy'), 'T0 必须问过敏史');
});

test('非法档位必须抛错而不是静默降级', () => {
  assert.throws(() => fieldsForTier('T9'), /未知档位/);
});
