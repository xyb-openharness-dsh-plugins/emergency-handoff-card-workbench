# CHG-001 · TRACEABILITY（验收追溯）

- **status**: approved
- **version**: 1.0
- **date**: 2026-11-29
- **SPEC**: `tasks/CHG-001/SPEC.md`

每条验收判据都必须能指到「实现落点」与「可执行证据」。指不到的不是判据，是愿望。

| AC | 判据 | 实现落点 | 证据（命令 / 文件） | 状态 |
|---|---|---|---|---|
| AC-1 | 三档字段集合单调，基数 8 / 12 / 20 | `schema/tier-fields.mjs` | `test/tiers.test.mjs`（4 条断言含包含关系与 TIER_META 一致性） | ✅ |
| AC-2 | T0 样例可出卡，缺口计数与卡面一致 | `scripts/build-card.mjs`、`engine/render.mjs` | `scripts/check-examples.mjs`（三套示例端到端） | ✅ |
| AC-3 | 未记录字段渲染为「未记录」，无留白 | `engine/render.mjs` `MISSING` / `rowHtml` | `test/render.test.mjs`（空档案徽标计数 + 任何行不得为空串） | ✅ |
| AC-4 | 红线边界值正确（边界 / 无效值 / 元断言） | `engine/redflags.mjs` `THRESHOLDS`、`classify` | `test/redflags.test.mjs`（17 条，含元断言与无效值遍历） | ✅ |
| AC-5 | 阈值表与文档同源 | `scripts/build-deploy.mjs` | `test/parity.test.mjs`（阈值逐字比对）+ `npm run check:deploy` | ✅ |
| AC-6 | 患者可见文案无禁词 | `scripts/check-wording.mjs` | `check-wording.mjs` + `--self-test` 13 条 | ✅ |
| AC-7 | 仓库无真实患者信息 | `scripts/check-sensitive.mjs`、`.gitignore`、`.sensitive.local` | `check-sensitive.mjs --all` 0 命中；`--self-test` 6 类形态全中；另做过一次反向验证（把真实档案拷进扫描区 → 14 命中 exit 1） | ✅ |
| AC-8 | 二维码内容 = README 声明链接 | `deploy.config.json`、`scripts/gen-qr.mjs`、`scripts/check-qr.mjs` | `check-qr.mjs`（jsQR 真实解码 + 三处一致性） | ✅ |
| AC-9 | `DEPLOY.md` 自包含且与代码同源 | `templates/deploy.template.md`、`scripts/build-deploy.mjs` | `build-deploy.mjs --check`（纳入 `npm run check`） | ✅ |
| AC-10 | 全链路一键 | `package.json` `scripts.check` | `npm run check` | ✅ |

## 附加证据

| 项 | 证据 |
|---|---|
| 全部单元测试 | `node --test` → 73 个断言全绿（tiers / integrity / redflags / render / io / parity；CHG-002 返修后从 60 增至 73，以命令输出为准） |
| 路径 A 不断链 | `test/parity.test.mjs`：把 `DEPLOY.md` 里内嵌的 HTML 模板抽出来，用**同一个渲染器**跑一遍，断言含「急诊沟通卡/未记录/120/免责/信息缺口」五处且无残留占位符 |
| 三套示例出卡 | `scripts/check-examples.mjs` 表格输出：minimal T0 100% none / standard T1 100% act / full T2 95% watch |
| 二维码回读 | `check-qr.mjs`：解码得到 `https://github.com/xyb-openharness-dsh-plugins/emergency-handoff-card-workbench` |
| 卡片截图 | `docs/screenshots/card-{minimal,standard,full}.png`（Chrome headless @2x） |

## 未验证项（如实声明）

| 项 | 为什么没做 | 影响 |
|---|---|---|
| 豆包/元宝真实会话端到端 | 无对应客户端授权，无法取证 | 路径 A 的可靠性由「文档自包含 + 由代码生成 + 契约测试」保证，**不声称实测通过** |
| Windows 之外平台 | 开发机为 Windows 11 | 脚本只用 Node 内置模块与路径工具，理论上跨平台；未实测 |
| 医生可用性评审 | 无临床医生参与 | 卡片字段顺序依据 AMPLE 与急诊分诊惯例，未经临床验证 |
| 微信内直接打开 HTML | 未测 | 微信内置浏览器对 `file://` 与部分 CSS 有限制，建议用系统浏览器或截屏 |

## 偏离记录

| 偏离 | 理由 | 影响 |
|---|---|---|
| SPEC 原文写 T0 ≤7 项，实现为 8 项 | `identity.sex` 无法从姓名可靠推断，而性别影响鉴别诊断；宁可多问一句 | 同步修正 SPEC 与 README 为 8 项 |
| 首屏三件不再重复出现在分区 | 同一句话在卡上出现两次会让医生以为漏了什么；改为 hot ∪ sections 互补 | 更新 `card.schema.json` 说明与 `test/render.test.mjs` |
| 删除 `interview/questions.yaml` | 与 `schema/tier-fields.mjs` 构成两个事实源，必然漂移 | 问询话术统一由字段表生成进 `DEPLOY.md` |

## 事故记录 · 2026-11-29 首次推送后发现的夹带

| 项 | 内容 |
|---|---|
| 现象 | `git log --all -S'<本地黑名单词>'` 在首个提交里命中 1 处：`scripts/check-sensitive.mjs` 的一行**注释**用真实医院名举例说明正则覆盖范围 |
| 为什么脱敏闸没拦住 | 该文件在 `SKIP_FILES` 里（闸门自身的自检样例必须跳过自己），属于已知盲区 |
| 为什么黑名单扫描没拦住 | 首次提交前只跑了 `--all`（工作区扫描），**没有跑全史 `git log -S`** |
| 处置 | 注释改为「某省中医院」→ `git commit --amend` → `git push --force-with-lease`（仓库建立仅数分钟、单一提交、无外部引用）→ 重扫 6 个黑名单词，全史 0 命中 |
| 后续加固 | 提交前必须同时跑 `check-sensitive --all` 与全史扫描；`SKIP_FILES` 里的文件改用手工复核（本次教训：注释里举真实例子和代码里写真实值一样有害） |
| 残留风险 | GitHub 可能短期缓存旧 commit SHA（`28cb196`）。已无双端引用；如需彻底清除，需 `git filter-repo` 重建仓库 |
