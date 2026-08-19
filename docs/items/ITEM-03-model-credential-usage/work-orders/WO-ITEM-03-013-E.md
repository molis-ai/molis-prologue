# WO-ITEM-03-013-E Usage commit Application

> 本页是 ACT-ITEM-03-013 的 **013-E** 唯一开工入口。实现者只读本页、CTR-ITEM-03-055、已验收 [`013-B`](./WO-ITEM-03-013-B.md) `prepareUsageReceiptV1`、[`013-D`](./WO-ITEM-03-013-D.md) `bindUsageReceiptStoreV1`、013 §4.4 步 2–3、已验收 `WO-ITEM-04-012-AF` kit 组合 / `WO-ITEM-12-009-D` compile-then-persist 姿势。这是一份可独立观察的 Application 切片：一次 bind 吃 source → 013-B prepare → 013-D persist；成功可用 013-D get 读回。**不得把 013 / 010 / 012 整页标 ready。** 不得 settle。不得读 Clock Port / current Model / Tokenizer。不得接线 terminal CAS。不得发明 HMAC / queryDigest / list Port。不得占用 `FX-ITEM-03-008` / `044` / `045` / `046` / `022` / `035`～`043`。字母是 **`E`**。不要用 G/H/R。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-013` 切片 `03-013-E` / `CTR-ITEM-03-055` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT-WITH-P2`；Blocker/P1=`0/0`；focused 10/10 + 013-D/C/B/A 53/53；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `bindUsageReceiptCommitV1`：source → prepare → persist。**不覆盖** terminal CAS、Clock authenticity、008 pricing、Tokenizer、013 整页、FX-008 64 cases |
| 已完成前置 | `WO-ITEM-03-013-A` / `013-B` / `013-C` / `013-D` `done/accepted` |
| 直接后继 | leftover：Clock / 008 pricing / Tokenizer。[`013-G`](./WO-ITEM-03-013-G.md) 已关 orphan 可见性 Domain。013 / 010 / 012 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `适配复用` 013 §4.4 步 2–3 + 013-B prepare + 013-D persist/get + 012-AF kit / 009-D 组合；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 013-B `prepareUsageReceiptV1` + 013-D `bindUsageReceiptStoreV1` persist/get | **closed** |
| `02` terminal CAS / `usageReceiptRefs` / 04-004 | **out of scope** |
| `03` Clock authenticity / 008 pricing producer / Tokenizer / CTR-005 public | **out of scope** |
| `04` FX-008 64 cases / 013 整页 | **out of scope**（本刀 `FX-ITEM-03-047`） |
| `05` 013 / 010 / 012 整页 | **out of scope** |

leftover 把 013 §4.4 步 2–3（pure prepare + appendOnce）与步 4（terminal CAS）拆开。本刀只冻步 2–3：source 进、receipt 出、013-D get 读回。不是对 persist 再包一层——输入闭集是 013-B source 而不是已冻 receipt；prepare 失败 persist=0。不把 013 标 ready。

## 1. 功能与目标

`bindUsageReceiptCommitV1(input)`：

1. 闭集键恰好 `schemaVersion, store, owner`。`schemaVersion` 恰好 `1`。
2. 必须调用 `bindUsageReceiptStoreV1({schemaVersion:1, store, owner})`。它失败则原样抛出（`MODEL_INPUT_INVALID`），本刀不改码。
3. extra-key / `list` / `update` / `delete` / `settle` / `execute` / `Date` / `HMAC` / `queryDigest` / `clock` / `tokenizer` / accessor / 非 `Object.prototype` → `MODEL_INPUT_INVALID`。
4. 合法输出冻结 `{ commit, get }`。`get` 必须是 013-D 捕获后的 `get` 引用，不重写。

`commit(raw)` 闭集恰好 `schemaVersion, source, idempotencyKey`：

1. 闭集拷贝。失败 = `MODEL_INPUT_INVALID`，prepare/persist=0。
2. `source` 闭集对齐已验收 013-B 根键：恰好 `schemaVersion, tokenUsage, operationRef, attemptRef, terminalFingerprint, resolution, recordedAtMs, clockFingerprint`，外加可选 `pricing`。不收 `expectedOperationRevision` / 完整 resolution 正文 / `terminalClock` 对象。
3. 必须先调 `prepareUsageReceiptV1(source)`。失败原样 `MODEL_INPUT_INVALID`，persist=0。
4. 必须再调捕获后的 013-D `persist({schemaVersion:1, receipt, idempotencyKey})`。失败原样（`MODEL_INPUT_INVALID` / `IDEMPOTENCY_CONFLICT` / `USAGE_UNAVAILABLE`）。
5. 成功返回冻结 `UsageReceiptV1`。同一 `store`/`owner` 上另绑 013-D `get({schemaVersion:1, ref})` 必须读回逐字段相同的 receipt。

`get(raw)` 原样交给 013-D get。不 silent latest。

bind 后改原 `store.commit` / `store.get` 不得影响已捕获实现。测试注入 `createAtomicStoreKernel`。不写 Host。

### 1.1 非目标

`settleAttempt`；terminal CAS / `usageReceiptRefs`；Clock Port / authenticity；current Model / 008 pricing；Tokenizer；`list` / `update` / `delete` / query；HMAC / queryDigest；FX-008 64 cases；public Usage API；改 013-A/B/C/D 产品；把 013 / 010 / 012 整页标 ready。

## 2. 必要背景与系统边界

013 整页仍被 terminal 循环、04-004、008 pricing、Clock proof 挡住。013-B 已关 prepare；013-D 已关 persist/get。§4.4 步 2–3 仍缺一条可观察编排：caller 给 source 而不是已冻 receipt。012-AF / 009-D 已证明「必须调用已验收 factory，失败原样、成功与单独调用相等」。本刀沿用该姿势，不重写 FRAME / CAS / decimal。

ITEM-03 独占 `model/**` 与 `test/item-03/**`。Application 只许 kernel / 同域 domain / 同域 application / 同域 ports。禁止 import `storage/atomic-store.js`、`host/`、`createRuntimeHostError`。禁止改 013-A/B/C/D 产品。

## 3. 架构位置与调用链

```text
source（013-B 闭集）+ idempotencyKey
→ bindUsageReceiptCommitV1({schemaVersion:1, store, owner})
→ bindUsageReceiptStoreV1
→ commit：prepareUsageReceiptV1(source) → persist({receipt, idempotencyKey})
→ 013-D get 读回 frozen UsageReceiptV1
```

后继 terminal binding 才消费 receipt ref/digest。本刀不调用 `settleAttempt`。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 013-B / CTR-052 | `prepareUsageReceiptV1` | 不重算 identity / digest |
| 013-D / CTR-054 | `bindUsageReceiptStoreV1` persist/get | 不重写 CAS / encode |
| 013 §4.4 步 2–3 | prepare → appendOnce，不 settle | 不写步 4 |

## 4. 技术逻辑

### 4.1 允许修改

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-D.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-E.md
packages/sdk/src/model/application/commit-usage.ts
packages/sdk/test/fixtures/item-03/usage-receipt-commit-v1.json
packages/sdk/test/item-03/usage-receipt-commit.test.ts
```

禁止改 `usage.ts`、`usage-receipt-store.ts`、`usage-repository.ts`、008/010/012 产品、Host、roadmap、`scripts/check-docs.mjs`、`docs/wyj-verify/**`。禁止占用 `FX-ITEM-03-008` / `044` / `045` / `046` / `022` / `035`～`043`。禁止新建 `012-K` / `005-E` / `007-PUBLIC` / `010-L` / `011-A` / `27-009-E`。禁止把 013 / 010 / 012 整页页首标 ready。禁止接线 execute → planted resolver。禁止发明 HMAC / queryDigest / list Port。

### 4.2 控制顺序

1. closed-copy bind → 必须调用 `bindUsageReceiptStoreV1` → 冻结 `{commit, get}`。
2. closed-copy commit 根。非法则 prepare/persist=0。
3. `prepareUsageReceiptV1(source)`。失败原样，persist=0。
4. `persist({schemaVersion:1, receipt, idempotencyKey})`。失败原样。禁止先 persist 再 prepare。
5. 返回 persist 交出的冻结 receipt，不得返回 prepare 的输入引用冒充已存行。

`idempotencyKey` 语法归 013-D：UTF-8 `1..256`、无 NUL。本刀不重写。产品文件不得 import `createAtomicStoreKernel`。不得读 Clock Port。

## 5. Contract

### CTR-ITEM-03-055

**Surface：** `packages/sdk/src/model/application/commit-usage.ts#bindUsageReceiptCommitV1`。无 public export。无新 Port。无 list。

**输入 / 输出：** `{schemaVersion, store, owner}` → `{ commit, get }`。commit `{schemaVersion, source, idempotencyKey}` → frozen `UsageReceiptV1`。get `{schemaVersion, ref}` → frozen `UsageReceiptV1`。`source` 对齐 013-B 已冻键。

**稳定错误：** bind/commit 形状/extra-key = `MODEL_INPUT_INVALID`。013-B 失败原样 `MODEL_INPUT_INVALID`。013-D persist/get 失败原样。不得在本切片发明 `USAGE_INVALID` / `RECONCILIATION_REQUIRED` 映射。

**Mock / 消费方：** focused `FX-ITEM-03-047`。测试注入 `createAtomicStoreKernel`。013-D / 013-C / 013-B / 013-A 回归。后继 terminal。不得当 ledger / settle / Budget 已通。无 Host 声称。

**版本：** schema `1`。改 prepare-then-persist 顺序、加 settle / list、标 013 ready 为 breaking。

## 6. 行为与边界

N/A：network、secret、Host Clock authenticity、terminal CAS。无 `Date` / `Math` 浮点。error message = code。JSON 无 prompt/secret/path。unknown `amountMicros` 必须 `null`。无 JS mutex。CAS 只属 013-D / AtomicStore。

并发 / 崩溃 / same-digest replay / same Attempt 不同 digest 冲突：行为与 013-D 相同，本刀不重写。prepare 后 persist 前 crash → 无行，可 same commit。畸形 stored 仍 `STORAGE_CORRUPT`。

## 7. 验收

`usage-receipt-commit-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-03-047",contractVersion:1,cases:[...]}`。测试用独立 fixture source；禁止 import candidate helper 生成 expected。至少：

| id | 路径 | expected |
|---|---|---|
| `commit-get-estimated` | commit→013-D get | receipt 与单独 013-B 相等；estimated bigint；factory get 相同；commit=1 |
| `commit-get-unknown` | commit→get | `amountMicros===null`；reason 保留 |
| `prepare-fail` | source extra-key | `MODEL_INPUT_INVALID`；persist commit=0 |
| `same-source-replay` | 再 commit 同 source | 同 digest replay；commit=1 |
| `same-attempt-conflict` | 同 op/attempt 不同 token | `IDEMPOTENCY_CONFLICT`；get 仍为第一份 |
| `extra-key` | bind 根带 `list` | `MODEL_INPUT_INVALID` |
| `bind-capture` | bind 后改原 `store.commit` | 仍走捕获 013-D |
| `get-miss` | 未知 ref | `USAGE_UNAVAILABLE` |

源码必须含 `bindUsageReceiptStoreV1`、`prepareUsageReceiptV1`。不得含 `settleAttempt` / `HMAC` / `queryDigest` / `new Date` / `store.list` / `createAtomicStoreKernel`（产品文件）。不得改 013-A 公式或 013-B tag 或 013-D CAS。fixture 不得匹配 `authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|/Users/`。

`cwd=/Users/yijunwang/code/prologue`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-receipt-commit.test.ts packages/sdk/test/item-03/usage-receipt-store.test.ts packages/sdk/test/item-03/usage-cost-stored-record.test.ts packages/sdk/test/item-03/usage-receipt-identity.test.ts packages/sdk/test/item-03/usage-domain.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/application/commit-usage.ts packages/sdk/test/item-03/usage-receipt-commit.test.ts
git diff --check -- packages/sdk/src/model/application/commit-usage.ts packages/sdk/test/fixtures/item-03/usage-receipt-commit-v1.json packages/sdk/test/item-03/usage-receipt-commit.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] factory 必须调用 `bindUsageReceiptStoreV1` 与 `prepareUsageReceiptV1`；commit 先 prepare 再 persist
- [x] 013-B / 013-D 失败原样；prepare 失败 persist=0
- [x] 成功 receipt 可用 013-D get 读回；测试注入 kernel；Host / list / settle 调用次数=0
- [x] 013 / 010 / 012 整页仍 blocked
- [x] review Blocker/P1=0

**最终验收：`ACCEPT-WITH-P2`。** 独立复核 fresh explore：Blocker/P1=`0/0`，P2=1（源码顺序断言打在 import 上，`prepare-fail` commit=0 已钉 call-site）。focused 10/10；013-D/C/B/A 回归 53/53；合计 63/63；isolated tsc 0；`ARCHITECTURE_VALID`。013 / 010 / 012 整页仍 `incomplete/blocked`。

## 8. 失败与恢复

无 Host。需要 `settleAttempt`、Clock proof、008 pricing、list Port、FX-008 64 cases，改 013-A/B/C/D 产品，或把 013 / 010 / 012 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready / ready`。013 / 010 / 012 整页仍 blocked。
2. 写 `commit-usage.ts` + `FX-ITEM-03-047` + focused。
3. 跑 §7。不得改 roadmap。不得 commit。
4. 不得实现 settle / Model Admin / Clock。不得把 013 整页标 ready。

**已完成。** 不得实现 settle / Clock / 008。不得把 013 整页标 ready。
