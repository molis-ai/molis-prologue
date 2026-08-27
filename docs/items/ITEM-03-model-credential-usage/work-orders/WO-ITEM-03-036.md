# WO-ITEM-03-036 Model adapter 脱离 Host contract / Tauri model-network 迁出

> R-F 全仓 Gate 第三刀：切断生产 `{host,model}` SCC。Tauri `ModelNetworkHostPort` 实现迁入 Model adapters；Host bridge 不再 import Model。Clock/Store/runtime-error 类型改走 Kernel。不解冻 `WO-ITEM-03-029`，不进入 M2。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-036` / `CTR-ITEM-03-091` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F Model Host-contract / Tauri network detach` |
| 直接前置 | `WO-ITEM-04-029` 已完成当前切片；`WO-ITEM-03-035` Model core 已收口 |
| 后继 | R-F 全仓 Gate 其余证据（typecheck/write-owner/API Report/RC/smoke）；不得解释为 R-F Gate 已通过或 M2 |
| 迁移分类 | `直接迁移`；vendor copy=`0` |
| 风险等级 | `A`：module boundary / SCC；Blocker/P1 必须为 0 |
| 完成等级 | `功能可用`：生产多节点 SCC 不再含 `{host,model}`；行为等价 |

## 1. 功能与目标

当前生产 SCC 只剩 `{host,model}`：`host/tauri/model-network.ts` import Model core；Model adapter import Host contract。本刀切断 `host → model`，并把 Kernel-owned Clock/Store 类型从 Host contract 拿开。

完成后：

```text
packages/sdk/src/model/adapters/tauri-model-network.ts
packages/sdk/src/host/tauri/  零 model/ specifier
```

`createTauriModelNetworkHostPort` / `decodeModelNetworkTransport` 归 Model adapter。Host `createTauriBridge` 的 modelNetwork* 走既有 generic `decodeTransport`，不再 import Model。Admin/freeze adapter 从 `kernel/clock` 与 `kernel/store` 取类型。`credential-host-tauri.ts` 的 `SecureContentHostPort` 仍是 Host-owned Port，允许 adapter → host 单向边。

非目标：解冻 029 / 011 / 013～022 父页、改 Host Rust command/ACL、public Model facade、R-F Gate 全量 RC/smoke、M2。

## 2. 必要背景与系统边界

冻结基线：`packages/sdk/test/item-03` 全绿。本刀只改路径与 specifier；fixture expected、错误码、digest/wire 不变。历史 accepted WO 保留 `host/tauri/model-network.ts`；current contract/Item/GOAL 使用 `model/adapters/tauri-model-network.ts`。无 shim。

## 3. 架构位置与调用链

```text
host/tauri/bridge.ts     → generic decodeTransport
                         ↛ model/
model/adapters/tauri-model-network.ts → model/core + host/errors
model/adapters/*admin*   → kernel/{clock,store}
model/adapters/credential-host-tauri.ts → kernel + Host SecureContentHostPort
```

- Host production 禁止 import `model/`。
- Model production 禁止 import `host/contract` 的 Clock/Store 类型。
- `SecureContentHostPort` 仍从 Host contract 消费。
- 测试更新真实路径；不得删行为断言。

## 4. 技术逻辑

允许：`packages/sdk/src/model/adapters/**`、`packages/sdk/src/host/tauri/{model-network.ts,bridge.ts}`、`packages/sdk/test/item-03/**`、`packages/sdk/test/item-02/exact-ref-kernel.test.ts`、crates include_str 路径、ITEM-03 `{README,contract}.md`、本 WO、ITEM-01 roadmap、GOAL.md。

禁止改 fixture expected、public export、Host Rust 实现、M2 WO、历史 accepted WO 正文、`WO-ITEM-03-029`。

## 5. Contract

### CTR-ITEM-03-091

- **Surface：** `model/adapters/tauri-model-network.ts#createTauriModelNetworkHostPort`。不是 package public。Clock/Store 类型 owner 是 Kernel。
- **输入 / 输出：** 既有 prepare/execute/inspect/cancel、错误码、digest 保持；只改 specifier 与文件位置。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-03 model-network suites + Host exact-ref kernel list。
- **版本：** topology revision `1`。恢复 `host/tauri/model-network.ts`、Host 再 import Model core 为 breaking。

## 6. 行为与边界

沿用当前 Behavior。目录移动不得改变 network prepare/execute/inspect/cancel 结果。N/A：029 ModelCall artifact、public Model、Host Rust ACL、并发新语义。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03/model-host-contract-detach.test.ts \
  --maxWorkers=1 --fileParallelism=false

node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
```

item-03 跑两次，case 数不得减少。topology：Host production 零 `model/` specifier；Model production Clock/Store 不从 Host contract 取。生产多节点 SCC 不再含 `{host,model}`。

## 8. 失败与恢复

失败回滚本刀路径切片，不加 shim 或 scanner exemption。

## 9. 开工顺序

先 git-mv model-network，再修 Host bridge 与 Kernel 类型 specifier、测试路径与 topology。未全绿前不得把 GOAL 写成 R-F Gate/M2 已通过。

本 WO 已于 2026-08-27 完成实现与本切片验收。Tauri model-network 归 Model adapter；Host production 零 `model/` specifier；Clock/Store 走 Kernel。03-035 usage store topology 承认 `kernel/atomic-commit-fingerprint.ts`。item-03 两次 `66 files / 931 tests`，`ARCHITECTURE_VALID`。生产多节点 SCC 为 0。不解冻 029，不进入 M2。A 级 Codex fresh scoped review 仍按 GOAL.md §4.6 要求，本记录不把它标成已完成。
