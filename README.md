# Prologue

**Prologue** 是 **独立** 的 **无 UI AI Client Runtime / Agent Runtime SDK**。

- 提供：模型调用、凭证、会话、Agent 执行、Character、Memory、Skill、Tool、Artifact 等引擎能力  
- 不提供：Nexus / Cognia 等产品交互面与业务壳  
- **不依赖** Adeptify SDK / monorepo 运行时；实现以 Prologue 自有 Contract 重建，任何源码复用必须先通过授权与 `VENDOR.md` 审查

## 文档（唯一需求真相源）

| 文件 | 说明 |
|------|------|
| **[docs/requirements.md](./docs/requirements.md)** | **完整需求文档 v1.8-draft** |
| [docs/architecture.md](./docs/architecture.md) | Proposed 技术方案与调用链 |
| [docs/development/ssot.md](./docs/development/ssot.md) | 里程碑、Item、依赖与状态唯一真相源 |
| [docs/development/work-order-schema.md](./docs/development/work-order-schema.md) | Sol 设计到 Luna 执行的原子授权与证据格式 |
| [docs/migration/README.md](./docs/migration/README.md) | Adeptify API、四消费者与 Nexus capability 迁移索引 |
| [docs/product-scenarios.md](./docs/product-scenarios.md) | 快速 AI App 梯度与真实消费者 E2E |
| [docs/reference-code-summary.md](./docs/reference-code-summary.md) | Adeptify / Pi / qm / CodePilot 本地源码实现摘要 |
| [docs/VENDOR.md](./docs/VENDOR.md) | 来源、许可、授权与源码复用台账 |

参考源码检出：`/Users/yijunwang/code/reference/{pi,qm}`（见该目录 README）。

每个开发 Item 的 Plan / Contract / Behavior 位于 `docs/items/ITEM-*/`。

## 状态

- 阶段：需求 v1.8-draft + Proposed 架构，30 个 Item、四消费者迁移与执行就绪设计进行中；Nexus 248 项已逐项完成设计 disposition，尚未关闭实现/消费者/负面证据
- 实现：未开始  
- 主基线：Adeptify SDK；目标是替换并优化其 SDK，同时保持第三方 App 独立嵌入
- 补充对标：CodePilot、Codex、Claude Code、Grok Build、OpenCode、OpenClaw、Cursor、Vercel AI SDK、OpenAI Agents SDK、LangGraph、Mastra、[Pi](https://github.com/earendil-works/pi)、[qm](https://github.com/yc-software/qm)（仅引擎层；多人协同 P2）

## 与 Adeptify

| | Adeptify 仓库 | Prologue |
|--|---------------|----------|
| 角色 | 主要替换目标与行为基线 | **独立引擎** |
| 依赖 | — | **禁止** `@adeptify/*` 运行时依赖 |
| 开发 | — | 默认独立实现；只在权利人明确授权且完成来源登记后复用源码 |
| 交互面 | 有产品 UI | **无** |
