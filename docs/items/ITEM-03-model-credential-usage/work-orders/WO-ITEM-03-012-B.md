# WO-ITEM-03-012-B Model dispatch prepare Port

> 本页是 ACT-ITEM-03-012 的 **012-B** 唯一开工入口。实现者只读本页、CTR-ITEM-03-025、已验收 012-A / 008-LOCK。这是一份可独立观察的切片：两阶段 dispatch 的 prepare Port 只注入 012-A compile，交出 `{phase:"prepare",providerEffect:0}`，**不调 Host / execute**。不得把 012 / 010 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-B` / `CTR-ITEM-03-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createModelDispatchPrepare`：注入 012-A compile。**不覆盖** Host execute、两阶段 execute、012 整页 |
| 已完成前置 | `WO-ITEM-03-012-A` / `WO-ITEM-05-008-LOCK` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-HOOK`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-HOOK.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-TIE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-TIE.md)。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 012-A compile + 010-E Port 形状；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 012-A / 008-LOCK | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

## 1. 功能与目标

008 已能 durable 投影 `run.prepare`。下一步要把 012-A compile 收成可注入 Port，且 Provider effect 恒 0：

- extra-key / `execute` / `dispatch`：`MODEL_INPUT_INVALID`，compile=0
- 合法：`phase="prepare"`，`providerEffect=0`，compile=1
- 禁止键含 `fetch` / `Date` / `prepareOrReplay` / `adapter`
- 不 import `adapters/` / `session/application` / `function/**` / `host/`

### 1.1 非目标

Host / execute / credential / Policy；改 012-A / 008-LOCK 产品文件；012 整页。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。`compile.compileModelDispatchPrepare` 注入 012-A。无 `Date`。不发明 digest。

## 3. 架构位置与调用链

```text
createModelDispatchPrepare({ compile })
prepare({ schemaVersion:1, requestBodyDigest, providerEffect:0 })
→ compile.compileModelDispatchPrepare(三键)
→ { schemaVersion:1, phase:"prepare", providerEffect:0 }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-A.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-B.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/application/dispatch-prepare.ts
packages/sdk/test/item-03/dispatch-prepare.test.ts
```

禁止改 012-A / adapter / 008 产品文件。数字字面不得下划线。

factory `{compile}` 须有 `compileModelDispatchPrepare`。

## 5. Contract

### CTR-ITEM-03-025

**Surface：** `packages/sdk/src/model/application/dispatch-prepare.ts#createModelDispatchPrepare`。无 public export。

**输入 / 输出：** 三键 → `{phase:"prepare",providerEffect:0}`。

**稳定错误：** extra-key / `execute` / 非法 `providerEffect` `MODEL_INPUT_INVALID`。

**Mock / 消费方：** 组合测试。后继 012 Host prepare。

**版本：** `1`。调用 execute / Host / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。compile 失败按 `MODEL_INPUT_INVALID` 关闭。

## 7. 验收

合法闭集 `phase=prepare` 且 `providerEffect=0`，compile=1。extra-key / `execute` 零 compile。012-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/dispatch-prepare.test.ts packages/sdk/test/item-03/dispatch-prepare-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 intent 不进入 Host。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。012 / 010 / 008 整页保持 blocked。
