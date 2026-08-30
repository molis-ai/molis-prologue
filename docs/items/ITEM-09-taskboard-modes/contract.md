# ITEM-09 TaskBoard Modes Contracts

Contract version `1`. P0 stable surface includes Board、Plan、`plan/build` and Exit Plan. `ask/debug/todo` are `experimental/0.x` and cannot be a P0 dependency.

## 1. Types

```ts
type BoardState = "created" | "running" | "waiting" | "blocked" |
  "succeeded" | "failed" | "cancelled";
type NodeState = "created" | "waiting-dependencies" | "ready" | "running" |
  "waiting-children" | "waiting-user" | "blocked" |
  "succeeded" | "failed" | "cancelled";
type DependencyFailurePolicy = "fail-dependents" | "cancel-dependents" | "block-dependents";
type ExecutionMode = "plan" | "build";
type ExperimentalExecutionMode = "ask" | "debug";

interface TaskBoardFacade {
  create(input: CreateBoardCommand): Promise<BoardMutationReceipt>;
  mutate(input: BoardCommand): Promise<BoardMutationReceipt>;
  ingestPlan(input: IngestPlanCommand): Promise<PlanSnapshot>;
  get(ref: ExactRef<"task-board">): Promise<TaskBoardSnapshot>;
  listNodes(input: ListBoardNodesInput): Promise<NodePage>;
  subscribe(input: BoardSubscriptionInput): AsyncIterable<BoardEvent>;
  prepareExitPlan(input: PrepareExitPlanCommand): Promise<ExactRef<"pending">>;
  commitExitPlan(input: CommitExitPlanCommand): Promise<ModeTransitionReceipt>;
  setGoal(input: SetGoalCommand): Promise<BoardMutationReceipt>;
  updateGoal(input: UpdateGoalCommand): Promise<BoardMutationReceipt>;
  clearGoal(input: ClearGoalCommand): Promise<BoardMutationReceipt>;
}

interface GoalConstraint {
  summary: string; // UTF-8 1..1024；无 NUL / unpaired surrogate（002-A leftover）；BEH-017 禁止正文进错误
}
interface GoalVerificationSpec {
  algorithm: "goal-v1"; // CTR-009 leftover；P0 Domain validateGoalClosedTypesV1
}
interface GoalBudgetCeiling {
  maxIterations: number; // 1..256
  maxInputTokens: number; // 1..2000000
  maxOutputTokens: number; // 1..2000000
  maxCostMicrounits?: number; // 0..9007199254740991；拒 -0
  wallTimeMs: number; // 1000..86400000
}
interface GoalSpec {
  outcome: string;
  constraints: readonly GoalConstraint[]; // 0..32 dense；成员闭集 { summary }
  verification: GoalVerificationSpec;
  budgetCeiling?: GoalBudgetCeiling; // 可选；维界同 IngestPlan AgentBudget leftover
}
interface SetGoalCommand {
  boardRef: ExactRef<"task-board">;
  expectedRevision: number; // 1..2147483647；拒 -0
  idempotencyKey: string; // UTF-8 1..256
  goal: GoalSpec;
}
interface UpdateGoalCommand {
  boardRef: ExactRef<"task-board">;
  expectedRevision: number;
  idempotencyKey: string;
  goal: GoalSpec; // 与 SetGoalCommand 同形；Domain 复用 011-C，persist/CAS 才区分身份
}
interface ClearGoalCommand {
  boardRef: ExactRef<"task-board">;
  expectedRevision: number;
  idempotencyKey: string; // 无 GoalSpec；P0 Domain prepareBoardClearGoalV1
}

interface CreateBoardCommand {
  runRef: ExactRef<"agent-run">;
  titleSummary?: string;
  failurePolicy: DependencyFailurePolicy;
  idempotencyKey: string;
}
interface TaskNodeDraft {
  clientNodeKey: string;
  kind: "agent" | "tool" | "approval" | "checkpoint" | "synthesis";
  titleSummary: string;
  assigneeRef?: ExactRef<"character">;
  inputResourceRefs: readonly ExactRef<"result-resource">[];
  optional: boolean;
}
interface DependencyDraft { fromClientNodeKey: string; toClientNodeKey: string }
type BoardCommand = {
  boardRef: ExactRef<"task-board">;
  expectedRevision: number;
  idempotencyKey: string;
} & (
  | { kind: "add-nodes"; nodes: readonly TaskNodeDraft[]; dependencies: readonly DependencyDraft[] }
  | { kind: "replace-dependencies"; nodeRef: ExactRef<"task-node">; dependencyRefs: readonly ExactRef<"task-node">[] }
  | { kind: "start-node"; nodeRef: ExactRef<"task-node">; expectedNodeRevision: number; attemptRef: ExactRef<"attempt"> }
  | { kind: "complete-node"; nodeRef: ExactRef<"task-node">; expectedNodeRevision: number; resultRefs: readonly ExactRef<"result-resource">[] }
  | { kind: "fail-node"; nodeRef: ExactRef<"task-node">; expectedNodeRevision: number; errorRef: ExactRef<"error-record"> }
  | { kind: "cancel-node"; nodeRef: ExactRef<"task-node">; expectedNodeRevision: number; reasonCode: string }
  | { kind: "cancel-board"; reasonCode: string }
);
interface IngestPlanCommand {
  runRef: ExactRef<"agent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="agent-run"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；ingest runRef 信封 P0 Domain validatePlanIngestRunV1：闭集恰好 003-B 两键 + runRef。必须抽出 003-B 两键调用 validatePlanGraphDraftsV1，不得把 runRef 喂给 003-B。禁止独立 { runRef }。禁止抽出 002-A。禁止 wrapping 002-A leftover-pin nodes。禁止 dual-required。缺 runRef 不得退回 003-B。turnRef extra
  turnRef: ExactRef<"agent-turn">; // leftover 钉闭集 { kind, id, revision }；kind==="agent-turn"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；ingest turnRef 信封 P0 Domain validatePlanIngestTurnV1：闭集恰好 003-C 三键 + turnRef。必须抽出 003-C 三键调用 validatePlanIngestRunV1，不得把 turnRef 喂给 003-C。禁止独立 { turnRef }。禁止抽出 003-B。禁止 wrapping 003-B leftover-pin turnRef。禁止 dual-required。缺 turnRef 不得退回 003-C。planResourceRef extra
  boardRef?: ExactRef<"task-board">; // leftover 钉闭集 { kind, id, revision }；kind==="task-board"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；ingest boardRef 信封 P0 Domain validatePlanIngestBoardRefV1：闭集恰好 003-I 九键 + boardRef。必须抽出 003-I 九键调用 validatePlanIngestBudgetV1，不得把 boardRef 喂给 003-I。禁止独立 { boardRef }。禁止抽出 003-H。禁止 wrapping 003-I leftover-pin budget。禁止 wrapping 002-L leftover-pin boardRef。禁止 dual-required。缺 boardRef 不得退回 003-I。expectedBoardRevision extra。persist extra。不算 digest
  expectedBoardRevision?: number; // leftover 钉整数 1..2147483647 非 -0；维界同 SetGoal expectedRevision；ingest expectedBoardRevision 信封 P0 Domain validatePlanIngestRevisionV1：闭集恰好 003-J 十键 + expectedBoardRevision。必须抽出 003-J 十键调用 validatePlanIngestBoardRefV1，不得把 expectedBoardRevision 喂给 003-J。禁止独立 { expectedBoardRevision }。禁止抽出 003-I。禁止 wrapping 003-J leftover-pin boardRef。禁止 wrapping 002 leftover-pin expectedRevision。禁止 dual-required。缺 expectedBoardRevision 不得退回 003-J。persist extra。不算 digest
  nodes: readonly TaskNodeDraft[];
  dependencies: readonly DependencyDraft[];
  planResourceRef: ExactRef<"result-resource">; // leftover 钉闭集 { kind, id, revision }；kind==="result-resource"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；ingest planResourceRef 信封 P0 Domain validatePlanIngestResourceV1：闭集恰好 003-D 四键 + planResourceRef。必须抽出 003-D 四键调用 validatePlanIngestTurnV1，不得把 planResourceRef 喂给 003-D。禁止独立 { planResourceRef }。禁止抽出 003-C。禁止 wrapping 003-C leftover-pin planResourceRef。禁止 dual-required。缺 planResourceRef 不得退回 003-D。planHash extra
  planHash: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；本刀本地检查，不调用 002-A 产品；ingest planHash 信封 P0 Domain validatePlanIngestHashV1：闭集恰好 003-G 七键 + planHash。必须抽出 003-G 七键调用 validatePlanIngestIdempotencyV1，不得把 planHash 喂给 003-G。禁止独立 { planHash }。禁止抽出 003-F。禁止 wrapping 003-G leftover-pin planHash。禁止 wrapping 002-A leftover-pin planHash。禁止 dual-required。缺 planHash 不得退回 003-G。budget extra。不算 digest
  failurePolicy: DependencyFailurePolicy; // leftover 钉 closed-literal fail-dependents | cancel-dependents | block-dependents；分类只走 classifyBoardFailurePolicyV1；ingest failurePolicy 信封 P0 Domain validatePlanIngestPolicyV1：闭集恰好 003-E 五键 + failurePolicy。必须抽出 003-E 五键调用 validatePlanIngestResourceV1，不得把 failurePolicy 喂给 003-E。只把 { failurePolicy } 交给 classifyBoardFailurePolicyV1。禁止独立 { failurePolicy }。禁止抽出 003-D。禁止 wrapping 003-D leftover-pin failurePolicy。禁止 wrapping 002-A leftover-pin failurePolicy。禁止 dual-required。缺 failurePolicy 不得退回 003-E。planHash extra
  budget: AgentBudget; // leftover 钉四必填维 + 可选 maxCostMicrounits；维界同 011-B；ingest budget 信封 P0 Domain validatePlanIngestBudgetV1：闭集恰好 003-H 八键 + budget。必须抽出 003-H 八键调用 validatePlanIngestHashV1，不得把 budget 喂给 003-H。禁止独立 { budget }。禁止抽出 003-G。禁止 wrapping 003-H leftover-pin budget。禁止 wrapping 011-B leftover-pin budgetCeiling。禁止 dual-required。缺 budget 不得退回 003-H。persist extra。不 import agent/**
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；本刀本地检查，不调用 002-A 产品；ingest idempotencyKey 信封 P0 Domain validatePlanIngestIdempotencyV1：闭集恰好 003-F 六键 + idempotencyKey。必须抽出 003-F 六键调用 validatePlanIngestPolicyV1，不得把 idempotencyKey 喂给 003-F。禁止独立 { idempotencyKey }。禁止抽出 003-E。禁止 wrapping 003-E leftover-pin idempotencyKey。禁止 wrapping 002-A leftover-pin idempotencyKey。禁止 dual-required。缺 idempotencyKey 不得退回 003-F。planHash extra
}
interface TaskNodeSnapshot {
  ref: ExactRef<"task-node">;
  boardRef: ExactRef<"task-board">;
  state: NodeState;
  kind: TaskNodeDraft["kind"];
  dependencyRefs: readonly ExactRef<"task-node">[];
  assigneeRef?: ExactRef<"character">;
  attemptRef?: ExactRef<"attempt">;
  resultRefs: readonly ExactRef<"result-resource">[];
  safeSummary: string;
  revision: number;
}
interface TaskBoardSnapshot {
  ref: ExactRef<"task-board">;
  runRef: ExactRef<"agent-run">;
  state: BoardState;
  failurePolicy: DependencyFailurePolicy;
  nodeRefs: readonly ExactRef<"task-node">[];
  currentPlanRef?: ExactRef<"plan-snapshot">;
  goal?: GoalSpec;
  revision: number;
}
interface BoardMutationReceipt {
  ref: ExactRef<"board-mutation-receipt">;
  boardRef: ExactRef<"task-board">;
  boardRevision: number;
  changedNodeRefs: readonly ExactRef<"task-node">[];
  eventCursor: string;
}
interface PlanSnapshot {
  ref: ExactRef<"plan-snapshot">;
  boardRef: ExactRef<"task-board">;
  runRef: ExactRef<"agent-run">;
  sourceTurnRef: ExactRef<"agent-turn">;
  resourceRef: ExactRef<"result-resource">;
  planHash: string;
  policySnapshotHash: string;
  failurePolicy: DependencyFailurePolicy;
  nodeRefs: readonly ExactRef<"task-node">[];
}
interface ListBoardNodesInput {
  boardRef: ExactRef<"task-board">; // leftover 钉闭集 { kind, id, revision }；kind==="task-board"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；listNodes 002-K+boardRef 信封 P0 Domain validateBoardListBoardRefV1：闭集恰好 002-K 一键 + boardRef。必须抽出 { states } 调用 validateBoardNodeStatesFilterV1，不得把 boardRef 喂给 002-K。禁止独立 { boardRef }。禁止抽出 001-B。禁止 wrapping 001-B leftover-pin boardRef。禁止 wrapping 002-K leftover-pin boardRef。禁止 dual-required。缺 boardRef 不得退回 002-K。limit / afterCursor extra
  states?: readonly NodeState[];
  afterCursor?: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；本刀本地检查；listNodes 002-M+afterCursor 信封 P0 Domain validateBoardListCursorV1：闭集恰好 002-M 三键 + afterCursor。必须抽出 002-M 三键调用 validateBoardListLimitV1，不得把 afterCursor 喂给 002-M。禁止独立 { afterCursor }。禁止抽出 002-L。禁止 wrapping 002-M leftover-pin afterCursor。禁止 dual-required。缺 afterCursor 不得退回 002-M。persist extra。不算 digest
  limit: number; // leftover 钉 1..500；分类只走 validateBoardQueryLimitV1；listNodes 002-L+limit 信封 P0 Domain validateBoardListLimitV1：闭集恰好 002-L 两键 + limit。必须抽出 { states, boardRef } 调用 validateBoardListBoardRefV1，不得把 limit 喂给 002-L。只把 { limit } 交给 validateBoardQueryLimitV1。禁止独立 { limit }。禁止抽出 002-K。禁止 wrapping 001-B leftover-pin limit。禁止 wrapping 002-L leftover-pin limit。禁止 dual-required。缺 limit 不得退回 002-L。afterCursor extra
}
interface NodePage { items: readonly TaskNodeSnapshot[]; nextCursor?: string; snapshotRevision: number }
interface BoardSubscriptionInput {
  boardRef: ExactRef<"task-board">; // leftover 钉闭集 { kind, id, revision }；kind==="task-board"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；subscribe 002-P+boardRef 信封 P0 Domain validateBoardSubscribeBoardRefV1：闭集恰好 002-P 一键 + boardRef。必须抽出 { bufferSize } 调用 validateBoardSubscribeBufferV1，不得把 boardRef 喂给 002-P。禁止独立 { boardRef }。禁止 wrapping 002-P leftover-pin bufferSize。禁止 wrapping 002-L leftover-pin boardRef。禁止 dual-required。缺 boardRef 不得退回 002-P。afterCursor / signal extra。persist extra。不算 digest
  afterCursor?: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；本刀本地检查；subscribe 002-Q+afterCursor 信封 P0 Domain validateBoardSubscribeCursorV1：闭集恰好 002-Q 两键 + afterCursor。必须抽出 002-Q 两键调用 validateBoardSubscribeBoardRefV1，不得把 afterCursor 喂给 002-Q。禁止独立 { afterCursor }。禁止 wrapping 002-Q leftover-pin boardRef。禁止 wrapping 002-N leftover-pin afterCursor。禁止 dual-required。缺 afterCursor 不得退回 002-Q。signal extra。persist extra。不算 digest
  bufferSize: number; // leftover 钉整数 1..256 非 -0；维界取自 WO-002；subscribe bufferSize 信封 P0 Domain validateBoardSubscribeBufferV1：闭集恰好 { bufferSize }。禁止独立 wrapping 001-B leftover-pin limit。禁止 wrapping agent leftover-pin bufferSize。禁止 dual-required。boardRef / afterCursor / signal extra。persist extra。不算 digest
  signal?: AbortSignal;
}
type BoardEvent = EventEnvelope<{ kind: "board-state" | "node-state" | "plan-ingested" | "mode-transition"; boardRef: ExactRef<"task-board">; nodeRef?: ExactRef<"task-node">; revision: number; safeReasonCode?: string }>;
interface PrepareExitPlanCommand { runRef: ExactRef<"agent-run">; expectedRunRevision: number; planRef: ExactRef<"plan-snapshot">; currentPolicyReceiptRef: ExactRef<"policy-receipt">; expiresAt: string; idempotencyKey: string }
interface CommitExitPlanCommand { runRef: ExactRef<"agent-run">; expectedRunRevision: number; planRef: ExactRef<"plan-snapshot">; responseReceiptRef: ExactRef<"response-receipt">; currentPolicyReceiptRef: ExactRef<"policy-receipt">; idempotencyKey: string }
interface ModeTransitionReceipt { ref: ExactRef<"mode-transition-receipt">; runRef: ExactRef<"agent-run">; from: "plan"; to: "build"; runRevision: number; planRef: ExactRef<"plan-snapshot">; planHash: string; policySnapshotHash: string; consumedPendingResponseReceiptRef: ExactRef<"pending-response-receipt"> }
```

Owner 从 Runtime/Run 派生；所有 create/mutate/transition 有 idempotency key，mutate/commit 有 expected revision。Board/Node正文只保存有界摘要与 resource ref。

这里的 `GoalSpec` 与 Todo 均不引入第二持久化边界：`GoalSpec` 是 Board snapshot 中可 CAS 修改的 `board-local-goal-v1` compatibility 控制字段；Todo 仅是 Board Node 的 P1 兼容投影。长期 Goal 另由 CTR-ITEM-09-044 的 Goal authority拥有，二者不得互相静默升级。

### ACT-001 / ACT-002 owner 与冻结门

- `ACT-ITEM-09-001` 只拥有 pure `reduceBoardDagV1`，已由 001-D `done/accepted`。persist、Board service、query、retained event fact/drain、journal、public facade 均不是 001 leftover。
- `ACT-ITEM-09-002` 是 `task-board-entry` authoritative snapshot/codec、CAS/idempotency、Board command/query service 与 Board event producer/subscriber 组合的唯一 owner。它消费 ITEM-02 AtomicStore；ITEM-04 仍唯一拥有 canonical event writer/sequence/cursor/subscription；ITEM-08 仍唯一拥有 Run root。
- 已验收 011-F/G 是 legacy Goal persist-intent 窄 CAS/read 证据，不再拥有 codec/Store。ACT-002 的单 codec严格读取 legacy wire 与 `recordType="board-snapshot"` authoritative wire；011-F/G 在 002 实现时改为同一 Board mutation/query surface 的 consumer。
- ITEM-08-012 已 accepted owner-bound exact Run-root read source。002 只定义并消费结构等价、由 composition 注入的 `RunRootReadPort`；不得 deep import agent application/codec，也不得把 `activateAgentTurnV1` 当 read seam。
- ITEM-04-005-A 已 accepted additive `board-mutation-fact` generic source seam与 retained append identity。Board business fingerprint、payload descriptor、Run→Session stream relation与 full retained business intent归 ACT-002；ITEM-04 仍唯一拥有 journal/sequence/cursor/filter/digest/subscription完整性。TaskBoard只消费 injected local structural trusted seam返回的 verified opaque receipt/event，不解 foreign cursor/filter/digest，也不得 deep import session application；真实 adapter/composition未由 002 交付。

因此 `BLOCK-09-002-01～03` 已关闭，002 的 exact Board identity、authoritative envelope、Clock、node-page cursor、retained event replay、migration、application allowlist 与组合验收统一冻结在 `CTR-ITEM-09-041` / WO-002；不拆 002-N。public export与真实 ITEM-04 composition adapter另由其 owner交付，不冒充本 application 已绑定。

## CTR-ITEM-09-010 Board failure policy domain（001-A）

`WO-ITEM-09-001-A` 已验收 `classifyBoardFailurePolicyV1` 的三字面。不实现 DAG 或 node 边。

- **Surface：** `packages/sdk/src/taskboard/core/domain/failure-policy.ts#classifyBoardFailurePolicyV1`。无 public export。
- **输入 / 输出：** closed `{ failurePolicy }` → frozen `{ failurePolicy }`。
- **稳定错误：** `FAILURE_POLICY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-009`。后继 001-D DAG reducer。
- **版本：** `1`。DAG/node 边/001 整页进入本切片为 breaking。

## CTR-ITEM-09-011 Board query limit domain（001-B）

`WO-ITEM-09-001-B` 已验收 `validateBoardQueryLimitV1` 的 `1..500`。不实现 afterCursor、DAG 或 002 service。

- **Surface：** `packages/sdk/src/taskboard/core/domain/query-limit.ts#validateBoardQueryLimitV1`。无 public export。
- **输入 / 输出：** closed `{ limit }` → frozen `{ limit }`。
- **稳定错误：** `LIMIT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-010`。后继 002 listNodes。
- **版本：** `1`。afterCursor/DAG/001 整页进入本切片为 breaking。

## CTR-ITEM-09-012 P0 execution mode domain（001-C）

`WO-ITEM-09-001-C` 已验收 `classifyP0ExecutionModeV1` 的 `plan|build`。不实现 Host/Policy 求交或 Exit Plan。

- **Surface：** `packages/sdk/src/taskboard/core/domain/execution-mode.ts#classifyP0ExecutionModeV1`。无 public export。
- **输入 / 输出：** closed `{ mode }` → frozen `{ mode }`。
- **稳定错误：** `MODE_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-09-011`。后继 004 resolver。
- **版本：** `1`。Host/Policy fingerprint/Exit Plan/001 整页进入本切片为 breaking。

## CTR-ITEM-09-013 Board DAG reducer domain（001-D）

`WO-ITEM-09-001-D` 已验收 `reduceBoardDagV1`：闭图 cycle / readiness / terminal propagation。必须调用 `classifyBoardFailurePolicyV1`。不实现 persist、journal 或 running-node cancel；其 accepted 结果已关闭 ACT-001 父页。

- **Surface：** `packages/sdk/src/taskboard/core/domain/dag-reduce.ts#reduceBoardDagV1`。无 public export。
- **输入 / 输出：** closed `{ failurePolicy, nodes, dependencies }` → frozen `{ failurePolicy, boardState, nodes }`。
- **稳定错误：** `FAILURE_POLICY_INVALID`、`BOARD_CYCLE`、`DEPENDENCY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-012`。后继 002 service。
- **版本：** `1`。persist / running cancel-port / FX-ITEM-09-001 整页 / 001 整页进入本切片为 breaking。

## CTR-ITEM-09-014 Board create command domain（002-A）

`WO-ITEM-09-002-A` 冻结 `prepareBoardCreateV1`：闭集 `CreateBoardCommand` → `revision=1` 且 `boardState=created`。必须调用 001-A。不调用 001-D。不 persist。不发明 fingerprint tag。

- **Surface：** `packages/sdk/src/taskboard/core/domain/board-create.ts#prepareBoardCreateV1`。无 public export。
- **输入 / 输出：** closed `{ runRef, failurePolicy, idempotencyKey, titleSummary? }` → frozen create 预备。
- **稳定错误：** `FAILURE_POLICY_INVALID`、`DEPENDENCY_INVALID`。不发 `BOARD_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-09-013`。001-A 回归。后继 002 persist。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-015 Board TaskNodeDraft domain（002-B）

`WO-ITEM-09-002-B` 冻结 `validateTaskNodeDraftV1`：闭集 `TaskNodeDraft` → 冻结 draft。不 persist。不发明 fingerprint tag。不调用 001-D / 002-A。

- **Surface：** `packages/sdk/src/taskboard/core/domain/node-draft.ts#validateTaskNodeDraftV1`。无 public export。
- **输入 / 输出：** closed `{ clientNodeKey, kind, titleSummary, optional, inputResourceRefs, assigneeRef? }` → frozen draft。
- **稳定错误：** `DEPENDENCY_INVALID`。不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-014`。002-A 回归。后继 002 add-nodes。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-016 Board DependencyDraft domain（002-C）

`WO-ITEM-09-002-C` 冻结 `validateDependencyDraftV1`：闭集 `DependencyDraft` → 冻结边。不 persist。不发明 fingerprint tag。不调用 001-D / 002-A / 002-B。

- **Surface：** `packages/sdk/src/taskboard/core/domain/dependency-draft.ts#validateDependencyDraftV1`。无 public export。
- **输入 / 输出：** closed `{ fromClientNodeKey, toClientNodeKey }` → frozen 边。
- **稳定错误：** `DEPENDENCY_INVALID`。不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-015`。002-B 回归。后继 002 add-nodes。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-017 Board add-nodes command domain（002-D）

`WO-ITEM-09-002-D` 冻结 `prepareBoardAddNodesV1`：闭集 add-nodes 命令 → 冻结命令。必须调用 002-B 与 002-C。不 persist。不发明 fingerprint tag。不调用 001-D / 002-A。

- **Surface：** `packages/sdk/src/taskboard/core/domain/add-nodes.ts#prepareBoardAddNodesV1`。无 public export。
- **输入 / 输出：** closed `{ kind:"add-nodes", boardRef, expectedRevision, idempotencyKey, nodes, dependencies }` → frozen 命令。
- **稳定错误：** `DEPENDENCY_INVALID`、`BOARD_CYCLE`。不发 `FAILURE_POLICY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-016`。002-C 回归。后继 002 persist。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-018 Board replace-dependencies command domain（002-E）

`WO-ITEM-09-002-E` 冻结 `prepareBoardReplaceDependenciesV1`：闭集 replace-dependencies 命令 → 冻结命令。不 persist。不发明 fingerprint tag。不调用 001-D / 002-D。不发 `BOARD_CYCLE`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/replace-dependencies.ts#prepareBoardReplaceDependenciesV1`。无 public export。
- **输入 / 输出：** closed `{ kind:"replace-dependencies", boardRef, expectedRevision, idempotencyKey, nodeRef, dependencyRefs }` → frozen 命令。
- **稳定错误：** `DEPENDENCY_INVALID`。不发 `BOARD_CYCLE` / `FAILURE_POLICY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-017`。002-D 回归。后继 002 persist。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-019 Board start-node command domain（002-F）

`WO-ITEM-09-002-F` 冻结 `prepareBoardStartNodeV1`：闭集 start-node 命令 → 冻结命令。不 persist。不发明 fingerprint tag。不调用 001-D / 002-E。不发 `NODE_TRANSITION_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/start-node.ts#prepareBoardStartNodeV1`。无 public export。
- **输入 / 输出：** closed `{ kind:"start-node", boardRef, expectedRevision, idempotencyKey, nodeRef, expectedNodeRevision, attemptRef }` → frozen 命令。
- **稳定错误：** `DEPENDENCY_INVALID`。不发 `NODE_TRANSITION_INVALID` / `BOARD_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-09-018`。002-E 回归。后继 002 persist。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-020 Board complete-node command domain（002-G）

`WO-ITEM-09-002-G` 冻结 `prepareBoardCompleteNodeV1`：闭集 complete-node 命令 → 冻结命令。不 persist。不发明 fingerprint tag。不调用 001-D / 002-F。不发 `NODE_TRANSITION_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/complete-node.ts#prepareBoardCompleteNodeV1`。无 public export。
- **输入 / 输出：** closed `{ kind:"complete-node", boardRef, expectedRevision, idempotencyKey, nodeRef, expectedNodeRevision, resultRefs }` → frozen 命令。
- **稳定错误：** `DEPENDENCY_INVALID`。不发 `NODE_TRANSITION_INVALID` / `BOARD_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-09-019`。002-F 回归。后继 002 persist。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-021 Board fail-node command domain（002-H）

`WO-ITEM-09-002-H` 冻结 `prepareBoardFailNodeV1`：闭集 fail-node 命令 → 冻结命令。不 persist。不发明 fingerprint tag。不调用 001-D / 002-G。不发 `NODE_TRANSITION_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/fail-node.ts#prepareBoardFailNodeV1`。无 public export。
- **输入 / 输出：** closed `{ kind:"fail-node", boardRef, expectedRevision, idempotencyKey, nodeRef, expectedNodeRevision, errorRef }` → frozen 命令。
- **稳定错误：** `DEPENDENCY_INVALID`。不发 `NODE_TRANSITION_INVALID` / `BOARD_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-09-020`。002-G 回归。后继 002 persist / cancel。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-022 Board cancel-node command domain（002-I）

`WO-ITEM-09-002-I` 冻结 `prepareBoardCancelNodeV1`：闭集 cancel-node 命令 → 冻结命令。不 persist。不发明 fingerprint tag。不调用 001-D / 002-H。不发 `NODE_TRANSITION_INVALID`。不解 cancel-board。

- **Surface：** `packages/sdk/src/taskboard/core/domain/cancel-node.ts#prepareBoardCancelNodeV1`。无 public export。
- **输入 / 输出：** closed `{ kind:"cancel-node", boardRef, expectedRevision, idempotencyKey, nodeRef, expectedNodeRevision, reasonCode }` → frozen 命令。
- **稳定错误：** `DEPENDENCY_INVALID`。不发 `NODE_TRANSITION_INVALID` / `BOARD_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-09-021`。002-H 回归。后继 cancel-board / persist。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-023 Board cancel-board command domain（002-J）

`WO-ITEM-09-002-J` 冻结 `prepareBoardCancelBoardV1`：闭集 cancel-board 命令 → 冻结命令。不 persist。不发明 fingerprint tag。不调用 001-D / 002-I。不发 `NODE_TRANSITION_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/cancel-board.ts#prepareBoardCancelBoardV1`。无 public export。
- **输入 / 输出：** closed `{ kind:"cancel-board", boardRef, expectedRevision, idempotencyKey, reasonCode }` → frozen 命令。
- **稳定错误：** `DEPENDENCY_INVALID`。不发 `NODE_TRANSITION_INVALID` / `BOARD_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-09-022`。002-I 回归。后继 002 persist。
- **版本：** `1`。Store / journal / fingerprint / 标 002 ready 为 breaking。

## CTR-ITEM-09-024 Plan graph size domain（003-A）

`WO-ITEM-09-003-A` 冻结 `validatePlanGraphSizeV1`：闭集 `{ nodes, dependencies }` 只验个数。`PLAN_TOO_LARGE` 量纲 = 001-D leftover `nodes.length>32` 或 `dependencies.length>64`。不 persist。不验成员 draft。不调用 001-D / 002-D。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-graph-size.ts#validatePlanGraphSizeV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies }` → frozen `{ nodeCount, dependencyCount }`。
- **稳定错误：** `PLAN_TOO_LARGE`、`PLAN_INVALID`。不发 `DEPENDENCY_INVALID` / `BOARD_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-09-023`。001-D 回归。后继 003 ingest。
- **版本：** `1`。Store / 成员 draft / Policy / 标 003 ready 为 breaking。

## CTR-ITEM-09-025 Board listNodes states filter domain（002-K）

`WO-ITEM-09-002-K` 冻结 `validateBoardNodeStatesFilterV1`：闭集 `{ states }` → unique `NodeState[]`。未知字面 / 非 dense / 重复 / extra-key → `LIMIT_INVALID`（query filter bound，与 001-B 同族）。不发明 `STATES_INVALID`。不 persist。不解 afterCursor。

- **Surface：** `packages/sdk/src/taskboard/core/domain/node-states-filter.ts#validateBoardNodeStatesFilterV1`。无 public export。
- **输入 / 输出：** closed `{ states }` → frozen unique `NodeState[]`。
- **稳定错误：** `LIMIT_INVALID`。不发 `CURSOR_INVALID` / `DEPENDENCY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-024`。001-B 回归。后继 002-L。不要冻 002 整页。
- **版本：** `1`。Store / afterCursor / leftover 钉 limit / leftover 钉 afterCursor / 标 002 ready 为 breaking。

## CTR-ITEM-09-026 Goal outcome domain（011-A）

`WO-ITEM-09-011-A` 冻结 `validateGoalOutcomeV1`：闭集 `{ outcome }` → 冻结有界摘要。UTF-8 `1..1024`（002-A leftover）。不 persist。不发明 GoalConstraint 字段。

- **Surface：** `packages/sdk/src/taskboard/core/domain/goal-outcome.ts#validateGoalOutcomeV1`。无 public export。
- **输入 / 输出：** closed `{ outcome }` → frozen `{ outcome }`。
- **稳定错误：** `GOAL_INVALID`。不发 `GOAL_CONSTRAINT_INVALID` / `GOAL_BUDGET_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-025`。002-K 回归。后继 011 setGoal。
- **版本：** `1`。Store / constraint 发明 / 标 011 ready 为 breaking。

## CTR-ITEM-09-027 Goal closed types domain（011-B）

`WO-ITEM-09-011-B` 冻结 `validateGoalClosedTypesV1`：闭集 `{ constraints, verification, budgetCeiling? }`。`GoalConstraint.summary` UTF-8 `1..1024`。`constraints` `0..32`。`algorithm` 只允许 `goal-v1`。`GoalBudgetCeiling` 维界同 AgentBudget leftover。不 persist。不调用 011-A。

- **Surface：** `packages/sdk/src/taskboard/core/domain/goal-closed-types.ts#validateGoalClosedTypesV1`。无 public export。
- **输入 / 输出：** closed `{ constraints, verification, budgetCeiling? }` → frozen 同形。
- **稳定错误：** `GOAL_CONSTRAINT_INVALID`、`GOAL_INVALID`、`GOAL_BUDGET_INVALID`。不发 `GOAL_VERIFICATION_FAILED` / `GOAL_BUDGET_EXHAUSTED`。
- **Mock / 消费方：** focused `FX-ITEM-09-026`。011-A 回归。后继 011 setGoal。
- **版本：** `1`。Store / outcome 并入 / 标 011 ready 为 breaking。

## CTR-ITEM-09-028 setGoal 信封 domain（011-C）

`WO-ITEM-09-011-C` 冻结 `prepareBoardSetGoalV1`：闭集 `SetGoalCommand`。必须调用 011-A / 011-B。不 persist。不发 `BOARD_REVISION_CONFLICT` / `IDEMPOTENCY_CONFLICT`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/set-goal.ts#prepareBoardSetGoalV1`。无 public export。
- **输入 / 输出：** closed `{ boardRef, expectedRevision, idempotencyKey, goal }` → frozen 信封。
- **稳定错误：** `GOAL_INVALID`、`GOAL_CONSTRAINT_INVALID`、`GOAL_BUDGET_INVALID`。不发 `DEPENDENCY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-027`。011-B 回归。后继 persist。
- **版本：** `1`。Store / fingerprint / 标 011 ready 为 breaking。

## CTR-ITEM-09-029 clearGoal 信封 domain（011-D）

`WO-ITEM-09-011-D` 冻结 `prepareBoardClearGoalV1`：闭集 `ClearGoalCommand`。不 persist。不调用 011-C。`UpdateGoalCommand` leftover 钉为与 `SetGoalCommand` 同形，Domain 复用 011-C。

- **Surface：** `packages/sdk/src/taskboard/core/domain/clear-goal.ts#prepareBoardClearGoalV1`。无 public export。
- **输入 / 输出：** closed `{ boardRef, expectedRevision, idempotencyKey }` → frozen 信封。
- **稳定错误：** `GOAL_INVALID`。不发 `GOAL_CONSTRAINT_INVALID` / `BOARD_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-09-028`。011-C 回归。后继 persist。
- **版本：** `1`。Store / fingerprint / 标 011 ready 为 breaking。

## CTR-ITEM-09-030 Goal persist-intent domain（011-E）

`WO-ITEM-09-011-E` 冻结 `prepareBoardGoalPersistIntentV1`：leftover 钉 legacy `kind="task-board-entry"`、`codecId="task-board-entry-v1"`、tag=`prologue.taskboard.goal.v1\0`。必须调用 011-C 或 011-D。不写 Store。该 fingerprint 只供 legacy decode/adoption 与 Goal closed validation，不拥有 authoritative Board mutation identity。

- **Surface：** `packages/sdk/src/taskboard/core/domain/goal-persist-intent.ts#prepareBoardGoalPersistIntentV1`。无 public export。
- **输入 / 输出：** closed `{ command, envelope }` → frozen persist-intent。
- **稳定错误：** `GOAL_INVALID`、`GOAL_CONSTRAINT_INVALID`、`GOAL_BUDGET_INVALID`。不发 `BOARD_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-09-029`。011-D 回归。CTR-ITEM-09-041 Goal consumer/legacy adoption。
- **版本：** `1`。改变 legacy bytes/fingerprint 为 breaking；authoritative Store/CAS 不在本 Contract。

## CTR-ITEM-09-031 Goal persist-intent store（011-F）

`WO-ITEM-09-011-F` 的 accepted 实现证明 legacy Goal-only CAS；CTR-ITEM-09-041 实现时保留其调用 011-E 的唯一验证责任，但将 surface 重构为注入 Board mutation application 的 consumer。它不再接收 Store/owner，不导出 codec，不直接 CAS，不 journal；Board service不得再次调用 011-C/D/E。

- **Surface：** `packages/sdk/src/taskboard/core/application/persist-goal.ts#persistBoardGoalWriteV1`。无 public export。
- **输入 / 输出：** closed `{application,command,envelope}`；consumer恰调用一次 011-E，再调用 `application.mutateGoal({schemaVersion:1,command,idempotencyKey,expectedRevision,persistIntent})` → `TaskBoardResultV1<BoardMutationReceipt>`。legacy row无 trusted create seed时 `BOARD_MIGRATION_REQUIRED`、write=0。exact TS union见 WO-002 §3.1/§4.5。
- **稳定错误：** 011-E 与 CTR-ITEM-09-041 mutation 码。
- **Mock / 消费方：** focused `FX-ITEM-09-030` 历史回归 + `FX-ITEM-09-040` authoritative consumer regression。
- **版本：** legacy evidence `1`；consumer `1`。恢复独立 Store/codec/journal 为 breaking owner冲突。

## CTR-ITEM-09-032 Goal persist-intent get（011-G）

`WO-ITEM-09-011-G` 的 accepted 实现证明 legacy exact-ref read；CTR-ITEM-09-041 实现时重构为注入 Board query application 的 Goal projection consumer。它不再接收 Store/owner或导入 codec；禁止 silent latest。

- **Surface：** `packages/sdk/src/taskboard/core/application/get-goal.ts#getBoardGoalWriteV1`。无 public export。
- **输入 / 输出：** closed `{application,boardRef}` → `application.getGoal({boardRef})`。authoritative行返回 `{goal,boardRef,storeRevision}`；合法 legacy exact行保持 accepted `{persistIntent,boardRef,storeRevision}`、write=0；Goal absent=`GOAL_NOT_SET`。exact TS union见 WO-002 §6。
- **稳定错误：** `GOAL_INVALID`、`GOAL_NOT_SET`、`BOARD_NOT_FOUND`及 CTR-ITEM-09-041 read 码；普通 Board read/mutate的 legacy `BOARD_MIGRATION_REQUIRED` 不得覆盖本 exact Goal read兼容分支。
- **Mock / 消费方：** focused `FX-ITEM-09-031` 历史回归 + `FX-ITEM-09-040` authoritative consumer regression。
- **版本：** legacy evidence `1`；consumer `1`。恢复独立 codec/latest read为 breaking。

## CTR-ITEM-09-033 Plan graph drafts domain（003-B）

`WO-ITEM-09-003-B` 冻结 `validatePlanGraphDraftsV1`：闭集 `{ nodes, dependencies }`。必须调用 003-A / 002-B / 002-C。unique / exists / cycle leftover 钉自 002-D。不 persist。不解 ingest 整命令。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-graph-drafts.ts#validatePlanGraphDraftsV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies }` → frozen draft 图。
- **稳定错误：** `PLAN_TOO_LARGE`、`PLAN_INVALID`、`DEPENDENCY_INVALID`、`BOARD_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-09-032`。003-A / 002-B 回归。后继 ingest runRef。不要冻 003 整页。
- **版本：** `1`。Policy / persist / 标 003 ready 为 breaking。

## CTR-ITEM-09-035 Plan ingest turnRef domain（003-D）

`WO-ITEM-09-003-D` 冻结 `validatePlanIngestTurnV1`：闭集 003-C 三键 + `turnRef`。必须抽出 003-C 三键。`turnRef` leftover 钉 ExactRef `"agent-turn"`。不解 planResourceRef / planHash / budget / Policy / persist。不发明 `PLAN_INGEST_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-turn.ts#validatePlanIngestTurnV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies, runRef, turnRef }` → frozen 003-C 成功值 + `turnRef`。
- **稳定错误：** `PLAN_INVALID` 及 003-C 原样码。
- **Mock / 消费方：** focused `FX-ITEM-09-034`。003-C 回归。不要冻 003 整页。
- **版本：** `1`。planResourceRef / planHash / budget / Policy / persist / wrapping 003-B leftover-pin turnRef / 标 003 ready 为 breaking。

## CTR-ITEM-09-036 Plan ingest planResourceRef domain（003-E）

`WO-ITEM-09-003-E` 冻结 `validatePlanIngestResourceV1`：闭集 003-D 四键 + `planResourceRef`。必须抽出 003-D 四键。`planResourceRef` leftover 钉 ExactRef `"result-resource"`。不解 planHash / budget / Policy / persist。不发明 `PLAN_INGEST_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-resource.ts#validatePlanIngestResourceV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies, runRef, turnRef, planResourceRef }` → frozen 003-D 成功值 + `planResourceRef`。
- **稳定错误：** `PLAN_INVALID` 及 003-D 原样码。
- **Mock / 消费方：** focused `FX-ITEM-09-035`。003-D 回归。后继 failurePolicy / 003-F。不要冻 003 整页。
- **版本：** `1`。planHash / budget / Policy / persist / wrapping 003-C leftover-pin planResourceRef / 标 003 ready 为 breaking。

## CTR-ITEM-09-037 Plan ingest failurePolicy domain（003-F）

`WO-ITEM-09-003-F` 冻结 `validatePlanIngestPolicyV1`：闭集 003-E 五键 + `failurePolicy`。必须抽出 003-E 五键。`failurePolicy` leftover 钉 `DependencyFailurePolicy` 三字面，分类走 001-A。不解 planHash / budget / persist / idempotencyKey。不发明 `PLAN_INGEST_INVALID` / `PLAN_POLICY_INVALID` / `PLAN_POLICY_DENIED`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-policy.ts#validatePlanIngestPolicyV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy }` → frozen 003-E 成功值 + `failurePolicy`。
- **稳定错误：** `PLAN_INVALID`、`FAILURE_POLICY_INVALID` 及 003-E 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_POLICY_INVALID` / `PLAN_POLICY_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-09-036`。003-E 回归。001-A 回归。后继 003-G。不要冻 003 整页。
- **版本：** `1`。planHash digest / budget / persist / leftover 钉 idempotencyKey / wrapping 003-D leftover-pin failurePolicy / wrapping 002-A leftover-pin failurePolicy / 独立 `{ failurePolicy }` / 整包喂 003-E 或 001-A / 缺 failurePolicy 退回 003-E / 标 003 ready 为 breaking。

## CTR-ITEM-09-038 Plan ingest idempotencyKey domain（003-G）

`WO-ITEM-09-003-G` 冻结 `validatePlanIngestIdempotencyV1`：闭集 003-F 六键 + `idempotencyKey`。必须抽出 003-F 六键。`idempotencyKey` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，本刀本地检查。不解 planHash / budget / persist。不发明 `PLAN_INGEST_INVALID` / `PLAN_KEY_INVALID` / `IDEMPOTENCY_CONFLICT`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-idempotency.ts#validatePlanIngestIdempotencyV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey }` → frozen 003-F 成功值 + `idempotencyKey`。
- **稳定错误：** `PLAN_INVALID` 及 003-F 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_KEY_INVALID` / `IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-09-037`。003-F 回归。不要冻 003 整页。
- **版本：** `1`。planHash digest / budget / persist / wrapping 003-E leftover-pin idempotencyKey / wrapping 002-A leftover-pin idempotencyKey / 独立 `{ idempotencyKey }` / 整包喂 003-F / 缺 idempotencyKey 退回 003-F / 标 003 ready 为 breaking。后继 `CTR-ITEM-09-046` **不** supersede 本条 idempotency leftover-pin。

## CTR-ITEM-09-046 Plan ingest planHash domain（003-H）

`WO-ITEM-09-003-H` 冻结 `validatePlanIngestHashV1`：闭集 003-G 七键 + `planHash`。必须抽出 003-G 七键。`planHash` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，本刀本地检查。不算 digest。不解 budget / persist。不发明 `PLAN_INGEST_INVALID` / `PLAN_HASH_INVALID` / `PLAN_DIGEST_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-hash.ts#validatePlanIngestHashV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash }` → frozen 003-G 成功值 + `planHash`。
- **稳定错误：** `PLAN_INVALID` 及 003-G 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_HASH_INVALID` / `PLAN_DIGEST_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-041`。003-G 回归。不要冻 003 整页。
- **版本：** `1`。planHash digest tag / budget / persist / wrapping 003-G leftover-pin planHash / wrapping 002-A leftover-pin planHash / 独立 `{ planHash }` / 整包喂 003-G / 缺 planHash 退回 003-G / 标 003 ready 为 breaking。后继 `CTR-ITEM-09-047` **不** supersede 本条 planHash leftover-pin。

## CTR-ITEM-09-047 Plan ingest budget domain（003-I）

`WO-ITEM-09-003-I` 冻结 `validatePlanIngestBudgetV1`：闭集 003-H 八键 + `budget`。必须抽出 003-H 八键。`budget` leftover 钉 AgentBudget 四必填维 + 可选 `maxCostMicrounits`。维界同 011-B。不解 persist / digest tag。不发明 `PLAN_INGEST_INVALID` / `PLAN_BUDGET_INVALID` / `GOAL_BUDGET_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-budget.ts#validatePlanIngestBudgetV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget }` → frozen 003-H 成功值 + `budget`。
- **稳定错误：** `PLAN_INVALID` 及 003-H 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_BUDGET_INVALID` / `GOAL_BUDGET_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-042`。003-H 回归。不要冻 003 整页。
- **版本：** `1`。persist / digest tag / wrapping 003-H leftover-pin budget / wrapping 011-B leftover-pin budgetCeiling / 独立 `{ budget }` / 整包喂 003-H / 缺 budget 退回 003-H / import `agent/**` / 标 003 ready 为 breaking。后继 `CTR-ITEM-09-049` **不** supersede 本条 budget leftover-pin。

## CTR-ITEM-09-049 Plan ingest boardRef domain（003-J）

`WO-ITEM-09-003-J` 冻结 `validatePlanIngestBoardRefV1`：闭集 003-I 九键 + `boardRef`。必须抽出 003-I 九键。`boardRef` leftover 钉 ExactRef `"task-board"`。不解 expectedBoardRevision / persist / digest tag。不发明 `PLAN_INGEST_INVALID` / `PLAN_BOARD_INVALID` / `BOARD_REF_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-board-ref.ts#validatePlanIngestBoardRefV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef }` → frozen 003-I 成功值 + ExactRef `"task-board"`。
- **稳定错误：** `PLAN_INVALID` 及 003-I 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_BOARD_INVALID` / `BOARD_REF_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-044`。003-I 回归。不要冻 003 整页。
- **版本：** `1`。expectedBoardRevision / persist / digest tag / wrapping 003-I leftover-pin budget / wrapping 002-L leftover-pin boardRef / 独立 `{ boardRef }` / 整包喂 003-I / 缺 boardRef 退回 003-I / 标 003 ready 为 breaking。后继 `CTR-ITEM-09-050` **不** supersede 本条 boardRef leftover-pin。

## CTR-ITEM-09-050 Plan ingest expectedBoardRevision domain（003-K）

`WO-ITEM-09-003-K` 冻结 `validatePlanIngestRevisionV1`：闭集 003-J 十键 + `expectedBoardRevision`。必须抽出 003-J 十键。`expectedBoardRevision` leftover 钉整数 `1..2147483647` 非 `-0`。不解 persist / digest tag。不发明 `PLAN_INGEST_INVALID` / `PLAN_REVISION_INVALID` / `BOARD_REVISION_CONFLICT`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-revision.ts#validatePlanIngestRevisionV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef, expectedBoardRevision }` → frozen 003-J 成功值 + `expectedBoardRevision`。
- **稳定错误：** `PLAN_INVALID` 及 003-J 原样码。本切片不发 `PLAN_INGEST_INVALID` / `PLAN_REVISION_INVALID` / `BOARD_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-09-045`。003-J 回归。不要冻 003 整页。
- **版本：** `1`。persist / digest tag / wrapping 003-J leftover-pin boardRef / wrapping 002 leftover-pin expectedRevision / 独立 `{ expectedBoardRevision }` / 整包喂 003-J / 缺 expectedBoardRevision 退回 003-J / 标 003 ready 为 breaking。

## CTR-ITEM-09-051 Board subscribe bufferSize domain（002-P）

`WO-ITEM-09-002-P` 冻结 `validateBoardSubscribeBufferV1`：闭集 `{ bufferSize }`。`bufferSize` leftover 钉整数 `1..256` 非 `-0`。不解 boardRef / afterCursor / signal / persist。不发明 `BUFFER_INVALID` / `LIMIT_INVALID` / `EVENT_INPUT_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/subscribe-buffer.ts#validateBoardSubscribeBufferV1`。无 public export。
- **输入 / 输出：** closed `{ bufferSize }` → frozen `{ bufferSize }`。
- **稳定错误：** `SUBSCRIPTION_INVALID`。本切片不发 `BUFFER_INVALID` / `LIMIT_INVALID` / `EVENT_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-046`。001-B 回归。不要冻 002 整页。
- **版本：** `1`。boardRef / afterCursor / signal / persist / wrapping 001-B leftover-pin limit / wrapping agent leftover-pin bufferSize / 标 002 ready 为 breaking。后继 `CTR-ITEM-09-052` **不** supersede 本条 bufferSize leftover-pin。

## CTR-ITEM-09-052 Board subscribe 002-P+boardRef domain（002-Q）

`WO-ITEM-09-002-Q` 冻结 `validateBoardSubscribeBoardRefV1`：闭集 002-P 一键 + `boardRef`。必须抽出 `{ bufferSize }`。`boardRef` leftover 钉 ExactRef `"task-board"`。不解 afterCursor / signal / persist。不发明 `BUFFER_INVALID` / `BOARD_REF_INVALID` / `LIMIT_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/subscribe-board-ref.ts#validateBoardSubscribeBoardRefV1`。无 public export。
- **输入 / 输出：** closed `{ bufferSize, boardRef }` → frozen 002-P 成功值 + ExactRef `"task-board"`。
- **稳定错误：** `SUBSCRIPTION_INVALID` 及 002-P 原样码。本切片不发 `BUFFER_INVALID` / `BOARD_REF_INVALID` / `LIMIT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-047`。002-P 回归。不要冻 002 整页。
- **版本：** `1`。afterCursor / signal / persist / wrapping 002-P leftover-pin bufferSize / wrapping 002-L leftover-pin boardRef / 独立 `{ boardRef }` / 整包喂 002-P / 缺 boardRef 退回 002-P / 标 002 ready 为 breaking。后继 `CTR-ITEM-09-053` **不** supersede 本条 boardRef leftover-pin。

## CTR-ITEM-09-053 Board subscribe 002-Q+afterCursor domain（002-R）

`WO-ITEM-09-002-R` 冻结 `validateBoardSubscribeCursorV1`：闭集 002-Q 两键 + `afterCursor`。必须抽出 002-Q 两键。`afterCursor` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate。不算 digest。不解 signal / persist。不发明 `CURSOR_INVALID` / `LIST_CURSOR_INVALID` / `BUFFER_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/subscribe-cursor.ts#validateBoardSubscribeCursorV1`。无 public export。
- **输入 / 输出：** closed `{ bufferSize, boardRef, afterCursor }` → frozen 002-Q 成功值 + identity `afterCursor`。
- **稳定错误：** `SUBSCRIPTION_INVALID` 及 002-Q 原样码。本切片不发 `CURSOR_INVALID` / `LIST_CURSOR_INVALID` / `BUFFER_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-048`。002-Q 回归。不要冻 002 整页。
- **版本：** `1`。signal / persist / digest tag / wrapping 002-Q leftover-pin boardRef / wrapping 002-N leftover-pin afterCursor / 独立 `{ afterCursor }` / 整包喂 002-Q / 缺 afterCursor 退回 002-Q / 标 002 ready 为 breaking。

## CTR-ITEM-09-034 Plan ingest runRef domain（003-C）

`WO-ITEM-09-003-C` 冻结 `validatePlanIngestRunV1`：闭集 003-B 两键 + `runRef`。必须抽出 003-B 两键。`runRef` leftover 钉 ExactRef `"agent-run"`。不解 turnRef / planHash / budget / Policy / persist。不发明 `PLAN_INGEST_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/plan-ingest-run.ts#validatePlanIngestRunV1`。无 public export。
- **输入 / 输出：** closed `{ nodes, dependencies, runRef }` → frozen 003-B 成功值 + `runRef`。
- **稳定错误：** `PLAN_INVALID` 及 003-B 原样码。
- **Mock / 消费方：** focused `FX-ITEM-09-033`。003-B 回归。不要冻 003 整页。
- **版本：** `1`。turnRef / planHash / budget / Policy / persist / wrapping 002-A leftover-pin nodes / 标 003 ready 为 breaking。

## CTR-ITEM-09-039 Board listNodes 002-K+boardRef domain（002-L）

`WO-ITEM-09-002-L` 冻结 `validateBoardListBoardRefV1`：闭集 002-K 一键 + `boardRef`。必须抽出 `{ states }`。`boardRef` leftover 钉 ExactRef `"task-board"`。不解 limit / afterCursor / persist。不发明 `BOARD_REF_INVALID` / `STATES_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/list-nodes-board-ref.ts#validateBoardListBoardRefV1`。无 public export。
- **输入 / 输出：** closed `{ states, boardRef }` → frozen 002-K 成功值 + `boardRef`。
- **稳定错误：** `LIMIT_INVALID` 及 002-K 原样码。本切片不发 `BOARD_NOT_FOUND` / `BOARD_REF_INVALID` / `STATES_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-038`。002-K 回归。不要冻 002 整页。
- **版本：** `1`。limit / afterCursor / persist / 独立 `{ boardRef }` / 整包喂 002-K / 缺 boardRef 退回 002-K / wrapping 001-B leftover-pin boardRef / wrapping 002-K leftover-pin boardRef / leftover 钉 limit / leftover 钉 afterCursor / 标 002 ready 为 breaking。

## CTR-ITEM-09-040 Board listNodes 002-L+limit domain（002-M）

`WO-ITEM-09-002-M` 冻结 `validateBoardListLimitV1`：闭集 002-L 两键 + `limit`。必须抽出 `{ states, boardRef }`。只把 `{ limit }` 交给 `validateBoardQueryLimitV1`。`limit` leftover 钉 `1..500`，走 001-B。不解 afterCursor / persist。不发明 `LIST_LIMIT_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/list-nodes-limit.ts#validateBoardListLimitV1`。无 public export。
- **输入 / 输出：** closed `{ states, boardRef, limit }` → frozen 002-L 成功值 + `limit`。
- **稳定错误：** `LIMIT_INVALID` 及 002-L / 001-B 原样码。本切片不发 `LIST_LIMIT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-039`。002-L 回归。001-B 回归。不要冻 002 整页。
- **版本：** `1`。afterCursor / persist / 独立 `{ limit }` / 整包喂 002-L 或 001-B / 缺 limit 退回 002-L / leftover 钉 afterCursor / wrapping 001-B leftover-pin limit / wrapping 002-L leftover-pin limit / 标 002 ready 为 breaking。后继 `CTR-ITEM-09-048` **不** supersede 本条 limit leftover-pin。

## CTR-ITEM-09-048 Board listNodes 002-M+afterCursor domain（002-N）

`WO-ITEM-09-002-N` 冻结 `validateBoardListCursorV1`：闭集 002-M 三键 + `afterCursor`。必须抽出 002-M 三键。`afterCursor` leftover 钉 identity UTF-8 `1..256`，无 NUL / unpaired surrogate，本刀本地检查。不算 digest。不解 persist。不发明 `LIST_CURSOR_INVALID` / `CURSOR_INVALID` / `BOARD_REF_INVALID`。

- **Surface：** `packages/sdk/src/taskboard/core/domain/list-nodes-cursor.ts#validateBoardListCursorV1`。无 public export。
- **输入 / 输出：** closed `{ states, boardRef, limit, afterCursor }` → frozen 002-M 成功值 + `afterCursor`。
- **稳定错误：** `LIMIT_INVALID` 及 002-M 原样码。本切片不发 `LIST_CURSOR_INVALID` / `CURSOR_INVALID` / `BOARD_REF_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-09-043`。002-M 回归。不要冻 002 整页。
- **版本：** `1`。cursor digest tag / persist / wrapping 002-M leftover-pin afterCursor / 独立 `{ afterCursor }` / 整包喂 002-M / 缺 afterCursor 退回 002-M / 标 002 ready 为 breaking。

## CTR-ITEM-09-041 Board authoritative application（002）

`WO-ITEM-09-002` 冻结唯一 `task-board-entry-v1` strict-union codec、authoritative Board snapshot、owner-bound CAS/application、last-mutation replay、Board event fact/intent、node cursor与 exact-row legacy adoption。legacy wire没有 `recordType`；新 wire必须且仅可为 `recordType="board-snapshot"`，decoder只分类不升级。new wire不含尚未定义的 Goal verification projection；ACT-012后续拥有它。Application依赖真实 `OwnerScope`、`AtomicStorePort`、`ClockPort`与两个注入 structural Port；caller不传 Clock/identity。新 mutation一次 Clock/一次 CAS，Store `idempotencyKey=mutationId` 且 fingerprint只走 `computeAtomicCommitFingerprint(core)`；CAS后同步幂等 append取得 opaque cursor才返回，same retry和下一 mutation先 drain retained intent，不建 projected marker或第二 outbox。Store wire retained fact只含 TaskBoard-owned `BoardEventIntentV1`，属性声明及递归子对象声明顺序是sole codec JSON key order；foreign adapter后续才编译 ITEM-04 canonical intent。parent canonical limits固定 `maxNodes=8192/maxCanonicalBytes=1048576`，可完整编码 accepted worst-case `596864 bytes / 4618 nodes`并进入cap评估，但不承诺所有Domain maxima组合可持久化；Board aggregate `nodes<=32/dependencies<=64`、new envelope combined wire `<=1048576`、event payload `<=16384`，超限在Clock/CAS/append前发 `BOARD_LIMIT_EXCEEDED`，all-max `1112400` bytes应拒绝。reducer只接收≤64的 `clientNodeKey`并与 stored node ref作一一映射；69字符 deterministic node ref不得直接传 reducer。全部 wire、canonical limits/preimage、状态字段/revision、调用顺序、Port receipt relation、迁移门与 allowlist以 WO-002 §2～9 为准。

- **Surface：** internal `packages/sdk/src/taskboard/core/application/board-service.ts#createTaskBoardApplicationV1`；sole codec `core/application/board-codec.ts`；structural `core/ports/run-root-read.ts` / `core/ports/board-events.ts`。无 public export。
- **输入 / 输出：** closed factory deps → recursively frozen `create/mutate/mutateGoal/getGoal/get/listNodes/subscribe` application与统一 status union。`subscribe`同步只做closed input、真实 AbortSignal brand及already-aborted校验并返回 frozen lazy AsyncIterable；Store/read/drain/open均为0，首次 `next()`才按authoritative read→retained drain→Port open执行。read/drain/open失败只产一个 frozen terminal error item后永久done；并发`next`、`return`、Store/drain期间abort、Port open调用栈内/after-open abort与cleanup以WO §4.6为准，Signal是有意 live identity例外，不freeze/copy/read reason。输出 `BoardMutationReceipt` / `TaskBoardSnapshot` / `NodePage` / `BoardEvent`。011-F/G分别是 exact prepared mutation/query consumer，不拥有 validator/Store/codec。create先 derive boardId并读 Store；只有 absent/adoption才读 injected Run source。legacy Goal-only无 runRef不可写，但合法 legacy Goal exact read保持原 persistIntent。
- **查询闭集：** `get/getGoal`各只收`{boardRef}`；`listNodes`只收`{boardRef,states?,afterCursor?,limit}`，states缺省规范成frozen `[]`并恰调用一次`validateBoardListLimitV1({states,boardRef,limit})`，不得把afterCursor传入validator。malformed/Store/legacy/Goal absent映射及零raw throw以WO §4.6为唯一事实。
- **稳定错误：** accepted Domain codes；`BOARD_LIMIT_EXCEEDED`、`BOARD_NOT_FOUND`、`BOARD_REVISION_CONFLICT`、`NODE_TRANSITION_INVALID`、`IDEMPOTENCY_CONFLICT`、`BOARD_SNAPSHOT_CORRUPT`、`BOARD_MIGRATION_REQUIRED`、`GOAL_NOT_SET`、`CURSOR_INVALID`、`EVENT_INVALID`、`EVENT_SEQUENCE_CONFLICT`、`RECONCILIATION_REQUIRED`、`HOST_RESPONSE_INVALID`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`、`LEASE_HELD`、`LEASE_LOST`；Run source四码和 subscription八码。absent create Run malformed=`HOST_RESPONSE_INVALID`、throw=`STORAGE_UNAVAILABLE`；legacy同类失败仍 `BOARD_MIGRATION_REQUIRED`。unknown Store/Event错误按 WO-002 closed mapping，不透 raw cause。
- **Mock / 消费方：** `FX-ITEM-09-040` scripted Ports（不冒充真实 canonical adapter）；011-F/G authoritative consumer；后继 Plan/Recovery/public composition。
- **版本：** application/codec/snapshot/fact/cursor/payload `1`。tags/preimage、wire branch、owner/Run/Session relation、Clock/CAS/drain顺序、migration gate、revision/idempotency或error family变化为 breaking。

## CTR-ITEM-09-042 TaskBoard module-local core（013）

`WO-ITEM-09-013` 把已验收 Domain/Application/Port 收入 `taskboard/core/{domain,application,ports,index.ts}`。不改变 Board 行为、错误码、Clock/CAS/fingerprint；无 public export、无 adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/taskboard/core/index.ts`。既有文件改挂 `core/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-09/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters 为 breaking。

## 2. Contract table

| Contract ID | Surface | Input | Output | Errors | Mock / Consumer / Version |
|---|---|---|---|---|---|
| CTR-ITEM-09-001 | Board commands | exact Run/Board refs、typed create/add/update/dependency/start/complete/fail/cancel command、expectedRevision/key | immutable Board/Node snapshot + mutation receipt | `BOARD_NOT_FOUND`、`BOARD_REVISION_CONFLICT`、`BOARD_CYCLE`、`NODE_TRANSITION_INVALID`、`DEPENDENCY_INVALID`、`FAILURE_POLICY_INVALID` | in-memory repository + graph builder；planner/App/ITEM-17；schema `1` |
| CTR-ITEM-09-002 | Board query/subscription | exact refs、filters、cursor、limit `1..500` | stable page/snapshot + ITEM-04 ordered events | `BOARD_NOT_FOUND`、`CURSOR_INVALID`、`BOARD_SNAPSHOT_CORRUPT`、`LIMIT_INVALID` | snapshot fixture；App/recovery；schema `1` |
| CTR-ITEM-09-003 | Plan ingestion | exact Run/Turn、typed nodes/deps、plan resource ref/hash、failure policy、budget/key | one atomic Board mutation + immutable Plan snapshot | `PLAN_INVALID`、`PLAN_TOO_LARGE`、`BOARD_CYCLE`、`PLAN_POLICY_DENIED` | scripted planner；loop/App；schema `1` |
| CTR-ITEM-09-004 | P0 ModeProfile resolver | requested `plan | build`、Host/Policy ceiling、Run baseline | immutable profile + `ModeDispatchCounters` categories | `MODE_UNAVAILABLE`、`MODE_POLICY_CONFLICT`、`MODE_TRANSITION_REQUIRED` | exact P0 mode matrix；ITEM-07/08/14；plan/build schema `1` only |
| CTR-ITEM-09-005 | Exit Plan | prepare: Run/Plan/hash/policy/key；commit: pending response receipt、expected Run revision/key | pending ref 或 atomically consumed `mode-transition-receipt` | `EXIT_PLAN_APPROVAL_REQUIRED`、`APPROVAL_EXPIRED`、`PLAN_HASH_MISMATCH`、`POLICY_CHANGED`、`TRANSITION_CONFLICT` | ITEM-10 one-shot fixture；App/agent control；receipt `1` |
| CTR-ITEM-09-006 | Todo projection P1 | exact Board/Node refs、projection filters、typed mutation mapped to Board commands | immutable Todo-shaped projections + ordinary Board mutation receipts；no Todo store | `TODO_INVALID`、`TODO_NOT_FOUND`、`BOARD_REVISION_CONFLICT`、`CAPABILITY_UNAVAILABLE` | in-memory Board projection；Agent/App；experimental `0.x` |
| CTR-ITEM-09-007 | Ask/Debug ModeProfile extension（P1） | requested `ask | debug` + exact diagnostic/safe-read allowlist + Host/Policy/parent ceiling | immutable experimental profile + same dispatch-counter categories；P0 resolver remains unchanged | `MODE_UNAVAILABLE`、`MODE_POLICY_CONFLICT`、`MODE_CAPABILITY_NOT_ALLOWED` | isolated mode matrix；Agent/App；experimental `0.x`；A-09b/A-09c owner |
| CTR-ITEM-09-008 | Goal control | exact Board ref、GoalSpec、expectedRevision、key | Board mutation receipt + Goal projection in same Board snapshot | `GOAL_INVALID`、`GOAL_CONSTRAINT_INVALID`、`GOAL_BUDGET_INVALID`、`BOARD_REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT` | Board reducer fixture；App/system Tool/ITEM-08；schema `1` |
| CTR-ITEM-09-009 | Goal verification | committed Goal、required Task terminal facts、verification receipt、remaining budget | verified success、atomic repair-Task mutation、or Board `blocked` + Pending ref | `GOAL_NOT_SET`、`GOAL_NOT_READY`、`GOAL_VERIFICATION_FAILED`、`GOAL_BUDGET_EXHAUSTED`、`BOARD_REVISION_CONFLICT` | scripted verifier；ITEM-08/17；algorithm `goal-v1` |
| CTR-ITEM-09-010 | failure policy domain（001-A） | closed `{ failurePolicy }` → frozen literal | `FAILURE_POLICY_INVALID` | focused `FX-ITEM-09-009`；后继 001-D DAG | policy `1` |
| CTR-ITEM-09-011 | query limit domain（001-B） | closed `{ limit }` → frozen `{ limit }` | `LIMIT_INVALID` | focused `FX-ITEM-09-010`；后继 002 listNodes | limit `1` |
| CTR-ITEM-09-012 | P0 execution mode domain（001-C） | closed `{ mode }` → frozen `plan\|build` | `MODE_UNAVAILABLE` | focused `FX-ITEM-09-011`；后继 004 resolver | mode `1` |
| CTR-ITEM-09-013 | DAG reducer domain（001-D） | closed `{ failurePolicy, nodes, dependencies }` → frozen boardState+nodes | `BOARD_CYCLE`、`DEPENDENCY_INVALID`、`FAILURE_POLICY_INVALID` | focused `FX-ITEM-09-012`；后继 002 service | dag `1` |
| CTR-ITEM-09-014 | create command domain（002-A） | closed CreateBoardCommand → `revision=1` `boardState=created` | `FAILURE_POLICY_INVALID`、`DEPENDENCY_INVALID` | focused `FX-ITEM-09-013`；后继 002 persist | create `1` |
| CTR-ITEM-09-015 | node draft domain（002-B） | closed TaskNodeDraft → frozen draft | `DEPENDENCY_INVALID` | focused `FX-ITEM-09-014`；后继 002 add-nodes | draft `1` |
| CTR-ITEM-09-016 | dependency draft domain（002-C） | closed DependencyDraft → frozen 边 | `DEPENDENCY_INVALID` | focused `FX-ITEM-09-015`；后继 002 add-nodes | edge `1` |
| CTR-ITEM-09-017 | add-nodes command domain（002-D） | closed add-nodes 命令 → frozen 命令 | `DEPENDENCY_INVALID`、`BOARD_CYCLE` | focused `FX-ITEM-09-016`；后继 002 persist | add-nodes `1` |
| CTR-ITEM-09-018 | replace-dependencies command domain（002-E） | closed replace-dependencies 命令 → frozen 命令 | `DEPENDENCY_INVALID` | focused `FX-ITEM-09-017`；后继 002 persist | replace-deps `1` |
| CTR-ITEM-09-019 | start-node command domain（002-F） | closed start-node 命令 → frozen 命令 | `DEPENDENCY_INVALID` | focused `FX-ITEM-09-018`；后继 002 persist | start-node `1` |
| CTR-ITEM-09-020 | complete-node command domain（002-G） | closed complete-node 命令 → frozen 命令 | `DEPENDENCY_INVALID` | focused `FX-ITEM-09-019`；后继 002 persist | complete-node `1` |
| CTR-ITEM-09-021 | fail-node command domain（002-H） | closed fail-node 命令 → frozen 命令 | `DEPENDENCY_INVALID` | focused `FX-ITEM-09-020`；后继 002 persist / cancel | fail-node `1` |
| CTR-ITEM-09-022 | cancel-node command domain（002-I） | closed cancel-node 命令 → frozen 命令 | `DEPENDENCY_INVALID` | focused `FX-ITEM-09-021`；后继 cancel-board / persist | cancel-node `1` |
| CTR-ITEM-09-023 | cancel-board command domain（002-J） | closed cancel-board 命令 → frozen 命令 | `DEPENDENCY_INVALID` | focused `FX-ITEM-09-022`；后继 002 persist | cancel-board `1` |
| CTR-ITEM-09-024 | plan graph size domain（003-A） | closed `{ nodes, dependencies }` → frozen counts | `PLAN_TOO_LARGE`、`PLAN_INVALID` | focused `FX-ITEM-09-023`；后继 003 ingest | size `1` |
| CTR-ITEM-09-025 | listNodes states filter domain（002-K） | closed `{ states }` → unique NodeState[] | `LIMIT_INVALID` | focused `FX-ITEM-09-024`；后继 002-L | states `1` |
| CTR-ITEM-09-026 | Goal outcome domain（011-A） | closed `{ outcome }` → frozen outcome | `GOAL_INVALID` | focused `FX-ITEM-09-025`；后继 011 setGoal | outcome `1` |
| CTR-ITEM-09-027 | Goal closed types domain（011-B） | closed `{ constraints, verification, budgetCeiling? }` | `GOAL_CONSTRAINT_INVALID`、`GOAL_INVALID`、`GOAL_BUDGET_INVALID` | focused `FX-ITEM-09-026`；后继 011 setGoal | closed-types `1` |
| CTR-ITEM-09-028 | setGoal 信封 domain（011-C） | closed SetGoalCommand → frozen 信封 | `GOAL_INVALID`、`GOAL_CONSTRAINT_INVALID`、`GOAL_BUDGET_INVALID` | focused `FX-ITEM-09-027`；后继 persist | setGoal `1` |
| CTR-ITEM-09-029 | clearGoal 信封 domain（011-D） | closed ClearGoalCommand → frozen 信封 | `GOAL_INVALID` | focused `FX-ITEM-09-028`；后继 persist | clearGoal `1` |
| CTR-ITEM-09-030 | Goal legacy persist-intent validator（011-E） | closed `{ command, envelope }` | kind/codec/legacy fingerprint + frozen persistIntent | `GOAL_INVALID`、`GOAL_CONSTRAINT_INVALID`、`GOAL_BUDGET_INVALID` | focused `FX-ITEM-09-029`；CTR-041 consumer/adoption；persist-intent `1` |
| CTR-ITEM-09-031 | Goal mutation consumer（011-F；legacy CAS evidence retained） | injected Board application + 011-E 输入 | authoritative `BoardMutationReceipt` | 011-E + CTR-041 mutation codes | `FX-ITEM-09-030/040`；consumer `1` |
| CTR-ITEM-09-032 | Goal query consumer（011-G；legacy exact-read retained） | closed injected Board query + exact boardRef | authoritative Goal或原 legacy persistIntent，均write=0 | `GOAL_INVALID`、`GOAL_NOT_SET`、`BOARD_NOT_FOUND`及CTR-041 safe read codes | `FX-ITEM-09-031/040`；consumer `1` |
| CTR-ITEM-09-033 | plan graph drafts domain（003-B） | closed `{ nodes, dependencies }` → frozen draft 图 | `PLAN_TOO_LARGE`、`PLAN_INVALID`、`DEPENDENCY_INVALID`、`BOARD_CYCLE` | focused `FX-ITEM-09-032`；后继 ingest runRef | drafts `1` |
| CTR-ITEM-09-034 | plan ingest runRef domain（003-C） | closed `{ nodes, dependencies, runRef }` → frozen 图 + runRef | `PLAN_INVALID` 及 003-B 原样码 | focused `FX-ITEM-09-033`；后继 turnRef | ingest-run `1` |
| CTR-ITEM-09-035 | plan ingest turnRef domain（003-D） | closed `{ nodes, dependencies, runRef, turnRef }` → frozen 图 + runRef + turnRef | `PLAN_INVALID` 及 003-C 原样码 | focused `FX-ITEM-09-034`；后继 planResourceRef | ingest-turn `1` |
| CTR-ITEM-09-036 | plan ingest planResourceRef domain（003-E） | closed `{ nodes, dependencies, runRef, turnRef, planResourceRef }` → frozen 图 + runRef + turnRef + planResourceRef | `PLAN_INVALID` 及 003-D 原样码 | focused `FX-ITEM-09-035`；后继 failurePolicy / 003-F | ingest-resource `1` |
| CTR-ITEM-09-037 | plan ingest failurePolicy domain（003-F） | closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy }` → frozen 图 + runRef + turnRef + planResourceRef + failurePolicy | `PLAN_INVALID`、`FAILURE_POLICY_INVALID` 及 003-E 原样码 | focused `FX-ITEM-09-036`；后继 003-G | ingest-policy `1` |
| CTR-ITEM-09-038 | plan ingest idempotencyKey domain（003-G） | closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey }` → frozen 图 + runRef + turnRef + planResourceRef + failurePolicy + idempotencyKey | `PLAN_INVALID` 及 003-F 原样码 | focused `FX-ITEM-09-037`；后继 planHash / budget / persist | ingest-idempotency `1` |
| CTR-ITEM-09-039 | listNodes 002-K+boardRef domain（002-L） | closed `{ states, boardRef }` → frozen 002-K 成功值 + ExactRef `"task-board"` | `LIMIT_INVALID` 及 002-K 原样码 | focused `FX-ITEM-09-038`；后继 002-M / afterCursor / persist | list-board-ref `1` |
| CTR-ITEM-09-040 | listNodes 002-L+limit domain（002-M） | closed `{ states, boardRef, limit }` → frozen 002-L 成功值 + `limit` | `LIMIT_INVALID` 及 002-L / 001-B 原样码 | focused `FX-ITEM-09-039`；后继 afterCursor / persist | list-limit `1` |
| CTR-ITEM-09-041 | internal `createTaskBoardApplicationV1` + sole codec + Run read / local verified-event structural Ports | owner-bound deps + frozen status-union create/mutate/mutateGoal/query/subscribe；32/64 aggregate、1MiB wire、16KiB payload | one authoritative snapshot CAS + retained fact；post-CAS opaque cursor；snapshot/page/events | Domain codes、`BOARD_LIMIT_EXCEEDED`、Board revision/migration/corrupt、idempotency、cursor/event/reconcile/Clock及注入Port safe codes | `FX-ITEM-09-040`；011-F/G、后继 Plan/Recovery/foreign adapter composition；application/codec/snapshot/fact/node-page-cursor/payload/local seam `1` |
| CTR-ITEM-09-042 | source-internal `taskboard/core/index.ts` | 既有 Domain/Application/Port 输入 | 既有函数/类型/错误；只改 specifier | 不新增产品错误码 | item-09/p0 topology；无 public；topology `1` |
| CTR-ITEM-09-043 | `TaskPlanner` strategy Port | confirmed executable Goal binding + exact Run/Context/Capability/Budget + frozen strategy receipt | bounded TaskBoard proposal；无 Goal/Board write | `TASK_PLANNER_INPUT_INVALID`、`TASK_PLANNER_GOAL_NOT_EXECUTABLE`、`TASK_PLANNER_UNAVAILABLE`、`TASK_PLAN_INVALID`、`TASK_PLAN_TOO_LARGE` | standard + custom planner conformance；ITEM-09 Board ingestion；strategy `1` |
| CTR-ITEM-09-044 | long-horizon Goal authority + exact execution binding | exact Goal/Contract/frontier/claim/run/evidence/completion operations | bounded snapshots/receipts；TaskBoard只存 exact binding projection | `GOAL_AUTHORITY_UNAVAILABLE`、`GOAL_REF_STALE`、`GOAL_NOT_EXECUTABLE`、`GOAL_NEEDS_REVALIDATION`、`GOAL_DECISION_REQUIRED`、`GOAL_COMPLETION_UNKNOWN` | GoalBoard adapter + App-local authority conformance；goal protocol `1` |
| CTR-ITEM-09-045 | `GoalPlanner` strategy Port | accepted/abstract Goal + exact Contract/context/coverage/method refs + frozen strategy receipt | GoalBoard tree/relation/dependency/coverage/decision proposal；无 authority/Task/Run write | `GOAL_PLANNER_INPUT_INVALID`、`GOAL_PLANNER_UNAVAILABLE`、`GOAL_PLAN_INVALID`、`GOAL_PLAN_DECISION_REQUIRED` | standard + custom GoalPlanner conformance；Goal authority consumer；strategy `1` |
| CTR-ITEM-09-046 | plan ingest planHash domain（003-H） | closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash }` → frozen 003-G 成功值 + identity `planHash` | `PLAN_INVALID` 及 003-G 原样码 | focused `FX-ITEM-09-041`；后继 budget / persist / digest tag | ingest-hash `1` |
| CTR-ITEM-09-047 | plan ingest budget domain（003-I） | closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget }` → frozen 003-H 成功值 + AgentBudget | `PLAN_INVALID` 及 003-H 原样码 | focused `FX-ITEM-09-042`；后继 boardRef / persist / digest tag | ingest-budget `1` |
| CTR-ITEM-09-048 | listNodes 002-M+afterCursor domain（002-N） | closed `{ states, boardRef, limit, afterCursor }` → frozen 002-M 成功值 + identity `afterCursor` | `LIMIT_INVALID` 及 002-M 原样码 | focused `FX-ITEM-09-043`；后继 persist / digest tag | list-cursor `1` |
| CTR-ITEM-09-049 | plan ingest boardRef domain（003-J） | closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef }` → frozen 003-I 成功值 + ExactRef `"task-board"` | `PLAN_INVALID` 及 003-I 原样码 | focused `FX-ITEM-09-044`；后继 expectedBoardRevision / persist / digest tag | ingest-board-ref `1` |
| CTR-ITEM-09-050 | plan ingest expectedBoardRevision domain（003-K） | closed `{ nodes, dependencies, runRef, turnRef, planResourceRef, failurePolicy, idempotencyKey, planHash, budget, boardRef, expectedBoardRevision }` → frozen 003-J 成功值 + revision | `PLAN_INVALID` 及 003-J 原样码 | focused `FX-ITEM-09-045`；后继 persist / digest tag | ingest-revision `1` |
| CTR-ITEM-09-051 | subscribe bufferSize domain（002-P） | closed `{ bufferSize }` → frozen `{ bufferSize }` integer 1..256 非 `-0` | `SUBSCRIPTION_INVALID` | focused `FX-ITEM-09-046`；后继 boardRef / afterCursor / signal | subscribe-buffer `1` |
| CTR-ITEM-09-052 | subscribe 002-P+boardRef domain（002-Q） | closed `{ bufferSize, boardRef }` → frozen 002-P 成功值 + ExactRef `"task-board"` | `SUBSCRIPTION_INVALID` 及 002-P 原样码 | focused `FX-ITEM-09-047`；后继 afterCursor / signal | subscribe-board-ref `1` |
| CTR-ITEM-09-053 | subscribe 002-Q+afterCursor domain（002-R） | closed `{ bufferSize, boardRef, afterCursor }` → frozen 002-Q 成功值 + identity `afterCursor` | `SUBSCRIPTION_INVALID` 及 002-Q 原样码 | focused `FX-ITEM-09-048`；后继 signal / persist | subscribe-cursor `1` |

## 3. DAG and failure algorithm

- Node 只有所有 dependency=`succeeded` 且 parent允许时为 `ready`。Cycle、自依赖、悬空 ref、重复 node identity使整个 mutation失败。
- 每个 Plan snapshot 必填一个 `DependencyFailurePolicy`；缺失不是默认猜测，返回 `FAILURE_POLICY_INVALID`。
- `fail-dependents`：尚未 terminal 的传递 dependent 原子标 `failed(upstream-failed)`；Board=`failed`。
- `cancel-dependents`：尚未开始的传递 dependent 原子标 `cancelled(upstream-cancelled)`；正在执行的节点发 cancel request，由 ITEM-08 terminal fact决定；Board最终 failed/cancelled按 root outcome。
- `block-dependents`：未满足依赖的节点标 `blocked`、不调度；Board=`blocked`，只能显式 plan mutation替换依赖或取消，不能自动跳过。
- Board=`succeeded` 仅当全部非可选 nodes succeeded；任一 failed→failed，全部可取消路径取消且无failed→cancelled。

## 4. Mode and transport contract

```ts
interface ModeDispatchCounters {
  modelTransportDispatches: number;
  fileMutationDispatches: number;
  commandDispatches: number;
  toolNetworkEffectDispatches: number;
  otherExternalEffectDispatches: number;
}

interface ModeProfile<M extends ExecutionMode | ExperimentalExecutionMode> {
  readonly schemaVersion: M extends ExecutionMode ? 1 : 0;
  readonly mode: M;
  readonly allowedCapabilities: readonly ExactRef<"capability">[];
  readonly deniedEffectClasses: readonly ("mutating_local" | "mutating_external" | "user_visible_effect" | "unknown")[];
  readonly hostCeilingFingerprint: string;
  readonly policyFingerprint: string;
  readonly parentCeilingFingerprint?: string;
  readonly profileDigest: string;
}

interface P0ModeProfileResolver {
  resolve(input: Readonly<{
    mode: ExecutionMode;
    runRef: ExactRef<"agent-run">;
    hostCeilingRef: ExactRef<"capability-receipt">;
    policyReceiptRef: ExactRef<"policy-receipt">;
  }>): Promise<ModeProfile<ExecutionMode>>;
}

/** P1 independent export；不扩展 P0 resolver input union。 */
interface ExperimentalModeProfileResolver {
  resolve(input: Readonly<{
    mode: ExperimentalExecutionMode;
    runRef: ExactRef<"agent-run">;
    safeReadAllowlist?: readonly ExactRef<"capability">[];
    diagnosticAllowlist?: readonly ExactRef<"capability">[];
    hostCeilingRef: ExactRef<"capability-receipt">;
    policyReceiptRef: ExactRef<"policy-receipt">;
    parentCeilingRef?: ExactRef<"capability-receipt">;
  }>): Promise<ModeProfile<ExperimentalExecutionMode>>;
}
```

- `plan` 允许 read/search/ask capability与 ITEM-03 Provider model transport。后者仍受 model network policy，但不授予 Agent network Tool。
- `plan` 下 canonical Effect class `mutating_local | mutating_external | user_visible_effect | unknown` 全部 deny；`safe_read` 也须通过 Policy。File mutation、command、Tool/Host network、other external counters在 Exit Plan前必须为0。
- `build` 只允许“请求”能力，仍与 ITEM-12 sandbox/approval/hard deny 求交。
- P0 resolver 对 `ask/debug` 输入按 unknown discriminant 在 durable write/dispatch 前拒绝；它既不解析也不 fallback。P0 Domain `classifyP0ExecutionModeV1({ mode })` 只接受 `plan|build`；缺字段、extra-key、未知字面（含 `ask|debug`）一律 `MODE_UNAVAILABLE`。本切片不发明 `MODE_INVALID`，也不做 Host/Policy 求交。
- P1 CTR-ITEM-09-007：`ask` 仅允许 policy-approved `safe_read`；`debug` 仅允许 exact diagnostic allowlist。两者都不能授予 mutation/network/root；effective profile仍与 Host/Policy/parent ceiling取交集。

## 5. Exit Plan atomicity

`prepareExitPlan` 创建 `kind="confirmation"` 的 Pending，fingerprint绑定 Runtime-derived owner、session、Run、Plan exact ref/fingerprint、current PolicyReceipt fingerprint、target build、expiry。Expiry固定使 Pending=`expired`，Run保持 plan，不自动 reprepare。

`commitExitPlan` 仅接受 matching resolved confirmation receipt。消费 response、CAS Run mode、写 transition receipt 与 retained transition fact 是一个 authoritative transaction；canonical event append 后置幂等补齐，不得称为同一物理 transaction。任一 mismatch/已消费/过期时全部不变。ModeTransitionReceipt 单次可被 ITEM-07 continue consume，重启不复活 grant。

## 6. Versioning

Node/Board state、failure policy、readiness、Plan transport分类、Exit Plan fingerprint/atomicity变化是 breaking。新增可选 Board summary字段可兼容。P1 Ask/Debug 与 Todo surface必须在明确稳定升级前保持独立 export/version；不得把 experimental discriminant 加回 P0 `ExecutionMode` union。

## 7. 双层 Planner Contract

### CTR-ITEM-09-043 — TaskPlanner

`TaskPlanner` 只回答“为了推进这个已经确认、可执行的 Goal leaf，这一轮要创建哪些 Task 和依赖”。输入必须绑定同一 authority 的 exact `goalRef`、accepted `goalContractRef`/digest、`definition=accepted`、`decomposition=closed_leaf`、`validity=valid`、`fulfillment=unmet`，以及 exact Run、ContextPack、Capability truth、预算与 `taskboard-plan-ingestion` strategy resolution receipt。

输出 `TaskBoardProposalV1` 只含有界 `TaskNodeDraft[]`、`DependencyDraft[]`、failure policy、Goal output/criterion coverage、安全摘要、proposal digest 与 strategy receipt ref。输出不得含 Candidate Goal、Goal relation、Goal decision、raw prompt/context或任何 Store/TaskBoard handle。TaskBoard owner重新执行 closed decode、32/64/wire/payload/权限预算门后才可 CAS；planner 返回成功不等于 Board 已创建。

父/abstract/compound/invalidated/satisfied Goal、stale Contract、authority unavailable、Goal 与 Run owner不匹配时 proposal count=0。TaskPlanner不能为了完成拆分而改变 Goal scope/acceptance；发现缺口时返回 `TASK_PLANNER_GOAL_NOT_EXECUTABLE`并携带有界 `goalProposalRequired=true`，交回 GoalPlanner。

### CTR-ITEM-09-044 — Goal authority 与 GoalExecutionBinding

长期 Goal 是独立 exact aggregate，不是 `TaskNode`、Board-local `GoalSpec`、Artifact 或 Session。最小 snapshot 保留四条独立状态轴：definition `draft|accepted`、decomposition `abstract|frontier_open|closed_leaf|closed_compound`、validity `valid|needs_revalidation|invalidated`、fulfillment `unmet|satisfied`；accepted Contract 变化创建新 Goal并以 audited semantic relation连接历史，不原地改写含义。

`GoalAuthorityPortV1` 的能力闭集为：exact read；读取 role-specific executable frontier；提交 Goal tree/relation/risk/rewire proposal；claim/renew/release一个 leaf；报告 Run/Evidence/Review refs；请求 completion check。Runtime audience不能调用 accept/decide/force-complete。每个 mutation返回 exact authority receipt；Prologue不得读取 adapter repository、GoalBoard SQLite、裸路径或管理凭据。

`GoalExecutionBindingV1` 绑定 exact `goalRef`、`goalContractRef`/digest、authority receipt、可选 claim/run refs、TaskBoard/Run owner与 revalidation state。TaskBoard只持有这份投影；Goal authority是唯一 Goal writer。restart只读取 exact binding/receipt；stale、needs-revalidation、invalidated、authority unavailable或completion unknown时停止新 Task/child并显式返回稳定错误，不追 latest、不降级到 Board-local Goal。

### CTR-ITEM-09-045 — GoalPlanner

`GoalPlanner` 只回答“这个长期 Goal 应如何形成可理解、可验证、可依赖排序的 GoalBoard”。输入为 accepted/abstract Goal、exact Contract、已有 Goal tree snapshot、known-requirement coverage、context/source refs、planning method refs、风险/政策摘要与 frozen `goal-planner` strategy receipt。

输出 `GoalBoardProposalV1` 包含 Candidate child Goals、`part_of|depends_on|conflicts_with|mitigates` 等关系 proposal、coverage disposition、open questions、risks、decision/rewire requests、leaf readiness与 proposal digest。它不含 `TaskNodeDraft`、Agent/Session/Run command或 authority write handle。Goal authority重新验证并取得所需用户决定后才形成 committed GoalBoard；planner 不能用 `user_confirmed=true` 或同义字段自证确认。

GoalPlanner 与 TaskPlanner 的 handoff 只发生在 authority 已确认一个 `closed_leaf + valid + unmet` Goal后。Task execution发现 scope/acceptance/上游语义变化时生成 Candidate Goal/rewire proposal返回 GoalPlanner，不允许 TaskPlanner直接扩大 Goal。GoalPlanner不能以生成 Task 代替关闭分解，TaskPlanner不能以 Task terminal代替 Goal completion check。
