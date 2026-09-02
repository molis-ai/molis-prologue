# WO-ITEM-08-001 Run/Turn/control pure reducer

> 本页是 ACT-ITEM-08-001 的唯一开工入口。实现者只读本页、ITEM-08 `contract.md` §1.1 / 既有状态表，以及第 3.1 节 listed source。不得从 WO-002～011、ITEM-07-006 persist、ITEM-09/10 production、ITEM-14 broker 或 Adeptify TaskCommand 补猜。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-001` / `CTR-ITEM-08-003` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `A-01/A-01b/A-02/A-03` 的 Domain 状态表；`BEH-ITEM-08-003/004/006/008/010` 的 Domain 切片 |
| 已完成直接前置 | ITEM-04 WO-003/004 `done/accepted`（`CTR-ITEM-04-002` 词表）；ITEM-02 ExactRef / ITEM-06 `validateExactRef`；`execution-mode.ts` |
| 直接后继 | `WO-ITEM-08-002` start service。本页不阻塞 003/005 的设计，但它们必须消费同一 reducer，不得复制状态表 |
| 迁移分类 | `借鉴`；vendor copy=`0`。借鉴 ITEM-04-003 / ITEM-10-001 的 pure proposal + literal oracle 姿势，以及 Nexus/Adeptify typed TaskCommand 的 start/continue/control reshape。不复制源码，不 vendor-in |

**最终验收：`ACCEPT`。** focused 50/50；allowlist tsc 0。review Blocker/P1=`0/0`。无 persist / CAS / loop / Tool / Model。

## 1. 功能与目标

交付唯一的同步、确定、无 I/O 的 Run/Turn/control reducer，以及一份穷尽 `AgentRunState ×` 公开 `AgentCommandIntent.kind` 的 transition oracle。

用户结果：后继 start/continue/control/loop 都问同一张表「能不能走、下一状态是什么」；未知 kind / 产品 DTO 在任何外部调用前就被拒绝；同一 Run 不会出现两个 active Turn。

### 1.1 非目标

- 不创建/提交 Operation、Session、receipt、journal、Pending、Effect。
- 不读 Clock/store/path/env，不 mint ref/hash，不调 Model/Tool/Host。
- 不实现 `start-agent` / `continue-agent` / `control-agent` / `agent-loop` / budget / event projector / steer 队列 / refinement / recover。
- 不给 `AgentRunRecordV1` 增加 current permission / relation revision；那些仍是 WO-011。
- 纯测试不得声称证明 CAS winner、进程崩溃恢复、executor at-most-once 或 Host 安全。

## 2. 必要背景与系统边界

Architecture：Domain 只消费已验证事实，不做 I/O。ITEM-08 是 `agent-run` 状态 owner；ITEM-04 仍是唯一 Operation/Attempt owner。Plan 旧文把 ACT-001 前置写成 `CTR-ITEM-04-004`，那是 event subscription；本页只消费 **CTR-ITEM-04-002** 的 `OperationState` / `AttemptState` 字面量。

未就绪消费全部用脚本事实，后继 owner：

| 事实 | 001 形态 | 后继 owner |
|---|---|---|
| start/continue 已 committed | `resolutionCommitted: boolean` + 可选 start `resolutionReceiptRef` | WO-002 / 003；ITEM-07-006 只供应 continue receipt 值，不是本页前置 |
| ITEM-10 open/resolved request | `waitingInputKey` + `openRequestMatched` | WO-003/005；ITEM-10 persist/ledger |
| Tool calls / observations | `mark-awaiting-tools` / `observationsCommitted` | WO-004；ITEM-14 broker |
| 外部副作用是否已知 | `externalOutcome` | WO-004/005 + ITEM-10 reconcile |
| resume 再验证 | `revalidationPassed` | WO-005；ITEM-07 ceiling + ITEM-12 Host |
| retry 安全 | `retryable` + `allEffectsKnownTerminal` + `budgetReservable` | WO-005/006；ITEM-10 effects |
| steer 队列/overflow | 仅 eligibility | WO-009 |

## 3. 架构位置与调用链

```text
未来 public AgentCommandIntent（002/003/005）
→ control-command.ts  闭集 decode
→ lifecycle.ts        transitionAgentV1（本页）
   ├─ run.ts          record / create / project
   └─ turn.ts         embedded turn / project
→ 单一 proposal（beforeRef + after）
→ 后继 Application 一次 CAS（非本页）
```

外部 dispatch 恒为 0。

### 3.1 只读 source

| Source | 本任务只消费 |
|---|---|
| `packages/sdk/src/kernel/identity.ts` | type-only `ExactRef<K>` |
| `packages/sdk/src/kernel/admin/exact-ref.ts` | `validateExactRef`；catch 后映射 Domain error |
| `packages/sdk/src/agent/domain/execution-mode.ts` | `AgentExecutionMode` / `isAgentExecutionMode` |
| ITEM-04 `OperationState` / `AttemptState` | **词表抄写**为 `AgentAlignedOperationState` / `AgentAlignedAttemptState`；禁止 import `session/domain/**`，禁止调用 `transitionOperation` |
| ITEM-08 `contract.md` §1.1 / §2 | 状态字、公开表、本页 Domain 声明 |

禁止 import `start-input.ts`、`resolution-receipt.ts`、`pending.ts`、`effect.ts`、`budget.ts`、任何 application/ports/public。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/agent/domain/run.ts
packages/sdk/src/agent/domain/turn.ts
packages/sdk/src/agent/domain/lifecycle.ts
packages/sdk/src/agent/domain/control-command.ts
packages/sdk/test/fixtures/item-08/run-transitions.v1.json
packages/sdk/test/item-08/p0/run-transitions.test.ts
```

- `run.ts`：`AgentRunRecordV1`、create、decode、run projector、error factory。
- `turn.ts`：embedded `AgentTurnRecordV1`、decode、turn projector。Turn 只存 `id/revision/ordinal/state/...`，不存反向 Run ref；projector 填 `ExactRef<"agent-turn">`。
- `control-command.ts`：公开 kind 闭集 decode。未知 kind、产品 DTO 键（`taskCommand`/`viewModel`/`buttonId`/`permissionSnapshot*`/`current`）→ `AGENT_COMMAND_INVALID`。
- `lifecycle.ts`：唯一 `transitionAgentV1`。

需要第六个实现文件、I/O、第二状态表或改 public/011 surface，立即停止并 `contract_review`。

类型、闭集键、命令、facts、错误优先级、公开矩阵、lifecycle 边、对齐表逐字以 `contract.md` §1.1 为准，本页不建第二份。

控制顺序：

1. 闭集 decode outer / record / command / facts；getter/Proxy 只得 error，不 throw。
2. 校验 aggregate invariant、ExactRef、revision 上下界、时间不回退、turns≤256 且 ordinal 连续。
3. `start` 且 `record=null` 才 create；其它命令缺 record → `AGENT_COMMAND_INVALID`。
4. 非 create 的 `expectedRevision` 必须等于当前 Run revision，否则 `RUN_REVISION_CONFLICT(currentRevision)`。
5. 同 `idempotencyKey` + 同 `commandFingerprint` → `no_change`；同 key 异 fingerprint → `IDEMPOTENCY_CONFLICT`。
6. 若 facts 带对齐状态且与 §1.1 映射冲突 → `AGENT_COMMAND_INVALID` / `operation_alignment`。
7. 查公开表或 lifecycle 表；未列边 → `INVALID_RUN_TRANSITION`（或表内指定码）。
8. applied 才产生 fresh recursively frozen proposal；`steer-eligible` 零写 Run/Turn。

`pause requested` / `cancellation requested` 只进 `controlRequest`，公开状态仍是 `running`。未知外部结果的 stop/pause 必须落到 `reconciliation-required`，不得报 paused/cancelled。

## 5. Contract

### CTR-ITEM-08-003

- **Surface：** 内部 schema-v1 Run/Turn records、`createAgentRunV1` / `decodeAgentRunRecordV1` / `projectAgentRunV1` / `decodeAgentTurnRecordV1` / `projectAgentTurnV1` / `decodeAgentDomainCommandV1` / `transitionAgentV1` 与 literal oracle。不进 `@prologue/sdk/agent`、API Report、Port、Mock。公开 facade / persist / steer 队列仍归 002/003/005/009。
- **输入 / 输出：** 全部函数同步接收 `unknown`，返回 fresh recursively frozen `AgentLoopDomainResultV1<T>`。`transitionAgentV1` 的 applied/no_change 带 `beforeRef + after`；steer 命中资格返回 `{status:"steer-eligible", write:false}`。无 Promise、I/O、partial。
- **稳定错误：** 只允许 `AGENT_COMMAND_INVALID`、`INVALID_RUN_TRANSITION`、`RUN_REVISION_CONFLICT`、`RUN_NOT_CONTINUABLE`、`TURN_ALREADY_ACTIVE`、`CONTINUE_INPUT_INVALID`、`OBSERVATION_NOT_COMMITTED`、`RESOLUTION_DENIED`、`RETRY_NOT_SAFE`、`RETRY_RECONCILIATION_REQUIRED`、`IDEMPOTENCY_CONFLICT`、`RUN_NOT_RUNNING`、`TURN_NOT_ACTIVE`。本页不发射 `CANCEL_UNCERTAIN`（005 在无法分类 `externalOutcome` 时才用）。`currentRevision` 只出现在 revision conflict。error 是 frozen POJO，不是 `Error`。
- **Mock / 消费方：** 本页只用 literal driver。直接消费者为 WO-002/003/004/005；未来 Mock 必须调用同一 reducer。fixture 不得按 `caseId` 分派，不得用 expected 反配 fake。
- **版本：** record/command/facts/projection schema `1`；fixture `item-08-fixture/1`。新增公开状态、放宽边、双 active Turn、让 relation/current 进入本 record、或把 unknown 报成 cancelled/paused，均为 breaking。

## 6. 行为与边界

- 无效输入零写；before 对象不变。
- reducer 前后被 kill 都没有 durable partial；同一 accepted input 可重算同结果。restart/CAS 归 002/003/005。
- 两 worker 对同一 before 各算一份 proposal：本模块不选 winner、不 rebase。测试只断言共同 `beforeRef` 与确定性。
- projection 只有 refs/state/revision/mode/ordinal；无 prompt、正文、path、secret、raw frame。
- `continue-pending` 的 `committed-observations` 不得插入 user message 字段。
- N/A：Host/sandbox/secret I/O（纯 Domain）；durable 幂等账本（后继嵌入 lastCommand 后由 CAS 提交）；崩溃恢复（无 store）。

禁止改 public/package、ITEM-07/04/10/14 source、roadmap、WO-011、`pending.ts`/`effect.ts`/`start-input.ts`。

## 7. 验收

`run-transitions.v1.json` root exact 为 `{schemaVersion:1,fixtureId:"FX-ITEM-08-001",contractVersion:1,cases:[...]}`。每行 exact 含 `id,family,input,expected`。`family` 只允许 `create|decode-run|decode-command|project-run|project-turn|transition`。

测试必须用闭集枚举交叉核对，而不是固定 case 数：

1. **公开矩阵：** 8 个 `AgentRunState` × 8 个公开 kind（`start|continue|continue-pending|steer|stop|pause|resume|retry`）每个格子至少一行；`running` 再覆盖 `externalOutcome` 四值与「有/无 active Turn」。
2. **lifecycle 矩阵：** 每个 `AgentTurnState` × `activate-turn|mark-model-dispatched|mark-receiving|mark-awaiting-tools|mark-committing|enter-waiting-input|settle-turn|mark-unknown|commit-control` 标明 applied / no_change / 指定 error。
3. 负向：未知 kind、产品 DTO 键、permission current 键、缺字段、stale revision、同 key 异 fingerprint、turns 超 256、时间回退、非法 ref。
4. 边界：prepared 上 continue=`RUN_NOT_CONTINUABLE`；waiting-input 上普通 continue=`CONTINUE_INPUT_INVALID`；active Turn 上 continue=`TURN_ALREADY_ACTIVE`；`reconciliation-required` 上 retry=`RETRY_RECONCILIATION_REQUIRED`；steer 只在 `running` + active Turn ∈ `{receiving,awaiting-tools}` 资格命中。
5. 恢复代表：同一 literal input 重跑 byte-equivalent。
6. 并发代表：同一 before 算 stop 与 continue 两份 proposal，模块不产生 winner。

Test-local hostile：getter=0、accessor/symbol/inherited/null-prototype、throwing/revoked Proxy、caller mutation 不影响输出。

### 7.1 Direct validation

`cwd=/Users/yijunwang/code/prologue`，environment 至少 `CI=1,NO_COLOR=1`，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-08/p0/run-transitions.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/agent/domain/run.ts","packages/sdk/src/agent/domain/turn.ts","packages/sdk/src/agent/domain/lifecycle.ts","packages/sdk/src/agent/domain/control-command.ts","packages/sdk/test/item-08/p0/run-transitions.test.ts"]
```

不跑 ITEM-04/07/10 全量，不跑 `api-report`，不跑 VAL-ITEM-08-001～003。

## 8. 失败与恢复

任一失败都没有 partial/durable 输出。修复只允许落在六文件内。需要改公开状态、引入 I/O、写 current binding、或为了对齐去改 ITEM-07 persist / ITEM-10 ledger / ITEM-14 broker 时停止并回报 `contract_review`。回滚范围是本 WO 六文件，不清理共享脏工作树的其他改动。

## 9. 开工顺序

1. 只读核对 §3.1 与 `contract.md` §1.1；漂移即停。
2. 先 `turn.ts` + `run.ts`，再 `control-command.ts`，再 `lifecycle.ts`，最后 literal fixture/test。
3. 跑 §7.1；失败只在 allowlist 内修。
4. ready for review 时只交 scoped diff 与命令结果。不改 roadmap、不改 WO-002～011。

### 9.1 Definition of Done

- 六文件 allowlist；无 public/application/port/Mock。
- 函数/record/error 与 `contract.md` §1.1 一致；hostile input non-throwing；输出 fresh freeze。
- 公开 8×8 与 lifecycle 矩阵由闭集交叉核对，literal 驱动 candidate。
- §7.1 命令通过；handoff 写明本页没有 CAS/crash/Host 声称。
- 迁移=`借鉴`，vendor copy=`0`。
