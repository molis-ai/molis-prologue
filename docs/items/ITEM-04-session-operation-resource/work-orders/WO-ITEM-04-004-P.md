# WO-ITEM-04-004-P ProductFunction finalize 带 binding digest（一次 CAS）

> 本页是 ACT-ITEM-04-004 的 **004-P** 唯一开工入口。实现者只读本页、CTR-ITEM-04-041、已验收 004-N / 004-M / 05-007-L。不得改 `transitions.ts` / `operation.ts`，不得从 callContext、完整 binding 对象或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-P` / `CTR-ITEM-04-041` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `finalizeProductFunctionPreparationBinding`：004-N 同前缀闸 + 一次 CAS，payload 多 `bindingDigest` / `preparedFingerprint`。**不覆盖** 完整 binding 对象、callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-004-N` / `004-M` / `WO-ITEM-05-007-L` `done/accepted` |
| 直接后继 | 05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 004-N CAS + 007-L 两 digest；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-N finalize CAS | **closed**（本页新方法，不改 004-N 四键闭集） |
| `02` 007-L `bindingDigest` | **closed**（本页只存已有 digest，不重算） |
| `03` 完整 binding 对象 / encoded 65536 行 | **out of scope** |
| `04` callContext / 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 6/6；004-N 回归 6/6；inspect 13/13；stage CAS 10/10；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts`。不改 004-N 四键闭集。

## 1. 功能与目标

05-007 §4.5 第 11 步要求 finalize 一次并带 binding digest。004-N 已能 finalize 但不收 digest。本刀另开一条命令：

- 前缀闸与 004-N 相同（6 facts / 4 stage / rev 6）
- 仍走 004-M after-record（rev 7，状态不变）
- command kind 仍是 `finalize-preparation`
- payload 闭集 `{ expectedStage, bindingDigest, preparedFingerprint }`
- 004-N 四键方法保持不动

用户结果：

- 合法：rev 7，第七条 fact `finalize-preparation`，payload 含两 digest
- same key + 同一两 digest：`replayed`
- same key + 不同 digest：`IDEMPOTENCY_CONFLICT`
- extra-key / 非法 digest / 非法 ref：`OPERATION_INVALID`
- 未写满四边：`RECONCILIATION_REQUIRED`

### 1.1 非目标

完整 `ProductFunctionPreparationBindingV1`；callContext；改 004-N；扩 003 转移表；007 整页。

## 2. 必要背景与系统边界

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。不 import `function/**` / `adapters`。

## 3. 架构位置与调用链

```text
finalizeProductFunctionPreparationBinding({
  operationRef, attemptRef, expectedStage:"model_resolved",
  bindingDigest, preparedFingerprint, stageIdempotencyKey
})
→ 004-N 前缀闸
→ proposeProductFunctionPreparationFinalizeV1
→ payload 带两 digest
→ 一次 guard.commit
```

### 3.1 只读 accepted source

004-N；004-M；007-L digest 形状。禁止占用 `FX-ITEM-04-001`～`050`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-P.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/fixtures/item-04/preparation-finalize-binding-cas.v1.json
packages/sdk/test/item-04/preparation-finalize-binding-cas.test.ts
```

禁止改 `transitions.ts` / `operation.ts`。禁止改 004-N 四键方法。禁止改 007 整页页首。

闭集：`operationRef`、`attemptRef`、`expectedStage`、`bindingDigest`、`preparedFingerprint`、`stageIdempotencyKey`。禁止键：`callContext`、`binding`、`preparedCoreBytes`、`signal`、`callback`、`execute`、`Date`。

`expectedStage` 必须是 `model_resolved`。两 digest 必须 `sha256:`+64 hex。数字字面不得使用下划线。replay fingerprint 必须覆盖两 digest。

## 5. Contract

### CTR-ITEM-04-041

**Surface：** `packages/sdk/src/session/application/operation-service.ts#finalizeProductFunctionPreparationBinding`。加入 `OperationCommandPort`。无 public facade export。

**输入 / 输出：** closed 六键 → `OperationMutationReceipt`（`commandKind=finalize-preparation`）。

**稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。

**Mock / 消费方：** focused `FX-ITEM-04-051`。后继 inspect binding / 05-007 finalize。

**版本：** `1`。完整 binding 对象 / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 Clock、最多一次 CAS。无 `Date`。N/A：Host secret。

## 7. 验收

`preparation-finalize-binding-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-051",contractVersion:1,cases:[...]}`。至少：extra-key。live：四边后 finalize 得 rev 7 且 payload 含两 digest；same-key 同 digest replay；same-key 不同 digest conflict。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-finalize-binding-cas.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-finalize-cas.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/ports/operation-repository.ts packages/sdk/test/fixtures/item-04/preparation-finalize-binding-cas.v1.json packages/sdk/test/item-04/preparation-finalize-binding-cas.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要完整 binding 对象、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加六键 finalize + focused test。
3. 跑 §7。
