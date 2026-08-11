# ITEM-17 Subagent 与编排 Contract

Contract version：1。公开入口为 runtime.agent.spawnSubagent、listSubagents、cancelSubagent；P1 Worker/Branch/Synthesis 通过同一子路径扩展。

## CTR-ITEM-17-001 Spawn 输入

    interface SpawnSubagentInput {
      parentSessionRef: ExactRef<"session">;
      parentOperationRef: ExactRef<"operation">;
      assignmentRef: ExactRef<"task-assignment">;
      characterRef?: ExactRef<"character">;
      modelResolution?: ExactModelSelection;
      toolAllowlist?: readonly ExactRef<"tool">[];
      skillRefs?: readonly ExactRef<"skill">[];
      permissionProfile?: PermissionProfileRef;
      refinement?: "off" | "on";
      budget: SubagentBudget;
      idempotencyKey: string;
    }

所有覆盖与父 frozen resolution、Host capability、Task assignment 求交；任何字段只能收紧或显式替换在父允许集合内的 exact ref。P0 `maxConcurrentAgentsPerSession=8`，spawn depth 固定为 1；child 不能再 spawn child。超过 depth/fanout/concurrency 在创建 Session/Operation 前稳定拒绝。

## CTR-ITEM-17-002 Spawn 输出

返回 SubagentHandle 和 SubagentSnapshot，包含 child session/operation/task refs、parent link、frozen resolution fingerprint、budget reservation、状态和 event cursor。不得返回可变 Character/Tool implementation。

## CTR-ITEM-17-003 状态

SubagentRun 状态为 queued、claimed、running、waiting_input、paused、completed、failed、cancelled、reconciliation_required。P0 可由当前 Runtime 串行执行 queued Run；P1 Worker 使用 claim/lease。

## CTR-ITEM-17-004 权限与上下文

child effective capability 必须满足 `childEffective ⊆ parentFrozen ∩ requested ∩ Host ∩ Policy`；允许等于该交集，不要求为了形式上的“真子集”虚构删权。root、network、Tool、Skill、MCP、sandbox、approval 与 budget 分别求交并冻结。child 使用独立 ContextPack、event stream 与预算，不能读取父原始 transcript，除非父显式传入安全 source refs。

## CTR-ITEM-17-005 Parent result

    interface SubagentResultEnvelope {
      schemaVersion: 1;
      childRef: ExactRef<"subagent-run">;
      assignmentRef: ExactRef<"task-assignment">;
      outcome: "completed" | "failed" | "cancelled" | "reconciliation_required";
      summary?: string;
      structuredResultRef?: ExactRef<"result-resource">;
      evidenceRefs: readonly ExactRef<"evidence">[];
      resourceRefs: readonly ExactRef<"result-resource">[];
      usage: UsageSummary;
    }

summary 有严格大小与 redaction 上限；父不接收 raw messages/reasoning/tool output。

## CTR-ITEM-17-006 Worker/Branch/Synthesis

P1 claim 使用 expected state、lease expiry、worker identity 和 idempotencyKey。lease 丢失后只有被 classifier 判为 resumable 且无 unknown Effect 的 Run 可 reclaim。Branch 创建独立 Session lineage；Synthesis 按 TaskBoard 拓扑和 child logical order 消费 result envelopes。

## CTR-ITEM-17-007 错误

| code | category | retryable | recovery |
|---|---|---|---|
| SUBAGENT_ASSIGNMENT_INVALID | validation | false | none |
| SUBAGENT_CAPABILITY_ESCALATION | policy | false | none |
| SUBAGENT_BUDGET_INVALID | validation | false | none |
| SUBAGENT_NOT_FOUND | validation | false | none |
| SUBAGENT_STATE_CONFLICT | conflict | true | resume |
| SUBAGENT_CANCELLED | unavailable | false | none |
| WORKER_LEASE_CONFLICT | conflict | true | retry |
| WORKER_LEASE_LOST | conflict | true | resume |
| SUBAGENT_OUTCOME_UNKNOWN | reconciliation | false | reconcile |

## CTR-ITEM-17-008 Mock

MockSubagentRuntime 使用生产状态机、policy intersection、budget 和 result envelope；模型/Tool/Worker 由可控 fixture 注入。Mock 不模拟为真实 OS isolation。

## CTR-ITEM-17-009 Consumer

Parent Agent 或 App 创建 assignment 后 spawn，订阅 child 安全事件，并消费 result envelope。Consumer 不能读 child raw context、续租 worker 或直接修改 child 状态。

## CTR-ITEM-17-010 Versioning

Subagent snapshot、parent envelope、permission intersection、worker lease 与 synthesis ordering 均版本化。放宽 child 可见上下文/权限、改变 cancel propagation 或 reclaim 条件属于 breaking/security change。

## CTR-ITEM-17-011 Intervention（P1）

`interventions.prepare/commit` 输入为 exact target child/run、anchor source event/turn/node ref、typed action=`pause | cancel | replace_instruction | narrow_capability | inject_source_ref`、expectedRevision、idempotencyKey 与有界 payload/resource refs。prepare 返回 diff/permission impact 与 InterventionIntent；commit 复验 anchor/current revision/policy，返回 immutable receipt。不得扩大 child permission、重写历史事件、注入 secret/裸路径或把 unknown Effect 标为 cancelled。稳定错误包括 `INTERVENTION_ANCHOR_STALE`、`INTERVENTION_ACTION_DENIED`、`INTERVENTION_TARGET_TERMINAL`。

## CTR-ITEM-17-012 Branch / Side Session（P1）

`branches.create/promote/archive` 输入为 parent Session/Run/turn exact refs、fork anchor、selected safe source refs、permission/budget narrowing、expectedRevision 与 idempotencyKey。创建独立 Session/Operation/Context lineage 与 BranchReceipt；默认不复制 parent transcript、pending approval、credential、root grant 或 unknown Effect。promote 只提交 selected result/resource/evidence refs 到父上下文，不能合并两套 Session journal 或覆盖父状态。

## CTR-ITEM-17-013 Synthesis（P1）

`synthesis.run` 输入为 exact TaskBoard snapshot、ordered assignment refs、每个 child terminal/absent envelope、policy=`require_all | allow_partial | fail_fast`、output Contract ref、budget、idempotencyKey。输出 typed SynthesisResult、consumed/missing/failed child refs、logical order、evidence/usage 与 terminal receipt。缺失、失败、取消、reconciliation child 的处理完全由冻结 policy 决定；不得按 wall-clock 完成顺序、静默省略失败 child 或读取 child raw transcript。

## CTR-ITEM-17-014 External Agent delegation consumer（P2）

ITEM-17 只消费 ITEM-26 `ExternalAgentConnectorPort`，不重定义 connector、transport、session、grant 或 remote receipt。`externalDelegation.prepare/dispatch/status/cancel/collect` 输入 exact parent Run/Task assignment、connector/agent descriptor、frozen parent capability ceiling、requested narrowed grant、budget/deadline/idempotencyKey；输出仍投影为本 Item 的 `SubagentSnapshot`、`SubagentResultEnvelope` 与 parent gap/evidence refs，另保留 ITEM-26 exact external attempt/attestation/receipt refs。

effective capability 必须满足 `externalGranted ⊆ childRequested ⊆ parentFrozen ∩ Host ∩ Policy`；每项 files/command/network/credential capability 单独 grant，不能携带 credential plaintext、裸路径、完整 parent/child transcript、pending approval 或内部 repository handle。未装配 ITEM-26 时返回 `EXTERNAL_AGENT_CAPABILITY_UNAVAILABLE` 且 connector invoke=0；dispatch 结果 unknown 时 child/assignment 进入 `reconciliation-required`，不可由 worker reclaim 或自动 invoke。此 P2 Contract 不进入 V1 public export、P0/P1 completion gate。

## CTR-ITEM-17-015 Wait composition

```ts
interface WaitInput {
  targets: readonly ExactRef<"session">[]; // 1..8, unique
  afterCursors: Readonly<Record<string, string | undefined>>;
  timeoutMs: number; // 0 = immediate snapshot
  signal?: AbortSignal;
}
interface WaitTargetSnapshot {
  sessionRef: ExactRef<"session">;
  cursor?: string;
  state: "running" | "waiting" | "terminal" | "unavailable";
  safeItems: readonly UntrustedOrchestrationItem[];
}
interface OrchestrationWaitFacade {
  waitAny(input: WaitInput): Promise<{ snapshots: readonly WaitTargetSnapshot[]; timedOut: boolean }>;
  waitAll(input: WaitInput): Promise<{ snapshots: readonly WaitTargetSnapshot[]; timedOut: boolean }>;
}
```

`waitAny` 只消费 ITEM-04 canonical cursor/event facts，不持久化新 cursor。`waitAll` 必须是对 `waitAny` 的有界重复组合，不建第二 waiter/repository。返回内容统一标记 untrusted；terminal 只表示状态结束，不代表结果正确。

## CTR-ITEM-17-016 Detached / full refinement orchestration（P1）

P1 refinement 在一个已提交 candidate/evidence 之上创建独立、可审计的 reviewer child/Branch，再由冻结 strategy 决定 `accept | repair_same_run | append_board_tasks | blocked`。它不改写 ITEM-08 同 Run verification、已 terminal Run 或 post-terminal Hook 事实。Subagent 需要终止前评审时只能消费 ITEM-15 `SubagentFinalize` blocking hook；无 hook/module/strategy 时稳定 unavailable，不静默跳过并声称 full refinement 完成。

## CTR-ITEM-17-017 Session orchestration and fork inheritance

```ts
type ContextInheritance = "none" | "all" | "anchored";
interface SessionForkCommand {
  sourceSessionRef: ExactRef<"session">;
  anchorEventRef?: ExactRef<"event">;
  contextInheritance: ContextInheritance;
  idempotencyKey: string;
}
interface SessionOrchestrationFacade {
  list(input: SessionOrchestrationQuery): Promise<SessionOrchestrationPage>;
  create(input: SessionCreateCommand): Promise<SessionOrchestrationReceipt>;
  fork(input: SessionForkCommand): Promise<SessionOrchestrationReceipt>;
  archive(input: SessionArchiveCommand): Promise<SessionOrchestrationReceipt>;
}
```

P0 `session-fork` 只支持 `contextInheritance="none"`；`all/anchored` 与 safe-ref 继承是 P1。Fork 只复制冻结 anchor 之前的 committed history、被授权的 safe refs 与 execution-profile ceiling。Running Turn、unresolved Pending、one-shot grant、secret/credential、root capability、unknown Effect 和 executable attachment 永不继承。`all` 表示全部已提交且仍获授权的历史，不是安全能力全量复制；`anchored` 缺 anchor 或 cursor gap 时整体 fail closed。该 facade 只编排 ITEM-04 Session service；ITEM-14 只拥有系统 Tool adapter。跨执行位置 handoff 是 ITEM-26 P2 语义，不得与 Fork 或 ITEM-29 responsibility delivery 混合。

## 完整 public / port signatures

```ts
interface SubagentFacade {
  spawn(input: SpawnSubagentInput & { abortSignal?: AbortSignal }):
    Promise<SubagentHandle>;
  get(ref: ExactRef<"subagent-run">): Promise<SubagentSnapshot>;
  list(input: {
    parentSessionRef: ExactRef<"session">;
    states?: readonly SubagentRunState[];
    cursor?: string;
    limit: number;
  }): Promise<{ items: readonly SubagentSnapshot[]; nextCursor?: string }>;
  cancel(input: {
    childRef: ExactRef<"subagent-run">;
    expectedRevision: number;
    idempotencyKey: string;
    reasonCode: string;
  }): Promise<SubagentControlReceipt>;
  getResult(ref: ExactRef<"subagent-run">): Promise<SubagentResultEnvelope>;
}

interface WorkerFacade {
  claim(input: {
    childRef: ExactRef<"subagent-run">;
    expectedRevision: number;
    workerRef: ExactRef<"worker">;
    leaseMs: number;
    idempotencyKey: string;
  }): Promise<WorkerLeaseReceipt>;
  renew(input: WorkerRenewCommand): Promise<WorkerLeaseReceipt>;
  release(input: WorkerReleaseCommand): Promise<WorkerLeaseReceipt>;
}

interface InterventionFacade {
  prepare(input: InterventionPrepareCommand): Promise<InterventionIntent>;
  commit(input: {
    intentRef: ExactRef<"intervention-intent">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<InterventionReceipt>;
}

interface BranchFacade {
  create(input: BranchCreateCommand): Promise<BranchReceipt>;
  promote(input: BranchPromoteCommand): Promise<BranchReceipt>;
  archive(input: BranchArchiveCommand): Promise<BranchReceipt>;
}

interface SynthesisFacade {
  run(input: {
    boardRef: ExactRef<"task-board">;
    boardRevision: number;
    assignmentRefs: readonly ExactRef<"task-assignment">[];
    childResultRefs: readonly ExactRef<"subagent-result">[];
    policy: "require_all" | "allow_partial" | "fail_fast";
    outputContractRef: ExactRef<"app-contract">;
    budget: SynthesisBudget;
    idempotencyKey: string;
    abortSignal?: AbortSignal;
  }): Promise<SynthesisResult>;
}

interface SubagentRepositoryPort {
  create(input: PreparedSubagent): Promise<SubagentSnapshot>;
  compareAndSet(input: SubagentMutation): Promise<SubagentSnapshot>;
  get(ref: ExactRef<"subagent-run">): Promise<SubagentSnapshot | undefined>;
  list(input: SubagentQuery): Promise<SubagentPage>;
  commitResult(input: SubagentResultCommit): Promise<SubagentResultEnvelope>;
}

interface WorkerQueuePort {
  claim(input: WorkerClaim): Promise<WorkerLeaseReceipt>;
  renew(input: WorkerRenew): Promise<WorkerLeaseReceipt>;
  release(input: WorkerRelease): Promise<WorkerLeaseReceipt>;
}
```

### Item-owned DTO 闭包

```ts
type SubagentRunState =
  | "queued" | "claimed" | "running" | "waiting_input" | "paused"
  | "completed" | "failed" | "cancelled" | "reconciliation_required";

interface SubagentBudget {
  maxTurns: number;
  maxModelTokens: number;
  maxToolCalls: number;
  maxDurationMs: number;
}
interface SynthesisBudget { maxModelTokens: number; maxDurationMs: number; }

interface ParentLink {
  parentSessionRef: ExactRef<"session">;
  parentOperationRef: ExactRef<"operation">;
  assignmentRef: ExactRef<"task-assignment">;
}
interface SubagentSnapshot {
  schemaVersion: 1;
  ref: ExactRef<"subagent-run">;
  revision: number;
  state: SubagentRunState;
  childSessionRef: ExactRef<"session">;
  childOperationRef: ExactRef<"operation">;
  parentLink: ParentLink;
  frozenResolutionFingerprint: string;
  effectiveCapabilityFingerprint: string;
  budget: SubagentBudget;
  reservedUsage: UsageSummary;
  eventCursor?: string;
  pendingRef?: ExactRef<"pending">;
}
interface SubagentHandle {
  childRef: ExactRef<"subagent-run">;
  childSessionRef: ExactRef<"session">;
  assignmentRef: ExactRef<"task-assignment">;
  state: SubagentRunState;
  replayed: boolean;
}
interface SubagentControlReceipt {
  childRef: ExactRef<"subagent-run">;
  previousState: SubagentRunState;
  state: SubagentRunState;
  revision: number;
  propagatedChildRefs: readonly ExactRef<"subagent-run">[];
  gapChildRefs: readonly ExactRef<"subagent-run">[];
  replayed: boolean;
}

interface WorkerLeaseReceipt {
  leaseRef: ExactRef<"worker-lease">;
  childRef: ExactRef<"subagent-run">;
  workerRef: ExactRef<"worker">;
  fence: number;
  expiresAt: string;
  state: "active" | "released" | "lost";
  replayed: boolean;
}
interface WorkerRenewCommand {
  leaseRef: ExactRef<"worker-lease">;
  fence: number;
  leaseMs: number;
  idempotencyKey: string;
}
interface WorkerReleaseCommand {
  leaseRef: ExactRef<"worker-lease">;
  fence: number;
  terminalChildRevision?: number;
  idempotencyKey: string;
}

type InterventionAction =
  | { kind: "pause" }
  | { kind: "cancel"; reasonCode: string }
  | { kind: "replace_instruction"; contentRef: ExactRef<"result-resource"> }
  | { kind: "narrow_capability"; permissionProfileRef: PermissionProfileRef }
  | { kind: "inject_source_ref"; sourceRef: SafeOrchestrationSourceRef };
type SafeOrchestrationSourceRef =
  | ExactRef<"event"> | ExactRef<"turn"> | ExactRef<"result-resource">
  | ExactRef<"evidence"> | ExactRef<"artifact"> | ExactRef<"memory">
  | ExactRef<"context-fragment">;
interface InterventionPrepareCommand {
  childRef: ExactRef<"subagent-run">;
  anchorEventRef: ExactRef<"event">;
  expectedRevision: number;
  action: InterventionAction;
  idempotencyKey: string;
}
interface InterventionIntent {
  ref: ExactRef<"intervention-intent">;
  childRef: ExactRef<"subagent-run">;
  expectedRevision: number;
  anchorEventRef: ExactRef<"event">;
  actionFingerprint: string;
  permissionImpact: "none" | "narrowing";
  expiresAt: string;
}
interface InterventionReceipt {
  ref: ExactRef<"intervention-receipt">;
  intentRef: ExactRef<"intervention-intent">;
  childRef: ExactRef<"subagent-run">;
  revision: number;
  state: SubagentRunState;
  replayed: boolean;
}

interface BranchCreateCommand {
  parentSessionRef: ExactRef<"session">;
  parentRunRef?: ExactRef<"agent-run">;
  anchorEventRef: ExactRef<"event">;
  selectedSourceRefs: readonly SafeOrchestrationSourceRef[];
  permissionProfileRef?: PermissionProfileRef;
  budget: SubagentBudget;
  expectedParentRevision: number;
  idempotencyKey: string;
}
interface BranchPromoteCommand {
  branchRef: ExactRef<"branch">;
  expectedBranchRevision: number;
  expectedParentRevision: number;
  selectedResultRefs: readonly ExactRef<"result-resource">[];
  selectedEvidenceRefs: readonly ExactRef<"evidence">[];
  idempotencyKey: string;
}
interface BranchArchiveCommand {
  branchRef: ExactRef<"branch">;
  expectedRevision: number;
  idempotencyKey: string;
}
interface BranchReceipt {
  ref: ExactRef<"branch-receipt">;
  branchRef: ExactRef<"branch">;
  branchSessionRef: ExactRef<"session">;
  parentSessionRef: ExactRef<"session">;
  revision: number;
  state: "active" | "promoted" | "archived";
  promotedResultRefs: readonly ExactRef<"result-resource">[];
  replayed: boolean;
}

interface SynthesisResult {
  ref: ExactRef<"synthesis-result">;
  state: "completed" | "failed" | "reconciliation_required";
  outputRef?: ExactRef<"result-resource">;
  consumedChildRefs: readonly ExactRef<"subagent-run">[];
  missingAssignmentRefs: readonly ExactRef<"task-assignment">[];
  failedChildRefs: readonly ExactRef<"subagent-run">[];
  logicalOrder: readonly ExactRef<"task-assignment">[];
  evidenceRefs: readonly ExactRef<"evidence">[];
  usage: UsageSummary;
  replayed: boolean;
}

interface PreparedSubagent {
  ownerFingerprint: string;
  parentLink: ParentLink;
  childSessionRef: ExactRef<"session">;
  childOperationRef: ExactRef<"operation">;
  frozenResolutionFingerprint: string;
  effectiveCapabilityFingerprint: string;
  budget: SubagentBudget;
  idempotencyKey: string;
}
interface SubagentMutation {
  childRef: ExactRef<"subagent-run">;
  expectedRevision: number;
  from: SubagentRunState;
  to: SubagentRunState;
  reasonCode: string;
}
interface SubagentQuery {
  ownerFingerprint: string;
  parentSessionRef: ExactRef<"session">;
  states?: readonly SubagentRunState[];
  cursor?: string;
  limit: number;
}
interface SubagentPage { items: readonly SubagentSnapshot[]; nextCursor?: string; }
interface SubagentResultCommit {
  childRef: ExactRef<"subagent-run">;
  expectedRevision: number;
  envelope: SubagentResultEnvelope;
  envelopeFingerprint: string;
}
interface WorkerClaim {
  childRef: ExactRef<"subagent-run">;
  expectedRevision: number;
  workerRef: ExactRef<"worker">;
  leaseMs: number;
  idempotencyKey: string;
}
type WorkerRenew = WorkerRenewCommand;
type WorkerRelease = WorkerReleaseCommand;
```

`ExactRef`、`ExactModelSelection`、`PermissionProfileRef`、`UsageSummary`、`AbortSignal` 属前置 Contract；ITEM-17 不重定义。`leaseMs` 为 `1000..300000`，list limit 为 `1..200`，所有 source ref 在 commit 前按 parent frozen visibility 复验。

Public facades 无 owner/principal override；owner 由 Runtime 注入。所有 identity 使用 lower-kebab ExactRef；callback/queue/repository implementation 不出 public。

## 状态、权限、输入与取消不变量

- `SubagentRunState` closed transitions：`queued→claimed|cancelled`；`claimed→running|queued(lease-safe)|cancelled`；`running→waiting_input|paused|completed|failed|cancelled|reconciliation_required`；`waiting_input→running|cancelled|failed`；`paused→running|cancelled`。terminal 不回退。
- 权限关系固定为集合 `childEffective ⊆ parentFrozen ∩ requested ∩ Host ∩ Policy`；允许集合相等，但每个 root/network/Tool/Skill/MCP/sandbox/approval/budget 维度必须显式出现并冻结。不得以“真子集”要求虚构删权，也不得扩大。
- child `waiting_input` 只产生 ITEM-10 `ExactRef<"pending-input">`。授权 App 或 parent 可通过 ITEM-10 public response command 响应；Subagent/Worker 不自动代答。response/cancel/terminal 用 revision CAS 决胜。
- parent cancel 默认传播至所有 nonterminal direct children 并停止新 claim/turn；已 dispatch unknown Effect 使用 canonical state `reconciliation-required`，不能被父标成 cancelled。descendant propagation 只沿 durable ParentLink，失败明列 gaps。
- summary UTF-8 ≤8 KiB，resource/evidence refs 各≤64；超限正文必须 ResultResource。Synthesis 只消费 `SubagentResultEnvelope`，不读 raw transcript。

## 扩展错误与版本

除 `CTR-ITEM-17-007`、`CTR-ITEM-17-011` 已列错误外，冻结：

| code | category | retryable | recovery |
|---|---|---:|---|
| `SUBAGENT_IDEMPOTENCY_CONFLICT` | conflict | false | none |
| `SUBAGENT_PARENT_CANCELLED` | conflict | false | none |
| `SUBAGENT_PENDING_INPUT_STALE` | conflict | true | resume |
| `INTERVENTION_ANCHOR_STALE` | conflict | true | resume |
| `INTERVENTION_ACTION_DENIED` | policy | false | none |
| `INTERVENTION_TARGET_TERMINAL` | conflict | false | none |
| `WORKER_RECLAIM_UNSAFE` | reconciliation | false | reconcile |
| `BRANCH_ANCHOR_STALE` | conflict | true | resume |
| `BRANCH_PROMOTION_DENIED` | policy | false | none |
| `BRANCH_RESULT_STALE` | conflict | true | resume |
| `SYNTHESIS_INPUT_INCOMPLETE` | validation | false | none |
| `SYNTHESIS_OUTPUT_INVALID` | validation | false | none |
| `SYNTHESIS_BUDGET_EXHAUSTED` | unavailable | false | none |
| `SYNTHESIS_RECONCILIATION_REQUIRED` | reconciliation | false | reconcile |
| `EXTERNAL_AGENT_CAPABILITY_UNAVAILABLE` | unavailable | false | none |
| `EXTERNAL_AGENT_ATTESTATION_INVALID` | policy | false | none |
| `EXTERNAL_AGENT_GRANT_DENIED` | policy | false | none |
| `EXTERNAL_AGENT_RESULT_UNKNOWN` | reconciliation | false | reconcile |

safeContext 无 transcript/path/secret。

Subagent/ParentLink/result、worker lease、intervention、branch lineage、synthesis 与 external delegation projection schemas 各自版本化。权限求交、cancel propagation、waiting-input owner、reclaim、logical ordering/failure policy、external grant/attestation/unknown-result 变化为 breaking/security review；P1/P2 capability 默认 unavailable。
