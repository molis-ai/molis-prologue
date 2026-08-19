# WO-ITEM-04-004 — Operation application service / repository

> 这是本任务唯一技术需求书。current accepted WO-003 已交付single Operation aggregate与pure create/transition/retry/projector；current ITEM-02 AtomicStore、LeaseStore与Clock seam足以完成本Application/Port垂直切片，无external source blocker。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-004` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-04-002`；`BEH-ITEM-04-003～008` |
| 设计基线 | ITEM-04 `1.0.0-rc.10` / stored aggregate schema `1` / command preimage `1` / fixture schema `1` |
| 已完成直接前置 | `WO-ITEM-04-003` `done/accepted`；ITEM-02 AtomicStore / LeaseStore / Clock accepted source |
| 直接后继 | `WO-ITEM-04-005`、`WO-ITEM-04-007`、`WO-ITEM-04-009` |
| 迁移分类 | `adaptation`；Adeptify只提供recovery/reconciliation行为参考，不复制source，无VENDOR变更 |

**最终验收：`ready / done / accepted`。** exact四文件实现、focused `32/32`、WO-003回归`42/42`、ITEM-02 Atomic/Lease/Clock回归`40/40`、strict/source/fixture/scoped diff七门与独立Sol复审均通过；final `ACCEPT`，Blocker/P1/P2=`0/0/0`。实现没有重开WO-003 Domain、增加第二command record/index/ledger、拆分单Application command为两次durable commit或暴露raw lease fence。独立切片 [`WO-ITEM-04-004-C`](./WO-ITEM-04-004-C.md) 收口 ProductFunction `begin` 闭集。独立切片 [`WO-ITEM-04-004-D`](./WO-ITEM-04-004-D.md) 收口一次 create+prepare-attempt after-record。独立切片 [`WO-ITEM-04-004-E`](./WO-ITEM-04-004-E.md) 收口 checkDeadline 三数闸，不改本页 Clock。独立切片 [`WO-ITEM-04-004-F`](./WO-ITEM-04-004-F.md) 收口 ProductFunction begin 一次 CAS。独立切片 [`WO-ITEM-04-004-G`](./WO-ITEM-04-004-G.md) 收口 checkDeadline Application（Clock now + `operationTotalMs` 不变量），不改本页 Clock Port。独立切片 [`WO-ITEM-04-004-H`](./WO-ITEM-04-004-H.md) 收口 inspect `operation_prepared` 投影。独立切片 [`WO-ITEM-04-004-I`](./WO-ITEM-04-004-I.md) 收口 recordStage Domain after-record（revision +1，不扩转移表）。独立切片 [`WO-ITEM-04-004-J`](./WO-ITEM-04-004-J.md) 收口 recordStage Application 一次 CAS。独立切片 [`WO-ITEM-04-004-K`](./WO-ITEM-04-004-K.md) 放开后继三边。独立切片 [`WO-ITEM-04-004-L`](./WO-ITEM-04-004-L.md) 收口 inspect 多 stage 投影。独立切片 [`WO-ITEM-04-004-M`](./WO-ITEM-04-004-M.md) 收口 finalize Domain after-record。独立切片 [`WO-ITEM-04-004-N`](./WO-ITEM-04-004-N.md) 收口 finalize Application 一次 CAS。独立切片 [`WO-ITEM-04-004-O`](./WO-ITEM-04-004-O.md) 收口 inspect `ready` 投影。独立切片 [`WO-ITEM-04-004-R`](./WO-ITEM-04-004-R.md) 收口 fail-preparation 一次 CAS。独立切片 [`WO-ITEM-04-004-S`](./WO-ITEM-04-004-S.md) 收口 inspect fail 投影。独立切片 [`WO-ITEM-04-004-T`](./WO-ITEM-04-004-T.md) 放开 checkDeadline 后继 stage 前缀。独立切片 [`WO-ITEM-04-004-U`](./WO-ITEM-04-004-U.md) 写入 recordStage fact payload。独立切片 [`WO-ITEM-04-004-V`](./WO-ITEM-04-004-V.md) 投影 inspect `facts` 前缀。独立切片 [`WO-ITEM-04-004-W`](./WO-ITEM-04-004-W.md) persist `operationTotalMs`。独立切片 [`WO-ITEM-04-004-X`](./WO-ITEM-04-004-X.md) 对账 stored total。独立切片 [`WO-ITEM-04-004-Y`](./WO-ITEM-04-004-Y.md) 读 durable deadline Clock 三元组。独立切片 [`WO-ITEM-04-004-Z`](./WO-ITEM-04-004-Z.md) 收口 inspect cancel 投影。独立切片 [`WO-ITEM-04-004-AA`](./WO-ITEM-04-004-AA.md) 收口 cancelled → 已中止 process-local signal。独立切片 [`WO-ITEM-04-004-AB`](./WO-ITEM-04-004-AB.md) 收口 live signal 登记与 cancel abort。独立切片 [`WO-ITEM-04-004-AQ`](./WO-ITEM-04-004-AQ.md) 已 `ready / done / accepted` Domain `compileUsageSettleBindingV1`（settle Usage ref+digest 绑定半边）。独立切片 [`WO-ITEM-04-004-AR`](./WO-ITEM-04-004-AR.md) 已 `ready / done / accepted` `settleAttempt` 接线与 `settle-attempt` 命令形加 `usageReceiptDigests`。独立切片 [`WO-ITEM-04-004-AS`](./WO-ITEM-04-004-AS.md) 已 `ready / done / accepted` Attempt `usageReceiptDigests` 写入与 inspect 读回。独立切片 [`WO-ITEM-04-004-AT`](./WO-ITEM-04-004-AT.md) 已 `ready / done / accepted` CAS 前注入 get 的 store 核对半边。本页状态不变。不得把 011 整页标 ready。

## 1. 功能与目标

交付owner-bound Operation application service与唯一repository composition，使Model / Product Function / Agent / Tool / Effect后续consumer只经窄capability获得：

- `prepare`创建durable prepared Operation；Operation与全部Attempt始终是一个`operation.aggregate` logical record。
- `prepareAttempt`先使prepared Attempt durable；`markDispatched`是另一个显式Application command，且只有其`disposition="applied"`的返回值可作为该caller的单次external dispatch handoff。
- 每个会改变Domain的Application command恰好调用一次accepted create/transition/retry，并最多一次fenced Atomic commit；`no_change`与replay零commit。
- raw idempotency key只用来派生opaque command ID；same key + same fingerprint在response loss/restart后只返回embedded durable fact，same key + changed fingerprint稳定conflict。
- same Operation在单service内per-ID FIFO，跨Runtime/process由repository内部Lease + Atomic fence/CAS决定唯一winner；different Operations不共用队列。
- dispatch后结果不明只能`markAttemptUnknown → reconcileAttempt`；terminal不重开，public retry创建linked新Operation。
- `get/list/replayTerminal`只返回exact、有界、owner-isolated的snapshot/ref。typed result body/materialization仍属Product Function / ResultResource consumer，ACT-004不接受generic `T`或正文。

本任务闭合`S-04`、`S-05`的durable metadata/ref部分、`A-03`、`A-13`、`REL-05`、`SEC-05`与`CTR-ITEM-04-002`、`BEH-ITEM-04-003～008`。

### 1.1 迁移分类与参考

分类为`adaptation`，不是direct copy。Adeptify starter展示owner-bound durable operation open/result与`reconciliation_required`；Nexus local command展示prepare/query/confirm/settle及unknown结果不重放。Prologue本任务需适配current `ExactRef`、single Operation aggregate和ITEM-02 Port，不复制Adeptify的product/Host/store source，不增加runtime/build dependency，不修改`VENDOR.md`。

### 1.2 非目标

- 不修改/复制`operation.ts`、`attempt.ts`、`transitions.ts`、`operation-ref.ts`的record、validator、state table、revision或error precedence。
- 不执行Provider / Tool / Effect，不执行abort/status/reconcile I/O；Application只接收已验证的safe fact/ref/digest。
- 不实现Canonical Event、ResultResource content、Usage owner、public `runtime.*` facade、Memory/TestKit、Rust/native adapter、package export/API Report。
- 不调用Journal，不建command journal、command row、Attempt index或latest-ref index；不使用两个顺序commit伪装原子。
- 不让consumer传`OwnerScope`、Runtime identity、Clock reading、Atomic key/codec、lease key/holder/fence或repository handle。
- 不自动retry response loss、timeout、cancel、unknown或external dispatch；不用新key绕过conflict。

## 2. 必要背景与系统边界

### 2.1 accepted source seams

| Source owner | 本任务直接消费的accepted事实 |
|---|---|
| WO-ITEM-04-003 `operation.ts` | `OperationRecordV1`、`copyOperationRecordForDomain`、`createOperation`、`retryOperationAsNew`、`projectOperationSnapshot` |
| WO-ITEM-04-003 `attempt.ts` | `AttemptRecordV1`、`validateAttemptRef`、`projectAttemptSnapshot` |
| WO-ITEM-04-003 `transitions.ts` | `OperationAttemptCommandV1`、`transitionOperation`、`OperationMutationProposalV1`、closed result/error |
| ITEM-02 identity/hash | verified `RuntimeIdentity`、owner namespace、`ExactRef`、SHA-256 |
| ITEM-02 AtomicStore | owner-bound single-record get/list/CAS；1 MiB encoded limit；full-retained Store idempotency；optional lease fence |
| ITEM-02 LeaseStore | owner-bound acquire/release；monotonic `bigint` fence；dual-clock expiry；`LEASE_HELD/LEASE_LOST` |
| ITEM-02 Clock kernel | exact ClockReading validation + no-rollback/no-fingerprint-drift continuity |

AtomicStore一次只提交一个logical record，而WO-003恰好已把Attempt内嵌Operation aggregate；因此不需要ITEM-02 batch、Journal或新Port。accepted seams足够，没有external blocker。

### 2.2 唯一owner与调用链

```text
consumer use-case
→ OperationApplicationService / OperationCommandPort-shaped methods
→ per-operation FIFO
→ OperationRepository.openMutation(operationId)
   ├→ LeaseStore.acquire(owner, derived lease key, runtime holder, 30000ms)
   └→ AtomicStore.get(owner, operation.aggregate, operationId)
→ inspect embedded command fact
   ├→ same command/fingerprint: replay, Clock 0, commit 0
   └→ new command: sample Clock once → accepted WO-003 pure function once
→ OperationMutationGuard.commit(single next aggregate)
   └→ AtomicStore.commit(expected aggregate revision, internal lease fence)
→ release mutation guard
→ immutable OperationMutationReceipt / stable error
```

Repository只拥有owner/codec/Lease/Atomic mapping和stored-record relation validation；Application只拥有command validation/fingerprint、Clock、pure Domain编排与public-shaped outcome。Repository不按state string重算transition，Application不import Atomic/Lease/Host Contract。

### 2.3 后继consumer handoff

- `markDispatched` receipt只有`disposition="applied"`才交付该次consumer一次dispatch责任；`replayed/no_change`必须external call 0并转inspect/reconcile。
- `replayTerminal`只返terminal safe metadata与resource/usage refs，不读Resource body，不调Provider。Product Function以自己schema/codec把refs恢复为typed `T`。
- ACT-005/007/009只消费Operation/Attempt exact refs、terminal/reconciliation facts与snapshots，不消费repository、stored aggregate、embedded command facts、lease token或Store receipt。

## 3. 架构位置与调用链

### 3.1 `operation-service.ts`

唯一实现/exact export：

```ts
export interface OperationEffectsPort {
  sampleClock(): unknown;
}

export interface OperationApplicationService extends OperationCommandPort, OperationQueryApi {}

export function createOperationApplicationService(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  repository: OperationRepository;
  effects: OperationEffectsPort;
}>): OperationApplicationService;
```

同文件唯一声明第5.2节Application input/output/error types。factory exact closed keys为`runtimeIdentity/repository/effects`；Runtime identity按ITEM-02 accepted validator/namespace relation验证，Port method在factory时capture/bind。service不向consumer返回owner、Clock、guard、repository或raw lower-layer error context。

### 3.2 `operation-repository.ts`

唯一实现/exact exports：

```ts
export interface OperationAcceptedClockV1 {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
  readonly clockFingerprint: string;
}

export type OperationCommandKindV1 =
  | "prepare-operation" | "prepare-attempt" | "mark-dispatched" | "mark-receiving"
  | "settle-attempt" | "mark-unknown" | "reconcile-attempt"
  | "cancel-operation" | "fail-validation" | "retry-as-new";

export interface OperationCommandFactV1 {
  readonly schemaVersion: 1;
  readonly commandId: `sha256:${string}`;
  readonly commandFingerprint: `sha256:${string}`;
  readonly kind: OperationCommandKindV1;
  readonly acceptedClock: OperationAcceptedClockV1;
  readonly committedOperationRef: ExactRef<"operation">;
  readonly changedAttemptRef?: ExactRef<"attempt">;
}

export interface OperationStoredRecordV1 {
  readonly schemaVersion: 1;
  readonly operation: OperationRecordV1;
  readonly lastAcceptedClock: OperationAcceptedClockV1;
  readonly commandFacts: readonly OperationCommandFactV1[];
}

export interface OperationStoredEnvelope {
  readonly ref: ExactRef<"operation.aggregate">;
  readonly ownerDigest: `sha256:${string}`;
  readonly valueDigest: `sha256:${string}`;
  readonly record: OperationStoredRecordV1;
}

export interface OperationMutationGuard {
  readonly current: OperationStoredEnvelope | null;
  commit(next: OperationStoredRecordV1): Promise<OperationStoredEnvelope>;
  close(): Promise<void>;
}

export interface OperationRepository {
  get(operationId: string): Promise<OperationStoredEnvelope | null>;
  list(input: OperationRepositoryListInput): Promise<OperationRepositoryPage>;
  openMutation(operationId: string): Promise<OperationMutationGuard>;
}

export function createOperationRepository(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  atomicStore: AtomicStorePort;
  leaseStore: LeaseStorePort;
}>): OperationRepository;
```

`OperationRepositoryListInput/Page`是本source声明的closed internal types：input exact为`queryFingerprint/limit/cursor?`，page exact为`items/nextCursor?/snapshotDigest`；`items`是`OperationStoredEnvelope[]`。guard内部capture lease key/holder/fence且最多commit一次；consumer和Application都不能读取这三个raw值。

### 3.3 stored aggregate与codec

唯一Atomic mapping：

```text
kind         = operation.aggregate
id           = OperationRecordV1.ref.id
codecId      = prologue.operation.aggregate
codecVersion = 1
Atomic revision = OperationRecordV1.ref.revision = commandFacts.length
```

`commandFacts`不是第二record/ledger；它是同一aggregate内的bounded append-only receipts，与Operation revision一起由同一Atomic commit可见。facts exact按`committedOperationRef.revision=1..N`排列，command ID唯一，旧fact canonical byte-equivalent保留，最后fact的Clock恰好等于`lastAcceptedClock`。WO-003边界使Operation revision最大258，因此facts最多258；encoded aggregate在commit前必须`<=1_048_576` bytes，超限返`OPERATION_LIMIT_EXCEEDED`且Atomic call 0。

codec使用UTF-8 canonical JSON；object keys按source schema固定顺序，array保留Domain/fixture顺序，拒绝missing/extra/symbol/accessor/inherited/undefined/non-finite/-0。decode必须重用accepted Domain copy/project与Clock validator完成whole-record/cross-field验证；不能只JSON.parse后cast。owner digest、Atomic ref kind/id/revision、codec/version、value digest、Operation ref、facts/revision/Clock任一关系漂移=`STORAGE_CORRUPT`、write 0。

## 4. 技术逻辑与控制顺序

### 4.1 command identity / fingerprint

raw `idempotencyKey`限safe ASCII/UTF-8 1～256 bytes，只在Application call stack内使用。

```text
commandId = sha256(
  UTF8("prologue-operation-command-id-v1\0" + ownerNamespaceDigest + "\0" + rawIdempotencyKey)
)
```

command fingerprint preimage exact为：

```text
UTF8("prologue-operation-command-v1\0" + canonicalJson)
```

`canonicalJson` root keys/order exact：

```json
{"schemaVersion":1,"ownerNamespaceDigest":"sha256:<64hex>","commandKind":"<closed-kind>","operationId":"<id>","operationRevision":1,"targetOperationId":null,"attemptId":null,"attemptRevision":null,"payload":{}}
```

- absent target/attempt/revision用literal `null`，不能missing；create的`operationRevision=0`；retry的`operationId/revision`是source exact ref，`targetOperationId`是new ID。
- `payload`只含对应method中除refs/idempotency key以外的normalized safe fields，keys code-unit排序；ExactRef编码为`kind/id/revision`固定顺序，arrays保留caller顺序。
- fingerprint是上述preimage的lowercase SHA-256；raw key、Clock、lease/fence、Store receipt不进入fingerprint。
- Store `idempotencyKey="operation-store:" + commandId.slice(7)`；Store `inputFingerprint`必须由accepted `computeAtomicCommitFingerprint` 对exact single aggregate commit计算，不得用command fingerprint替代。

### 4.2 one-command / one-commit control order

对`prepare`、七个transition family、`failValidation`和`retryAsNewOperation`统一执行：

1. closed copy/validate caller input，派生command ID/fingerprint；失败时Port/Clock/Domain调用0。
2. 进入target Operation ID的per-service FIFO，调`openMutation`；repository先acquire derived lease，再owner-bound read aggregate。
3. 如current facts存在same command ID：fingerprint/kind/target一致返`replayed`，不一致返`IDEMPOTENCY_CONFLICT`；Clock/Domain/commit均0。
4. 如无fact：验证missing/existing/exact preimage。prepare要求absent；normal transition要求current ref exact；retry要求target absent且source exact terminal read。
5. sample Clock exact一次；create/retry用fresh validated reading，normal transition用`assertClockContinuity(lastAcceptedClock,current)`。
6. 恰好调用一次accepted `createOperation`、`transitionOperation`或`retryOperationAsNew`。error按第5.5节映射；`no_change`返`disposition="no_change"`，commit 0且不追加fact。
7. `ok`时只构造一个next stored aggregate：Domain after + previous facts byte-equivalent + 一个new fact + current accepted Clock。
8. guard `commit(next)`恰好一次；repository验证single-step relation/encoded limit，以internal fence做Atomic CAS并验证receipt exact。成功返`applied`；禁止第二commit、post-commit fact write或index update。
9. close/release guard。已知commit成功后release failure不改写入事实或把成功降级为未知；旧lease等待expiry，后续same-key仍从persisted fact replay。

`prepareAttempt`和`markDispatched`是两个不同Application commands，各自符合上迹一次commit；不存在`beginAttempt`内部reserve+fence双commit。`markReceiving/settle/markUnknown/reconcile/cancel/failValidation`也不拆stage。

### 4.3 lease / FIFO / CAS

```text
leaseKey = "operation:" + sha256Hex(
  UTF8("prologue-operation-lease-v1\0" + ownerNamespaceDigest + "\0" + operationId)
)
holder   = verified RuntimeIdentity.runtimeInstanceId
ttlMs    = 30000
```

- single service按Operation ID维护Promise tail；同ID invocation order串行，不同ID无global mutex。
- guard held interval恰好覆盖`acquire → read/fact check → Clock/pure propose → optional single commit → release`。Domain/codec是sync bounded，本WO不引入timer/renew loop。
- Atomic commit必须同时带guard内部lease key/fence，且production AtomicStore composition必须配置accepted current-fence validator。丢lease或expiry late commit=`LEASE_LOST`、write 0。
- CAS loser不重读后silent rebase。same command只可通过embedded fact replay；different command返`REVISION_CONFLICT(currentRevision)`或safe lower-layer conflict。

### 4.4 crash / response loss / recovery

| 崩溃点 | 当前可见事实 | 唯一恢复 |
|---|---|---|
| lease acquire前/后、commit前 | aggregate未改；lease可expiry | caller显式same-key再调；new Runtime重新acquire |
| Atomic commit前确定失败 | 无new fact/revision | 返safe error；不换key猜success |
| commit durable但response lost | aggregate + new fact已同时可见 | same-key replay读fact，Clock/Domain/commit/external dispatch 0 |
| commit成功、release失败 | committed aggregate是truth | 返已知result；等lease expiry；不rollback |
| `markDispatched` response lost | durable dispatched，但caller不再获得`applied` | replay不dispatch；recovery/reconciliation owner后续处理 |
| dispatch后无known receipt | dispatched/receiving | 显式`markAttemptUnknown`，之后只`reconcileAttempt` |

Application没有startup/background auto-resume、auto-dispatch、auto-retry或auto-reconcile。`replayTerminal`与recovery read均不调Provider/Tool/Effect。

## 5. Contract

### 5.1 Contract 六要素

| Surface | Input | Output | Stable failures | Mock / consumer | Version |
|---|---|---|---|---|---|
| command service | closed inputs + raw idempotency key；owner/time/fence factory-owned | `OperationMutationReceipt` | Operation application codes + accepted safe ITEM-02 errors | literal fixture + real accepted Atomic/Lease；Model/Function/Agent/Tool/Effect | command preimage/outcome 1 |
| query | exact Operation ref或normalized bounded list | snapshot/page/terminal projection | not-found/stale/invalid/reconciliation | deterministic repository；future facade | query projection 1 |
| repository | verified Runtime identity + Atomic/Lease Ports | owner-bound envelope/guard/page | accepted Store/Lease/Clock/storage errors | accepted kernels；Application | aggregate codec 1 |
| embedded fact | command ID/fingerprint/kind/Clock + committed refs | append-only same-record receipt | corrupt relation fails closed | same-key recovery | fact schema 1 |

### CTR-ITEM-04-002

- **Surface：** owner-bound Operation application command/query service与single-aggregate Atomic/Lease repository；内部source API以第3/5节为准，package public binding后置ACT-014。
- **输入 / 输出：** caller仅给exact refs、closed safe facts/digests、new IDs与raw idempotency key；输出fresh recursively frozen receipt/snapshot/page/terminal projection。一个applied command对一个Operation aggregate最多一次fenced CAS。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`REVISION_CONFLICT(currentRevision)`、`INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`RETRY_NOT_SAFE`、`OPERATION_LIMIT_EXCEEDED`；ITEM-02 `LEASE_HELD/LEASE_LOST/CLOCK_UNSAFE/STORAGE_CORRUPT/STORAGE_UNAVAILABLE/CURSOR_INVALID/HOST_RESPONSE_INVALID`保持accepted safe shape。
- **Mock / 消费方：** `FX-ITEM-04-003` + accepted Atomic/Lease/Clock kernels；直接consumer为ITEM-03/05/08/10/14/16/23/25/27/30。Memory wrapper不能证明process durability或external at-most-once。
- **版本：** stored aggregate/fact/codec/command preimage/outcome/query projection均schema `1`；kind/method/preimage key order、one-commit、fact retention、lease derivation、error/recovery变化是breaking review。

### 5.2 Application exact types / methods

`OperationCommandPort`在source exact为：

```ts
export interface OperationCommandPort {
  prepare(input: PrepareOperationInput): Promise<OperationMutationReceipt>;
  prepareAttempt(input: PrepareAttemptInput): Promise<OperationMutationReceipt>;
  markDispatched(input: MarkDispatchedInput): Promise<OperationMutationReceipt>;
  markReceiving(input: MarkReceivingInput): Promise<OperationMutationReceipt>;
  settleAttempt(input: SettleAttemptInput): Promise<OperationMutationReceipt>;
  markAttemptUnknown(input: MarkAttemptUnknownInput): Promise<OperationMutationReceipt>;
  reconcileAttempt(input: ReconcileAttemptInput): Promise<OperationMutationReceipt>;
  cancel(input: CancelOperationInput): Promise<OperationMutationReceipt>;
  failValidation(input: FailOperationValidationInput): Promise<OperationMutationReceipt>;
  retryAsNewOperation(input: RetryOperationInput): Promise<OperationMutationReceipt>;
}

export interface OperationQueryApi {
  get(ref: ExactRef<"operation">): Promise<OperationSnapshot>;
  list(input: OperationListInput): Promise<OperationListPage>;
  replayTerminal(ref: ExactRef<"operation">): Promise<OperationTerminalProjection>;
}
```

input fields exact：

```ts
export interface PrepareOperationInput {
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly inputFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface PrepareAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptId: string;
  readonly safeRetryFingerprint?: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface MarkDispatchedInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly dispatchFingerprint: `sha256:${string}`;
  readonly resolutionReceiptRef?: string;
  readonly idempotencyKey: string;
}

export interface MarkReceivingInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly acceptedEventDigest: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface SettleAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly outcome:
    | Readonly<{ readonly kind: "completed"; readonly terminalResultRef?: ExactRef<"result-resource"> }>
    | Readonly<{ readonly kind: "failed"; readonly errorCode: string; readonly causeRef?: string; readonly retryEligible: boolean; readonly final: boolean }>
    | Readonly<{ readonly kind: "cancelled"; readonly reasonCode?: string }>;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly terminalFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface MarkAttemptUnknownInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly evidenceDigest: `sha256:${string}`;
  readonly reasonCode: string;
  readonly idempotencyKey: string;
}

export interface ReconcileAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly evidenceDigest: `sha256:${string}`;
  readonly outcome:
    | Readonly<{ readonly kind: "completed"; readonly terminalResultRef?: ExactRef<"result-resource"> }>
    | Readonly<{ readonly kind: "failed"; readonly errorCode: string; readonly causeRef?: string }>
    | Readonly<{ readonly kind: "cancelled"; readonly reasonCode?: string }>;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface CancelOperationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly reasonCode?: string;
  readonly idempotencyKey: string;
}

export interface FailOperationValidationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly errorCode: string;
  readonly idempotencyKey: string;
}

export interface RetryOperationInput {
  readonly sourceRef: ExactRef<"operation">;
  readonly newOperationId: string;
  readonly inputFingerprint: `sha256:${string}`;
  readonly allowedOverrideFingerprint?: `sha256:${string}`;
  readonly idempotencyKey: string;
}
```

输出exact：

```ts
export interface OperationMutationReceipt {
  readonly disposition: "applied" | "replayed" | "no_change";
  readonly commandKind: OperationCommandKindV1;
  readonly commandFingerprint: `sha256:${string}`;
  readonly committedOperationRef: ExactRef<"operation">;
  readonly changedAttemptRef?: ExactRef<"attempt">;
  readonly operation: OperationSnapshot;
}

export interface OperationListInput {
  readonly sessionRef?: ExactRef<"session">;
  readonly kinds?: readonly OperationKind[];
  readonly states?: readonly OperationState[];
  readonly limit: number;
  readonly cursor?: string;
}

export interface OperationListPage {
  readonly items: readonly OperationSnapshot[];
  readonly nextCursor?: string;
  readonly snapshotDigest: `sha256:${string}`;
}

export type OperationTerminalProjection =
  | Readonly<{ readonly state: "completed"; readonly operationRef: ExactRef<"operation">; readonly terminalResultRef?: ExactRef<"result-resource">; readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[]; readonly resultResourceRefs: readonly ExactRef<"result-resource">[] }>
  | Readonly<{ readonly state: "failed"; readonly operationRef: ExactRef<"operation">; readonly errorCode: string; readonly causeRef?: string }>
  | Readonly<{ readonly state: "cancelled"; readonly operationRef: ExactRef<"operation">; readonly reasonCode?: string }>;
```

receipt的`operation`总是这次owner-bound read时的current projection。`applied/no_change`时它是该命令的postimage；`replayed`时可能已比`committedOperationRef`新，但`committedOperationRef/changedAttemptRef/commandFingerprint`必须来自原durable fact，不得伪造为current ref。

### 5.3 query语义

- `get`：closed exact ref→owner-bound read。missing/foreign统一`OPERATION_NOT_FOUND`；current revision不同=`REVISION_CONFLICT(currentRevision)`；不返latest。Clock/Lease/commit/Journal/external call 0。
- `list`：`limit` 1～200；kinds/states如present必须非空、无duplicate，service code-unit sort后计算query fingerprint。repository用Atomic stable page，service仅对当页post-filter；允许sparse/empty page但必须保留raw `nextCursor`，禁止overscan或伪造end。
- `replayTerminal`：exact current terminal read；completed从aggregate terminal及最后Attempt返回safe refs，failed/cancelled返回safe code/ref。prepared/running=`INVALID_TRANSITION`，unknown=`RECONCILIATION_REQUIRED`。Provider/Tool/Effect/Resource body/Clock/Lease/commit/Journal调用0。

### 5.4 idempotency / no-change / dispatch handoff

- current aggregate中same command ID + same fingerprint/kind返`replayed`；same ID + different任一binding=`IDEMPOTENCY_CONFLICT`。fact search是bounded linear scan，不建index。
- terminal same binding由WO-003返`no_change`；它不新增fact、不增revision、不调Atomic。different key不same terminal也可`no_change`；之后terminal不再进化，无需额外retention row。
- `markDispatched(applied)`只表示durable dispatch fence恰好由当前caller创建；`replayed/no_change`不授权再dispatch。ACT-004不存dispatch capability token、nonce或executor handle。
- prepare target已存在但无same command fact，或retry target已被其它command占用，统一`IDEMPOTENCY_CONFLICT`；不按natural identity join。

### 5.5 errors / precedence

1. caller/factory closed shape/ref/bounds/descriptor失败：`OPERATION_INVALID`，下一Port call 0。
2. repository stored envelope/codec/relation异常：`STORAGE_CORRUPT`，不交给Domain。
3. embedded command ID命中：same binding replay，different binding `IDEMPOTENCY_CONFLICT`；此步先于ref staleness。
4. missing target/source：`OPERATION_NOT_FOUND`；visible current Operation/Attempt revision不等：`REVISION_CONFLICT(currentRevision)`；missing Attempt：`ATTEMPT_NOT_FOUND`。
5. Clock invalid/rollback/drift、lease/Atomic/Store错误保持ITEM-02 accepted safe error；不从message/cause猜commit。
6. Domain error按code/currentRevision exact映射；encoded limit在Atomic前映射`OPERATION_LIMIT_EXCEEDED`。
7. unexpected repository/effects rejection只能normalize为`STORAGE_UNAVAILABLE`或accepted closed error，不回显raw cause。

errors的`stack/cause`不对consumer可见；`currentRevision`只在`REVISION_CONFLICT`；safe context不含owner、holder、fence、raw key/fingerprint、body、path或Provider frame。

## 6. 行为与边界

- pre-dispatch cancel只经WO-003 accepted prepared edge，external cancel/Provider call 0。dispatch后caller必须提供known terminal fact或unknown evidence；timeout/abort request本身不是terminal proof。
- same Operation两个different commands竞争：一个获得exact preimage/commit，loser不重基。same command竞争：唯一applied，其余从fact replay。different Operations可并行。
- Clock在没有embedded fact的new command（包括最终被Domain判为`no_change`的new-key terminal replay）采样一次；same-key `replayed`和query调用0。wall/monotonic任一回退或fingerprint drift fail closed；`no_change`仍commit 0且不保存该reading。
- Application/repository/codec输入都做closed own-data snapshot；getter/Proxy trap不执行，输出fresh recursively frozen、no alias。
- aggregate只存safe metadata、exact refs、digest、bounded code/reason、Clock和command receipts。secret、credential/token/env、raw result/body/frame/reasoning、binary、absolute path/native handle均禁止。
- repository不验证Session/resource/usage/evidence ref的latest/existence；它们是corresponding owner已验证的typed facts。
- source禁止`Date.now`、`Math.random`、timer/backoff、fetch/fs/path/SQL、Journal、`Record<string, unknown>`、`any`、double cast、silent rebase。post-commit lease release failure只允许不改变known result的定点cleanup branch，不得吞掉pre-commit/unknown failure。

### 6.1 Exact execution allowlist

```text
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/test/fixtures/item-04/operation-service-v1.json
packages/sdk/test/item-04/operation-service.test.ts
```

execution denylist包括：

```text
packages/sdk/src/session/domain/**
packages/sdk/src/kernel/**
packages/sdk/src/host/**
packages/sdk/src/storage/**
packages/sdk/src/testing/**
packages/sdk/src/index.ts
packages/sdk/etc/**
packages/sdk/api/**
packages/sdk/test/item-04/operation-state.test.ts
packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json
crates/**
docs/**
```

执行中如需第五文件、Domain/Public/Host/Store/Journal变更、第二record/index/ledger、第二commit或raw caller fence，立即停止并回到ITEM-04 design owner。

## 7. 验收

### 7.1 `FX-ITEM-04-003`

fixture是本Action output，唯一path：

```text
packages/sdk/test/fixtures/item-04/operation-service-v1.json
```

root exact keys/order：

```ts
interface OperationServiceFixtureV1 {
  readonly schemaVersion: 1;
  readonly contractVersion: "1.0.0-rc.10";
  readonly aggregate: Readonly<{
    readonly kind: "operation.aggregate";
    readonly codecId: "prologue.operation.aggregate";
    readonly codecVersion: 1;
    readonly leaseTtlMs: 30000;
    readonly maxEncodedBytes: 1048576;
    readonly maxCommandFacts: 258;
  }>;
  readonly cases: readonly OperationServiceCaseV1[];
}
```

`cases` exact 24 rows，每row exact common keys/order=`id/category/initial/command/schedule/expected`。`category` closed为`command | idempotency | recovery | concurrency | query | security`；`initial/command/expected`按category/action使用closed discriminated union，不得是path/patch/eval/generic object。`schedule` 只允许`open | read | clock | domain | commit | response_lost | release | restart | query | return`。expected必须literal列出disposition/error、refs/revisions/states、Clock/Domain/Lease/Atomic/Journal/external call counts、final aggregate/fact count/value digest；不得只写`success:true`。

24 rows exact分配：

- command 8：prepare、prepareAttempt、markDispatched、markReceiving、completed settle、non-final failed + next Attempt、unknown + reconcile、public retry-as-new。
- idempotency 4：same-key replay before/after later revision、same-key changed fingerprint conflict、terminal no-change、different-key no implicit join。
- recovery 4：commit response loss/restart replay、pre-commit crash/lease expiry takeover、release failure after known commit、lost mark-dispatched response with external dispatch 0。
- concurrency 3：same-service same command one applied/one replay + cross-runtime `LEASE_HELD` 后显式same-key replay，different command one lease/CAS winner/no rebase/old-fence write 0，different Operations并行。
- query 3：exact get/stale/missing，sparse stable list/cursor，terminal replay + nonterminal/reconcile deny。
- security 2：owner/forged envelope isolation，encoded limit/no secret-body-path-key-fence leakage。

JSON无法表达的descriptor/alias用test内exact 8 cases：missing/extra/symbol/inherited/accessor getter-0/throwing Proxy/caller mutation/deep-freeze，以及`-0`/bigint fence构造可合并到对应case，不新增fixture matrix。focused suite合计exact 32 cases。

另在上述security/recovery cases内执行exact 8个relation mutants，不增加fixture row或`it` case：Atomic envelope revision drift、commandFacts drop-last、fact committed ref revision drift、old fact fingerprint rewrite、lastAcceptedClock drift、owner digest drift、codec version drift、commit receipt lease/value/revision relation drift。8/8必须被closed validation杀死；不跑全球mutation framework。

### 7.2 independent oracle

- loader先验证root/common keys/order、24+8 counts、unique/sorted IDs、closed enums与expected counters/facts。fixture expected手写literal，不调candidate生成。
- command ID/fingerprint用test内最小UTF-8 frame builder + Node `createHash`独立计算，不import production hash/preimage helper。
- codec以literal canonical bytes/digest和accepted Atomic receipt对比；合法decode→encode byte exact，corrupt relation fail closed。
- exact 8 relation mutants使用test-local immutable input/receipt transformation，每次只改一个relation；expected `STORAGE_CORRUPT`、下一Domain/effect/commit 0（receipt relation为已有commit后立即拒绝output）。不编辑production source、不生成evidence artifact。
- positive/CAS/lease/recovery使用accepted `createAtomicStoreKernel`、`createLeaseStoreKernel`与controlled Clock；response-loss wrapper只允许在real commit后丢response，不伪造postimage。
- WO-003 transition expected仍由其accepted 36-case suite拥有；ACT-004 test只观察Domain call/count/proposal与Application/Repository relation，不复制state switch。
- Journal、Provider、Tool、Effect、Resource body spy每case exact 0。

### 7.3 Direct validation argv

全部cwd固定`/Users/yijunwang/code/prologue`，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-service.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-state.test.ts","packages/sdk/test/item-04/operation-ref.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/atomic-store.contract.test.ts","packages/sdk/test/item-02/journal-lease.contract.test.ts","packages/sdk/test/item-02/clock-validation.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/domain/operation-ref.ts","packages/sdk/src/session/domain/operation.ts","packages/sdk/src/session/domain/attempt.ts","packages/sdk/src/session/domain/transitions.ts","packages/sdk/src/session/application/operation-service.ts","packages/sdk/src/session/ports/operation-repository.ts","packages/sdk/test/item-04/operation-service.test.ts"]
```

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const s=fs.readFileSync('packages/sdk/src/session/application/operation-service.ts','utf8');const r=fs.readFileSync('packages/sdk/src/session/ports/operation-repository.ts','utf8');for(const q of ['JournalStorePort','journalStore','Date.now','Math.random','fetch(','node:fs','node:path','Record<string, unknown>',': any',' as any','as unknown as'])if(s.includes(q)||r.includes(q))throw new Error(q);for(const q of ['AtomicStorePort','LeaseStorePort','atomicStore','commitAtomic','.acquire('])if(s.includes(q))throw new Error('service:'+q);if(!s.includes('guard.commit('))throw new Error('service:missing OperationMutationGuard.commit');for(const q of ['Provider','ToolExecutor','EffectPipeline','OperationState =','AttemptState ='])if(r.includes(q))throw new Error('repository:'+q);"]
```

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/operation-service-v1.json','utf8'));if(JSON.stringify(Object.keys(x))!==JSON.stringify(['schemaVersion','contractVersion','aggregate','cases']))throw new Error('root keys');if(x.schemaVersion!==1||x.contractVersion!=='1.0.0-rc.10'||!Array.isArray(x.cases)||x.cases.length!==24)throw new Error('root/count');const ids=x.cases.map(v=>v.id);if(new Set(ids).size!==24||JSON.stringify(ids)!==JSON.stringify([...ids].sort()))throw new Error('case ids');for(const v of x.cases)if(JSON.stringify(Object.keys(v))!==JSON.stringify(['id','category','initial','command','schedule','expected']))throw new Error(v.id);"]
```

```json
["git","diff","--check","--","packages/sdk/src/session/application/operation-service.ts","packages/sdk/src/session/ports/operation-repository.ts","packages/sdk/test/fixtures/item-04/operation-service-v1.json","packages/sdk/test/item-04/operation-service.test.ts"]
```

### 7.4 Definition of Done

- [x] execution diff恰好第6.1节四文件，WO-003、ITEM-02、public/package/docs byte-identical。
- [x] source types/methods、preimage、codec、aggregate/fact/Clock/revision relation符合第3～5节。
- [x] 每个applied command恰好一次Domain + 最多一次single aggregate Atomic commit；replay/no-change/query零commit，无第二record/index/ledger。
- [x] same-key response-loss/restart replay、changed conflict、per-ID FIFO、cross-runtime lease/CAS、different-ID并行、old fence late write均通过。
- [x] `markDispatched` applied-only handoff、unknown/reconcile、terminal immutable、public retry-as-new、generic/body/path/secret排除通过。
- [x] exact 24 fixture + 8 in-test cases与8/8 relation mutants通过，expected为literal/independent oracle，无skip/todo/only。
- [x] 第7.3节七组argv全部exit 0，scoped diff无越界。

## 8. 失败与恢复

- input/factory/descriptor失败在任何Port前停止；stored corruption在Clock/Domain/commit前停止；不用latest resolve/cast/default修复。
- open guard或Clock/Domain后、commit前崩溃只留可expiry lease，不留partial record/fact。
- commit response未知时不换key、不发external effect；caller显式same-key replay并以embedded fact为唯一证据。
- commit已知成功后不rollback；release失败不改变result，旧holder后续late commit必须由Atomic fence拒绝。
- dispatched/receiving无known terminal fact一律unknown/reconcile，不把cancel request、timeout、transport close或response loss猜成failed/cancelled。
- 若实现发现single aggregate无法在1 MiB内容纳accepted bound、需要第二commit/record/index、需要consumer raw fence或需改WO-003 state/error，立即停止并返回ITEM-04 design owner，不打补丁绕过。

## 9. 开工顺序

1. 重读本WO与current accepted WO-003 exact exports，确认第6.1节四文件是唯一write scope。
2. 先实现`operation-repository.ts`的stored codec/envelope relation、owner-bound get/list、internal mutation guard与single fenced commit。
3. 实现`operation-service.ts`的closed inputs、command preimage/fact replay、per-ID FIFO、Clock与accepted Domain 1:1编排。
4. 按第7.1节写手写literal fixture与focused test；使用accepted kernels，不复制Domain state table。
5. 运行第7.3节七组direct gates，核对exact four-file diff与DoD。
6. 如需改Contract/Behavior/Domain/Host/Store/Public或增加任何文件，停止并交回Sol design owner，不扩scope。

### 9.1 Terra minimal handoff

只领取`operation-service.ts`、`operation-repository.ts`、`operation-service-v1.json`、`operation-service.test.ts`。Repository将WO-003 aggregate编码为唯一`operation.aggregate`，lease/fence封在mutation guard；service对每个new command只做一次Clock + 一次pure Domain + 最多一次commit，same-key仅扫描同aggregate fact replay。`prepareAttempt`与`markDispatched`分开，禁止第二record/index/ledger、双commit、caller raw fence、Journal/generic result body。跑exact 24 fixture + 8 descriptor cases + 8/8 relation mutants、WO-003回归、ITEM-02 Atomic/Lease/Clock回归、strict tsc、static/fixture/scoped diff七门。
