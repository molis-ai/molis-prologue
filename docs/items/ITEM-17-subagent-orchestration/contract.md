# ITEM-17 Subagent 与编排 Contract

Contract version：1。公开入口为 runtime.agent.spawnSubagent、listSubagents、cancelSubagent；P1 Worker/Branch/Synthesis 通过同一子路径扩展。

## CTR-ITEM-17-001 Spawn 输入

    interface SpawnSubagentInput {
      parentSessionRef: ExactRef<"session">;
      parentOperationRef: ExactRef<"operation">;
      assignmentRef: ExactRef<"task-assignment">;
      characterRef?: ExactRef<"character">; // leftover 钉闭集 { kind, id, revision }；kind==="character"；spawn character 信封 P0 Domain validateSubagentSpawnCharacterV1：闭集恰好 SPAWN 五键 + characterRef。必须抽出 SPAWN 五键。不得把 characterRef 喂给 SPAWN。禁止独立 { characterRef }。缺 characterRef 不得退回 SPAWN。refinement extra。TONE+characterRef 信封 P0 Domain validateSubagentSpawnJoinV1：闭集恰好 TONE 六键 + characterRef。JOIN 抽出 TONE，不是 wrapping CHAR leftover-pin refinement。必须抽出 TONE 六键调用 validateSubagentSpawnToneV1，不得把 characterRef 喂给 TONE。禁止独立 { characterRef }。禁止抽出 CHAR。禁止 wrapping CHAR leftover-pin refinement。禁止 dual-required。缺 characterRef 不得退回 TONE。modelResolution extra
      modelResolution?: ExactModelSelection; // extra；ExactModelSelection 无 leftover 可钉闭集；禁止 leftover 钉
      toolAllowlist?: readonly ExactRef<"tool">[]; // extra；数组界未写；禁止 leftover 钉
      skillRefs?: readonly ExactRef<"skill">[]; // extra；数组界未写；禁止 leftover 钉
      permissionProfile?: PermissionProfileRef; // extra
      refinement?: "off" | "on"; // leftover 钉字面 off|on；spawn refinement 信封 P0 Domain validateSubagentSpawnToneV1：闭集恰好 SPAWN 五键 + refinement。必须抽出 SPAWN 五键。不得把 refinement 喂给 SPAWN。禁止独立 { refinement }。禁止抽出 CHAR。缺 refinement 不得退回 SPAWN。禁止实现 CTR-ITEM-17-016。characterRef extra 仍为 TONE extra；wrapping leftover 已由 001-JOIN 领取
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
      schemaVersion: 1; // leftover 钉数字 1；result envelope P0 Domain validateSubagentResultEnvelopeCoreV1：闭集恰好 { schemaVersion, childRef, assignmentRef, outcome }。必须抽出 { outcome } 调用 classifySubagentResultOutcomeV1。不得把 refs / schemaVersion 喂给 001-F。禁止独立 { outcome }。001-F 合法 { outcome } 对本刀非法
      childRef: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"
      assignmentRef: ExactRef<"task-assignment">; // leftover 钉闭集 { kind, id, revision }；kind==="task-assignment"
      outcome: "completed" | "failed" | "cancelled" | "reconciliation_required"; // P0 Domain classifySubagentResultOutcomeV1({ outcome })；未知字面 SUBAGENT_ASSIGNMENT_INVALID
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

Subagent snapshot、ParentLink/current permission relation、parent envelope、permission intersection、worker lease 与 synthesis ordering 均版本化。改变 authoritative child locator/current writer、放宽 child 可见上下文/权限、改变 attach/replace/restart、cancel propagation 或 reclaim 条件属于 breaking/security change。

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
  targets: readonly ExactRef<"session">[]; // leftover 钉 dense 1..8 unique by id；每员 ExactRef session；WaitInput targets 数组 P0 Domain validateWaitInputTargetsV1：闭集恰好 { targets }。禁止抽出 001-B。禁止 leftover 钉 timeoutMs / afterCursors
  afterCursors: Readonly<Record<string, string | undefined>>; // extra；Record 界未钉
  timeoutMs: number; // extra；合同无 max，禁止 leftover 钉；0 = immediate snapshot 不解本刀
  signal?: AbortSignal; // extra
}
interface WaitTargetSnapshot {
  sessionRef: ExactRef<"session">;
  cursor?: string;
  state: "running" | "waiting" | "terminal" | "unavailable"; // P0 Domain classifyWaitTargetStateV1({ state })；未知字面 SUBAGENT_ASSIGNMENT_INVALID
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
  sourceSessionRef: ExactRef<"session">; // leftover 钉闭集 { kind, id, revision }；kind==="session"；Session fork 核心信封 P0 Domain validateSessionForkCommandCoreV1：闭集恰好 { sourceSessionRef, contextInheritance, idempotencyKey }。禁止独立 { sourceSessionRef }。禁止抽出 INTENT。禁止 leftover 钉 all|anchored。anchorEventRef leftover 已由 001-ANCHOR 验收
  anchorEventRef?: ExactRef<"event">; // leftover 钉闭集 { kind, id, revision }；kind==="event"；Session fork anchorEventRef 信封 P0 Domain validateSessionForkCommandAnchorV1：闭集恰好 FORK 三键 + anchorEventRef。必须抽出 FORK 三键。不得把 anchorEventRef 喂给 FORK。禁止独立 { anchorEventRef }。缺 anchorEventRef 不得退回 FORK。禁止 leftover 钉 all|anchored。不解 P1 继承
  contextInheritance: ContextInheritance; // leftover 钉字面 "none"；all / anchored / 未知字面 SUBAGENT_ASSIGNMENT_INVALID。不另建 classify。不解 P1 继承
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
}
interface SessionOrchestrationFacade {
  list(input: SessionOrchestrationQuery): Promise<SessionOrchestrationPage>;
  create(input: SessionCreateCommand): Promise<SessionOrchestrationReceipt>;
  fork(input: SessionForkCommand): Promise<SessionOrchestrationReceipt>;
  archive(input: SessionArchiveCommand): Promise<SessionOrchestrationReceipt>;
}
```

P0 `session-fork` 只支持 `contextInheritance="none"`；`all/anchored` 与 safe-ref 继承是 P1。Fork 只复制冻结 anchor 之前的 committed history、被授权的 safe refs 与 execution-profile ceiling。Running Turn、unresolved Pending、one-shot grant、secret/credential、root capability、unknown Effect 和 executable attachment 永不继承。`all` 表示全部已提交且仍获授权的历史，不是安全能力全量复制；`anchored` 缺 anchor 或 cursor gap 时整体 fail closed。该 facade 只编排 ITEM-04 Session service；ITEM-14 只拥有系统 Tool adapter。跨执行位置 handoff 是 ITEM-26 P2 语义，不得与 Fork 或 ITEM-29 responsibility delivery 混合。

## CTR-ITEM-17-018 Child permission-current ownership（owner boundary frozen；exact surface blocked）

**唯一 locator / owner：** child/Subagent 可执行 context 的 authoritative locator与mutable state owner固定为 `ExactRef<"subagent-run">`。一个child context恰有一个current `ExactRef<"permission-snapshot">`，且这条binding只能内嵌在同一`subagent-run` aggregate/mutation owner中。`childSessionRef`、`childOperationRef`、Task assignment、result/event/receipt、ITEM-12 content row/reference edge，以及未来可能存在的child `agent-run`均不是current writer；若child loop需要独立`agent-run`，它只能由accepted一对一映射消费本binding，不能再持有current ref或从live latest恢复。

**ParentLink：** `ParentLink` 是随`subagent-run`首次durable commit后不可替换的parent/task lineage，不是permission content、composition receipt或第二current relation。它必须让owner在不扫描TaskBoard/event/latest的前提下定位authoritative parent execution context；当前候选字段只有`parentSessionRef/parentOperationRef/assignmentRef`，尚不能证明root `agent-run`或未来parent `subagent-run` locator，因此exact schema/映射仍blocked。实现不得从Adeptify `parentNodeId/origin:planned_child`、同Session、Operation latest或assignment反推出缺失locator。

**Attach precondition：** ITEM-17不签发、解析或重算permission aggregate。initial attach与显式narrowing replace只可消费source owner已验证的四组事实：(1) authoritative parent current owner冻结并经ITEM-12复验的parent snapshot `ref + hash`；(2) ITEM-07 authoritative composition中与同一ParentLink/assignment绑定的child requested narrowing；(3) ITEM-12已发布、完整性/source/subset preflight通过，且stored parent lineage exact等于前述`ref + hash`的candidate；(4) observed `subagent-run` state/current relation。caller hash、profile名、rule-set fingerprint、PolicyReceipt、approval/fence/lease或live latest均不满足前置。相等subset可接受，任一维扩大必须在child可执行、Session/Operation claim或Effect之前原子拒绝；exact aggregate source/cardinality仍归ITEM-07/12/20，不在本Contract猜测。

**CAS / relation revision：** initial attach必须与child首次可执行state及immutable ParentLink在同一`subagent-run` owner CAS中线性化；可以存在published但未attach的historical candidate，但不能存在可claim/execute且无current binding的child。replace只允许owner Contract未来明确的显式narrowing/recomposition boundary，同时核对observed child state revision与独立permission relation revision；一个winner原子换ref并只推进relation revision，loser零写且不得silent rebase。无关queue/claim/wait/control/result mutation不推进relation revision。initial数值、上限、wire shape与replace lifecycle eligibility尚未冻结。

**Replay / restart：** same idempotency identity与same canonical binding input只inspect/replay原winner；同key异input冲突。commit后response loss与Runtime restart只从exact `subagent-run` durable state及其同owner mutation fact恢复current ref、relation revision与ParentLink。恢复时ITEM-12 latest/list、content edge、ITEM-07 receipt、ITEM-04 Operation/journal、Character/Skill live registry读取均为零；source/Host在每次use仍由ITEM-12重验，失败不能令ITEM-17自动选另一个candidate或改写current。

**ITEM-12 read / bounded lineage：** ITEM-17必须给ITEM-12一个只读、owner-derived、exact-child current-binding view；before/after读取必须返回同一child locator、current ref与relation revision，任一missing/change/replace都fail closed。该view无attach/replace/list/latest/repository/owner override。P0沿既有`spawn depth=1`只允许`child subagent-run → root agent-run`一条parent edge；cycle、第二parent或更深lineage fail closed。P1 nested child的exact depth/total-node/overflow semantics未accepted，不能借Adeptify无hop bound的TaskBoard traversal补猜。

**Precise accepted unblock：** 当前只冻结上述owner与不变量；现有`SubagentSnapshot`/`PreparedSubagent`/`ParentLink` shape不能作为permission-current implementation source。ITEM-07当前source已把root `AgentResolutionReceipt.ref`收敛为composition locator，receipt不含candidate/current，但其WO仍是`incomplete/blocked`；进入exact child Contract前仍必须依次accepted：(a) ITEM-07 child requested-narrowing composition binding exact关联ParentLink/assignment；(b) ITEM-08 exact root current read；(c) ITEM-17让ParentLink exact定位authoritative parent context；(d) ITEM-08/17 child `agent-run`存在性、一对一生命周期与startup eligibility，明确只有`subagent-run`写current；(e) ITEM-20逐mode INLINE/FORK/finite/standalone locator与owner；(f) ITEM-12 exact before/after read Port和expected lifecycle stale error；(g) 如启用P1 nested child，由ITEM-17另行冻结bounds/cycle/overflow。完成前不得冻结DTO/Port版本、stable errors、codec、relation revision数值范围、fixture、产品文件allowlist或test argv。

## CTR-ITEM-17-019 Worker lease-state domain（001-A）

`WO-ITEM-17-001-A` 已验收 `classifyWorkerLeaseStateV1` 的三字面。不实现 lease persist 或 fence。

- **Surface：** `packages/sdk/src/subagent/core/domain/lease-state.ts#classifyWorkerLeaseStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-013`。后继 006 worker lease。
- **版本：** `1`。lease persist/fence/001 整页进入本切片为 breaking。

## CTR-ITEM-17-020 Wait target-state domain（001-B）

`WO-ITEM-17-001-B` 已验收 `classifyWaitTargetStateV1` 的四字面。不实现 wait I/O 或 cursor。

- **Surface：** `packages/sdk/src/subagent/core/domain/wait-target-state.ts#classifyWaitTargetStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-014`。后继 015 wait。
- **版本：** `1`。wait I/O/cursor/001 整页进入本切片为 breaking。

## CTR-ITEM-17-021 Synthesis policy domain（001-C）

`WO-ITEM-17-001-C` 已验收 `classifySynthesisPolicyV1` 的三字面。不实现 synthesis I/O 或 board。

- **Surface：** `packages/sdk/src/subagent/core/domain/synthesis-policy.ts#classifySynthesisPolicyV1`。无 public export。
- **输入 / 输出：** closed `{ policy }` → frozen `{ policy }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-015`。后继 013 synthesis。
- **版本：** `1`。synthesis I/O/board/001 整页进入本切片为 breaking。

## CTR-ITEM-17-022 Intervention permission-impact domain（001-D）

`WO-ITEM-17-001-D` 已验收 `classifyInterventionPermissionImpactV1` 的二字面。不实现 intervention persist 或 fingerprint。

- **Surface：** `packages/sdk/src/subagent/core/domain/permission-impact.ts#classifyInterventionPermissionImpactV1`。无 public export。
- **输入 / 输出：** closed `{ permissionImpact }` → frozen `{ permissionImpact }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-016`。后继 011 intervention。
- **版本：** `1`。persist/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-17-023 Branch state domain（001-E）

`WO-ITEM-17-001-E` 已验收 `classifyBranchStateV1` 的三字面。不实现 promote 或 persist。

- **Surface：** `packages/sdk/src/subagent/core/domain/branch-state.ts#classifyBranchStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-017`。后继 012 branch。
- **版本：** `1`。promote/persist/001 整页进入本切片为 breaking。

## CTR-ITEM-17-024 Subagent result-outcome domain（001-F）

`WO-ITEM-17-001-F` 已验收 `classifySubagentResultOutcomeV1` 的四字面。不实现 envelope persist 或 redaction。

- **Surface：** `packages/sdk/src/subagent/core/domain/result-outcome.ts#classifySubagentResultOutcomeV1`。无 public export。
- **输入 / 输出：** closed `{ outcome }` → frozen `{ outcome }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-018`。后继 005 parent result。
- **版本：** `1`。persist/redaction/001 整页进入本切片为 breaking。

## CTR-ITEM-17-025 Synthesis result-state domain（001-G）

`WO-ITEM-17-001-G` 已验收 `classifySynthesisResultStateV1` 的三字面。不实现 synthesis I/O 或 board。

- **Surface：** `packages/sdk/src/subagent/core/domain/synthesis-result-state.ts#classifySynthesisResultStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-019`。后继 013 synthesis。
- **版本：** `1`。synthesis I/O/board/001 整页进入本切片为 breaking。

## CTR-ITEM-17-026 ParentLink domain（001-LINK）

`WO-ITEM-17-001-LINK` 冻结 `validateParentLinkV1`：闭集 `ParentLink` → 冻结三 ref。不 persist。不发明 fingerprint tag。

- **Surface：** `packages/sdk/src/subagent/core/domain/parent-link.ts#validateParentLinkV1`。无 public export。
- **输入 / 输出：** closed `{ parentSessionRef, parentOperationRef, assignmentRef }` → frozen 三 ref。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。不发 `SUBAGENT_BUDGET_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-020`。001-G 回归。不要冻 001 整页。
- **版本：** `1`。spawn / budget / fingerprint / 标 001 ready 为 breaking。

## CTR-ITEM-17-027 Spawn depth/concurrency domain（001-FANOUT）

`WO-ITEM-17-001-FANOUT` 冻结 `validateSpawnFanoutV1`：闭集 `{ parentDepth, activeChildCount }` → P0 depth=1、concurrent=8。不 persist。不算 SHA。不解 budget。

- **Surface：** `packages/sdk/src/subagent/core/domain/spawn-fanout.ts#validateSpawnFanoutV1`。无 public export。
- **输入 / 输出：** closed `{ parentDepth, activeChildCount }` → frozen `{ parentDepth:0, activeChildCount, maxDepth:1, maxConcurrent:8 }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。不发 `SUBAGENT_BUDGET_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-021`。001-LINK 回归。不要冻 001 整页。
- **版本：** `1`。spawn persist / budget / fingerprint / 标 001 ready 为 breaking。

## CTR-ITEM-17-028 SubagentBudget domain（001-BUDGET）

`WO-ITEM-17-001-BUDGET` 冻结 `validateSubagentBudgetV1`：闭集四键正安全整数。不 persist。不算 SHA。不解 spawn persist。

- **Surface：** `packages/sdk/src/subagent/core/domain/budget.ts#validateSubagentBudgetV1`。无 public export。
- **输入 / 输出：** closed `{ maxTurns, maxModelTokens, maxToolCalls, maxDurationMs }` → frozen 四元组。
- **稳定错误：** `SUBAGENT_BUDGET_INVALID`。不发 `SUBAGENT_ASSIGNMENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-022`。001-FANOUT 回归。不要冻 001 整页。
- **版本：** `1`。spawn persist / fingerprint / 标 001 ready 为 breaking。

## CTR-ITEM-17-029 spawn 信封 domain（001-SPAWN）

`WO-ITEM-17-001-SPAWN` 冻结 `prepareSubagentSpawnV1`：CTR-001 必填五键信封。必须调用 LINK / BUDGET。不 persist。不发明 kind/codec/tag。

- **Surface：** `packages/sdk/src/subagent/core/domain/spawn.ts#prepareSubagentSpawnV1`。无 public export。
- **输入 / 输出：** closed `{ parentSessionRef, parentOperationRef, assignmentRef, budget, idempotencyKey }` → frozen `{ parentLink, budget, idempotencyKey }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`、`SUBAGENT_BUDGET_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-023`。001-BUDGET 回归。后继 persist。不要冻 001 整页。
- **版本：** `1`。persist / kind / codec / tag / journal / 标 001 ready 为 breaking。

## CTR-ITEM-17-030 spawn characterRef 信封 domain（001-CHAR）

`WO-ITEM-17-001-CHAR` 冻结 `validateSubagentSpawnCharacterV1`：闭集 SPAWN 五键 + `characterRef`。必须抽出 SPAWN 五键调用 `prepareSubagentSpawnV1`。`characterRef` leftover 钉 ExactRef `"character"`。`modelResolution` extra。`refinement` extra 仍为本刀 extra。JOIN 抽出 TONE，不是 wrapping CHAR leftover-pin refinement。不解 persist / tag。不调用 LINK / BUDGET。不发明 `SUBAGENT_CHARACTER_INVALID`。缺 `characterRef` 不得退回 SPAWN。

- **Surface：** `packages/sdk/src/subagent/core/domain/spawn-character.ts#validateSubagentSpawnCharacterV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ parentLink, budget, idempotencyKey, characterRef }`。前三键为 SPAWN frozen 成功值。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 SPAWN 原样码。本切片不发 `SUBAGENT_CHARACTER_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-024`。001-SPAWN 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / 独立 `{ characterRef }` / 整包喂 SPAWN / 缺 characterRef 退回 SPAWN / leftover 钉 refinement / 调用 LINK/BUDGET / 标 001 ready 为 breaking。

## CTR-ITEM-17-031 result envelope 核心信封 domain（001-RESULT）

`WO-ITEM-17-001-RESULT` 冻结 `validateSubagentResultEnvelopeCoreV1`：闭集 `{ schemaVersion, childRef, assignmentRef, outcome }`。必须抽出 `{ outcome }` 调用 `classifySubagentResultOutcomeV1`。`schemaVersion` leftover 钉数字 `1`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`assignmentRef` leftover 钉 ExactRef `"task-assignment"`。`evidenceRefs` / `resourceRefs` / `usage` extra。不解 persist / tag / 数组界。不调用 SPAWN / CHAR / LINK / BUDGET。不发明 `SUBAGENT_RESULT_INVALID`。001-F 合法 `{ outcome }` 对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/result-envelope.ts#validateSubagentResultEnvelopeCoreV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen `{ schemaVersion, childRef, assignmentRef, outcome }`。`outcome` 为 001-F frozen value。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 001-F 原样码。本切片不发 `SUBAGENT_RESULT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-025`。001-F 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / 独立 `{ outcome }` / 整包喂 001-F / leftover 钉数组界 / 调用 SPAWN/CHAR / 标 001 ready 为 breaking。

## CTR-ITEM-17-032 result commit 信封 domain（001-COMMIT）

`WO-ITEM-17-001-COMMIT` 冻结 `validateSubagentResultCommitCoreV1`：闭集 `{ childRef, expectedRevision, envelope }`。必须抽出 nested `envelope` 调用 `validateSubagentResultEnvelopeCoreV1`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`expectedRevision` leftover 钉正整数非 `-0`。`envelopeFingerprint` extra。不解 persist / tag / digest。不调用 001-F / SPAWN / CHAR。不发明 `SUBAGENT_COMMIT_INVALID`。RESULT 合法四键作为根对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/result-commit.ts#validateSubagentResultCommitCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen `{ childRef, expectedRevision, envelope }`。`envelope` 为 RESULT frozen 四键。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 RESULT 原样码。本切片不发 `SUBAGENT_COMMIT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-026`。001-RESULT 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 envelopeFingerprint identity / 独立 `{ envelope }` / 两键 `{ childRef, envelope }` / 整包喂 RESULT / 抽出 001-F / 调用 SPAWN/CHAR / 标 001 ready 为 breaking。

## CTR-ITEM-17-033 Subagent handle 核心信封 domain（001-HANDLE）

`WO-ITEM-17-001-HANDLE` 冻结 `validateSubagentHandleCoreV1`：闭集 `{ childRef, childSessionRef, assignmentRef, state, replayed }`。三枚 ExactRef leftover。`state` leftover 钉九字面。`replayed` leftover 钉 boolean。不解 persist / tag / 转移表。不调用 COMMIT / RESULT / SPAWN / CHAR。不发明 `SUBAGENT_HANDLE_INVALID`。COMMIT 合法三键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/handle-core.ts#validateSubagentHandleCoreV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen 同五键。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_HANDLE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-027`。不要冻 001 整页。
- **版本：** `1`。persist / tag / 独立 `{ childRef }` / 抽出 COMMIT / leftover 钉转移表 / 另建 classify / 标 001 ready 为 breaking。

### CTR-ITEM-17-034 spawn refinement 信封 domain（001-TONE）

`WO-ITEM-17-001-TONE` 冻结 `validateSubagentSpawnToneV1`：闭集 SPAWN 五键 + `refinement`。必须抽出 SPAWN 五键。`refinement` leftover 钉字面 `off|on`。`characterRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。`modelResolution` extra。不解 persist / tag / 016 编排。不调用 CHAR / LINK / BUDGET。不发明 `SUBAGENT_TONE_INVALID`。SPAWN 合法五键对本刀非法。CHAR 合法六键对本刀非法。缺 `refinement` 不得退回 SPAWN。

- **Surface：** `packages/sdk/src/subagent/core/domain/spawn-tone.ts#validateSubagentSpawnToneV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ parentLink, budget, idempotencyKey, refinement }`。`parentLink`/`budget`/`idempotencyKey` 为 SPAWN frozen 成功值。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 SPAWN 原样码。本切片不发 `SUBAGENT_TONE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-028`。001-SPAWN 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / 独立 `{ refinement }` / 整包喂 SPAWN / 缺 refinement 退回 SPAWN / 抽出 CHAR / leftover 钉 characterRef / 调用 LINK/BUDGET / 实现 016 / leftover 钉 modelResolution / 标 001 ready 为 breaking。

### CTR-ITEM-17-035 Subagent snapshot 核心信封 domain（001-SNAP）

`WO-ITEM-17-001-SNAP` 冻结 `validateSubagentSnapshotCoreV1`：闭集 `{ schemaVersion, ref, revision, state, childSessionRef, childOperationRef }`。`schemaVersion` leftover 钉数字 `1`。三枚 ExactRef leftover。`revision` leftover 钉正整数非 `-0`。`state` leftover 钉九字面。`parentLink` leftover 已由 001-TIE 领取。`budget` extra。不解 persist / tag / 转移表。不调用 HANDLE / LINK / BUDGET / SPAWN。不发明 `SUBAGENT_SNAPSHOT_INVALID`。HANDLE 合法五键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/snapshot-core.ts#validateSubagentSnapshotCoreV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen 同六键。`schemaVersion` 为 `1`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_SNAPSHOT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-029`。001-HANDLE 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / 独立 `{ ref }` / 抽出 HANDLE / leftover 钉转移表 / leftover 钉 digest / 抽出 LINK/BUDGET / 标 001 ready 为 breaking。

### CTR-ITEM-17-036 Subagent snapshot parentLink 信封 domain（001-TIE）

`WO-ITEM-17-001-TIE` 冻结 `validateSubagentSnapshotTieV1`：闭集 SNAP 六键 + `parentLink`。必须抽出 SNAP 六键。必须抽出 nested `parentLink` 调用 LINK。`budget` leftover 已由 001-QUOTA 领取。不解 persist / tag / digest。不调用 HANDLE / BUDGET / SPAWN。不发明 `SUBAGENT_TIE_INVALID`。SNAP 合法六键对本刀非法。缺 `parentLink` 不得退回 SNAP。

- **Surface：** `packages/sdk/src/subagent/core/domain/snapshot-tie.ts#validateSubagentSnapshotTieV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen SNAP 六键 + `parentLink`。前六键为 SNAP frozen 成功值。`parentLink` 为 LINK frozen 成功值。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 SNAP / LINK 原样码。本切片不发 `SUBAGENT_TIE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-030`。001-SNAP 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / 独立 `{ parentLink }` / 整包喂 SNAP / 缺 parentLink 退回 SNAP / 抽出 HANDLE/BUDGET/SPAWN / leftover 钉 digest / 标 001 ready 为 breaking。

### CTR-ITEM-17-037 Subagent snapshot budget 信封 domain（001-QUOTA）

`WO-ITEM-17-001-QUOTA` 冻结 `validateSubagentSnapshotQuotaV1`：闭集 TIE 七键 + `budget`。必须抽出 TIE 七键。必须抽出 nested `budget` 调用 BUDGET。`reservedUsage` extra。不解 persist / tag / digest。不调用 SNAP / LINK / HANDLE / SPAWN。不发明 `SUBAGENT_QUOTA_INVALID`。TIE 合法七键对本刀非法。缺 `budget` 不得退回 TIE。

- **Surface：** `packages/sdk/src/subagent/core/domain/snapshot-quota.ts#validateSubagentSnapshotQuotaV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen TIE 七键 + `budget`。前七键为 TIE frozen 成功值。`budget` 为 BUDGET frozen 成功值。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 TIE / BUDGET 原样码（含 `SUBAGENT_BUDGET_INVALID`）。本切片不发 `SUBAGENT_QUOTA_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-031`。001-TIE 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / 独立 `{ budget }` / 整包喂 TIE / 缺 budget 退回 TIE / 抽出 SNAP/LINK/HANDLE/SPAWN / leftover 钉 digest / 标 001 ready 为 breaking。

### CTR-ITEM-17-038 Subagent snapshot pendingRef 信封 domain（001-HOLD）

`WO-ITEM-17-001-HOLD` 冻结 `validateSubagentSnapshotHoldV1`：闭集 QUOTA 八键 + `pendingRef`。必须抽出 QUOTA 八键。`pendingRef` leftover 钉 ExactRef `"pending"`。`eventCursor` extra。不解 persist / tag / digest。不调用 TIE / SNAP / BUDGET / HANDLE / SPAWN。不发明 `SUBAGENT_HOLD_INVALID`。QUOTA 合法八键对本刀非法。缺 `pendingRef` 不得退回 QUOTA。

- **Surface：** `packages/sdk/src/subagent/core/domain/snapshot-hold.ts#validateSubagentSnapshotHoldV1`。无 public export。
- **输入 / 输出：** closed 九键 → frozen QUOTA 八键 + `pendingRef`。前八键为 QUOTA frozen 成功值。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 QUOTA 原样码（含 `SUBAGENT_BUDGET_INVALID`）。本切片不发 `SUBAGENT_HOLD_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-032`。001-QUOTA 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / 独立 `{ pendingRef }` / 整包喂 QUOTA / 缺 pendingRef 退回 QUOTA / 抽出 TIE/SNAP/BUDGET/HANDLE / leftover 钉 digest / leftover 钉 eventCursor / 标 001 ready 为 breaking。

### CTR-ITEM-17-039 Subagent snapshot eventCursor 信封 domain（001-CURSOR）

`WO-ITEM-17-001-CURSOR` 冻结 `validateSubagentSnapshotCursorV1`：闭集 HOLD 九键 + `eventCursor`。必须抽出 HOLD 九键。`eventCursor` leftover 钉 identity。`reservedUsage` extra。不解 persist / tag / digest。不调用 QUOTA / TIE / SNAP / BUDGET / HANDLE / SPAWN。不发明 `SUBAGENT_CURSOR_INVALID`。HOLD 合法九键对本刀非法。缺 `eventCursor` 不得退回 HOLD。

- **Surface：** `packages/sdk/src/subagent/core/domain/snapshot-cursor.ts#validateSubagentSnapshotCursorV1`。无 public export。
- **输入 / 输出：** closed 十键 → frozen HOLD 九键 + `eventCursor`。前九键为 HOLD frozen 成功值。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 HOLD 原样码（含 `SUBAGENT_BUDGET_INVALID`）。本切片不发 `SUBAGENT_CURSOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-033`。001-HOLD 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / 独立 `{ eventCursor }` / 整包喂 HOLD / 缺 eventCursor 退回 HOLD / 抽出 QUOTA/TIE/SNAP/BUDGET/HANDLE / leftover 钉 digest / leftover 钉 reservedUsage / 标 001 ready 为 breaking。

### CTR-ITEM-17-040 Worker lease receipt 核心信封 domain（001-LEASE）

`WO-ITEM-17-001-LEASE` 冻结 `validateWorkerLeaseReceiptCoreV1`：闭集 `{ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed }`。必须抽出 `{ state }` 调用 001-A。三枚 ExactRef leftover。`fence` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`expiresAt` leftover 钉 identity。`replayed` leftover 钉 boolean。`leaseMs` extra。不解 persist / tag / digest / Date。不调用 HANDLE / CURSOR / SPAWN。不发明 `SUBAGENT_LEASE_INVALID`。001-A 合法 `{ state }` 对本刀非法。缺 `fence` 不得退回 001-A。

- **Surface：** `packages/sdk/src/subagent/core/domain/lease-receipt.ts#validateWorkerLeaseReceiptCoreV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen `{ leaseRef, childRef, workerRef, fence, expiresAt, state, replayed }`。`state` 为 001-A frozen 成功值。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 001-A 原样码。本切片不发 `SUBAGENT_LEASE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-034`。001-A 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 `leaseMs` / 独立 `{ state }` / 整包喂 001-A / 缺 fence 退回 001-A / 抽出 HANDLE/CURSOR / 标 001 ready 为 breaking。

### CTR-ITEM-17-041 Worker renew command 信封 domain（001-RENEW）

`WO-ITEM-17-001-RENEW` 冻结 `validateWorkerRenewCommandV1`：闭集 `{ leaseRef, fence, leaseMs, idempotencyKey }`。`leaseRef` leftover 钉 ExactRef `"worker-lease"`。`fence` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`leaseMs` leftover 钉整数 `1000..300000` 非 `-0`。`idempotencyKey` leftover 钉 identity。不解 persist / tag / digest / Date。不调用 LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_RENEW_INVALID`。LEASE 合法七键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/lease-renew.ts#validateWorkerRenewCommandV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen `{ leaseRef, fence, leaseMs, idempotencyKey }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_RENEW_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-035`。001-LEASE 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / 独立 `{ leaseRef }` / 抽出 LEASE/001-A / 标 001 ready 为 breaking。

### CTR-ITEM-17-042 Worker release command 信封 domain（001-RELEASE）

`WO-ITEM-17-001-RELEASE` 冻结 `validateWorkerReleaseCommandV1`：闭集 `{ leaseRef, fence, idempotencyKey }`。`leaseRef` leftover 钉 ExactRef `"worker-lease"`。`fence` leftover 钉整数 `0..2147483647` 非 `-0`（`0` 合法）。`idempotencyKey` leftover 钉 identity。`terminalChildRevision` extra。不解 persist / tag / digest / Date。不调用 RENEW / LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_RELEASE_INVALID`。RENEW 合法四键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/lease-release.ts#validateWorkerReleaseCommandV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen `{ leaseRef, fence, idempotencyKey }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_RELEASE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-036`。001-RENEW 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 `terminalChildRevision` / 独立 `{ leaseRef }` / 抽出 RENEW/LEASE/001-A / 标 001 ready 为 breaking。

### CTR-ITEM-17-043 Worker release terminalChildRevision 信封 domain（001-CHILD）

`WO-ITEM-17-001-CHILD` 冻结 `validateWorkerReleaseChildV1`：闭集 RELEASE 三键 + `terminalChildRevision`。必须抽出 RELEASE 三键。`terminalChildRevision` leftover 钉整数 `1..2147483647` 非 `-0`。不解 persist / tag / digest / Date。不调用 RENEW / LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_CHILD_INVALID`。RELEASE 合法三键对本刀非法。缺 `terminalChildRevision` 不得退回 RELEASE。

- **Surface：** `packages/sdk/src/subagent/core/domain/lease-release-child.ts#validateWorkerReleaseChildV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen RELEASE 三键 + `terminalChildRevision`。前三键为 RELEASE frozen 成功值。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 RELEASE 原样码。本切片不发 `SUBAGENT_CHILD_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-037`。001-RELEASE 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / 独立 `{ terminalChildRevision }` / 整包喂 RELEASE / 缺 terminalChildRevision 退回 RELEASE / 抽出 RENEW/LEASE/001-A / 标 001 ready 为 breaking。

### CTR-ITEM-17-044 Worker claim 信封 domain（001-CLAIM）

`WO-ITEM-17-001-CLAIM` 冻结 `validateWorkerClaimV1`：闭集 `{ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`workerRef` leftover 钉 ExactRef `"worker"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`leaseMs` leftover 钉整数 `1000..300000` 非 `-0`。`idempotencyKey` leftover 钉 identity。不解 persist / tag / digest / Date。不调用 CHILD / RELEASE / RENEW / LEASE / 001-A / HANDLE / CURSOR。不发明 `SUBAGENT_CLAIM_INVALID`。CHILD 合法四键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/lease-claim.ts#validateWorkerClaimV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ childRef, expectedRevision, workerRef, leaseMs, idempotencyKey }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_CLAIM_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-038`。001-CHILD 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / 独立 `{ childRef }` / 抽出 CHILD/RELEASE/RENEW/LEASE / 标 001 ready 为 breaking。

### CTR-ITEM-17-045 Subagent mutation 信封 domain（001-SHIFT）

`WO-ITEM-17-001-SHIFT` 冻结 `validateSubagentMutationV1`：闭集 `{ childRef, expectedRevision, from, to, reasonCode }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`from`/`to` leftover 钉九字面。`reasonCode` leftover 钉 identity。不解 persist / tag / digest / Date / 转移表。不调用 CLAIM / HANDLE / CHILD / RELEASE / RENEW / LEASE / 001-A。不发明 `SUBAGENT_SHIFT_INVALID`。CLAIM 合法五键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/mutation-core.ts#validateSubagentMutationV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ childRef, expectedRevision, from, to, reasonCode }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_SHIFT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-039`。001-CLAIM 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉转移表 / 独立 `{ childRef }` / 抽出 CLAIM/HANDLE / 标 001 ready 为 breaking。

### CTR-ITEM-17-046 Subagent control receipt 核心信封 domain（001-CONTROL）

`WO-ITEM-17-001-CONTROL` 冻结 `validateSubagentControlReceiptCoreV1`：闭集 `{ childRef, previousState, state, revision, replayed }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`previousState`/`state` leftover 钉九字面。`revision` leftover 钉整数 `1..2147483647` 非 `-0`。`replayed` leftover 钉 boolean。数组 extra。不解 persist / tag / digest / Date / 数组界。不调用 SHIFT / HANDLE / CLAIM / CHILD / RELEASE / RENEW / LEASE / 001-A。不发明 `SUBAGENT_CONTROL_INVALID`。SHIFT 合法五键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/control-receipt.ts#validateSubagentControlReceiptCoreV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ childRef, previousState, state, revision, replayed }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_CONTROL_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-040`。001-SHIFT 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉数组 / 独立 `{ childRef }` / 抽出 SHIFT/HANDLE / 标 001 ready 为 breaking。

### CTR-ITEM-17-047 Intervention prepare 核心信封 domain（001-INTERVENE）

`WO-ITEM-17-001-INTERVENE` 冻结 `validateInterventionPrepareCoreV1`：闭集 `{ childRef, anchorEventRef, expectedRevision, idempotencyKey }`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`anchorEventRef` leftover 钉 ExactRef `"event"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`idempotencyKey` leftover 钉 identity。`action` extra。不解 persist / tag / digest / Date / action 联合。不调用 CONTROL / SHIFT / HANDLE / CLAIM。不发明 `SUBAGENT_INTERVENE_INVALID`。CONTROL 合法五键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/intervene-core.ts#validateInterventionPrepareCoreV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen `{ childRef, anchorEventRef, expectedRevision, idempotencyKey }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_INTERVENE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-041`。001-CONTROL 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 action 联合 / 独立 `{ childRef }` / 抽出 CONTROL/SHIFT / 标 001 ready 为 breaking。

### CTR-ITEM-17-048 Intervention receipt 核心信封 domain（001-RECEIPT）

`WO-ITEM-17-001-RECEIPT` 冻结 `validateInterventionReceiptCoreV1`：闭集 `{ ref, intentRef, childRef, revision, state, replayed }`。`ref` leftover 钉 ExactRef `"intervention-receipt"`。`intentRef` leftover 钉 ExactRef `"intervention-intent"`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`。`state` leftover 钉九字面。`replayed` leftover 钉 boolean。不解 persist / tag / digest / Date / action 联合。不调用 INTERVENE / CONTROL / SHIFT / HANDLE。不发明 `SUBAGENT_RECEIPT_INVALID`。INTERVENE 合法四键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/intervene-receipt.ts#validateInterventionReceiptCoreV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ ref, intentRef, childRef, revision, state, replayed }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_RECEIPT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-042`。001-INTERVENE 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 action 联合 / 独立 `{ ref }` / 抽出 INTERVENE/CONTROL / 标 001 ready 为 breaking。

### CTR-ITEM-17-049 Intervention intent 核心信封 domain（001-INTENT）

`WO-ITEM-17-001-INTENT` 冻结 `validateInterventionIntentCoreV1`：闭集 `{ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt }`。必须抽出 `{ permissionImpact }` 调用 001-D。`ref` leftover 钉 ExactRef `"intervention-intent"`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`anchorEventRef` leftover 钉 ExactRef `"event"`。`expectedRevision` leftover 钉整数 `1..2147483647` 非 `-0`。`expiresAt` leftover 钉 identity。`actionFingerprint` extra。不解 persist / tag / digest / Date / action 联合。不调用 INTERVENE / RECEIPT / CONTROL。不发明 `SUBAGENT_INTENT_INVALID`。001-D 合法 `{ permissionImpact }` 对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/intervene-intent.ts#validateInterventionIntentCoreV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。001-D 错误原样。本切片不发 `SUBAGENT_INTENT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-043`。001-D 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 action 联合 / 独立 `{ permissionImpact }` / 抽出 INTERVENE/RECEIPT / 标 001 ready 为 breaking。

### CTR-ITEM-17-050 Session fork 核心信封 domain（001-FORK）

`WO-ITEM-17-001-FORK` 冻结 `validateSessionForkCommandCoreV1`：闭集 `{ sourceSessionRef, contextInheritance, idempotencyKey }`。`sourceSessionRef` leftover 钉 ExactRef `"session"`。`contextInheritance` leftover 钉字面 `"none"`。`idempotencyKey` leftover 钉 identity。`anchorEventRef` leftover 已由 001-ANCHOR 验收。`all` / `anchored` 非法。不解 persist / tag / digest / Date / P1 继承。不调用 INTENT / 001-D / INTERVENE。不发明 `SUBAGENT_FORK_INVALID`。INTENT 合法六键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/fork-core.ts#validateSessionForkCommandCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen `{ sourceSessionRef, contextInheritance:"none", idempotencyKey }`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_FORK_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-044`。001-INTENT 回归。不要冻 001 整页。
- **版本：** `1`。persist / tag / leftover 钉 digest / leftover 钉 `all|anchored` / 独立 `{ sourceSessionRef }` / 抽出 INTENT / 标 001 ready 为 breaking。

### CTR-ITEM-17-051 WaitInput targets 数组 domain（001-WAIT）

`WO-ITEM-17-001-WAIT` 冻结 `validateWaitInputTargetsV1`：闭集 `{ targets }`。`targets` leftover 钉 dense `1..8` unique ExactRef `"session"`。`timeoutMs` / `afterCursors` extra。不解 persist / tag / digest / Date / wait I/O。不调用 FORK / 001-B。不发明 `SUBAGENT_WAIT_INVALID`。FORK 合法三键对本刀非法。

- **Surface：** `packages/sdk/src/subagent/core/domain/wait-targets.ts#validateWaitInputTargetsV1`。无 public export。
- **输入 / 输出：** closed `{ targets }` → frozen `{ targets }` dense `1..8` unique ExactRef `"session"`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_WAIT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-045`。001-FORK 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 timeoutMs / leftover 钉 afterCursors / wait I/O / 抽出 001-B / 标 001 ready 为 breaking。

## CTR-ITEM-17-052 Subagent result envelope evidenceRefs 信封 domain（001-EVIDENCE）

`WO-ITEM-17-001-EVIDENCE` 冻结 `validateSubagentResultEnvelopeEvidenceV1`：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs }`。必须抽出 RESULT 四键。`evidenceRefs` leftover 钉 dense `0..64` ExactRef `"evidence"`。空数组合法。不发明 unique。`resourceRefs` / `usage` extra。不解 persist / digest。不发明 `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID`。RESULT 合法四键对本刀非法。缺 `evidenceRefs` 不得退回 RESULT。

- **Surface：** `packages/sdk/src/subagent/core/domain/result-envelope-evidence.ts#validateSubagentResultEnvelopeEvidenceV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs }`。前四键为 RESULT frozen 成功值。`evidenceRefs` leftover dense `0..64` ExactRef `"evidence"`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。RESULT 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-17-046`。RESULT 回归。不要冻 001 整页。
- **版本：** `1`。unique / persist / leftover 钉 digest / leftover 钉 resourceRefs / 独立 `{ evidenceRefs }` / 整包喂 RESULT / 缺 evidenceRefs 退回 RESULT / 抽出 COMMIT/001-F / 标 001 ready 为 breaking。

## CTR-ITEM-17-053 Subagent result envelope resourceRefs 信封 domain（001-RESOURCES）

`WO-ITEM-17-001-RESOURCES` 冻结 `validateSubagentResultEnvelopeResourcesV1`：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs }`。必须抽出 EVIDENCE 五键。`resourceRefs` leftover 钉 dense `0..64` ExactRef `"result-resource"`。空数组合法。不发明 unique。`summary` / `usage` extra。不解 persist / digest。不发明 `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID`。EVIDENCE 合法五键对本刀非法。缺 `resourceRefs` 不得退回 EVIDENCE。

- **Surface：** `packages/sdk/src/subagent/core/domain/result-envelope-resources.ts#validateSubagentResultEnvelopeResourcesV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs }`。前五键为 EVIDENCE frozen 成功值。`resourceRefs` leftover dense `0..64` ExactRef `"result-resource"`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。EVIDENCE 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-17-047`。EVIDENCE 回归。不要冻 001 整页。
- **版本：** `1`。unique / persist / leftover 钉 digest / leftover 钉 summary / 独立 `{ resourceRefs }` / 整包喂 EVIDENCE / 缺 resourceRefs 退回 EVIDENCE / 抽出 RESULT / 标 001 ready 为 breaking。

## CTR-ITEM-17-054 Subagent result envelope summary 信封 domain（001-SUMMARY）

`WO-ITEM-17-001-SUMMARY` 冻结 `validateSubagentResultEnvelopeSummaryV1`：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary }`。必须抽出 RESOURCES 六键。`summary` leftover 钉 identity UTF-8 `0..8192`。空串合法。不解 Date。不做 redaction。`usage` extra。不解 persist / digest。不发明 `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID`。RESOURCES 合法六键对本刀非法。缺 `summary` 不得退回 RESOURCES。

- **Surface：** `packages/sdk/src/subagent/core/domain/result-envelope-summary.ts#validateSubagentResultEnvelopeSummaryV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary }`。前六键为 RESOURCES frozen 成功值。`summary` leftover identity UTF-8 `0..8192`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。RESOURCES 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-17-048`。RESOURCES 回归。不要冻 001 整页。
- **版本：** `1`。usage / persist / leftover 钉 digest / leftover 钉 redaction / 独立 `{ summary }` / 整包喂 RESOURCES / 缺 summary 退回 RESOURCES / 抽出 EVIDENCE / 标 001 ready 为 breaking。

## CTR-ITEM-17-055 Subagent result envelope structuredResultRef 信封 domain（001-STRUCT）

`WO-ITEM-17-001-STRUCT` 冻结 `validateSubagentResultEnvelopeStructuredV1`：闭集 `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary, structuredResultRef }`。必须抽出 SUMMARY 七键。`structuredResultRef` leftover 钉 ExactRef `"result-resource"`。`usage` extra。不解 persist / digest。不发明 `SUBAGENT_STRUCT_INVALID` / `SUBAGENT_SUMMARY_INVALID`。SUMMARY 合法七键对本刀非法。缺 `structuredResultRef` 不得退回 SUMMARY。

- **Surface：** `packages/sdk/src/subagent/core/domain/result-envelope-structured.ts#validateSubagentResultEnvelopeStructuredV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen `{ schemaVersion, childRef, assignmentRef, outcome, evidenceRefs, resourceRefs, summary, structuredResultRef }`。前七键为 SUMMARY frozen 成功值。`structuredResultRef` leftover ExactRef `"result-resource"`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_STRUCT_INVALID` / `SUBAGENT_SUMMARY_INVALID` / `SUBAGENT_RESOURCES_INVALID` / `SUBAGENT_EVIDENCE_INVALID` / `SUBAGENT_RESULT_INVALID` / `ADMIN_INPUT_INVALID`。SUMMARY 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-17-049`。SUMMARY 回归。不要冻 001 整页。
- **版本：** `1`。usage / persist / leftover 钉 digest / leftover 钉 redaction / 独立 `{ structuredResultRef }` / 整包喂 SUMMARY / 缺 structuredResultRef 退回 SUMMARY / 抽出 RESOURCES / 标 001 ready 为 breaking。

## CTR-ITEM-17-056 Session fork anchorEventRef 信封 domain（001-ANCHOR）

`WO-ITEM-17-001-ANCHOR` 冻结 `validateSessionForkCommandAnchorV1`：闭集 `{ sourceSessionRef, contextInheritance, idempotencyKey, anchorEventRef }`。必须抽出 FORK 三键。`anchorEventRef` leftover 钉 ExactRef `"event"`。`all` / `anchored` extra。不解 persist / digest。不解 P1 继承。不发明 `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID`。FORK 合法三键对本刀非法。缺 `anchorEventRef` 不得退回 FORK。

- **Surface：** `packages/sdk/src/subagent/core/domain/fork-anchor.ts#validateSessionForkCommandAnchorV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen `{ sourceSessionRef, contextInheritance:"none", idempotencyKey, anchorEventRef }`。前三键为 FORK frozen 成功值。`anchorEventRef` leftover ExactRef `"event"`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID`。本切片不发 `SUBAGENT_ANCHOR_INVALID` / `SUBAGENT_FORK_INVALID` / `SUBAGENT_WAIT_INVALID` / `ADMIN_INPUT_INVALID`。FORK 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-17-050`。FORK 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 digest / leftover 钉 `all|anchored` / leftover 钉 P1 继承 / leftover 钉 wait I/O / 独立 `{ anchorEventRef }` / 整包喂 FORK / 缺 anchorEventRef 退回 FORK / 抽出 WAIT/INTENT / 标 001 ready 为 breaking。

## CTR-ITEM-17-057 spawn TONE+characterRef 信封 domain（001-JOIN）

`WO-ITEM-17-001-JOIN` 冻结 `validateSubagentSpawnJoinV1`：闭集 TONE 六键 + `characterRef`。必须抽出 TONE 六键。`characterRef` leftover 钉 ExactRef `"character"`。CHAR 已 leftover 钉 SPAWN+characterRef 兄弟信封；JOIN 抽出 TONE，不是 wrapping CHAR leftover-pin refinement。不解 persist / leftover 钉 modelResolution / leftover 钉 toolAllowlist。不调用 CHAR / SPAWN / LINK / BUDGET / kernel `validateExactRef`。不发明 `SUBAGENT_JOIN_INVALID` / `SUBAGENT_CHARACTER_INVALID` / `SUBAGENT_TONE_INVALID`。缺 `characterRef` 不得退回 TONE。TONE 合法六键对本刀非法。本刀合法七键对 TONE 非法。CHAR 合法六键对本刀非法。SPAWN 合法五键对本刀非法。禁止 wrapping CHAR leftover-pin refinement。禁止 dual-required。

- **Surface：** `packages/sdk/src/subagent/core/domain/spawn-join.ts#validateSubagentSpawnJoinV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen TONE 成功值 + `characterRef`。TONE 成功值是 `{ parentLink, budget, idempotencyKey, refinement }`。`characterRef` leftover ExactRef `"character"`。
- **稳定错误：** `SUBAGENT_ASSIGNMENT_INVALID` 及 TONE/SPAWN 原样码（含 `SUBAGENT_BUDGET_INVALID`）。本切片不发 `SUBAGENT_JOIN_INVALID` / `SUBAGENT_CHARACTER_INVALID` / `SUBAGENT_TONE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-17-051`。001-TONE 回归。不要冻 001 整页。
- **版本：** `1`。persist / Date / leftover 钉 hopCount / leftover 钉 digest / leftover 钉 modelResolution / leftover 钉 toolAllowlist / leftover 钉 skillRefs / wrapping CHAR leftover-pin refinement / 独立 `{ characterRef }` / 整包喂 TONE / 缺 characterRef 退回 TONE / 调用 CHAR/SPAWN/LINK/BUDGET / dual-required / 标 001 ready 为 breaking。

`WO-ITEM-17-001` leftover remaining unique KEEP_BLOCKED（2026-08-24）：A～ANCHOR Domain 已关。剩余 unique 无 leftover 可钉闭集（`timeoutMs` / `afterCursors` / `action` 联合 / ControlReceipt 数组 / `modelResolution` / `toolAllowlist` / `skillRefs` / `permissionProfile` / `usage` / fingerprint digest / `all|anchored` / persist/CAS）。不得冻新 CTR/FX。不得把 001 整页标 ready。详表见 `WO-ITEM-17-001.md` leftover remaining unique。

## CTR-ITEM-17-058 Subagent module-local core（018）

`WO-ITEM-17-018` 把已验收 Domain 收入 `subagent/core/{domain,index.ts}`。不改变 spawn/snapshot/lease/result/fork 信封行为与错误码；无 public export、无 application/ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/subagent/core/index.ts`。既有文件改挂 `core/domain/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-17/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。

## CTR-ITEM-17-059 Collaboration orchestration strategy

`CollaborationOrchestrationStrategyPortV1` 冻结“多个 Agent 如何分工和收口”，但不拥有任何业务状态。输入为 committed TaskBoard/Task assignments、exact GoalExecutionBinding、已存在child/result/gap refs、logical dependency order、budget/resource/capability truth与 `collaboration-orchestration` strategy receipt；所有输入都必须属于同一 parent Run/Session/owner snapshot。

输出 `CollaborationIntentBatchV1` 最多8项，closed kind为 `spawn | wait | cancel | synthesize | complete`，每项绑定 exact assignment/child/result refs、logical order、reason code与策略fingerprint。strategy不得返回callback、repository/queue handle、raw prompt/transcript、permission grant、path/argv/network body或任意Effect。ITEM-17 Application逐项重验dependency、revision、权限岛、预算、lease和current capability后才调用既有spawn/wait/cancel/synthesis service；strategy成功不等于任一intent已提交。

首批明确替换场景为：`serial-manager-worker`（P0-compatible串行领取）、`parallel-map-reduce`（P1并行+稳定logical merge）、`review-repair`（executor→reviewer→bounded repair）。profile可以改变何时spawn、并行宽度、wait条件和synthesis policy，但不能修改Task DAG、Goal/acceptance、Subagent状态机、permission intersection、Effect/Pending/reconciliation或terminal commit owner。

同一 parent Run 在首次编排前冻结 exact strategy ref/version/fingerprint。restart只从 committed Board/child/result/budget facts确定性重算下一batch；process-private hidden state丢失时稳定`COLLABORATION_STRATEGY_STATE_LOST`并blocked/reconcile，不猜测已spawn/已完成。preflight unavailable或execution failure只允许receipt显式声明的same-slot fallback调用一次。

- **稳定错误：** `COLLABORATION_INPUT_INVALID`、`COLLABORATION_STRATEGY_UNAVAILABLE`、`COLLABORATION_INTENT_INVALID`、`COLLABORATION_STRATEGY_STATE_LOST`、既有Subagent/Board revision与budget错误。
- **Mock / 消费方：** standard serial与至少一个P1替换profile跑同一TaskBoard/child/result trace；App/minimal-agent消费者。Mock不得宣称OS隔离。
- **版本：** strategy/intent schema `1`。改变canonical owner、允许strategy直接dispatch/write、取消logical order或放宽权限/恢复边界为breaking/security review。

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
    policy: "require_all" | "allow_partial" | "fail_fast"; // P1 Domain classifySynthesisPolicyV1({ policy })；未知字面 SUBAGENT_ASSIGNMENT_INVALID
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
  schemaVersion: 1; // leftover 钉数字 1；snapshot 核心信封 P0 Domain validateSubagentSnapshotCoreV1：闭集恰好 { schemaVersion, ref, revision, state, childSessionRef, childOperationRef }。禁止抽出 HANDLE。禁止独立 { ref }。禁止 leftover 钉转移表
  ref: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"
  revision: number; // leftover 钉整数 1..2147483647 非 -0；不要求等于 ref.revision
  state: SubagentRunState; // leftover 钉九字面 queued|claimed|running|waiting_input|paused|completed|failed|cancelled|reconciliation_required；未知字面 SUBAGENT_ASSIGNMENT_INVALID。不另建 classify。不跑转移表
  childSessionRef: ExactRef<"session">; // leftover 钉同形；kind==="session"
  childOperationRef: ExactRef<"operation">; // leftover 钉同形；kind==="operation"
  parentLink: ParentLink; // leftover 钉 nested ParentLink 三键；snapshot parentLink 信封 P0 Domain validateSubagentSnapshotTieV1：闭集恰好 SNAP 六键 + parentLink。必须抽出 SNAP 六键。必须抽出 nested parentLink 调用 LINK。禁止独立 { parentLink }。禁止抽出 HANDLE/BUDGET/SPAWN。缺 parentLink 不得退回 SNAP
  frozenResolutionFingerprint: string;
  effectiveCapabilityFingerprint: string;
  budget: SubagentBudget; // leftover 钉 nested SubagentBudget 四键；snapshot budget 信封 P0 Domain validateSubagentSnapshotQuotaV1：闭集恰好 TIE 七键 + budget。必须抽出 TIE 七键。必须抽出 nested budget 调用 BUDGET。禁止独立 { budget }。禁止抽出 SNAP/LINK/HANDLE/SPAWN。缺 budget 不得退回 TIE
  reservedUsage: UsageSummary;
  eventCursor?: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date。snapshot eventCursor 信封 P0 Domain validateSubagentSnapshotCursorV1：闭集恰好 HOLD 九键 + eventCursor。必须抽出 HOLD 九键。禁止独立 { eventCursor }。禁止抽出 QUOTA/TIE/SNAP/BUDGET。缺 eventCursor 不得退回 HOLD。禁止 leftover 钉 fingerprint digest
  pendingRef?: ExactRef<"pending">; // leftover 钉闭集 { kind, id, revision }；kind==="pending"；snapshot pendingRef 信封 P0 Domain validateSubagentSnapshotHoldV1：闭集恰好 QUOTA 八键 + pendingRef。必须抽出 QUOTA 八键。禁止独立 { pendingRef }。禁止抽出 TIE/SNAP/BUDGET。缺 pendingRef 不得退回 QUOTA。eventCursor leftover 已由 001-CURSOR 领取
}
interface SubagentHandle {
  childRef: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"；handle 核心信封 P0 Domain validateSubagentHandleCoreV1：闭集恰好 { childRef, childSessionRef, assignmentRef, state, replayed }。禁止抽出 COMMIT。禁止独立 { childRef }
  childSessionRef: ExactRef<"session">; // leftover 钉同形；kind==="session"
  assignmentRef: ExactRef<"task-assignment">; // leftover 钉同形；kind==="task-assignment"
  state: SubagentRunState; // leftover 钉九字面 queued|claimed|running|waiting_input|paused|completed|failed|cancelled|reconciliation_required；未知字面 SUBAGENT_ASSIGNMENT_INVALID。不另建 classify。不跑转移表
  replayed: boolean; // leftover 钉 typeof boolean；true 与 false 均合法
}
interface SubagentControlReceipt {
  childRef: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"；control receipt 核心信封 P0 Domain validateSubagentControlReceiptCoreV1：闭集恰好 { childRef, previousState, state, revision, replayed }。禁止独立 { childRef }。禁止抽出 SHIFT/HANDLE。禁止 leftover 钉数组
  previousState: SubagentRunState; // leftover 钉九字面 queued|claimed|running|waiting_input|paused|completed|failed|cancelled|reconciliation_required；未知字面 SUBAGENT_ASSIGNMENT_INVALID。不另建 classify。不跑转移表
  state: SubagentRunState; // leftover 钉同一九字面；不要求 previousState !== state
  revision: number; // leftover 钉整数 1..2147483647 非 -0；不要求等于 childRef.revision
  propagatedChildRefs: readonly ExactRef<"subagent-run">[]; // extra；数组界未钉
  gapChildRefs: readonly ExactRef<"subagent-run">[]; // extra；数组界未钉
  replayed: boolean; // leftover 钉 typeof boolean；true 与 false 均合法
}

interface WorkerLeaseReceipt {
  leaseRef: ExactRef<"worker-lease">; // leftover 钉闭集 { kind, id, revision }；kind==="worker-lease"；lease receipt 核心信封 P0 Domain validateWorkerLeaseReceiptCoreV1：闭集恰好 { leaseRef, childRef, workerRef, fence, expiresAt, state, replayed }。必须抽出 { state } 调用 classifyWorkerLeaseStateV1。禁止独立 { state }。禁止抽出 HANDLE/CURSOR。缺 fence 不得退回 001-A
  childRef: ExactRef<"subagent-run">; // leftover 钉同形；kind==="subagent-run"
  workerRef: ExactRef<"worker">; // leftover 钉同形；kind==="worker"
  fence: number; // leftover 钉整数 0..2147483647 非 -0（0 合法）
  expiresAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不解 Date
  state: "active" | "released" | "lost"; // P0 Domain classifyWorkerLeaseStateV1({ state })；未知字面 SUBAGENT_ASSIGNMENT_INVALID
  replayed: boolean; // leftover 钉 typeof boolean；true 与 false 均合法
}
interface WorkerRenewCommand {
  leaseRef: ExactRef<"worker-lease">; // leftover 钉闭集 { kind, id, revision }；kind==="worker-lease"；renew 信封 P0 Domain validateWorkerRenewCommandV1：闭集恰好 { leaseRef, fence, leaseMs, idempotencyKey }。禁止独立 { leaseRef }。禁止抽出 LEASE/001-A
  fence: number; // leftover 钉整数 0..2147483647 非 -0（0 合法）
  leaseMs: number; // leftover 钉整数 1000..300000 非 -0；合同已写死该界
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
}
interface WorkerReleaseCommand {
  leaseRef: ExactRef<"worker-lease">; // leftover 钉闭集 { kind, id, revision }；kind==="worker-lease"；release 信封 P0 Domain validateWorkerReleaseCommandV1：闭集恰好 { leaseRef, fence, idempotencyKey }。禁止独立 { leaseRef }。禁止抽出 RENEW/LEASE/001-A
  fence: number; // leftover 钉整数 0..2147483647 非 -0（0 合法）
  terminalChildRevision?: number; // leftover 钉整数 1..2147483647 非 -0；0 非法。release terminalChildRevision 信封 P0 Domain validateWorkerReleaseChildV1：闭集恰好 RELEASE 三键 + terminalChildRevision。必须抽出 RELEASE 三键。禁止独立 { terminalChildRevision }。禁止抽出 RENEW/LEASE/001-A。缺 terminalChildRevision 不得退回 RELEASE
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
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
  childRef: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"；Intervention prepare 核心信封 P0 Domain validateInterventionPrepareCoreV1：闭集恰好 { childRef, anchorEventRef, expectedRevision, idempotencyKey }。禁止独立 { childRef }。禁止抽出 CONTROL/SHIFT。禁止 leftover 钉 action 联合
  anchorEventRef: ExactRef<"event">; // leftover 钉闭集 { kind, id, revision }；kind==="event"
  expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0；0 非法。不要求等于 childRef.revision
  action: InterventionAction; // extra；联合变体尚未 leftover 钉
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
}
interface InterventionIntent {
  ref: ExactRef<"intervention-intent">; // leftover 钉闭集 { kind, id, revision }；kind==="intervention-intent"；Intervention intent 核心信封 P0 Domain validateInterventionIntentCoreV1：闭集恰好 { ref, childRef, expectedRevision, anchorEventRef, permissionImpact, expiresAt }。必须抽出 { permissionImpact } 调用 classifyInterventionPermissionImpactV1。禁止独立 { permissionImpact }。禁止抽出 INTERVENE/RECEIPT。禁止 leftover 钉 actionFingerprint
  childRef: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"
  expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0；0 非法。不要求等于 ref.revision 或 childRef.revision
  anchorEventRef: ExactRef<"event">; // leftover 钉闭集 { kind, id, revision }；kind==="event"
  actionFingerprint: string; // extra；公式未钉，禁止 leftover 钉 identity
  permissionImpact: "none" | "narrowing"; // P0 Domain classifyInterventionPermissionImpactV1({ permissionImpact })；未知字面 SUBAGENT_ASSIGNMENT_INVALID。intent 信封必须抽出 { permissionImpact }，不得把 refs/expiresAt 喂给 001-D
  expiresAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date
}
interface InterventionReceipt {
  ref: ExactRef<"intervention-receipt">; // leftover 钉闭集 { kind, id, revision }；kind==="intervention-receipt"；Intervention receipt 核心信封 P0 Domain validateInterventionReceiptCoreV1：闭集恰好 { ref, intentRef, childRef, revision, state, replayed }。禁止独立 { ref }。禁止抽出 INTERVENE/CONTROL。禁止 leftover 钉 action 联合
  intentRef: ExactRef<"intervention-intent">; // leftover 钉闭集 { kind, id, revision }；kind==="intervention-intent"
  childRef: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"
  revision: number; // leftover 钉整数 1..2147483647 非 -0；不要求等于 ref.revision 或 childRef.revision
  state: SubagentRunState; // leftover 钉九字面 queued|claimed|running|waiting_input|paused|completed|failed|cancelled|reconciliation_required；未知字面 SUBAGENT_ASSIGNMENT_INVALID。不另建 classify。不跑转移表
  replayed: boolean; // leftover 钉 typeof boolean；true 与 false 均合法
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
  state: "active" | "promoted" | "archived"; // P1 Domain classifyBranchStateV1({ state })；未知字面 SUBAGENT_ASSIGNMENT_INVALID
  promotedResultRefs: readonly ExactRef<"result-resource">[];
  replayed: boolean;
}

interface SynthesisResult {
  ref: ExactRef<"synthesis-result">;
  state: "completed" | "failed" | "reconciliation_required"; // P1 Domain classifySynthesisResultStateV1({ state })；未知字面 SUBAGENT_ASSIGNMENT_INVALID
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
  childRef: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"；mutation 信封 P0 Domain validateSubagentMutationV1：闭集恰好 { childRef, expectedRevision, from, to, reasonCode }。禁止独立 { childRef }。禁止抽出 CLAIM/HANDLE。禁止 leftover 钉转移表
  expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0
  from: SubagentRunState; // leftover 钉九字面 queued|claimed|running|waiting_input|paused|completed|failed|cancelled|reconciliation_required；未知字面 SUBAGENT_ASSIGNMENT_INVALID。不另建 classify。不跑转移表
  to: SubagentRunState; // leftover 钉同一九字面；不要求 from !== to
  reasonCode: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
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
  childRef: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"；result commit 信封 P0 Domain validateSubagentResultCommitCoreV1：闭集恰好 { childRef, expectedRevision, envelope }。必须抽出 nested envelope 调用 validateSubagentResultEnvelopeCoreV1。不得把 childRef / expectedRevision 喂给 RESULT。禁止独立 { envelope }。禁止两键 { childRef, envelope }。禁止抽出 001-F
  expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0；字符串 "1" 非法。不要求等于 childRef.revision 或 envelope.childRef.revision
  envelope: SubagentResultEnvelope; // leftover 钉 RESULT 四键闭集 { schemaVersion, childRef, assignmentRef, outcome }
  envelopeFingerprint: string; // extra；公式未钉，禁止 leftover 钉 hash identity
}
interface WorkerClaim {
  childRef: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"；claim 信封 P0 Domain validateWorkerClaimV1：闭集恰好 { childRef, expectedRevision, workerRef, leaseMs, idempotencyKey }。禁止独立 { childRef }。禁止抽出 CHILD/RELEASE/RENEW/LEASE
  expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0
  workerRef: ExactRef<"worker">; // leftover 钉同形；kind==="worker"
  leaseMs: number; // leftover 钉整数 1000..300000 非 -0；合同已写死该界
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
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

Subagent/ParentLink/current permission relation/result、worker lease、intervention、branch lineage、synthesis 与 external delegation projection schemas 各自版本化。authoritative child locator/current writer、attach/replace/restart、权限求交、cancel propagation、waiting-input owner、reclaim、logical ordering/failure policy、external grant/attestation/unknown-result 变化为 breaking/security review；P1/P2 capability 默认 unavailable。
