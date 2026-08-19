# WO-ITEM-03-013-D Usage receipt persist/get Application

> 本页是 ACT-ITEM-03-013 的 **013-D** 唯一开工入口。实现者只读本页、CTR-ITEM-03-054、已验收 [`013-B`](./WO-ITEM-03-013-B.md) `UsageReceiptV1`、[`013-C`](./WO-ITEM-03-013-C.md) cost codec、013 §4.2 `appendOnce`/`get`、已验收 `WO-ITEM-12-009-D` / `WO-ITEM-10-004-A` persist/get 姿势。这是一份可独立观察的 Application 切片：caller 给已冻 `UsageReceiptV1` → 013-C encode cost 槽 → AtomicStore CAS `expectedRevision=0`；`get` decode cost 槽后交出 `UsageReceiptV1`。**不得把 013 / 010 / 012 整页标 ready。** 不得写 Host。不得 `list` / `update` / `delete`。不得接线 terminal CAS / Clock proof / 008 pricing。不得发明 HMAC / queryDigest。不得占用 `FX-ITEM-03-008` / `044` / `045` / `022` / `035`～`043`。字母是 **`D`**。不要用 G/H/R。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-013` 切片 `03-013-D` / `CTR-ITEM-03-054` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + 013-C 18 + 013-B 13 + 013-A 12；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `bindUsageReceiptStoreV1`：persist/get。**不覆盖** terminal CAS、Clock、008 pricing、Tokenizer、013 整页、FX-008 64 cases |
| 已完成前置 | `WO-ITEM-03-013-A` / `013-B` / `013-C` `done/accepted`。ITEM-02 `AtomicStorePort` / `createAtomicStoreKernel` accepted |
| 直接后继 | [`WO-ITEM-03-013-E`](./WO-ITEM-03-013-E.md) Usage commit Application（`ready/done`，待独立评审）。terminal CAS / Clock / 008 pricing / Tokenizer 仍 leftover。013 / 010 / 012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 013 §4.2 append-once + 013-C codec + 009-D factory 捕获 + 10-004-A AtomicStore CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 013-B frozen `UsageReceiptV1` + 013-C cost encode/decode + 013 §4.2 kind/id/codec/`expectedRevision=0` | **closed** |
| `02` terminal CAS / `usageReceiptRefs` / 04-004 | **out of scope** |
| `03` Clock authenticity / 008 pricing producer / Tokenizer / CTR-005 public | **out of scope** |
| `04` FX-008 64 cases / 013 整页 44-case Plan | **out of scope**（本刀 `FX-ITEM-03-046`） |
| `05` 013 / 010 / 012 整页 | **out of scope** |

leftover 已把 **repository / `appendOnce` / AtomicStore** 与 terminal / Clock / 008 拆成独立半边。本刀只冻 persist/get。不绑 `settleAttempt`。不把 013 标 ready。

## 1. 功能与目标

`bindUsageReceiptStoreV1(input)`：

1. 闭集键恰好 `schemaVersion, store, owner`。`schemaVersion` 恰好 `1`。
2. `store` 必须有可枚举 data-descriptor 函数 `get` 与 `commit`。用 `Function.prototype.bind` 各捕获一次。禁止要求或调用 `list`。
3. `owner` 为 accepted `OwnerScope`（`appId` + `ownerSubjectId`）。
4. extra-key / `list` / `update` / `delete` / `settle` / `execute` / `Date` / `HMAC` / `queryDigest` / accessor / 非 `Object.prototype` → `MODEL_INPUT_INVALID`。
5. 合法输出冻结 `{ persist, get }`。

`persist(raw)` 闭集恰好 `schemaVersion, receipt, idempotencyKey`：

1. 闭集拷贝。失败 = `MODEL_INPUT_INVALID`，Store=0。
2. `receipt` 是已冻 **013-B `UsageReceiptV1`**（不收 013-B 输入闭集，不重跑 `prepareUsageReceiptV1`）。
3. 必须先调 `encodeUsageCostStoredRecordV1(receipt.cost)`。失败原样 `MODEL_INPUT_INVALID`，commit=0。
4. stored 字段与 receipt 相同，仅 `cost` 换成 013-C stored。禁止 bigint 进入 live graph。
5. `captured.get`：`kind="model.usage-receipt"`、`id=receipt.ref.id`、`codecId="prologue.model.usage-receipt"`、`codecVersion=1`。
6. 无行：`captured.commit`，`expectedRevision=0`，无 lease；`idempotencyKey` 只进 kernel commit（不写进 stored 值）；fingerprint 走 `computeAtomicCommitFingerprint`。
7. 有行：013-C decode cost；`receiptDigest` 相同 → 交回已存原值，commit=0；digest 不同 → `IDEMPOTENCY_CONFLICT`，旧行不变，commit=0。
8. `REVISION_CONFLICT`：exact get 一次。同 digest → replay；异 digest → `IDEMPOTENCY_CONFLICT`；仍缺行 → `USAGE_UNAVAILABLE`。禁止自动二次 CAS。

`get(raw)` 闭集恰好 `schemaVersion, ref`：

1. `ref` kind=`usage-receipt`，`revision=1`。非法 = `MODEL_INPUT_INVALID`，Store get=0。
2. `captured.get` 一次。无行 / 外 owner 同形 miss = `USAGE_UNAVAILABLE`。不 silent latest，不合成 unknown receipt。
3. 必须调 `decodeUsageCostStoredRecordV1(stored.cost)`。失败原样 `STORAGE_CORRUPT`。
4. 成功交出冻结 `UsageReceiptV1`（estimated `amountMicros` 为 bigint）。

bind 后改原 `store.commit` / `store.get` 不得影响已捕获实现。测试注入 `createAtomicStoreKernel`。不写 Host。

### 1.1 非目标

`commit-usage.ts`；`settleAttempt`；terminal CAS / `usageReceiptRefs`；Clock Port / authenticity；current Model / 008 pricing；Tokenizer；`list` / `update` / `delete` / query；HMAC / queryDigest；FX-008 64 cases；public Usage API；把 013 / 010 / 012 整页标 ready。

## 2. 必要背景与系统边界

013 整页仍被 terminal 循环、04-004、008 pricing 挡住。013-A/B/C 已关 Domain。`BLOCK-03-013-04/10/11` 剩下的可观察半边是：encode→AtomicStore→decode、`expectedRevision=0`、exact get/replay、same Attempt 不同 digest 冲突。这不要求 Plan 整页 64 cases，也不要求 ITEM-04 terminal 引用。orphan 不可进 Budget/query 仍归后继；本刀无 list，故扫不到。

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Application 只许 kernel / 同域 domain / 同域 ports。AtomicStore 类型与 `computeAtomicCommitFingerprint` 只从 `kernel/store.js` 进。禁止 import `storage/atomic-store.js`、`host/`、`createRuntimeHostError`。禁止改 013-A/B/C 产品。

## 3. 架构位置与调用链

```text
已冻 UsageReceiptV1
→ bindUsageReceiptStoreV1({schemaVersion:1, store, owner})
→ persist：encodeUsageCostStoredRecordV1 → AtomicStore get → CAS expectedRevision=0
→ get：AtomicStore get → decodeUsageCostStoredRecordV1 → frozen UsageReceiptV1
```

后继 [`013-E`](./WO-ITEM-03-013-E.md) commit Application / terminal binding 才消费 persist 结果。本刀调用链止于 repository persist/get。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 013-B / CTR-052 | `UsageReceiptV1` | 不重算 identity / digest |
| 013-C / CTR-053 | encode/decode cost stored | 不改 decimal grammar |
| 013 §4.2 | kind / id / codec / expectedRevision=0 / 冲突规则 | 不写 list |
| ITEM-02 | `AtomicStorePort` / kernel fingerprint | 不写 Host；测试注入 kernel |

## 4. 技术逻辑

### 4.1 允许修改

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-C.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-D.md
packages/sdk/src/model/application/usage-receipt-store.ts
packages/sdk/src/model/ports/usage-repository.ts
packages/sdk/test/fixtures/item-03/usage-receipt-store-v1.json
packages/sdk/test/item-03/usage-receipt-store.test.ts
```

禁止改 `usage.ts`（013-A/B/C 产品）、008/010/012 产品、Host、roadmap、`scripts/check-docs.mjs`、`docs/wyj-verify/**`。禁止占用 `FX-ITEM-03-008` / `044` / `045` / `022` / `035`～`043`。禁止新建 `012-K` / `005-E` / `007-PUBLIC` / `010-L` / `011-A` / `27-009-E`。禁止把 013 / 010 / 012 整页页首标 ready。禁止接线 execute → planted resolver。

### 4.2 Port 与 stored 形状

`ports/usage-repository.ts` **只声明** `{ persist, get }` 与 kind/codec 字面。无 `list` / `update` / `delete`。无 AtomicStore 实现。factory 在 application。

```ts
export const USAGE_RECEIPT_STORE_KIND = "model.usage-receipt";
export const USAGE_RECEIPT_CODEC_ID = "prologue.model.usage-receipt";
export const USAGE_RECEIPT_CODEC_VERSION = 1;

export interface UsageReceiptRepository {
  persist(input: unknown): Promise<UsageReceiptStoreResultV1>;
  get(input: unknown): Promise<UsageReceiptStoreResultV1>;
}
```

`UsageReceiptStoredRecordV1` 与 `UsageReceiptV1` 同键；唯一差别是 `cost: UsageCostStoredRecordV1`。不把 `owner` / `lastCommand` / `idempotencyKey` 写入 stored 值。JSON codec 在 application。`idempotencyKey`：UTF-8 `1..256`、无 NUL；只给 `store.commit`。

persist 成功返回 **decode 后的** domain receipt（bigint 重建、deep-freeze），不是输入引用。

### 4.3 Receipt 闭集与控制顺序

persist 的 `receipt` 必须是普通对象 closed-copy，键恰好 013 §4.1：`schemaVersion, ref, operationRef, attemptRef, terminalFingerprint, resolutionRef, resolutionReceiptDigest, modelRef, modelFingerprint, providerId, tokenUsage, cost, recordedAtMs, clockFingerprint, receiptDigest`。`ref.kind="usage-receipt"` 且 `revision=1`。不重算 `receiptDigest`，不重跑 013-B。extra / accessor / 显式 undefined = `MODEL_INPUT_INVALID`，get/commit=0。

控制顺序：closed-copy bind → 捕获 get/commit → persist 时 closed-copy receipt/key → 013-C encode → **先 get 再决定** commit。禁止先 CAS 再比较 digest。get 路径：closed-copy ref → get 一次 → decode cost → freeze。Store throw 非 `REVISION_CONFLICT` 映射 `USAGE_UNAVAILABLE`。产品文件不得 import `createAtomicStoreKernel`。

## 5. Contract

### CTR-ITEM-03-054

**Surface：** `packages/sdk/src/model/application/usage-receipt-store.ts#bindUsageReceiptStoreV1`；`packages/sdk/src/model/ports/usage-repository.ts` 的 `{persist,get}` 类型。无 public export。无 list。

**输入 / 输出：** `{schemaVersion, store, owner}` → `{ persist, get }`。persist `{schemaVersion, receipt: UsageReceiptV1, idempotencyKey}` → frozen `UsageReceiptV1`。get `{schemaVersion, ref}` → frozen `UsageReceiptV1`。

**稳定错误：** 形状/extra-key/非法 receipt/key/ref = `MODEL_INPUT_INVALID`。013-C encode 失败原样 `MODEL_INPUT_INVALID`。013-C decode 失败原样 `STORAGE_CORRUPT`。same Attempt 不同 `receiptDigest` = `IDEMPOTENCY_CONFLICT`（旧行不变）。get miss / 外 owner miss / Store 不可用 = `USAGE_UNAVAILABLE`。不得在本切片发明 `USAGE_INVALID` / `RECONCILIATION_REQUIRED` 映射。

**Mock / 消费方：** focused `FX-ITEM-03-046`。测试注入 `createAtomicStoreKernel`。013-C / 013-B / 013-A 回归。后继 [`013-E`](./WO-ITEM-03-013-E.md) commit Application / terminal。不得当 ledger / settle / Budget 已通。无 Host 声称。

**版本：** schema `1`。改 kind/codec/`expectedRevision=0`、digest 冲突规则、加 list、标 013 ready 为 breaking。

## 6. 行为与边界

N/A：network、secret、Host Clock authenticity、terminal CAS。无 `Date` / `Math` 浮点。error message = code。JSON 无 prompt/secret/path。unknown `amountMicros` 必须 `null`。无 JS mutex。CAS 只属 AtomicStore。

并发：same Attempt/same digest，`expectedRevision=0` 恰好一个 winner，其余 exact get 原值。same Attempt/不同 digest 永不覆盖。跨 owner miss = `USAGE_UNAVAILABLE`。

崩溃：append 前 crash → 无行，可 same persist。response loss → exact get；同 digest replay，缺行才允许 same persist，异 digest conflict。畸形 stored → `STORAGE_CORRUPT`，不 rewrite。

## 7. 验收

`usage-receipt-store-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-046",contractVersion:1,cases:[...]}`。测试用 `prepareUsageReceiptV1` 造已冻 receipt；禁止 import candidate helper 生成 expected。至少：

| id | 路径 | expected |
|---|---|---|
| `persist-get-estimated` | persist→get | estimated bigint 还原；再 persist 同 digest replay；commit=1 |
| `persist-get-unknown` | persist→get | `amountMicros===null`；reason 保留 |
| `same-attempt-conflict` | 同 op/attempt 不同 digest | `IDEMPOTENCY_CONFLICT`；get 仍为第一份；commit=1 |
| `get-miss` | 未知 ref | `USAGE_UNAVAILABLE` |
| `encode-fail` | 非法 receipt | `MODEL_INPUT_INVALID`；commit=0 |
| `extra-key` | bind 根带 `list` | `MODEL_INPUT_INVALID` |
| `bind-capture` | bind 后改原 `store.commit` | 仍走捕获实现 |
| `corrupt-cost` | stored decimal `"01"` | `STORAGE_CORRUPT` |

源码必须含 `encodeUsageCostStoredRecordV1`、`decodeUsageCostStoredRecordV1`、`computeAtomicCommitFingerprint`、`expectedRevision`。不得含 `settleAttempt` / `HMAC` / `queryDigest` / `new Date` / `store.list` / `createAtomicStoreKernel`（产品文件）。不得改 013-A 公式或 013-B tag。fixture 不得匹配 `authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|/Users/`。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-receipt-store.test.ts packages/sdk/test/item-03/usage-cost-stored-record.test.ts packages/sdk/test/item-03/usage-receipt-identity.test.ts packages/sdk/test/item-03/usage-domain.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/application/usage-receipt-store.ts packages/sdk/src/model/ports/usage-repository.ts packages/sdk/test/item-03/usage-receipt-store.test.ts
git diff --check -- packages/sdk/src/model/application/usage-receipt-store.ts packages/sdk/src/model/ports/usage-repository.ts packages/sdk/test/fixtures/item-03/usage-receipt-store-v1.json packages/sdk/test/item-03/usage-receipt-store.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] factory persist 先 013-C encode 再 CAS `expectedRevision=0`；get 先 decode 再交 `UsageReceiptV1`
- [x] same digest replay 原值；same Attempt 不同 digest = `IDEMPOTENCY_CONFLICT`
- [x] 测试注入 `createAtomicStoreKernel`；Host / list / settle 调用次数=0
- [x] 013 / 010 / 012 整页仍 blocked
- [x] review Blocker/P1=0

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1/P2=`0/0/0`。focused 10/10；013-C 回归 18/18；013-B 13/13；013-A 12/12；合计 53/53；isolated tsc 0；`ARCHITECTURE_VALID`。013 / 010 / 012 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

无 Host。需要 `settleAttempt`、Clock proof、008 pricing、list Port、FX-008 64 cases，或把 013 / 010 / 012 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。013 / 010 / 012 整页仍 blocked。
2. 写 Port 类型 + `bindUsageReceiptStoreV1` + `FX-ITEM-03-046` + focused。
3. 跑 §7。不得改 roadmap。不得 commit。
4. 不得实现 settle / Model Admin / Clock。不得把 013 整页标 ready。

**已完成。** 不得实现 settle / Clock / 008。不得把 013 整页标 ready。
