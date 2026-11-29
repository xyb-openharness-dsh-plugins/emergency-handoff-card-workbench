# CHG-001 · SPEC：分层 IO 与双执行路径

- **status**: approved
- **version**: 1.0
- **date**: 2026-11-29
- **关联 PRD**: `tasks/CHG-001/PRD.md`

## 1. 架构决策

### D1 · 双执行路径（本仓最重要的决定）

同一份「问诊 → 出卡」必须有两种执行方式，产物等价：

| 路径 | 执行者 | 输入 | 输出 | 依赖 |
| --- | --- | --- | --- | --- |
| **A · 纯对话** | 豆包/元宝/ChatGPT 等聊天 AI | 用户口述 | 直接写出 HTML + JSON | 零（只需读 `DEPLOY.md`） |
| **B · 确定性** | Claude Code / DSH / 本机 Node | `profile.json` | `out/handoff-card.{html,json}` | Node ≥ 18 |

- 路径 A 的规则**不是**让模型心算，而是**查表**：`DEPLOY.md` 内嵌红线阈值表与字段表，模型只做「取值 → 查行 → 抄列」。
- 路径 B 是同一张表的代码实现，两者由 `test/parity.test.mjs` 断言「表与代码逐行一致」。
- **判据**：`engine/redflags.mjs` 的 `THRESHOLDS`（出处见 `docs/RED-FLAGS.md`）被 `engine/redflags.mjs` 以数据结构引用，且 `test/parity.test.mjs` 解析该文档并与代码比对，不一致即失败。

### D2 · 三档信息层级（T0/T1/T2）

以急诊病史采集的国际通行框架 **AMPLE** 为骨架（Allergies / Medications / Past history / Last event / Events & Environment），映射到中国急诊语境的追问顺序：

| 档 | 名称 | 字段数 | 用时 | 定位 |
| --- | --- | --- | --- | --- |
| **T0** | 一分钟卡 | 8 | ≤3 分钟 | 急诊走廊里能立刻出的那一张 |
| **T1** | 标准卡 | 12 | 8–10 分钟 | 住院/转院交接用 |
| **T2** | 完整卡 | 20 | 20 分钟+ | 慢病家庭长期维护 |

- 层级单调：T1 ⊇ T0，T2 ⊇ T1。**判据**：`test/tiers.test.mjs` 断言字段集合的包含关系与基数。
- 任一档都能出卡；缺的字段进「缺口清单」，**不留白、不猜填**。

### D3 · 输出契约

一次出卡产出两件东西，同一份数据：

- `handoff-card.html`：自包含单文件（内联 CSS，无外链），手机可看、A4 可打印。**这是给医生的**。
- `handoff-card.json`：符合 `schema/card.schema.json` 的结构化数据。**这是给程序/后续工作台的**。

## 2. 标准化 IO

### 2.1 输入 · `schema/profile.schema.json`

```
profile
├── meta            { tier: "T0|T1|T2", version, updated_at, source }
├── identity        { name, age, sex, reporter, relation, verified_at }
├── chief_complaint { symptom, onset, course, severity_note }   # 这次怎么了
├── medications     { anticoagulant[], regular[], insulin[], recent_changes[] }
├── allergy         { status: known|none_reported|unknown, items[], reaction }
├── history         { conditions[], surgeries[] }
├── contacts        { emergency_contact, preferred_hospital }
├── vitals          { sbp, dbp, hr, temp, spo2, glucose, measured_at }
├── labs            { date, values[{item, value, ref_low, ref_high}] }
├── redlines        { personal[] }                              # 医生叮嘱/家庭共识
└── gaps            []                                          # 引擎回填，勿手写
```

- 必录字段按 tier 分三组常量，**唯一来源** `schema/tier-fields.mjs`；schema 文件与引擎都从它生成/引用（防两处漂移）。
- `age` 接受整数或 `"unknown"`；空串一律归一为 `unknown`。

### 2.2 输出 · `schema/card.schema.json`

```
card
├── meta       { version, generated_at, tier, integrity{score,filled,total}, gaps[] }
├── identity   { name, age_display, sex_display, reporter, verified_at }
├── redflag    { level: none|watch|act, items[{id, level, why}] }
├── sections[] { id, title, rows[{label, value, state: filled|missing}] }
└── redline    { call_120[], target_hospital, disclaimer }
```

- 每个 `row.state` 只有 `filled` / `missing` 两态；`missing` 的 `value` 固定为 `"未记录"`。
- `redflag.level` 取所有命中项的**最高档**；`why` 必须含具体数值或条件原文。

### 2.3 急诊红线判定 · `engine/redflags.mjs`

纯函数 `classify(profile) -> { level, items[] }`，三档：

| level | 含义 | 卡面文案 |
| --- | --- | --- |
| `act` | 现在就该打 120 | 立即拨打 120 |
| `watch` | 尽快就医 / 复测 | 尽快就医或 2 小时内复测 |
| `none` | 未命中已知警戒线 | 未见已知警戒项（不等于安全） |

- 每条规则 = `{ id, level, test(profile), why(profile) }`，阈值写成**具名常量**（`SBP_CRISIS` 等），不写字面量。
- 断言三类：边界值（线上下各一位）、无效值（`NaN`/空串/非数字）、元断言（把「`>=` 写成 `>`」的错误实现装回去，必须有用例失败）。

### 2.4 完整性 · `engine/integrity.mjs`

- 得分 = 该 tier 必录字段已填数 ÷ 该 tier 必录字段总数，**按 tier 分别计算**，不跨档比较。
- 已填判定：`unknown` / `""` / `null` / 空数组 一律未填；`allergy.status = none_reported` 算已问询（"没有过敏"是有价值信息）。
- **分数只由代码给**。AI 路径（A）不得自行打分，只能照抄 `DEPLOY.md` 的计分规则表。

## 3. 验收判据（逐条可执行）

| ID | 判据 | 命令 | 期望 |
| --- | --- | --- | --- |
| AC-1 | 三档字段集合单调且基数正确（8/12/20） | `node --test test/tiers.test.mjs` | 全绿 |
| AC-2 | T0 样例可出卡且缺口非空 | `node scripts/build-card.mjs examples/minimal.profile.json` | exit 0，`meta.tier=T0`，`gaps.length>0` |
| AC-3 | 未记录字段渲染为「未记录」，无留白 | `node --test test/render.test.mjs` | 断言 HTML 中 `>未记录<` 计数 = 缺口数 |
| AC-4 | 红线边界值正确 | `node --test test/redflags.test.mjs` | 含边界/无效值/元断言，全绿 |
| AC-5 | 阈值表与代码一致 | `node --test test/parity.test.mjs` | 不一致即红 |
| AC-6 | 患者可见文案无禁词 | `node scripts/check-wording.mjs` | 0 命中 |
| AC-7 | 仓库无真实患者信息 | `node scripts/check-sensitive.mjs --all --history` | 0 命中 |
| AC-8 | 二维码内容 = README 声明链接 | `node scripts/check-qr.mjs` | 逐字一致 |
| AC-9 | `DEPLOY.md` 自包含（不引用仓库其他路径） | `node scripts/check-selfcontained.mjs` | 0 处跨文件指路 + 8 条 120 原文齐全 |
| AC-10 | 全链路一键 | `npm run verify` | exit 0 |

## 4. 实施顺序

1. 契约（本目录）→ 2. 脱敏与合成样例 → 3. schema + 字段表 → 4. 引擎 → 5. 模板与生成器 → 6. 测试链 → 7. 分发物 → 8. 建仓推送 → 9. 独立评审。

## 5. 回滚

单文件即可回滚：`template` 与 `engine` 均为纯函数、无状态、无迁移。删除 `out/` 与重新生成即可。

## 6. 明确不做

- 不建数据库、不做用户体系、不做多语言（本轮只简体中文）。
- 不引入运行时依赖（`dependencies: {}`）；`qrcode` 仅作 devDependency 用于生成静态图。

## 7. 授权边界

- 建远程公开仓库、首次 push：由本次任务显式授权（用户要求"从远程建仓"）。
- 不在本仓写入任何真实患者数据；示例一律合成。
