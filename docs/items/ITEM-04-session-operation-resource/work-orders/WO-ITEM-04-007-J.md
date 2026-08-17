# WO-ITEM-04-007-J Prepared-input body read（无 rewrite）

> 本页是 ACT-ITEM-04-007 的 **007-J** 唯一开工入口。实现者只读本页、CTR-ITEM-04-031、已验收 007-I recover 与 `openVerifiedRead`。不得 rewrite，不得从 callContext、05-007-E receiptDigest 或 007 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-007` 切片 `04-007-J` / `CTR-ITEM-04-031` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `readPreparedInput`：007-I 校验后经已有 `openVerifiedRead` 读回 canonical JSON bytes。**不覆盖** callContext、007 整页 |
| 已完成前置 | `WO-ITEM-04-007-I` `done/accepted` |
| 直接后继 | [`WO-ITEM-04-007-K`](./WO-ITEM-04-007-K.md)。05-007 / 04-011 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 已有 `openVerifiedRead`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 007-I recover | **closed** |
| `02` callContext / receiptDigest | **out of scope** |
| `03` 05-007 / 04-011 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 5/5；007-H 回归 6/6；007-I 回归 6/6；007 ResultResource 142/142；007-B 28/28；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `result-resource.ts`。不 import `function/**`。不 rewrite。V8 不能 `Object.freeze` 带元素的 `Uint8Array`；本切片返回 fresh copy，调用方改副本不影响 store。

## 1. 功能与目标

给 007-H 已 publish 的 `preparation_input` 读回同一 bytes。

- 先走与 007-I 相同的 getPublished + session/attempt/digest 校验
- `openVerifiedRead({ manifest, offset:0, length:byteLength })`
- 拼接 chunk bytes；`sha256Digest(bytes) === contentDigest`
- 返回 fresh `Uint8Array`；不 publish、不改 revision

### 1.1 非目标

callContext；receiptDigest；rewrite；007 整页。05-007 prepare 对本 read 的调用次数仍是 0（WO-008 handoff）。

## 2. 必要背景与系统边界

05-007 `read` 要 receiptDigest。本刀只按 ITEM-04 contentDigest 读 bytes。ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。

## 3. 架构位置与调用链

```text
readPreparedInput({ sessionRef, operationRef, attemptRef, resourceRef, expectedContentDigest })
→ 007-I 同形校验
→ openVerifiedRead 全长
→ sha256Digest(bytes) === contentDigest
→ frozen Uint8Array
```

加在 `createPreparedInputResourceWriter` 上，不加入 `ResultResourceApi` 五方法。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-007-J.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/resource-service.ts
packages/sdk/test/fixtures/item-04/prepared-input-read.v1.json
packages/sdk/test/item-04/prepared-input-read.test.ts
```

禁止改 007 / 011 整页页首；禁止改 `result-resource.ts`。

闭集同 007-I 五键。禁止键：`callContext`、`receiptDigest`、`body`、`source`。

digest 不符 → `IDEMPOTENCY_CONFLICT`。absent/foreign 同形 `RESOURCE_NOT_FOUND`。integrity 失败 → `RESOURCE_INTEGRITY_FAILED`。

## 5. Contract

### CTR-ITEM-04-031

**Surface：** `createPreparedInputResourceWriter().readPreparedInput`。无 public export。

**输入 / 输出：** closed 五键 → fresh `Uint8Array`。

**稳定错误：** `RESOURCE_INVALID`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RESOURCE_INTEGRITY_FAILED`。

**Mock / 消费方：** focused `FX-ITEM-04-041`。后继 05-007 / WO-008 read。

**版本：** `1`。callContext / 007 整页进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。N/A：Host encryption。publish=0。返回 bytes 与写入 `sourceHex` decode 后逐字节相同。

## 7. 验收

`prepared-input-read.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-041",contractVersion:1,cases:[...]}`。至少：extra-key。live：write `7b7d` 后 read 得 `{` `}`、digest 不符冲突、publish=0。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prepared-input-read.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/prepared-input-recover.test.ts
git diff --check -- packages/sdk/src/session/application/resource-service.ts packages/sdk/test/fixtures/item-04/prepared-input-read.v1.json packages/sdk/test/item-04/prepared-input-read.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 rewrite、callContext、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 加 read + focused test。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
