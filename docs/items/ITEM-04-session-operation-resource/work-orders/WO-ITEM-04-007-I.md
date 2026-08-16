# WO-ITEM-04-007-I Prepared-input recover receipt（无 rewrite）

> 本页是 ACT-ITEM-04-007 的 **007-I** 唯一开工入口。实现者只读本页、CTR-ITEM-04-030、已验收 `createPreparedInputResourceWriter`。不得 rewrite published row，不得从 callContext、05-007-E digest 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-007` 切片 `04-007-I` / `CTR-ITEM-04-030` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `recoverPreparedInput`：按 exact refs + `expectedContentDigest` 读回 007-H receipt。**不覆盖** callContext、body read、007 整页 |
| 已完成前置 | `WO-ITEM-04-007-H` `done/accepted` |
| 直接后继 | 05-007 整页仍 blocked。不得把它或 011 / 12-009 标 ready |
| 迁移分类 | `适配复用` 已有 `getPublished`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-H write | **closed** |
| `02` callContext / 05-007-E receiptDigest | **out of scope** |
| `03` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；007-H 回归 6/6；007 ResultResource 142/142；007-B 28/28；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `result-resource.ts`。不 import `function/**`。不 rewrite。

## 1. 功能与目标

给 007-H write 一条 recover：closed 五键 → 007-H receipt **不含** `valueFingerprint`（published manifest 不持有该字段），publish=0。

- `getPublished(resourceRef)` 一次
- session / producedByAttemptRef / kind+mediaType / contentDigest 必须 exact
- `expectedContentDigest` 不符 → `IDEMPOTENCY_CONFLICT`
- foreign / absent / 非 preparation_input 同形 `RESOURCE_NOT_FOUND`
- 不 append、不 publish、不采样 Clock
- `operationRef` 只校验形状并回显；store 不持有 Operation ref

### 1.1 非目标

body `read`；callContext；receiptDigest；007 整页。

## 2. 必要背景与系统边界

05-007 `recoverReceipt` 要 callContext + ITEM-05 receiptDigest。本刀只 recover ITEM-04 已 publish 的 contentDigest/ref 投影，留给 05-007 再算 receiptDigest。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
recoverPreparedInput({ sessionRef, operationRef, attemptRef, resourceRef, expectedContentDigest })
→ getPublished
→ 校验 session / producedByAttemptRef / digest
→ frozen 007-H receipt 或稳定错误
```

加在已验收 `createPreparedInputResourceWriter` 返回值上，不加入 `ResultResourceApi` 五方法。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-I.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/resource-service.ts
packages/sdk/test/fixtures/item-04/prepared-input-recover.v1.json
packages/sdk/test/item-04/prepared-input-recover.test.ts
```

禁止改 007 / 011 整页页首；禁止改 `result-resource.ts`；禁止第六个 `ResultResourceApi` 方法。

闭集：`sessionRef`、`operationRef`、`attemptRef`、`resourceRef`、`expectedContentDigest`。禁止键：`callContext`、`body`、`source`、`receiptDigest`。

## 5. Contract

### CTR-ITEM-04-030

**Surface：** `createPreparedInputResourceWriter().recoverPreparedInput`。无 public export。

**输入 / 输出：** closed 五键 → 007-H receipt 去掉 `valueFingerprint`。

**稳定错误：** `RESOURCE_INVALID`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`。

**Mock / 消费方：** focused `FX-ITEM-04-040`。后继 05-007 recover。

**版本：** `1`。callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host。Clock/publish=0。

## 7. 验收

`prepared-input-recover.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-040",contractVersion:1,cases:[...]}`。至少：extra-key。live：write 后 recover 的 refs/role/bytes/contentDigest 一致、digest 不符冲突、absent 同形 not-found、Clock/publish=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prepared-input-recover.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prepared-input-write.test.ts
git diff --check -- packages/sdk/src/session/application/resource-service.ts packages/sdk/test/fixtures/item-04/prepared-input-recover.v1.json packages/sdk/test/item-04/prepared-input-recover.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 rewrite、callContext、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 recover + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
