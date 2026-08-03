# Prologue

**Prologue** 是面向第三方与内部多产品的 **无 UI AI Client Runtime / Agent Runtime SDK**。

- 提供：模型调用、凭证、会话、Agent 执行、Character、Memory、Skill、Tool、Artifact 等引擎能力  
- 不提供：Nexus / Cognia 等产品交互面与业务壳  

## 文档（唯一需求真相源）

| 文件 | 说明 |
|------|------|
| **[docs/requirements.md](./docs/requirements.md)** | **完整需求文档 v1.0**（背景、能力矩阵、管理与执行指定、端到端对照、验收、里程碑） |
| `docs/01-requirements.md` | 重定向桩（已合并） |
| `docs/02-e2e-capability-comparison.md` | 重定向桩（已合并至 requirements §6） |

技术方案（冻结需求后）：`docs/architecture.md`（尚未创建）。

## 状态

- 阶段：需求完整稿已合并，待评审冻结  
- 实现：未开始  
- 能力源：Adeptify `client-core` / 兼容执行面（抽取策略见需求文档）  
- 对标：Codex、Claude Code、Grok Build、OpenCode、OpenClaw、Cursor 等（仅引擎层）  

## 与 Adeptify 的关系

| | Adeptify 桌面产品 | Prologue |
|--|-------------------|----------|
| 角色 | 消费者 + 产品 UI | 引擎 SDK 交付 |
| 交互面 | 有（Nexus 等） | **无** |
| 引擎 | 消费或内嵌 Prologue | **对外提供** |
