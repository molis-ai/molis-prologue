# WO-ITEM-04-004-AT settleAttempt 注入 get 核对 store digest

> 本页是 ACT-ITEM-04-004 的 **004-AT** 唯一开工入口。实现者只读本页、CTR-ITEM-04-102、已验收 [`004-AS`](./WO-ITEM-04-004-AS.md) Attempt digest 字段、[`004-AR`](./WO-ITEM-04-004-AR.md) compile 接线、013-D `get({schemaVersion:1, ref})` 形状（只读，不改）与 013 leftover 步 4。这是一份可独立观察的 **store 核对半边**：`settleAttempt` 在 004-AR compile 之后、现有单次 CAS 之前，用 **注入的** 窄 get 核对每条 `usage-receipt` ref 的 stored `receiptDigest` 与 compile 后 digest 相等。**不是** 004 单 CAS 再包一层。**不是** `013-F`。**不是** 给 Attempt 再加字段。**不得把 04-004 / 04-011 / 04-012-A/B / 05-007 / 05-008 / 03-010 / 03-012 整页标 ready。** 不得新建 `011-A` / `012-K` / `013-F`。不得发明 HMAC / queryDigest FRAME / list Port。不得占用 `FX-ITEM-04-003` / `079` / `110` / `111`。字母是 **`AT`**。不要用 `AO` / `K` / `011-A` / `013-F`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AT` / `CTR-ITEM-04-102` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 13 + 主 Session 回归 110/110；实现者含 memory-parity 1019/1019；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | factory optional `usageReceipts:{get}`；compile 后、Clock/CAS 前只读核对 stored digest。**不覆盖** 再包一层 CAS、013 persist、Attempt 新字段、004 / 011 整页 |
| 已完成前置 | `WO-ITEM-04-004` / `WO-ITEM-04-004-AQ` / `WO-ITEM-04-004-AR` / `WO-ITEM-04-004-AS` / `WO-ITEM-03-013-D` / `WO-ITEM-03-013-E` `done/accepted`。013 leftover 否决 `013-F`；04-011 leftover 否决再切 004 单 CAS **包一层**；terminal owner 是 ITEM-04 |
| 直接后继 | 后继才收口步 4 整条 terminal CAS / orphan Budget。本页不冻那刀。004 / 011 / 013 整页仍 blocked 或保持既有 accepted。不得把它们标 ready。不要冻 HMAC / Port.list / Host execute / `011-A` / `012-K` / `013-F` |
| 迁移分类 | `适配复用` 已验收 004-AR compile + 013-D get 形状；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AR/AS 已 compile 并写入 Attempt digest；仍不查 store | **closed**（本刀核对） |
| `02` 013-D get 形状已验收 | **closed**（只消费形状；产品禁止 import） |
| `03` 再包一层 CAS / Clock / 008 pricing / Tokenizer / Attempt 新字段 | **out of scope** |
| `04` 04-004 / 04-011 / 012-A/B / 05-007 / 05-008 / 03-010 / 03-012 整页 | **out of scope** |

本页关闭 013 leftover 步 4 的 **store 核对半边**。不关 terminal CAS 整条。不把 004 / 011 / 013 标 ready。orphan 进 Budget 仍开。

## 1. 功能与目标

004-AS 已把 compile 后 digest 写入 Attempt。`settleAttempt` 仍不读 usage-receipt 行：caller 可塞一对从未 persist 的 ref+digest。013 leftover 步 4 要求 ITEM-04 在原 terminal CAS 前确认 stored receipt 在、且 `receiptDigest` 与 compile 后 digest 相等。本刀只加这条 **CAS 前只读核对**。不是第二 CAS。不是 `013-F`。不给 Attempt 加字段。

### 1.1 兼容策略（必须按此实现）

`createOperationApplicationService` 闭集增加 **optional** `usageReceipts`（短名冻结为此键；不要 `usageReceiptStore` / `usageReceiptRepository`）。值恰好 `{ get }` 一方法。

**缺该键 = 保持 004-AS 行为。** 不调 get。现有 caller 零改动。现有空 refs / 无 `usageReceipts` 的 settle 测试 **零改动**。非空 refs 只要没绑 get，仍只靠 compile，不查 store。

显式 `usageReceipts: undefined`、非 `{ get }` 闭集、extra `persist`/`list`/`commit`/`execute`、accessor、非函数 = factory `RUNTIME_OPTIONS_INVALID`。

### 1.2 绑定后核对

若 factory 绑了 get：`compileUsageSettleBindingV1` **成功** 后、现有 `executeExisting`（Clock/CAS）前，按下标顺序对每个 `refs[i]` 调一次：

```text
get({ schemaVersion: 1, ref: refs[i] })
```

入参闭集对齐 013-D get：恰好 `schemaVersion` + `ref`。session 只构造这两键，冻结后交给捕获的 get。不传 owner / codec / store。不 import `UsageReceiptV1`。不 import `model/**`。

- 空 refs：get 调用次数=`0`，再走现有单次 CAS
- compile 失败：get=`0`；现有 `OPERATION_INVALID`；Clock/commit=`0`
- miss（返回 `null`/`undefined`/非对象/无 `receiptDigest`）/ 抛 `USAGE_UNAVAILABLE` / 其它 throw 或 reject → 在 `settleAttempt` 内走现有 `invalid()`，即 `OPERATION_INVALID`。**禁止原样抛 013 码**（`normalizeFailure` 会把未知码变成 `STORAGE_UNAVAILABLE`，泄漏 model 面）。Clock/commit=`0`
- 读回 `receiptDigest` 必须与 `digests[i]` **逐字节相等**（字符串 `===`）。否则 `OPERATION_INVALID`，Clock/commit=`0`
- 只读可枚举 data-descriptor 字符串 `receiptDigest`；不要求完整 013 receipt 闭集。fake 可只返回 `{ receiptDigest }`
- 顺序、fail-fast：第一处失败停止后续 get
- 全部匹配：再进现有单次 `executeExisting`，不新增 commit

get 必须在 factory 用 `Function.prototype.bind` 捕获（013-D 同姿势）。bind 后改原对象 `get` 不得影响已捕获实现。

same-command replay 也会先 get。本刀不为跳过 replay get 去改共享 `executeExisting`。缺 `usageReceipts` 时现有 replay 零改动。

### 1.3 非目标

改 `usage-settle-binding.ts` / `attempt.ts` / `transitions.ts` 产品；再包一层 CAS；改 `executeExisting` 共享路径；import `model/**` / 013 store / `createAtomicStoreKernel`（产品）；接线 Host execute；HMAC / queryDigest FRAME / list Port；给 Attempt 加字段；改 `operation-service-v1.json` pin；把 004 / 011 / 013 整页标 ready；新建 `011-A` / `012-K` / `013-F`。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。Architecture：`session/**` **禁止 import** `model/**`。核对必须走注入的窄 get；测试注入 fake。无 Host。013 persist 归 013-E。本刀不是 004 CAS 再包一层。不算 SHA。

## 3. 架构位置与调用链

```text
createOperationApplicationService({ runtimeIdentity, repository, effects, resourceReferenceTxn?, usageReceipts? })
  缺 usageReceipts → 不捕获 get（004-AS）
  有键 → 闭集恰好 {get}；Function.prototype.bind 捕获

settleAttempt(raw)
→ compileUsageSettleBindingV1(...)          # 004-AR，不改
   失败 → OPERATION_INVALID；get=0；Clock/commit=0
→ 若已捕获 get：顺序 get({schemaVersion:1, ref})
   miss/throw/digest 不等 → OPERATION_INVALID；Clock/commit=0
→ 现有 executeExisting / settle-attempt 单次 CAS   # 不包一层
```

无 public facade。不接线 execute。不新建 session Port 文件；窄类型写在 `operation-service.ts`。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 004-AR | `operation-service.ts#settleAttempt` | compile 后两数组；接线不重做 |
| 004-AS | `attempt.ts` digest 字段 | **不改** |
| 013-D | `get({schemaVersion:1, ref})` → receipt 含 `receiptDigest`；miss=`USAGE_UNAVAILABLE` | 形状；**禁止 import** |

禁止 import `model/**` / 013 store / AtomicStore list。禁止改 `usage-settle-binding.ts` / `attempt.ts`。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts
packages/sdk/test/fixtures/item-04/settle-attempt-usage-receipt-get.v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AS.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AT.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
```

禁止改 `usage-settle-binding.ts` / `attempt.ts` / `transitions.ts` / `model/**` / 013 产品 / `operation-service-v1.json` / `operation-attempt-transitions-v1.json` / `settle-attempt-usage-binding.test.ts` / `attempt-usage-receipt-digests.test.ts` / roadmap / `scripts/check-docs.mjs` / `docs/wyj-verify/**`。禁止占用 `FX-ITEM-04-003` / `079` / `080`～`111`。禁止新建 `011-A` / `012-K` / `013-F`。禁止把 004 / 011 / 013 整页标 ready。数字字面不得下划线。

现有空 refs / 无 `usageReceipts` 的 settle 测试 **零改动**。新 focused 测试注入 fake get。产品与 focused 测试不得 `from "../../model`。focused 测试可为 Operation repository 沿用现有 AtomicStore harness；**不得**把 013 `bindUsageReceiptStoreV1` / `createAtomicStoreKernel` 当 usage get。

### 4.2 API

factory 增加：

```ts
usageReceipts?: Readonly<{
  readonly get: (input: unknown) => Promise<unknown>;
}>;
```

`SettleAttemptInput` 七必填 + optional `usageReceiptDigests` **不变**。get 入参由 session 构造为冻结 `{ schemaVersion:1, ref }`。出参只读 `receiptDigest`。不把 get 写进 command payload / fingerprint。

## 5. Contract

### CTR-ITEM-04-102

**Surface：** `packages/sdk/src/session/application/operation-service.ts#createOperationApplicationService` optional `usageReceipts`；`settleAttempt` compile 后、现有 CAS 前只读核对。无 public export。无 Port 文件。

**输入 / 输出：** 缺 `usageReceipts` → 004-AS。绑 get 后：空 refs 成功且 get=`0`；非空逐条 get，digest 逐字节相等才进现有 CAS。失败 `OPERATION_INVALID`，Clock/commit=`0`。

**稳定错误：** 本刀新增 settle 路径仅 `OPERATION_INVALID`。factory 非法 `usageReceipts` = `RUNTIME_OPTIONS_INVALID`。不得泄漏 `USAGE_UNAVAILABLE`。既有 settle 码不变。

**Mock / 消费方：** focused `FX-ITEM-04-112`。测试注入 fake get。不得当 013 store 已接到产品 / 004 或 011 整页 ready。

**版本：** `1`。再包一层 CAS / import `model/**` / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking。

## 6. 行为与边界

N/A：secret、Host、network。Clock：核对失败不得 sample。并发：沿用现有 settle FIFO；get 在 FIFO 任务内、CAS 前。crash replay：缺 `usageReceipts` 沿用现有；绑 get 时 replay 也先核对。JSON 无 prompt/secret/path/owner。无 list。不算 SHA，不 HMAC。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-04-112",contractVersion:1,cases:[...]}`。独立 expected 手写；禁止 import 被测模块生成 oracle。至少：

| id | expected |
|---|---|
| `unbound-one-pair` | 缺 `usageReceipts` + 一条合法 pair → 成功；get 不存在 |
| `bound-empty-get-zero` | 绑 get、空 refs → 成功；getCalls=`0` |
| `bound-one-match` | 一条 rev `1` + 合法 digest，fake 返回同 digest → 成功；getCalls=`1`；入参 `schemaVersion=1` 且 ref 同序 |
| `bound-miss` | fake 抛 `USAGE_UNAVAILABLE` 或返回 `null` → `OPERATION_INVALID`；Clock/commit=`0` |
| `bound-mismatch` | 返回不同 `receiptDigest` → `OPERATION_INVALID`；Clock/commit=`0` |
| `bound-throw-other` | fake 抛普通 `Error` → `OPERATION_INVALID`（不是 `STORAGE_UNAVAILABLE`）；Clock/commit=`0` |
| `bound-second-mismatch` | 两对，第一匹配、第二不等 → fail-fast getCalls=`2`；Clock/commit=`0` |
| `bind-capture` | factory 后改原 `usageReceipts.get` → 仍走捕获实现 |
| `factory-extra-key` | `usageReceipts` 带 `persist` → create `RUNTIME_OPTIONS_INVALID` |

测试另证（不必进 JSON）：源码仍含 `compileUsageSettleBindingV1`；捕获用 `Function.prototype.bind`；不得含 `from "../../model` / `bindUsageReceiptStoreV1` / `HMAC` / `queryDigest` / `new Date`；`usage-settle-binding.ts` 与 `attempt.ts` 本刀 diff 为空；`FX-ITEM-04-110` / `111` / `operation-service-v1.json` 零改动。

```bash
cd /Users/yijunwang/code/prologue
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts packages/sdk/test/item-04/usage-settle-binding.test.ts packages/sdk/test/item-04/operation-service.test.ts packages/sdk/test/item-04/memory-parity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/session/application/operation-service.ts packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts packages/sdk/test/fixtures/item-04/settle-attempt-usage-receipt-get.v1.json
```

### Definition of Done

- [x] 缺 `usageReceipts` 保持 004-AS；空 refs 绑 get 时 getCalls=`0`
- [x] 绑 get 后 compile 成功才 get；miss/throw/不等 → `OPERATION_INVALID` 且 Clock/CAS=`0`；不泄漏 013 码
- [x] get 已 bind 捕获；不改 helper / `attempt.ts`；不再包一层 CAS；不 import `model/**` / 013 store
- [x] 现有空 refs / 无 `usageReceipts` settle 测试零改动；004 / 011 / 013 整页仍 `incomplete/blocked` 或既有 accepted
- [x] review Blocker/P1=`0`

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1/P2=`0/0/0`。缺 `usageReceipts` 保持 004-AS；绑 get 后 compile 成功才核对；不泄漏 013 码；不再包一层 CAS。004 / 011 / 013 整页未标 ready。

## 8. 失败与恢复

需要再包一层 CAS、import `model/**`、HMAC、标 004 / 011 / 013 整页 ready，或新建 `013-F` / `011-A` 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。004 / 011 / 013 整页仍 blocked 或既有 accepted。不得把它们标 ready。
