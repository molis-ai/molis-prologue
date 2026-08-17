# WO-ITEM-04-007-K Product Function prompt-intent Resource body

> 本页是 ACT-ITEM-04-007 的 **007-K** 唯一开工入口。实现者只读本页、CTR-ITEM-04-061、已验收 007-H/I/J 与 004-AG。这是一份可独立观察的 Resource 切片：把 caller 已给的 opaque bytes 写成 `product_function_prompt_intent`，再 recover/read 同一正文。不得发明 codec，不得发明 digest 算法，不得改 `result-resource.ts`，不得 import `function/**`，不得把 007 / 008 / 04-011 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-007` 切片 `04-007-K` / `CTR-ITEM-04-061` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `createPromptIntentResourceWriter`：write / recover / read。**不覆盖** ITEM-03 message codec、`receiptDigest` 预像、PromptBuilder、004-AG 改键、008 整页 |
| 已完成前置 | `WO-ITEM-04-007-H` / `007-I` / `007-J` / `004-AG` `done/accepted` |
| 直接后继 | [`WO-ITEM-05-008-WRITE`](../../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WRITE.md)。007 / 008 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 007-H publish + 已有 `sha256Digest`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-H/I/J Store write/recover/read | **closed** |
| `02` 004-AG recordPrompt receipt | **closed**（本页只写正文，不改 Operation fact） |
| `03` ITEM-03 intent codec / 05 receiptDigest | **out of scope** |
| `04` 007 / 008 / 04-011 / FX-015 | **out of scope** |

## 1. 功能与目标

008 已写死 role / mediaType。04 只持久化 caller bytes，用已有 `sha256Digest` 核对 `contentDigest`：

- extra-key：`RESOURCE_INVALID`，publish=0
- write：revision-1，`kind=json`，`role=product_function_prompt_intent`，`mediaType=application/vnd.prologue.model-input-intent-v1+json`
- same key + same bytes replay 原 receipt
- recover / read 同一 refs 与 bytes；digest 不符 `IDEMPOTENCY_CONFLICT`
- 不 parse messages，不写 Operation，不调 builder
- `bindDispatchedAttempt`=0

### 1.1 非目标

codec；`receiptDigest`；callContext；改 007-H 八键；008 整页。

## 2. 必要背景与系统边界

复用 007-H preparation fence 与 `consumeAndPublish`。ITEM-04 独占 `session/**` 与 `test/item-04/**`。无 `Date`。

## 3. 架构位置与调用链

```text
createPromptIntentResourceWriter({ store, sessionBindings, preparedAttemptBindings, clock, ownerScope })
write({ sessionRef, operationRef, attemptRef, resourceId, sourceHex,
        canonicalUtf8Bytes, messageIntentFingerprint, idempotencyKey })
→ compile write-intent / persist-record
→ bindSession + bindPreparedAttempt
→ consumeAndPublish
→ { resourceRef, sessionRef, operationRef, attemptRef, role, mediaType,
    canonicalUtf8Bytes, messageIntentFingerprint, contentDigest }
recover / read：007-I/J 同形，mediaType 用本页字面
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-J.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-K.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AG.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-PROMPT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/session/domain/prompt-intent-resource.ts
packages/sdk/src/session/application/resource-service.ts
packages/sdk/test/fixtures/item-04/prompt-intent-resource.v1.json
packages/sdk/test/item-04/prompt-intent-resource.test.ts
```

禁止改 `result-resource.ts`、007-H 闭集、`transitions.ts`；禁止占用 `FX-ITEM-05-015`。数字字面不得下划线。

write 八键。禁止键：`callContext`、`callback`、`builder`、`body`、`source`、`role`、`mediaType`、`kind`、`receiptDigest`、`valueFingerprint`。

`contentDigest = sha256Digest(source)`。不计算 008 `receiptDigest`。lineage=`[]`。retention=`session`。

recover 五键同 007-I；receipt 不含 `messageIntentFingerprint`。read 返回 fresh `Uint8Array`。

## 5. Contract

### CTR-ITEM-04-061

**Surface：** `packages/sdk/src/session/application/resource-service.ts#createPromptIntentResourceWriter`。不加入 `ResultResourceApi` 五方法。

**输入 / 输出：** write 八键 → frozen receipt；recover 五键 → 无 fingerprint 的 receipt；read 五键 → bytes。

**稳定错误：** `RESOURCE_INVALID`、`RESOURCE_UNAVAILABLE`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RESOURCE_INTEGRITY_FAILED`。

**Mock / 消费方：** focused `FX-ITEM-04-071`。后继 05 编排。

**版本：** `1`。codec / receiptDigest / callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host secret。无 `Date`。正文不进 Operation。

## 7. 验收

`prompt-intent-resource.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-071",contractVersion:1,cases:[...]}`。至少 extra-key。live：write 后 recover/read 同一 bytes；same-key replay；`bindDispatchedAttempt`=0。007-H/I/J 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prompt-intent-resource.test.ts packages/sdk/test/item-04/prepared-input-write.test.ts packages/sdk/test/item-04/prepared-input-read.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要改 Domain 配对、发明 codec、或把 007 / 008 / 04-011 整页标 ready 时停止。

## 9. 开工顺序

页首已 `ready / done`。007 / 008 / 04-011 整页保持 blocked。
