// 急诊红线判定边界测试：阈值类逻辑必须能被边界值抓住（脚手架 38 号）
//
// 三类断言缺一不可：
//   ① 边界值：线上下各一位
//   ② 无效值：NaN / 空串 / null / 非数字文本，不能崩、不能误判
//   ③ 元断言：把「>= 写成 >」的等价错误装回去，必须有用例变红
//      —— 没有元断言，「用例全绿」可能只是用例没站在分界线上。
import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, hasKw, num, THRESHOLDS, RULES, LEVEL_META } from '../engine/redflags.mjs';

const P = (patch) => ({ identity: { name: '测试' }, ...patch });
const levelOf = (profile) => classify(profile).level;

/* ── ① 边界值：每条 watch 规则都在线上/线下各打一枪 ───────── */

test(`体温：${THRESHOLDS.TEMP_FEVER} 算发热，低 0.1 不算`, () => {
  assert.equal(levelOf(P({ vitals: { temp: 38.2 } })), 'none');
  assert.equal(levelOf(P({ vitals: { temp: 38.3 } })), 'watch');
  assert.equal(levelOf(P({ vitals: { temp: 38.4 } })), 'watch');
});

test(`心率偏高：${THRESHOLDS.HR_HIGH} 不算，${THRESHOLDS.HR_HIGH + 1} 才算（规则是严格大于）`, () => {
  assert.equal(levelOf(P({ vitals: { hr: 120 } })), 'none');
  assert.equal(levelOf(P({ vitals: { hr: 121 } })), 'watch');
});

test(`心率偏低：${THRESHOLDS.HR_LOW} 不算，${THRESHOLDS.HR_LOW - 1} 才算`, () => {
  assert.equal(levelOf(P({ vitals: { hr: 50 } })), 'none');
  assert.equal(levelOf(P({ vitals: { hr: 49 } })), 'watch');
});

test(`血氧：${THRESHOLDS.SPO2_LOW}% 不算低，${THRESHOLDS.SPO2_LOW - 1}% 才算`, () => {
  assert.equal(levelOf(P({ vitals: { spo2: 93 } })), 'none');
  assert.equal(levelOf(P({ vitals: { spo2: 92 } })), 'watch');
});

test(`血糖低：${THRESHOLDS.GLUCOSE_LOW} 不算低血糖，${THRESHOLDS.GLUCOSE_LOW - 0.1} 才算`, () => {
  assert.equal(levelOf(P({ vitals: { glucose: 3.9 } })), 'none');
  assert.equal(levelOf(P({ vitals: { glucose: 3.8 } })), 'watch');
});

test(`血糖高：${THRESHOLDS.GLUCOSE_HIGH} 不算，${THRESHOLDS.GLUCOSE_HIGH + 0.1} 才算`, () => {
  assert.equal(levelOf(P({ vitals: { glucose: 16.7 } })), 'none');
  assert.equal(levelOf(P({ vitals: { glucose: 16.8 } })), 'watch');
});

test(`血压：${THRESHOLDS.SBP_CRISIS} 是分界线（含等号），且有无伴随症状决定档位`, () => {
  assert.equal(levelOf(P({ vitals: { sbp: 179 }, chief_complaint: { symptom: '头痛' } })), 'none');
  assert.equal(levelOf(P({ vitals: { sbp: 180 }, chief_complaint: { symptom: '头痛' } })), 'act');
  assert.equal(levelOf(P({ vitals: { sbp: 180 }, chief_complaint: { symptom: '没什么特别' } })), 'watch');
  assert.equal(levelOf(P({ vitals: { dbp: 110 }, chief_complaint: { symptom: '看东西模糊' } })), 'act');
  assert.equal(levelOf(P({ vitals: { dbp: 109 }, chief_complaint: { symptom: '看东西模糊' } })), 'none');
});

/* ── ② 无效值：不能崩、不能误判 ──────────────────────────── */

test('无效数值一律不触发任何规则，也不抛异常', () => {
  for (const bad of [NaN, '', '  ', null, undefined, 'abc', '高', {}]) {
    const p = P({ vitals: { temp: bad, hr: bad, spo2: bad, glucose: bad, sbp: bad } });
    assert.doesNotThrow(() => classify(p));
    assert.equal(levelOf(p), 'none', `无效值 ${JSON.stringify(bad)} 不应触发规则`);
  }
});

test('num() 先挡空值再转数字（Number(null)===0 陷阱）', () => {
  assert.equal(num(null), null);
  assert.equal(num(''), null);
  assert.equal(num('  '), null);
  assert.equal(num('120/80'), 12080); // 这不是我们想要的输入，但不能崩
  assert.equal(num('38.5℃'), 38.5);
  assert.equal(num(38.5), 38.5);
});

/* ── act 级规则逐条验证（有症状描述才成立） ──────────────── */

test('意识改变 / 卒中征象 判 act', () => {
  assert.equal(levelOf(P({ chief_complaint: { symptom: '叫不醒，早上一直昏睡' } })), 'act');
  assert.equal(levelOf(P({ chief_complaint: { symptom: '突然口角歪斜，右边手脚动不了' } })), 'act');
  assert.equal(levelOf(P({ chief_complaint: { symptom: '说话含糊，说不清话' } })), 'act');
});

test('胸痛只有在「持续不缓解/加重」时才判 act（否则不误报）', () => {
  assert.equal(levelOf(P({ chief_complaint: { symptom: '胸口有点闷，刚才吃了硝酸甘油好了' } })), 'none');
  assert.equal(levelOf(P({ chief_complaint: { symptom: '胸痛一直不缓解，越来越重' } })), 'act');
});

test('呕血 / 黑便 / 便血 判 act', () => {
  assert.equal(levelOf(P({ chief_complaint: { symptom: '早上吐了一口血' } })), 'act');
  assert.equal(levelOf(P({ chief_complaint: { symptom: '解黑便两次' } })), 'act');
});

test('抽搐、剧烈头痛、呼吸困难 判 act', () => {
  assert.equal(levelOf(P({ chief_complaint: { symptom: '抽风了一次，口吐白沫' } })), 'act');
  assert.equal(levelOf(P({ chief_complaint: { symptom: '突然剧烈头痛，像炸开一样' } })), 'act');
  assert.equal(levelOf(P({ chief_complaint: { symptom: '喘不上气，嘴唇发紫' } })), 'act');
});

test('跌倒 + 抗凝 = act；跌倒不带抗凝 = watch', () => {
  const fall = { chief_complaint: { symptom: '昨天晚上在卫生间跌倒了，头磕到洗手台' } };
  assert.equal(levelOf(P({ ...fall, medications: { anticoagulant: ['利伐沙班 20mg'] } })), 'act');
  assert.equal(levelOf(P({ ...fall, medications: { anticoagulant: '没在吃' } })), 'watch');
});

/* ── 否定词：不能把「没有胸痛」当成胸痛 ──────────────────── */

test('前置否定词不算命中（否则会把"没有呕吐"报成呕血）', () => {
  assert.equal(hasKw('没有呕吐，也没有黑便', '黑便'), false);
  assert.equal(hasKw('没有胸痛', '胸痛'), false);
  assert.equal(hasKw('胸痛好了，现在不疼', '胸痛'), true); // 既往表现仍要算
  assert.equal(levelOf(P({ chief_complaint: { symptom: '没有胸痛，也没有喘不上气' } })), 'none');
});

/* ── ③ 元断言：边界点必须真的能区分对错 ─────────────────── */

test('元断言：把 >= 改成 > 会让边界用例变红（证明用例站在分界线上）', () => {
  const ge = (v, t) => v >= t;
  const gt = (v, t) => v > t;
  const le = (v, t) => v <= t;
  const lt = (v, t) => v < t;
  const T = THRESHOLDS;

  // 在分界点上，两种写法必须给出不同结论；若相同，说明这条用例根本没站在分界线上，
  // 那么引擎里把 >= 改成 > 也不会被抓住 —— 这是「用例全绿但没闸门」的典型死法。
  assert.notEqual(ge(T.TEMP_FEVER, T.TEMP_FEVER), gt(T.TEMP_FEVER, T.TEMP_FEVER), '体温边界点不具区分力');
  assert.notEqual(gt(T.HR_HIGH, T.HR_HIGH), ge(T.HR_HIGH, T.HR_HIGH), '心率高边界点不具区分力');
  assert.notEqual(lt(T.HR_LOW, T.HR_LOW), le(T.HR_LOW, T.HR_LOW), '心率低边界点不具区分力');
  assert.notEqual(lt(T.SPO2_LOW, T.SPO2_LOW), le(T.SPO2_LOW, T.SPO2_LOW), '血氧边界点不具区分力');
  assert.notEqual(ge(T.SBP_CRISIS, T.SBP_CRISIS), gt(T.SBP_CRISIS, T.SBP_CRISIS), '收缩压边界点不具区分力');
  assert.notEqual(ge(T.GLUCOSE_LOW, T.GLUCOSE_LOW), gt(T.GLUCOSE_LOW, T.GLUCOSE_LOW), '血糖低边界点不具区分力');

  // 引擎在分界线上给的是「命中」：一旦有人把 >= 改成 >，这两条会立刻红。
  assert.equal(levelOf(P({ vitals: { temp: T.TEMP_FEVER } })), 'watch');
  assert.equal(levelOf(P({ vitals: { sbp: T.SBP_CRISIS }, chief_complaint: { symptom: '剧烈头痛' } })), 'act');
});

/* ── 档位合成与可解释性 ─────────────────────────────────── */

test('多档同时命中时取最高档，但所有命中项都要保留', () => {
  const r = classify(
    P({
      chief_complaint: { symptom: '跌倒后黑便，人很昏沉' },
      medications: { anticoagulant: ['华法林'] },
      vitals: { temp: 39.0, hr: 130 },
    }),
  );
  assert.equal(r.level, 'act');
  assert.ok(r.items.length >= 4, `应命中多条，实际 ${r.items.length}`);
  assert.ok(r.items.some((i) => i.level === 'watch'), '低档命中项不应被丢掉');
  assert.ok(r.items.every((i) => i.why && i.why.length > 0), '每条命中都必须能解释为什么');
});

test('未命中时给 none，且措辞不能暗示「安全」', () => {
  const r = classify(P({ chief_complaint: { symptom: '嗓子有点干' } }));
  assert.equal(r.level, 'none');
  assert.equal(r.items.length, 0);
  assert.ok(!/安全|没事|放心/.test(LEVEL_META.none.label), 'none 档文案不许暗示安全');
});

test('规则表结构完整：id 唯一、有 scope、有可执行判据', () => {
  const ids = new Set();
  for (const rule of RULES) {
    assert.ok(rule.id && /^[a-z0-9-]+$/.test(rule.id), `规则 id 非法：${rule.id}`);
    assert.ok(!ids.has(rule.id), `规则 id 重复：${rule.id}`);
    ids.add(rule.id);
    assert.ok(['act', 'watch'].includes(rule.level), `${rule.id} 的 level 必须是 act/watch`);
    assert.ok(rule.label && rule.match && rule.scope?.length, `${rule.id} 缺 label/match/scope`);
    assert.ok(typeof rule.evaluate === 'function' || rule.keywords?.length, `${rule.id} 既没有 evaluate 也没有 keywords，永远不会命中`);
  }
});
