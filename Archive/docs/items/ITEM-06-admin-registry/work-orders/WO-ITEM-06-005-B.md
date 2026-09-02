# WO-ITEM-06-005-B ProductFunction 1+2 freeze persist（经已有 freeze-service）

> 本页是 ACT-ITEM-06-005 的 **005-B** 唯一开工入口。实现者只读本页、CTR-ITEM-06-013、已验收 `compileProductFunctionPrepareFreezePlanV1` 与 `AdminFreezeService.freeze`。不得改 `freeze-service.ts`，不得新建第二 bundle writer，不得从 callContext、008 / 010 或 05-007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-06` / `ACT-ITEM-06-005` 切片 `06-005-B` / `CTR-ITEM-06-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `persistProductFunctionPrepareFreezeBundlesV1`：005-A 计划 → 两次已有 `freeze()`（Function 1 + Contract 2）。**不覆盖** callContext、resolveForUse、008 / 010 / 05-007 整页 |
| 已完成前置 | `WO-ITEM-06-005` / `005-A` / `WO-ITEM-04-004-F` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 008 / 010 / 04-011 标 ready |
| 迁移分类 | `适配复用` 已验收 freeze persist + 005-A 计划；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-A 1+2 计划 | **closed** |
| `02` 005 same-kind `freeze()` persist | **closed**（本页只调用，不复制） |
| `03` capability digest 由 App 传入 | **closed as design**（factory 注入；persist 输入禁止该键） |
| `04` 05-007 / 06-008 / 06-010 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；005-A 回归 6/6；005 freeze-service 回归 16/16；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 008 / 010 整页仍 blocked。

**已完成。** 不得把 007 / 008 / 010 整页标 ready。不改 `freeze-service.ts`。

## 1. 功能与目标

给 ProductFunction prepare 一条 Application persist：closed 十键 → 一次 Function bundle + 一次 Contract bundle，二者都走已有 `freeze()`。

05-007 §3.5 已写死：

- Function bundle exact 1 entry；Contract bundle exact 2 distinct entries
- 两 bundle 各自 atomic，不要求跨 kind 同一 instant
- public/application 不提供 capability digest / owner / callback
- `operationRef` 来自已 begin 的 004-F receipt，不是预言 ref

用户结果：

- 合法 persist 返回两份已有 `FrozenResourceReceipt`；Function `resources.length=1`，Contract `resources.length=2` 且顺序等于 005-A
- same 两 key replay 原 receipt；第二次 `freeze` commit=0
- Function 先成功、Contract 失败：Function bundle 已 durable，本刀返回该 `freeze()` 错误，不 rollback
- 形状非法 / extra-key / 禁止键 `capabilityContextDigest` → `ADMIN_INPUT_INVALID`，`freeze`=0

### 1.1 非目标

改 `freeze-service.ts`；第二 bundle codec/CAS；callContext / AbortSignal；`resolveForUse`；007 整页 Port；008 / 010。

## 2. 必要背景与系统边界

005 已验收 same-kind freeze persist。005-A 已验收 1+2 计划。004-F 已给出 durable `operationRef`。本刀只编排，不重写 two-pass。

ITEM-06 独占 `packages/sdk/src/kernel/admin/**` 与 `packages/sdk/test/item-06/**`。禁止改 `freeze-service.ts` / `delete-policy.ts`。

## 3. 架构位置与调用链

```text
createProductFunctionPrepareFreezePersist({ functionFreeze, contractFreeze, capabilityContextDigest })
persist(closed 十键)
→ compileProductFunctionPrepareFreezePlanV1(六键)
→ functionFreeze.freeze({ sessionRef, operationRef, resources: functionResources, capabilityContextDigest: 注入, idempotencyKey: functionIdempotencyKey })
→ contractFreeze.freeze({ sessionRef, operationRef, resources: contractResources, capabilityContextDigest: 注入, idempotencyKey: contractIdempotencyKey })
→ frozen { functionReceipt, contractReceipt }
```

Application 不 import `adapters`。只 type-import freeze-service。不 value-import `createAdminFreezeService`。

### 3.1 只读 accepted source

005-A；`AdminFreezeService.freeze`；`createAdminError`；`canonicalExactRefBytes`。禁止占用 `FX-ITEM-06-001`～`010`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-06-admin-registry/contract.md
docs/items/ITEM-06-admin-registry/behavior.md
docs/items/ITEM-06-admin-registry/README.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-005.md
docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-005-B.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/kernel/admin/prepare-freeze-persist.ts
packages/sdk/test/fixtures/item-06/prepare-freeze-persist.v1.json
packages/sdk/test/item-06/prepare-freeze-persist.test.ts
```

禁止改 007 / 008 / 010 整页页首；禁止改 `freeze-service.ts`。

persist 闭集：`sessionRef`、`operationRef`、`functionRef`、`functionFingerprint`、`inputContractRef`、`inputContractFingerprint`、`outputContractRef`、`outputContractFingerprint`、`functionIdempotencyKey`、`contractIdempotencyKey`。

禁止键：`capabilityContextDigest`、`owner`、`callback`、`execute`、`ownerNamespaceDigest`、`Date`、`clock`。

factory 闭集：`functionFreeze`、`contractFreeze`、`capabilityContextDigest`。digest 必须 `sha256:`+64 hex。`freeze` 必须是 own enumerable function。非法 factory → `RUNTIME_OPTIONS_INVALID`。

`freeze()` 业务错误原样抛出，不换码。

## 5. Contract

### CTR-ITEM-06-013

**Surface：** `packages/sdk/src/kernel/admin/prepare-freeze-persist.ts#createProductFunctionPrepareFreezePersist` / `persist`。无 public export。

**输入 / 输出：** closed 十键 → frozen `{ functionReceipt, contractReceipt }` 或 `ADMIN_INPUT_INVALID` / 已有 freeze 错误。

**稳定错误：** `ADMIN_INPUT_INVALID`；其余只转发 `freeze()`。

**Mock / 消费方：** focused `FX-ITEM-06-011` + 真实 `createAdminFreezeService` live persist。后继 05-007 freeze Port。

**版本：** `1`。改 `freeze-service.ts` / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。capability digest 只来自 factory。N/A：Host secret、dispatch fence。无 `Date`。Function 与 Contract 各最多一次 `freeze`；replay 由已有 freeze 决定。

## 7. 验收

`prepare-freeze-persist.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-06-011",contractVersion:1,cases:[...]}`。至少：extra-key、same-ref。live persist：两 receipt、same-key replay、Function 先于 Contract、stale Function 时 Contract `freeze`=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/prepare-freeze-persist.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/prepare-freeze-plan.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/freeze-service.test.ts
git diff --check -- packages/sdk/src/kernel/admin/prepare-freeze-persist.ts packages/sdk/test/fixtures/item-06/prepare-freeze-persist.v1.json packages/sdk/test/item-06/prepare-freeze-persist.test.ts
```

DoD：仅本切片；007 / 008 / 010 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要改 `freeze-service.ts`、第二 persist owner、或把 007 / 008 / 010 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 persist + fixture + focused test（含真实 freeze live path）。
3. 跑 §7。
4. 不得改 007 / 008 / 010 整页页首。
