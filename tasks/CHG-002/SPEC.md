# CHG-002 · SPEC：返修实施口径

- **status**: approved
- **version**: 1.0
- **date**: 2026-11-29
- **关联 PRD**: `tasks/CHG-002/PRD.md`

## 1. 独占文件（本轮只改这些）

```
engine/redflags.mjs       否定窗口 / 口语词表 / match 派生 / num() 拒绝 '120/80'
engine/render.mjs         watch 文案 / name_confirmed 时效 / 代述标注 / none summary / vitals 斜杠
engine/integrity.mjs      allergy known 空 items / vitals 只有 measured_at
templates/card-inline.html 补齐渲染器输出的 class（.kv-row/.warn-band/.redflag…）
templates/deploy.template.md 块级填法 + 条件占位符约定
scripts/build-deploy.mjs  内嵌 120 原文 / 区间词表推导 match / 档位标签「新增 N 项」
scripts/check-sensitive.mjs --history 实装 / 自检样例换成虚构医院
scripts/check-selfcontained.mjs 新增
scripts/check-wording.mjs 新增「严重度/预后委婉断言」规则
scripts/check-io.mjs      模板 class 覆盖断言
package.json              check 链接入 check-selfcontained；scripts.demo:all
test/*.test.mjs           返修断言
examples/*.json           姓名改 张三/李四/王五
docs/RED-FLAGS.md         血糖边界与代码一致
docs/DESIGN-DECISIONS.md  处置表述与断言数
README.md / AGENTS.md     隐私话术、npm install、断言数
tasks/CHG-001/*           档位数字与缺失文件引用更正
schema/*.json             gaps 字段、可选 meta
```

## 2. 关键实现口径

### 2.1 否定窗口（G1）

```
NEGATIONS = ['没有','没','未见','未','无','否认','排除','不伴']
窗口 = 关键词前 3 个字符
```

去掉单字「不」：它把「我不舒服，胸痛」误判成否定。`没有/未见/无` 已覆盖真实否定。
**正则分支（patterns）必须走同一套否定判定**——这是 P0-5 的根因。

### 2.2 口语词表与 match 派生（G2/G6）

关键词型规则的 `match` 不再手写，改为：

```
match = `${人读的一句话}（关键词：a、b、c）`
```

由 `keywords` 拼出，保证「文档说到的说法」与「代码覆盖的说法」是同一份数据。
`test/parity.test.mjs` 断言 `DEPLOY.md` 里每条关键词都出现。

### 2.3 卡面措辞（G3）

`watch` 档只允许说「尽快就医或复测」与「这不等于安全」。
**禁止**任何含「危及生命 / 不严重 / 问题不大 / 可以观察」的判断。
`check-wording.mjs` 新增一条规则，且 `--self-test` 必须能红。

### 2.4 路径 A 的块级说明（G4/G5）

`DEPLOY.md` 必须给出：
- 8 条 120 原文（不是「见下方」）；
- 每个块级占位符（`{{REDFLAG}}`/`{{HOT}}`/`{{SECTIONS}}`/`{{GAPS}}`/`{{IDENTITY_WARN}}`/`{{BLOOD_BADGE}}`/`{{TARGET_HOSPITAL}}`）的**填法 + 空值写什么**。

`scripts/check-selfcontained.mjs` 断言：
1. `DEPLOY.md` 不含「见 templates/」「见 engine/」「见 scripts/」这类跨文件指路；
2. 8 条 120 原文逐条在文中；
3. 上述 7 个块级占位符各有一条填法说明；
4. `templates/card-inline.html` 覆盖 `engine/render.mjs` 输出的全部 class（`check-io` 里做）。

### 2.5 时效（P1-11）

`name_confirmed = verified_at 存在 且 距今 ≤ 7 天`。
理由是"上周确认过是同一个人"不能代替"今天确认"。超期自动出警告带。

### 2.6 数值解析（P1-2）

`num()` 遇到含 `/` 的字符串返回 `null`（`120/80` 是二元组，不是单值）。
血压规则单独用 `parseBP()` 把 `120/80` 拆成 `{sbp:120,dbp:80}`。

## 3. 验收

`npm run check` 全绿且下列新增断言存在：

| AC | 断言位置 |
|---|---|
| AC-1 否定式出血 → none | `test/redflags.test.mjs` |
| AC-2 五条口语 → act | `test/redflags.test.mjs` |
| AC-3 卡面无严重度判断 | `test/render.test.mjs` + `check-wording --self-test` |
| AC-4 DEPLOY 含 8 条 + 块级填法 | `scripts/check-selfcontained.mjs` |
| AC-5 紧凑模板 class 全覆盖 | `scripts/check-io.mjs` |
| AC-6 match 由 keywords 派生 | `test/parity.test.mjs` |
| AC-7 allergy/vitals 计分边界 | `test/integrity.test.mjs` |
| AC-8 verified_at 超期告警 | `test/render.test.mjs` |
| AC-9 --history 生效且能红 | `check-sensitive.mjs --history`（本仓 0 命中） |

## 4. 不做

- 不重写 git 历史（示例姓名是通用占位名，非真实患者；历史保留，在 TRACEABILITY 说明）。
- 不引入新的运行时依赖。
