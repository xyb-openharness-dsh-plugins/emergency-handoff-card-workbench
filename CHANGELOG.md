# 变更记录

本仓遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## 0.2.1 — 2026-11-29

**改名：品牌统一为「小胰宝 / xiaoyibao」。**

- 全仓 29 个文件 54 处替换：`小急宝` → `小胰宝`，`emergency-handoff-card` → `xiaoyibao`
- 仓库重命名为 `xyb-openharness-dsh-plugins/xiaoyibao`（GitHub 保留旧地址 301 重定向，但**二维码已按新地址重新生成**，不依赖重定向）
- `package.json` 的 `name` 改为 `xiaoyibao`，`homepage` / `repository` 同步
- 二维码、三张示例截图、`DEPLOY.md` 全部重新生成（它们是派生产物，不能手改）
- **未改动** `data/profiles/`（用户本地真实档案，改名脚本显式跳过）

版本号 0.2.0 → 0.2.1，四处同源（`VERSION` / `package.json` / `engine/render.mjs` / `AGENTS.md`）。

## 0.2.0 — 2026-11-29

分发版。从"开发者演示"改成"任何 AI 读完就能用"。

### 新增

- **三档信息层级**：T0 一分钟卡（8 项）/ T1 标准卡（12 项）/ T2 完整卡（20 项）。以急诊病史采集的 AMPLE 骨架排序，急的时候只做 T0。旧版 15 项一把梭，患者在最慌的时候会跑掉。
- **`DEPLOY.md` 双执行路径**：豆包这类聊天 AI 只需读这一个文件即可完成问诊与出卡（不需要 Node）；能跑代码的智能体走 `scripts/build-card.mjs`，产物等价。`DEPLOY.md` 由 `scripts/build-deploy.mjs` 从字段表与引擎**生成**，改代码必须重新生成，`npm run check` 会拦住漂移。
- **红线三档判定** `engine/redflags.mjs`：`act` / `watch` / `none`，17 条规则、8 个具名阈值，每条命中都带可解释的 `why`（含原话片段或具体数值）。
- **输出契约** `schema/card.schema.json`：同一份数据出 HTML（给医生）与 JSON（给程序）。
- **脱敏闸** `scripts/check-sensitive.mjs`：手机号、身份证、住院号、真实医院名、绝对路径、IP，以及本地黑名单 `.sensitive.local`（gitignore）。
- **文档同源闸** `scripts/check-qr.mjs` + `build-deploy --check`：二维码内容、README 声明链接、`package.json` homepage 三处一致；二维码用 jsQR **真实解码**验证。
- **分发物**：二维码（中心挂社区 logo，H 级纠错）`assets/qr-deploy.png` / `.svg`。

### 变更

- 完整性引擎从"15 项单分"改为"按档计分 + 阶梯"；同一份 T0 档案在 T1 档不可能满分。
- 卡片模板重排：首屏四块（红线判定 / 身份条 / 首屏三件 / 急救预案）。
- 示例档案改为三套**合成**档案（`synthetic: true`），真实个人档案永久移出仓库。
- 问询脚本改为从 `schema/tier-fields.mjs` 派生，不再手写 `interview/questions.yaml` 作为第二事实源。

### 移除

- `data/profiles/mom/`：真实个人病历。不再入库（`.gitignore` 已挡），本地保留。
- `engine/integrity.js`、`scripts/generate.mjs`：被 `.mjs` 版本取代，避免两套计分逻辑并存。

### 未验证

- 未在豆包/元宝真实会话中端到端走一遍（无对应客户端授权）。路径 A 的可靠性靠"文档自包含 + 由代码生成"来保证，不靠实测声明。
- Windows 之外的平台未实测（开发机为 Windows 11 + Node 24）。

## 0.1.0-demo — 2026-11-29

首版演示。验证了「问诊 → 卡片」能走通：15 个必录字段、确定性计分、9 个边界测试、
Clinical Sage 母题的卡片模板。**不可分发**：档案里带着真实个人病历。
