# WO-ITEM-08-002 start service（prepared Run + first Turn）

> 本页是 ACT-ITEM-08-002 的唯一开工入口。实现者只读本页、ITEM-08 `contract.md` CTR-ITEM-08-001 / §1.1 / §1.2、以及第 3.1 节 listed source。不得从 WO-003～011、ITEM-07-006 persist、ITEM-09/10/14 production、WO-011 attach 或 Adeptify TaskCommand 补猜。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-002` / `CTR-ITEM-08-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `A-01` start 创建切片；`BEH-ITEM-08-001/006/007` 的 **start-creation** 部分（create once / 同 key replay / start-commit crash）。不覆盖 model final text、Provider dispatch、continue/control、loop fence |
| 已完成直接前置 | `WO-ITEM-08-001` `done/accepted`（`createAgentRunV1` / `transitionAgentV1` / decode/project）。`WO-ITEM-07-004` `done/accepted`（CTR-ITEM-07-008 committed receipt，`receipt.ref` 是 composition locator，无 permission-snapshot / `operationRef`）。`WO-ITEM-04-004` `done/accepted`（`createOperationApplicationService.prepare`；该 WO 页首 Contract=`CTR-ITEM-04-002`）。`WO-ITEM-04-002` Session `get` `done/accepted`。ITEM-02 AtomicStore / Clock `done/accepted` |
| 直接后继 | `WO-ITEM-08-003` continue。本页不阻塞 005 设计，但后继必须消费同一 prepared birth，不得另开第三条 Run 出生路径 |
| 迁移分类 | `借鉴`；vendor copy=`0`。借鉴 07-004 envelope + Atomic 消费者姿势，以及 04-004 Operation `prepare` 作为 durable 幂等篱笆。不复制 Adeptify，不 vendor-in |

**最终验收：`ACCEPT`。** focused 16/16；allowlist tsc 0；08-001 回归 50/50。fresh review Blocker/P1=`0/0`。只 persist prepared；零 activate-turn。

**仍阻塞设计/执行的缺口：无。** 不依赖 ITEM-07-006、WO-ITEM-04-011、WO-011、ITEM-10/14 production。`agent-run` 是 ITEM-08 generic Atomic kind，不是 ITEM-02 reserved kind（reserved 仅 `permission-snapshot` / `result-resource-head|use|refgate`）。

**Foreign lifecycle 边界：** 本页 accepted `startAgentRunV1` 只证明 prepared Run birth。它可作为未来 `SessionStart` production writer 候选，但当前同一次 Run CAS 没有 retained transition fact，也没有 ITEM-04 Operation-fact handoff；因此不是 `BLOCK-ITEM-08-LIFECYCLE-01` 的 accepted producer，不得用历史完成态解锁 ITEM-15。

## 1. 功能与目标

把一份 **已经 committed** 的 ITEM-07 Start resolution 编成恰好一个 Agent Run + 第一个 Turn，并留下可 replay 的 handle。

用户结果：

- `resolutionCommitted=true` → Run=`prepared` + turn-1=`prepared`，无 lease、无 `activeTurnRef`。
- 同 `idempotencyKey` + 同 canonical start input → 原 handle；create/commit 不增加。
- 同 key、input 变了 → `IDEMPOTENCY_CONFLICT`；Run/Operation 不另建。
- persist 后、响应丢失或进程崩溃：显式同 input retry 只 inspect/replay，不自动第二 winner-write。

### 1.1 非目标

- 不实现 public `runtime.agent.start`、package barrel、API Report。
- 不调用 `activate-turn`，不 `prepareAttempt`，不进入 `running`，不持 lease。
- 不调 Model / Tool / broker / loop / continue / control / steer / refinement / recover。
- 不实现 budget ledger（006）、event projector（007）、WO-011 attach/replace/current。
- 不重跑 `resolveStartInputV1`，不补 `operationRef` 回 receipt，不写 permission*。
- 不发明 Host command 或 reserved kind。不把 Run 做成第二套 last-write-wins 账本。

## 2. 必要背景与系统边界

Architecture：Application 编排；Domain 只消费已验证事实。ITEM-08 拥有 Run/Turn projection；ITEM-04 仍是唯一 Operation/Attempt owner。Plan 旧文把 ACT-002 前置写成 `CTR-ITEM-07-002` / `CTR-ITEM-04-004`；本页消费 **CTR-ITEM-07-008** receipt 与 **WO-004 `prepare`**。`CTR-ITEM-04-004` 是 event subscription，本页调用次数为 0。

| 事实 | 002 形态 | 非本页 |
|---|---|---|
| committed Start | 闭集 decode 07-004 public receipt；`state` 必须 `committed` | 07-006 continue persist |
| Session 仍可用 | 注入 `session.get`；replay 已有匹配 Run 时跳过 | Session mutation |
| Operation 篱笆 | `prepare({kind:"agent_run",...})` | `prepareAttempt` / dispatch |
| Run 出生 | 只 `createAgentRunV1`（§1.1 create-run） | `activate-turn` / 手写 record |
| current permission | 不写 | WO-011 |

## 3. 架构位置与调用链

```text
未来 public start（非本页）
→ startAgentRunV1（本页）
   ├─ 闭集 decode envelope / receipt
   ├─ 已有匹配 agent-run row？→ 原 handle（prepare/Clock/create=0）
   ├─ session.get(receipt.sessionRef)     # 仅缺 Run 时
   ├─ operations.prepare(kind=agent_run)  # ITEM-04 篱笆
   ├─ Clock.now 一次 → createAgentRunV1
   └─ AtomicStore commit kind=agent-run expectedRevision=0
→ AgentStartHandleV1（prepared，无 activeTurnRef）
```

Provider / Tool / Host command / lease acquire 恒为 0。

### 3.1 只读 source

| Owner | Source | 只消费 |
|---|---|---|
| 08-001 | `agent/domain/run.ts` | `createAgentRunV1`、`decodeAgentRunRecordV1`、`projectAgentRunV1` |
| 08-001 | `lifecycle.ts` / `control-command.ts` | 禁止本页调用 `activate-turn`；不复制状态表 |
| 07-004 | `resolution-receipt.ts` 类型形状 | public receipt 闭集键；禁止 `operationRef` / `permission*` / `current` |
| 04-004 | `operation-service.ts` `prepare` | 注入 method，不改 ITEM-04 |
| 04-002 | `session.get` | active / throw→`AGENT_START_DENIED` |
| 02 | `AtomicStorePort` / `ClockPort` / `computeAtomicCommitFingerprint` / `deriveOwnerNamespaceDigest` / `encodeCanonicalJsonValueV1` / `sha256Digest` / `sha256Hex` / `validateClockReading` | 一条 Run row；Clock 只在新建 Run 时采一次 |

禁止 import `resolve-start-input.ts`、ITEM-12、public facade、budget-ledger、pending/effect。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/agent/application/start-agent.ts
packages/sdk/test/fixtures/item-08/start-agent.v1.json
packages/sdk/test/item-08/p0/start-agent.test.ts
```

`start-agent.ts` 同时放 envelope decode、id/fingerprint 预像、`AGENT_RUN_STORE_CODEC`、error factory。不新增 port 文件，不改 `run.ts`。

### 4.1 唯一入口

```ts
startAgentRunV1(input: unknown): Promise<AgentStartResultV1>
createAgentStartError(input: unknown): AgentStartError
computeAgentStartRunId(input: unknown): string
computeAgentStartOperationId(input: unknown): string
computeAgentStartCommandFingerprint(input: unknown): `sha256:${string}`
```

不 throw 业务错误。`{status:"started", handle}` 或 `{status:"rejected", error}`。`createAgentStartError` 是本页唯一 error factory（frozen POJO，`name:"AgentStartError"`，不是 `Error`）。三个 compute 函数实现 §4.3，供测试独立复算。

Handle 必有 `runRef/sessionRef/operationRef/state/revision`；`state` 恒 `prepared`；禁止 `activeTurnRef`、`pendingRefs`、`budgetReceiptRef`、`permission*`。

### 4.2 Envelope

```ts
{
  schemaVersion: 1,
  receipt: unknown,
  runtime: { schemaVersion: 1, owner: OwnerScope },
  session: { get(ref: ExactRef<"session">): Promise<SessionSnapshot> },
  operations: { prepare(input: PrepareOperationInput): Promise<OperationMutationReceipt> },
  store: AtomicStorePort,
  clock: ClockPort,
  idempotencyKey: string,
  signal?: AbortSignal,
}
```

own keys 仅上列。`idempotencyKey` 须同时满足 07/04 safe ASCII `1..256` **与** 08-001 `isDomainId`（`/^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/`，不得含 `/`）；否则 `AGENT_INPUT_INVALID`。未知键 / `permission*` / `current` / `operationRef` / 产品 DTO 键 → `AGENT_INPUT_INVALID`。

Receipt 允许 07-004 public 键：`ref, sessionRef, state, executor, skillRefs, toolRefs, mcpServerRefs, contextMountRefs, mode, inputFingerprint, receiptFingerprint, schemaVersion`，optional `budget`。`state` 必须 `committed`；`ref.kind` 必须 `agent-resolution-receipt`。出现 `operationRef` / 任一 `permission*` / `current` / `candidate*` / `compositionRef` → `AGENT_INPUT_INVALID`。非 committed → `AGENT_START_DENIED`。

### 4.3 预像（测试独立复算，禁止 candidate 回填，禁止手写 hex）

`FINGERPRINT_LIMITS` 与 07-004 相同：`{maxDepth:8,maxNodes:4096,maxObjectProperties:32,maxArrayItems:64,maxStringUtf8Bytes:65536,maxCanonicalBytes:262144}`。

`ownerNamespaceDigest = deriveOwnerNamespaceDigest(owner)`。

**runId / operationId** 共用 facts，不同前缀：

```text
facts = { ownerNamespaceDigest, sessionRef:{kind,id,revision}, idempotencyKey }
bytes = encodeCanonicalJsonValueV1({schemaVersion:1,value:facts,limits}).bytes
runId       = sha256Hex(UTF8("prologue-agent-run-id-v1\0") || bytes)
operationId = sha256Hex(UTF8("prologue-agent-start-operation-id-v1\0") || bytes)
```

facts 键序固定 `ownerNamespaceDigest, sessionRef, idempotencyKey`。`sessionRef` 用 **receipt 上的 exact ref**，不 rebase 到 Session latest。

**commandFingerprint**（品牌 `sha256:`）：

```text
facts = {
  schemaVersion:1,
  receiptRef:{kind,id,revision},
  receiptFingerprint,
  sessionRef:{kind,id,revision},
  mode,
  inputFingerprint
}
commandFingerprint = sha256Digest(UTF8("prologue-agent-start-v1\0") || factsBytes)
```

不含 Clock、operationRef、runId、prompt、lists、budget。此值同时是 `prepare.inputFingerprint` 与 `createAgentRunV1.commandFingerprint`。

**Atomic mapping**

```text
kind         = agent-run          # generic，非 reserved
id           = runId
codecId      = agent-run-v1
codecVersion = 1
expectedRevision = 0
value        = { schemaVersion:1, run: AgentRunRecordV1 }
Store idempotencyKey = 本页 raw start key
inputFingerprint = computeAtomicCommitFingerprint(exact commit tuple)
```

codec `decode` 必须 `decodeAgentRunRecordV1(parsed.run)`，不得 `JSON.parse` 后 cast。encode 用 UTF-8 `JSON.stringify` 闭集 envelope。

### 4.4 控制顺序

全程 first-error；getter=0。

1. 闭集 decode envelope。signal 已 abort → `AGENT_START_TIMEOUT`，后续 0。
2. 闭集 decode receipt。
3. 派生 `runId/operationId/commandFingerprint`。
4. `store.get({owner,kind:"agent-run",id:runId,codec})`。已有 row 且 `run.lastCommand` 与 key/fingerprint 一致、`resolutionReceiptRef`/`sessionRef` 一致 → 原 handle；prepare/session/Clock/create/commit=0。已有但 fingerprint 或 receipt 不同 → `IDEMPOTENCY_CONFLICT`。
5. `session.get(receipt.sessionRef)`。throw `SESSION_NOT_FOUND` / `REVISION_CONFLICT` / `SESSION_INVALID`，或 `state!=="active"` → `AGENT_START_DENIED`。
6. `operations.prepare({kind:"agent_run", sessionRef, operationId, inputFingerprint:commandFingerprint, idempotencyKey})`。`applied`/`replayed` 均可。catch `code==="IDEMPOTENCY_CONFLICT"` → 同名映射；`OPERATION_INVALID` → `AGENT_INPUT_INVALID`；其它 Runtime 上抛。
7. 再 get Run。若仍 absent：`validateClockReading(clock.now())` 一次；`createAgentRunV1({runId,sessionRef,operationRef:prepare.committedOperationRef,resolutionReceiptRef:receipt.ref,mode:receipt.mode,nowMs:wallTimeMs,resolutionCommitted:true,turnId:"turn-1",idempotencyKey,commandFingerprint})`。Domain `RESOLUTION_DENIED` → `AGENT_START_DENIED`；其它 Domain 错 → `AGENT_INPUT_INVALID`。禁止手写 record。
8. `store.commit(expectedRevision=0)`。成功则 `projectAgentRunV1` 映射 handle。`REVISION_CONFLICT` → winner-read：同 fingerprint 返原 handle，不同 → `IDEMPOTENCY_CONFLICT`。**不**自动第二 commit。prepare 已成功、commit 前崩溃：显式 retry 走步骤 6 replay + 步骤 7/8 补写 Run。
9. 禁止 `transitionAgentV1({kind:"activate-turn"})`、`prepareAttempt`、Lease acquire、ITEM-04 journal subscribe。

并发：同 `operationId` 由 ITEM-04 FIFO/lease 线性化；Run CAS `expectedRevision=0` 一个 winner。禁止 last-write-wins rebase。

## 5. Contract

### CTR-ITEM-08-001

- **Surface：** 内部 `startAgentRunV1` / `createAgentStartError` / `AGENT_RUN_STORE_CODEC` / `computeAgentStartRunId` / `computeAgentStartOperationId` / `computeAgentStartCommandFingerprint`。不进 `@prologue/sdk/agent`、API Report、Port、Mock barrel。public facade 仍按 Item 表冻结，本页不改字段。
- **输入 / 输出：** 异步接收 `unknown` envelope，返回 fresh recursively frozen `AgentStartResultV1`。无 partial handle。`started` 的 Run/Turn 只可能是 §1.1 create-run 的 prepared 对。
- **稳定错误：** 只发射 `AGENT_INPUT_INVALID`、`AGENT_START_DENIED`、`AGENT_START_TIMEOUT`、`IDEMPOTENCY_CONFLICT`。全部 `retryable=false`、`recovery="none"`。own keys 仅 `name,code,category,retryable,recovery,safeContext`。`safeContext` 仅 `field,reasonCode`。`field` 匹配 `^/(input)(/[A-Za-z0-9._:-]+)*$`。decode/forbidden=`invalid_shape|unknown_key|missing_field` + `/input` 或 `/input/receipt`；非 committed=`receipt_not_committed` + `/input/receipt`；session stale=`session_ref_stale` + `/input/sessionRef`；abort=`cancelled` + `/input`；冲突=`idempotency_conflict` + `/input/idempotencyKey`。Store/Clock/未映射 Operation 错保持 Runtime owner。
- **Mock / 消费方：** fixture 驱动 production 函数；scripted `session.get` / `operations.prepare` / AtomicStore / Clock。MemoryHost 可作 Store，不声称 process restart。直接后继为 WO-003/004；未来 facade 只转调本函数。
- **版本：** handle/envelope/durable schema `1`；fixture `item-08-fixture/1`。把 activate-turn 并进本切片、把 permission current 写入 prepared record、或另开第三条 birth 路径，均为 breaking。

## 6. 行为与边界

- 无效输入零写。
- N/A：Host/sandbox/secret I/O（本页不读 secret）；Lease（prepared 无 active Turn）；budget ledger；event sequence。
- 崩溃：Operation 篱笆先于 Run row。response-loss 只允许 caller 同 key 显式 replay。startup 不自动补写。
- 安全：handle/error/log 不含 prompt、secret、绝对路径、receipt lists、raw frame。
- 并发：两 worker 同 before 各算一份；winner 由 prepare + CAS 决定，本模块不 silent rebase。

禁止改 public/package、ITEM-07/04/02 source、roadmap、WO-003～011、`run.ts`。

## 7. 验收

`start-agent.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-08-007",contractVersion:1,cases:[...]}`。每行 `{id,operation:"start-agent",input,expected}`。`started` 冻结 `status,runRef.kind,runRef.id,runRef.revision,sessionRef,operationRef.kind,state,revision` 及 `runRef.id===runId`。`runId` / `operationId` / `commandFingerprint` 由测试按 §4.3 **独立复算**。rejected 冻结 `status,code,reasonCode,field`。`test-local` 不进 JSON。

| id | 区分 | expected |
|---|---|---|
| `min-committed` | 最小 committed receipt；session active | started；`prepared`；无 `activeTurnRef`；prepare=1；commit=1；Clock=1；activate=0 |
| `replay-same` | 先 `min-committed` 再同 envelope | 同一 `runRef`/`operationRef`；prepare 不再 create；Clock/commit Δ=0 |
| `conflict-different-receipt` | 同 key，不同 `receiptFingerprint` | `IDEMPOTENCY_CONFLICT`；Run commit=0 |
| `receipt-not-committed` | `state:"rejected"` | `AGENT_START_DENIED`；prepare=0 |
| `forbidden-operationRef` | receipt 带 `operationRef` | `AGENT_INPUT_INVALID`；prepare=0 |
| `forbidden-permission-key` | receipt 带 `permissionSnapshotRef` | `AGENT_INPUT_INVALID` |
| `session-stale` | `get` throw `SESSION_NOT_FOUND` | `AGENT_START_DENIED`；prepare=0 |
| `pre-abort` | signal 已 abort | `AGENT_START_TIMEOUT`；prepare=0 |
| `decode-invalid` | envelope 缺 `receipt` | `AGENT_INPUT_INVALID` |
| `prompt-not-in-error` | 非法 receipt + secret prompt 字段 | rejected；`JSON(error)` 不含 token |

test-local：`replay-after-commit-loss`（commit 已写入后 throw，显式 retry 从 row 恢复，无自动第二 commit）；`operation-applied-run-absent`（prepare 成功、Run get absent → 补写恰好一条 prepared row）；`concurrent-min-committed` 两次无 alias；hostile getter=0 / revoked Proxy；断言 production 源无 `activate-turn` / `prepareAttempt` 调用。

### 7.1 Direct validation

`cwd=/Users/yijunwang/code/prologue`，environment 至少 `CI=1,NO_COLOR=1`，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-08/p0/start-agent.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/agent/application/start-agent.ts","packages/sdk/test/item-08/p0/start-agent.test.ts"]
```

不跑 VAL-ITEM-08-001～003，不跑 `api-report`，不跑 ITEM-04/07 全量。允许加 08-001 focused 回归，非门。

## 8. 失败与恢复

任一业务失败不得留下「半个 handle」。`prepare` 已 applied 而 Run commit 未成功，不是 silent rollback：显式同 input retry 必须补写同一 `runId` 的 prepared record。需要改公开状态、调用 `activate-turn`、写 current binding、或改 ITEM-04/07 owner 时停止并回报 `contract_review`。回滚范围是本 WO 三文件。

## 9. 开工顺序

1. 只读核对 §3.1 与 `contract.md` §1.1 / §1.2；漂移即停。
2. 先预像 + codec + error factory，再 `startAgentRunV1`，最后 fixture/test。
3. 跑 §7.1；失败只在 allowlist 内修。
4. ready for review 时只交 scoped diff 与命令结果。不改 roadmap、不改 WO-003～011。

### 9.1 Definition of Done

- 三文件 allowlist；无 public/port/011/loop。
- 只走 `createAgentRunV1` 出生；零 `activate-turn`；handle 无 `activeTurnRef`。
- Operation `prepare` 是幂等篱笆；同 key 异 input 冲突；crash/response-loss 可 replay。
- §7.1 通过；fixture id/fingerprint 独立复算。
- 迁移=`借鉴`，vendor copy=`0`。
