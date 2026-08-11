# ITEM-13 Authorized Root、File、Command 与 Script Host Contract

Contract version `1`. Host adapter types are under `@prologue/sdk/host/tauri`; file/process/script ports are internal application boundaries consumed by ITEM-14. No public App bypass. Refs use `authorized-root`、`patch-proposal`、`checkpoint`、`script-interpreter` lower-kebab kinds。

## CTR-ITEM-13-001 Root lifecycle

```ts
interface RequestRootGrantInput {
  purpose: "agent-workspace" | "read-context";
  capabilities: readonly ("read" | "write" | "execute")[];
  idempotencyKey: string;
}
interface AuthorizedRootPort {
  requestGrant(input: RequestRootGrantInput): Promise<AuthorizedRootGrant>;
  reauthorize(input: { rootRef: ExactRef<"authorized-root">; expectedRevision: number; idempotencyKey: string }): Promise<AuthorizedRootGrant>;
  revoke(input: { rootRef: ExactRef<"authorized-root">; expectedRevision: number; idempotencyKey: string }): Promise<RootRevocationReceipt>;
  inspect(ref: ExactRef<"authorized-root">): Promise<AuthorizedRootSnapshot>;
}
```

Trusted native picker/preconfiguration owns real path. JS receivesref、safe display name、capabilities、expiry、reauth status；never absolute path。Grant不跨process restart恢复；reauthorize创建新revision，旧ref stale；revoke立即使future I/O fail。

## CTR-ITEM-13-002 Path resolution

Output=`OpaquePathRef` + kind/size class/mtime/fingerprint/root-relative safe display。Create target input=`rootRef + normalized relative segments`。Reject absolute、`..`、NUL、device/reserved path。Host在prepare与execution时都canonicalize，execution result为authority；symlink/rename race不可依赖JS check。

## CTR-ITEM-13-003 FilePort bounded reads

```ts
interface FilePort {
  list(input: ListFilesInput): Promise<OpaquePathPage>;
  find(input: FindFilesInput): Promise<OpaquePathPage>;
  grep(input: GrepFilesInput): Promise<GrepResultPage>;
  readText(input: ReadTextInput): Promise<BoundedTextOrResource>;
  preparePatch(input: PreparePatchInput): Promise<PatchProposal>;
  commitPatch(input: CommitPatchInput): Promise<HostExecutionReceipt>;
}
```

每个read/search input必须有root/path/query、limit、byteBudget、PolicyReceipt、sandbox lease；可选expectedFingerprint。稳定排序=`normalized relative display + opaque id`，cursor opaque且绑定query/root revision。Binary/unsupported encoding不默转文本。

## CTR-ITEM-13-004 Patch prepare/commit and checkpoint

```ts
interface PreparePatchInput {
  rootRef: ExactRef<"authorized-root">;
  targetRef: OpaquePathRef;
  baseFingerprint: string;
  patch: UnifiedPatch;
  operationRef: ExactRef<"operation">;
  idempotencyKey: string;
}
interface CommitPatchInput {
  proposalRef: ExactRef<"patch-proposal">;
  expectedProposalRevision: number;
  expectedTargetFingerprint: string;
  effectRef: ExactRef<"effect">;
  authorizationGrantRef: ExactRef<"authorization-grant">;
  policyReceiptRef: ExactRef<"policy-receipt">;
  sandboxLeaseRef: ExactRef<"sandbox-lease">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  checkpointRef: ExactRef<"checkpoint">; // required P0
  secretScanDecisionRef: ExactRef<"secret-scan-decision">; // required P0
}
```

Prepare produces normalized diff summary/new fingerprint/effectRef and no target write。Commit验证checkpoint=`ready`且same Runtime-derived owner/session/root/proposal/target base fingerprint；同时读取 ITEM-24 owner 签发的 `SecretScanDecisionReceipt`，要求 decision=`allow`、未过期，且 exact owner/proposal/content fingerprint/policy version 全部匹配，再通过 mutation queue + atomic replace。Checkpoint 或 secret-scan decision missing/stale/blocked/mismatch、queue取消、fingerprint变化时file write=0。多file每个target独立proposal/checkpoint/secret-scan decision/receipt，不宣称transaction atomic。

## CTR-ITEM-13-005 CommandPort

```ts
interface AuthorizedExecution<TIntent> {
  sessionRef: ExactRef<"session">;
  operationRef: ExactRef<"operation">;
  rootRef: ExactRef<"authorized-root">;
  intent: TIntent;
  effectRef: ExactRef<"effect">;
  authorizationGrantRef?: ExactRef<"authorization-grant">;
  policyReceiptRef: ExactRef<"policy-receipt">;
  sandboxLeaseRef: ExactRef<"sandbox-lease">;
  dispatchFenceRef: ExactRef<"dispatch-fence">;
  secretInjectionPlan?: HostSecretInjectionPlan;
  canonicalInputHash: string;
  idempotencyKey: string;
}
interface HostSecretInjectionPlan {
  consumerRef: ExactRef<"skill"> | ExactRef<"plugin">;
  requirementsFingerprint: string;
  bindings: readonly {
    requirementId: string;
    kind: "environment" | "credential-file";
    injectionName: string;
    bindingRef: ExactRef<"host-secret-binding">;
    expectedBindingRevision: number;
  }[];
}
interface CommandSpec {
  executable: { basename: string };
  argv: readonly string[];
  cwdRef: OpaquePathRef;
  env: Readonly<Record<string, string>>;
  timeoutMs: number;             // 1..600_000
  outputLimitBytes: number;      // 1..16_777_216
}
type CommandIntent = { kind: "execute-program"; spec: CommandSpec };
interface CommandPort {
  execute(input: AuthorizedExecution<CommandIntent>): Promise<HostExecutionReceipt>;
  cancel(input: { executionRef: ExactRef<"host-execution">; expectedRevision: number; operationRef: ExactRef<"operation">; idempotencyKey: string }): Promise<HostExecutionReceipt>;
}
```

`CommandIntent.kind` 必须精确为 `execute-program`；Nexus TaskCommand/CommandRegistry 的产品 DTO 必须先 reshape 为该 typed intent，Host 不接受透传 discriminant 或自由文本命令。`AuthorizedExecution<T>`必含Effect/grant/policy/lease/fence和canonical input hash。P0拒绝shell string、pipe/redirection/substitution、commandline parser与任意`eval/-e/-c`代码参数。`CommandSpec.env` 只允许公开、非敏感的 allowlisted literal；secret 不得出现在该 map、argv、canonical input、Effect summary 或 JS heap。Timeout/cancel终止完整descendant tree；结果known/unknown按ITEM-10。

`HostSecretInjectionPlan` 不是 public/App/Skill DTO，只能由 trusted Runtime composition 根据 ITEM-20/22 的 frozen requirement fingerprint 与 Host 配置生成。Host 在 dispatch 前复验 owner/session/consumer exact ref、requirement id/kind/injection name、binding revision、Effect/Policy/grant/lease/fence 与 executable/interpreter profile；随后把 environment value 直接加入 child environment，或把 credential material 写入 Host-private、per-attempt、read-only ephemeral file 并仅向 child 注入逻辑 env name。SDK/Skill/Plugin/Tool/model 不获得 secret value、binding material 或真实 file path。missing/stale/mismatch/revoked/unsupported 时 process count=0；optional missing 不继承 parent environment、不注入空串。cleanup best effort 不能被宣称为撤销已启动 process，dispatch 后无 receipt 仍按 ITEM-10 reconcile。

Host manifest 还必须对每个 logical executable 注册项声明 immutable executable/launcher fingerprint、允许的 env names、argv validator 与有效上限；dispatch receipt 固定该 `registryFingerprint`。Canonical SDK 上限仍以 `CommandSpec` 为准，具体 Host 可以更窄但不能更宽且必须在 dispatch 前拒绝。Flyleaf/Adeptify migration profile 固定：logical program 名 ≤128 bytes、argv≤64、单 arg≤4,096 bytes、argv 总量≤32 KiB、env names≤16、timeout `1,000..240,000ms`；超出返回 `COMMAND_INTENT_INVALID`，不得截断输入或降级为 shell。

## CTR-ITEM-13-006 ScriptPort (T-16)

```ts
interface ScriptExecutionSpec {
  interpreterRef: ExactRef<"script-interpreter">;
  sourceRef: ExactRef<"result-resource">;
  sourceMediaType: "text/javascript" | "text/x-python";
  argv: readonly string[];
  cwdRef: OpaquePathRef;
  env: Readonly<Record<string, string>>;
  declaredOutputRefs: readonly OpaquePathRef[];
  timeoutMs: number;             // 1..120_000
  outputLimitBytes: number;      // 1..4_194_304
}
interface ScriptPort {
  execute(input: AuthorizedExecution<ScriptExecutionSpec> & {
    outputCheckpointRefs: readonly ExactRef<"checkpoint">[];
  }): Promise<HostExecutionReceipt>;
}
```

P0 interpreters are Host-configured exact executable fingerprints for `node` and `python3`; unavailable显式返回。Source必须authorized encrypted ResultResource、UTF-8、matching MIME、≤65,536 bytes、immutable fingerprint。Host写入private ephemeral file并以`interpreter tempFile argv...`执行；禁止`-e/-c`、stdin code、dynamic interpreter path、shell/eval、package install、implicit network。Source不能从arbitrary path inline读取。

Default Effect class=`unknown`且ask；只有Host-approved immutable script profile可声明更窄class。Declared outputs必须在same root、逐个绑定before-mutation checkpoint并走queue/fingerprint；undeclared file mutation由sandbox拒绝。Temp file不是workspace output且不暴露path。

## CTR-ITEM-13-007 Execution receipts

`HostExecutionReceipt`含execution/effect/policy/fence refs、canonical input fingerprint、Host command registry fingerprint、root/path/executable/interpreter/source fingerprints、checkpoint associations、secret requirement/binding fingerprints 与 injected/denied 状态、monotonic `startedAtMs/endedAtMs`、`not-dispatched | succeeded | failed | unknown` classification、exitCode/signal安全分类、stdout/stderr ResultResourceRefs、每条 stream 的 `observedBytes/retainedBytes/returnedBytes/truncated/lossyUtf8`、`outputAvailable/replayed` 与declared output fingerprints。No raw path/env/secret/binding material/credential-file path/OS stack。

三层 byte truth 不得合并：`observed` 是 child pipe 实际读取总量，`retained` 是在 Host cap 内保留下来的 bytes，`returned` 是经过 redaction/encoding 后通过 ResultResource 暴露的 bytes，必须满足 `observed ≥ retained ≥ returned ≥ 0`；`truncated` 当且仅当 `observed > retained`。无效 UTF-8 不能静默冒充原文：text projection 使用 replacement 时 `lossyUtf8=true`，原始 bytes 只能留在受控 resource/evidence；`outputAvailable=false` 时 refs/returned bytes 必须为空/0，但 observed/retained truth 仍不可伪造。inspect/replay 只能返回同一 input/registry fingerprint 与 terminal receipt，不能重跑命令。

## CTR-ITEM-13-008 Mutation queue

Queue key=`owner + root id/revision + canonical opaque path identity`。同key FIFO；lease有expiry/heartbeat/journal。Claim前复验proposal/fingerprint，commit后原子记录receipt+release。Crash时started无receipt项reconcile，未started项可在lease expiry后重新claim；禁止last-write-wins。

## CTR-ITEM-13-009 Errors

| code | category | retryable | recovery |
|---|---|---:|---|
| `ROOT_GRANT_REQUIRED` | policy | true | reauth |
| `ROOT_GRANT_EXPIRED` | policy | true | reauth |
| `ROOT_GRANT_REVOKED` | policy | true | reauth |
| `PATH_OUTSIDE_ROOT` | policy | false | none |
| `PATH_STALE` | conflict | true | resume |
| `PATH_UNSUPPORTED_TYPE` | validation | false | none |
| `FILE_TOO_LARGE` | validation | false | none |
| `PATCH_INVALID` | validation | false | none |
| `PATCH_CONFLICT` | conflict | true | resume |
| `CHECKPOINT_REQUIRED` | policy | false | none |
| `CHECKPOINT_STALE` | conflict | true | resume |
| `CHECKPOINT_SCOPE_MISMATCH` | policy | false | none |
| `SECRET_SCAN_REQUIRED` | policy | false | none |
| `SECRET_SCAN_BLOCKED` | policy | false | none |
| `SECRET_SCAN_STALE` | conflict | true | resume |
| `COMMAND_INTENT_INVALID` | validation | false | none |
| `COMMAND_SECRET_LITERAL_DENIED` | policy | false | none |
| `SECRET_BINDING_UNAVAILABLE` | unavailable | false | setup |
| `SECRET_BINDING_MISMATCH` | policy | false | setup |
| `SECRET_INJECTION_UNSUPPORTED` | unavailable | false | setup |
| `COMMAND_DENIED` | policy | false | none |
| `COMMAND_NOT_FOUND` | unavailable | false | none |
| `COMMAND_OPERATION_CONFLICT` | conflict | false | reconcile |
| `COMMAND_TIMEOUT` | unavailable | true | retry |
| `COMMAND_JOURNAL_LOCKED` | unavailable | true | retry |
| `COMMAND_JOURNAL_CORRUPT` | reconciliation | false | reconcile |
| `COMMAND_PLATFORM_UNSUPPORTED` | unavailable | false | none |
| `COMMAND_PROTOCOL_INVALID` | validation | false | none |
| `COMMAND_EXECUTION_UNAVAILABLE` | unavailable | true | retry |
| `SCRIPT_SOURCE_INVALID` | validation | false | none |
| `SCRIPT_INTERPRETER_UNAVAILABLE` | unavailable | false | none |
| `SCRIPT_OUTPUT_UNDECLARED` | policy | false | none |
| `COMMAND_OUTCOME_UNKNOWN` | reconciliation | false | reconcile |
| `FILE_SOURCE_INVALID` | validation | false | none |
| `FILE_SOURCE_REPLACED` | conflict | true | resume |
| `FILE_SOURCE_DENIED` | policy | false | none |
| `FILE_SOURCE_TOO_LARGE` | validation | false | none |
| `FILE_SOURCE_CANCELLED` | unavailable | true | retry |
| `FILE_SOURCE_OUTCOME_UNKNOWN` | reconciliation | false | reconcile |

## CTR-ITEM-13-010 Mock

Mock root/files usevirtual refs/fingerprints/CAS/queue；Mock command/script use scripted receipts、virtual process tree/resource。Mock不得执行真实process或声称symlink/OS sandbox/Keychain enforcement。

## CTR-ITEM-13-011 Consumer and owner

App仅触发native root flow/display safe summary。Agent/Tool通过narrow ports；ITEM-14是`packages/sdk/src/tool/adapters/builtin/**`唯一owner。No public direct file/command/script method；catalog不可获得port。

## CTR-ITEM-13-012 Versioning

Host protocol、opaque ref、fingerprint、patch、Command/ScriptSpec、HostSecretInjectionPlan、queue、三层 byte truth、journal/protocol error、receipt、supported interpreter/file/secret injection kinds均versioned。允许 shell/eval、把 checkpoint 或 secret scan decision 改为可选、让 SDK/Skill 读取 secret、继承父进程环境、删除/改写 observed-retained-returned 关系、改变 atomicity/cancel/root lifecycle 均属 breaking/security review；新增只读 metadata 可兼容。

## CTR-ITEM-13-013 Opaque native file source streaming（M-07 / P0）

```ts
interface OpaqueFileRef {
  readonly ref: ExactRef<"opaque-file">;
  readonly grantRevision: number;
  readonly sourceIdentityFingerprint: string;
}

interface OpaqueFileSourcePort {
  inspect(input: Readonly<{
    owner: OwnerScope;
    sourceRef: OpaqueFileRef;
  }>): Promise<Readonly<{
    sourceIdentityFingerprint: string;
    byteLength: number;
    mediaType: string;
    capabilityReceiptRef: ExactRef<"capability-receipt">;
  }>>;
  streamToResourceStaging(input: Readonly<{
    owner: OwnerScope;
    sourceRef: OpaqueFileRef;
    expectedSourceIdentityFingerprint: string;
    stagingRef: ExactRef<"resource-staging">;
    chunkBytes: 262144;
    maxBytes: number;
    signal?: AbortSignal;
  }>): Promise<Readonly<{
    stagingRef: ExactRef<"resource-staging">;
    sourceIdentityFingerprint: string;
    byteLength: number;
    contentDigest: string;
    chunkCount: number;
    state: "complete" | "cancelled" | "unknown";
    hostReceiptRef: string;
  }>>;
}
```

`OpaqueFileRef` 只能由 trusted native picker或已授权 root 的 file selection签发，绑定 canonical owner、grant revision、file identity与expiry；public/App 永远得不到绝对路径/native handle。Host 在 inspect、open、每次 read 与完成 receipt 前复验 owner/grant/identity/type；replacement、revoke、device/socket/FIFO、sensitive deny、MIME/size drift立即停止。Port 只能把 256 KiB chunks直送 ITEM-04 提供的 opaque staging sink，不能把 file bytes经 JS heap/IPC返回，也不能自行 publish ResultResource。`maxBytes` 必须同时受 caller、Policy与Host capability最窄值限制。取消/崩溃/dispatch后unknown返回可对账receipt，禁止自动重新打开/读取 source。

稳定错误新增 `FILE_SOURCE_INVALID | FILE_SOURCE_REPLACED | FILE_SOURCE_DENIED | FILE_SOURCE_TOO_LARGE | FILE_SOURCE_CANCELLED | FILE_SOURCE_OUTCOME_UNKNOWN`；error/event/evidence仅含opaque ref、size class、count、digest/causeRef。
