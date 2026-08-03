# Prologue

**Prologue** 是 **独立** 的 **无 UI AI Client Runtime / Agent Runtime SDK**。

- 提供：模型调用、凭证、会话、Agent 执行、Character、Memory、Skill、Tool、Artifact 等引擎能力  
- 不提供：Nexus / Cognia 等产品交互面与业务壳  
- **不依赖** Adeptify SDK / monorepo 运行时；开发期可将参考源码 **复制进本仓库** 后改造  

## 文档（唯一需求真相源）

| 文件 | 说明 |
|------|------|
| **[docs/requirements.md](./docs/requirements.md)** | **完整需求文档 v1.2** |
| `docs/01-requirements.md` / `02-e2e-…` | 历史重定向桩 |

技术方案（冻结需求后）：`docs/architecture.md`（尚未创建）。

## 状态

- 阶段：需求 v1.2（独立实现 + Pi/qm 对标），待评审冻结  
- 实现：未开始  
- 对标：Codex、Claude Code、Grok Build、OpenCode、OpenClaw、Cursor、[Pi](https://github.com/earendil-works/pi)、[qm](https://github.com/yc-software/qm)（仅引擎层）  

## 与 Adeptify

| | Adeptify 仓库 | Prologue |
|--|---------------|----------|
| 角色 | 可选 **源码参考** | **独立引擎** |
| 依赖 | — | **禁止** `@adeptify/*` 运行时依赖 |
| 开发 | — | 需要时 **复制** 代码进本仓再改 |
| 交互面 | 有产品 UI | **无** |
