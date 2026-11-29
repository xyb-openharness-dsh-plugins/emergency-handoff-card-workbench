# CHG-002 · TRACEABILITY（评审返修追溯）

- **status**: done
- **version**: 1.0
- **date**: 2026-11-29
- **SPEC**: `tasks/CHG-002/SPEC.md`
- **评审快照**: HEAD `e261165`（0.2.1）· 6 P0 / 12 P1 / 若干 P2

每条都要能指到「改了哪个文件」与「哪条断言会拦住复发」。指不到的写进「未修」。

## 一、P0（发布阻断，全部已修）

| # | 问题 | 落点 | 拦住复发的断言 |
|---|---|---|---|
| P0-1 | 路径 A 拿不到 8 条 120 清单（只写"见下方 HTML"，而 HTML 里是占位符） | `templates/deploy.template.md` §4.2 · `scripts/build-deploy.mjs` `call120Numbered()` | `check-selfcontained.mjs`：8 条原文逐条在 `DEPLOY.md` 里；`test/parity.test.mjs`「内嵌模板可被同一渲染器跑通」 |
| P0-2 | SPEC 引用的 `check-selfcontained.mjs` 不存在，断点无闸门可拦 | 新增 `scripts/check-selfcontained.mjs`，接进 `npm run check` | 该脚本本身；`check` 链第 3 步 |
| P0-3 | watch 卡面写「不是立刻危及生命…今天之内」，属严重度/预后判断 | `engine/render.mjs` `redflagHtml()` | `test/render.test.mjs`「watch 档卡面不得判断严重度或预后」+ `check-wording` 新增「严重度断言」规则（`--self-test` 14 条） |
| P0-4 | 口语大面积漏报：`胸口压着块石头`/`右边手脚动不了`/`人有点迷糊`/`胸痛2小时了`/`胸痛，出冷汗`；`我不舒服，胸痛` 被单字「不」吞掉 | `engine/redflags.mjs` 否定词表（去掉单字「不」）+ 关键词扩容 + 胸痛「位置词 × 危险特征」两段式 | `test/redflags.test.mjs`「常见口语能命中 act」5 条 + 「单字不不再吞掉真实症状」 |
| P0-5 | 正则分支绕过否定判定：`没有吐血` 被判成立即 120 | `engine/redflags.mjs` `findPattern()` 复用同一否定窗口 | `test/redflags.test.mjs`「否定式陈述不得被判成阳性（含正则分支）」7 条 + 阳性对照 2 条 |
| P0-6 | 示例姓名像真人（`示例·某常见全名`），已进历史与截图 | `examples/*.json` 改 `示例·张三/李四/王五`；重生成 `DEPLOY.md` 与三张截图 | `test/io.test.mjs` 断言 `synthetic: true`；姓名形状见下「未修」 |

## 二、P1（应该修）

| # | 问题 | 处置 |
|---|---|---|
| P1-1 | 血压伴随症状：文档列 6 项、代码 11 项 | ✅ 统一为 `BP_SYMPTOM_KEYWORDS` 单一来源，`match` 由它拼出 |
| P1-2 | `num('120/80')=12080` 导致血压误报；测试还把这个错误写进断言 | ✅ `num()` 拒绝含 `/` 的串；新增 `parseBP()`；测试改为断言 `null` + 新增 `parseBP` 与「190/120 必须触发」 |
| P1-3 | `DEPLOY.md` 写「T1 4 项 / T2 8 项」易被当成总数 | ✅ 改成「本档新增 4 项 · 累计 12 项」 |
| P1-4 | 血糖边界与文档相反（代码 `<3.9`，文档 `≤3.9`） | ✅ 文档改为 `< 3.9` / `> 16.7`，与代码一致（低血糖定义本就是严格小于） |
| P1-5 | SPEC 要求的 `--history` 未实装 | ✅ 实装 `check-sensitive.mjs --history`（`git log -S` 逐个黑名单词），进 `npm run check` |
| P1-6 | 元断言是恒真式（只比本地两个函数） | ✅ 换成「改 `THRESHOLDS` 常量必须改变结论」；保留边界区分力断言 |
| P1-7 | parity 循环论证（DEPLOY 由 `match` 生成，再断言 DEPLOY 含 `match`） | ✅ 根源处理：`match` 由 `keywords` **派生**，`test/parity.test.mjs` 断言每个关键词都出现在 `match` 里 |
| P1-8 | 条件占位符（`{{IDENTITY_WARN}}` 等）没有"什么时候为空"的说明 | ✅ `DEPLOY.md` §4.4 新增「每个 `{{}}` 具体怎么填」表，7 个块级占位符逐个写「怎么填 / 没有内容时」 |
| P1-9 | 紧凑模板 class 与渲染器输出不一致（`.kv-row`/`.warn-band`/`.redflag`…），路径 A 的卡会掉样式 | ✅ 重写 `templates/card-inline.html` 的样式层；`check-io.mjs` 用「只有占位符的探针模板」抽出渲染器真正生成的 class，逐个回查紧凑模板 |
| P1-10 | README 说「不上传/全程在本机」，但路径 A 的对话内容经过聊天 AI | ✅ README 隐私节改成两路径对照表；`DEPLOY.md` §8 同步 |
| P1-11 | 沿用旧 `verified_at` 可绕过身份闸 | ✅ `isRecentlyConfirmed()`：7 天时效；`test/render.test.mjs`「身份确认有 7 天时效」 |
| P1-12 | `allergy.status=known` 无药名、vitals 只有测量时间都算已填 | ✅ 修 `isFilled`；`test/integrity.test.mjs` 两条新断言 |

## 三、P2（记录，已修或说明不修）

| 项 | 处置 |
|---|---|
| `shoot.mjs` 让跑不存在的 `npm run demo:all` | ✅ 已加该 script |
| README 说正文对比度 ≥7:1，模板自述次级 5.36:1 | ✅ README 改为「正文约 12:1、次级 5.4:1，均达 AA」 |
| 三处测试数不一致（56/60/59） | ✅ 统一为实际值 73（README / AGENTS / TRACEABILITY / DESIGN-DECISIONS） |
| `engines: >=18` 但测试用 `import.meta.dirname`（20.11+） | ✅ 测试改用 `fileURLToPath`，Node 18 可跑 |
| README 让直接 `npm run check`，未写 `npm install` | ✅ 补 `npm install --ignore-scripts` 与「只出卡可跳过」说明 |
| 本地真实档案没有 `meta`，`build-card` 会 exit 1 | ✅ `buildCard` 默认 tier=T0；`meta` 在 schema 里仍必填但引擎容错（见「未修」第 2 条） |
| SPEC 引用不存在的 `docs/PROFESSIONAL-BASELINE.md` | ✅ 改指 `engine/redflags.mjs` 的 `THRESHOLDS` + `docs/RED-FLAGS.md` |
| `check-examples` 用 `<` 比缺口数 | ✅ 保留（那是"卡面未记录位 < 缺口数"的报警线，语义正确）；另有 `test/render.test.mjs` 的精确等式 |
| `DESIGN-DECISIONS` 里「补液要小心/造影剂受限」 | ✅ 改为「影响处置方向」 |
| `none` 的 JSON `summary` 不含「不等于安全」 | ✅ `LEVEL_META.none.label` 已含；watch 卡面也补了「这不等于安全」 |
| schema 里的 `relation`/`emergency_contact`/`severity_note` 不在字段表 | 记录：`relation` 用于拼「妻子（代述）」；`emergency_contact` 与 `severity_note` 属可选扩展，不进必录档，故不在字段表 |
| 「家属代述」在卡上没落字 | ✅ `identity.reporter` 格式化器追加「（代述）」；`test/render.test.mjs` 断言 |
| CHG-001 档位数字 7/13/20 | ✅ 改为 8/12/20；PRD 的 ≤7 一并改 |

## 四、未修（如实声明）

| 项 | 为什么不修 | 风险 |
|---|---|---|
| P0-6 的历史清理：`示例·张三/李四/王五` 之前的通用姓名仍在 git 历史里 | 它们是**通用占位名**（不是真实患者），且重写历史会让已推送的 SHA 全部失效；本项目对"真实患者信息"的红线由 `.sensitive.local` 证明已清零 | 低：历史里没有真实患者标识、住院号、电话 |
| `meta` 在 schema 里仍是 required | 放宽会让"没有档位"的档案也能通过校验，掩盖录入错误 | 低：`buildCard` 已容错为 T0，用户自己的旧档案能出卡 |
| 路径 A 的判据仍靠"模型照表抄" | 无解：豆包不能执行代码。缓解手段是把表由代码生成 + 让卡面印出命中依据（家属能自己看出抄错） | 中：这是架构性限制，已在 `docs/DESIGN-DECISIONS.md` §2 明写 |
| 三处可选字段（`emergency_contact` 等）没有渲染 | 它们不在必录档，渲染出来只会增加卡面噪音 | 低 |

## 五、证据（本轮实际跑过的）

```
$ node --test
ℹ tests 73 · pass 73 · fail 0

$ npm run check
✓ IO 同源闸：模板占位符 22 个两版一致 · VERSION 四处同源 · DEPLOY.md 与代码同步
✓ 路径 A 自包含闸：0 处跨文件指路 · 120 清单 8 条齐全 · 7 个块级占位符都有填法
✓ 3 套示例全部通过
✓ 文案红线：25 个文件 · 8 条规则 · 0 命中
✓ 脱敏闸：45 个文件 · 0 命中
✓ 历史扫描：6 个黑名单词在全部提交里 0 命中
✓ 二维码闸：解码得到 https://github.com/xyb-openharness-dsh-plugins/emergency-handoff-card-workbench
✓ DEPLOY.md 与代码同源（473 行 · 20 个字段 · 17 条红线规则）
```

反向验证（证明闸门能红，不是摆设）：

| 闸门 | 注入 | 结果 |
|---|---|---|
| `check-sensitive --self-test` | 6 类敏感形态 | 全部命中 |
| `check-sensitive --all` | 把真实档案拷进扫描区 | 14 处命中 · exit 1 |
| `check-qr` | 往 README 塞旧品牌名 | exit 1 |
| `check-wording --self-test` | 合法/非法各 7 例 | 14/14 判定正确 |
| `check-selfcontained` | （内容约束型）跨文件指路即红 | 见脚本 §① |
