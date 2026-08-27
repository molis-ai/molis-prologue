# WO-ITEM-12-012 Policy adapter 脱离 Host contract

> R-F 全仓 Gate 第一刀：Policy production adapter 不再 import `host/contract`。Clock/Store 类型改走 Kernel。不把 Tauri feature Port 迁出 `host/tauri`，不解冻 005 / 007-B，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-012` / `CTR-ITEM-12-034` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F Policy Host-contract detach` |
| 直接前置 | `WO-ITEM-35-009` 已完成当前切片；`WO-ITEM-02-040` 已把 Clock/Store 类型归 Kernel |
| 后继 | Session/Model adapter 脱 Host contract；Host Tauri feature Port 迁出；不得解释为 R-F Gate 已通过或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary / SCC；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：Policy production 零 `host/` specifier；行为等价 |

## 1. 功能与目标

R-F 全仓 Gate 要求生产多节点 SCC 为 0。当前生产 SCC 是 `{agent,host,model,policy,session}`。Policy 只因 adapter type-import Host contract 的 Kernel-owned Clock/Store 类型而进入该环。本刀切断 `policy → host`。

完成后：`packages/sdk/src/policy/**` 零 `host/` specifier。`admin-registration.ts` / `permission-snapshot-relation-port.ts` 从 `kernel/clock` 与 `kernel/store` 取类型。Policy 离开生产多节点 SCC。Host Tauri 仍实现 Policy Port，那是后续刀。

非目标：迁 `host/tauri/policy-receipt|host-sandbox|permission-snapshot-relation`、改 Host Rust、public permissions、解冻 005 / 007-B、R-F Gate 全量 RC/smoke、M2。

## 2. 必要背景与系统边界

冻结基线：`packages/sdk/test/item-12/p0` 全绿。本刀只改 specifier；fixture expected、错误码、Admin/relation 行为不变。历史 accepted WO 可保留 Host contract 类型路径；current Policy production 使用 Kernel。

## 3. 架构位置与调用链

```text
policy/adapters  → kernel/{clock,store,identity}
                 ↛ host/contract
host/tauri       → policy  （本刀不拆）
```

- Policy production 禁止 import `host/contract`、`host/errors`、`host/tauri`。
- 测试仍可构造 Tauri/Memory host。
- 无 shim。

## 4. 技术逻辑

允许：`packages/sdk/src/policy/adapters/**`、`packages/sdk/src/testing/fault-host.ts`（只改 PolicyReceiptPort specifier 走 core index）、`packages/sdk/test/item-12/**`、ITEM-12 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、其他 Item 产品代码、M2 WO、历史 accepted WO 正文。测试只更新类型 specifier 并新增 topology case；不得删行为断言或降低 case 数。

## 5. Contract

### CTR-ITEM-12-034

- **Surface：** Policy adapter 继续是内部装配面，不是 package public。Clock/Store 类型 owner 是 Kernel；Policy adapter 只消费。
- **输入 / 输出：** 既有 Admin registration / relation Port 函数、类型、错误保持；只改 specifier。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-12/p0；测试可继续 import Host 实现。
- **版本：** topology revision `1`。Policy production 再 import Host contract 为 breaking。

## 6. 行为与边界

沿用当前 Behavior。类型来源移动不得改变 issue/inspect/commit/CAS 结果。N/A：Host Tauri 迁出、sandbox Host 冻结、public permissions、并发新语义。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-12/p0 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-12/p0/policy-host-contract-detach.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

item-12/p0 跑两次，case 数不得减少。topology 证明：Policy production 零 `host/` specifier。生产多节点 SCC 不再含 `policy`。

## 8. 失败与恢复

失败回滚本刀 specifier，不加 shim 或 scanner exemption。

## 9. 开工顺序

先改两个 adapter 的 Host contract import，再改 item-12 类型 specifier 与 topology。未全绿前不得把 GOAL 写成 R-F Gate/M2 已通过。

本 WO 已于 2026-08-27 完成实现与本切片验收。Policy production 零 `host/` specifier；Clock/Store 类型走 Kernel。`testing/fault-host.ts` 的 PolicyReceiptPort 改走 Policy core index。item-12/p0 两次 `29 files / 356 tests`，`ARCHITECTURE_VALID`。生产多节点 SCC 现为 `{agent,host,model,session}`，Policy 已离开。不解冻 005 / 007-B，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
