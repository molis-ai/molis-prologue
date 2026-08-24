# Prologue

**Prologue** 是 **独立** 的 **无 UI AI Client Runtime / Agent Runtime SDK**。

- 提供：模型调用、凭证、会话、Agent 执行、Character、Memory、Skill、Tool、Artifact 等引擎能力  
- 不提供：Nexus / Cognia 等产品交互面与业务壳  
- **不依赖** Adeptify SDK / monorepo 运行时；实现以 Prologue 自有 Contract 重建，任何源码复用必须先通过授权与 `VENDOR.md` 审查

## 文档

- 总入口：[docs/README.md](./docs/README.md)
- 产品需求：[docs/product/requirements.md](./docs/product/requirements.md)
- 开发入口：[docs/items/README.md](./docs/items/README.md)
- 单个任务：从 Item README 打开对应的 `WO-*.md` 技术任务书。

参考源码检出：`/Users/yijunwang/code/reference/{pi,qm}`；其中 `pi` 当前作为 Pi v2 固定源码参考。Apache Maka 先以官方固定 revision 登记，尚未本地检出，也不会作为运行时依赖。

每个 Item 的设计、Work Order 与附属资料全部位于自己的 `docs/items/ITEM-*/` 目录。

## 状态

实时阶段、36 个 Item、依赖、阻塞和完成状态只看 [roadmap.md](./docs/items/ITEM-01-repository-governance/roadmap.md)。本 README 不复制进度。主基线是 Adeptify SDK；补充参考包括 CodePilot、Codex、Claude Code、Grok Build、OpenCode、OpenClaw、Cursor、Vercel AI SDK、OpenAI Agents SDK、LangGraph、Mastra、[Pi v2](https://github.com/earendil-works/pi)、[Apache Maka](https://github.com/apache/maka) 与 [qm](https://github.com/yc-software/qm)。

## 与 Adeptify

| | Adeptify 仓库 | Prologue |
|--|---------------|----------|
| 角色 | 主要替换目标与行为基线 | **独立引擎** |
| 依赖 | — | **禁止** `@adeptify/*` 运行时依赖 |
| 开发 | — | 默认独立实现；只在权利人明确授权且完成来源登记后复用源码 |
| 交互面 | 有产品 UI | **无** |
