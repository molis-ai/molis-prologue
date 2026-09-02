# Prologue Archive

> **RETIRED — 仅供历史参考**
>
> 本目录及全部子目录都不属于现役 Prologue。不得把其中代码、roadmap、Item、Work Order、Contract、测试、脚本、API Report、CI 或状态声明当作当前要求或可执行任务。

这里保留旧实现和旧治理，用来回答「以前做过什么、为什么失败、有没有可参考的行为」。

现役开发只从 [`GOAL.md`](../GOAL.md)、[`docs/slices/requirement-order.md`](../docs/slices/requirement-order.md)、[`docs/product/requirements.md`](../docs/product/requirements.md) 和 [`docs/product/architecture.md`](../docs/product/architecture.md) 进入。

## 内容

- `packages/sdk/src/`：旧 TypeScript 实现，约 33 万行，30 个包。**主要的行为参考矿。**
- `crates/`：旧 Rust Host 与存储实现。
- `package-shells/`：曾经在现役树里预建的空模块壳（含 `prologue-storage` crate 与 `adeptify-compat` 包）。不是待办清单。
- `docs/items/`：旧 roadmap、36 Item 和全部 Work Order。
- `docs/product/`：旧 requirements、architecture、市场/消费者/实现快照和评审。
- `docs/ox-check/`、`docs/ox-function-check/`：旧审查与 disposition。
- `scripts/`：旧治理、source inventory、构建、Gate 和发布脚本。
- `examples/`、`api-report/`、`github-workflows/`：旧消费者示例、API 基线和 CI。
- `specs-item04/`：旧 ITEM-04 规格草稿。
- `docs/wyj-verify/`：旧 WO 人工对齐记录。
- `GOAL-v1.md`：旧长期开发路线。

## 使用规则

- 默认不扫描、不构建、不测试、不修复。`Archive/` 永不进入现役 build、typecheck、test、package 或发布输入。
- 开工某一项时才读，且**只读最窄相关文件**。
- 只提取「这一项完成门真正需要的行为」。旧代码里做过但在分册里属于 `应有`、`以后` 的东西，不顺手做进来。
- 不整树迁回，不恢复旧兼容壳，不以改名代替重做。
- 现役树里存在什么，只由做过的开发决定，**不由这里有什么决定**。旧包名和旧目录清单不是开工理由。
- Archive 内容不接受「顺手维护」。

## 行为参考索引

执行队列里每一项开工前，先读该项分册的「对照旧版与参考」，再按下表定位旧代码。**这是参考索引，不是迁移清单**——表里有的不代表现役该有。

| 需求分册 | 旧 TypeScript | 旧 Rust Host |
|---|---|---|
| `modules/host/*`（握手、密钥、网络、时间、存储、沙箱） | `packages/sdk/src/host/` | `crates/prologue-host-tauri/src/{handshake,clock,model_network,network_address}.rs` |
| `kernel/runtime/*`（创建、装配、能力、身份） | `packages/sdk/src/composition/`、`kernel/` | — |
| `kernel/session/*`（生命周期、Run 与事件、分支、导出） | `packages/sdk/src/session/` | `crates/prologue-host-tauri/src/item04_session.rs` |
| `kernel/model/*`（协议、调用、目录、cache、用量） | `packages/sdk/src/model/` | `crates/prologue-host-tauri/src/model_network.rs` |
| `kernel/resource/*`（发布、吸入、血缘、回收） | `packages/sdk/src/session/`（ResultResource 部分） | `crates/prologue-host-tauri/src/item04_result_resource.rs` |
| `kernel/effect-policy/*`（规则、等人、沙箱、副作用链） | `packages/sdk/src/policy/`、`agent/`（effect 生命周期） | `crates/prologue-host-tauri/src/dispatch_fence.rs` |
| `kernel/context/*`（打包、预算、忽略、指令、压缩） | `packages/sdk/src/agent/`（context-pack、budget）、`context-source/` | — |
| `engines/function/*` | `packages/sdk/src/function/` | — |
| `engines/agent/*`（开始输入、模式、循环、控制） | `packages/sdk/src/agent/` | — |
| `engines/orchestration/*`（子 Agent、任务图、Goal、后台） | `packages/sdk/src/subagent/`、`taskboard/`、`headless/` | — |
| `modules/workspace/*`（授权根、补丁、检查点、命令） | `packages/sdk/src/checkpoint/` | `crates/prologue-host-tauri/src/{authorized_root,files,file_write,file_mutation_queue,patch_*,checkpoint*,command}.rs` |
| `modules/tool/*`（目录、调用、闭集） | `packages/sdk/src/tool/` | — |
| `modules/observability/*`（审计、证据、夹具） | `packages/sdk/src/observability/` | — |
| `modules/app-data/*` | `packages/sdk/src/app-data/`、`storage/` | `crates/prologue-storage/` |
| `modules/skill/*` | `packages/sdk/src/skill/` | — |
| `modules/mcp/*` | `packages/sdk/src/mcp/` | — |
| `modules/hooks/*` | `packages/sdk/src/hooks/` | — |
| `modules/character/*` | `packages/sdk/src/character/` | — |
| `modules/memory/*` | `packages/sdk/src/memory/` | — |
| `modules/artifact/*` | `packages/sdk/src/artifact/` | — |
| `modules/source/*` | `packages/sdk/src/context-source/` | — |
| `modules/delivery/*` | `packages/sdk/src/delivery/` | — |
| `modules/data-source/*` | `packages/sdk/src/data-source/` | — |
| `modules/ui-control/*` | `packages/sdk/src/ui-control/` | — |
| `modules/plugin/*`、`modules/scenario-pack/*` | `packages/sdk/src/plugin/`、`scenario-pack/`、`admin/` | — |

`packages/sdk/src/*-p0.ts` 是旧的公开门面快照，可以用来看当年对外暴露了什么形状，不作为新公开入口的依据。

### 旧包名的去向

旧实现 30 个包，终态分包 29 个，去掉了 8 个旧名字（`policy`、`checkpoint`、`storage`、`subagent`、`taskboard`、`headless`、`context-source`、`admin`）——职责都有新主人，对照表在 [`packages/sdk/src/README.md`](../packages/sdk/src/README.md) 末尾。

每份旧包 README 提炼出的机制知识已经融进对应终态模块 README 的「旧实现做过什么」一节，原文仍在 `package-shells/<旧包名>/README.md`。

**旧 `admin` 是跨切的例外。** 它当年是通用登记册：不可变 snapshot 带 owner/kind/id/revision/fingerprint、比期望版本写入、mutation ledger 把准备和提交拆开、删除留墓碑（三种策略：`preserve_frozen_snapshot` / `revoke_on_next_use` / `deny_while_referenced`）、freeze service 按 session 把一组登记项打成 frozen bundle、attachment registry 把进程内回调挂到登记上（磁盘定义 ≠ 内存函数）。新需求里没有通用登记册——每类东西的登记归它自己的主人。开工 `tool/catalog`、`skill/definition`、`plugin/manifest`、`artifact/registry`、`data-source/inspect` 这几项时读它，别再造一个 admin。
