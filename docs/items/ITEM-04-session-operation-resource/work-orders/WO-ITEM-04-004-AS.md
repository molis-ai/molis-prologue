# WO-ITEM-04-004-AS Attempt 写入 usageReceiptDigests

> 本页是 ACT-ITEM-04-004 的 **004-AS** 唯一开工入口。实现者只读本页、CTR-ITEM-04-101、已验收 [`004-AR`](./WO-ITEM-04-004-AR.md) `settleAttempt` compile 接线、现有 Attempt copy/project 与 013 leftover 步 4。这是一份可独立观察的 **Attempt 字段半边**：把 command payload 里已有的 `usageReceiptDigests` 写入 stored Attempt，inspect / snapshot 读回等长数组。**不是** 004 单 CAS 再包一层。**不是** 查 013 store。**不是** `013-F`。**不得把 04-004 / 04-011 / 04-012-A/B / 05-007 / 05-008 / 03-010 / 03-012 整页标 ready。** 不得新建 `011-A` / `012-K` / `013-F`。不得发明 HMAC / queryDigest FRAME / list Port。不得占用 `FX-ITEM-04-003` / `079` / `110`。字母是 **`AS`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-AS` / `CTR-ITEM-04-101` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 9 + 回归 1033 = 1042/1042；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Attempt 记录加 `usageReceiptDigests`；`nextAttempt` 写入；copy/project 读回。**不覆盖** compile 产品、再包一层 CAS、查 013 store、004 / 011 整页 |
| 已完成前置 | `WO-ITEM-04-004` / `WO-ITEM-04-004-AQ` / `WO-ITEM-04-004-AR` / `WO-ITEM-03-013-E` `done/accepted`。013 leftover 否决 `013-F`；terminal owner 是 ITEM-04 |
| 直接后继 | [`WO-ITEM-04-004-AT`](./WO-ITEM-04-004-AT.md) 已 `ready / done / accepted`：compile 后、现有单次 CAS 前，用注入 get 核对 stored `receiptDigest`。004 / 011 / 013 整页仍 blocked 或保持既有 accepted。不得把它们标 ready。不要冻 HMAC / Port.list / Host execute / `011-A` / `012-K` / `013-F` |
| 迁移分类 | `适配复用` 已验收 004-AR command payload digest + Attempt copy；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-AR 已把 compile 后 digest 放进 command payload；Attempt 仍只有 refs | **closed**（本刀写字段） |
| `02` 013 store 行是否存在 / 算 SHA / Clock / 008 pricing / Tokenizer | **out of scope** |
| `03` 04-004 / 04-011 / 012-A/B / 05-007 / 05-008 / 03-010 / 03-012 整页 | **out of scope** |

本页关闭 013 leftover 步 4 的 **Attempt digest 字段半边**。不关 terminal CAS 整条。不把 004 / 011 / 013 标 ready。orphan 进 Budget 仍开。

## 1. 功能与目标

004-AR 已让 `settleAttempt` 必须调用 `compileUsageSettleBindingV1`，command payload **始终**带 digest 数组（含空）。`nextAttempt` 仍只写 `usageReceiptRefs`。stored Attempt / `projectAttemptSnapshot` / `replayTerminal` 只见 refs。本刀只让 Domain 写入并读回 compile 已给的数组。不改 helper 产品，不再包一层 CAS，不查 013 行，不算 SHA，不发明 FRAME。

- `AttemptRecordV1` / `AttemptSnapshot` 增加 `usageReceiptDigests`：与 `usageReceiptRefs` **等长**的语义目标；每项 `sha256:`+64 小写 hex
- 空 refs + 空 digest **合法**
- Application `settleAttempt` 成功后，stored Attempt、`projectAttemptSnapshot`、completed `replayTerminal` **必须**带 compile 后的 digest 数组（含空，不省略）
- `nextAttempt` 从 `command.usageReceiptDigests` 写入；`prepare-attempt` 新建 Attempt 写 `[]`
- Domain copy/project 必须拷贝该数组（dense、`isDomainFingerprint`，最长 64）
- 非法形状 = 现有 Attempt 校验失败（`copyAttemptRecordForDomain` 返回 `undefined`）
- `settleAttempt` 继续用 004-AR 的 compile；本刀不改 `usage-settle-binding.ts`，不改七必填键闭集

### 1.1 兼容策略（必须按此实现）

缺 digest **键**时 Domain copy 默认 `[]`，现有空 refs Domain fixture 与 CASE-36 **零改动**。非空 refs 的 Domain fixture 若缺 digest，也默认 `[]`。**长度不对齐不在 Domain copy 强制**——等长闸仍在 Application compile。

因此 Domain 可 copy 出「非空 refs + 空 digest」的 Attempt（CASE-36 / `settle-dispatched-completed` 命令缺键即如此）。**这不是 Application 合法 settle 结果。** Application `settleAttempt` 仍先 compile：非空缺 digest / 不等长 / 非法 digest = `OPERATION_INVALID`，Clock/CAS=`0`。Domain 缺键默认 `[]` 只为兼容旧 fixture。

`matchesTerminalReplay` / Domain `no_change` **仍只比 refs**。digest 身份继续在 004-AR commandFingerprint。同 idempotencyKey 不同 digest = 现有 `IDEMPOTENCY_CONFLICT`。

open / unknown 与现有非空 refs 一样：非空 digest 非法。缺键默认 `[]`，旧 prepared/dispatched fixture 仍过。

### 1.2 非目标

改 `usage-settle-binding.ts` 产品；再包一层 CAS；import `model/**`；查 AtomicStore usage-receipt 行；接线 Host execute；HMAC / queryDigest FRAME；把 digest 加进 `OperationSnapshot` / `get()` / event `commandPayloadDigest`；把 004 / 011 / 013 整页标 ready；新建 `011-A` / `012-K` / `013-F`。`operation-service-v1.json` 只许改 §4.1 列出的 13 个 case pin。

## 2. 必要背景与系统边界

ITEM-04 独占 `session/**` 与 `test/item-04/**`。Domain 只许 kernel 或同域 domain。必须复用已验收 `isDomainFingerprint` / `readClosedDataObject`。禁止改 compile helper。无 Host。04 只持久化 caller 已给、compile 已过的数组；persist 事实归 013-E。本刀不是 004 CAS 再包一层。

## 3. 架构位置与调用链

```text
settleAttempt(raw)                    # 004-AR：不改 compile
→ compileUsageSettleBindingV1(...)
→ createCommand 已带两数组
→ 现有 settle-attempt CAS
→ nextAttempt 写 usageReceiptRefs + usageReceiptDigests
→ stored Attempt 带 compile 后数组（含空）
→ projectAttemptSnapshot / replayTerminal(completed) 读回等长数组
```

`copyAttemptRecordForDomain`：optional 键加上 `usageReceiptDigests`；缺键 `[]`；dense + `isDomainFingerprint`；**不**调 `compileUsageSettleBindingV1`。`projectAttemptSnapshot` 始终投影该数组（含空）。`get()` / `OperationSnapshot` 不加此键。无 public facade。不接线 execute。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 004-AQ | `session/domain/usage-settle-binding.ts` | 形状与等长语义；**不改** |
| 004-AR | `operation-service.ts#settleAttempt` | compile 后两数组已在 command；接线不重做 |
| 004 Domain | `attempt.ts` / `transitions.ts` | copy / `nextAttempt` / settle 写 Attempt |

禁止 import `model/**` / 013 store / AtomicStore list。

## 4. 技术逻辑

### 4.1 允许修改

```text
packages/sdk/src/session/domain/attempt.ts
packages/sdk/src/session/domain/transitions.ts
packages/sdk/src/session/application/operation-service.ts
packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts
packages/sdk/test/fixtures/item-04/attempt-usage-receipt-digests.v1.json
packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts
packages/sdk/test/item-04/operation-state.test.ts
packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json
packages/sdk/test/item-04/memory-parity.test.ts
packages/sdk/test/item-04/operation-service.test.ts
packages/sdk/test/fixtures/item-04/operation-service-v1.json
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AR.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AS.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013.md
```

禁止改 `usage-settle-binding.ts` / `model/**` / 013 产品 / roadmap / `scripts/check-docs.mjs` / `docs/wyj-verify/**`。禁止占用 `FX-ITEM-04-003` / `079` / `080`～`110`。禁止新建 `011-A` / `012-K` / `013-F`。禁止把 004 / 011 / 013 整页标 ready。数字字面不得下划线。

`operation-attempt-transitions-v1.json` **只许**给 `project-operation-and-attempt` 的 expected Attempt 加上 `"usageReceiptDigests":[]`。禁止改该文件 input、其它 case、contractVersion。CASE-36 与其余 Domain fixture **零改动**。`settle-attempt-usage-binding.test.ts` 只许改「Attempt / source 不得出现 digest」的断言，使它们改为读回 digest；禁止改 `FX-ITEM-04-110`。

`operation-service-v1.json` **只许**更新因 Attempt 始终带 `usageReceiptDigests`（含 `[]`）而变化的 pin：`CMD-02` / `CMD-03` / `CMD-04` / `CMD-05` / `CMD-06` / `CMD-07` / `CON-02` / `IDM-01` / `IDM-03` / `QRY-03` / `RCV-04` / `SEC-01` 的 `valueDigest`；`SEC-02` 的 `valueDigest` + `revision` / `factCount`（每 Attempt 多一个数组后 1MiB 更早打到）。禁止改其它 case、其它字段、contractVersion。`memory-parity.test.ts` 的 `operation-service` `fileSha` 必须跟着改。

### 4.2 API

`AttemptRecordV1` 与 `AttemptSnapshot` 增加：

```ts
readonly usageReceiptDigests: readonly Sha256Fingerprint[];
```

copy 输出与 project 输出始终带该键（含 `[]`，不省略）。输入记录该键 **optional**。

`nextAttempt` patch 增加 `usageReceiptDigests?`。settle-attempt：`usageReceiptDigests: command.usageReceiptDigests`。其它转移：`patch ?? attempt ?? []`。`prepare-attempt` 新建写 `Object.freeze([])`。

`replayTerminal` completed 在现有 `usageReceiptRefs` 旁投影 `usageReceiptDigests`（缺键 `[]`）。`get()` / event payload digest **不加**。

attempt.ts 可抽出无等长闸的 dense fingerprint 数组拷贝，供 copy 与 `replayTerminal` 使用。不得改 004-AQ 带 `expectedLength` 的那份。

## 5. Contract

### CTR-ITEM-04-101

**Surface：** `packages/sdk/src/session/domain/attempt.ts` copy/project；`packages/sdk/src/session/domain/transitions.ts#nextAttempt`；`operation-service.ts#replayTerminal` completed。无 public export。无 Port。

**输入 / 输出：** 004-AR 已 compile 的 settle command → stored Attempt / AttemptSnapshot / completed replayTerminal 带等长 `usageReceiptDigests`（含空）。Domain copy 缺键 → `[]`。非法 digest 形状 → 现有 Attempt copy 失败。

**稳定错误：** 本刀不新增错误码。Application 非法绑定仍 `OPERATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-04-111`。不得当 013 store 已通 / 004 或 011 整页 ready。

**版本：** `1`。查 Store / 发明 FRAME / 再包一层 CAS / 标 004 或 011 整页 ready 为 breaking。

## 6. 行为与边界

N/A：secret、Host、network。Clock：本刀不改 compile 失败不得 sample。并发：沿用现有 settle FIFO。crash replay：digest 已在 004-AR command fact；本刀让 after-record 也带。不读 013 行，故缺席 receipt 不是本刀错误。JSON 无 prompt/secret/path/owner。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-04-111",contractVersion:1,cases:[...]}`。独立 expected 手写；禁止 import 被测模块生成 oracle。至少：

| id | expected |
|---|---|
| `empty-omit-ok` | 空 refs、缺 digest → settle 成功；stored / project / replayTerminal digest=`[]` |
| `empty-array-ok` | 空 refs + `[]` → 同上 |
| `one-pair-ok` | 一条 rev `1` + 合法 digest → stored / project / replayTerminal 等长同序；`get()` JSON 仍无此键 |
| `copy-omit-empty` | Domain copy 空 refs、缺 digest 键 → `usageReceiptDigests=[]` |
| `copy-nonempty-omit` | Domain copy 非空 refs、缺 digest 键 → `[]`（Domain 合法；**不是** Application settle 结果） |
| `copy-illegal-digest` | 记录带大写 hex / 无前缀 → copy `undefined` |
| `copy-sparse` | digest 非 dense → copy `undefined` |

测试另证（不必进 JSON）：`nextAttempt` / `prepare-attempt` 源码写 `usageReceiptDigests`；`settleAttempt` 仍含 `compileUsageSettleBindingV1`；不得含 `from "../../model` / `AtomicStore` list / `HMAC` / `queryDigest` / `new Date`；`usage-settle-binding.ts` 本刀 diff 为空。CASE-36 与空 refs Domain 输入零改动。

```bash
cd /Users/yijunwang/code/prologue
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts packages/sdk/test/item-04/settle-attempt-usage-binding.test.ts packages/sdk/test/item-04/usage-settle-binding.test.ts packages/sdk/test/item-04/operation-state.test.ts packages/sdk/test/item-04/operation-service.test.ts packages/sdk/test/item-04/memory-parity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/session/domain/attempt.ts packages/sdk/src/session/domain/transitions.ts packages/sdk/src/session/application/operation-service.ts packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/domain/attempt.ts packages/sdk/src/session/domain/transitions.ts packages/sdk/src/session/application/operation-service.ts packages/sdk/test/item-04/attempt-usage-receipt-digests.test.ts packages/sdk/test/fixtures/item-04/attempt-usage-receipt-digests.v1.json packages/sdk/test/fixtures/item-04/operation-service-v1.json packages/sdk/test/item-04/memory-parity.test.ts
```

### Definition of Done

- [x] Application settle 成功后 stored Attempt / project / replayTerminal 带 compile 后等长 digest（含空）
- [x] Domain copy 缺键默认 `[]`；非法形状走现有失败；不在 copy 强制等长
- [x] 不改 `usage-settle-binding.ts`；不再包一层 CAS；不 import `model/**` / 013 store
- [x] CASE-36 与空 refs Domain 输入零改动；004 / 011 / 013 整页仍 `incomplete/blocked` 或既有 accepted
- [x] review Blocker/P1=`0`

**最终验收：`ACCEPT`。** 独立复核 fresh explore：Blocker/P1/P2=`0/0/0`。focused 9 + 回归 1033 = 1042/1042；`ARCHITECTURE_VALID`。004 / 011 / 013 整页未标 ready。不改 `usage-settle-binding.ts`，不查 013 store。

## 8. 失败与恢复

需要查 013 行、再包一层 CAS、HMAC、标 004 / 011 / 013 整页 ready，或新建 `013-F` / `011-A` 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done / accepted`。004 / 011 / 013 整页仍 blocked 或既有 accepted。不得把它们标 ready。
