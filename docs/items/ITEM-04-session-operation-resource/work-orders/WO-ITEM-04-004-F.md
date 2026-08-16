# WO-ITEM-04-004-F ProductFunction begin 一次 CAS（提交 004-D after-record）

> 本页是 ACT-ITEM-04-004 的 **004-F** 唯一开工入口。实现者只读本页、CTR-ITEM-04-028、已验收 `proposeProductFunctionPreparationBeginV1` / `createOperation` / `transitionOperation(prepare-attempt)` / 004 `openMutation`。不得从 05-007 整页、callContext、recordStage、freeze 或 011 整页补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-04` / `ACT-ITEM-04-004` 切片 `04-004-F` / `CTR-ITEM-04-028` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | Application `beginProductFunctionPreparation`：一次 Clock、一次 `openMutation`、一次 AtomicStore CAS 提交 004-D after-record。**不覆盖** callContext、recordStage、deadline Port、007 整页 |
| 已完成前置 | `WO-ITEM-04-004` / `004-B` / `004-C` / `004-D` / `004-E` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-04-004-W`](./WO-ITEM-04-004-W.md) persist `operationTotalMs`。05-007 整页仍 blocked。不得把它或 011 / 12-009 / 07-009 / 04-011 标 ready |
| 迁移分类 | `全新实现` 组合已验收 Domain + 004 CAS；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-D Domain after-record | **closed**（`proposeProductFunctionPreparationBeginV1` accepted） |
| `02` 单 CAS 无法把 Domain revision 2 写成 store +1 | **closed as design**（本页解开 envelope 与 Domain revision 的 1:1；见 §4.2） |
| `03` 05-007 / 04-011 / 12-009 / 07-009 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 7/7；004-D 回归 6/6；004 回归 32/32；004-B 回归 21/21；repository tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。007 / 011 整页仍 blocked。

**已完成。** 不得把 007 / 011 整页标 ready。不改 `transitions.ts` / `operation.ts`。不新增第二 `operation.aggregate` writer。

## 1. 功能与目标

给 ProductFunction `begin` 一条 Application 命令：closed 七键 → 一次 Clock + 一次 CAS，把 004-D after-record 写成唯一 `operation.aggregate`。

05-007 已写死、且 004-D 已验收：

- 一次逻辑 begin 必须同时得到 Operation + Attempt `prepared`；调用方不得顺序写两 row
- Domain after：Operation `running` revision `2`；Attempt `prepared` ordinal `1` revision `1`
- AtomicStore 每次 commit 仍只允许 `expectedRevision → +1`（ITEM-02，不改）
- 因此本刀在**一次** store CAS 里写入 **两条** command fact，使 `operation.ref.revision === commandFacts.length === 2`，而 `operation.aggregate` envelope revision 为 `1`

用户结果：

- 合法 begin：`disposition=applied`，`commandKind=prepare-attempt`，带 `changedAttemptRef`，snapshot `running`
- same key / same intent 重入或 response-loss：`replayed`，Clock/Domain/commit=0
- 同 `operationId` 不同 key、或已有非 004-D 记录：`IDEMPOTENCY_CONFLICT`
- 同 key 但 durable 形状不是 004-D after-record：`RECONCILIATION_REQUIRED`
- 形状非法：`OPERATION_INVALID`，Clock/Store=0

### 1.1 非目标

callContext / `signal`；`recordStage` / finalize / fail / inspect；deadline Clock 不变量与 timer；`preparation_input` Store write；freeze persist；05-007 `ProductFunctionOperationPreparationPort`；扩写 003 转移表；新 command kind；改 AtomicStore +1。

## 2. 必要背景与系统边界

004 既有 `prepare()` 只写 revision-1、零 Attempt；`prepareAttempt()` 要求已有 Operation。二者都是一次一 fact。004-D 一次 Domain 提案跨 create + `prepare-attempt`，after 必为 revision 2。`copyStoredRecord` 要求 `operation.ref.revision === commandFacts.length`。`commandId` 只由 `namespaceDigest + idempotencyKey` 派生，两条 fact 不能共用同一 key。

ITEM-04 独占 `packages/sdk/src/session/**` 与 `packages/sdk/test/item-04/**`。写 owner 仍是 `operation-service.ts`。

## 3. 架构位置与调用链

```text
beginProductFunctionPreparation(closed 七键)
→ compileProductFunctionPreparationBeginIntentV1
→ openMutation(operationId)
→ 已有记录：replay 004-D 形状 / conflict / reconciliation
→ sampleClock 一次（空 current）
→ proposeProductFunctionPreparationBeginV1({ intent, nowMs }) 作 oracle
→ createOperation + transitionOperation(prepare-attempt) 取 after
→ oracle 与 after 不一致 → RECONCILIATION_REQUIRED
→ 一次 guard.commit：两条 fact + after-record
```

Application 不 import `adapters` / Host。不改 Domain 转移表。

### 3.1 只读 accepted source

004-C / 004-D；`createOperation`；`transitionOperation`；004 `mutate` / `commandDigests` / `sampleClock`；`OPERATION_INVALID` / `IDEMPOTENCY_CONFLICT` / `RECONCILIATION_REQUIRED`。禁止占用 `FX-ITEM-04-001`～`037`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-F.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-007.md
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/fixtures/item-04/preparation-begin-cas.v1.json
packages/sdk/test/item-04/preparation-begin-cas.test.ts
```

禁止改 007 / 011 / 12-009 / 07-009 整页页首；禁止改 `transitions.ts` / `operation.ts`；禁止新 Application 文件写同一 aggregate。

### 4.1 输入与两条 fact

Port 输入 = 004-C 闭集七键。禁止键同 004-C。`operationTotalMs` 只经 004-C 校验，本刀不持久化。

两条 fact 使用已有 kind，不扩 `OperationCommandKindV1`：

| fact | kind | `idempotencyKey` 入 commandId | `committedOperationRef.revision` | `changedAttemptRef` |
|---|---|---|---|---|
| 0 | `prepare-operation` | `intent.idempotencyKey` | 1（create 后） | 无 |
| 1 | `prepare-attempt` | `intent.attemptId` | 2（after） | Attempt rev 1 |

第二条必须用 `attemptId` 作 commandId 输入：既有公式不含 kind，两条 fact 共用 begin key 会撞 `commandId`。不发明新 digest。两条 fact 共用同一次 `acceptedClock`。

`prepare-operation` payload 与既有 `prepare()` 相同：`{ inputFingerprint, kind:"product_function", sessionRef }`。`prepare-attempt` payload：`{ attemptId }`。binding 的 `operationRevision` 分别为 `0` 与 `1`。

Receipt：`commandKind="prepare-attempt"`，`commandFingerprint` 取第二条 fact，`committedOperationRef.revision=2`。

### 4.2 Repository：一次 CAS 写入两条 fact

ITEM-02 AtomicStore 仍 `0→1`。本刀只改 ITEM-04 repository：

1. `sameRetainedFacts`：`previous.length===0` 时允许 `next.length` 为 `1` 或 `2`；已有记录仍只允许 `+1`。
2. commit 校验：Domain revision 增量 = 新增 fact 数，**不要**再要求 `operation.ref.revision === envelope.previous + 1`。`operation.ref.revision === commandFacts.length` 仍必须成立。
3. `copyEnvelope`：允许 `1 <= envelope.revision <= operation.ref.revision`，不再要求二者相等。既有一 fact / 一 CAS 路径仍相等，004 回归不得破坏。
4. 后续 `markDispatched` 等仍一次 +1 fact；begin 之后 envelope 与 Domain 永久相差 1。`expectedAggregateRevision` 继续用 envelope。

禁止把 store 改成 `0→2`。禁止同一 guard 两次 `commit`。禁止 Application 顺序 `prepare` + `prepareAttempt`。

### 4.3 控制顺序与幂等

1. `compileProductFunctionPreparationBeginIntentV1(raw)`；失败 → `OPERATION_INVALID`，I/O=0。
2. `mutate(operationId)`。
3. `current` 存在：用 §4.1 重算两条 commandId/fingerprint。两条 fact 与 004-D 形状（`running` / rev 2 / Attempt `prepared` ordinal 1 / 同 attemptId）均匹配 → `replayed`。仅第一条 commandId 命中但形状不是 004-D → `RECONCILIATION_REQUIRED`。其余 → `IDEMPOTENCY_CONFLICT`。replay 时 Clock/Domain/commit=0。
4. 空 current：`sampleClock(null)` 一次；`nowMs=acceptedClock.wallTimeMs`。
5. `proposeProductFunctionPreparationBeginV1({ intent: 七键, nowMs })` 作 oracle；再 `createOperation` + `transitionOperation(prepare-attempt)` 取 after。oracle 与 after 任一字段不一致 → `RECONCILIATION_REQUIRED`，commit=0。
6. 一次 `guard.commit` 写入 `{ operation: after, lastAcceptedClock, commandFacts:[fact0,fact1] }`。

## 5. Contract

### CTR-ITEM-04-028

**Surface：** `packages/sdk/src/session/application/operation-service.ts#beginProductFunctionPreparation`。加入 `OperationCommandPort`。无 public facade export。

**输入 / 输出：** closed 七键 → `OperationMutationReceipt` 或既有 Application 错误。

**稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`；Host 码保持 004。

**Mock / 消费方：** focused `FX-ITEM-04-038`。后继 05-007 `begin` Port。

**版本：** `1`。007 整页 / callContext / 新 command kind 进入本切片为 breaking。

## 6. 行为与边界

每输入结果唯一。一次 Clock、最多一次 CAS。无 `Date` / JS timer。N/A：Host secret、dispatch fence、resource body。

same-service 同 id FIFO；跨 Runtime 仍走 004 lease。begin 成功后的下一条既有 command 必须仍能一次 +1 fact（envelope 与 Domain 不再相等）。

## 7. 验收

`preparation-begin-cas.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-038",contractVersion:1,cases:[...]}`。至少：合法 applied（op rev 2、envelope rev 1、两 fact）、extra-key 非法、same-key replay。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-cas.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/preparation-begin-proposal.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/operation-service.test.ts
git diff --check -- packages/sdk/src/session/application/operation-service.ts packages/sdk/src/session/ports/operation-repository.ts packages/sdk/test/fixtures/item-04/preparation-begin-cas.v1.json packages/sdk/test/item-04/preparation-begin-cas.test.ts
```

DoD：仅本切片；007 / 011 整页仍 blocked；004 既有 32 案回归；review Blocker/P1=0。

## 8. 失败与恢复

需要改 AtomicStore +1、两次 commit、新 Domain 转移、或把 007 / 011 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 先改 repository §4.2，再接线 `beginProductFunctionPreparation`。
3. 跑 §7。
4. 不得改 007 / 011 整页页首。
