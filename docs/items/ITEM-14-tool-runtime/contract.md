# ITEM-14 Tool Runtime Contract

Contract version `1`. Public入口=`runtime.tools` / `@prologue/sdk/tool`。Persistent manifest、executable attachment、Effect、Host port各有单一owner；catalog永远read-only。

## CTR-ITEM-14-001 Manifest and attachment identity

ACT-001 只冻结 durable decode。`tool/domain` 不得 import `policy/domain`；`EffectClass` / `CapabilityDescriptor` 使用与 CTR-ITEM-12-001 相同的字面闭集。`@prologue/sdk/tool` 本切片不激活。

```ts
type ToolDigest = `sha256:${string}`;
type EffectClass =
  | "safe_read"
  | "mutating_local"
  | "mutating_external"
  | "user_visible_effect"
  | "unknown";
type CapabilityDescriptor =
  | Readonly<{ kind: "path"; operation: "read" | "list" | "search" | "create" | "write" | "delete" }>
  | Readonly<{ kind: "process"; operation: "execute" }>
  | Readonly<{ kind: "network"; operation: "connect" }>
  | Readonly<{ kind: "tool"; operation: "invoke" }>;
type ToolAttachmentState = "attached" | "missing" | "fingerprint-mismatch";

interface CanonicalToolManifestV1 {
  schemaVersion: 1;
  id: string;                       // 1..256 UTF-8; ExactRef id grammar
  semanticVersion: string;          // SemVer 2.0.0, no build metadata, 1..64
  title: string;                    // 1..256 UTF-8; no C0/DEL/unpaired surrogate
  inputSchema: CompiledJsonSchemaV1;
  outputSchema: CompiledJsonSchemaV1;
  effectClass: EffectClass;
  timeoutMs: number;                // integer 100..300000; not -0
  concurrency: Readonly<{ kind: "parallel" | "serial" }>;
  requiredCapabilities: readonly CapabilityDescriptor[]; // 0..16, sorted unique
  implementationKey: string;        // 1..128; ITEM-06 key grammar
  implementationFingerprint: ToolDigest;
}

interface CanonicalToolAttachmentDescriptorV1 {
  implementationKey: string;
  implementationFingerprint: ToolDigest;
}

type ToolManifestResultV1 =
  | Readonly<{ status: "valid"; value: CanonicalToolManifestV1; manifestFingerprint: ToolDigest }>
  | Readonly<{ status: "invalid"; error: ToolManifestError }>;

function canonicalizeToolManifest(input: unknown): ToolManifestResultV1;
function canonicalizeToolAttachmentDescriptor(input: unknown):
  | Readonly<{ status: "valid"; value: CanonicalToolAttachmentDescriptorV1 }>
  | Readonly<{ status: "invalid"; error: ToolManifestError }>;
function matchToolAttachment(
  manifest: CanonicalToolManifestV1,
  descriptor: CanonicalToolAttachmentDescriptorV1 | undefined,
): ToolAttachmentState;
```

Durable registry只保存manifest/schema/fingerprints，不保存callback/object。Domain 只复验已 compiled 的 `CompiledJsonSchemaV1`，不 compile 原始 `JsonSchema`。`manifestFingerprint` 对 schema 只纳入两个 `schemaFingerprint`，prefix=`prologue-tool-manifest-v1`。`matchToolAttachment`：缺 descriptor=`missing`；key 或 fingerprint 不等=`fingerprint-mismatch`；两者 exact 相等=`attached`。不比较 object identity，不调用函数。

Registry `revision:number`与App semanticVersion是两维：ExactRef锁registry revision，manifest锁semanticVersion；任何一维变化不silent latest。execute / `ToolExecutionContext` / `ResultResourceWriter` 不属于本 CTR，见 CTR-002 / ACT-003。

ACT-001 只发射 `TOOL_INPUT_INVALID`。禁止键：`owner`、`callback`、`execute`、`executor`、`attachment`、`validateInput`、`validateOutput`、`permissionSnapshotRef`、`latest`、`version`。

## CTR-ITEM-14-002 Public facade and execute input

```ts
interface ToolExecutableAttachment<I, O> {
  implementationKey: string;
  implementationFingerprint: string;
  validateInput(input: unknown): I;
  execute(input: ToolExecutionContext<I>): Promise<O>;
  validateOutput(output: unknown): O;
}
interface ToolExecutionContext<I> {
  callRef: ExactRef<"tool-call">;
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  toolRef: ExactRef<"tool">;
  input: I;
  signal: AbortSignal;
  resultResources: ResultResourceWriter; // ITEM-04 writer；ACT-003 前不得实现
}
interface ToolsFacade {
  register(input: { manifest: CanonicalToolManifestV1; attachment: ToolExecutableAttachment<unknown, unknown>; idempotencyKey: string }): Promise<ToolSnapshot>;
  update(input: { toolRef: ExactRef<"tool">; expectedRevision: number; manifest: CanonicalToolManifestV1; attachment: ToolExecutableAttachment<unknown, unknown>; idempotencyKey: string }): Promise<ToolSnapshot>;
  unregister(input: { toolRef: ExactRef<"tool">; expectedRevision: number; idempotencyKey: string }): Promise<ToolMutationReceipt>;
  attach(input: { toolRef: ExactRef<"tool">; attachment: ToolExecutableAttachment<unknown, unknown> }): Promise<ToolAttachmentReceipt>;
  get(ref: ExactRef<"tool">): Promise<ToolSnapshot>;
  list(input: ToolCatalogQuery): Promise<ToolCatalogPage>;
  execute(input: ExecuteToolInput, options?: { signal?: AbortSignal }): Promise<ToolExecutionHandle>;
}
interface ExecuteToolInput {
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  toolRef: ExactRef<"tool">;
  input: CanonicalValue;
  permissionSnapshotRef: ExactRef<"permission-snapshot">;
  idempotencyKey: string;
  timeoutMs?: number;
}
interface ToolSnapshot {
  ref: ExactRef<"tool">;
  manifest: CanonicalToolManifestV1;
  attachmentState: ToolAttachmentState;
  revision: number;
}
interface ToolMutationReceipt {
  ref: ExactRef<"tool-mutation-receipt">;
  toolRef: ExactRef<"tool">;
  operation: "unregister";
  revision: number;
}
interface ToolAttachmentReceipt {
  ref: ExactRef<"tool-attachment-receipt">;
  toolRef: ExactRef<"tool">;
  implementationFingerprint: string;
  state: "attached" | "rejected";
}
interface ToolCatalogQuery {
  effectClasses?: readonly EffectClass[];
  requiredCapabilityKinds?: readonly string[];
  afterCursor?: string;
  limit: number; // 1..500
}
interface ToolCatalogPage {
  items: readonly ToolSnapshot[];
  nextCursor?: string;
  snapshotRevision: number;
}
interface ToolExecutionHandle {
  callRef: ExactRef<"tool-call">;
  operationRef: ExactRef<"operation">;
  toolRef: ExactRef<"tool">;
  effectRef: ExactRef<"effect">;
  state: ToolCallState;
  revision: number;
  observationRef?: ExactRef<"tool-observation">;
  receiptRef?: ExactRef<"tool-receipt">;
}
```

Public无owner/internal principal。Input先schema/size/JCS；ITEM-15 optional pre-tool transform后必须重validation/hash，再按 Effect prepare→Policy/approval 顺序处理。No same-name latest。Application 若接受原始 `JsonSchema`，必须先 compile 再交 ACT-001 decoder。`ToolExecutableAttachment.execute` 与 `ResultResourceWriter` 仍是 ACT-003 的外国 producer，ACT-001/002 不得实现。

### ACT-002 owned：Admin registration + ephemeral attach + read-only catalog

ACT-002 只拥有 register/update/unregister/attach/get/list 的 **internal** 实现。不激活 `@prologue/sdk/tool`，不实现 `execute`。本切片不接受原始 `JsonSchema`，只把 unknown/compiled 交 `canonicalizeToolManifest`。

Admin kind **必须** 是 ITEM-06 已指定的 `"tool"`，delete=`enabled` / `revoke_on_next_use`，registration path=`packages/sdk/src/tool/admin-registration.ts`。禁止第二 kind。`resourceId=manifest.id`。live state 恒 `active`。no-active declaration 硬编码 `{schemaVersion:1,kind:"tool",registrationVersion:1,contractId:"CTR-ITEM-14-002",activeReferenceCreatePaths:"none"}`，只消费 `createNoActiveReferenceTruthAdapter`。

codec 名字（不是 hex）：definition/filter/summary schema=`tool-definition-v1`/`tool-filter-v1`/`tool-summary-v1`；snapshot store id=`admin-snapshot-tool` / version=`1`；stored-record 由 ITEM-06 公式 `admin-stored-record-tool`。Admin `parse` **只** 调用 14-001 `canonicalizeToolManifest`。store `canonicalBytes` = `UTF8("prologue-tool-manifest-store-v1\0") || encodeCanonicalJsonValueV1(full CanonicalToolManifestV1)`，limits 见 WO-ITEM-14-002；失败 `CONTRACT_MISMATCH`。`manifestFingerprint` 仍只由 001 计算。snapshot encode 是 registration-private，不得作为 fixture hex/preimage。

ITEM-06 attachment descriptor 唯一映射：`ref` = 当前 `ExactRef<"tool">`，`key` = `implementationKey`，`version` = `semanticVersion`，`fingerprint` = `implementationFingerprint`。callback 只进 process-local `Object.is` registry；restart 清空后 `matchToolAttachment` = `missing`，`resolveLease` = `TOOL_IMPLEMENTATION_UNAVAILABLE`。catalog/get/list 不得返回 callback/execute。

`ToolCatalogPage.snapshotRevision` = 本页 max `ref.revision`，空页=`0`。`nextCursor` 透传 Admin/Host cursor。filter 只认 `effectClasses` membership 与 `requiredCapabilityKinds` 全包含。`limit` 1..500。

Application 只经 `tool/ports/tool-admin.ts` 使用 Admin；不得 import `tool/admin-registration.ts`。Store/Clock/`IDEMPOTENCY_CONFLICT`/`CONTRACT_MISMATCH` 保持原 owner。本切片可发射 `TOOL_INPUT_INVALID`、`TOOL_NOT_FOUND`、`TOOL_VERSION_STALE`、`TOOL_IMPLEMENTATION_UNAVAILABLE`、`TOOL_ATTACHMENT_MISMATCH`。

## CTR-ITEM-14-003 Broker/state/output

```ts
type ToolCallState = "prepared" | "awaiting-approval" | "authorized" |
  "dispatching" | "observing" | "succeeded" | "failed" | "cancelled" |
  "reconciliation-required";
```

Single broker流程：freeze exact manifest+attachment → validate/canonicalize → optional Hook transform + revalidate/hash → ITEM-10 prepare Effect → ITEM-12 evaluate → ITEM-10 authorize/fence → attachment/Host execute → validate output → ResultResource/observation → Effect/Tool receipts/outbox。ToolReceipt含tool ref+semanticVersion+implementation fingerprint、input hash、Effect/Policy/Host refs、timing、output/result refs与truthful side-effect outcome。Output schema失败不抹掉已发生Effect receipt。

## CTR-ITEM-14-004 Proposal prepare/confirm

Proposal Tool prepare产生bounded preview/ref/effect，不执行target effect。Confirm输入proposal exact ref/expected revision/current target fingerprint、matching grant/Policy；implementation/version/input/Hook/policy/target任一变化拒绝。File proposal还必须由ITEM-13验证before-mutation checkpoint；无checkpoint不能dispatch。

## CTR-ITEM-14-005 Scheduler

同turn calls获`logicalIndex`按model call order。Prepared adapter解析internal resource lock keys（caller不可伪造）。无冲突且manifest parallel可并行；serial或同lock key严格FIFO。Completion event有occurredAt和logicalIndex；transcript observations按logicalIndex commit。P0 Domain `classifyToolCompletionOrderV1({ completions })`：每条闭集 `{ ref, logicalIndex, occurredAtMs }`。`occurredAtMs` 是已复制的 ITEM-04/02 wall-time 整数事实（`0..MAX_SAFE_INTEGER`，禁 `-0`），不是 ClockReading，不调 ClockPort。`commitRefs` 只按 logicalIndex 升序；occurredAtMs 倒序不得改变 commit 序。缺字段、extra-key、未知形状一律 `TOOL_SCHEDULE_INPUT_INVALID`。本分类不写 journal、不 dispatch、不算 fingerprint。Sibling失败默认不取消其他无依赖call；Operation显式`cancel-siblings` policy除外且不撤销已dispatch effect。P0 Domain `classifyToolSiblingCancelV1({ siblingFailurePolicy, siblings })`：`siblingFailurePolicy ∈ continue | cancel-siblings`。`continue` 即本段已写的「默认不取消」。缺字段、extra-key、未知字面一律 `TOOL_SCHEDULE_INPUT_INVALID`。不发明 `TOOL_SIBLING_POLICY_INVALID`。`cancel-siblings` 只把 `dispatched=false` 的 `ref` 写入 `cancelRefs`；`dispatched=true` 永不进入。本刀不读依赖图、不算 fingerprint、不 dispatch。

## CTR-ITEM-14-006 Web fetch

Web fetch只接受`https` public target与bounded options，不接受consumer headers/model credentials/cookies。Host对initial/every DNS+redirect effective target做ITEM-12 assert；private/loopback/link-local/credential URL/non-HTTPS deny。Response MIME allowlist、compressed/decompressed bytes、redirects、time limits固定；output去script/event handler/active content成为inert ResultResource并标untrusted provenance。No browser execution。

## CTR-ITEM-14-007 Builtin adapters and unique owner

ITEM-14唯一拥有：

| Builtin id | Effect/default | Delegates |
|---|---|---|
| `read-file` | `safe_read` | ITEM-13 FilePort.readText |
| `search-files` | `safe_read` | list/find/grep |
| `write-file` / `edit-file` | `mutating_local` | prepare/commit patch；checkpoint required |
| `run-command` | `unknown` | CommandPort；Policy可按exact profile收紧 |
| `script` | `unknown` | ScriptPort；source resource/no eval/declared outputs+checkpoints |
| `web-fetch` | `safe_read` + required network capability | web content Host port；只读仍须network policy/Plan gate，不因class自动放行 |
| `ask-user` | `user_visible_effect` | ITEM-10 single `Pending`；不拥有 waiting state |

`tool-search`、multimodal output、parent summary是P1 experimental。`web-search` 由 `CTR-ITEM-14-013` 作为独立、默认关闭的 P1 Provider adapter 交付；它与 `web-fetch` 不共享输入语义或 fallback。ToolSearch只返回bounded catalog snapshots，不给execute handle/attachment。

## CTR-ITEM-14-008 Large output / ResultResource

Inline output≤32KiB且过schema/redaction；超过或binary/multimodal必须ResultResource。Observation只含safe summary、schema result/ref/size/provenance。Parent/MCP summary不能把raw大output注入transcript；conversion failure保留original resource并Tool outcome failed/partial truthful。

## CTR-ITEM-14-009 Errors

| code | category | retryable | recovery |
|---|---|---:|---|
| `TOOL_NOT_FOUND` | validation | false | none |
| `TOOL_VERSION_STALE` | conflict | true | resume |
| `TOOL_INPUT_INVALID` | validation | false | none |
| `TOOL_OUTPUT_INVALID` | validation | false | none |
| `TOOL_POLICY_DENIED` | policy | false | none |
| `TOOL_CONFIRMATION_REQUIRED` | policy | false | resume |
| `TOOL_TIMEOUT` | unavailable | true | retry |
| `TOOL_CANCELLED` | unavailable | false | none |
| `TOOL_OUTCOME_UNKNOWN` | reconciliation | false | reconcile |
| `TOOL_IMPLEMENTATION_UNAVAILABLE` | unavailable | true | resume |
| `TOOL_ATTACHMENT_MISMATCH` | conflict | true | resume |
| `TOOL_RESOURCE_LOCK_CONFLICT` | conflict | true | resume |
| `WEB_TARGET_DENIED` | policy | false | none |
| `WEB_RESPONSE_INVALID` | validation | false | none |
| `WEB_SEARCH_PROVIDER_UNAVAILABLE` | unavailable | false | resume |
| `WEB_SEARCH_CONFIG_STALE` | conflict | true | resume |
| `WEB_SEARCH_POLICY_DENIED` | policy | false | none |
| `WEB_SEARCH_RESULT_INVALID` | validation | false | none |
| `WEB_SEARCH_OUTCOME_UNKNOWN` | reconciliation | false | reconcile |
| `CHECKPOINT_REQUIRED` | policy | false | none |
| `SCRIPT_SOURCE_INVALID` | validation | false | none |

ACT-001 只发射 `TOOL_INPUT_INVALID`。`TOOL_ATTACHMENT_MISMATCH` / `TOOL_IMPLEMENTATION_UNAVAILABLE` 是 registry/broker 码；decode 的 mismatch 只表现为 `ToolAttachmentState`。

## CTR-ITEM-14-010 Mock

MockToolRuntime使用production manifest/attachment separation、registry、broker、scheduler、schema、ITEM-10/12 contracts；fixture attachment可delay/crash/unknown。Mock不能证明network/file/process/checkpoint security。

## CTR-ITEM-14-011 Consumer

App可register/attach narrow Tool、query catalog、execute finite workflow、subscribe events/respond HITL。Agent loop只消费canonical observation。Consumer不能从catalog取得attachment/port、构造grant/fence或直接call implementation。

## CTR-ITEM-14-012 Versioning

Manifest schema、Effect class、attachment fingerprint、broker order、lock resolution、builtin id/semantics、web policy、output threshold、idempotency均versioned。改变effect/capability/schema/idempotency必须new semanticVersion+registry revision。运行中unregister不改变frozen snapshot；后续execute unavailable或显式old snapshot。ACT-001 decode schema / fixture `item-14-fixture/1`；改 bounds、fingerprint prefix、禁止集或把 execute 放回 Domain 均须 review。

## CTR-ITEM-14-013 Web search Provider adapter（P1）

`web-search` 是与 `web-fetch` 分离的 builtin Tool。它只调用显式选择、已启用且 exact-matched 的 Provider/config；默认未装配且关闭。Public Tool input 不能提交 endpoint、header、cookie、credential、provider callback 或任意 HTTP body：

```ts
interface WebSearchProviderDescriptor {
  ref: ExactRef<"web-search-provider">;
  adapterVersion: string;
  implementationFingerprint: string;
  requestSchemaVersion: 1;
  capabilities: Readonly<{
    locale: boolean;
    freshness: boolean;
    domainFilter: boolean;
    maximumResults: number; // 1..20
  }>;
}

interface WebSearchConfigSnapshot {
  ref: ExactRef<"web-search-config">;
  providerRef: ExactRef<"web-search-provider">;
  endpointRef: ExactRef<"network-endpoint">;
  credentialRef?: ExactRef<"credential">;
  enabled: boolean;
  revision: number;
  configFingerprint: string;
}

interface WebSearchInput {
  query: SafeInlineText; // non-empty UTF-8, <= 2 KiB
  providerRef: ExactRef<"web-search-provider">;
  configRef: ExactRef<"web-search-config">;
  permissionSnapshotRef: ExactRef<"permission-snapshot">;
  maxResults: number; // 1..min(20, provider capability)
  locale?: string;
  freshness?: "day" | "week" | "month" | "year"; // P1 Domain classifyWebSearchFreshnessV1({ freshness })；未知字面 TOOL_INPUT_INVALID
  includeDomains?: readonly string[]; // <= 20 canonical public hostnames
  excludeDomains?: readonly string[]; // <= 20 canonical public hostnames
  deadlineAt: string;
  idempotencyKey: string;
}

interface WebSearchResultItem {
  rank: number;
  canonicalUrl: string;
  title: string; // inert safe text, <= 512 bytes
  snippet?: string; // inert safe text, <= 1024 bytes
  bodyRef?: ResultResourceRef;
  publishedAt?: string;
  provenance: Readonly<{
    providerRef: ExactRef<"web-search-provider">;
    configRef: ExactRef<"web-search-config">;
    providerResultIdHash?: string;
    retrievedAt: string;
    responseFingerprint: string;
  }>;
}

interface WebSearchReceipt {
  ref: ExactRef<"web-search-receipt">;
  operationRef: ExactRef<"operation">;
  attemptRef: ExactRef<"attempt">;
  effectRef: ExactRef<"effect">;
  requestedProviderRef: ExactRef<"web-search-provider">;
  effectiveProviderRef: ExactRef<"web-search-provider">;
  configRef: ExactRef<"web-search-config">;
  results: readonly WebSearchResultItem[];
  rawResponseRef?: ResultResourceRef;
  truncated: boolean;
  replayed: boolean;
}

interface WebSearchProviderPort {
  describe(): Promise<WebSearchProviderDescriptor>;
  search(input: WebSearchProviderRequest, context: WebSearchProviderContext):
    Promise<WebSearchProviderResponse>;
}
```

Provider descriptor、config、implementation fingerprint 与 endpoint binding 在 Effect prepare 前冻结；`requestedProviderRef === effectiveProviderRef` 是不变量。missing/disabled/stale config、attachment mismatch、credential unavailable、capability mismatch 或 Host network enforcement unavailable 都在 dispatch 前 fail closed；禁止改用另一 Provider、`web-fetch`、browser 或无凭证模式。

调用链固定为 `web-search builtin → broker prepares canonical network Effect → ITEM-12 Policy/Approval → dispatch fence → Host network port → exact Provider adapter → bounded normalization → ResultResource/receipt`。Host 对 initial endpoint、DNS 与每个 redirect effective target 复验 network policy；private/loopback/link-local、非配置 endpoint、credential URL 与非允许 scheme 拒绝。Adapter 不能接收可读 secret、consumer header/cookie 或 cookie jar；Host 只按 exact config 为目标 endpoint 注入 opaque credential，忽略/隔离 `Set-Cookie`，credential/cookie/authorization 在 request receipt、error、event、result 与 resource metadata 中出现次数为零。

结果按 Provider rank 稳定归一，最多 20 项；重复 canonical URL 只保留首项并记录 truncation。Inline 只允许上面的有界 inert title/snippet；Provider raw response、任意正文、超限 snippet、二进制或扩展 provenance 必须写入标记为 untrusted 的 ResultResource，Tool observation/Event/TaskBoard 只保留安全摘要、计数、hash 与 refs。Provider 返回越界 URL、active content、无 provenance、超限结果或 schema drift 时 `WEB_SEARCH_RESULT_INVALID`，不得发布半成功结果。

取消在 fence 前令 network dispatch=0；fence 后传递 AbortSignal。可证明未 dispatch/known-no-effect 才能失败或取消；已 dispatch 且无 durable receipt 时为 `WEB_SEARCH_OUTCOME_UNKNOWN` / `reconciliation-required`，自动 retry 和 fallback count 均为 0。相同 idempotency key/fingerprint 的 terminal replay 返回原 receipt/resource；不同 fingerprint 为 `IDEMPOTENCY_CONFLICT`。Mock 复用 exact selection、limits、normalization、redaction、cancel/reconcile/no-fallback 状态机，但不能声称证明真实 DNS/redirect、credential injection 或 Host network isolation。改变 selection、config fingerprint、network Effect class、limit、provenance/resource/redaction 或 fallback 语义属于 P1 Contract/security review。

## CTR-ITEM-14-014 P0 system Tool closed set and thin adapters

P0 agent recipe 只能暴露以下 exact builtin ids：

```text
read-file, write-file, edit-file, search-files, run-command, script, web-fetch,
ask-user, exit-plan, spawn-subagent, invoke-skill, taskboard-ingest-plan,
session-list, session-create, session-fork, session-send, session-wait,
session-steer, session-archive, session-inject-items,
browser-control, desktop-control
```

ITEM-14 只拥有这些 Tool 的 manifest、schema、broker adapter 与统一 model-visible output projection；不拥有对应业务状态。Primary service owner 为：

| Tool ids | Delegated primary Contract |
|---|---|
| read/write/edit/search/run/script/web-fetch | CTR-ITEM-14-006/007 及 ITEM-13 ports |
| ask-user | ITEM-10 `Pending(kind=text|single_choice|confirmation)` |
| exit-plan / taskboard-ingest-plan | ITEM-09 mode/Board service |
| spawn-subagent / session-list/create/fork/wait/archive | ITEM-17 orchestration service |
| session-steer | ITEM-08 `steer` |
| invoke-skill | ITEM-20 Skill invocation |
| session-send / session-inject-items | ITEM-29 delivery service |
| browser-control / desktop-control | ITEM-31 UI-control service |

每个 adapter 只做 schema validation、exact-ref 解析、调用 primary application service、将结果投影为统一有界模型视图。Inline 结果共享唯一级限额；超限/正文/二进制只返回 summary + ResultResourceRef，禁止各 builtin 私自截断。模块未装配时 Tool 在 frozen snapshot 中为 unavailable/不可见，调用返回 `CAPABILITY_UNAVAILABLE` 且 primary service/effect dispatch=0。

`web-search` / `tool-search` 保持 P1；Artifact Tool 按 ITEM-23 module-gated 扩展；Memory write 默认不暴露；Effect approval 是 ITEM-10 Pending 而非 Tool。任何新增 P0 system Tool id 或 adapter 改为状态 owner 均是 breaking review。

## CTR-ITEM-14-015 Readonly file builtins（006-A）

`WO-ITEM-14-006-A` 只开放 `read-file` 与 `search-files`。不实现 write/edit/command/script，不调用 `preparePatch` / `commitPatch`，不进入 broker execute。

```ts
interface ReadFileBuiltin {
  readonly builtinId: "read-file";
  readonly effectClass: "safe_read";
  invoke(input: unknown): Promise<BoundedText>;
}

interface SearchFilesBuiltin {
  readonly builtinId: "search-files";
  readonly effectClass: "safe_read";
  invoke(input: unknown): Promise<OpaquePathPage | GrepResultPage>;
}

function createReadFileBuiltin(input: Readonly<{ files: FileReadPort }>): ReadFileBuiltin;
function createSearchFilesBuiltin(input: Readonly<{ files: FileReadPort }>): SearchFilesBuiltin;
```

- factory 闭集键仅 `files`。四个方法必须是 function。允许传入完整 `FilePort` 超集，本切片永不调用 mutation 方法。
- `read-file.invoke` 输入必须是 CTR-ITEM-13-003 `ReadTextInput`；交给 `parseReadTextInput`。
- `search-files.invoke` 在对应 FilePort 闭集上增加 required `mode`：`"list"` / `"find"` / `"grep"`。strip `mode` 后分别交给 `parseListFilesInput` / `parseFindFilesInput` / `parseGrepFilesInput`。
- parse / 形状 / 未知 mode 失败 = `TOOL_INPUT_INVALID`，Port 调用次数 = 0。
- FilePort 稳定码原样抛出，不得洗成 `TOOL_*`。
- 输出 deep-frozen。error/output 不得含绝对路径、callback、secret。
- 无 public export。scripted Port ≠ Host 安全。

## CTR-ITEM-14-016 Tool schedule domain（004-A）

`WO-ITEM-14-004-A` 已验收 `classifyToolScheduleV1` 的波次分类。不实现 dispatch、Clock 或 Host lock。

- **Surface：** `packages/sdk/src/tool/domain/schedule.ts#classifyToolScheduleV1`。无 public export。
- **输入 / 输出：** closed `{ calls }` → frozen `{ waves }`。
- **稳定错误：** `TOOL_SCHEDULE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-14-010`。后继 004 scheduler。
- **版本：** `1`。dispatch/Host/004 整页进入本切片为 breaking。

## CTR-ITEM-14-017 Output placement domain（007-A）

`WO-ITEM-14-007-A` 已验收 `classifyToolOutputPlacementV1` 的 inline/resource 判定。不实现 AskUser 或 Resource persist。

- **Surface：** `packages/sdk/src/tool/domain/output-placement.ts#classifyToolOutputPlacementV1`。无 public export。
- **输入 / 输出：** closed `{ kind, bytes, schemaOk, redacted }` → frozen `{ placement }`。
- **稳定错误：** `TOOL_OUTPUT_PLACEMENT_INVALID`、`TOOL_OUTPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-14-011`。后继 007 projector。
- **版本：** `1`。AskUser/persist/007 整页进入本切片为 breaking。

## CTR-ITEM-14-018 ToolCall execute domain（003-B）

`WO-ITEM-14-003-B` 已验收 `transitionToolCallExecuteV1` 的 authorized 之后状态。不实现 Host execute 或 fence persist。

- **Surface：** `packages/sdk/src/tool/domain/tool-call-execute.ts#transitionToolCallExecuteV1`。无 public export。
- **输入 / 输出：** closed `{ record, command, facts }` → frozen next record。
- **稳定错误：** `TOOL_CALL_INPUT_INVALID`、`TOOL_CALL_INVALID_TRANSITION`。
- **Mock / 消费方：** focused `FX-ITEM-14-012`。后继 003 Host execute。
- **版本：** `1`。Host/fence/10-002 进入本切片为 breaking。

## CTR-ITEM-14-019 Tool sibling-cancel domain（004-B）

`WO-ITEM-14-004-B` 已验收 `classifyToolSiblingCancelV1` 的 sibling cancel 表。不实现 dispatch、Clock 或 fingerprint 复验。

- **Surface：** `packages/sdk/src/tool/domain/sibling-cancel.ts#classifyToolSiblingCancelV1`。无 public export。
- **输入 / 输出：** closed `{ siblingFailurePolicy, siblings }` → frozen `{ cancelRefs }`。
- **稳定错误：** `TOOL_SCHEDULE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-14-013`。后继 004 scheduler。
- **版本：** `1`。dispatch/fingerprint/004 整页进入本切片为 breaking。

## CTR-ITEM-14-020 Web-search freshness domain（008-A）

`WO-ITEM-14-008-A` 已验收 `classifyWebSearchFreshnessV1` 的四字面。不实现 hostname、HTTP 或 Provider。

- **Surface：** `packages/sdk/src/tool/domain/web-search-freshness.ts#classifyWebSearchFreshnessV1`。无 public export。
- **输入 / 输出：** closed `{ freshness }` → frozen `{ freshness }`。
- **稳定错误：** `TOOL_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-14-014`。后继 008 Provider。
- **版本：** `1`。hostname/HTTP/008 整页进入本切片为 breaking。

## CTR-ITEM-14-021 Tool completion-order domain（004-C）

`WO-ITEM-14-004-C` 已交付 `classifyToolCompletionOrderV1` 的 transcript 提交序。不实现 ClockPort、journal persist 或 dispatch。

- **Surface：** `packages/sdk/src/tool/domain/completion-order.ts#classifyToolCompletionOrderV1`。无 public export。
- **输入 / 输出：** closed `{ completions }` → frozen `{ commitRefs }`。
- **稳定错误：** `TOOL_SCHEDULE_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-14-015`。后继 004 scheduler。
- **版本：** `1`。dispatch/ClockPort/journal/fingerprint/004 整页进入本切片为 breaking。

### CTR-ITEM-14-022 First-wave read-only dispatch（004 leftover）

`WO-ITEM-14-004` 剩余唯一产品：Application `dispatchToolWaveV1`。只 dispatch `waves[0]` 且 builtin ∈ `{read-file,search-files}`。write/command/script/web-fetch → `TOOL_DISPATCH_UNAVAILABLE`。004-B 只吃当前波。004-C 消费 invoke 交回的 `occurredAtMs`。不写 journal，不调 ClockPort，不调 13-004。

- **Surface：** `packages/sdk/src/tool/application/tool-wave.ts#dispatchToolWaveV1`。无 public export。
- **输入 / 输出：** closed `{ calls, siblingFailurePolicy, invoke }`。`calls[]` 闭集 `logicalIndex, concurrency, lockKeys, ref, builtinId`；`payload` 可选。成功 `{ status:"dispatched", waves, dispatchRefs, cancelRefs, commitRefs }`。
- **稳定错误：** `TOOL_SCHEDULE_INPUT_INVALID`、`TOOL_DISPATCH_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-14-016`。duck-type `invoke`。不得占用 `FX-ITEM-14-003`。
- **版本：** `1`。journal / write 进 `waves[0]` / `004-D` / public 进入本切片为 breaking。后续波见 `CTR-ITEM-14-030`。

### CTR-ITEM-14-030 leftover subsequent-wave dispatch（14-004 leftover）

`WO-ITEM-14-004` leftover 剩余唯一产品：前波全部 succeeded 后再 dispatch 下一波。`waves[0]` 仍只 `{read-file,search-files}`。后继波允许 `{read-file,search-files,write-file,run-command,web-fetch,ask-user}`。`edit-file` / `script` 任一波 `TOOL_DISPATCH_UNAVAILABLE` 且 invoke=0。禁止 `004-D`。

- **Surface：** `packages/sdk/src/tool/application/tool-wave.ts#dispatchToolWaveV1`。无 public export。不改 Host / 49/16。
- **输入 / 输出：** 同 CTR-ITEM-14-022 闭集。preflight 全部波后按 ordinal 逐波 invoke。前波有失败则后继波 invoke=0。004-B 只收当前波。commitRefs 吃已 succeeded 的全部 completions。
- **稳定错误：** `TOOL_SCHEDULE_INPUT_INVALID`、`TOOL_DISPATCH_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-14-024` + FX-016 回归。duck-type `invoke`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。
- **版本：** `1`。`edit-file`/`script` 放行 / `004-D` / journal / 改 `waves[0]` 只读 / public 进入本切片为 breaking。

### CTR-ITEM-14-023 write-file builtin（006 leftover）

`WO-ITEM-14-006` leftover write-file 已交付：`createWriteFileBuiltin`。duck-type `FileWritePort.preparePatch` 然后 `commitPatch`。edit-file hunk / script out of scope。12-005 OS 与 16-001 checkpoint mint 不得由本页发明；Host 缺表码原样上抛。CTR-ITEM-14-028 领取 leftover `run-command`。

- **Surface：** `packages/sdk/src/tool/adapters/builtin/write-file.ts#createWriteFileBuiltin`。无 public export。
- **输入 / 输出：** factory `{ files }`；`invoke({ prepare, commit })` → `FileCommitReceiptV1` 或 Host/Port 稳定码。
- **稳定错误：** `TOOL_INPUT_INVALID`、`TOOL_DISPATCH_UNAVAILABLE`；Host `PATCH_*` / `CHECKPOINT_REQUIRED` / `SECRET_SCAN_REQUIRED` / `SANDBOX_LEASE_*` / `FILE_POLICY_DENIED` 原样抛出。
- **Mock / 消费方：** focused `FX-ITEM-14-017`。scripted Port ≠ Host 安全。不得占用 `FX-ITEM-14-003` / `005`。
- **版本：** `1`。edit hunk / `006-B` / public 进入本切片为 breaking。

### CTR-ITEM-14-028 run-command builtin（006 leftover remaining）

`WO-ITEM-14-006` leftover 剩余唯一产品已交付：`createRunCommandBuiltin`。duck-type 13-006 `CommandPort.execute`。edit-file hunk / script Host / 14-004 第一波 / 14-009 五 factory bind out of scope。禁止 `006-B`。不改 49/16。

- **Surface：** `packages/sdk/src/tool/adapters/builtin/run-command.ts#createRunCommandBuiltin`。无 public export。
- **输入 / 输出：** factory `{ commands }`；`invoke({ execute, kind? })` → leftover 六键 `HostExecuteReceiptV1` 或 Host/Port 稳定码。factory 必须 duck-type `execute` 与 `cancel`；leftover invoke 不调 `cancel`。
- **稳定错误：** `TOOL_INPUT_INVALID`、`TOOL_DISPATCH_UNAVAILABLE`；Host `COMMAND_*` / `ROOT_*` / `PATH_*` / `SANDBOX_LEASE_*` / `CLOCK_UNSAFE` 原样抛出。
- **Mock / 消费方：** focused `FX-ITEM-14-022`。scripted Port ≠ Host 安全。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。
- **版本：** `1`。edit hunk / script / 第一波 write / `006-B` / public / 改 49/16 进入本切片为 breaking。

### CTR-ITEM-14-024 AskUser builtin（007 leftover）

`WO-ITEM-14-007` leftover 剩余唯一产品已交付：`createAskUserBuiltin`。duck-type `pending.persistOpenPending` 恰好一次，只开普通 `text|single_choice|confirmation` Pending。effect_approval / observation persist / ResultResource out of scope。

- **Surface：** `packages/sdk/src/tool/adapters/builtin/ask-user.ts#createAskUserBuiltin`。无 public export。
- **输入 / 输出：** factory `{ pending }`；`invoke({ store, runtimeOwner, record, idempotencyKey })` → persist 结果或 `TOOL_INPUT_INVALID` / `TOOL_DISPATCH_UNAVAILABLE`。
- **稳定错误：** `TOOL_INPUT_INVALID`、`TOOL_DISPATCH_UNAVAILABLE`；persist `PENDING_*` 原样交回。
- **Mock / 消费方：** focused `FX-ITEM-14-018`。测试必须接线 shipped `persistOpenPendingV1`。不得占用 `FX-ITEM-14-003` / `005`。
- **版本：** `1`。observation persist / `007-B` / public / Effect pair 进入本切片为 breaking。

### CTR-ITEM-14-025 web-fetch builtin（005 leftover）

`WO-ITEM-14-005` leftover 剩余唯一产品已交付：`createWebFetchBuiltin`。duck-type `web.fetch` 恰好一次。Host 发网 / DNS / redirect / web-search out of scope。

- **Surface：** `packages/sdk/src/tool/adapters/builtin/web-fetch.ts#createWebFetchBuiltin`。无 public export。
- **输入 / 输出：** factory `{ web }`；`invoke({ url, kind? })` → duck-type 结果。`url` 必须 `https://` 且无 userinfo。
- **稳定错误：** `TOOL_INPUT_INVALID`、`TOOL_DISPATCH_UNAVAILABLE`、`WEB_TARGET_DENIED`；Port `WEB_TARGET_DENIED` / `WEB_RESPONSE_INVALID` / `TOOL_POLICY_DENIED` 原样抛出。
- **Mock / 消费方：** focused `FX-ITEM-14-019`。scripted `fetch` ≠ Host 安全。不得占用 `FX-ITEM-14-003` / `004` / `005`。
- **版本：** `1`。Host DNS / `005-A` / public / web-search 进入本切片为 breaking。

### CTR-ITEM-14-027 FrozenModelToolBundle（002 leftover）

`WO-ITEM-14-002` leftover 剩余唯一产品：kind=`tool` freeze composition + Application `freezeModelToolBundleV1`。必须调用 shipped 06-005 `freeze` 与 `resolveForUse`。metadata-only bundle：无 attachment / callback / execute。Host execute / 03-010 ModelCall / public facade out of scope。禁止 `002-A`。

- **Surface：** `packages/sdk/src/tool/admin-registration.ts#createToolFreezeService`；`packages/sdk/src/tool/application/freeze-model-tool-bundle.ts#freezeModelToolBundleV1`。无 public export。
- **输入 / 输出：** factory `{ owner, store, clock }`；`freezeModelToolBundleV1({ freeze, sessionRef, operationRef?, tools, capabilityContextDigest, idempotencyKey })` → `{ status:"ok", value: FrozenModelToolBundleV1 }`。`tools[]` 闭集 `ref` + `expectedFingerprint`，`1..128`，ref 唯一。
- **稳定错误：** `TOOL_INPUT_INVALID`、`MODEL_TOOL_DEFINITION_STALE`；`IDEMPOTENCY_CONFLICT` 原样；factory 缺方法 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-14-021`。测试必须接线 shipped `createToolFreezeService` + 14-002 Admin create。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。
- **版本：** `1`。attachment/execute / `002-A` / public / 03-010 整页进入本切片为 breaking。

### CTR-ITEM-14-026 Tool mock runtime bind（009 leftover）

`WO-ITEM-14-009-A` leftover 五 factory bind 已交付：testing `bindMockToolRuntimeV1`。必须调用 shipped 五个 `create*Builtin`。edit-file / script / public TestKit / contract 整表 out of scope。禁止 `009-C`。CTR-ITEM-14-029 领取 leftover `run-command` factory。

- **Surface：** `packages/sdk/src/testing/mock-tool-runtime.ts#bindMockToolRuntimeV1`。无 public export。
- **输入 / 输出：** closed `{ schemaVersion:1, files, pending, web }` → `{ readFile, searchFiles, writeFile, askUser, webFetch }`。
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-14-020`。006-A 回归。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。
- **版本：** `1`。public TestKit / contract 整表 / `009-C` 进入本切片为 breaking。CTR-ITEM-14-029 领取第六 factory。

### CTR-ITEM-14-029 Tool mock runtime bind run-command（009 leftover remaining）

`WO-ITEM-14-009-A` leftover 剩余唯一产品已交付：`bindMockToolRuntimeV1` 必须再调 shipped `createRunCommandBuiltin`。edit-file / script / 14-004 第一波 / public TestKit out of scope。禁止 `009-C`。

- **Surface：** `packages/sdk/src/testing/mock-tool-runtime.ts#bindMockToolRuntimeV1`。无 public export。
- **输入 / 输出：** closed `{ schemaVersion:1, files, pending, web, commands }` → `{ readFile, searchFiles, writeFile, askUser, webFetch, runCommand }`。
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-14-023`。`FX-ITEM-14-020` 随闭集增键回归。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。
- **版本：** `1`。public TestKit / contract 整表 / `009-C` / edit-file / script / 第一波 write 进入本切片为 breaking。

### CTR-ITEM-14-031 leftover unique catalog-only tool-search（14-008）

`WO-ITEM-14-008` leftover unique：`createToolSearchBuiltin` duck-type `catalog.list`，投影 metadata-only 页。不给 execute handle / attachment。web-search HTTP/Provider、multimodal、parent-summary **out of scope**。禁止 `008-C`。

- **Surface：** `packages/sdk/src/tool/adapters/builtin/tool-search.ts#createToolSearchBuiltin`。无 public export。
- **输入 / 输出：** factory `{ catalog }` → `{ builtinId:"tool-search", effectClass:"safe_read", invoke }`。invoke 闭集 `schemaVersion:1, limit` + 可选 catalog 过滤键 → `{ schemaVersion:1, snapshotRevision, items:[{schemaVersion:1,ref,title,effectClass}], nextCursor? }`。`list` 恰好一次。
- **稳定错误：** `TOOL_INPUT_INVALID`；catalog 的 `TOOL_*` 原样。extra `execute` / `callback` / `attachment` / `origin` 使 list=0。
- **Mock / 消费方：** focused `FX-ITEM-14-025`。scripted `{ list }` ≠ Host。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005` / `006` / `014`。
- **版本：** `1`。hostname / HTTP / Provider / `008-C` / 把 attachment 写入 items 进入本切片为 breaking。

### CTR-ITEM-14-033 M3 Tool broker source（14-013）

`WO-ITEM-14-013` 唯一拥有 `createM3ToolBrokerSourceV1`。leftover-pin 10-010 authorized handle 与 13-012 command handle 后签发 prepared tool-call handle。handleDigest 唯一算法见 WO §4。不 execute、不写 composition。不占用 CTR-ITEM-14-032。

- **Surface：** `packages/sdk/src/tool/core/application/m3-tool-broker-source.ts#createM3ToolBrokerSourceV1`。factory / types / digest 从 `tool/core/index.ts` 具名导出。无 public/package/composition。
- **输入 / 输出：** factory `{schemaVersion}`。`prepare` 五键 → ok handle 或 `TOOL_INPUT_INVALID`。handle 八 own-keys 见 WO §4。
- **稳定错误：** `TOOL_INPUT_INVALID`。factory throw frozen `{code:"RUNTIME_OPTIONS_INVALID"}`。
- **Mock / 消费方：** focused `FX-ITEM-14-026`。后继 08-016 / 01-027。
- **版本：** `1`。改 handle 键、digest tag/preimage/branding/NUL、升 public/composition、execute 进入本页为 breaking。
