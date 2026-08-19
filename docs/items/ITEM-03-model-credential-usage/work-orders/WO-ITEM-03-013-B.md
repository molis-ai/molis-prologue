# WO-ITEM-03-013-B Usage receipt identity + receiptDigest Domain

> 本页是 ACT-ITEM-03-013 的 **013-B** 唯一开工入口。实现者只读本页、CTR-ITEM-03-052、已验收 [`013-A`](./WO-ITEM-03-013-A.md) / `prepareUsageCostV1`、013 §4.1 字段、§4.2 identity、§4.5 已写死 receipt tag。这是一份可独立观察的纯 Domain 切片：闭集输入 → 调用 013-A 得 `cost` → §4.2 `usageIdentityDigest`/`ref` → 一份 `receiptDigest` FRAME。**不得把 013 / 010 / 012 整页标 ready。** 不得写 repository / AtomicStore / decimal stored-record / terminal CAS。不得发明 HMAC / queryDigest / 012 网络 digest。不得占用 `FX-ITEM-03-008` / `022` / `035`～`043`。字母是 **`B`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-013` 切片 `03-013-B` / `CTR-ITEM-03-052` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13/13 + 013-A 12/12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Domain `prepareUsageReceiptV1`：identity + `receiptDigest`。**不覆盖** repository、stored-record codec、terminal CAS、013 整页 |
| 已完成前置 | `WO-ITEM-03-013-A` `done/accepted`。ITEM-02 `sha256Digest` / `canonicalExactRefBytes` accepted |
| 直接后继 | [`WO-ITEM-03-013-C`](./WO-ITEM-03-013-C.md) decimal stored-record Domain（`ready/done`，未 accepted）。repository / terminal CAS 仍 leftover。013 / 010 / 012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 013 §4.2 identity + §4.5 receipt tag + 013-A cost；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 013-A cost + §4.2 identity + §4.1 已列字段 | **closed** |
| `02` AtomicStore repository / stored decimal / terminal CAS | **out of scope** |
| `03` 完整 `ModelResolutionReceiptV1` 正文 / Clock proof / current Model / Tokenizer | **out of scope** |
| `04` 013 / 010 / 012 整页 | **out of scope** |

本页关闭 013 的 **receipt identity / digest Domain 半边**。不把 013 标 ready。`receiptDigest` FRAME 已从已列字段闭合，见 §4.3。

## 1. 功能与目标

交付纯 Domain `prepareUsageReceiptV1`：caller 传入已冻 observation、可选 pricing、Attempt/Operation refs、terminal fingerprint、resolution 五键闭集、recordedAtMs、clockFingerprint。函数必须调用已验收 `prepareUsageCostV1` 得到 `cost`，再按 §4.2 算出 `ref`，再按 §4.3 算出 `receiptDigest`。I/O=0。

用户结果：同一 Attempt 恒得同一 `usage-receipt` ref；token/cost/resolution/time 变化只改 `receiptDigest`，不改 identity。unknown cost 仍是成功 receipt，`amountMicros` 恒 `null`。

### 1.1 非目标

`commit-usage.ts`；`usage-repository.ts`；AtomicStore；ITEM-04 `settleAttempt`；读 Store / Clock / current Model / Tokenizer；完整 `ModelResolutionReceiptV1` 正文；Clock authenticity；decimal stored-record codec；HMAC / queryDigest / 012 网络 digest；public Usage API；把 013 / 010 / 012 整页标 ready。

## 2. 必要背景与系统边界

013 整页仍被 terminal/repository 循环挡住。013-A 已收口 cost。identity 公式在 013 §4.2 已写死。`receiptDigest` 字段在 §4.1，§4.2 无预像；§4.5 已写死 tag 与字段序，但未闭合 `canonicalCostBytes` 与指纹/数字字节。本刀只冻 Domain 半边：resolution 只吃五键，Clock 只吃两个 caller 字段，不猜外国正文。

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Domain 只许 kernel 或同域 domain。必须调用 013-A，不得改其 half-up。无 Host。

## 3. 架构位置与调用链

```text
prepareUsageReceiptV1(闭集)
→ closed-copy
→ prepareUsageCostV1({ tokenUsage, pricing? })
→ usageIdentityDigest / ref          # 013 §4.2
→ tokenObservationDigest + canonicalCostBytes + receiptDigest   # §4.3
→ frozen UsageReceiptV1
```

无 I/O、Clock Port、Store、settle。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| kernel | `kernel/sha256.ts`、`kernel/admin/exact-ref.ts` | `sha256Digest` / `sha256Hex` / `canonicalExactRefBytes` |
| 013-A / CTR-017 | `model/domain/usage.ts#prepareUsageCostV1` | `cost`；不重写 |

`canonicalExactRefBytes` throw 映射为 `MODEL_INPUT_INVALID`。

## 4. 技术逻辑

### 4.1 允许修改

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-A.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-B.md
packages/sdk/src/model/domain/usage.ts
packages/sdk/test/fixtures/item-03/usage-receipt-identity-v1.json
packages/sdk/test/item-03/usage-receipt-identity.test.ts
```

禁止改 008/010/012 产品、Store、Host、roadmap、`scripts/check-docs.mjs`、`docs/wyj-verify/**`。禁止占用 `FX-ITEM-03-008` / `022` / `035`～`043`。禁止新建 `013-C` / `007-PUBLIC` / `010-L`。禁止把 013 / 010 / 012 整页页首标 ready。

### 4.2 输入闭集

根键恰好：

`schemaVersion, tokenUsage, operationRef, attemptRef, terminalFingerprint, resolution, recordedAtMs, clockFingerprint`，外加可选 `pricing`。

- `schemaVersion` 恰好 `1`
- `tokenUsage` / `pricing` 交给已验收 `prepareUsageCostV1`；它失败则本刀原样 `MODEL_INPUT_INVALID`
- `operationRef` kind=`operation`；`attemptRef` kind=`attempt`；id/revision 走 accepted ExactRef
- `terminalFingerprint` / `clockFingerprint`：`sha256:` + 64 小写 hex
- `resolution` 恰好五键，禁止完整 resolution receipt 正文：`ref, digest, modelRef, modelFingerprint, providerId`
  - `ref` kind=`model-resolution-receipt`
  - `digest` / `modelFingerprint`：`sha256:` + 64 小写 hex
  - `modelRef` kind=`model`
  - `providerId`：CTR-001 `^[a-z0-9]+(?:[._-][a-z0-9]+)*$`，UTF-8 `1..128`
- `recordedAtMs`：primitive integer、`0..Number.MAX_SAFE_INTEGER`、非 `-0`
- extra-key / `origin` / `path` / `url` / `authorization` / `execute` / `dispatch` / `fetch` / `Date` / `store` / `settle` / `list` / `owner` / `receiptDigest` / accessor / 非 `Object.prototype`：`MODEL_INPUT_INVALID`，SHA=0

不得读 Store / Clock / current Model / Tokenizer / settle。

### 4.3 Identity 与 receiptDigest FRAME（已闭合）

`FRAME(bytes)=u32be(length)||bytes`。`EMPTY` 为零长字节。普通字符串 / digest 字面 = `UTF8(s)`。`canonicalDecimal(n)` = 无 `+`、无前导 0 的十进制（`0` 除外），bigint 同形，范围 `0..10^20-1`。

**Identity（013 §4.2 逐字）：**

```text
usageIdentityDigestBytes = SHA256(
  UTF8("prologue-model-usage-identity-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef, "operation"))
  || FRAME(canonicalExactRefBytes(attemptRef, "attempt"))
)
ref = {
  kind: "usage-receipt",
  id: "usage-receipt:" + lowercaseHex(usageIdentityDigestBytes),
  revision: 1
}
```

`lowercaseHex` 是 32 字节 SHA 的 64 位小写 hex，**不含** `sha256:` 前缀。只调 kernel `sha256Hex` / `sha256Digest`。

**Observation 槽（013 §4.5 已写死 tag，不是新 tag）：**

```text
tokenObservationDigest = SHA256(
  UTF8("prologue-model-token-usage-observation-v1\0")
  || FRAME(UTF8(provenance))
  || FRAME(inputTokens === null ? EMPTY : UTF8(canonicalDecimal(inputTokens)))
  || FRAME(outputTokens === null ? EMPTY : UTF8(canonicalDecimal(outputTokens)))
  || FRAME(variant 无 estimateRuleVersion ? EMPTY : UTF8(estimateRuleVersion))
  || FRAME(variant 无 estimatorFingerprint ? EMPTY : UTF8(estimatorFingerprint))
  || FRAME(variant 无 reasonCode ? EMPTY : UTF8(reasonCode))
)
```

缺席槽是零长 `EMPTY`，不是字符串 `"undefined"`。不把 caller `observationDigest` 写入本槽；该字段只随 `tokenUsage` 拷到输出。不重算 013-A pricing digest。

**`canonicalCostBytes`（本刀用已列 `UsageCostV1` 字段闭合；不发明 cost tag）：**

声明序七槽：`status, currency, amountMicros, priceVersion, pricingSnapshotDigest, calculationRuleVersion, reasonCode`。

```text
canonicalCostBytes =
  FRAME(UTF8(status))
  || FRAME(status === "estimated" ? UTF8("USD") : EMPTY)
  || FRAME(amountMicros === null ? EMPTY : UTF8(canonicalDecimal(amountMicros)))
  || FRAME(variant 无 priceVersion ? EMPTY : UTF8(priceVersion))
  || FRAME(variant 无 pricingSnapshotDigest ? EMPTY : UTF8(pricingSnapshotDigest))
  || FRAME(variant 无 calculationRuleVersion ? EMPTY : UTF8(calculationRuleVersion))
  || FRAME(variant 无 reasonCode ? EMPTY : UTF8(reasonCode))
```

**`receiptDigest`（013 §4.5 已写死 tag + 字段序；一次 receipt FRAME；不含 `schemaVersion` / `receiptDigest` 自身）：**

```text
receiptDigest = SHA256(
  UTF8("prologue-model-usage-receipt-v1\0")
  || FRAME(canonicalExactRefBytes(ref, "usage-receipt"))
  || FRAME(canonicalExactRefBytes(operationRef, "operation"))
  || FRAME(canonicalExactRefBytes(attemptRef, "attempt"))
  || FRAME(UTF8(terminalFingerprint))
  || FRAME(canonicalExactRefBytes(resolution.ref, "model-resolution-receipt"))
  || FRAME(UTF8(resolution.digest))
  || FRAME(canonicalExactRefBytes(resolution.modelRef, "model"))
  || FRAME(UTF8(resolution.modelFingerprint))
  || FRAME(UTF8(resolution.providerId))
  || FRAME(UTF8(tokenObservationDigest))
  || FRAME(canonicalCostBytes)
  || FRAME(UTF8(canonicalDecimal(recordedAtMs)))
  || FRAME(UTF8(clockFingerprint))
)
```

不读完整 `ModelResolutionReceiptV1`。不复验 Clock proof。不发明 HMAC / queryDigest / 012 网络 digest。SHA 输出带 `sha256:` 前缀。

成功输出递归 freeze 的 `UsageReceiptV1`（013 §4.1）：`schemaVersion=1`、`ref`、`operationRef`、`attemptRef`、`terminalFingerprint`、`resolutionRef=resolution.ref`、`resolutionReceiptDigest=resolution.digest`、`modelRef`、`modelFingerprint`、`providerId`、拷贝后的 `tokenUsage`、013-A 的 `cost`、`recordedAtMs`、`clockFingerprint`、`receiptDigest`。

## 5. Contract

### CTR-ITEM-03-052

**Surface：** `packages/sdk/src/model/domain/usage.ts#prepareUsageReceiptV1`。无 public export。无 Port。

**输入 / 输出：** §4.2 闭集 → frozen `UsageReceiptV1`。

**稳定错误：** 形状非法 = `MODEL_INPUT_INVALID`。无新码。cost unknown 不是错误。

**Mock / 消费方：** focused `FX-ITEM-03-044`。013-A 回归。后继 013 repository。无 Host 声称。

**版本：** schema `1`。改 identity / receipt tag / 字段序 / 把 Store / settle / 013 整页标 ready 为 breaking。

## 6. 行为与边界

N/A：Operation 变迁、network、secret、Host Clock/Store。无 `Date` / `Math` 浮点。error message = code。JSON 无 prompt/secret/path/owner。unknown 的 `amountMicros` 必须 `null`。同输入两次逐字段相同。同 Attempt 不同 token/cost → 同 `ref`、不同 `receiptDigest`。无 durable 状态，故无 crash replay / CAS。

## 7. 验收

`usage-receipt-identity-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-044",contractVersion:1,cases:[...]}`。独立 oracle 手写 FRAME / SHA，禁止 import candidate helper 生成 expected。至少：

| id | expected |
|---|---|
| `reported-priced` | cost estimated；`ref.id` 以 `usage-receipt:` 开头；`receiptDigest` 匹配 oracle |
| `same-attempt-same-ref` | 同 op/attempt、不同 token → 同 `ref`、不同 `receiptDigest` |
| `different-attempt` | 不同 `attemptRef` → 不同 `ref` |
| `unknown-tokens` | cost `usage_unknown`；amount `null`；仍有 `ref`+`receiptDigest` |
| `price-unavailable` | 无 `pricing` → cost `price_unavailable`；identity 仍稳定 |
| `extra-key` | `MODEL_INPUT_INVALID` |
| `resolution-extra` | `resolution` 带 `frozenModel` → `MODEL_INPUT_INVALID` |
| `invalid-time` | `recordedAtMs=-0` → `MODEL_INPUT_INVALID` |

源码必须含 `prepareUsageCostV1(`。不得含 `appendOnce` / `AtomicStore` / `settleAttempt` / `HMAC` / `queryDigest` / `new Date`。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-receipt-identity.test.ts packages/sdk/test/item-03/usage-domain.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-receipt-identity.test.ts
git diff --check -- packages/sdk/src/model/domain/usage.ts packages/sdk/test/fixtures/item-03/usage-receipt-identity-v1.json packages/sdk/test/item-03/usage-receipt-identity.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain `prepareUsageReceiptV1`；必须调用 `prepareUsageCostV1`
- [x] Store / settle / Model Admin / Clock 调用次数=0
- [x] 013 / 010 / 012 整页仍 blocked
- [x] review Blocker/P1=0

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1/P2=`0/0/0`。focused 13/13；013-A 回归 12/12；合计 25/25；isolated tsc 0；`ARCHITECTURE_VALID`。013 / 010 / 012 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

无 durable 状态。需要 append、stored-record、settle、完整 resolution 正文、Clock proof，或把 013 / 010 / 012 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。013 / 010 / 012 整页仍 blocked。
2. 在 `usage.ts` 增加 `prepareUsageReceiptV1` + `FX-ITEM-03-044` + focused。
3. 跑 §7。不得改 roadmap。不得 commit。

**已完成。** 不得实现 Store / settle / Model Admin。不得把 013 整页标 ready。
