# WO-ITEM-08-015 Host 经 Agent core index 消费 Domain compiler

> R-F 续刀：Host Tauri 不再 deep import `agent/core/domain/*`。compiler 经 `agent/core/index.ts` 投影。不创建 `WO-ITEM-08-013`，不解冻 lifecycle producer，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-015` / `CTR-ITEM-08-036` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F foreign Agent Domain deep import = 0` |
| 直接前置 | `WO-ITEM-08-014` Agent core 已收口；`WO-ITEM-06-017` 已示范 core index 消费 |
| 后继 | Session Host Domain deep import；不得解释为 R-F accepted、lifecycle 或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：外国 production 零 `agent/core/domain/` specifier；行为等价 |

## 1. 功能与目标

Host Tauri Port 实现仍直连 Agent Domain compiler。GOAL 要求跨模块只消费冻结的 core index / Port / Kernel。本刀把这些 compiler 投影到 `agent/core/index.ts`，Host 改走 index。Port 深路径允许保留。不搬 `host/tauri` 文件。

完成后：`packages/sdk/src` 非 `agent/` production 零 `agent/core/domain/` specifier。无 shim。不得创建 `WO-ITEM-08-013`。

非目标：搬 Tauri 文件到 Agent adapters、Session/Policy Host Domain、public Agent、lifecycle producer、M2、解冻 004 / 006 leftover unique。

## 2. 必要背景与系统边界

冻结基线：item-08/p0 与相关 Host Port tests 全绿。本刀只改 specifier 与 core index named export。Agent core 内部路径不变。

## 3. 架构位置与调用链

```text
host/tauri/{authorization-grant,command,dispatch-fence,file-write}.ts
  → agent/core/index.ts
  → agent/core/domain/*
host/tauri 仍可消费 agent/core/ports
```

## 4. 技术逻辑

允许：`packages/sdk/src/agent/core/index.ts`、`packages/sdk/src/host/tauri/{authorization-grant,command,dispatch-fence,file-write}.ts`、`packages/sdk/test/governance/rf-gate-topology.test.ts`、相关 Host Port tests 的 specifier 断言、ITEM-08 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止：改 Domain 算法、public export、Host Rust、M2 WO、`WO-ITEM-08-013`、`WO-ITEM-03-029`、历史 accepted WO 正文、scanner exemption。

## 5. Contract

### CTR-ITEM-08-036

- **Surface：** `agent/core/index.ts` 投影 Host 已消费的 Domain compiler。不是 package public。
- **输入 / 输出：** 既有 grant/command/fence/patch compile 保持；只改外国 specifier 与 index projector。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** Host Tauri Port 实现；ITEM-08 owner tests 仍可深路径。
- **版本：** topology revision `1`。外国 production 恢复 `agent/core/domain/` 为 breaking。

## 6. 行为与边界

沿用当前 Behavior。specifier 迁移不得改变 grant/command/fence/patch 结果。N/A：loop、lifecycle fact、public Agent。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-08/p0 \
  packages/sdk/test/item-10/p0/authorization-grant-port.test.ts \
  packages/sdk/test/item-10/p0/dispatch-fence-port.test.ts \
  packages/sdk/test/item-13/p0/execute-program-host.test.ts \
  packages/sdk/test/item-13/p0/file-write.test.ts \
  packages/sdk/test/governance/rf-gate-topology.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

相关 suite 跑两次。topology：外国 production 零 `agent/core/domain/` specifier。

## 8. 失败与恢复

失败回滚本刀 specifier 与 index projector，不加 shim。不创建 `WO-ITEM-08-013`。

## 9. 开工顺序

先补 Agent core index named export，再改 Host specifier 与 Gate topology。未全绿前不得把 GOAL 写成 R-F accepted 或 M2。

本 WO 已于 2026-08-27 完成实现与本切片验收。外国 production 零 `agent/core/domain/` specifier。相关 suite 两次 `31 files / 379 tests`，Gate topology `4/4`，`ARCHITECTURE_VALID`。不创建 `WO-ITEM-08-013`，不解冻 lifecycle producer，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
