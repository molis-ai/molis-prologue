# WO-ITEM-03-012-A Model dispatch prepare intent

> 本页是 ACT-ITEM-03-012 的 **012-A** 唯一开工入口。实现者只读本页、CTR-ITEM-03-024、已验收 010-E / 008-CLOSE。这是一份可独立观察的 Domain 切片：两阶段 dispatch 的 prepare 阶段只编译闭集 intent，**Provider effect 恒 0**。不得调用 Host / execute / `mark-dispatched`，不得把 012 / 010 / 05-008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-012` 切片 `03-012-A` / `CTR-ITEM-03-024` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `compileModelDispatchPrepareIntentV1`。**不覆盖** Host execute、两阶段 Port、012 整页 |
| 已完成前置 | `WO-ITEM-03-010-E` / `WO-ITEM-05-008-CLOSE` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-PREP`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PREP.md) 已 `done`；下一主链路 [`WO-ITEM-05-008-PRIME`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PRIME.md)。012 / 010 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 010-E `providerEffect=0` + 012 prepare 字面；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 010-E / 008-CLOSE | **closed** |
| `02` 012 Host / execute | **out of scope** |
| `03` 012 / 010 / 008 整页 | **out of scope** |

## 1. 功能与目标

012 两阶段 Port 的 prepare 必须先有可观察闭集：

- extra-key / `execute` / `dispatch`：`MODEL_INPUT_INVALID`
- 合法：`phase="prepare"`，`providerEffect=0`
- `providerEffect` 必须是 `0`
- 禁止键含 `fetch` / `Date` / `prepareOrReplay`
- 不 import `session/application` / `function/**` / `adapters/`

### 1.1 非目标

Host / execute / 两阶段 Port；改 010-E；012 整页。

## 2. 必要背景与系统边界

ITEM-03 独占 `model/**` 与 `test/item-03/**`。无 `Date`。不发明 digest。

## 3. 架构位置与调用链

```text
compileModelDispatchPrepareIntentV1({
  schemaVersion:1, requestBodyDigest, providerEffect:0
})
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
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/model/domain/dispatch-prepare-intent.ts
packages/sdk/test/item-03/dispatch-prepare-intent.test.ts
```

禁止改 010-E / adapter 产品文件。数字字面不得下划线。

## 5. Contract

### CTR-ITEM-03-024

**Surface：** `packages/sdk/src/model/domain/dispatch-prepare-intent.ts#compileModelDispatchPrepareIntentV1`。无 public export。

**输入 / 输出：** 三键 → `{phase:"prepare",providerEffect:0}`。

**稳定错误：** extra-key / 非法 `providerEffect` `MODEL_INPUT_INVALID`。

**Mock / 消费方：** focused。后继 012 prepare Port。

**版本：** `1`。调用 execute / Host / 012 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。

## 7. 验收

合法闭集 `phase=prepare` 且 `providerEffect=0`。extra-key / `execute` 失败。010-E 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/dispatch-prepare-intent.test.ts packages/sdk/test/item-03/prepared-attempt-request-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

非法 intent 不进入 Host。不自动 execute。

## 9. 开工顺序

页首已 `ready / done`。012 / 010 / 008 整页保持 blocked。
