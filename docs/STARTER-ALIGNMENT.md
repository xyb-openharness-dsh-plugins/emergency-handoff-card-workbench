# 与社区脚手架 xyb-workbench-starter 的对齐说明

本仓按 [xyb-workbench-starter](https://github.com/xyb-openharness-dsh-plugins/xyb-workbench-starter) 的约定开发，但**不是 DSH Desktop 插件**（不装进宿主，`package.json` 里没有 `dsh` 块）。
它借用的是脚手架的**医学口径与工程纪律**，这一份记录"借了哪几条、落在哪个文件、怎么验"。

## 一、直接沿用的规范

| 脚手架规范 | 本仓落地 | 验证方式 |
|---|---|---|
| **08 号 · 视觉母题** | 母题 2「澄净冷青 Clinical Sage」为主基因，母题 3「晨曦大字 Dawn Clarity」的字号/对比度基线为辅 | `templates/handoff-card.html` 顶部注释 + `docs/DESIGN-DECISIONS.md` §6 |
| **35 号 · 分数不许骗人** | 完整性得分由 `engine/integrity.mjs` 计算，按档分别算；AI 只许照抄公式 | `test/integrity.test.mjs` 11 条；`DEPLOY.md` §「完整性怎么算」由代码生成 |
| **38 号 · 医学判定口径的断言化** | 阈值抽成纯函数 `classify()`、返回值带 `why`、多档（act/watch/none）而非布尔、边界值 + 无效值 + 元断言三类测试 | `engine/redflags.mjs` + `test/redflags.test.mjs`（含元断言：把 `>=` 写成 `>` 必须让用例变红） |
| **患者可见文案禁词（templates/check-wording.mjs）** | `scripts/check-wording.mjs`，规则表扩充了「安慰性断言」（禁"问题不大/放心"） | `--self-test` 13 条 + `npm run check:wording` |
| **未记录 ≠ 留白** | 渲染器对缺失字段一律输出「未记录」徽标，**没有默认值填充路径** | `test/render.test.mjs`：任何一行不得为空串 |
| **两套档案分支 / 身份闸** | `AGENTS.md` 阶段 0–1；未确认时卡片自动带警告带 | `test/render.test.mjs`：`name_confirmed=false` 必须出现警告条 |
| **占位符不许残留（templates/check-placeholder-free.mjs）** | 渲染器替换后若仍有 `{{X}}` 直接抛错；`check-io.mjs` 断言两版模板占位符一致且都是渲染器认识的 | `test/render.test.mjs` 反向验证 + `scripts/check-io.mjs` |
| **版本四处同源** | `VERSION` / `package.json` / `engine/render.mjs` / `AGENTS.md` | `scripts/check-io.mjs` |

## 二、刻意没有沿用的

| 脚手架要求 | 为什么没用 |
|---|---|
| `lib/layout.js`、`businessWidth` 0.25–0.7、AI 面板三件套 | 那不是插件包，不装进 DSH Desktop，没有宿主面板 |
| `check-workbench-package.mjs` 等装包闸 | 同理。本仓的可分发形态是"一个链接 + 一个 HTML"，不是 `.tgz` |
| 临床试验四段 / MinerU 解析 / 一图秀 | 本产品不做这些功能，硬塞进来只会变成"嵌了没用模块"的样板 |
| `npm run audit`（家族一致性） | 它的判据针对插件包结构；本仓用 `npm run check` 覆盖自己的七个闸门 |

> 说明：不沿用不等于不重要。上面每条都对应一个真实存在的能力，只是**本产品不需要**。
> 需要那套能力的是同一组织下的 `*-workbench` 系列插件。

## 三、母题与分级：填进去的"专业信息"

用户要求"用 starter 里提到的核心专业信息填充"。具体填了这些：

1. **急诊病史采集骨架（AMPLE）** → `schema/tier-fields.mjs` 的字段顺序与分档依据。
   A 过敏 / M 用药 / P 既往 / L 本次事件 / E 环境与联系人。
2. **三条"改变处置"的字段优先级** → 首屏三件：过敏、抗凝/抗血小板、基础病（`engine/render.mjs` `HOT_KEYS`）。
3. **阈值化判定与边界纪律（38 号）** → `THRESHOLDS` 八个具名常量 + 17 条规则 + 元断言。
4. **分级口径的边界（23 号的精神）** → 只记数值、不做分级；`docs/RED-FLAGS.md` 明确写了"未实现 CTCAE 类分级"及理由。
5. **文案红线的结论形态化** → 禁词一律写成"主谓宾"形态（`你已确诊为`、`可以停药`），不裸匹配"诊断""分级"这类话题词，避免误伤文档。
6. **诚实边界** → `docs/RED-FLAGS.md` 逐条标注"指南级 / 临床惯例 / 未取得原件"，不留"看起来很权威"的空白。

## 四、本仓向脚手架回流的两条

1. **check-wording 的「安慰性断言」规则**：原规则集覆盖了诊断/分级/预后/用药/复发，但没有覆盖"问题不大 / 可以放心"这类**软性安慰**。
   实测中这类表述比"断言预后"更常出现在 AI 生成的卡片里，且更容易被当成无害文案放过。
2. **"文档由代码生成"的做法**：与其写一条"记得同步文档"的规范，不如让 `DEPLOY.md` 直接由字段表与阈值表渲染，再加一个 `--check` 进 CI。

（是否回流由脚手架维护者决定；本仓不擅自改 starter。）
