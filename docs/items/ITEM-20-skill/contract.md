# ITEM-20 Skill 合同

## 合同版本

Contract version: 1.0.0。公开 surface 位于 @prologue/sdk/skill；manifest schemaVersion 独立于 npm package semver。

## 公共类型

~~~ts
type SkillManifest = {
  schemaVersion: "1";
  id: string;
  version: string;
  description: string;
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  execution:
    | { kind: "finite"; steps: readonly FiniteSkillStep[];
        limits: { modelCalls: number; capabilityCalls: number; totalSteps: number } }
    | { kind: "INLINE"; contentRef: ResultResourceRef }
    | { kind: "FORK"; contentRef: ResultResourceRef };
  permissions: PermissionNarrowing;
  allowedToolRefs: readonly ExactRef<"tool">[];
  trigger: { userInvocable: boolean; autoInvocable: boolean };
  timeoutMs: number;
  idempotency: "none" | "caller_key" | "pure";
};

type SkillIntent = {
  ref: ExactRef<"skill-intent">;
  skillRef: ExactRef<"skill">;
  runRef?: ExactRef<"agent-run">;
  turnRef?: ExactRef<"turn">;
  ownerFingerprint: string;
  argsHash: string;
  contentHash: string;
  effectivePermissionHash: string;
  expiresAt: string;
};
~~~

## 条款

### CTR-ITEM-20-001 — input

runtime.skills 提供 register、update、unregister、get、list、discover、prepareIntent、acceptIntent、invoke。register 必须含 manifest、content 或 content resource、origin、license metadata 与 idempotencyKey；update/unregister 需要 expectedRevision。invoke 只接受 ExactRef 或未过期 SkillIntent，不接受名称解析 latest。

### CTR-ITEM-20-002 — output

CRUD 返回 immutable SkillSnapshot/receipt；discover 返回候选、冲突、ignored 数量和 source fingerprint，不自动注册。prepareIntent 返回 SkillIntent 与安全预览；accept/invoke 返回 OperationHandle，INLINE 的结果是 ContextFragment/typed result，FORK 的结果仅为 `childRef: ExactRef<"subagent-run">`、summary 与 ResultResourceRef。

### CTR-ITEM-20-003 — error

稳定错误冻结为：

| code | category | retryable | recovery |
|---|---|---:|---|
| `SKILL_INVALID_MANIFEST` | validation | false | none |
| `SKILL_NOT_FOUND` | validation | false | none |
| `SKILL_REVISION_CONFLICT` | conflict | true | resume |
| `SKILL_SOURCE_DENIED` | policy | false | none |
| `SKILL_HASH_MISMATCH` | conflict | true | resume |
| `SKILL_INTENT_EXPIRED` | conflict | true | resume |
| `SKILL_PERMISSION_ESCALATION` | policy | false | none |
| `SKILL_ARGUMENT_INVALID` | validation | false | none |
| `SKILL_MODE_UNAVAILABLE` | unavailable | false | none |
| `SKILL_TIMEOUT` | unavailable | true | retry |
| `SKILL_RECONCILIATION_REQUIRED` | reconciliation | false | reconcile |

错误 details 不回显 Skill 正文、git credential、路径或子任务 transcript。

### CTR-ITEM-20-004 — 权限与调用

effective permissions = Runtime/Host permission ∩ AgentStartInput ∩ Character binding ∩ Plugin grant ∩ Skill manifest。任何 deny 或 hard deny 优先。INLINE 只产生标记为 untrusted skill content 的 ContextFragment；FORK 通过 Subagent use-case 创建权限岛。$ARGUMENTS 替换在 schema 校验后进行，未使用参数和最终内容 hash 进入 receipt。

### CTR-ITEM-20-005 — discovery 与 pack

SkillSourcePort 返回数据与 provenance，不返回可执行对象。目录发现必须拒绝越 root symlink、device file 与超限条目，并合并项目 ignore。git pack 只接受 Host 网络 port、allowlisted URL、immutable commit；branch/tag 只可用于 resolve，最终 snapshot 必须记录 commit。

### CTR-ITEM-20-006 — mock

createSkillTestKit 提供内存 registry、虚拟目录、deterministic hash/clock、fake child runner。它复用生产 manifest validator、ignore matcher、permission evaluator 和 intent validator；没有注入 Host network 时 git pack 必须报 SKILL_MODE_UNAVAILABLE，不能返回虚假成功。

### CTR-ITEM-20-007 — consumer

消费者为 AgentStart resolution、Character binding、Plugin installer、Command registry 和第三方 App Admin。消费者持有 ExactRef/SkillIntent；Plugin 只声明 ref，不能取得 Skill repository 或执行 handle。

### CTR-ITEM-20-008 — version

注册后的 SkillSnapshot 内容不可变；更新产生新 revision/version。运行中的 Run 冻结 snapshot fingerprint。manifest 增加 optional 字段可 minor 演进；权限、默认执行模式或输入解释发生不兼容变化必须 major，并要求显式迁移。

### CTR-ITEM-20-009 — idempotency 与恢复

register、finite invocation 和 FORK 创建要求 idempotencyKey。INLINE 在 committed ContextPack 后重复 accept 返回同一 receipt；finite workflow 从 committed step receipt 恢复；FORK 在 child 已创建后崩溃时通过 `childRef: ExactRef<"subagent-run">` 对账。无法确认步骤/子任务创建结果则 reconciliation_required，不新建第二个步骤或 child。

### CTR-ITEM-20-010 — finite Skill 与完整 Skill package 的边界

`finite` 是 App-owned、静态有界的 exact step recipe；每步只能引用已冻结的 Product Function、Tool、MCP Tool 或 pure transform ref，并声明 typed input/output binding、onError=`stop | continue_with_error | compensate` 与单步 deadline。注册时 DAG 必须无环，`totalSteps/modelCalls/capabilityCalls` 有硬上限；运行时不得动态追加步骤、ReAct、自主发现新 Tool、spawn Subagent、提升权限或读取未声明上下文。完整 Skill package 使用 `INLINE/FORK`，可携带 instruction content、discovery/provenance 与权限岛，但仍不能绕过 Agent/Tool/Effect。两类拥有不同 snapshot fingerprint，互相转换必须创建新 version。

finite step 的 Tool/MCP 副作用仍逐步进入 Effect Ledger；`compensate` 只是显式调用另一个已声明 step，不声称事务回滚。输出包含每步 Operation/Effect/ResultResource refs、skipped/failed steps 和最终 typed result；任何 unknown Effect 立即停止并进入 `SKILL_RECONCILIATION_REQUIRED`。

## 完整 public / port signatures

```ts
type SkillState = "active" | "disabled" | "tombstoned";
type SkillIntentState = "prepared" | "accepted" | "rejected" | "expired";
type SkillInvocationState =
  | "prepared"
  | "running"
  | "waiting_child"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation_required";
type FiniteStepState =
  | "pending"
  | "ready"
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "compensating"
  | "compensated"
  | "reconciliation_required";

interface SkillSnapshot {
  schemaVersion: 1;
  ref: ExactRef<"skill">;
  state: SkillState;
  registryRevision: number;
  semanticVersion: string;
  manifest: SkillManifest;
  contentHash: string;
  sourceFingerprint: string;
  snapshotFingerprint: string;
}

interface SkillFacade {
  register(input: SkillRegisterInput): Promise<SkillMutationReceipt>;
  update(input: SkillUpdateInput): Promise<SkillMutationReceipt>;
  unregister(input: SkillUnregisterInput): Promise<SkillMutationReceipt>;
  get(ref: ExactRef<"skill">): Promise<SkillSnapshot>;
  list(input: SkillListQuery): Promise<SkillPage>;
  discover(input: SkillDiscoveryInput): Promise<SkillDiscoveryReport>;
  prepareIntent(input: {
    skillRef: ExactRef<"skill">;
    runRef?: ExactRef<"agent-run">;
    turnRef?: ExactRef<"turn">;
    args: CanonicalValue;
    deadlineAt: string;
    idempotencyKey: string;
  }): Promise<SkillIntent>;
  acceptIntent(input: {
    intentRef: ExactRef<"skill-intent">;
    idempotencyKey: string;
    abortSignal?: AbortSignal;
  }): Promise<SkillInvocationHandle>;
  invoke(input: {
    skillRef: ExactRef<"skill">;
    runRef?: ExactRef<"agent-run">;
    turnRef?: ExactRef<"turn">;
    args: CanonicalValue;
    idempotencyKey: string;
    abortSignal?: AbortSignal;
  }): Promise<SkillInvocationHandle>;
}

interface SkillRepositoryPort {
  create(input: SkillCreateRecord): Promise<SkillMutationReceipt>;
  compareAndSet(input: SkillMutationRecord): Promise<SkillMutationReceipt>;
  tombstone(input: SkillDeleteRecord): Promise<SkillMutationReceipt>;
  get(ref: ExactRef<"skill">): Promise<SkillSnapshot | undefined>;
  list(input: SkillRepositoryQuery): Promise<SkillPage>;
}

interface SkillSourcePort {
  inspect(input: SkillSourceQuery): AsyncIterable<SkillSourceEntry>;
  read(input: SkillSourceRead): Promise<SkillSourceContent>;
}

interface SkillPackFetchPort {
  resolve(input: SkillPackResolveInput): Promise<SkillPackExactCommit>;
  fetch(input: SkillPackFetchInput): Promise<SkillPackSnapshot>;
}

interface FiniteSkillRunnerPort {
  start(input: FiniteSkillRunInput): Promise<FiniteSkillRunSnapshot>;
  resume(input: FiniteSkillResumeInput): Promise<FiniteSkillRunSnapshot>;
  get(ref: ExactRef<"finite-skill-run">): Promise<FiniteSkillRunSnapshot>;
}
```

### Item-owned DTO 闭包

```ts
type FiniteStepCapabilityRef =
  | ExactRef<"product-function">
  | ExactRef<"tool">
  | ExactRef<"mcp-tool">
  | ExactRef<"pure-transform">;
type FiniteStepOnError = "stop" | "continue_with_error" | "compensate";
interface FiniteSkillBinding {
  from: { kind: "args" } | { kind: "step"; stepId: string };
  sourcePointer: string;
  targetPointer: string;
}
interface FiniteSkillStep {
  id: string;
  capabilityRef: FiniteStepCapabilityRef;
  dependsOn: readonly string[];
  inputBindings: readonly FiniteSkillBinding[];
  outputContractRef: ExactRef<"app-contract">;
  onError: FiniteStepOnError;
  compensationStepId?: string;
  deadlineMs: number;
}

interface SkillRegisterInput {
  manifest: SkillManifest;
  content?: SafeInlineText;
  contentRef?: ResultResourceRef;
  origin: "app" | "directory" | "git-pack";
  provenance: string;
  licenseId: string;
  idempotencyKey: string;
}
interface SkillUpdateInput {
  skillRef: ExactRef<"skill">;
  expectedRevision: number;
  manifest: SkillManifest;
  content?: SafeInlineText;
  contentRef?: ResultResourceRef;
  provenance: string;
  licenseId: string;
  idempotencyKey: string;
}
interface SkillUnregisterInput {
  skillRef: ExactRef<"skill">;
  expectedRevision: number;
  idempotencyKey: string;
}
interface SkillMutationReceipt {
  snapshot: SkillSnapshot;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  replayed: boolean;
}
interface SkillListQuery {
  states?: readonly SkillState[];
  cursor?: string;
  limit: number;
}
interface SkillPage { items: readonly SkillSnapshot[]; nextCursor?: string; }

interface SkillDiscoveryInput {
  sourceRef: ExactRef<"skill-source">;
  ignoreSnapshotRef: ExactRef<"ignore-snapshot">;
  maxEntries: number;
  maxBytes: number;
  deadlineAt: string;
  abortSignal?: AbortSignal;
}
interface SkillDiscoveryCandidate {
  candidateRef: ExactRef<"skill-candidate">;
  manifest: SkillManifest;
  contentHash: string;
  sourceFingerprint: string;
  provenance: string;
  licenseId: string;
}
interface SkillDiscoveryReport {
  candidates: readonly SkillDiscoveryCandidate[];
  conflicts: readonly { candidateRef: ExactRef<"skill-candidate">; reasonCode: string }[];
  ignoredCount: number;
  sourceFingerprint: string;
  complete: boolean;
}

interface SkillInvocationHandle {
  invocationRef: ExactRef<"skill-invocation">;
  operationRef: ExactRef<"operation">;
  state: SkillInvocationState;
  mode: "finite" | "INLINE" | "FORK";
  childRef?: ExactRef<"subagent-run">;
  resultRef?: ResultResourceRef;
  replayed: boolean;
}

interface SkillCreateRecord {
  ownerFingerprint: string;
  manifest: SkillManifest;
  contentRef: ResultResourceRef;
  contentHash: string;
  sourceFingerprint: string;
  provenance: string;
  licenseId: string;
  inputFingerprint: string;
  idempotencyKey: string;
}
interface SkillMutationRecord {
  skillRef: ExactRef<"skill">;
  expectedRevision: number;
  manifest: SkillManifest;
  contentRef: ResultResourceRef;
  contentHash: string;
  sourceFingerprint: string;
  provenance: string;
  licenseId: string;
  inputFingerprint: string;
  idempotencyKey: string;
}
interface SkillDeleteRecord {
  skillRef: ExactRef<"skill">;
  expectedRevision: number;
  idempotencyKey: string;
}
interface SkillRepositoryQuery {
  ownerFingerprint: string;
  states?: readonly SkillState[];
  cursor?: string;
  limit: number;
}

interface SkillSourceQuery {
  sourceRef: ExactRef<"skill-source">;
  ignoreSnapshotRef: ExactRef<"ignore-snapshot">;
  maxEntries: number;
  maxBytes: number;
  deadlineAt: string;
}
interface SkillSourceEntry {
  entryRef: ExactRef<"skill-source-entry">;
  kind: "regular-file" | "directory" | "symlink" | "device";
  byteLength?: number;
  contentHash?: string;
  ignored: boolean;
  rejectionCode?: string;
}
interface SkillSourceRead {
  sourceRef: ExactRef<"skill-source">;
  entryRef: ExactRef<"skill-source-entry">;
  expectedContentHash: string;
  maxBytes: number;
}
interface SkillSourceContent {
  contentRef: ResultResourceRef;
  contentHash: string;
  byteLength: number;
  sourceFingerprint: string;
}

interface SkillPackResolveInput {
  packSourceRef: ExactRef<"skill-pack-source">;
  requestedRef: string;
  deadlineAt: string;
}
interface SkillPackExactCommit {
  packSourceRef: ExactRef<"skill-pack-source">;
  commitHash: string;
  provenance: string;
  licenseId: string;
}
interface SkillPackFetchInput {
  exactCommit: SkillPackExactCommit;
  expectedDigest?: string;
  deadlineAt: string;
  idempotencyKey: string;
}
interface SkillPackSnapshot {
  ref: ExactRef<"skill-pack">;
  commitHash: string;
  contentRef: ResultResourceRef;
  contentDigest: string;
  provenance: string;
  licenseId: string;
}

interface FiniteSkillRunInput {
  skillRef: ExactRef<"skill">;
  invocationRef: ExactRef<"skill-invocation">;
  args: CanonicalValue;
  argsHash: string;
  idempotencyKey: string;
  abortSignal?: AbortSignal;
}
interface FiniteSkillResumeInput {
  runRef: ExactRef<"finite-skill-run">;
  expectedRevision: number;
  idempotencyKey: string;
  abortSignal?: AbortSignal;
}
interface FiniteStepReceipt {
  stepId: string;
  state: FiniteStepState;
  operationRef?: ExactRef<"operation">;
  effectRef?: ExactRef<"effect">;
  resultRef?: ResultResourceRef;
  errorCode?: string;
}
interface FiniteSkillRunSnapshot {
  ref: ExactRef<"finite-skill-run">;
  revision: number;
  skillRef: ExactRef<"skill">;
  invocationRef: ExactRef<"skill-invocation">;
  state: SkillInvocationState;
  stepReceipts: readonly FiniteStepReceipt[];
  resultRef?: ResultResourceRef;
}
```

`ExactRef`、`JsonSchema`、`PermissionNarrowing`、`CanonicalValue`、`SafeInlineText`、`ResultResourceRef`、`AbortSignal` 属公共/前置 Contract。finite `totalSteps 1..64`、`modelCalls 0..16`、`capabilityCalls 0..64`、单步 deadline `1..300000 ms`；discovery `maxEntries 1..10000`、`maxBytes 1..67108864`。unknown field、未知 execution kind 或未登记 capability ref fail closed。

Public input 无 owner/app/principal；Runtime 注入 owner fingerprint，intent 必须绑定当前 Runtime 与可选 exact `agent-run`/`turn`。所有 ExactRef kind lower-kebab。

## 参数、版本、finite/full-package 与 Effect 不变量

- args 先按 inputSchema 验证，再以 `JCS-v1` canonicalize/hash。文本内容允许零或一个完整 token `$ARGUMENTS`：一个 token 替换为 canonical JSON text；零 token 仅在 args 等于空对象时允许；多个 token=`SKILL_ARGUMENT_TEMPLATE_INVALID`，非空 args 未消费=`SKILL_ARGUMENTS_UNUSED`。不进行 shell interpolation/escaping。
- `registryRevision` 是 owner registry CAS revision；`semanticVersion` 是 manifest author version。任一内容/permission/execution/binding/hash 变化必须新 registry revision；不兼容 schema/behavior 要求 semantic major。相同 semantic version 不得对应不同 content hash。
- intent `prepared→accepted|rejected|expired`；accepted terminal 且绑定 snapshot/owner/run/args/content/permission hashes。Invocation terminal 不回退。
- intent 带 `turnRef` 时，accept 必须复验同一 active Run/Turn；stop/retry/restore 产生的新 Turn 不能消费旧 intent。Skill 不拥有 Call/Iteration/lane availability，只消费 ITEM-03/04/08 canonical refs/receipts。
- finite 与完整 Skill package 是同一 public Skill union 的不同 snapshot kind：finite 只有静态 exact DAG；INLINE/FORK 才有 instruction content/full package behavior。转换必须新 semantic version + registry revision。
- finite Tool/MCP side effect 使用 canonical Effect class/state；unknown Effect 时 step/run=`reconciliation_required`，后续与 compensation dispatch=0。compensation 是声明式新 Effect，不宣称 rollback。
- FORK 只经 ITEM-17 spawn；父只得 `ExactRef<"subagent-run">`、summary、ResultResource/evidence refs，绝不接收 raw transcript。

扩展错误：

| code | category | retryable | recovery |
|---|---|---:|---|
| `IDEMPOTENCY_CONFLICT` | conflict | false | none |
| `SKILL_ARGUMENT_TEMPLATE_INVALID` | validation | false | none |
| `SKILL_ARGUMENTS_UNUSED` | validation | false | none |
| `SKILL_SEMVER_CONFLICT` | conflict | false | none |
| `SKILL_SOURCE_INCOMPLETE` | unavailable | true | retry |
| `SKILL_STEP_BINDING_INVALID` | validation | false | none |
| `SKILL_DAG_CYCLE` | validation | false | none |
| `SKILL_LIMIT_EXCEEDED` | validation | false | none |
| `SKILL_CHILD_OUTCOME_UNKNOWN` | reconciliation | false | reconcile |
| `SKILL_PACK_LICENSE_DENIED` | policy | false | none |

Manifest/snapshot、intent、invocation、finite step/receipt、discovery/source、pack provenance protocols 分别版本化。改变 parameter expansion、semantic/revision relation、permission intersection、finite/full boundary、Effect/recovery/FORK result 属 breaking/security review。
