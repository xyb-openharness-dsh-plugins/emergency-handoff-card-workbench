// 急诊沟通卡 · 极简 JSON-Schema 校验器（零依赖）
//
// 为什么手写而不用 ajv：本仓 `dependencies` 必须为空 —— 用户拿到的应该是一个
// 双击就能用的文件夹，不是要先装 node_modules 的工程。我们只用到 draft-07 的
// 一个小切片（type / required / enum / items / properties / additionalProperties /
// minimum / maximum / minItems），一百行写得完，而且报错信息可以说人话。

/** 单个值的类型判定。 */
function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (Number.isInteger(v)) return 'integer';
  return typeof v; // 'string' | 'number' | 'boolean' | 'object'
}

function matchesType(v, want) {
  const actual = typeOf(v);
  const wants = Array.isArray(want) ? want : [want];
  return wants.some((w) => {
    if (w === actual) return true;
    if (w === 'number' && actual === 'integer') return true; // integer 是 number 的子集
    return false;
  });
}

/**
 * 校验。
 * @returns {{valid:boolean, errors:string[]}}
 */
export function validate(data, schema, path = '$') {
  const errors = [];

  if (schema.type !== undefined && !matchesType(data, schema.type)) {
    errors.push(`${path}：类型应为 ${[].concat(schema.type).join('|')}，实际是 ${typeOf(data)}`);
    return { valid: false, errors }; // 类型都不对，再查下级没有意义
  }

  if (schema.enum && !schema.enum.includes(data)) {
    errors.push(`${path}：取值必须是 ${schema.enum.map((x) => JSON.stringify(x)).join(' / ')} 之一，实际是 ${JSON.stringify(data)}`);
  }

  if (typeof data === 'number') {
    if (schema.minimum !== undefined && data < schema.minimum) errors.push(`${path}：${data} 小于最小允许值 ${schema.minimum}`);
    if (schema.maximum !== undefined && data > schema.maximum) errors.push(`${path}：${data} 大于最大允许值 ${schema.maximum}`);
  }

  if (Array.isArray(data)) {
    if (schema.minItems !== undefined && data.length < schema.minItems) {
      errors.push(`${path}：至少要有 ${schema.minItems} 项，实际 ${data.length} 项`);
    }
    if (schema.items) data.forEach((item, i) => errors.push(...validate(item, schema.items, `${path}[${i}]`).errors));
  }

  if (data && typeof data === 'object' && !Array.isArray(data)) {
    for (const key of schema.required || []) {
      if (data[key] === undefined) errors.push(`${path}：缺少必填字段「${key}」`);
    }
    const props = schema.properties || {};
    for (const [key, value] of Object.entries(data)) {
      if (props[key]) {
        errors.push(...validate(value, props[key], `${path}.${key}`).errors);
      } else if (schema.additionalProperties === false) {
        errors.push(`${path}：出现了契约里没有的字段「${key}」（additionalProperties: false）`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/** 校验一张已解析的 schema 对象。 */
export function validateWith(data, schema) {
  return validate(data, schema);
}
