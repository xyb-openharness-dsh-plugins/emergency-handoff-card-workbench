// IO 契约一致性：schema、示例、字段表、渲染器四者不许各自漂移。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../engine/validate.mjs';
import { FIELDS } from '../schema/tier-fields.mjs';
import { buildCard, MISSING } from '../engine/render.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROFILE_SCHEMA = JSON.parse(readFileSync(join(ROOT, 'schema', 'profile.schema.json'), 'utf8'));

const examples = { minimal: 'T0', standard: 'T1', full: 'T2' };

test('三套示例都符合 profile.schema.json，且 meta.tier 与文件名约定一致', () => {
  for (const [name, tier] of Object.entries(examples)) {
    const p = JSON.parse(readFileSync(join(ROOT, 'examples', `${name}.profile.json`), 'utf8'));
    const r = validate(p, PROFILE_SCHEMA);
    assert.ok(r.valid, `${name} 不合契约：\n  ${r.errors.join('\n  ')}`);
    assert.equal(p.meta.tier, tier, `${name} 的 meta.tier 应为 ${tier}`);
    assert.equal(p.synthetic, true, `${name} 必须标 synthetic:true —— 示例档案不许冒充真实病例`);
  }
});

test('示例里出现的每个字段路径都被 profile.schema.json 声明过（契约之外的字段不许凭空出现）', () => {
  // 允许集合从 schema 派生，而不是从字段表派生：
  //   schema 管「结构上允许什么」，字段表管「哪些必录、怎么问」。两者职责不同。
  const allowed = new Set();
  const collect = (node, prefix) => {
    if (!node || typeof node !== 'object') return;
    for (const [k, sub] of Object.entries(node.properties || {})) {
      const path = prefix ? `${prefix}.${k}` : k;
      allowed.add(path);
      collect(sub, path);
    }
    if (node.items) collect(node.items, prefix);
  };
  collect(PROFILE_SCHEMA, '');

  const problems = [];
  const walk = (obj, prefix = '') => {
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (prefix === '' && ['meta', 'synthetic'].includes(k)) continue;
      if (!allowed.has(path) && ![...allowed].some((x) => x.startsWith(path + '.'))) {
        problems.push(path);
        continue;
      }
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, path);
    }
  };
  for (const name of Object.keys(examples)) walk(JSON.parse(readFileSync(join(ROOT, 'examples', `${name}.profile.json`), 'utf8')));
  assert.deepEqual(problems, [], `示例里出现了 schema 没声明的字段：${problems.join('、')}`);
});

test('字段表里的每个 key 都能在 profile.schema.json 找到对应位置（防止两处漂移）', () => {
  const allowed = new Set();
  const collect = (node, prefix) => {
    if (!node || typeof node !== 'object') return;
    for (const [k, sub] of Object.entries(node.properties || {})) {
      const path = prefix ? `${prefix}.${k}` : k;
      allowed.add(path);
      collect(sub, path);
    }
  };
  collect(PROFILE_SCHEMA, '');
  const missing = FIELDS.map((f) => f.key).filter((k) => !allowed.has(k));
  assert.deepEqual(missing, [], `字段表里有、schema 里没有：${missing.join('、')}`);
});

test('渲染器为每个字段都准备了格式化器（没有就是会静默显示未记录）', () => {
  // 通过"全填一遍"来反推：每个字段如果都有格式化器，就不该出现「值已填但渲染成未记录」
  const full = {};
  for (const f of FIELDS) {
    const parts = f.key.split('.');
    let o = full;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]] ??= {};
    o[parts[parts.length - 1]] = '占位值';
  }
  full.meta = { tier: 'T2' };
  full.allergy = { status: 'known', items: ['示例'] };
  full.vitals = { sbp: 120, hr: 70 };
  full.labs = { date: '2026-01-01', values: [{ item: '血红蛋白', value: '120 g/L' }] };
  const card = buildCard(full);
  const stuck = card.sections.flatMap((s) => s.rows).filter((r) => r.value === MISSING);
  assert.deepEqual(stuck, [], `这些字段有值却渲染成了未记录（缺格式化器）：${stuck.map((s) => s.label).join('、')}`);
});

test('仓库里的文本文件一律 UTF-8 无 BOM（Windows 上写文件很容易带 BOM）', () => {
  const EXTS = new Set(['.mjs', '.js', '.json', '.md', '.html', '.css', '.yaml', '.yml', '.txt']);
  const skip = new Set(['node_modules', '.git', 'out', 'dist']);
  const bad = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(name.name)) continue;
      const full = join(dir, name.name);
      if (name.isDirectory()) walk(full);
      else if (EXTS.has(extname(name.name))) {
        const buf = readFileSync(full);
        if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) bad.push(full.replace(ROOT, '.'));
      }
    }
  };
  walk(ROOT);
  assert.deepEqual(bad, [], `这些文件带 BOM，中文首行可能乱码：${bad.join(', ')}`);
});

test('所有 JSON 文件都能被解析（坏一个就会在用户机器上炸）', () => {
  const skip = new Set(['node_modules', '.git', 'out']);
  const walk = (dir) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(name.name)) continue;
      const full = join(dir, name.name);
      if (name.isDirectory()) walk(full);
      else if (extname(name.name) === '.json') {
        assert.doesNotThrow(() => JSON.parse(readFileSync(full, 'utf8')), `${full} 不是合法 JSON`);
      }
    }
  };
  walk(ROOT);
});
