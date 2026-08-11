# ITEM-07 Agent Start Input Contracts

Contract version `1`. Public types are exported from `@prologue/sdk/agent`; resolution services are application contracts consumed by ITEM-08. All refs use lower-kebab `kind + id + revision`. Public commands never accept `appId`, `ownerSubjectId` or an internal principal.

## 1. Types and methods

```ts
type AgentExecutionMode = "plan" | "build" | "ask" | "debug";
type RefinementMode = "off" | "on";

interface AgentBudget {
  maxIterations: number;          // 1..256
  maxInputTokens: number;         // 1..2_000_000
  maxOutputTokens: number;        // 1..2_000_000
  maxCostMicrounits?: number;     // integer >= 0
  wallTimeMs: number;             // 1_000..86_400_000
}

interface AgentStartInput {
  sessionRef: ExactRef<"session">;
  idempotencyKey: string;
  prompt: TextOrResourceInput;
  characterRef?: ExactRef<"character">;
  collaboratorCharacterRefs?: readonly ExactRef<"character">[];
  modelResolution?: ModelResolutionRequest;
  skillRefs?: readonly ExactRef<"skill">[];
  skillIntents?: readonly PreparedSkillIntent[];
  toolAllowlist?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  memory?: MemoryRunPolicy;
  artifactRefs?: readonly ExactRef<"artifact">[];
  contextSourceRefs?: readonly ExactRef<"context-source">[];
  mode?: AgentExecutionMode;
  refinement?: RefinementMode;
  permissionProfile?: PermissionProfileRequest;
  budget?: AgentBudget;
}

interface AgentContinueInput {
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  expectedRunRevision: number;
  turnIdempotencyKey: string;
  continuation:
    | { kind: "user-input"; prompt: TextOrResourceInput }
    | { kind: "committed-observations"; observationRefs: readonly ExactRef<"tool-observation">[] }
    | { kind: "retry-boundary"; failedTurnRef: ExactRef<"agent-turn"> };
  overrides?: AgentContinueOverrides;
}

interface AgentContinueOverrides {
  modelResolution?: ModelResolutionRequest;
  mode?: AgentExecutionMode;
  modeTransitionReceiptRef?: ExactRef<"mode-transition-receipt">;
  skillRefs?: readonly ExactRef<"skill">[];
  toolAllowlist?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  memory?: MemoryRunPolicy;
  contextSourceRefs?: readonly ExactRef<"context-source">[];
  budgetCeiling?: AgentBudget;
}

interface AgentResolutionService {
  resolveStart(input: AgentStartInput, signal?: AbortSignal): Promise<AgentResolutionReceipt>;
  resolveContinue(input: AgentContinueInput, signal?: AbortSignal): Promise<AgentTurnResolutionReceipt>;
  explain(ref: ExactRef<"agent-resolution-receipt">): Promise<ResolutionExplanation>;
}
```

`AgentContinueOverrides` 是完整 allowlist：不得改变 Character/collaborators、authorized root、permission profile 或增加 frozen Run ceiling 外的 capability。`budgetCeiling` 每个维度只能小于等于剩余额度；Skill/Tool/MCP/context 只能是 frozen allowed set 的子集；model 必须由 frozen model ceiling 允许；`plan → build` 必须携带 ITEM-09 未消费且匹配当前 plan/policy 的 receipt。

## 2. Contract table

| Contract ID | Surface | Input | Output | Errors | Mock / Consumer / Version |
|---|---|---|---|---|---|
| CTR-ITEM-07-001 | Start/Continue schema validation | public input、Runtime identity、Host limits | canonical command + fingerprint；不创建 Run | `AGENT_INPUT_INVALID`、`OWNER_MISMATCH`、`SESSION_REF_STALE`、`RUN_REF_STALE`、`BUDGET_INVALID`、`LIST_LIMIT_EXCEEDED` | builder + invalid vectors；`agent.start/continue`；schema `1` |
| CTR-ITEM-07-002 | `resolveStart` | validated input、Runtime/Character/registry/policy/Host snapshots | immutable `AgentResolutionReceipt` | `RESOLUTION_AMBIGUOUS`、`REF_STALE`、`CAPABILITY_UNAVAILABLE`、`POLICY_ESCALATION_DENIED`、`RESOLUTION_TIMEOUT` | deterministic resolver graph；ITEM-08；receipt `1` content-addressed |
| CTR-ITEM-07-003 | `resolveContinue` | `AgentContinueInput` + frozen Run ceiling | `AgentTurnResolutionReceipt` + new effective hashes | `RUN_NOT_CONTINUABLE`、`CONTINUE_INPUT_INVALID`、`OVERRIDE_NOT_ALLOWED`、`MODE_TRANSITION_REQUIRED`、`MODE_TRANSITION_RECEIPT_INVALID` | existing-run builder；ITEM-08；schema `1` |
| CTR-ITEM-07-004 | Intent verification | exact Skill/Tool ref、canonical args、hash algorithm、expiry、owner/run binding | `VerifiedPreparedIntent` + fingerprint | `INTENT_EXPIRED`、`INTENT_HASH_MISMATCH`、`INTENT_REF_STALE`、`INTENT_OWNER_MISMATCH`、`INTENT_RUN_MISMATCH` | canonical hash vectors；Skill/Tool execution；hash `sha256-jcs-v1` |
| CTR-ITEM-07-005 | `explain` | committed receipt ref、Runtime-derived owner、redaction policy | ordered bounded selected/removed reasons | `RESOLUTION_RECEIPT_INVALID`、`EXPLANATION_NOT_AUTHORIZED` | explanation projector；diagnostics/AC-14；schema `1` |
| CTR-ITEM-07-006 | Execution profile / refinement resolution | Runtime orchestration defaults、optional Character profile、explicit Start/spawn selection、parent/Host/Policy ceiling、strategy registry snapshot | frozen execution-profile fragment：model/effort、sandbox、permission、refinement 与 exact strategy resolution | `EXECUTION_PROFILE_INVALID`、`MODEL_REASONING_EFFORT_UNSUPPORTED`、`REFINEMENT_STRATEGY_UNAVAILABLE`、`POLICY_ESCALATION_DENIED`、`REF_STALE` | deterministic profile vectors；ITEM-08/17/18；receipt schema `1` |

## 3. Receipt schema and resolution state

```ts
type ResolutionState = "validating" | "freezing" | "committed" | "rejected";

interface AgentResolutionReceipt {
  ref: ExactRef<"agent-resolution-receipt">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  state: "committed";
  executor: { kind: "default" } | { kind: "character"; ref: ExactRef<"character"> };
  modelReceiptRef: ExactRef<"model-resolution-receipt">;
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  permissionSnapshotRef: ExactRef<"permission-snapshot">;
  contextMountRefs: readonly ExactRef<"context-source">[];
  mode: AgentExecutionMode;
  refinement: RefinementMode;
  modelReasoningEffort?: ModelReasoningEffort;
  sandboxMode: SandboxMode;
  executionPermissionSnapshotRef: ExactRef<"permission-snapshot">;
  strategyResolutionRef: ExactRef<"strategy-resolution-receipt">;
  budget: AgentBudget;
  runtimeCeilingHash: string;
  parentCeilingHash?: string;
  inputFingerprint: string;
  receiptFingerprint: string;
  schemaVersion: 1;
}

interface AgentTurnResolutionReceipt {
  ref: ExactRef<"agent-turn-resolution-receipt">;
  runRef: ExactRef<"agent-run">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  expectedRunRevision: number;
  turnIdempotencyKey: string;
  continuationFingerprint: string;
  effectiveModelReceiptRef: ExactRef<"model-resolution-receipt">;
  effectiveSkillRefs: readonly ExactRef<"skill">[];
  effectiveToolRefs: readonly ExactRef<"tool">[];
  effectiveMcpServerRefs: readonly ExactRef<"mcp-server">[];
  effectiveContextSourceRefs: readonly ExactRef<"context-source">[];
  effectiveMode: AgentExecutionMode;
  remainingBudgetCeiling: AgentBudget;
  runBaselineHash: string;
  receiptFingerprint: string;
  schemaVersion: 1;
}

interface VerifiedPreparedIntent {
  kind: "skill" | "tool";
  implementationRef: ExactRef<"skill"> | ExactRef<"tool">;
  canonicalArgsHash: string;
  preparedIntentFingerprint: string;
  expiresAt: string;
}

interface ResolutionExplanation {
  receiptRef: ExactRef<"agent-resolution-receipt">;
  selected: readonly { field: string; ref?: ExactRef<"character" | "model" | "skill" | "tool" | "mcp-server" | "context-source" | "permission-snapshot">; reasonCode: string }[];
  removed: readonly { field: string; ref?: ExactRef<"character" | "model" | "skill" | "tool" | "mcp-server" | "context-source" | "permission-snapshot">; reasonCode: string }[];
  runtimeCeilingHash: string;
  truncated: boolean;
  schemaVersion: 1;
}
```

`validating/freezing/rejected` 只作为内部 recovery facts；只有 `committed` receipt 可交给 ITEM-08。一次 resolution transaction 要么提交所有 exact refs/fingerprints，要么不发布任何 receipt；禁止 partial receipt。

## 4. Deterministic merge

1. Runtime defaults 建立最大候选集合。
2. Character 只提供 model/capability/memory defaults；显式 Start 值可以替换业务选择，但仍受 Runtime/Host ceiling。
   执行配置的合并顺序为 Character defaults → 显式 Start/spawn selection → Runtime standard defaults → parent ceiling → Host/Policy ceiling；后三层只能收紧。
3. `toolDenylist`、Host unavailable、hard deny、parent/Skill/Subagent ceiling 为单调排除；任何 allowlist 不得恢复已排除项。
4. Tool/Skill/MCP/ref list 先按 `(kind,id,revision)` 去重，再按该 tuple 稳定排序；同 id 多 revision 同时出现为 `RESOLUTION_AMBIGUOUS`。
5. permission/mode/budget 取最窄交集；Character 缺省产生 `{kind:"default"}` metadata，不生成 durable Character。
6. 所有 registry snapshots 必须来自一个已证明的 freeze boundary；任一 CAS 失败整体重试一次或返回 `REF_STALE`，不得拼接新旧 revision。
7. `refinement` 缺省解析为 `on` 并绑定 ITEM-01 `standard` refinement strategy；`off` 只关闭可替换的验证策略，不关闭 Policy、Effect、Pending、receipt 或硬安全边界。

## 5. Errors and versioning

所有 error 遵循 ITEM-02 `PrologueErrorShape`，safeContext 仅允许 `ref.kind/id/revision`、字段名、limit、state 和 reason code。prompt、Character prompt、canonical args、secret、auth、裸路径不进入 receipt/error/event。

新增可选 start 字段只有在默认不扩大 capability 时可兼容；修改 merge precedence、refinement 默认值、continue allowlist、hash algorithm、receipt required field、owner derivation 或 exact kind 是 breaking Contract change。兼容层可读 underscore kind，但 canonical output 永远 lower-kebab。
