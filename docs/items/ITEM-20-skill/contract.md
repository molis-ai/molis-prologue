# ITEM-20 Skill 合同

## 合同版本

Contract version: 1.1.0-rc.1。公开 surface 位于 @prologue/sdk/skill；manifest schemaVersion 独立于 npm package semver。

## 公共类型

~~~ts
type SkillManifest = {
  schemaVersion: "1"; // leftover 钉恰好 "1"；P0 Domain validateSkillManifestIdentityV1。head 信封 P0 Domain validateSkillManifestHeadV1 抽出 { schemaVersion, id, version, description } 调 ID，不得把 execution/idempotency/trigger 喂给 ID
  id: string; // leftover 钉 identity UTF-8 1..256；P0 Domain validateSkillManifestIdentityV1
  version: string; // leftover 钉 identity UTF-8 1..256
  description: string; // leftover 钉 identity UTF-8 1..256，不发明 ExactRef 正则
  inputSchema: JsonSchema;
  outputSchema?: JsonSchema;
  execution:
    | { kind: "finite"; steps: readonly FiniteSkillStep[]; // leftover 钉 dense 1..64、跨步 unique id、dependsOn/compensation exists、dependsOn DFS cycle；P0 Domain validateFiniteSkillDagV1；finite execution+DAG 信封 P0 Domain validateFiniteSkillExecutionV1；SkillManifest 核心信封 P0 Domain validateSkillManifestCoreV1；body 信封 P0 Domain validateSkillManifestBodyV1 抽出 { execution, idempotency } 调 CORE，不得把 trigger 喂给 CORE；head 信封 P0 Domain validateSkillManifestHeadV1 抽出 { execution, idempotency, trigger } 调 BODY，不得把 identity 四键喂给 BODY
        limits: { modelCalls: number; capabilityCalls: number; totalSteps: number } }
    | { kind: "INLINE"; contentRef: ResultResourceRef }
    | { kind: "FORK"; contentRef: ResultResourceRef };
  permissions: PermissionNarrowing;
  allowedToolRefs: readonly ExactRef<"tool">[]; // leftover 未钉数组长度；HEAD / ENTRY extra，禁止冻数组
  requiredSecrets?: readonly SkillSecretRequirement[];
  resources?: readonly SkillResourceDeclaration[]; // 成员 maxBytes leftover 未钉；禁止冻 resources 信封
  trigger: { userInvocable: boolean; autoInvocable: boolean }; // leftover 钉闭集恰好 { userInvocable, autoInvocable }；typeof boolean；0/1/"true" 非法；P0 Domain validateSkillTriggerV1。SkillManifest body 信封 P0 Domain validateSkillManifestBodyV1：闭集恰好 { execution, idempotency, trigger }；必须抽出 { trigger } 调 TRIGGER。SkillManifest head 信封 P0 Domain validateSkillManifestHeadV1：闭集恰好 { schemaVersion, id, version, description, execution, idempotency, trigger }
  timeoutMs: number; // leftover 未钉数值界；body / head 信封当 extra
  idempotency: "none" | "caller_key" | "pure"; // P0 Domain classifySkillIdempotencyV1({ idempotency })；未知字面 SKILL_INVALID_MANIFEST
};

type SkillSecretRequirement = {
  id: string; // leftover 钉 identity UTF-8 1..256；P0 Domain validateSkillSecretRequirementV1
  kind: "environment" | "credential-file"; // leftover 钉两字面；未知字面 SKILL_INVALID_MANIFEST；P0 Domain validateSkillSecretRequirementV1
  injectionName: string; // leftover 钉 identity UTF-8 1..256，不发明 env-var / path 正则
  required: boolean; // leftover 钉 typeof boolean；0/1/"true" 非法
  setupHintCode: string; // leftover 钉 identity UTF-8 1..256
};

type SkillResourceDeclaration = {
  id: string;
  relativePath: string;
  mediaType: string;
  maxBytes: number; // leftover 未钉数值界；不得挪用 discovery maxBytes 1..67108864；禁止冻本信封
  modelVisible: boolean;
};

type SkillIntent = {
  ref: ExactRef<"skill-intent">; // leftover 钉闭集 { kind, id, revision }；kind==="skill-intent"；intent 核心信封 P0 Domain validateSkillIntentCoreV1：闭集恰好 { ref, skillRef, expiresAt }。不得调用 RESUME / 001-H。禁止独立 { ref }。禁止两键 { ref, skillRef }
  skillRef: ExactRef<"skill">; // leftover 钉同形；kind==="skill"
  runRef?: ExactRef<"agent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="agent-run"；intent run 信封 P0 Domain validateSkillIntentRunV1：闭集恰好 INTENT 三键 + runRef。必须抽出 INTENT 三键。不得把 runRef 喂给 INTENT。禁止独立 { runRef }。缺 runRef 不得退回 INTENT
  turnRef?: ExactRef<"turn">; // leftover 钉闭集 { kind, id, revision }；kind==="turn"；intent turn 信封 P0 Domain validateSkillIntentTurnV1：闭集恰好 RUN 四键 + turnRef。必须抽出 RUN 四键。不得把 turnRef 喂给 RUN。禁止独立 { turnRef }。禁止抽出 INTENT。缺 turnRef 不得退回 RUN
  ownerFingerprint: string; // 001-INTENT extra；公式未钉，禁止 leftover 钉 hash identity
  argsHash: string; // 001-INTENT extra
  contentHash: string; // 001-INTENT extra
  effectivePermissionHash: string; // 001-INTENT extra
  expiresAt: string; // leftover 钉 identity UTF-8 1..256；不是 Date
};
~~~

## 条款

### CTR-ITEM-20-001 — input

runtime.skills 提供 register、update、unregister、get、list、discover、listIndex、view、readResource、prepareIntent、acceptIntent、invoke。register 必须含 manifest、content 或 content resource、origin、license metadata 与 idempotencyKey；update/unregister 需要 expectedRevision。invoke 只接受 ExactRef 或未过期 SkillIntent，不接受名称解析 latest。`listIndex/view/readResource` 是运行时渐进披露面，不授予 registry mutation、source handle 或执行能力。

### CTR-ITEM-20-002 — output

CRUD 返回 immutable SkillSnapshot/receipt；discover 返回候选、冲突、ignored 数量和 source fingerprint，不自动注册。`listIndex` 只返回有界安全索引，`view` 返回 manifest 安全投影与资源 descriptor，`readResource` 把已声明资源发布为 `ResultResourceRef`，三者均返回冻结 snapshot/index fingerprint。prepareIntent 返回 SkillIntent 与安全预览；accept/invoke 返回 OperationHandle，INLINE 的结果是 ContextFragment/typed result，FORK 的结果仅为 `childRef: ExactRef<"subagent-run">`、summary 与 ResultResourceRef。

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
| `SKILL_INDEX_STALE` | conflict | true | resume |
| `SKILL_RESOURCE_NOT_DECLARED` | validation | false | none |
| `SKILL_RESOURCE_TOO_LARGE` | validation | false | none |
| `SKILL_SETUP_REQUIRED` | unavailable | false | setup |
| `SKILL_SECRET_BINDING_MISMATCH` | policy | false | setup |
| `SKILL_MODE_UNAVAILABLE` | unavailable | false | none |
| `SKILL_TIMEOUT` | unavailable | true | retry |
| `SKILL_RECONCILIATION_REQUIRED` | reconciliation | false | reconcile |

错误 details 不回显 Skill 正文、git credential、secret value/binding、路径或子任务 transcript；`SKILL_SETUP_REQUIRED` 只能暴露 requirement id/kind/setupHintCode 与 Skill exact ref，不得要求模型在对话中提交 secret。

### CTR-ITEM-20-004 — 权限与调用

effective permissions = Runtime/Host permission ∩ AgentStartInput ∩ Character binding ∩ Plugin grant ∩ Skill manifest。任何 deny 或 hard deny 优先。INLINE 只产生标记为 untrusted skill content 的 ContextFragment；FORK 通过 Subagent use-case 创建权限岛。$ARGUMENTS 替换在 schema 校验后进行，未使用参数和最终内容 hash 进入 receipt。

`requiredSecrets` 只是 opaque setup requirement，不携带值、绝对路径、provider token 或可解析 credential ref。prepare/accept 绑定 requirement fingerprint；实际 invocation 只能把这些 requirements 交给 ITEM-13 Host secret-binding contract，在 Effect/Policy/Approval/dispatch fence 后由 Host 直接注入 allowlisted environment 或 Host-private credential file。SDK、Skill、Plugin、Tool、日志与模型上下文均不可读回值或真实路径。required binding missing/stale/mismatch 时 invocation/effect/child/process 均为 0。

### CTR-ITEM-20-005 — discovery 与 pack

SkillSourcePort 返回数据与 provenance，不返回可执行对象。目录发现必须拒绝越 root symlink、device file 与超限条目，并合并项目 ignore。git pack 只接受 Host 网络 port、allowlisted URL、immutable commit；branch/tag 只可用于 resolve，最终 snapshot 必须记录 commit。

### CTR-ITEM-20-012 — 渐进式 Skill 索引与资源读取

`listIndex` 输入可选 Run ref、query、cursor、limit，返回按 exact ref 排序的 `SkillIndexPage`；每项只含 exact ref、名称/描述安全摘要、trigger、capability visibility、setup-required boolean 与 snapshot fingerprint。`view` 只接受 exact Skill ref 与可选 expected fingerprint，返回 bounded manifest projection、permission/secret requirement 名称级摘要和 declared resource descriptors，不读取正文。`readResource` 只接受 exact Skill ref、resource id、expected skill/resource fingerprint、byte budget 与 idempotency key；Host 必须在已声明 Skill root 内逐次复验 symlink/type/size/media/fingerprint，把 bytes 直接写入 ITEM-04 staging 并只返回 `ResultResourceRef` 与 receipt。

Run 开始时可冻结一个 `skillIndexFingerprint`；该 Run 的自动发现、prompt/catalog 与 `invoke-skill` 只能消费该 index 中的 exact snapshot。registry/source 变化只能使后续 `view/readResource` 返回 `SKILL_INDEX_STALE` 并要求新 Turn/Run 重建，不能 silent latest。资源内容始终是 untrusted data，不能执行、改变 policy、自动成为 instruction 或绕过 Context budget；`modelVisible=false` 的资源不可进入模型读取面。单页、单项、总字节、并发与 deadline 都必须硬有界。

### CTR-ITEM-20-013 — Skill secret setup 与 Host-only 注入

每个 `SkillSecretRequirement` 的 `id/kind/injectionName` 在单个 manifest revision 内唯一，`injectionName` 必须匹配 Host allowlist 并禁止系统保留名；`credential-file` 只描述逻辑挂载名，不暴露 path。inspect/view/install 可返回 requirement/status=`configured | missing | denied | unavailable` 的安全投影；配置值和 Host binding ref 不属于 public DTO。prepare/accept 冻结 requirements fingerprint；invoke 时由 ITEM-13 Host 按 exact owner/Skill/invocation/attempt/policy/lease/fence 解析并注入，receipt 只保留 requirement id、binding fingerprint 与 injected/denied 状态。Host 不支持该 kind、缺少 required binding、binding revision 漂移或 grant 不匹配时稳定返回 setup/mismatch error，零 dispatch；optional missing 只能保持明确 unavailable capability，不得注入空串、沿用进程环境或从父进程继承。

### CTR-ITEM-20-006 — mock

createSkillTestKit 提供内存 registry、虚拟目录、deterministic hash/clock、fake child runner。它复用生产 manifest validator、ignore matcher、permission evaluator 和 intent validator；没有注入 Host network 时 git pack 必须报 SKILL_MODE_UNAVAILABLE，不能返回虚假成功。

### CTR-ITEM-20-007 — consumer

消费者为 AgentStart resolution、Character binding、Plugin installer、Command registry 和第三方 App Admin。消费者持有 ExactRef/SkillIntent；Plugin 只声明 ref，不能取得 Skill repository 或执行 handle。

### CTR-ITEM-20-008 — version

注册后的 SkillSnapshot 内容不可变；更新产生新 revision/version。运行中的 Run 冻结 snapshot fingerprint。manifest 增加 optional 字段可 minor 演进；权限、默认执行模式或输入解释发生不兼容变化必须 major，并要求显式迁移。

### CTR-ITEM-20-009 — idempotency 与恢复

register、finite invocation 和 FORK 创建要求 idempotencyKey。INLINE 在 committed ContextPack 后重复 accept 返回同一 receipt；finite workflow 从 committed step receipt 恢复；FORK 在 child 已创建后崩溃时通过 `childRef: ExactRef<"subagent-run">` 对账。无法确认步骤/子任务创建结果则 reconciliation_required，不新建第二个步骤或 child。P0 Domain `classifySkillIdempotencyV1({ idempotency })`：`idempotency ∈ none | caller_key | pure`。缺字段、extra-key、未知字面一律 `SKILL_INVALID_MANIFEST`。不发明 `SKILL_IDEMPOTENCY_INVALID`。本刀不 persist、不算 fingerprint。

### CTR-ITEM-20-010 — finite Skill 与完整 Skill package 的边界

`finite` 是 App-owned、静态有界的 exact step recipe；每步只能引用已冻结的 Product Function、Tool、MCP Tool 或 pure transform ref，并声明 typed input/output binding、onError=`stop | continue_with_error | compensate` 与单步 deadline。P0 Domain `classifyFiniteStepOnErrorV1({ onError })` 只接受这三个字面；缺字段、extra-key、未知字面一律 `SKILL_INVALID_MANIFEST`。不发明 `SKILL_ON_ERROR_INVALID`。本刀不读 DAG / `dependsOn` / `compensationStepId`。注册时 DAG 必须无环，`totalSteps/modelCalls/capabilityCalls` 有硬上限；运行时不得动态追加步骤、ReAct、自主发现新 Tool、spawn Subagent、提升权限或读取未声明上下文。P0 Domain `validateFiniteSkillDagV1({ steps })` leftover 钉：dense `1..64`；每员必须调用 `validateFiniteSkillStepV1({ step })`；跨步 `id` unique；`dependsOn` 必须落在本图 id 集，自依赖 → `SKILL_INVALID_MANIFEST`；`compensationStepId` 若出现必须落在本图且 ≠ own id；dependsOn 图 leftover 钉 09-002-D `visiting`/`visited` DFS，长度≥2 环 → `SKILL_DAG_CYCLE`。`length>64` → `SKILL_LIMIT_EXCEEDED`。空数组 / extra / 非 dense / 重复 id / 悬空 → `SKILL_INVALID_MANIFEST`。不发明 `SKILL_DAG_INVALID`。不解 persist。不调用 EXEC / Board `reduceBoardDagV1`。P0 Domain `validateFiniteSkillExecutionV1({ execution })` leftover 钉：必须调用 EXEC 与 DAG；INLINE/FORK 对本刀非法；EXEC 合法但成员 `{}` 仍为 `SKILL_INVALID_MANIFEST`；不解 persist。完整 Skill package 使用 `INLINE/FORK`，可携带 instruction content、discovery/provenance 与权限岛，但仍不能绕过 Agent/Tool/Effect。两类拥有不同 snapshot fingerprint，互相转换必须创建新 version。P0 Domain `classifySkillExecutionKindV1({ kind })`：`kind ∈ finite | INLINE | FORK`。缺字段、extra-key、未知字面一律 `SKILL_INVALID_MANIFEST`。不发明 `SKILL_EXECUTION_KIND_INVALID`。本刀不读 steps/limits/contentRef。

finite step 的 Tool/MCP 副作用仍逐步进入 Effect Ledger；`compensate` 只是显式调用另一个已声明 step，不声称事务回滚。输出包含每步 Operation/Effect/ResultResource refs、skipped/failed steps 和最终 typed result；任何 unknown Effect 立即停止并进入 `SKILL_RECONCILIATION_REQUIRED`。

### CTR-ITEM-20-011 — `invoke-skill` system Tool target

```ts
type InvokeSkillTarget =
  | { skillRef: ExactRef<"skill"> }
  | { skillIntentRef: ExactRef<"skill-intent"> };

interface InvokeSkillToolInput {
  sessionRef: ExactRef<"session">;
  runRef: ExactRef<"agent-run">;
  turnRef: ExactRef<"turn">;
  target: InvokeSkillTarget;
  args: CanonicalValue;
  idempotencyKey: string;
}

interface SkillSystemToolTarget {
  invoke(input: InvokeSkillToolInput, signal?: AbortSignal): Promise<SkillInvocationHandle>;
}
```

ITEM-14 `invoke-skill` 只是该 application contract 的薄 Tool adapter。目标必须是 exact Skill ref 或未过期、与当前 owner/Run/Turn 绑定的 SkillIntent；禁止名称 latest。调用前重算 `parent frozen ∩ Runtime ∩ Host ∩ Policy ∩ Plugin ∩ Skill manifest` 权限岛，结果可与 parent 相等但不可扩大。`model_only` 姿态可以关闭该 Tool；关闭时 catalog 与 `system-tooling` atom 必须同步隐藏，直接调用返回 `SKILL_MODE_UNAVAILABLE` 且 invocation/child/effect=0。

## 完整 public / port signatures

```ts
type SkillState = "active" | "disabled" | "tombstoned"; // P0 Domain classifySkillStateV1({ state })；未知字面 SKILL_INVALID_MANIFEST
type SkillIntentState = "prepared" | "accepted" | "rejected" | "expired"; // P0 Domain classifySkillIntentStateV1({ state })；未知字面 SKILL_INVALID_MANIFEST
type SkillInvocationState =
  | "prepared"
  | "running"
  | "waiting_child"
  | "completed"
  | "failed"
  | "cancelled"
  | "reconciliation_required"; // leftover 钉七字面；未知字面 SKILL_INVALID_MANIFEST。invocation handle 核心信封 P0 Domain validateSkillInvocationHandleCoreV1 不另建 classify，不调用 classifySkillIntentStateV1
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
  schemaVersion: 1; // leftover 钉恰好数字 1；字符串 "1" 非法；snapshot status 信封 P0 Domain validateSkillSnapshotStatusV1：闭集恰好 { schemaVersion, ref, state, registryRevision, semanticVersion }。必须抽出 { state } 调用 classifySkillStateV1，不得把 ref/schemaVersion/registryRevision 喂给 001-G。不得调用 HEAD / PACK / UPDATE / META
  ref: ExactRef<"skill">; // leftover 钉闭集 { kind, id, revision }；kind==="skill"；P0 Domain validateSkillSnapshotStatusV1
  state: SkillState; // P0 Domain classifySkillStateV1({ state })；未知字面 SKILL_INVALID_MANIFEST。STATUS 必须抽出 { state }，禁止整包喂 001-G
  registryRevision: number; // leftover 钉整数 1..2147483647 非 -0
  semanticVersion: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不解 semver
  manifest: SkillManifest; // snapshot 信封 P0 Domain validateSkillSnapshotEnvelopeV1：闭集恰好 { schemaVersion, ref, state, registryRevision, semanticVersion, manifest }。必须抽出 STATUS 五键调用 validateSkillSnapshotStatusV1，抽出 HEAD 七键调用 validateSkillManifestHeadV1，不得把 manifest 喂给 STATUS，不得把 STATUS 五键喂给 HEAD。不得调用 PACK / 001-G
  contentHash: string; // 001-SNAP extra；公式未钉，禁止发明 digest
  sourceFingerprint: string; // 001-SNAP extra；公式未钉
  snapshotFingerprint: string; // 001-SNAP extra；公式未钉
}

interface SkillFacade {
  register(input: SkillRegisterInput): Promise<SkillMutationReceipt>;
  update(input: SkillUpdateInput): Promise<SkillMutationReceipt>;
  unregister(input: SkillUnregisterInput): Promise<SkillMutationReceipt>;
  get(ref: ExactRef<"skill">): Promise<SkillSnapshot>;
  list(input: SkillListQuery): Promise<SkillPage>;
  discover(input: SkillDiscoveryInput): Promise<SkillDiscoveryReport>;
  listIndex(input: SkillIndexQuery): Promise<SkillIndexPage>;
  view(input: SkillViewInput): Promise<SkillView>;
  readResource(input: SkillResourceReadInput): Promise<SkillResourceReadReceipt>;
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

interface SkillResourceReadPort {
  readToResourceStaging(input: SkillResourceHostRead): Promise<SkillResourceHostReceipt>;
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
type FiniteStepOnError = "stop" | "continue_with_error" | "compensate"; // P0 Domain classifyFiniteStepOnErrorV1({ onError })；未知字面 SKILL_INVALID_MANIFEST
interface FiniteSkillBinding {
  from: { kind: "args" } | { kind: "step"; stepId: string }; // P0 Domain classifyFiniteStepBindingFromV1；未知 kind SKILL_INVALID_MANIFEST
  sourcePointer: string; // leftover 钉 identity UTF-8 1..256；P0 Domain validateFiniteSkillBindingV1
  targetPointer: string; // leftover 钉 identity UTF-8 1..256；不解 JSON Pointer
}
interface FiniteSkillStep {
  id: string; // leftover 钉 identity UTF-8 1..256；P0 Domain validateFiniteSkillStepV1；不 mint ExactRef
  capabilityRef: FiniteStepCapabilityRef;
  dependsOn: readonly string[]; // leftover 钉 dense unique 0..64；跨步 exists / 自依赖 / DFS cycle 归 validateFiniteSkillDagV1
  inputBindings: readonly FiniteSkillBinding[];
  outputContractRef: ExactRef<"app-contract">;
  onError: FiniteStepOnError;
  compensationStepId?: string; // leftover 钉：若出现必须落在本图 id 集且 ≠ own id；不解 compensate 调度
  deadlineMs: number;
}

interface SkillRegisterInput {
  manifest: SkillManifest; // register pack 信封 P0 Domain validateSkillRegisterPackV1：闭集恰好 { origin, provenance, licenseId, idempotencyKey, manifest }。必须抽出 META 四键调用 validateSkillRegisterMetaV1，抽出 HEAD 七键调用 validateSkillManifestHeadV1，不得把 manifest 喂给 META，不得把 origin 喂给 HEAD
  content?: SafeInlineText; // 001-PACK extra；001-BLOB extra；禁止 leftover 钉 SafeInlineText identity；禁止 dual-required content + contentRef；禁止缺省退回 PACK
  contentRef?: ResultResourceRef; // leftover 钉闭集 { kind, id, revision }；kind==="result-resource"；register pack blob 信封 P0 Domain validateSkillRegisterPackBlobV1：闭集恰好 PACK 五键 + contentRef。必须抽出 PACK 五键调用 validateSkillRegisterPackV1，不得把 contentRef 喂给 PACK。禁止独立 { contentRef }。缺 contentRef 不得退回 PACK。content extra，禁止 dual-required
  origin: "app" | "directory" | "git-pack"; // P0 Domain classifySkillOriginV1({ origin })；未知字面 SKILL_INVALID_MANIFEST。register meta 信封 P0 Domain validateSkillRegisterMetaV1：闭集恰好 { origin, provenance, licenseId, idempotencyKey }。必须抽出 { origin } 调用 classifySkillOriginV1，不得把三串喂给 001-K
  provenance: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；P0 Domain validateSkillRegisterMetaV1
  licenseId: string; // leftover 钉 identity UTF-8 1..256
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256
}
interface SkillUpdateInput {
  skillRef: ExactRef<"skill">; // leftover 钉闭集 { kind, id, revision }；kind==="skill"；update meta 信封 P0 Domain validateSkillUpdateMetaV1：闭集恰好 { skillRef, expectedRevision, provenance, licenseId, idempotencyKey }。不得调用 META（无 origin）
  expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0
  manifest: SkillManifest; // update pack 信封 P0 Domain validateSkillUpdatePackV1：闭集恰好 { skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest }。必须抽出 UPDATE 五键调用 validateSkillUpdateMetaV1，抽出 HEAD 七键调用 validateSkillManifestHeadV1，不得把 manifest 喂给 UPDATE，不得把 UPDATE 五键喂给 HEAD。不得调用 META / PACK
  content?: SafeInlineText; // 001-REWRITE extra；001-PATCH extra；禁止 leftover 钉 SafeInlineText identity；禁止 dual-required content + contentRef；禁止缺省退回 REWRITE
  contentRef?: ResultResourceRef; // leftover 钉闭集 { kind, id, revision }；kind==="result-resource"；update pack blob 信封 P0 Domain validateSkillUpdatePackBlobV1：闭集恰好 REWRITE 六键 + contentRef。必须抽出 REWRITE 六键调用 validateSkillUpdatePackV1，不得把 contentRef 喂给 REWRITE。禁止独立 { contentRef }。缺 contentRef 不得退回 REWRITE。content extra，禁止 dual-required
  provenance: string; // leftover 钉 identity UTF-8 1..256
  licenseId: string; // leftover 钉 identity UTF-8 1..256
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256
}
interface SkillUnregisterInput {
  skillRef: ExactRef<"skill">; // leftover 钉闭集 { kind, id, revision }；kind==="skill"；unregister meta 信封 P0 Domain validateSkillUnregisterMetaV1：闭集恰好 { skillRef, expectedRevision, idempotencyKey }。不得调用 UPDATE（无 provenance/licenseId）
  expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256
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
  sourceRef: ExactRef<"skill-source">; // leftover 钉闭集 { kind, id, revision }；kind==="skill-source"；discovery 信封 P0 Domain validateSkillDiscoveryInputV1：闭集恰好 { sourceRef, ignoreSnapshotRef, maxEntries, maxBytes }。必须抽出 { maxEntries, maxBytes } 调用 validateSkillDiscoveryBudgetV1，不得把两枚 ExactRef 喂给 001-F
  ignoreSnapshotRef: ExactRef<"ignore-snapshot">; // leftover 钉三键 kind==="ignore-snapshot"
  maxEntries: number; // leftover 钉 1..10000；P0 Domain validateSkillDiscoveryBudgetV1
  maxBytes: number; // leftover 钉 1..67108864
  deadlineAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date。discovery deadlineAt 信封 P0 Domain validateSkillDiscoveryDeadlineV1：闭集恰好 { sourceRef, ignoreSnapshotRef, maxEntries, maxBytes, deadlineAt }。必须抽出 DISCOVER 四键调用 validateSkillDiscoveryInputV1，不得把 deadlineAt 喂给 DISCOVER。不解 Date 先后比较，不发明 SKILL_DISCOVERY_INVALID / prologue.skill.input.v1
  abortSignal?: AbortSignal; // 001-DISCOVER extra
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
  invocationRef: ExactRef<"skill-invocation">; // leftover 钉闭集 { kind, id, revision }；kind==="skill-invocation"；invocation handle 核心信封 P0 Domain validateSkillInvocationHandleCoreV1：闭集恰好 { invocationRef, operationRef, state, mode, replayed }。必须抽出 { kind: mode } 调用 classifySkillExecutionKindV1，不得把 refs/state/replayed 喂给 001-B。禁止独立 { kind }。禁止调用 001-H。禁止 leftover 钉 childRef 与 resultRef 双 NEW optional
  operationRef: ExactRef<"operation">; // leftover 钉同形；kind==="operation"
  state: SkillInvocationState; // leftover 钉七字面 prepared|running|waiting_child|completed|failed|cancelled|reconciliation_required；未知字面 SKILL_INVALID_MANIFEST。不另建 classify。不跑转移表。禁止调用 classifySkillIntentStateV1
  mode: "finite" | "INLINE" | "FORK"; // P0 Domain classifySkillExecutionKindV1({ kind })；本信封必须抽出 { kind: mode }。未知字面 SKILL_INVALID_MANIFEST
  childRef?: ExactRef<"subagent-run">; // leftover 钉闭集 { kind, id, revision }；kind==="subagent-run"；invocation handle childRef 信封 P0 Domain validateSkillInvocationHandleChildV1：闭集恰好 INVOKE 五键 + childRef。必须抽出 INVOKE 五键调用 validateSkillInvocationHandleCoreV1，不得把 childRef 喂给 INVOKE。禁止独立 { childRef }。缺 childRef 不得退回 INVOKE。resultRef extra，禁止 dual-required
  resultRef?: ResultResourceRef; // leftover 钉闭集 { kind, id, revision }；kind==="result-resource"；invocation handle resultRef 信封 P0 Domain validateSkillInvocationHandleYieldV1：闭集恰好 CHILD 六键 + resultRef。必须抽出 CHILD 六键调用 validateSkillInvocationHandleChildV1，不得把 resultRef 喂给 CHILD。禁止独立 { resultRef }。缺 resultRef 不得退回 CHILD。禁止 leftover 钉 ResultResource identity。禁止 dual-required。INVOKE+resultRef 信封 P0 Domain validateSkillInvocationHandleJoinV1：闭集恰好 INVOKE 五键 + resultRef。JOIN 抽出 INVOKE，不是 wrapping INVOKE leftover-pin childRef。必须抽出 INVOKE 五键调用 validateSkillInvocationHandleCoreV1，不得把 resultRef 喂给 INVOKE。禁止独立 { resultRef }。禁止抽出 CHILD/YIELD。禁止 wrapping INVOKE leftover-pin childRef。禁止 wrapping CHILD leftover-pin resultRef。禁止 wrapping YIELD leftover-pin hashes/timeoutMs/content identity。禁止 dual-required。缺 resultRef 不得退回 INVOKE。childRef extra
  replayed: boolean; // leftover 钉 typeof boolean；true 与 false 均合法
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
  entryRef: ExactRef<"skill-source-entry">; // leftover 钉闭集 { kind, id, revision }；kind==="skill-source-entry"；id UTF-8 1..256 且 ^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$；revision 1..2147483647 非 -0；source-entry 信封 P0 Domain validateSkillSourceEntryV1。必须从三键根抽出 { kind } 调用 classifySkillSourceEntryKindV1，不得把 entryRef/ignored 喂给 001-I
  kind: "regular-file" | "directory" | "symlink" | "device"; // P0 Domain classifySkillSourceEntryKindV1({ kind })；未知字面 SKILL_INVALID_MANIFEST。SkillSourceEntry 信封 P0 Domain validateSkillSourceEntryV1：闭集恰好 { entryRef, kind, ignored }
  byteLength?: number; // leftover 未钉数值界；source-entry 信封当 extra；不得挪用 discovery maxBytes 1..67108864
  contentHash?: string; // leftover 未钉 tag/FRAME；source-entry 信封当 extra
  ignored: boolean; // leftover 钉 typeof boolean；0/1/"true" 非法；P0 Domain validateSkillSourceEntryV1
  rejectionCode?: string; // leftover 未钉；source-entry 信封当 extra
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
  packSourceRef: ExactRef<"skill-pack-source">; // leftover 钉闭集 { kind, id, revision }；kind==="skill-pack-source"；pack resolve 信封 P0 Domain validateSkillPackResolveInputV1：闭集恰好 { packSourceRef, requestedRef, deadlineAt }。不得调用 PACK/DISCOVER/DEADLINE。禁止独立 { packSourceRef }
  requestedRef: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 ExactRef 正则
  deadlineAt: string; // leftover 钉 identity UTF-8 1..256；不是 Date。不解 Date 先后比较
}
interface SkillPackExactCommit {
  packSourceRef: ExactRef<"skill-pack-source">; // leftover 钉闭集 { kind, id, revision }；kind==="skill-pack-source"；exact-commit 信封 P0 Domain validateSkillPackExactCommitCoreV1：闭集恰好 { packSourceRef, provenance, licenseId }。不得调用 RESOLVE/PACK/META。禁止独立 { packSourceRef }。commitHash extra
  commitHash: string; // 001-EXACT extra；公式未钉，禁止 leftover 钉 identity
  provenance: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
  licenseId: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
}
interface SkillPackFetchInput {
  exactCommit: SkillPackExactCommit; // fetch 信封 P0 Domain validateSkillPackFetchInputV1：闭集恰好 { exactCommit, deadlineAt, idempotencyKey }。必须抽出 nested exactCommit 调用 validateSkillPackExactCommitCoreV1，不得把 deadlineAt/idempotencyKey 喂给 EXACT。禁止独立 { exactCommit }
  expectedDigest?: string; // 001-FETCH extra；公式未钉，禁止 leftover 钉 identity
  deadlineAt: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate；不是 Date
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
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
  runRef: ExactRef<"finite-skill-run">; // leftover 钉闭集 { kind, id, revision }；kind==="finite-skill-run"；resume 信封 P0 Domain validateFiniteSkillResumeInputV1：闭集恰好 { runRef, expectedRevision, idempotencyKey }。禁止独立 { runRef }。禁止调用 FETCH/EXACT
  expectedRevision: number; // leftover 钉整数 1..2147483647 非 -0；字符串 "1" 非法
  idempotencyKey: string; // leftover 钉 identity UTF-8 1..256，无 NUL / unpaired surrogate
  abortSignal?: AbortSignal; // 001-RESUME extra；不解 abort / timeout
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

`ExactRef`、`JsonSchema`、`PermissionNarrowing`、`CanonicalValue`、`SafeInlineText`、`ResultResourceRef`、`AbortSignal` 属公共/前置 Contract。finite `totalSteps 1..64`、`modelCalls 0..16`、`capabilityCalls 0..64`、单步 deadline `1..300000 ms`；discovery `maxEntries 1..10000`、`maxBytes 1..67108864`。unknown field、未知 execution kind 或未登记 capability ref fail closed。P0 Domain `validateFiniteStepDeadlineV1({ deadlineMs })`：整数 `1..300000`，禁 `-0`。缺字段、extra-key、非整数一律 `SKILL_INVALID_MANIFEST`；越界一律 `SKILL_LIMIT_EXCEEDED`。本刀不读 Date / DAG。P0 Domain `validateSkillDiscoveryBudgetV1({ maxEntries, maxBytes })`：`maxEntries 1..10000`、`maxBytes 1..67108864`，禁 `-0`。缺字段、extra-key、非整数一律 `SKILL_INVALID_MANIFEST`；越界一律 `SKILL_LIMIT_EXCEEDED`。本刀不读 source / fingerprint / Date。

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

## CTR-ITEM-20-014 finite Skill limits domain（001-A）

`WO-ITEM-20-001-A` 已验收 `validateFiniteSkillLimitsV1` 的三键硬上限。不实现 DAG、INLINE/FORK 或 fingerprint。

- **Surface：** `packages/sdk/src/skill/core/domain/finite-limits.ts#validateFiniteSkillLimitsV1`。无 public export。
- **输入 / 输出：** closed `{ totalSteps, modelCalls, capabilityCalls }` → frozen 同三元组。
- **稳定错误：** `SKILL_INVALID_MANIFEST`（decode）、`SKILL_LIMIT_EXCEEDED`（越界）。
- **Mock / 消费方：** focused `FX-ITEM-20-012`。后继 001 finite validator。
- **版本：** `1`。steps/DAG/JsonSchema/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-20-015 Skill execution kind domain（001-B）

`WO-ITEM-20-001-B` 已验收 `classifySkillExecutionKindV1` 的三字面。不实现 DAG、INLINE 正文或 fingerprint。

- **Surface：** `packages/sdk/src/skill/core/domain/execution-kind.ts#classifySkillExecutionKindV1`。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-013`。后继 001 manifest。
- **版本：** `1`。DAG/content/001 整页进入本切片为 breaking。

## CTR-ITEM-20-016 Skill idempotency domain（001-C）

`WO-ITEM-20-001-C` 已验收 `classifySkillIdempotencyV1` 的三字面。不实现 persist 或 fingerprint。

- **Surface：** `packages/sdk/src/skill/core/domain/idempotency.ts#classifySkillIdempotencyV1`。无 public export。
- **输入 / 输出：** closed `{ idempotency }` → frozen `{ idempotency }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-014`。后继 001 manifest。
- **版本：** `1`。persist/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-20-017 Finite step onError domain（001-D）

`WO-ITEM-20-001-D` 已验收 `classifyFiniteStepOnErrorV1` 的三字面。不实现 DAG 或 compensate 目标。

- **Surface：** `packages/sdk/src/skill/core/domain/on-error.ts#classifyFiniteStepOnErrorV1`。无 public export。
- **输入 / 输出：** closed `{ onError }` → frozen `{ onError }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-015`。后继 001 DAG。
- **版本：** `1`。DAG/compensate target/001 整页进入本切片为 breaking。

## CTR-ITEM-20-018 Finite step deadline domain（001-E）

`WO-ITEM-20-001-E` 已验收 `validateFiniteStepDeadlineV1` 的 `1..300000`。不实现 DAG 或 Clock。

- **Surface：** `packages/sdk/src/skill/core/domain/step-deadline.ts#validateFiniteStepDeadlineV1`。无 public export。
- **输入 / 输出：** closed `{ deadlineMs }` → frozen `{ deadlineMs }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`。
- **Mock / 消费方：** focused `FX-ITEM-20-016`。后继 001 DAG。
- **版本：** `1`。DAG/Clock/001 整页进入本切片为 breaking。

## CTR-ITEM-20-019 Skill discovery budget domain（001-F）

`WO-ITEM-20-001-F` 已验收 `validateSkillDiscoveryBudgetV1` 的两界。不实现 source I/O 或 fingerprint。

- **Surface：** `packages/sdk/src/skill/core/domain/discovery-budget.ts#validateSkillDiscoveryBudgetV1`。无 public export。
- **输入 / 输出：** closed `{ maxEntries, maxBytes }` → frozen 同二元组。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`。
- **Mock / 消费方：** focused `FX-ITEM-20-017`。后继 001 discovery。
- **版本：** `1`。source/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-20-020 Skill state domain（001-G）

`WO-ITEM-20-001-G` 已验收 `classifySkillStateV1` 的三字面。不实现转移表或 fingerprint。

- **Surface：** `packages/sdk/src/skill/core/domain/skill-state.ts#classifySkillStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-018`。后继 001 registry。
- **版本：** `1`。转移表/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-20-021 Skill intent state domain（001-H）

`WO-ITEM-20-001-H` 已验收 `classifySkillIntentStateV1` 的四字面。不实现转移表或 persist。

- **Surface：** `packages/sdk/src/skill/core/domain/intent-state.ts#classifySkillIntentStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-019`。后继 001 intent persist。
- **版本：** `1`。转移表/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-20-022 Skill source-entry kind domain（001-I）

`WO-ITEM-20-001-I` 已验收 `classifySkillSourceEntryKindV1` 的四字面。不实现 source I/O 或 fingerprint。

- **Surface：** `packages/sdk/src/skill/core/domain/source-entry-kind.ts#classifySkillSourceEntryKindV1`。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-020`。后继 001-ENTRY source-entry 信封。
- **版本：** `1`。source I/O/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-20-023 Finite step binding-from domain（001-J）

`WO-ITEM-20-001-J` 已验收 `classifyFiniteStepBindingFromV1` 的 `args|step`。不实现 pointer 或 DAG。

- **Surface：** `packages/sdk/src/skill/core/domain/binding-from.ts#classifyFiniteStepBindingFromV1`。无 public export。
- **输入 / 输出：** closed `{ kind:"args" }` 或 `{ kind:"step", stepId }` → frozen 同形状。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-021`。后继 001 DAG。
- **版本：** `1`。pointer/DAG/001 整页进入本切片为 breaking。

## CTR-ITEM-20-024 Skill origin domain（001-K）

`WO-ITEM-20-001-K` 已验收 `classifySkillOriginV1` 的三字面。不实现 source I/O 或 git pack。

- **Surface：** `packages/sdk/src/skill/core/domain/origin.ts#classifySkillOriginV1`。无 public export。
- **输入 / 输出：** closed `{ origin }` → frozen `{ origin }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-022`。后继 001 register / source。
- **版本：** `1`。source I/O/git pack/001 整页进入本切片为 breaking。

## CTR-ITEM-20-025 Skill INLINE/FORK content domain（001-INLINE）

`WO-ITEM-20-001-INLINE` 冻结 `validateSkillInlineForkContentV1`：闭集 `{ execution:{ kind, contentRef } }`。必须调用 001-B。`contentRef` leftover 钉 `ExactRef<"result-resource">`。`finite` 非法。不读正文。不 persist。

- **Surface：** `packages/sdk/src/skill/core/domain/inline-fork-content.ts#validateSkillInlineForkContentV1`。无 public export。
- **输入 / 输出：** closed `{ execution }` → frozen `{ kind:"INLINE"|"FORK", contentRef }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-023`。001-B 回归。不要冻 001 整页。
- **版本：** `1`。DAG / 正文 / persist / 标 001 ready 为 breaking。

## CTR-ITEM-20-026 Skill execution 信封 domain（001-EXEC）

`WO-ITEM-20-001-EXEC` 冻结 `validateSkillExecutionV1`：闭集 `{ execution }`。必须调用 001-A / 001-B / 001-INLINE。finite leftover 钉 `totalSteps===steps.length`，不解码成员。不 persist。

- **Surface：** `packages/sdk/src/skill/core/domain/execution.ts#validateSkillExecutionV1`。无 public export。
- **输入 / 输出：** closed `{ execution }` → frozen INLINE/FORK content 或 finite `{ limits, stepCount }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`。
- **Mock / 消费方：** focused `FX-ITEM-20-024`。001-INLINE 回归。不要冻 001 整页。
- **版本：** `1`。step id 文法 / persist / 标 001 ready 为 breaking。

## CTR-ITEM-20-027 Finite step capabilityRef domain（001-CAP）

`WO-ITEM-20-001-CAP` 冻结 `validateFiniteStepCapabilityRefV1`：闭集 `{ capabilityRef }`。四 kind ExactRef。不解 step id。不 persist。

- **Surface：** `packages/sdk/src/skill/core/domain/capability-ref.ts#validateFiniteStepCapabilityRefV1`。无 public export。
- **输入 / 输出：** closed `{ capabilityRef }` → frozen ExactRef 四 kind。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-025`。001-EXEC 回归。不要冻 001 整页。
- **版本：** `1`。step id 文法 / persist / 标 001 ready 为 breaking。

## CTR-ITEM-20-028 FiniteSkillBinding 信封 domain（001-BIND）

`WO-ITEM-20-001-BIND` 冻结 `validateFiniteSkillBindingV1`：闭集 `{ binding }`。必须调用 001-J。pointer leftover 钉 identity UTF-8 `1..256`。不解 JSON Pointer。不 persist。

- **Surface：** `packages/sdk/src/skill/core/domain/binding.ts#validateFiniteSkillBindingV1`。无 public export。
- **输入 / 输出：** closed `{ binding }` → frozen `{ from, sourcePointer, targetPointer }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-026`。001-J 回归。后继 DAG 成员。
- **版本：** `1`。JSON Pointer 解析器 / step id 文法 / persist / 标 001 ready 为 breaking。

## CTR-ITEM-20-029 FiniteSkillStep 信封 domain（001-STEP）

`WO-ITEM-20-001-STEP` 冻结 `validateFiniteSkillStepV1`：闭集 `{ step }`。必须调用 001-D / 001-E / CAP / BIND。不解 DAG cycle。不 persist。

- **Surface：** `packages/sdk/src/skill/core/domain/finite-step.ts#validateFiniteSkillStepV1`。无 public export。
- **输入 / 输出：** closed `{ step }` → frozen `FiniteSkillStep`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`。
- **Mock / 消费方：** focused `FX-ITEM-20-027`。BIND / 001-E 回归。后继 DAG cycle。
- **版本：** `1`。DAG cycle / persist / 标 001 ready 为 breaking。

## CTR-ITEM-20-030 Finite steps DAG domain（001-DAG）

`WO-ITEM-20-001-DAG` 冻结 `validateFiniteSkillDagV1`：闭集 `{ steps }`。必须调用 STEP。unique / exists / DFS leftover 钉。不 persist。不调用 EXEC。

- **Surface：** `packages/sdk/src/skill/core/domain/finite-dag.ts#validateFiniteSkillDagV1`。无 public export。
- **输入 / 输出：** closed `{ steps }` → frozen `FiniteSkillStep[]`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-20-028`。STEP 回归。后继 persist。不要冻 001 整页。
- **版本：** `1`。persist / EXEC 再包 / 标 001 ready 为 breaking。

## CTR-ITEM-20-031 Finite execution + DAG 信封 domain（001-FINITE）

`WO-ITEM-20-001-FINITE` 冻结 `validateFiniteSkillExecutionV1`：闭集 `{ execution }`。必须调用 EXEC / DAG。INLINE/FORK 非法。不 persist。不调用 INLINE / STEP。

- **Surface：** `packages/sdk/src/skill/core/domain/finite-execution.ts#validateFiniteSkillExecutionV1`。无 public export。
- **输入 / 输出：** closed `{ execution }` → frozen finite `{ kind, limits, steps }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-20-029`。EXEC / DAG 回归。不要冻 001 整页。
- **版本：** `1`。persist / INLINE 正文 / 标 001 ready 为 breaking。

## CTR-ITEM-20-032 SkillManifest 核心信封 domain（001-CORE）

`WO-ITEM-20-001-CORE` 冻结 `validateSkillManifestCoreV1`：闭集 `{ execution, idempotency }`。必须调用 001-C / EXEC；finite 必须调用 FINITE。`timeoutMs` / `requiredSecrets` extra。不 persist。

- **Surface：** `packages/sdk/src/skill/core/domain/manifest-core.ts#validateSkillManifestCoreV1`。无 public export。
- **输入 / 输出：** closed `{ execution, idempotency }` → frozen `{ execution, idempotency }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-20-030`。001-C / EXEC / FINITE 回归。不要冻 001 整页。
- **版本：** `1`。timeout / secrets / persist / 标 001 ready 为 breaking。

## CTR-ITEM-20-033 SkillManifest 身份信封 domain（001-ID）

`WO-ITEM-20-001-ID` 冻结 `validateSkillManifestIdentityV1`：闭集 `{ schemaVersion, id, version, description }`。`schemaVersion` leftover 钉 `"1"`。三身份串 leftover 钉 identity。不解 timeout / secrets / persist。

- **Surface：** `packages/sdk/src/skill/core/domain/manifest-identity.ts#validateSkillManifestIdentityV1`。无 public export。
- **输入 / 输出：** closed `{ schemaVersion, id, version, description }` → frozen identity。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-031`。CORE 回归。不要冻 001 整页。
- **版本：** `1`。timeout / secrets / persist / 标 001 ready 为 breaking。

## CTR-ITEM-20-034 SkillManifest trigger 信封 domain（001-TRIGGER）

`WO-ITEM-20-001-TRIGGER` 冻结 `validateSkillTriggerV1`：闭集 `{ trigger }`。`trigger` 闭集恰好 `{ userInvocable, autoInvocable }`。两键 leftover 钉 `typeof === "boolean"`。不解 timeout 数值界 / secrets 数组 / persist。不调用 CORE / ID / EXEC / 001-C。

- **Surface：** `packages/sdk/src/skill/core/domain/trigger.ts#validateSkillTriggerV1`。无 public export。
- **输入 / 输出：** closed `{ trigger }` → frozen `{ trigger:{ userInvocable, autoInvocable } }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-032`。001-ID 回归。不要冻 001 整页。
- **版本：** `1`。timeout 数值界 / secrets 数组 / persist / 调用 CORE/ID/EXEC / 标 001 ready 为 breaking。

## CTR-ITEM-20-035 SkillSecretRequirement 信封 domain（001-REQ）

`WO-ITEM-20-001-REQ` 冻结 `validateSkillSecretRequirementV1`：闭集 `{ id, kind, injectionName, required, setupHintCode }`。`kind` leftover 钉 `environment|credential-file`。三串 leftover 钉 identity。`required` leftover 钉 boolean。不解数组冲突 / Host 注入 / persist。不调用 plugin Domain。

- **Surface：** `packages/sdk/src/skill/core/domain/secret-requirement.ts#validateSkillSecretRequirementV1`。无 public export。
- **输入 / 输出：** closed `{ id, kind, injectionName, required, setupHintCode }` → frozen 信封。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-20-033`。001-TRIGGER 回归。不要冻 001 整页。
- **版本：** `1`。数组冲突 / Host 注入 / persist / 调用 plugin Domain / 标 001 ready 为 breaking。

## CTR-ITEM-20-036 SkillManifest body 信封 domain（001-BODY）

`WO-ITEM-20-001-BODY` 冻结 `validateSkillManifestBodyV1`：闭集 `{ execution, idempotency, trigger }`。必须抽出 `{ execution, idempotency }` 调用 CORE；抽出 `{ trigger }` 调用 TRIGGER。不得把 trigger 喂给 CORE。`timeoutMs` / `requiredSecrets` / `schemaVersion` / `id` extra。不 persist。

- **Surface：** `packages/sdk/src/skill/core/domain/manifest-body.ts#validateSkillManifestBodyV1`。无 public export。
- **输入 / 输出：** closed `{ execution, idempotency, trigger }` → frozen `{ execution, idempotency, trigger }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。
- **Mock / 消费方：** focused `FX-ITEM-20-034`。001-CORE / 001-TRIGGER / 001-REQ 回归。不要冻 001 整页。
- **版本：** `1`。timeout 数值界 / secrets 数组 / persist / 整包喂 CORE / 标 001 ready 为 breaking。

## CTR-ITEM-20-037 SkillManifest head 信封 domain（001-HEAD）

`WO-ITEM-20-001-HEAD` 冻结 `validateSkillManifestHeadV1`：闭集 `{ schemaVersion, id, version, description, execution, idempotency, trigger }`。必须抽出 `{ schemaVersion, id, version, description }` 调用 ID；抽出 `{ execution, idempotency, trigger }` 调用 BODY。不得把 identity 喂给 BODY。不得把 body 喂给 ID。`timeoutMs` / `requiredSecrets` / `permissions` extra。不 persist。

- **Surface：** `packages/sdk/src/skill/core/domain/manifest-head.ts#validateSkillManifestHeadV1`。无 public export。
- **输入 / 输出：** closed `{ schemaVersion, id, version, description, execution, idempotency, trigger }` → frozen `{ schemaVersion, id, version, description, execution, idempotency, trigger }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`、`SKILL_DAG_CYCLE`。本切片不发 `SKILL_HEAD_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-035`。001-ID / 001-BODY 回归。不要冻 001 整页。
- **版本：** `1`。timeout 数值界 / secrets 数组 / persist / 整包喂 ID/BODY / 独立 ID wrap / 独立 BODY wrap / 标 001 ready 为 breaking。

## CTR-ITEM-20-038 SkillSourceEntry 信封 domain（001-ENTRY）

`WO-ITEM-20-001-ENTRY` 冻结 `validateSkillSourceEntryV1`：闭集 `{ entryRef, kind, ignored }`。必须抽出 `{ kind }` 调用 001-I。`entryRef` leftover 钉 ExactRef `"skill-source-entry"`。`ignored` leftover 钉 boolean。`byteLength` / `contentHash` / `rejectionCode` extra。不解 persist。不发明 `SKILL_SOURCE_ENTRY_INVALID`。

- **Surface：** `packages/sdk/src/skill/core/domain/source-entry.ts#validateSkillSourceEntryV1`。无 public export。
- **输入 / 输出：** closed `{ entryRef, kind, ignored }` → frozen `{ entryRef, kind, ignored }`。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_SOURCE_ENTRY_INVALID` / `SKILL_SOURCE_KIND_INVALID` / `SKILL_SOURCE_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-20-036`。001-I 回归。不要冻 001 整页。
- **版本：** `1`。byteLength 数值界 / contentHash / SkillResourceDeclaration / allowedToolRefs 数组 / persist / 独立 `{ entryRef }` / 整包喂 001-I / 标 001 ready 为 breaking。

## CTR-ITEM-20-039 Skill register meta 信封 domain（001-META）

`WO-ITEM-20-001-META` 冻结 `validateSkillRegisterMetaV1`：闭集 `{ origin, provenance, licenseId, idempotencyKey }`。必须抽出 `{ origin }` 调用 001-K。三串 leftover 钉 identity。`manifest` / `content` / `contentRef` extra。不解 persist。不发明 `SKILL_REGISTER_INVALID`。

- **Surface：** `packages/sdk/src/skill/core/domain/register-meta.ts#validateSkillRegisterMetaV1`。无 public export。
- **输入 / 输出：** closed `{ origin, provenance, licenseId, idempotencyKey }` → frozen 同四键。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_REGISTER_INVALID` / `SKILL_ORIGIN_INVALID` / `SKILL_MODE_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-20-037`。001-K 回归。不要冻 001 整页。
- **版本：** `1`。timeout 数值界 / secrets 数组 / persist / 独立 `{ origin }` / 整包喂 001-K / 标 001 ready 为 breaking。

## CTR-ITEM-20-040 Skill update meta 信封 domain（001-UPDATE）

`WO-ITEM-20-001-UPDATE` 冻结 `validateSkillUpdateMetaV1`：闭集 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey }`。`skillRef` leftover 钉 ExactRef `"skill"`。三串 leftover 钉 identity。`manifest` / `origin` extra。不解 persist。不调用 META。不发明 `SKILL_UPDATE_INVALID`。

- **Surface：** `packages/sdk/src/skill/core/domain/update-meta.ts#validateSkillUpdateMetaV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen 同五键。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_UPDATE_INVALID` / `SKILL_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-20-038`。001-META 回归。不要冻 001 整页。
- **版本：** `1`。timeout 数值界 / secrets 数组 / persist / 独立 `{ skillRef }` / 调用 META / 标 001 ready 为 breaking。

## CTR-ITEM-20-041 Skill discovery 信封 domain（001-DISCOVER）

`WO-ITEM-20-001-DISCOVER` 冻结 `validateSkillDiscoveryInputV1`：闭集 `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes }`。必须抽出 `{ maxEntries, maxBytes }` 调用 001-F。`sourceRef` leftover 钉 ExactRef `"skill-source"`。`deadlineAt` / `abortSignal` extra。不解 persist。不发明 `SKILL_DISCOVERY_INVALID`。

- **Surface：** `packages/sdk/src/skill/core/domain/discovery-input.ts#validateSkillDiscoveryInputV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen 同四键。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_LIMIT_EXCEEDED`。本切片不发 `SKILL_DISCOVERY_INVALID` / `SKILL_SOURCE_DENIED`。
- **Mock / 消费方：** focused `FX-ITEM-20-039`。001-F 回归。不要冻 001 整页。
- **版本：** `1`。deadlineAt / persist / source I/O / 独立 `{ sourceRef }` / 整包喂 001-F / 标 001 ready 为 breaking。

## CTR-ITEM-20-042 Skill unregister meta 信封 domain（001-UNREGISTER）

`WO-ITEM-20-001-UNREGISTER` 冻结 `validateSkillUnregisterMetaV1`：闭集 `{ skillRef, expectedRevision, idempotencyKey }`。`skillRef` leftover 钉 ExactRef `"skill"`。`idempotencyKey` leftover 钉 identity。`provenance` / `origin` extra。不解 persist。不调用 UPDATE。不发明 `SKILL_UNREGISTER_INVALID`。

- **Surface：** `packages/sdk/src/skill/core/domain/unregister-meta.ts#validateSkillUnregisterMetaV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_UNREGISTER_INVALID` / `SKILL_REVISION_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-20-040`。001-UPDATE 回归。不要冻 001 整页。
- **版本：** `1`。persist / 独立 `{ skillRef }` / 调用 UPDATE / 标 001 ready 为 breaking。

## CTR-ITEM-20-043 Skill register pack 信封 domain（001-PACK）

`WO-ITEM-20-001-PACK` 冻结 `validateSkillRegisterPackV1`：闭集 `{ origin, provenance, licenseId, idempotencyKey, manifest }`。必须抽出 META 四键与 HEAD 七键。`content` / `contentRef` extra。不解 persist。不发明 `SKILL_REGISTER_INVALID` / `prologue.skill.input.v1`。

- **Surface：** `packages/sdk/src/skill/core/domain/register-pack.ts#validateSkillRegisterPackV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen 同五键。`manifest` 为 HEAD 七键。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 HEAD 原样码。本切片不发 `SKILL_REGISTER_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-041`。001-META / 001-HEAD 回归。不要冻 001 整页。
- **版本：** `1`。persist / `prologue.skill.input.v1` / content fallback / 独立 `{ manifest }` / 整包喂 META/HEAD / 标 001 ready 为 breaking。

## CTR-ITEM-20-044 Skill update pack 信封 domain（001-REWRITE）

`WO-ITEM-20-001-REWRITE` 冻结 `validateSkillUpdatePackV1`：闭集 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest }`。必须抽出 UPDATE 五键与 HEAD 七键。`content` / `origin` extra。不解 persist。不调用 META / PACK。不发明 `SKILL_REWRITE_INVALID` / `prologue.skill.input.v1`。

- **Surface：** `packages/sdk/src/skill/core/domain/update-pack.ts#validateSkillUpdatePackV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen 同六键。`manifest` 为 HEAD 七键。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 HEAD 原样码。本切片不发 `SKILL_REWRITE_INVALID` / `SKILL_UPDATE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-042`。001-UPDATE / 001-HEAD 回归。不要冻 001 整页。
- **版本：** `1`。persist / `prologue.skill.input.v1` / content fallback / 独立 `{ manifest }` / 整包喂 UPDATE/HEAD / 调用 PACK/META / 标 001 ready 为 breaking。

## CTR-ITEM-20-045 Skill snapshot status 信封 domain（001-STATUS）

`WO-ITEM-20-001-STATUS` 冻结 `validateSkillSnapshotStatusV1`：闭集 `{ schemaVersion, ref, state, registryRevision, semanticVersion }`。必须抽出 `{ state }` 调用 001-G。`manifest` / hashes extra。不解 persist / digest。不调用 HEAD / PACK / UPDATE / META。不发明 `SKILL_SNAPSHOT_INVALID` / `prologue.skill.input.v1`。

- **Surface：** `packages/sdk/src/skill/core/domain/snapshot-status.ts#validateSkillSnapshotStatusV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen 同五键。`state` 为 001-G frozen value。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 001-G 原样码。本切片不发 `SKILL_SNAPSHOT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-043`。001-G 回归。不要冻 001 整页。
- **版本：** `1`。persist / fingerprint digest / manifest fallback / 独立 `{ state }` / 整包喂 001-G / 调用 HEAD/PACK / 标 001 ready 为 breaking。

## CTR-ITEM-20-046 Skill snapshot 信封 domain（001-SNAP）

`WO-ITEM-20-001-SNAP` 冻结 `validateSkillSnapshotEnvelopeV1`：闭集 `{ schemaVersion, ref, state, registryRevision, semanticVersion, manifest }`。必须抽出 STATUS 五键与 HEAD 七键。hashes extra。不解 persist / digest。不调用 PACK / 001-G。不发明 `SKILL_SNAPSHOT_INVALID` / `prologue.skill.input.v1`。

- **Surface：** `packages/sdk/src/skill/core/domain/snapshot-envelope.ts#validateSkillSnapshotEnvelopeV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen 同六键。`manifest` 为 HEAD 七键。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 STATUS / HEAD 原样码。本切片不发 `SKILL_SNAPSHOT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-044`。001-STATUS / 001-HEAD 回归。不要冻 001 整页。
- **版本：** `1`。persist / fingerprint digest / 独立 `{ manifest }` / 整包喂 STATUS/HEAD / 调用 PACK/001-G / 标 001 ready 为 breaking。

## CTR-ITEM-20-047 Skill discovery deadlineAt 信封 domain（001-DEADLINE）

`WO-ITEM-20-001-DEADLINE` 冻结 `validateSkillDiscoveryDeadlineV1`：闭集 `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes, deadlineAt }`。必须抽出 DISCOVER 四键。`deadlineAt` leftover 钉 identity。`abortSignal` extra。不解 Date / persist。不调用 001-F。不发明 `SKILL_DISCOVERY_INVALID` / `prologue.skill.input.v1`。

- **Surface：** `packages/sdk/src/skill/core/domain/discovery-deadline.ts#validateSkillDiscoveryDeadlineV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen 同五键。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 DISCOVER 原样码。本切片不发 `SKILL_DISCOVERY_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-045`。001-DISCOVER 回归。不要冻 001 整页。
- **版本：** `1`。Date 比较 / persist / abortSignal / 独立 `{ deadlineAt }` / 整包喂 DISCOVER / 调用 001-F / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-048 Skill pack resolve 信封 domain（001-RESOLVE）

`WO-ITEM-20-001-RESOLVE` 冻结 `validateSkillPackResolveInputV1`：闭集 `{ packSourceRef, requestedRef, deadlineAt }`。`packSourceRef` leftover 钉 ExactRef `"skill-pack-source"`。`requestedRef` leftover 钉 identity。`deadlineAt` leftover 钉 identity。digest extra。不解 Date / persist。不调用 PACK / DISCOVER / DEADLINE。不发明 `SKILL_PACK_INVALID` / `prologue.skill.input.v1`。

- **Surface：** `packages/sdk/src/skill/core/domain/pack-resolve.ts#validateSkillPackResolveInputV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_PACK_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-046`。001-DEADLINE 回归。不要冻 001 整页。
- **版本：** `1`。digest / persist / Date / 独立 `{ packSourceRef }` / 调用 PACK/DISCOVER/DEADLINE / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-049 Skill pack exact-commit 信封 domain（001-EXACT）

`WO-ITEM-20-001-EXACT` 冻结 `validateSkillPackExactCommitCoreV1`：闭集 `{ packSourceRef, provenance, licenseId }`。`packSourceRef` leftover 钉 ExactRef `"skill-pack-source"`。`provenance` leftover 钉 identity。`licenseId` leftover 钉 identity。`commitHash` extra。不解 Date / persist / digest。不调用 RESOLVE / PACK / META。不发明 `SKILL_PACK_INVALID` / `prologue.skill.input.v1`。

- **Surface：** `packages/sdk/src/skill/core/domain/pack-exact.ts#validateSkillPackExactCommitCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_PACK_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-047`。001-RESOLVE 回归。不要冻 001 整页。
- **版本：** `1`。digest / persist / Date / leftover 钉 commitHash identity / 独立 `{ packSourceRef }` / 调用 RESOLVE/PACK/META / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-050 Skill pack fetch 信封 domain（001-FETCH）

`WO-ITEM-20-001-FETCH` 冻结 `validateSkillPackFetchInputV1`：闭集 `{ exactCommit, deadlineAt, idempotencyKey }`。必须抽出 nested `exactCommit` 调用 EXACT。`deadlineAt` leftover 钉 identity。`idempotencyKey` leftover 钉 identity。`expectedDigest` extra。不解 Date / persist / digest。不调用 RESOLVE / PACK / META。不发明 `SKILL_PACK_INVALID` / `prologue.skill.input.v1`。

- **Surface：** `packages/sdk/src/skill/core/domain/pack-fetch.ts#validateSkillPackFetchInputV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。`exactCommit` 为 EXACT frozen value。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 EXACT 原样码。本切片不发 `SKILL_PACK_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-048`。001-EXACT 回归。不要冻 001 整页。
- **版本：** `1`。digest / persist / Date / leftover 钉 expectedDigest identity / 独立 `{ exactCommit }` / 调用 RESOLVE/PACK/META / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-051 Skill finite resume 信封 domain（001-RESUME）

`WO-ITEM-20-001-RESUME` 冻结 `validateFiniteSkillResumeInputV1`：闭集 `{ runRef, expectedRevision, idempotencyKey }`。`runRef` leftover 钉 ExactRef `"finite-skill-run"`。`expectedRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`abortSignal` extra。不解 persist / timeout / digest。不调用 FETCH / EXACT / PACK。不发明 `SKILL_RESUME_INVALID` / `prologue.skill.input.v1`。

- **Surface：** `packages/sdk/src/skill/core/domain/resume-input.ts#validateFiniteSkillResumeInputV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_RESUME_INVALID` / `SKILL_PACK_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-049`。001-FETCH 回归。不要冻 001 整页。
- **版本：** `1`。persist / timeout / digest / 独立 `{ runRef }` / 调用 FETCH / leftover 钉 hashes identity / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-052 Skill intent 核心信封 domain（001-INTENT）

`WO-ITEM-20-001-INTENT` 冻结 `validateSkillIntentCoreV1`：闭集 `{ ref, skillRef, expiresAt }`。`ref` leftover 钉 ExactRef `"skill-intent"`。`skillRef` leftover 钉 ExactRef `"skill"`。`expiresAt` leftover 钉 identity。`runRef` / hashes extra。不解 Date / persist / digest。不调用 RESUME / 001-H / FETCH。不发明 `SKILL_INTENT_INVALID` / `prologue.skill.input.v1`。缺 `expiresAt` 不得退回两键。

- **Surface：** `packages/sdk/src/skill/core/domain/intent-core.ts#validateSkillIntentCoreV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen 同三键。
- **稳定错误：** `SKILL_INVALID_MANIFEST`。本切片不发 `SKILL_INTENT_INVALID` / `SKILL_INTENT_EXPIRED` / `SKILL_RESUME_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-050`。001-RESUME 回归。不要冻 001 整页。
- **版本：** `1`。digest / persist / Date / leftover 钉 hashes identity / 独立 `{ ref }` / 两键 `{ ref, skillRef }` / 调用 RESUME/001-H / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-053 Skill intent runRef 信封 domain（001-RUN）

`WO-ITEM-20-001-RUN` 冻结 `validateSkillIntentRunV1`：闭集 INTENT 三键 + `runRef`。必须抽出 INTENT 三键调用 `validateSkillIntentCoreV1`。`runRef` leftover 钉 ExactRef `"agent-run"`。`turnRef` / hashes extra。不解 Date / persist / digest。不调用 RESUME / 001-H / FETCH。不发明 `SKILL_INTENT_INVALID` / `prologue.skill.input.v1`。缺 `runRef` 不得退回 INTENT。

- **Surface：** `packages/sdk/src/skill/core/domain/intent-run.ts#validateSkillIntentRunV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen `{ ref, skillRef, expiresAt, runRef }`。前三键为 INTENT frozen 成功值。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 INTENT 原样码。本切片不发 `SKILL_INTENT_INVALID` / `SKILL_INTENT_EXPIRED`。
- **Mock / 消费方：** focused `FX-ITEM-20-051`。001-INTENT 回归。不要冻 001 整页。
- **版本：** `1`。digest / persist / Date / leftover 钉 hashes identity / 独立 `{ runRef }` / 整包喂 INTENT / 缺 runRef 退回 INTENT / 调用 RESUME/001-H / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-054 Skill intent turnRef 信封 domain（001-TURN）

`WO-ITEM-20-001-TURN` 冻结 `validateSkillIntentTurnV1`：闭集 RUN 四键 + `turnRef`。必须抽出 RUN 四键调用 `validateSkillIntentRunV1`。`turnRef` leftover 钉 ExactRef `"turn"`。hashes extra。不解 Date / persist / digest。不调用 INTENT / RESUME / 001-H / FETCH。不发明 `SKILL_INTENT_INVALID` / `SKILL_TURN_INVALID` / `prologue.skill.input.v1`。缺 `turnRef` 不得退回 RUN。

- **Surface：** `packages/sdk/src/skill/core/domain/intent-turn.ts#validateSkillIntentTurnV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ ref, skillRef, expiresAt, runRef, turnRef }`。前四键为 RUN frozen 成功值。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 RUN 原样码。本切片不发 `SKILL_INTENT_INVALID` / `SKILL_INTENT_EXPIRED` / `SKILL_TURN_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-052`。001-RUN 回归。不要冻 001 整页。
- **版本：** `1`。digest / persist / Date / leftover 钉 hashes identity / 独立 `{ turnRef }` / 整包喂 RUN / 抽出 INTENT / 缺 turnRef 退回 RUN / 调用 INTENT/RESUME/001-H / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-055 Skill register pack blob 信封 domain（001-BLOB）

`WO-ITEM-20-001-BLOB` 冻结 `validateSkillRegisterPackBlobV1`：闭集 PACK 五键 + `contentRef`。必须抽出 PACK 五键调用 `validateSkillRegisterPackV1`。`contentRef` leftover 钉 ExactRef `"result-resource"`。`content` extra，禁止 dual-required。不解 persist / timeout 数值界 / secrets 数组 / hashes。不调用 INLINE / META / HEAD。不发明 `SKILL_BLOB_INVALID` / `SKILL_REGISTER_INVALID` / `prologue.skill.input.v1`。缺 `contentRef` 不得退回 PACK。

- **Surface：** `packages/sdk/src/skill/core/domain/register-pack-blob.ts#validateSkillRegisterPackBlobV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ origin, provenance, licenseId, idempotencyKey, manifest, contentRef }`。前五键为 PACK frozen 成功值。`contentRef` leftover ExactRef `"result-resource"`。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 PACK 原样码。本切片不发 `SKILL_BLOB_INVALID` / `SKILL_REGISTER_INVALID` / `SKILL_PACK_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-053`。001-PACK 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 `content` identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 hashes / dual-required `content`+`contentRef` / 独立 `{ contentRef }` / 整包喂 PACK / 缺 contentRef 退回 PACK / 调用 INLINE/META/HEAD / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-056 Skill update pack blob 信封 domain（001-PATCH）

`WO-ITEM-20-001-PATCH` 冻结 `validateSkillUpdatePackBlobV1`：闭集 REWRITE 六键 + `contentRef`。必须抽出 REWRITE 六键调用 `validateSkillUpdatePackV1`。`contentRef` leftover 钉 ExactRef `"result-resource"`。`content` extra，禁止 dual-required。不解 persist / timeout 数值界 / secrets 数组 / hashes。不调用 PACK / BLOB / META / HEAD / INLINE。不发明 `SKILL_PATCH_INVALID` / `SKILL_REWRITE_INVALID` / `prologue.skill.input.v1`。缺 `contentRef` 不得退回 REWRITE。

- **Surface：** `packages/sdk/src/skill/core/domain/update-pack-blob.ts#validateSkillUpdatePackBlobV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest, contentRef }`。前六键为 REWRITE frozen 成功值。`contentRef` leftover ExactRef `"result-resource"`。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 REWRITE 原样码。本切片不发 `SKILL_PATCH_INVALID` / `SKILL_REWRITE_INVALID` / `SKILL_UPDATE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-054`。001-REWRITE 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 `content` identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 hashes / dual-required `content`+`contentRef` / 独立 `{ contentRef }` / 整包喂 REWRITE / 缺 contentRef 退回 REWRITE / 调用 PACK/BLOB/META/HEAD/INLINE / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-057 SkillInvocationHandle 核心信封 domain（001-INVOKE）

`WO-ITEM-20-001-INVOKE` 冻结 `validateSkillInvocationHandleCoreV1`：闭集 `{ invocationRef, operationRef, state, mode, replayed }`。必须抽出 `{ kind: mode }` 调用 001-B。`invocationRef` leftover 钉 ExactRef `"skill-invocation"`。`operationRef` leftover 钉 ExactRef `"operation"`。`state` leftover 钉七字面。`replayed` leftover 钉 boolean。`childRef` extra。`resultRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。extra-result 仍为本刀 extra。不解 persist / digest / timeout。不调用 001-H / PATCH / TURN。不发明 `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `prologue.skill.input.v1`。缺 `mode` 不得退回 001-B。001-B 合法 `{ kind:"INLINE" }` 对本刀非法。

- **Surface：** `packages/sdk/src/skill/core/domain/invocation-handle.ts#validateSkillInvocationHandleCoreV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ invocationRef, operationRef, state, mode, replayed }`。`mode` 为 001-B frozen `kind`。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 001-B 原样码。本切片不发 `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-055`。001-B 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 hashes identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 childRef+resultRef 双 NEW optional / 独立 `{ kind }` / 整包喂 001-B / 缺 mode 退回 001-B / 调用 001-H/PATCH/TURN / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-058 SkillInvocationHandle childRef 信封 domain（001-CHILD）

`WO-ITEM-20-001-CHILD` 冻结 `validateSkillInvocationHandleChildV1`：闭集 INVOKE 五键 + `childRef`。必须抽出 INVOKE 五键调用 `validateSkillInvocationHandleCoreV1`。`childRef` leftover 钉 ExactRef `"subagent-run"`。`resultRef` extra，禁止 dual-required。不解 persist / digest / timeout。不调用 001-B / 001-H / PATCH / TURN。不发明 `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `prologue.skill.input.v1`。缺 `childRef` 不得退回 INVOKE。INVOKE 合法五键对本刀非法。

- **Surface：** `packages/sdk/src/skill/core/domain/invocation-handle-child.ts#validateSkillInvocationHandleChildV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen `{ invocationRef, operationRef, state, mode, replayed, childRef }`。前五键为 INVOKE frozen 成功值。`childRef` leftover ExactRef `"subagent-run"`。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 INVOKE 原样码。本切片不发 `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-056`。001-INVOKE 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 hashes identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 `content` identity / leftover 钉 `resultRef` / dual-required `childRef`+`resultRef` / 独立 `{ childRef }` / 整包喂 INVOKE / 缺 childRef 退回 INVOKE / 调用 001-B/001-H/PATCH/TURN / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-059 SkillInvocationHandle resultRef 信封 domain（001-YIELD）

`WO-ITEM-20-001-YIELD` 冻结 `validateSkillInvocationHandleYieldV1`：闭集 CHILD 六键 + `resultRef`。必须抽出 CHILD 六键调用 `validateSkillInvocationHandleChildV1`。`resultRef` leftover 钉 ExactRef `"result-resource"`。不解 persist / digest / timeout。不调用 INVOKE / 001-B / 001-H / PATCH / TURN。不发明 `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `prologue.skill.input.v1`。缺 `resultRef` 不得退回 CHILD。CHILD 合法六键对本刀非法。

- **Surface：** `packages/sdk/src/skill/core/domain/invocation-handle-yield.ts#validateSkillInvocationHandleYieldV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen `{ invocationRef, operationRef, state, mode, replayed, childRef, resultRef }`。前六键为 CHILD frozen 成功值。`resultRef` leftover ExactRef `"result-resource"`。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 CHILD / INVOKE 原样码。本切片不发 `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `SKILL_INVOKE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-057`。001-CHILD 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 hashes identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 `content` identity / dual-required / 独立 `{ resultRef }` / 整包喂 CHILD / 缺 resultRef 退回 CHILD / 调用 INVOKE/001-B/001-H/PATCH/TURN / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-060 SkillInvocationHandle INVOKE+resultRef 信封 domain（001-JOIN）

`WO-ITEM-20-001-JOIN` 冻结 `validateSkillInvocationHandleJoinV1`：闭集 INVOKE 五键 + `resultRef`。必须抽出 INVOKE 五键调用 `validateSkillInvocationHandleCoreV1`。`resultRef` leftover 钉 ExactRef `"result-resource"`。CHILD 已 leftover 钉 INVOKE+childRef 兄弟信封；JOIN 抽出 INVOKE，不是 wrapping INVOKE leftover-pin childRef。YIELD wrapping CHILD leftover-pin resultRef 是另一闭集，不得重冻。不解 persist / digest / timeout。不调用 CHILD / YIELD / 001-B / 001-H / PATCH / TURN / kernel `validateExactRef`。不发明 `SKILL_JOIN_INVALID` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `prologue.skill.input.v1`。缺 `resultRef` 不得退回 INVOKE。INVOKE 合法五键对本刀非法。本刀合法六键对 INVOKE 非法。CHILD 合法六键对本刀非法。YIELD 合法七键对本刀非法。禁止 wrapping INVOKE leftover-pin childRef。禁止 wrapping CHILD leftover-pin resultRef。禁止 wrapping YIELD leftover-pin hashes/timeoutMs/content identity。禁止 dual-required。

- **Surface：** `packages/sdk/src/skill/core/domain/invocation-handle-join.ts#validateSkillInvocationHandleJoinV1`。无 public export。
- **输入 / 输出：** closed 六键 → frozen INVOKE 五键 + `resultRef`。前五键为 INVOKE frozen 成功值。`resultRef` leftover ExactRef `"result-resource"`。
- **稳定错误：** `SKILL_INVALID_MANIFEST` 及 INVOKE/001-B 原样码。本切片不发 `SKILL_JOIN_INVALID` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-20-058`。001-INVOKE 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 hashes identity / leftover 钉 timeout / leftover 钉 secrets 数组 / leftover 钉 `content` identity / leftover 钉 childRef / wrapping INVOKE leftover-pin childRef / wrapping CHILD leftover-pin resultRef / wrapping YIELD leftover-pin hashes/timeoutMs/content identity / 独立 `{ resultRef }` / 整包喂 INVOKE / 缺 resultRef 退回 INVOKE / 抽出 CHILD/YIELD / dual-required / 重冻 CHILD / 重冻 YIELD / `prologue.skill.input.v1` / 标 001 ready 为 breaking。

## CTR-ITEM-20-061 Skill module-local core（014）

`WO-ITEM-20-014` 把已验收 Domain 收入 `skill/core/{domain,index.ts}`。不改变 Domain 分类/信封行为与错误码；无 public export、无 application/ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/skill/core/index.ts`。既有文件改挂 `core/domain/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-20/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。

### CTR-ITEM-20-062 M3 invoke-skill target（20-011）

`WO-ITEM-20-011` 唯一拥有 `createM3InvokeSkillTargetV1`。`model_only` → `SKILL_MODE_UNAVAILABLE`。否则编译 finite prepared handle。session/run/turn/operation/skill ExactRef 走 in-domain leftover-pin，不调用 kernel `validateExactRef`：own keys 恰 `kind,id,revision`；kind 字面量 `"session"` / `"agent-run"` / `"turn"` / `"operation"` / `"skill"`；id 匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`；revision 为 `Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、`1..2147483647`。same key 绑定首次 ok `operationRef`；mismatch → `SKILL_INVALID_MANIFEST`。handleDigest 唯一算法见 WO §4，不是 skill/args/session/run/turn 证明。不 persist、不执行 runner。不占用 CTR-ITEM-20-011 的 Tool adapter 实现义务。

- **Surface：** `packages/sdk/src/skill/core/domain/m3-invoke-skill.ts#createM3InvokeSkillTargetV1`。types/digest 从 `skill/core/index.ts` 具名导出。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion,executionMode}`。`invoke` 八键 → ok handle 或错误码。ExactRef leftover-pin 与 replay Map write-on-ok 见 WO §4。
- **稳定错误：** `SKILL_INVALID_MANIFEST`、`SKILL_MODE_UNAVAILABLE`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-20-059`。后继 14-013 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、runner 进入本页为 breaking。
