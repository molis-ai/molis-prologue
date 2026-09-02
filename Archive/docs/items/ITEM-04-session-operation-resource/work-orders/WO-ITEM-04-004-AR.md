# WO-ITEM-04-004-AR settleAttempt 接线 Usage ref+digest 命令形

> 本页是 ACT-ITEM-04-004 的 **004-AR** 唯一开工入口。实现者只读本页、CTR-ITEM-04-100、已验收 [`004-AQ`](./WO-ITEM-04-004-AQ.md) `compileUsageSettleBindingV1`、现有 `settleAttempt` 与 013 leftover 步 4。这是一份可独立观察的 **命令形 + Application 接线** 切片：`settleAttempt` 必须调用已冻绑定；Domain `settle-attempt` 允许键加上 `usageReceiptDigests`。**不是** 004 单 CAS 再包一层。**不是** `013-F`。**不得把 04-004 / 04-011 / 04-012-A/B / 05-007 / 05-008 / 03-010 / 03-012 整页标 ready。** 不得新建 `011-A` / `012-K` / `013-F`。不得发明 HMAC / queryDigest FRAME / list Port。不得占用 `FX-ITEM-04-003` / `079` / `109`。字母是 **`AR`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AR` / `CTR-ITEM-04-100` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10 + 回归 1044 = 1054/1054；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `settleAttempt` 接线 `compileUsageSettleBindingV1` + Domain `settle-attempt` 命令形加 `usageReceiptDigests`。**不覆盖** 013 persist、Clock、008 pricing、Tokenizer、Attempt 新字段、查 013 store、004 / 011 整页 |
| 已完成前置 | `WO-ITEM-04-004` / `WO-ITEM-04-004-AQ` / `WO-ITEM-03-013-E` `done/accepted`。013 leftover 否决 `013-F`；terminal owner 是 ITEM-04。04-011 leftover 否决再切 004 单 CAS **包一层**；本刀是 leftover 点名的 digest **接线**，不是包一层已有 CAS |
| 直接后继 | [`WO-ITEM-04-004-AS`](./WO-ITEM-04-004-AS.md) 已 `ready / done / accepted` 给 Attempt 加 `usageReceiptDigests` 并让 inspect 读回。后继才查 013 store 或收口步 4 整条 terminal CAS。004 / 011 / 013 整页仍 blocked 或保持既有 accepted。不得把它们标 ready。不要冻 HMAC / Port.list / Host execute / `011-A` / `012-K` / `013-F` |
| 迁移分类 | `适配复用` 已验收 `compileUsageSettleBindingV1` + 现有 `settleAttempt`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AQ 绑定 helper 已验收；现有 `settleAttempt` 只拷 refs | **closed**（本刀接线） |
| `02` Attempt `usageReceiptDigests` 字段 / inspect 新键 | **out of scope**（更后 inspect/Budget 刀） |
| `03` 013 store 行是否存在 / 算 SHA / Clock / 008 pricing / Tokenizer | **out of scope** |
| `04` 04-004 / 04-011 / 012-A/B / 05-007 / 05-008 / 03-010 / 03-012 整页 | **out of scope** |

本页关闭 013 leftover 步 4 的 **命令形 + Application 接线半边**。不关 terminal CAS 整条。不把 004 / 011 / 013 标 ready。

## 1. 功能与目标

004-AQ 已冻 `compileUsageSettleBindingV1`。现有 `settleAttempt` 闭集仍是 `operationRef, attemptRef, outcome, usageReceiptRefs, resultResourceRefs, terminalFingerprint, idempotencyKey`，只拷 refs。Domain `copyCommand` 的 `settle-attempt` allowed keys 同样没有 `usageReceiptDigests`。本刀把已冻绑定接到现有 CAS：caller 已给的 ref+digest 必须等长配对后才进 command payload / fingerprint。不查 013 行，不算 SHA，不发明 FRAME，不改 Attempt 记录字段。

- Application `settleAttempt` **必须调用** `compileUsageSettleBindingV1`
- helper 失败 → 现有输入错误路径 `OPERATION_INVALID`；Clock/commit=`0`
- `readClosedDataObject` 把 `usageReceiptDigests` 收成 **optional**；缺省视为 `[]`，再交给 compile
- 空 refs + 缺键或 `[]` **仍成功**（无 Usage 的 terminal）
- 非空 refs 必须带等长合法 digest；缺 digest / 不等长 / 非法 digest / `revision≠1` / extra-key = `OPERATION_INVALID`，CAS=`0`
- Domain `copyCommand` allowed keys **加上** `usageReceiptDigests`；命令对象带上 compile 后的两数组
- Attempt 记录字段不改；inspect Attempt 仍只见 refs
- digest 活在 command payload / fingerprint

### 1.1 非目标

改 `attempt.ts`；改 `usage-settle-binding.ts` 产品；import `model/**`；查 AtomicStore usage-receipt 行；接线 Host execute；HMAC / queryDigest FRAME；给 Attempt 加 `usageReceiptDigests`；改 `operation-attempt-transitions-v1.json` / `operation-service-v1.json` pin；把 004 / 011 / 013 整页标 ready；新建 `011-A` / `012-K` / `013-F`。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。Application 只许 kernel 或同域 domain。必须调用已验收 `compileUsageSettleBindingV1`；不得改 helper 产品。无 Host。04 只绑 caller 已给的 ref+digest；persist 事实归 013-E。本刀不是 004 CAS 再包一层。

## 3. 架构位置与调用链

```text
settleAttempt(raw)
→ readClosedDataObject(七必填键, optional=["usageReceiptDigests"])
→ missing digest 视为 []
→ compileUsageSettleBindingV1({schemaVersion:1, usageReceiptRefs, usageReceiptDigests})
   失败 → OPERATION_INVALID；Clock/commit=0
→ CommandBinding.payload 与 createCommand 带 compile 后的两数组
→ 现有 executeExisting / settle-attempt CAS
→ nextAttempt 仍只写 usageReceiptRefs
```

Domain `copyCommand`：header optional 与 settle-attempt allowed 加上 `usageReceiptDigests`。缺键默认 `[]`，用 `isDomainFingerprint` 做 dense 数组拷贝。**不得**调用 `compileUsageSettleBindingV1`（否则现有非空 refs Domain fixture 会红，并改 pin 文件）。无 public facade。不接线 execute。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 004-AQ | `session/domain/usage-settle-binding.ts` | `compileUsageSettleBindingV1`；不改 |
| 004 Domain | `session/domain/attempt.ts` | `readClosedDataObject` / `isDomainFingerprint`；不改 |
| 004 Application | `operation-service.ts#settleAttempt` | 现有闭集与 `invalid()`；接线 |

禁止 import `model/**` / 013 store / AtomicStore list。禁止改 `attempt.ts`。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/domain/transitions.ts
packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts
packages/sdk/test/fixtures/item-04/settle-attempt-usage-binding.v1.json
packages/sdk/test/item-04/operation-service.test.ts
packages/sdk/test/item-04/memory-parity.test.ts
packages/sdk/test/item-04/operation-dispatch-use.test.ts
packages/sdk/test/fixtures/item-04/operation-service-v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AQ.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AR.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
```

禁止改 `attempt.ts` / `usage-settle-binding.ts` / `model/**` / 013 产品 / `operation-attempt-transitions-v1.json` / roadmap / `scripts/check-docs.mjs` / `docs/wyj-verify/**`。`operation-service-v1.json` **只许**更新下面 5 个 settle 相关 case 的 `valueDigest`（payload 新增 `usageReceiptDigests` 后 command fact JSON 变了）；禁止改其它字段、其它 case、contractVersion。禁止占用 `FX-ITEM-04-003` / `079` / `080`～`109`。禁止新建 `011-A` / `012-K` / `013-F`。禁止把 004 / 011 / 013 整页标 ready。数字字面不得下划线。

允许更新的 pin 行：`CMD-05-SETTLE-COMPLETED` / `CMD-06-SETTLE-FAILED-RETRY` / `IDM-03-TERMINAL-NO-CHANGE` / `QRY-03-TERMINAL` / `SEC-02-LIMIT-REDACTION`。`memory-parity.test.ts` 的 `operation-service` `fileSha` 必须跟着这 5 行一起改。空 refs full-chain 与 Domain fixture **仍零改动**。禁止为保旧指纹省略空数组。

现有非空 refs Application caller **必须**补等长合法 digest，否则会红：

- `operation-service.test.ts`：`settle()` 的 `[USAGE_REF]`；`SEC-02` 的 64 refs
- `memory-parity.test.ts`：`USAGE_REF` 各 settle；`SEC-02` 的 64 refs。空 refs full-chain（`usageReceiptRefs: []`）**零改动**
- `operation-dispatch-use.test.ts`：`settle-close` 的一条 ref

digest 可用现有 `digest` / `digestLabel`，禁止从 013 store 计算。`operation-state.test.ts` CASE-36 与 Domain fixture **零改动**。

### 4.2 API

`SettleAttemptInput` 七必填键不变；加 **optional** `usageReceiptDigests?: readonly \`sha256:${string}\`[]`。省略合法；显式 `undefined` 仍 `OPERATION_INVALID`。

Usage refs **改由** compile 输出，不再单独 `copyExactRefArrayForDomain(usage)`。`resultResourceRefs` / `terminalFingerprint` 仍走现有拷贝。

`CommandBinding.payload` 在现有四键后追加 `usageReceiptDigests`（含空数组，不省略）。`createCommand` 与 `OperationAttemptCommandV1` 的 `settle-attempt` 变体带上该数组。空 refs 成功路径的 commandFingerprint 因此会变；禁止为保旧指纹省略空数组。`operation-service-v1.json` 只更新 5 个 settle `valueDigest`。

`nextAttempt` / replayTerminal / inspect **不得**写或投影 digest。Domain no_change 仍只比 refs；digest 身份在 Application commandFingerprint。同 idempotencyKey 不同 digest = 现有 `IDEMPOTENCY_CONFLICT`。

## 5. Contract

### CTR-ITEM-04-100

**Surface：** `packages/sdk/src/session/application/operation-service.ts#settleAttempt` 接线；`packages/sdk/src/session/domain/transitions.ts#copyCommand` `settle-attempt` 命令形。无 public export。无 Port。

**输入 / 输出：** 现有七键 + optional `usageReceiptDigests` → 现有 mutation receipt。空 refs 缺键或 `[]` 成功。非空必须等长合法绑定。失败 `OPERATION_INVALID`，Clock/commit=`0`。

**稳定错误：** 本刀新增路径仅 `OPERATION_INVALID`。既有 settle 码不变。

**Mock / 消费方：** focused `FX-ITEM-04-110`。不得当 013 store 已通 / Attempt digest 字段已写 / 004 或 011 整页 ready。

**版本：** `1`。查 Store / 发明 FRAME / 改 Attempt 记录 / 标 004 或 011 整页 ready 为 breaking。

## 6. 行为与边界

N/A：secret、Host、network。Clock：compile 失败不得 sample。并发：沿用现有 settle FIFO。crash replay：沿用现有 command fact；digest 在 fingerprint。不读 013 行，故缺席 receipt 不是本刀错误。JSON 无 prompt/secret/path/owner。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-04-110",contractVersion:1,cases:[...]}`。独立 expected 手写；禁止 import 被测模块生成 oracle。至少：

| id | expected |
|---|---|
| `empty-omit-ok` | 空 refs、缺 digest → settle 成功 |
| `empty-array-ok` | 空 refs + `[]` → 成功 |
| `one-pair-ok` | 一条 rev `1` + 合法 digest → 成功；inspect/Attempt 只有 refs |
| `nonempty-omit` | 一条 ref、缺 digest → `OPERATION_INVALID`，Clock/atomic=`0` |
| `length-mismatch` | refs 1 / digests `[]` → `OPERATION_INVALID`，CAS=`0` |
| `digest-not-sha256` | 无前缀或大写 hex → `OPERATION_INVALID`，CAS=`0` |
| `revision-not-one` | `revision=2` → `OPERATION_INVALID`，CAS=`0` |
| `extra-key` | 根带 `store` → `OPERATION_INVALID`，CAS=`0` |

测试另证（不必进 JSON）：源码含 `compileUsageSettleBindingV1`；`transitions.ts` settle allowed 含 `usageReceiptDigests`；不得含 `from "../../model` / `AtomicStore` list / `HMAC` / `queryDigest` / `new Date`；`attempt.ts` 不得出现 `usageReceiptDigests`。同 key 不同 digest = `IDEMPOTENCY_CONFLICT`。

```bash
cd /Users/yijunwang/code/prologue
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts packages/sdk/test/item-04/usage-settle-binding.test.ts packages/sdk/test/item-04/operation-state.test.ts packages/sdk/test/item-04/operation-service.test.ts packages/sdk/test/item-04/operation-dispatch-use.test.ts packages/sdk/test/item-04/memory-parity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/domain/transitions.ts packages/sdk/src/session/domain/usage-settle-binding.ts packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/domain/transitions.ts packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts packages/sdk/test/fixtures/item-04/settle-attempt-usage-binding.v1.json packages/sdk/test/item-04/operation-service.test.ts packages/sdk/test/item-04/memory-parity.test.ts packages/sdk/test/item-04/operation-dispatch-use.test.ts packages/sdk/test/fixtures/item-04/operation-service-v1.json
```

### Definition of Done

- [x] 空 refs 缺键或 `[]` 成功；非空缺 digest / 不等长 / 非法 digest / `revision≠1` / extra-key = `OPERATION_INVALID` 且 Clock/CAS=`0`
- [x] `settleAttempt` 调用 `compileUsageSettleBindingV1`；不改 `attempt.ts` / helper 产品；不 import `model/**` / 013 store
- [x] 现有非空 refs Application settle 测试已补等长 digest；空 refs 与 Domain fixture 零改动
- [x] 004 / 011 / 013 整页仍 `incomplete/blocked` 或保持既有 accepted，不得把整页标 ready
- [x] review Blocker/P1=`0`

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1/P2=`0/0/0`。focused 10 + 回归 1044 = 1054/1054；`ARCHITECTURE_VALID`。004 / 011 / 013 整页未标 ready。不改 `attempt.ts`，不查 013 store。

## 8. 失败与恢复

需要查 013 行、改 Attempt 记录、HMAC、标 004 / 011 / 013 整页 ready，或新建 `013-F` / `011-A` 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。004 / 011 / 013 整页仍 blocked 或既有 accepted。不得把它们标 ready。
