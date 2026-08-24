# WO-ITEM-09-002 Board authoritative application

> 本页是 `ACT-ITEM-09-002` 的唯一技术需求书。不得创建 `002-N`、第二 codec、第二 journal/outbox、projected marker 或第二 Board 事实源。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-09` / `ACT-ITEM-09-002` / `CTR-ITEM-09-041` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | Board authoritative application：sole codec + CAS + Goal consumers；focused 38/38；isolated tsc 0；ARCHITECTURE_VALID；round-1 Blocker 已关；all-max waiting 实测 `1112400`；fresh main-session gates green |
| 优先级 / Milestone | `P0` / `M4` |
| 迁移分类 | `适配复用`：复用 Prologue accepted Domain、AtomicStore、Run-root read、Clock 与 canonical event seam；Adeptify 仅借鉴 persist-before-publish/retry 补发，vendor copy 和运行时依赖=`0` |

## 0. 复杂度必要性审查

**当前必须：** 一个 `task-board-entry-v1` codec 严格区分 legacy Goal 行与 authoritative Board 行；一个 owner-bound application 通过单行 CAS 保存 Board/Node/Goal、last mutation 和完整 retained event intent；CAS 后同步幂等 append 获得 opaque cursor，新 mutation 前先 drain；仅 create 的可信 Run seed可在原行 lazy adoption。accepted 最大 add-nodes preimage 实测为 `596864` bytes / `4618` canonical nodes，parent canonical limits必须先完整编码该合法 Domain 输出，再由 aggregate/event/**combined wire** caps决定本次 mutation能否落盘；合法 Domain input也可能稳定得到 `BOARD_LIMIT_EXCEEDED`，且必须在 Clock/CAS/append 前拒绝。

**可以延后：** public facade/API Report、真实 ITEM-04 registry/journal composition、Plan/Mode/Goal verification、running-node cancellation effect。后继 `ACT-ITEM-09-008` 才拥有真实 composition/public 验证，不得用本 WO 的 fake Port 宣称已绑定 production。

**应当删除：** 011-F 独立 CAS/codec、Goal sibling row、decoder silent upgrade、第二 pending/outbox/projected marker、`taskboard/application` 对 `agent/application/**` 或 `session/application/**` 的 deep import，以及 TaskBoard 对 ITEM-04 private cursor/filter/digest codec 的复制或解码。

结论：单 codec + 单 snapshot CAS + 两个注入 Port 是当前闭环的最小完整结构；再拆片或加 publication 状态只会形成第二事实源。

## 1. 功能与目标

交付内部 `createTaskBoardApplicationV1(deps)`：create、七类 Board mutation、prepared Goal mutation/query、get、listNodes、subscribe。重启后 Board/Node/Goal 仍只有一份权威状态；并发只有一个 CAS winner；CAS 或 append response loss 可用 retained intent 恢复原 cursor；无可信 Run seed 的 legacy 行不被猜测迁移。

## 2. 必要背景与系统边界

直接前置 001-D、002-A～M、011-C～G、ITEM-08-012 与 ITEM-04-005-A 已 accepted。ACT-002 只消费注入、owner-bound 且结构等价的 `RunRootReadPort`，不导入 ITEM-08 application/codec；TaskBoard 只编译和校验 Board business payload/intent，并消费本地 structural trusted `BoardEventPort`。foreign adapter 独占 ITEM-04 cursor/filter/digest/record 完整性校验，返回已验证 opaque receipt/event；本 WO 不复制 foreign codec。非目标：public barrel、真实 Host/ITEM-04 adapter、Plan/Mode、外部 cancellation、跨 owner/latest 查询。不得改 foreign Item 或代码。

## 3. 架构位置与调用链

```text
future App adapter / public facade
→ TaskBoard application → accepted validators / reducer
  → injected RunRootReadPort（仅 absent/adoption create）
  → task-board-entry-v1 codec → ITEM-02 AtomicStore CAS
  → retained Board fact + local BoardEventIntentV1
  → injected BoardEventPort → future composition → ITEM-04
→ receipt / snapshot / page / event
```

factory 捕获并冻结 `{schemaVersion:1,runtimeOwner,store,clock,runRoots,boardEvents}`。command 不得带 owner、Clock、acceptedAt、identity、Store 或 Port。

### 3.1 完整 internal application surface

以下是 `board-service.ts` 唯一 surface；`CreateBoardCommand/BoardCommand/ListBoardNodesInput/BoardSubscriptionInput/TaskBoardSnapshot/NodePage/BoardEvent/BoardMutationReceipt` 逐字段取 ITEM Contract §1，`PreparedGoalMutationInputV1` 与 Goal query value取 §4.5。runtime 仍对这些 typed input 做 descriptor-safe closed decode，不信任 TypeScript caller。

```ts
type TaskBoardResultV1<T> =
  | Readonly<{status:"ok";value:T}>
  | Readonly<{status:"error";code:TaskBoardErrorCodeV1;
      currentRevision?:number;ref?:ExactRef<"task-board"|"task-node">}>;

interface TaskBoardApplicationDependenciesV1 {
  readonly schemaVersion: 1;
  readonly runtimeOwner: OwnerScope;
  readonly store: AtomicStorePort;
  readonly clock: ClockPort;
  readonly runRoots: RunRootReadPort;
  readonly boardEvents: BoardEventPort;
}
interface PreparedGoalMutationInputV1 {readonly schemaVersion:1;
  readonly command:"set"|"update"|"clear";readonly idempotencyKey:string;
  readonly expectedRevision:number;readonly persistIntent:BoardGoalPersistIntentV1}
interface GetTaskBoardInputV1 {readonly boardRef:ExactRef<"task-board">}
interface GetBoardGoalInputV1 {readonly boardRef:ExactRef<"task-board">}
interface BoardEventV1 {readonly schemaVersion:1;readonly eventId:string;
  readonly eventCursor:string;readonly occurredAtMs:number;
  readonly kind:"board-state"|"node-state";readonly boardRef:ExactRef<"task-board">;
  readonly nodeRef?:ExactRef<"task-node">;readonly revision:number}
interface BoardEventSubscriptionV1
  extends AsyncIterableIterator<TaskBoardResultV1<BoardEventV1>> {
  next():Promise<IteratorResult<TaskBoardResultV1<BoardEventV1>,undefined>>;
  return():Promise<IteratorResult<TaskBoardResultV1<BoardEventV1>,undefined>>;
  [Symbol.asyncIterator]():BoardEventSubscriptionV1;
}

interface TaskBoardApplicationV1 {
  create(input:CreateBoardCommand):Promise<TaskBoardResultV1<BoardMutationReceipt>>;
  mutate(input:BoardCommand):Promise<TaskBoardResultV1<BoardMutationReceipt>>;
  mutateGoal(input:PreparedGoalMutationInputV1):Promise<TaskBoardResultV1<BoardMutationReceipt>>;
  getGoal(input:GetBoardGoalInputV1):Promise<TaskBoardResultV1<GetBoardGoalValueV1>>;
  get(input:GetTaskBoardInputV1):Promise<TaskBoardResultV1<TaskBoardSnapshot>>;
  listNodes(input:ListBoardNodesInput):Promise<TaskBoardResultV1<NodePage>>;
  subscribe(input:BoardSubscriptionInput):TaskBoardResultV1<BoardEventSubscriptionV1>;
}
function createTaskBoardApplicationV1(input:unknown):
  TaskBoardResultV1<TaskBoardApplicationV1>;
```

`OwnerScope` 取 `kernel/identity.js`，`AtomicStorePort` / `ClockPort` 取 `kernel/store.js`；不得发明 `RuntimeOwner` / `AtomicStore` / `Clock` 本地 alias。factory input malformed（含 Port method/accessor/prototype/extra）同步返回 frozen `HOST_RESPONSE_INVALID`，Port调用 `0`；factory和所有 method不得 throw/reject raw error。所有 status result、value、snapshot/page/receipt/event、nested refs/arrays/error context与 application object递归 frozen，并与 caller/Port mutable input脱钩。

`subscribe` 只同步完成 closed input、真实 `AbortSignal` brand与 already-aborted 校验；成功即返回 frozen **lazy** iterator，Store/read/drain/Port-open调用均为 `0`。第一次 `next()` 才执行 exact Board read → retained async drain → Port open；任一 read/drain/open 已知或 unknown 错误只产出一个 frozen error item，随后永久 `{done:true,value:undefined}`。iterator每个合法 event产出 frozen `ok`；Port terminal error同样只产一个 frozen error item。`return()` 幂等终止且不产 error。除标准 iterator `next/return/[Symbol.asyncIterator]` 外无公开键，consumer不需 catch raw error。Signal是唯一有意保留的 live input identity，详见 §4.6；不得 freeze/copy/read其 `reason`。

## 4. 技术逻辑

### 4.1 单 codec 与 strict wire

`TASK_BOARD_ENTRY_STORE_CODEC`：`codecId="task-board-entry-v1"`、`codecVersion=1`。它是本 Item 唯一 codec，decoded value 为以下互斥 union；所有对象/数组均 closed own enumerable plain-data，拒 accessor/inherited/symbol/extra、稀疏数组、非法 UTF-8/ref/digest/Clock。legacy encoder 保持 accepted 011-F `JSON.stringify` 无空白与历史字段顺序；new encoder按下列声明顺序递归输出无空白 JSON。decoder 只分类和校验，不补 tag、不升级、不改 revision；每个分支都必须 `decode(bytes)→encode(value)` exact bytes。

```ts
type Digest = `sha256:${string}`; // exact 64 lowercase hex

interface LegacyGoalEnvelopeV1 { // 无 recordType
  schemaVersion: 1;
  boardRef: ExactRef<"task-board">;
  persistIntent: BoardGoalPersistIntentV1;
  lastCommand: {
    idempotencyKey: string;
    command: "set" | "update" | "clear";
    inputFingerprint: Digest;
  };
}

interface BoardSnapshotEnvelopeV1 {
  schemaVersion: 1;
  recordType: "board-snapshot";
  snapshot: StoredBoardSnapshotV1;
  lastMutation: BoardMutationFactV1;
}

interface StoredDependencyV1 {
  fromNodeId: string; // exact StoredTaskNodeV1.ref.id
  toNodeId: string;   // exact StoredTaskNodeV1.ref.id
}

interface StoredBoardSnapshotV1 {
  schemaVersion: 1;
  ref: ExactRef<"task-board">;
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  state: BoardState;
  failurePolicy: DependencyFailurePolicy;
  titleSummary?: string;
  nodes: readonly StoredTaskNodeV1[];
  dependencies: readonly StoredDependencyV1[];
  currentPlanRef?: ExactRef<"plan-snapshot">;
  goal?: GoalSpec;
  revision: number;
}

interface StoredTaskNodeV1 {
  ref: ExactRef<"task-node">;
  clientNodeKey: string;
  kind: TaskNodeDraft["kind"];
  titleSummary: string;
  inputResourceRefs: readonly ExactRef<"result-resource">[];
  optional: boolean;
  assigneeRef?: ExactRef<"character">;
  state: NodeState;
  attemptRef?: ExactRef<"attempt">;
  resultRefs: readonly ExactRef<"result-resource">[];
  errorRef?: ExactRef<"error-record">;
  reasonCode?: string;
  revision: number;
}

interface BoardMutationFactV1 {
  schemaVersion: 1;
  idempotencyKey: string;
  mutationKind: "create" | BoardCommand["kind"] | "set-goal" | "update-goal" | "clear-goal";
  mutationId: Digest;
  mutationFingerprint: Digest;
  acceptedAt: ClockReading;
  boardRef: ExactRef<"task-board">;
  changedNodeRefs: readonly ExactRef<"task-node">[];
  receiptRef: ExactRef<"board-mutation-receipt">;
  eventIntent: BoardEventIntentV1;
}
```

new branch禁止 legacy 三顶层键；legacy branch禁止 `recordType/snapshot/lastMutation`。new snapshot 不包含 verification projection；ACT-012 后续拥有该投影。`eventIntent` 只允许本页 TaskBoard-owned `BoardEventIntentV1`；`CanonicalEventIntentV1` 不进入 Store wire。以上 interface 的属性声明顺序以及其递归子对象声明顺序是 codec 唯一 JSON 键序，encoder不得按字典序、runtime插入序或 foreign ITEM-04 shape重排；future adapter才把 local intent编译为 foreign canonical intent。

严格关系：`snapshot.ref.revision===snapshot.revision===lastMutation.boardRef.revision` 且三者 kind/id相同；fact的 changed refs必须存在于 snapshot；node `ref.revision===revision`；nodes按 `ref.id` 严格升序且 `clientNodeKey↔ref.id` 是一一映射；dependencies按 `(fromNodeId,toNodeId)` 严格升序、无重复/自环且两端存在。全部数组顺序只有这些规则：stored/public `nodes/nodeRefs/changedNodeRefs/dependencyRefs` 按 ref id升序，stored dependencies按二元组升序；prepared command中的 nodes/dependencies/inputResourceRefs/resultRefs/Goal constraints保持 accepted validator输出顺序；page items按node id；states按 `created,waiting-dependencies,ready,running,waiting-children,waiting-user,blocked,succeeded,failed,cancelled` 顺序去重。不得依赖 Set/map遍历顺序或另行重排。状态字段不变量：

| state | required optional fields | forbidden / exact clearing |
|---|---|---|
| `created/waiting-dependencies/ready/blocked` | 无 | `attemptRef/errorRef/reasonCode` absent；`resultRefs=[]` |
| `running/waiting-children/waiting-user` | `attemptRef` | `errorRef/reasonCode` absent；`resultRefs=[]` |
| `succeeded` | `attemptRef` | `errorRef/reasonCode` absent；`resultRefs` 为 complete 输入，可为空 |
| `failed` direct | `attemptRef,errorRef` | `reasonCode` absent；`resultRefs=[]` |
| `failed` propagated | `reasonCode="upstream-failed"`，已有 attempt可保留 | `errorRef` absent；`resultRefs=[]` |
| `cancelled` direct | bounded command `reasonCode` | `attemptRef/errorRef` absent；`resultRefs=[]` |
| `cancelled` propagated | `reasonCode="upstream-cancelled"` | `attemptRef/errorRef` absent；`resultRefs=[]` |

legacy exact关系逐字段冻结：顶层 `boardRef===persistIntent.boardRef`（kind/id/revision均相等）；`persistIntent.schemaVersion=1/kind="task-board-entry"/codecId="task-board-entry-v1"/command===lastCommand.command/inputFingerprint===lastCommand.inputFingerprint`；set/update 必有合法 goal，clear 必无 goal；重新运行 011-E 的 canonical formula必须得到同 fingerprint。legacy 逻辑 board revision可与 `StoredEnvelope.ref.revision` 不同；后者只作物理 CAS。合法 legacy 行面对旧 reader仍 exact read；旧 writer面对 new branch必须 fail closed、write=0。

### 4.2 Canonical bytes、identity 与 Clock

parent唯一 canonical limits常量 `TASK_BOARD_CANONICAL_LIMITS_V1` exact为 `{maxDepth:16,maxNodes:8192,maxObjectProperties:32,maxArrayItems:128,maxStringUtf8Bytes:16384,maxCanonicalBytes:1048576}`。定义 `C(value)=encodeCanonicalJsonValueV1({schemaVersion:1,value,limits:TASK_BOARD_CANONICAL_LIMITS_V1})`；`FRAME(bytes)=U32BE(bytes.length)||bytes`；`D(tag,value)=sha256Digest(UTF8(tag)||FRAME(C(value)))`。accepted `max-legal-add-nodes` fixture必须固定 `C(preparedCommand).byteLength===596864`、canonical node count=`4618`且 encoder `status="valid"`，证明 `8192/1048576` canonical ceiling覆盖真实 accepted worst case；这只证明命令能进入 combined cap评估，**不**承诺该命令形成的 after envelope一定可落盘。caller/prepared structurally合法但触及任一 parent canonical/aggregate/publish/combined wire cap时统一 `BOARD_LIMIT_EXCEEDED`；stored row超限=`BOARD_SNAPSHOT_CORRUPT`，Port visible value超限=`EVENT_INVALID`；不得 hash fallback。011-E accepted legacy Goal fingerprint继续使用其已验收独立 limits，parent只消费其 frozen persistIntent/digest，不拿 011-E limits编码 Board command。

统一容量边界：authoritative Board任何 revision的 `nodes.length<=32`、`dependencies.length<=64`；`changedNodeRefs.length<=32`；new envelope **combined public wire cap** `TASK_BOARD_ENTRY_STORE_CODEC.encode(value).byteLength<=1048576`；Board payload descriptor `maxEncodedBytes=16384`。payload最大 32 refs时 canonical nodes=`137<=512`、任一 array length `32<=256`，因此可落入 ITEM-04 accepted publish limits。all-max构造取 32 个 `succeeded` node（每个 input/result ref数组、assignee/attempt、key/title均取 accepted 上限）、64 条 dependency、完整 max Goal/Board title/currentPlan、max fact/Clock/changed refs；Goal存在令 Board state固定 `waiting`，receipt与stream ref revision按关系固定 `1`。该 envelope包含 JSON escape expansion，codec实测 `1112400` bytes，属于 Domain-shape合法但 wire超限，必须 `BOARD_LIMIT_EXCEEDED`；不得再宣称所有 accepted maxima组合都成功。create/adoption及每次新 mutation都在 real Clock 前完成 aggregate、parent `C(...)`、payload descriptor与 worst-clock envelope probe：probe用两时间 `9007199254740991` 和 256-byte合法 fingerprint，故实际 `ClockReading` 编码不可能更长。任一 cap失败=`BOARD_LIMIT_EXCEEDED`，Clock/CAS/本 mutation append=`0`；已有 retained intent仍须先按已存合法值 drain。decoder也强制 new envelope encoded cap，不能让 AtomicStore与event接受集合漂移。

- Board id：`D("prologue.taskboard.board-id.v1\0",{schemaVersion:1,ownerNamespaceDigest,runRef,idempotencyKey})`，id=`board_`+64hex，revision `1`。
- Node ref id：`D("prologue.taskboard.node-id.v1\0",{schemaVersion:1,ownerNamespaceDigest,boardId,clientNodeKey})`，id=`node_`+64hex，首次 revision `1`。该 69 字符 ref **不得**传给 reducer。
- mutation id：`D("prologue.taskboard.mutation-id.v1\0",{schemaVersion:1,ownerNamespaceDigest,boardId,idempotencyKey})`。
- mutation fingerprint：`D("prologue.taskboard.mutation-fingerprint.v1\0",{schemaVersion:1,ownerNamespaceDigest,boardId,mutationKind,preparedCommand})`；不含 Clock/output。普通 prepared command数组保持 validator输出顺序；Goal prepared preimage exact为 `{schemaVersion:1,command,boardRef,expectedRevision,idempotencyKey,persistIntent}`，其中 `persistIntent` 是 011-E 唯一 validator 输出。
- receipt id=`bmr_`+mutationId hex、revision `1`；event id=`evt_board_`+mutationId hex。
- node page cursor payload的 nodes/states 采用本 WO §7 的明确顺序。

所有二进制文本编码 UTF-8。base64url 为 RFC 4648 URL alphabet、无 padding；decoder拒 `=`、非法字符及 decode→re-encode 不同。

caller不能传时间或随机 ID。仅将尝试一次新 CAS 的 mutation，在所有 validation/get/replay/drain/revision/transition/reducer/**capacity preflight**通过后调用 `clock.now()` 一次。`ClockReading` exact closed `{wallTimeMs,monotonicMs,clockFingerprint}`：两时间为 `0..Number.MAX_SAFE_INTEGER` integer、非 `-0`；fingerprint UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`。VirtualClock 实值是 `virtual-clock:<seedHex>:<epoch>`，不是 Digest。malformed/unknown throw=`HOST_RESPONSE_INVALID`；Port抛出的合法 `HOST_RESPONSE_INVALID|CLOCK_UNSAFE`保留原码；相对上一 committed `acceptedAt` fingerprint改变或时间倒退=`CLOCK_UNSAFE`。replay/invalid/stale/migration-required/未 drain/limit-exceeded不读 Clock。`eventIntent.occurredAtMs=acceptedAt.wallTimeMs`。

### 4.3 调用顺序、迁移与 AtomicStore

#### 4.3.1 create

顺序固定：`prepareBoardCreateV1 → derive boardId → store.get → branch/replay/drain → (仅 absent/legacy) runRoots.get → transition → capacity preflight → Clock → build/validate snapshot-fact-intent → commit → append/validate trusted receipt`。authoritative row的 replay、changed-input conflict和 retained drain **不得**读取 Run source；只有 absent create或 legacy adoption才调用：

```ts
interface RunRootReadPort {
  get(input: Readonly<{schemaVersion:1;runRef:ExactRef<"agent-run">}>): Promise<
    | {status:"ok";value:{schemaVersion:1;runRef:ExactRef<"agent-run">;sessionRef:ExactRef<"session">;operationRef:ExactRef<"operation">;state:"prepared"|"running"|"waiting-input"|"paused"|"completed"|"failed"|"cancelled"|"reconciliation-required"}}
    | {status:"error";code:"AGENT_INPUT_INVALID"|"RUN_NOT_FOUND"|"STORAGE_CORRUPT"|"STORAGE_UNAVAILABLE"}
  >;
}
```

absent row用 physical expected revision `0`，新 snapshot逻辑 revision `1`；此分支的 well-formed Run source四个 error原样返回；malformed resolved value/status/ref/state/extra/accessor=`HOST_RESPONSE_INVALID`，任何 throw/rejection（即使携带 code-looking字段）=`STORAGE_UNAVAILABLE`。legacy仅此 deterministic create路径可 adoption：物理 row id、legacy两处 board id、computed board id相等；legacy内部关系通过；`StoredEnvelope.ref={kind:"task-board-entry",id:computedBoardId,revision:physicalRevision}`、`ownerDigest===deriveOwnerNamespaceDigest(runtimeOwner)`、`codecVersion===1`、`valueDigest===sha256Digest(codec.encode(value))`；Run source exact回传 command.runRef 与可信 sessionRef。legacy分支任何 non-ok/malformed/throw/mismatch Run结果都映射 `BOARD_MIGRATION_REQUIRED`、write=0，不把猜测值写入。adoption snapshot exact以 create command/run seed写 `runRef/sessionRef/failurePolicy/titleSummary?`，nodes/dependencies为空、state=`created`；legacy set/update复制 goal，clear保持 absent；`lastMutation`是 create fact。以 physicalRevision作 expected CAS，删除 legacy wire并写 new branch；snapshot/ref revision独立从 `1` 开始，不保存永久 adoption metadata。CreateBoardCommand 无 boardRef，禁止 scan/list/猜 identity；Goal-only `boardRef` 无 runRef时不得 adoption。

Goal get是唯一 legacy兼容例外：合法 legacy exact row按 §6 返回原 `persistIntent`、write=0；普通 get/list/mutate/subscribe及 Goal write遇 legacy均 `BOARD_MIGRATION_REQUIRED`、Clock/commit/event=0。

adoption race或任何 commit异常/畸形 receipt均只 exact reread一次：同 mutation fact则 replay/drain；不同 winner=`BOARD_REVISION_CONFLICT`；仍 legacy、missing/corrupt或无法证明=`RECONCILIATION_REQUIRED`。

#### 4.3.2 mutation、reducer mapping 与 revision

顺序固定：accepted validator（Goal只走 §6 的 011-E consumer）→ exact get/strict decode → same-key replay/conflict → drain retained intent → terminal gate → expected Board/Node revision → transition/direct edit → reducer compile/writeback → aggregate/canonical/payload/wire capacity preflight → Clock → build/validate snapshot-fact-intent → one CAS → append/validate trusted receipt。same-input replay先 append原 retained intent再返回，因此即使该 fact令 Board终态也不被 terminal gate挡住；terminal gate只拒绝不同 mutation。

terminal Board `succeeded|failed|cancelled` 拒绝**所有新** Board/Goal mutation并返回 `NODE_TRANSITION_INVALID`；query仍可读。same key + exact mutation id/fingerprint/kind replay时 reducer/Clock/CAS=0，只 append retained intent；same key任一关系不同=`IDEMPOTENCY_CONFLICT`。V1只保留当前 `lastMutation`，一旦后继 mutation成功，旧 key/ref retry不再重放而按 stale规则返回 `BOARD_REVISION_CONFLICT`。合法新 mutation要求 `command.boardRef.revision===expectedRevision===snapshot.revision`；node命令还要求 `nodeRef.revision===expectedNodeRevision===storedNode.revision`。任一 stale=`BOARD_REVISION_CONFLICT`；missing/foreign node=`BOARD_NOT_FOUND`。

reducer-local id严格使用 `clientNodeKey`（accepted max 64），先建立 `keyByRefId` 与 `refIdByKey` 两张等基数反向 map；dependency `{fromNodeId,toNodeId}` 必须各自 exact映射为 reducer `{from:clientKey,to:clientKey}`，输出 id再反向写回 ref。stored map坏=`BOARD_SNAPSHOT_CORRUPT`；新 batch key/ref/edge不能一一映射=`DEPENDENCY_INVALID`。fixture必须证明 69 字符 `node_` ref + 合法短 client key 能正向 reducer。

direct edit和 compile/writeback完整表：

| mutation | reducer前 direct state/graph | reducer后 writeback |
|---|---|---|
| add-nodes | 新 node `revision=1`；有 incoming=`waiting-dependencies`，无 incoming=`ready` | 全图reduce；新增与其他状态变化node均 changed |
| replace-dependencies | 替换目标全部 incoming；所有 not-started node先按 incoming `0→ready`、`>0→waiting-dependencies` | reducer policy重算；目标即使最终state相同也因dependency投影 changed；被移除全部边而isolated的node保持 `ready` |
| start-node | 仅 `ready→running`，写 attemptRef | reducer后按状态表清字段 |
| complete-node | 仅 `running→succeeded`，写 resultRefs | reducer传播；Goal存在且 raw Board=`succeeded` 时精确改 Board=`waiting` |
| fail-node | 仅 `running→failed`，写 errorRef | reducer reason `upstream-failed` 写 fixed reason、清 error；direct fail保留 error |
| cancel-node | 仅 not-started→cancelled，保存 bounded原 reason | event payload不投影原 reason；reducer reason只写 fixed machine字面 |
| cancel-board | 若任一 in-progress则 `NODE_TRANSITION_INVALID`；否则所有未终态→cancelled并保存 command reason | reduce得到 cancelled/failed；不做外部 cancel effect |
| set/update/clear Goal | node无 direct edit；set/update存 011-E goal，clear删 goal | 全图reduce；Goal存在且 raw succeeded强制 `waiting`，不得写 succeeded/verification |

任一 changed node本次 revision只 `+1`：direct + reducer再次改同 node仍只 +1；未变 node不增。reducer输出 reason按状态表写；本次 changed且输出无 reason时必须清旧 propagated reason/error，不得残留；未变 terminal node保留合法字段。Board每成功 mutation revision只 `+1`；create是 `1`。`changedNodeRefs` 是存储记录、状态或 dependency投影发生变化的 after refs，按 id升序。accepted command-local `nodes<=32/dependencies<=64` 不是 aggregate证明：add-nodes后总 nodes/dependencies、replace后总 dependencies必须再次验 `32/64`；恰好 `32/64` 合法，`33/65` 为 `BOARD_LIMIT_EXCEEDED`。

AtomicStore commit core exact：

```ts
const core = {owner:runtimeOwner,kind:"task-board-entry",id:boardId,
  expectedRevision:physicalRevision,value:afterEnvelope,
  codec:TASK_BOARD_ENTRY_STORE_CODEC}; // no lease
store.commit({...core,idempotencyKey:mutationId,
  inputFingerprint:computeAtomicCommitFingerprint(core)});
```

`idempotencyKey=mutationId`，因此 owner-global Store identity中同 caller key作用于不同 Board会得到不同 mutationId，二者都可成功；不得把 caller key直接交 Store。receipt必须 exact满足 ref kind/id、`previousRevision=expectedRevision`、`revision=expectedRevision+1`、inputFingerprint、no leaseFence、`valueDigest=sha256(codec.encode(afterEnvelope))`；否则走 reread reconciliation。

每个非null row在分支前都验证 StoredEnvelope ref kind/id、ownerDigest、codecVersion与重算 valueDigest；wrapper关系或 decoded wire坏=`BOARD_SNAPSHOT_CORRUPT`、Clock/write=0。physical row revision始终只供 Store CAS，逻辑 snapshot/ref revision独立按每次成功 mutation +1。Store get/list已知 `STORAGE_CORRUPT|STORAGE_UNAVAILABLE` 原码；其他 throw安全归一 `STORAGE_UNAVAILABLE`。commit任何 throw/畸形 receipt先 reread：同 fact replay；不同 winner冲突；旧 physical revision明确未变时 `REVISION_CONFLICT→BOARD_REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`原码、`STORAGE_CORRUPT|STORAGE_UNAVAILABLE`原码、未知 safe/throw→`STORAGE_UNAVAILABLE`；reread不能证明则 `RECONCILIATION_REQUIRED`。不透 raw cause/bytes/path。

### 4.4 retained event、Port 与 receipt

唯一 payload descriptor export：`TASK_BOARD_MUTATION_EVENT_PAYLOAD_DESCRIPTOR_V1: BoardMutationPayloadDescriptorV1={kind:"taskboard.board_mutation",schemaVersion:1,maxEncodedBytes:16384,validate}`；`validate(input)` 只接受 closed safe payload `{schemaVersion:1,kind:"taskboard.board_mutation",boardRef,mutationKind,changedNodeRefs}`，返回 frozen `{ok:true,value}`，否则 `{ok:false,code:"EVENT_INVALID"|"BOARD_LIMIT_EXCEEDED"}`。cancel reasonCode是 bounded arbitrary text，保存在 snapshot/fingerprint但**绝不**进入 event；V1 payload没有 `safeReasonCode`。

retained intent exact：`source={kind:"board-mutation-fact",ref:afterBoardRef,mutationId,mutationFingerprint}`；`eventId="evt_board_"+mutation hex`；`streamRef={kind:"event-stream",id:sessionRef.id,revision:1}`；`occurredAtMs=acceptedAt.wallTimeMs`；`kind="taskboard.board_mutation"`、`payloadSchemaVersion=1`；operationRef/attemptRef absent；payload与 fact/snapshot逐字段一致。

`board-events.ts` 是 TaskBoard-owned local structural trusted seam，不是 ITEM-04 codec镜像；不得出现 foreign cursor body、sequence、prevDigest、record digest、filterDigest或journalGeneration字段/decoder。future foreign adapter负责把 local intent/descriptor适配到 ITEM-04，完整校验 cursor/filter/digest/sequence并只在成功后返回以下 opaque visible shape：

```ts
type BoardEventCursorOpaqueV1 = string; // UTF-8 1..4096，无 NUL/unpaired；TaskBoard不解码
type BoardEventAppendErrorCodeV1 =
  | "EVENT_INVALID" | "IDEMPOTENCY_CONFLICT" | "EVENT_SEQUENCE_CONFLICT"
  | "RECONCILIATION_REQUIRED" | "STORAGE_CORRUPT" | "STORAGE_UNAVAILABLE"
  | "LEASE_HELD" | "LEASE_LOST";
type BoardEventSubscriptionErrorCodeV1 =
  | "SUBSCRIPTION_INVALID"
  | "SUBSCRIPTION_LIMIT_EXCEEDED" | "SUBSCRIPTION_CONCURRENT_NEXT"
  | "CURSOR_INVALID" | "EVENT_GAP" | "SUBSCRIPTION_UNAVAILABLE"
  | "SUBSCRIPTION_OVERFLOW" | "SUBSCRIPTION_CANCELLED";
interface BoardMutationPayloadDescriptorV1 {readonly kind:"taskboard.board_mutation";
  readonly schemaVersion:1;readonly maxEncodedBytes:16384;validate(input:unknown):
    Readonly<{ok:true;value:BoardMutationPayloadV1}>|
    Readonly<{ok:false;code:"EVENT_INVALID"|"BOARD_LIMIT_EXCEEDED"}>}
interface BoardMutationPayloadV1 {readonly schemaVersion:1;
  readonly kind:"taskboard.board_mutation";readonly boardRef:ExactRef<"task-board">;
  readonly mutationKind:"create"|BoardCommand["kind"]|"set-goal"|"update-goal"|"clear-goal";
  readonly changedNodeRefs:readonly ExactRef<"task-node">[]}
interface BoardEventIntentV1 {readonly schemaVersion:1;readonly eventId:string;
  readonly streamRef:ExactRef<"event-stream">;readonly occurredAtMs:number;
  readonly kind:"taskboard.board_mutation";readonly payloadSchemaVersion:1;
  readonly safePayload:BoardMutationPayloadV1;
  readonly source:Readonly<{kind:"board-mutation-fact";ref:ExactRef<"task-board">;
    mutationId:Digest;mutationFingerprint:Digest}>}
interface VerifiedBoardEventAppendReceiptV1 {readonly schemaVersion:1;
  readonly streamRef:ExactRef<"event-stream">;readonly eventId:string;
  readonly eventCursor:BoardEventCursorOpaqueV1}
interface VerifiedBoardMutationEventV1 {readonly schemaVersion:1;
  readonly streamRef:ExactRef<"event-stream">;readonly eventId:string;
  readonly eventCursor:BoardEventCursorOpaqueV1;readonly occurredAtMs:number;
  readonly payload:BoardMutationPayloadV1}
type BoardEventPortResultV1<T,E extends string> = Readonly<{status:"ok";value:T}>|
  Readonly<{status:"error";code:E}>;
interface VerifiedBoardEventSubscriptionV1
  extends AsyncIterableIterator<BoardEventPortResultV1<VerifiedBoardMutationEventV1,
    BoardEventSubscriptionErrorCodeV1>> {}
interface BoardEventPort {
  append(input:Readonly<{schemaVersion:1;intent:BoardEventIntentV1}>):
    Promise<BoardEventPortResultV1<VerifiedBoardEventAppendReceiptV1,
      BoardEventAppendErrorCodeV1>>;
  subscribe(input:Readonly<{schemaVersion:1;streamRef:ExactRef<"event-stream">;
    afterCursor?:BoardEventCursorOpaqueV1;bufferSize:number;signal?:AbortSignal}>):
    BoardEventPortResultV1<VerifiedBoardEventSubscriptionV1,
      BoardEventSubscriptionErrorCodeV1>;
}
```

CAS前 application跑 local descriptor、137-node/16KiB cap和 fact business relation；失败=`EVENT_INVALID|BOARD_LIMIT_EXCEEDED`、Clock/CAS/本 mutation append=0。append success只验证 receipt为 closed frozen copy、`streamRef/eventId` exact等于 intent、opaque `eventCursor`满足本地 bounded string；不得解 cursor或重算 foreign digest。最终 Board receipt exact为 `{ref:lastMutation.receiptRef,boardRef:lastMutation.boardRef,boardRevision:lastMutation.boardRef.revision,changedNodeRefs:lastMutation.changedNodeRefs,eventCursor:appendReceipt.eventCursor}`。foreign adapter对 ITEM-04完整性保证是 Port前置，不是 TaskBoard重复校验。CAS后 append失败、unknown throw或 visible shape/business relation坏：Board不回滚，稳定 `RECONCILIATION_REQUIRED`，不得猜 cursor。same retry先 append retained intent恢复同 opaque cursor；任意新 mutation前也必须 drain，不能越过。

append Port closed errors同上；Board CAS已成功后的任一 append error/unknown throw统一包装 `RECONCILIATION_REQUIRED`。subscription open同步返回 status union；已知 subscription八码原样，unknown归 `SUBSCRIPTION_UNAVAILABLE`。iterator terminal行为取 §3.1，全部不得透 raw error。真实 ITEM-04 adapter/composition不在本 WO allowlist，scripted Port只证明 seam，不证明 production canonical binding。

### 4.5 Goal validator owner与 consumer

011-C/D/E是唯一 Goal validation/fingerprint owner。`persistBoardGoalWriteV1` 每次只调用 `prepareBoardGoalPersistIntentV1` 一次；Board service接收 prepared intent后不再调用 011 validator，只校验其 closed relation并使用 §3 authoritative fingerprint。exact surface：

```ts
interface PreparedGoalMutationPort {
  mutateGoal(input: Readonly<{schemaVersion:1;command:"set"|"update"|"clear";
    idempotencyKey:string;expectedRevision:number;persistIntent:BoardGoalPersistIntentV1}>):
    Promise<TaskBoardResultV1<BoardMutationReceipt>>;
}
function persistBoardGoalWriteV1(input: Readonly<{application:PreparedGoalMutationPort;
  command:"set"|"update"|"clear";envelope:unknown}>):
  Promise<TaskBoardResultV1<BoardMutationReceipt>>;

type GetBoardGoalValueV1 =
  | Readonly<{goal:GoalSpec;boardRef:ExactRef<"task-board">;storeRevision:number}>
  | Readonly<{persistIntent:BoardGoalPersistIntentV1;boardRef:ExactRef<"task-board">;storeRevision:number}>;
interface BoardGoalQueryPort {getGoal(input:Readonly<{boardRef:ExactRef<"task-board">}>):
  Promise<TaskBoardResultV1<GetBoardGoalValueV1>>}
function getBoardGoalWriteV1(input: Readonly<{application:BoardGoalQueryPort;
  boardRef:ExactRef<"task-board">}>): ReturnType<BoardGoalQueryPort["getGoal"]>;
```

F root只有 `application/command/envelope`；E error原样、application调用0；prepared relation要求 `persistIntent.command/boardRef` 与 command/envelope逐字段相等，`boardRef.revision===expectedRevision`。G root只有 `application/boardRef`，禁止 Store/owner/codec。authoritative Goal absent=`GOAL_NOT_SET`；成功返回 logical boardRef和 `storeRevision=StoredEnvelope.ref.revision`。合法 legacy exact-ref（请求 ref精确等于 legacy两处逻辑 boardRef；不要求等于 physical revision）返回 accepted 原 `{persistIntent,boardRef,storeRevision:physicalRevision}`、write=0；legacy missing/stale仍 `BOARD_NOT_FOUND`。普通 Board get/list/mutate legacy仍 `BOARD_MIGRATION_REQUIRED`。

### 4.6 query 与 subscription

#### 4.6.1 get / getGoal / listNodes closed mapping

`get` 根必须是 exact closed `{boardRef}`；形错/extra/accessor/非法 ref=`BOARD_NOT_FOUND`、Store=0。`getGoal` 根同形但输入非法沿 accepted Goal consumer映射 `GOAL_INVALID`、Store=0。两者合法输入只读 exact logical board ref，不提供 latest：null/foreign/stale=`BOARD_NOT_FOUND`；new wrapper/codec/valueDigest/ref关系坏=`BOARD_SNAPSHOT_CORRUPT`；Store accepted `STORAGE_CORRUPT|STORAGE_UNAVAILABLE` 原码，其他 throw/rejection=`STORAGE_UNAVAILABLE`。`get` 遇合法 legacy=`BOARD_MIGRATION_REQUIRED`；`getGoal` 遇合法 exact legacy按 §4.5 返回原 persistIntent，authoritative snapshot无 goal=`GOAL_NOT_SET`。resolved Store row不是 null或合法 `StoredEnvelope`也按 `BOARD_SNAPSHOT_CORRUPT`，不得 cast/throw raw。

`listNodes` 先 descriptor-safe读取 closed `{boardRef,states?,afterCursor?,limit}`；root形错/extra/accessor时 `LIMIT_INVALID`、Store=0。`states` **缺省时规范化为 frozen `[]`**；随后恰调用一次 accepted `validateBoardListLimitV1({states: normalizedStates,boardRef,limit})`，传入对象必须 exact三键，`afterCursor`绝不喂给 validator，也不得改成分别调用 002-K/L/001-B。validator error原样 `LIMIT_INVALID`。之后才校验 optional cursor；非 bounded/canonical、owner/query/ref不符、anchor不存在或 snapshot revision变化=`CURSOR_INVALID`。合法无 cursor但 Board stale=`BOARD_NOT_FOUND`；legacy=`BOARD_MIGRATION_REQUIRED`；row/Store错误与 `get` 同闭集。items按 node id升序，`dependencyRefs`只投影该 node的 incoming prerequisites并按 ref id升序。cursor=`bnp1.<base64url(C(payload))>.<digest hex>`，payload exact `{schemaVersion:1,ownerNamespaceDigest,boardRef,states,limit,snapshotRevision,lastNodeRef}`；states按 NodeState closed enum顺序去重；digest=`D("prologue.taskboard.node-page-cursor.v1\0",payload)`去 `sha256:`。

#### 4.6.2 lazy subscription 与 AbortSignal

`subscribe` 根先 descriptor-safe读取 closed `boardRef/afterCursor?/bufferSize/signal?`，`afterCursor`只作 bounded opaque string（不 base64/decode/re-encode），`bufferSize` integer `1..256` 非 `-0`。optional `signal` 的根属性必须是 own enumerable **data descriptor**；实现固定捕获 module-local `AbortSignal.prototype.aborted` getter与 `EventTarget.prototype.addEventListener/removeEventListener` intrinsic，用 `Reflect.apply(abortedGetter, candidate, [])`作真实 platform brand校验，绝不读 candidate 的 getter/method/`reason`，也不使用可伪造 `instanceof`/`Symbol.toStringTag`。intrinsic缺失、brand call throw或任一 input形错同步返回 `SUBSCRIPTION_INVALID`；brand合法但已 aborted同步返回 `SUBSCRIPTION_CANCELLED`。两者 Store/drain/Port均0。

合法创建只捕获 signal的 exact object identity和上述 intrinsic method identity到 iterator closure；signal是 live cancellation capability，**不 copy、不 freeze**，传给 Port时仍是同一 identity。iterator object/method/result仍递归 frozen。`subscribe` 返回前 Store/drain/Port-open均0；第一次 `next()` 才按以下顺序执行：

```text
exact Store read authoritative Board
→ retained intent async drain
→ streamRef={kind:"event-stream",id:stored sessionRef.id,revision:1}
→ boardEvents.subscribe({schemaVersion:1,streamRef,afterCursor?,bufferSize,signal?})
→ captured inner next
```

第一次 `next()` 在 read前用 captured getter检查 abort，attach once listener后再次检查以关闭检查/监听竞态。Board read错误按 §4.6.1 的 `BOARD_NOT_FOUND|BOARD_MIGRATION_REQUIRED|BOARD_SNAPSHOT_CORRUPT|STORAGE_CORRUPT|STORAGE_UNAVAILABLE`；retained drain任一 known append failure/malformed/unknown为 `RECONCILIATION_REQUIRED`；Port open well-formed八码原样，malformed/throw/unknown=`SUBSCRIPTION_UNAVAILABLE`。这些错误都由该 `next()` 产出恰一个 frozen error item，之后永久 done；不是同步 `subscribe` error。

open成功后 foreign adapter已经完成 ITEM-04 cursor/filter/digest/sequence与 `taskboard.board_mutation/1` descriptor校验；TaskBoard只 descriptor-safe copy visible shape，并验证 record streamRef等于请求、payload board id等于目标、payload refs/mutationKind/revision business relation。visible shape或目标 payload坏=`EVENT_INVALID`，stream/business gap=`EVENT_GAP`；不得读取 foreign record digest或 cursor body。node command→`BoardEvent.kind="node-state"`；其余 v1 mutation→`"board-state"`；单一 changed node才有 nodeRef；revision=payload boardRef revision；`safeReasonCode`始终 absent。inner well-formed error八码原样；inner malformed/throw/reject=`SUBSCRIPTION_UNAVAILABLE`。任一 terminal error只投递一次。

所有 awaited Store/drain/inner-next都与 closure-owned terminal signal race，迟到结果不得再产 item；Store或drain期间abort/return只保留已开始调用的计数，忽略其迟到settlement并且不进入下一步。Port open是同步status-union调用：调用前检查terminal/abort，返回后立即再检查；若Port在调用栈内触发abort/return而同时返回成功inner，必须对inner恰调用一次`return()`且不产event。terminal线性化规则：

1. 同时最多一个 unresolved `next()`；第二个 `next()` 先原子终止，第二个得到唯一 `SUBSCRIPTION_CONCURRENT_NEXT` error item，原 pending `next()` 得 done，之后全 done。
2. `return()` 若先发生，立即使 pending/future `next()` 与自身都得到 done、无 error；若发生在首次`next()`前则Store/drain/Port均0，若发生在Store/drain期间则不再开始后续步骤，若已 open则inner `return()` 恰一次。重复 return只 done。
3. live signal abort若先发生：无 pending next时保存唯一 `SUBSCRIPTION_CANCELLED` 待下一 next投递；有 pending next时由该 next投递；Store期间abort不开始drain/open，drain期间abort不开始open，open调用栈内或已 open的abort使inner return恰一次。迟到Store/drain/inner-next结果丢弃。abort reason不读取/返回。
4. terminal cause以同步观察并写入 closure state的第一个为准；之后的 abort/return/concurrent-next/dependency settlement不得替换首因或产生第二 error。listener在 terminal/open cleanup时最多移除一次；cleanup throw不得替换结果。

## 5. Contract

### CTR-ITEM-09-041

- **Surface：** internal `board-service.ts#createTaskBoardApplicationV1`；sole codec `board-codec.ts`；structural Ports `run-root-read.ts/board-events.ts`；无 public export。
- **输入 / 输出：** closed factory deps与本 WO frozen commands → status-union receipt/snapshot/page或 ordered subscription；011-F/G exact prepared mutation/query consumer；wire、Port与调用顺序只取 §4。
- **稳定错误：** 下列 `TaskBoardErrorCodeV1`，不得增加 catch-all string；fresh/frozen安全 context仅 code/currentRevision?/safe ref。

```ts
type TaskBoardErrorCodeV1 =
  | "FAILURE_POLICY_INVALID" | "DEPENDENCY_INVALID" | "BOARD_CYCLE" | "LIMIT_INVALID"
  | "GOAL_INVALID" | "GOAL_CONSTRAINT_INVALID" | "GOAL_BUDGET_INVALID" | "GOAL_NOT_SET"
  | "BOARD_LIMIT_EXCEEDED"
  | "BOARD_NOT_FOUND" | "BOARD_REVISION_CONFLICT" | "NODE_TRANSITION_INVALID"
  | "IDEMPOTENCY_CONFLICT" | "BOARD_SNAPSHOT_CORRUPT" | "BOARD_MIGRATION_REQUIRED"
  | "AGENT_INPUT_INVALID" | "RUN_NOT_FOUND" | "CURSOR_INVALID" | "EVENT_INVALID"
  | "EVENT_GAP" | "EVENT_SEQUENCE_CONFLICT" | "RECONCILIATION_REQUIRED"
  | "HOST_RESPONSE_INVALID" | "CLOCK_UNSAFE" | "STORAGE_CORRUPT" | "STORAGE_UNAVAILABLE"
  | "LEASE_HELD" | "LEASE_LOST" | "SUBSCRIPTION_INVALID" | "SUBSCRIPTION_LIMIT_EXCEEDED"
  | "SUBSCRIPTION_CONCURRENT_NEXT" | "SUBSCRIPTION_UNAVAILABLE" | "SUBSCRIPTION_OVERFLOW"
  | "SUBSCRIPTION_CANCELLED";
```
- **Mock / 消费方：** FX-040 scripted Store/Clock/Run/Event Ports；011-F/G consumer；后继 public/composition。Mock不证明真实 journal/Host。
- **版本：** application/codec/snapshot/fact/node-page-cursor/payload/local event seam `1`；wire/tags/preimage/limits/owner/Clock次数/CAS-drain顺序/migration/revision/error family变化为 breaking。ITEM-04 event cursor保持 opaque foreign value，不由 TaskBoard version。

## 6. 行为与边界

实现文件 exact allowlist：

```text
packages/sdk/src/taskboard/ports/run-root-read.ts
packages/sdk/src/taskboard/ports/board-events.ts
packages/sdk/src/taskboard/application/board-codec.ts
packages/sdk/src/taskboard/application/board-service.ts
packages/sdk/src/taskboard/application/persist-goal.ts
packages/sdk/src/taskboard/application/get-goal.ts
packages/sdk/test/fixtures/item-09/board-service.v1.json
packages/sdk/test/item-09/p0/board-service.test.ts
packages/sdk/test/item-09/p0/persist-goal.test.ts
packages/sdk/test/item-09/p0/get-goal.test.ts
```

Deny：package/barrel/API report、foreign Item source/test/docs、session/agent application import、Store/journal duplicate、artifact/checksum、runtime dependency、stage/commit。正文只走 refs；error/event/cursor不泄漏 owner原文、cancel reason、Goal outcome/title、secret、path/body。

## 7. 验收

FX-040至少覆盖：create/七 mutation/Goal set-update-clear-get；69-char node ref↔短 client key正向；new node readiness与dependency removal isolated ready；reason写回/clear、direct+reducer revision只+1、terminal全部 mutation gate、Goal raw succeeded→waiting；same owner+same caller key+不同 Board均成功；same-key replay/changed-input；CAS双 winner/response loss；kill-after-CAS-before-append、append response loss、restart drain-before-next；strict new/legacy roundtrip、old writer拒 new、legacy exact Goal read、exact-id adoption/physical revision错位、无 run seed migration-required；absent create Run malformed=`HOST_RESPONSE_INVALID`、throw=`STORAGE_UNAVAILABLE`，legacy同输入仍 migration-required；get/getGoal/listNodes各自 malformed/null/stale/legacy/corrupt/Store-known/Store-unknown闭集；states absent精确补 `[]` 后只调用002-M exact三键一次；buffer 0/257；event kind/payload/opaque receipt business relation；reason不泄漏；gap/overflow/cancel；factory/method递归 freeze；subscription创建Store/open=0、first-next read→drain→open、单 terminal error/幂等 return、concurrent next、所有 AbortSignal fence与迟到 cleanup。

容量 fixture不可省略：accepted 最大 add-nodes literal固定 `596864` canonical bytes / `4618` nodes且 `C(...)` 成功进入 combined cap评估；若与既有 snapshot组合后 wire超限则必须 `BOARD_LIMIT_EXCEEDED`，不得把它误映 canonical invalid或承诺 mutation成功。aggregate `31+1=32` nodes、`63+1=64` dependencies成功，`32+1=33` / `64+1=65` 在 Clock/CAS/本 mutation append前返回 `BOARD_LIMIT_EXCEEDED`；max legal payload（32 changed refs）同时证明 `137<=512` nodes、array `32<=256`、encoded `<=16384`。fixture用 accepted bounded字段构造 codec encoded exact `1048575/1048576/1048577` 三个 combined envelope：below/at cap成功，above cap在 Clock前稳定拒绝；另按本节构造固定 all-max Domain-shape-valid envelope exact `1112400` bytes并拒绝，删除“所有 accepted maxima成功”的旧断言。fixture使用最小 generator构造边界，不复制第二 encoder；codec test直接断言 exact bytes。application/Port源码 guard：stored fact不得含 `CanonicalEventIntentV1`；不得出现 ITEM-04 cursor decoder、`filterDigest`、`lastEventDigest`、`journalGeneration`或 foreign record digest校验。

实现门（repo root；仅实现 allowlist）：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-09/p0/board-service.test.ts packages/sdk/test/item-09/p0/persist-goal.test.ts packages/sdk/test/item-09/p0/get-goal.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/taskboard/ports/run-root-read.ts packages/sdk/src/taskboard/ports/board-events.ts packages/sdk/src/taskboard/application/board-codec.ts packages/sdk/src/taskboard/application/board-service.ts packages/sdk/src/taskboard/application/persist-goal.ts packages/sdk/src/taskboard/application/get-goal.ts packages/sdk/test/item-09/p0/board-service.test.ts packages/sdk/test/item-09/p0/persist-goal.test.ts packages/sdk/test/item-09/p0/get-goal.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/taskboard/ports/run-root-read.ts packages/sdk/src/taskboard/ports/board-events.ts packages/sdk/src/taskboard/application/board-codec.ts packages/sdk/src/taskboard/application/board-service.ts packages/sdk/src/taskboard/application/persist-goal.ts packages/sdk/src/taskboard/application/get-goal.ts packages/sdk/test/fixtures/item-09/board-service.v1.json packages/sdk/test/item-09/p0/board-service.test.ts packages/sdk/test/item-09/p0/persist-goal.test.ts packages/sdk/test/item-09/p0/get-goal.test.ts
git diff -- packages/sdk/src/taskboard/ports/run-root-read.ts packages/sdk/src/taskboard/ports/board-events.ts packages/sdk/src/taskboard/application/board-codec.ts packages/sdk/src/taskboard/application/board-service.ts packages/sdk/src/taskboard/application/persist-goal.ts packages/sdk/src/taskboard/application/get-goal.ts packages/sdk/test/fixtures/item-09/board-service.v1.json packages/sdk/test/item-09/p0/board-service.test.ts packages/sdk/test/item-09/p0/persist-goal.test.ts packages/sdk/test/item-09/p0/get-goal.test.ts
```

`node scripts/check-docs.mjs` 当前有全仓 foreign 历史失败，不是产品 writer 的可达 exit-0 DoD；主 Session同步 ITEM 状态时只诊断本次是否新增 ITEM-09 docs error并区分既有失败。

## 8. 失败与恢复

- validation/source/legacy/cursor失败都在新 Clock/CAS/event前；唯一例外是恢复已 committed fact的幂等 append。
- CAS成功后不回滚；append失败或 receipt关系未知统一 `RECONCILIATION_REQUIRED`，same retry/下一 mutation先 drain。
- commit异常只 reread一次并按 §4.3 exact分类；不能证明 outcome时不重放 mutation。
- rollback只移除本 WO实现 allowlist diff；不得把 authoritative row降级为 legacy wire。真实 composition/public 未交付，不能作为本 WO回滚对象。

## 9. 开工顺序

1. strict union codec + legacy/new exact-byte与旧 writer fail-closed。
2. identity/Clock/reducer mapping/state writeback + Store commit/recovery。
3. retained event/Port、Goal consumer、query/subscription纵向闭环。
4. 跑 §7 focused/typecheck/architecture/scoped diff并做 fresh review；不运行不可达的全仓 docs exit-0承诺。

Definition of Done：strict union codec exact bytes且 retained fact只含 local `BoardEventIntentV1`；单 snapshot/CAS owner；create authoritative replay不读 Run；可信 adoption与 legacy Goal read兼容；状态/revision表全覆盖；Store identity/receipt和 local event visible business relation验证；parent canonical limits完整编码 accepted worst-case，aggregate/event/combined-wire cap在Clock前统一 fail closed，Domain maxima不冒充 wire success；每个新 mutation Clock=1/CAS=1，replay=0/0；CAS后必须 append成功才有 receipt，失败可 retained drain；完整 frozen status-union application、lazy subscription/Signal terminal语义及 get/getGoal/listNodes closed mapping；closed errors；focused/typecheck/architecture/scoped diff通过；TaskBoard不解 foreign cursor/filter/digest，public/production composition仍明确未交付。状态只由主 Session验收后更新。
