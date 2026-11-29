# CHG-004 · SPEC：提示词即二维码

- **status**: approved
- **version**: 1.0
- **date**: 2026-11-29
- **关联 PRD**: `tasks/CHG-004/PRD.md`

## 1. 唯一事实源

`prompts/start.txt` —— **一段话，既是二维码的内容，也是 README 首屏可复制的正文**。

三处从此同源，改一次三处一起变：

```
prompts/start.txt  ──gen-qr──▶  assets/qr-deploy.png / .svg
                   ──README 里原样展示（代码块）──▶  用户复制粘贴路径
```

`check-qr.mjs` 断言三者一致（解码结果 == 文件内容；README 含文件内容）。

## 2. 提示词必须包含的五条

| # | 条款 | 为什么必须有 |
|---|---|---|
| 1 | 「先问再出卡，别跳步」 | 直接对治"用户说生成卡片 → 它跳过提问" |
| 2 | 每次只问 1–2 项 | 一次抛 8 个问题家属答不动 |
| 3 | 问完才出 HTML 卡 | 防止出空卡 |
| 4 | 不知道写「未记录」，不许编 | 这是本产品的信任基础 |
| 5 | 规则与模板的项目链接 | 有网时能拿到完整规格 |

## 3. 实现

### 3.1 `scripts/gen-qr.mjs`

- payload 从 `prompts/start.txt` 读（不再只放 URL）；
- `moduleScale` 提到 18（77×77 模块 → ~1530px），并同时产出 SVG；
- 保留中心 logo，ECC 用 M（比 H 少 30% 冗余但容量大得多；77×77 下 M 已足够，且 logo 只盖 ~6%）。

### 3.2 `scripts/check-qr.mjs`

原断言「解码 == URL」升级为：

1. 解码结果 **==** `prompts/start.txt`（逐字，含换行归一）；
2. 解码结果 **包含** `deploy.config.json.url`；
3. `README.md` **包含** `prompts/start.txt` 正文；
4. 五条必备条款逐条命中；
5. 模块数 ≤ 81（可读性上限）。

### 3.3 `templates/deploy.template.md`

新增 `§1.5 · 用户第一句就说「生成卡片」怎么办`，写死处置：

> 不要直接出卡。先回一句「好，我问三个最关键的，答完就出卡」，然后**只问一个问题**。
> 用户一次性给了一段信息 → 可以据此出卡，但没提到的项一律写「未记录」，并在卡上列出来。
> 一个字段都没问到时，**不许出卡**。

与 `start.txt` 的关键词同源（「别跳步」「未记录」「不许出卡」），由断言保证。

## 4. 验收

| AC | 判据 | 证据 |
|---|---|---|
| AC-1 | 二维码解码 == start.txt | `npm run check:qr` |
| AC-2 | 五条条款齐全 | 同上 |
| AC-3 | README 含同一段话 | 同上 |
| AC-4 | 模块数 ≤ 81 | 同上 |
| AC-5 | DEPLOY.md 有 §1.5 且含禁令 | `check-selfcontained` + `test/parity` |
| AC-6 | 全链绿 | `npm run check` |

## 5. 不做

- 不做多语言提示词。
- 不做"扫码直接跳小程序"之类的重方案（没有可控的落地页）。
