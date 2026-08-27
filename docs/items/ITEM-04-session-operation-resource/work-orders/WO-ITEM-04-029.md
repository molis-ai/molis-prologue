# WO-ITEM-04-029 Session adapter 脱离 Host contract

> R-F 全仓 Gate 第二刀：Session production adapter 不再 import `host/contract` 或 `host/errors`。Clock/Store 类型与 runtime error 改走 Kernel。不把 Tauri feature Port 迁出 `host/tauri`，不解冻 011 / 012-A / 014-B / 015 / 016，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-029` / `CTR-ITEM-04-125` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F Session Host-contract detach` |
| 直接前置 | `WO-ITEM-12-012` 已完成当前切片；`WO-ITEM-02-040` 已把 Clock/Store 类型归 Kernel |
| 后继 | Model adapter 脱 Host contract；Host Tauri feature Port 迁出；不得解释为 R-F Gate 已通过或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary / SCC；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：Session production 零 `host/` specifier；行为等价 |

## 1. 功能与目标

当前生产 SCC 是 `{agent,host,model,session}`。Session 因 adapter import Host contract/errors 进入该环。本刀切断 `session → host`。

完成后：`packages/sdk/src/session/**` 生产文件（不含 `session/testing`）零 `host/` specifier。三个 Atomic/Journal adapter 从 `kernel/clock`、`kernel/store`、`kernel/runtime-error` 取类型与 error factory。Session 离开生产多节点 SCC。Host Tauri 仍实现 Session Port，那是后续刀。

非目标：迁 `host/tauri/item04-*`、改 Host Rust、public Session facade、解冻 011 / 012-A / 014-B / 015 / 016、R-F Gate 全量 RC/smoke、M2。不要求本刀改 `session/testing`。

## 2. 必要背景与系统边界

冻结基线：`packages/sdk/test/item-04` 相关 Session adapter 套件全绿。本刀只改 specifier；fixture expected、错误码、CAS/journal 行为不变。历史 accepted WO 可保留 Host contract 类型路径；current Session production 使用 Kernel。

## 3. 架构位置与调用链

```text
session/adapters  → kernel/{clock,store,runtime-error,identity,sha256}
                 ↛ host/contract | host/errors
host/tauri       → session  （本刀不拆）
```

- Session production 禁止 import `host/contract`、`host/errors`、`host/tauri`。
- 测试仍可构造 Tauri/Memory host，仍可从 Host contract 取 `PrologueHost`。
- 无 shim。

## 4. 技术逻辑

允许：`packages/sdk/src/session/adapters/**`、`packages/sdk/test/item-04/**`（含历史 topology 对已删除 flat `session/{domain,application}` 的 existsSync 空集）、ITEM-04 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust、其他 Item 产品代码、M2 WO、历史 accepted WO 正文。测试只新增 topology case；不得删行为断言或降低 case 数。测试里对 `PrologueHost` 的 Host contract import 可保留。

## 5. Contract

### CTR-ITEM-04-125

- **Surface：** Session adapter 继续是内部装配面，不是 package public。Clock/Store/runtime-error owner 是 Kernel；Session adapter 只消费。
- **输入 / 输出：** 既有 Session/Operation/Event journal adapter 函数、类型、错误保持；只改 specifier。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-04 topology + 既有 focused suites。测试可继续 import Host 实现。
- **版本：** topology revision `1`。Session production 再 import Host contract/errors 为 breaking。

## 6. 行为与边界

沿用当前 Behavior。类型来源移动不得改变 persist/CAS/journal 结果。N/A：Host Tauri 迁出、Directory/purge native ledger、public Session、并发新语义。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-04/session-host-contract-detach.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

item-04 跑两次，case 数不得减少。topology 证明：Session production 零 `host/` specifier。生产多节点 SCC 不再含 `session`。

## 8. 失败与恢复

失败回滚本刀 specifier，不加 shim 或 scanner exemption。

## 9. 开工顺序

先改三个 adapter 的 Host import，再写 topology。未全绿前不得把 GOAL 写成 R-F Gate/M2 已通过。

本 WO 已于 2026-08-27 完成实现与本切片验收。Session production 零 `host/` specifier；Clock/Store/runtime-error 走 Kernel。历史 topology 对已删除 flat dir 改为 existsSync 空集。item-04 两次 `102 files / 2650 tests`，`ARCHITECTURE_VALID`。生产多节点 SCC 现为 `{host,model}`，Session 已离开。不解冻 011 / 012-A / 014-B / 015 / 016，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
