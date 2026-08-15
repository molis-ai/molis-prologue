# WO-ITEM-08-003 continue service（同 Run + CAS）

> 本页是 ACT-ITEM-08-003 的唯一开工入口。实现者只读本页、ITEM-08 `contract.md` CTR-ITEM-08-002 / §1.1 / §1.3、以及 §3.1。不得从 WO-004～011、ITEM-07 turn-receipt persist、ITEM-10/14 production 或 public facade 补猜。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-003` / `CTR-ITEM-08-002` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | BEH-003/006/009 的 **continue-CAS**。BEH-009「新 Turn」由 `continue` 证明；`continue-pending` 按已 accepted 001 **不**新建 Turn |
| 已完成直接前置 | `WO-ITEM-08-001`、`WO-ITEM-08-002`、`WO-ITEM-07-006` 均为 `done/accepted`。ITEM-02 AtomicStore / Clock accepted |
| 直接后继 | `WO-ITEM-08-004` loop。本页不 activate first Turn，不写 turn-receipt store |
| 迁移分类 | `借鉴`；vendor copy=`0` |

**缺口：无。** ITEM-10 production 非前置（只脚本 fact）。不 persist `AgentTurnResolutionReceipt`。prepared 上 continue = start-service-only。

## 1. 功能与目标

在已存在且可继续的同一 Run 上提交 continue / continue-pending，CAS 下一 revision。

- 002 留下的 `prepared` → `RUN_NOT_CONTINUABLE`。本页不是 start 第二段，零 `activate-turn`。
- continuable = `running` + 零非终态 Turn + `externalOutcome∈{none,not-dispatched}` + merge 成功 → 同 Run、新 `turn-N`=`prepared`、无 `activeTurnId`。
- `waiting-input` + 匹配脚本 fact → pending 回 `running`，**同一** leased Turn，禁止伪 user message。
- 同 key + 同 fingerprint → 原 handle。同 key 异 fp → `IDEMPOTENCY_CONFLICT`。双 worker：一个 CAS winner，loser `RUN_REVISION_CONFLICT`。

非目标：public facade / API Report；`activate-turn` / `prepareAttempt` / loop / Model / Tool；第二 Atomic kind；control / retry / budget / event / steer / 011；ITEM-09 Store；production Pending。`retry-boundary` → `CONTINUE_INPUT_INVALID`（005）。

## 2. 必要背景与系统边界

Application 编排；Domain 只吃已验证事实。测试用 existing-run builder 写入能过 `decodeAgentRunRecordV1` 的 continuable / waiting-input 行（测试内可调 `transitionAgentV1`）；**生产** `continue-agent.ts` 的 `activate-turn` 次数必须为 0。

| 事实 | 003 | 非本页 |
|---|---|---|
| 可继续 Run | 已有行且 001 表允许 | 002 prepared 出生；activate |
| 收紧 | 真实 `mergeContinueResolutionV1` | persist turn receipt / `effectiveModelReceiptRef` |
| ITEM-10 | `facts.openRequestMatched` / `observationsCommitted` | production Pending |
| lease | `activeTurnId` + Run CAS | Host `leaseKey` |

## 3. 架构位置与调用链

```text
未来 public continue（非本页）
→ continueAgentRunV1
   ├─ 闭集 decode
   ├─ store.get kind=agent-run + AGENT_RUN_STORE_CODEC
   ├─ lastCommand 命中？→ 原 handle（Clock/merge/commit=0）
   ├─ continue：mergeContinueResolutionV1 → resolutionCommitted=true
   ├─ pending：只信脚本 facts；merge=0
   ├─ Clock.now 一次 → transitionAgentV1
   └─ commit expectedRevision=row.ref.revision
→ AgentContinueHandleV1
```

Provider / Tool / Host lease / `prepare` / `activate-turn` = 0。

### 3.1 只读 source

- 08-001 `lifecycle.ts` / `control-command.ts` / `run.ts`：`transitionAgentV1`、`decodeAgentDomainCommandV1`、`decodeAgentRunRecordV1`、`projectAgentRunV1`。禁止本页调 `activate-turn` / `settle-turn` / `mark-*`。
- 08-002 `start-agent.ts`：**只 import** `AGENT_RUN_STORE_CODEC`。不改文件，不调 `startAgentRunV1`。
- 07-006 `resolution-continue.ts`：`mergeContinueResolutionV1`。不 persist，不 canonicalize，不读 prompt。
- 02：`AtomicStorePort` / `ClockPort` / `computeAtomicCommitFingerprint` / `validateClockReading` / `encodeCanonicalJsonValueV1` / `sha256Digest`。

禁止 ITEM-12、public facade、budget-ledger、pending/effect production、`start-input.ts`。

## 4. 技术逻辑

allowlist：

```text
packages/sdk/src/agent/application/continue-agent.ts
packages/sdk/test/fixtures/item-08/continue-agent.v1.json
packages/sdk/test/item-08/p0/continue-agent.test.ts
```

### 4.1 入口

```ts
continueAgentRunV1(input: unknown): Promise<AgentContinueResultV1>
createAgentContinueRunError(input: unknown): AgentContinueRunError
computeAgentContinueCommandFingerprint(input: unknown): `sha256:${string}`
```

不 throw 业务错。`{status:"continued", handle}` 或 `{status:"rejected", error}`。factory 是 frozen POJO，`name:"AgentContinueRunError"`，不是 `Error`，也不是 07-006 `AgentContinueError`。

Handle 必有 `runRef/sessionRef/operationRef/state/revision/turnRef`。`continue`：`running`，禁止 `activeTurnRef`，`turnRef.id==="turn-"+n`。pending：`running`，`activeTurnRef` 与 `turnRef` 同一 Turn。禁止 `pendingRefs` / `budgetReceiptRef` / `permission*`。

### 4.2 Envelope

own keys ⊆ `{schemaVersion,runtime,store,clock,command,ceiling,remainingBudget,facts,signal}`。required：前五键。`schemaVersion===1`。未知键 / `permission*` / `current` / 产品 DTO → `CONTINUE_INPUT_INVALID`。key 同时满足 07 ASCII `1..256` 与 08-001 `isDomainId`（无 `/`）。`runtime` 同 002。`command.kind` 仅 `continue` | `continue-pending`。

- `continue`：command required 同 07-006。`continuation.kind` 仅 `user-input`。必须带 `ceiling` + `remainingBudget`（CTR-ITEM-07-009）。不深读 prompt。
- pending：闭集 = public `ContinuePendingCommand`。根或 command 出现 `message|prompt|userMessage|text` → `user_message_forbidden`。禁止 ceiling/budget。不得改写成 user-input。
- `facts` 缺省 `{externalOutcome:"none"}`；允许键仅 `externalOutcome,openRequestMatched,observationsCommitted`。禁止写成 Pending row。

### 4.3 预像

`FINGERPRINT_LIMITS` 同 002。测试独立复算；禁止 candidate 回填 / 手写 hex / prompt。

```text
facts 键序固定 = schemaVersion, op, runId, expectedRunRevision, continuationKind
                 [, observationRefs] [, responseReceiptRef] [, overrides]
                 [, ceilingMode] [, remainingBudget]
commandFingerprint = sha256Digest(UTF8("prologue-agent-continue-v1\0") || factsBytes)
```

`op`=`continue|continue-pending`；`runId`=`command.runRef.id`；`continuationKind`=`user-input|resolved-input|committed-observations`。optional 键仅当该路径有值才写入。`observationRefs` / override 列表按 `(kind,id,revision)` 排序。`overrides` 仅闭集键、无 prompt。不含 Clock、store revision、turnId、prompt、ceiling lists 正文。

```text
kind/id/codec = agent-run / runRef.id / AGENT_RUN_STORE_CODEC
expectedRevision = store.get 的 row.ref.revision
value = {schemaVersion:1, run: afterRecord}
Store idempotencyKey = turnIdempotencyKey | pending key
inputFingerprint = computeAtomicCommitFingerprint(exact commit tuple)
```

Domain `facts.expectedRevision` = `run.revision` = caller `expectedRunRevision`。对不齐 → `RUN_REVISION_CONFLICT`。continue 的 `turnId`=`turn-${turns.length+1}`，禁止调用方自选。

### 4.4 控制顺序

first-error；getter=0。

1. decode。已 abort → `AGENT_CONTINUE_TIMEOUT`，后续 0。
2. `store.get`。null / decode 失败 → `RUN_NOT_CONTINUABLE`。`runRef.id` 必须等于行内 id。
3. lastCommand 同 key+fp → 原 handle（Clock/merge/commit=0）。同 key 异 fp → `IDEMPOTENCY_CONFLICT`。必须先于 expected-revision：同 input 的 response-loss replay 仍携带原 `expectedRunRevision`，此时 `run.revision` 已前进。
4. expected ≠ `run.revision` → `RUN_REVISION_CONFLICT`（仅此码带 `currentRevision`）。
5. continue：`mergeContinueResolutionV1`。`AGENT_INPUT_INVALID` → `CONTINUE_INPUT_INVALID`；`OVERRIDE_NOT_ALLOWED` / `MODE_TRANSITION_REQUIRED` → `RESOLUTION_DENIED`。成功只作 gate，不写 lists/mode，不另存 receipt。
6. pending：`resolved-input` 要 `openRequestMatched===true`，否则 `CONTINUE_INPUT_INVALID`；`committed-observations` 要 `observationsCommitted===true`，否则 `OBSERVATION_NOT_COMMITTED`。merge=0。
7. `validateClockReading(clock.now())` 一次。Domain pending command **去掉** `expectedRevision`。facts：continue 的 `resolutionCommitted`=merge 成功；pending=`true`。`transitionAgentV1`。001 七码原样；`AGENT_COMMAND_INVALID` / `INVALID_RUN_TRANSITION` → `CONTINUE_INPUT_INVALID`。`no_change` → 原 handle，commit=0。
8. `commit(expectedRevision=row.ref.revision)`。`REVISION_CONFLICT` → winner-read：同 fp 原 handle，同 key 异 fp → `IDEMPOTENCY_CONFLICT`，否则 `RUN_REVISION_CONFLICT`。不自动第二 commit。
9. 禁止 `activate-turn` / `prepareAttempt` / Host lease / journal / ITEM-10 persist。

## 5. Contract

切片语义以 `contract.md` §1.3 为准。Surface 仅 §4.1 三函数 + 复用 002 codec。错误闭集与 reason 见 §1.3 / 下表 reason：`invalid_shape|unknown_key|missing_field|run_not_continuable|turn_already_active|continue_input_invalid|resolution_denied|observation_not_committed|idempotency_conflict|revision_conflict|cancelled|retry_not_in_scope|user_message_forbidden`。全部 `retryable=false`、`recovery="none"`。error own keys 仅 `name,code,category,retryable,recovery,safeContext`。`field`=`^/(input)(/[A-Za-z0-9._:-]+)*$`。fixture `item-08-fixture/1`。把 activate-turn、第二 store、pending 插 user message、或从 prepared 出生 running 视为 breaking。

## 6. 行为与边界

无效输入零写。N/A：Host/secret I/O、budget、event、production Pending。response-loss 只显式同 key replay；startup 不自动补写/activate。handle/error 无 prompt/secret/path。禁止改 public、ITEM-07/04/02/10、roadmap、WO-001/002/004～011、`run.ts`、`start-agent.ts`。

## 7. 验收

`continue-agent.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-08-008",contractVersion:1,cases:[...]}`。每行 `{id,operation:"continue-agent",input,expected}`。`continued` 冻 `status,runRef,turnRef,state,revision` 及是否有 `activeTurnRef`。fingerprint 按 §4.3 独立复算。rejected 冻 `status,code,reasonCode,field`。`test-local` 不进 JSON。

| id | expected |
|---|---|
| `prepared-not-continuable` | `RUN_NOT_CONTINUABLE`；commit=0；activate=0 |
| `min-continue` | continued；`running`；`turn-2`；无 `activeTurnRef`；merge=1；commit=1；Clock=1；activate=0 |
| `replay-same` | 同一 `runRef`/`turnRef`；Clock/commit Δ=0 |
| `conflict-different-overrides` | `IDEMPOTENCY_CONFLICT`；commit=0 |
| `turn-already-active` | `TURN_ALREADY_ACTIVE` |
| `waiting-plain-continue` | `CONTINUE_INPUT_INVALID` |
| `pending-observations` | 同一 Turn + `activeTurnRef`；turns.length 不变；merge=0 |
| `pending-resolved-input` | `openRequestMatched=true`；同一 Turn + lease；merge=0 |
| `pending-uncommitted` | `OBSERVATION_NOT_COMMITTED` |
| `pending-user-message` | `CONTINUE_INPUT_INVALID` / `user_message_forbidden` |
| `merge-override-denied` | `RESOLUTION_DENIED`；commit=0 |
| `retry-boundary-denied` | `CONTINUE_INPUT_INVALID` / `retry_not_in_scope` |
| `missing-run` | `RUN_NOT_CONTINUABLE` |
| `pre-abort` | `AGENT_CONTINUE_TIMEOUT`；get=0 |
| `decode-invalid` | `CONTINUE_INPUT_INVALID` |
| `prompt-not-in-error` | `JSON(error)` 无 secret token |

test-local：`replay-after-commit-loss`；`concurrent-min-continue` 无 alias、一行 winner；hostile getter=0；生产源无 `activate-turn` / `prepareAttempt` / `leaseKey`。

### 7.1 Direct validation

`cwd=/Users/yijunwang/code/prologue`，`CI=1,NO_COLOR=1`，exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-08/p0/continue-agent.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/agent/application/continue-agent.ts","packages/sdk/test/item-08/p0/continue-agent.test.ts"]
```

不跑 VAL-ITEM-08-001～003、`api-report`、ITEM-04/07/10 全量。允许 08-001/002 focused 回归，非门。

## 8. 失败与恢复

失败不得留半个 handle。CAS 已写入而丢响应：同 input 只 inspect/replay。要改公开状态、调用 `activate-turn`、persist turn-receipt、写 ITEM-10 Pending 或改 04/07 owner 时停止并 `contract_review`。回滚=本 WO 三文件。

## 9. 开工顺序

1. 核对 §3.1 与 `contract.md` §1.1 / §1.3；漂移即停。
2. factory + fingerprint → `continueAgentRunV1` → fixture/test。
3. 跑 §7.1；只在 allowlist 内修。
4. review 只交 scoped diff 与命令结果。不改 roadmap、不改 WO-001/002/004～011。

### 9.1 Definition of Done

三文件；prepared → `RUN_NOT_CONTINUABLE`；零 activate-turn；continue 新 Turn 无 lease；pending 同 Turn 保 lease；同一 codec；无第二 store；无伪 user message；replay / conflict / CAS winner；§7.1 通过；vendor copy=`0`。
