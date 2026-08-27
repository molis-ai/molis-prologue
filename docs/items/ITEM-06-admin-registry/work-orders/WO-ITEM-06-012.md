# WO-ITEM-06-012 R-C Phase A consumer gate 收口

> 闭合 `WO-ITEM-06-011` Phase A：清零剩余非 adapter / 非两份 Admin-owned global testing 的 `kernel/admin` src consumer。不搬 `kernel/admin`，不进入 R-D/M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-012` / `CTR-ITEM-06-016` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-C Phase A consumer gate` |
| 直接前置 | `WO-ITEM-06-011` accepted；Policy/AppData/Tool/Agent/Model/Function/Session module-core 当前切片已完成 |
| 后继 | R-D Admin/Kernel/Host/Storage/Composition 平台收窄；不得把本刀解释为 Phase B 或 M2 |
| 迁移分类 | `直接迁移 + 适配复用`；vendor copy=`0` |
| 风险等级 | `A`：Admin consumer gate、Host relation、module-owned testing |
| 完成等级 | `功能可用`：Phase A src consumer 图闭合；`kernel/admin` 物理路径仍保留 |

## 1. 功能与目标

Phase A 允许的旧 Admin 边只剩：各模块 `adapters/registration`、`packages/sdk/src/testing/admin-conformance.ts`、`admin-fixtures.ts`，以及 `kernel/admin` 自身。当前仍漏三处：

- Host relation `host/tauri/permission-snapshot-relation.ts` 直接 type-import Admin delete/command/stored-record；
- Model-owned testing `model/testing/credential-admin-conformance.ts` 直接 import Admin error/freeze/conformance-data；
- 全局 testing `testing/agent-input-builder.ts` 用 `createAdminError` 脚本 freeze throw。

完成后这三处不再出现 `kernel/admin` specifier。Host 从 Policy relation Port 消费已冻结类型；Model testing 只经 Admin-owned conformance kit；Agent harness 用本地 `code:"REF_STALE"` throw，freeze adapter 仍按 code 映射。无 shim。

非目标：搬 `kernel/admin`、改 Host/Storage/Composition 平台 SCC、R-E 给 flat 模块建 core、M2、`WO-ITEM-03-029`。

## 2. 必要背景

`CTR-ITEM-06-015` / `BEH-ITEM-06-014` 已冻结 Phase A gate。主链 Model/Function/Session/Policy/AppData/Tool/Agent core 已零 Admin。本刀只收口剩余三处 src consumer。

## 3. 架构位置

```text
Host relation ← Policy adapters/permission-snapshot-relation-port
Model testing ← testing/admin-conformance (Admin-owned)
Agent harness 本地 REF_STALE throw ← freeze-capabilities 按 code 映射
```

## 4. 允许修改

`packages/sdk/src/policy/adapters/permission-snapshot-relation-port.ts`、`packages/sdk/src/host/tauri/permission-snapshot-relation.ts`、`packages/sdk/src/testing/admin-conformance.ts`、`packages/sdk/src/testing/agent-input-builder.ts`、`packages/sdk/src/model/testing/credential-admin-conformance.ts`、`packages/sdk/test/item-06/**`（topology）、相关行为测试 oracle、ITEM-06 docs、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、`kernel/admin` 产品实现、M2 WO。

## 5. Contract

### CTR-ITEM-06-016

- **Surface：** Phase A src import gate，不是 package public。
- **输入 / 输出：** 既有 Host relation / Credential conformance / resolve-start 行为保持。
- **稳定错误：** freeze `REF_STALE` 仍映射既有 Agent resolution error。
- **版本：** topology revision `1`。

## 6. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-06/phase-a-consumer-gate.test.ts \
  packages/sdk/test/item-12/p0/permission-snapshot-relation.test.ts \
  packages/sdk/test/item-03/credential-admin-conformance.test.ts \
  packages/sdk/test/item-07 \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
```

相关 suite 跑两次。topology 证明：`packages/sdk/src` 中 `kernel/admin` importer 仅 `kernel/admin/**`、各模块 `adapters/**`、以及两份 Admin-owned global testing。

## 7. 失败与恢复

失败回滚本刀路径，不加 shim 或 scanner exemption。

本 WO 已于 2026-08-26 完成实现与本切片验收。Host relation 改从 Policy adapter Port 消费 Admin 类型；Model testing 只经 `testing/admin-conformance`；Agent harness 用本地 `REF_STALE` throw。topology `2/2`，相关 suite 两次绿，`ARCHITECTURE_VALID`。`packages/sdk/src` 剩余 `kernel/admin` 边仅为 `kernel/admin/**`、各模块 adapters、以及两份 Admin-owned global testing。不搬 `kernel/admin`，不进入 R-D/M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
