# ITEM-13 Authorized Root、File、Command 与 Script Host Contract

Contract version `1`. Host adapter types are under `@prologue/sdk/host/tauri`; file/process/script ports are internal application boundaries consumed by ITEM-14. No public App bypass. Refs use `authorized-root`、`opaque-path`、`patch-proposal`、`checkpoint`、`script-interpreter` lower-kebab kinds。

## CTR-ITEM-13-001 Root lifecycle

```ts
type RootPurpose = "agent-workspace" | "read-context";
type RootCapability = "read" | "write" | "execute";
interface RootGrantV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; readonly purpose: RootPurpose; readonly capabilities: readonly RootCapability[]; readonly safeDisplayName: string; }
type RootSelectionOutcomeV1 = Readonly<{kind:"selected"; grant:RootGrantV1}> | Readonly<{kind:"cancelled"}>;
interface RequestRootGrantInputV1 { readonly schemaVersion: 1; readonly purpose: RootPurpose; readonly capabilities: readonly RootCapability[]; readonly idempotencyKey: string; }
interface ReauthorizeRootInputV1 extends RequestRootGrantInputV1 { readonly rootRef: ExactRef<"authorized-root">; readonly expectedRevision: number; }
interface InspectRootInputV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; }
type RootSnapshotV1 = Readonly<{kind:"active"; grant:RootGrantV1}> | Readonly<{kind:"reauthorization-required"; rootRef:ExactRef<"authorized-root">; reason:"revoked"|"host-restarted-or-unknown"}>;
interface RevokeRootInputV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; readonly expectedRevision: number; readonly idempotencyKey: string; }
interface RootRevocationReceiptV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; readonly revokedRevision: number; readonly state:"revoked"; }
interface AuthorizedRootPort {
  requestGrant(input: RequestRootGrantInputV1): Promise<RootSelectionOutcomeV1>;
  reauthorize(input: ReauthorizeRootInputV1): Promise<RootSelectionOutcomeV1>;
  revoke(input: RevokeRootInputV1): Promise<RootRevocationReceiptV1>;
  inspect(input: InspectRootInputV1): Promise<RootSnapshotV1>;
}

// Internal runtime source; not a package/public export.
function parseRequestRootGrantInputV1(input: unknown): RequestRootGrantInputV1 | undefined;
function parseReauthorizeRootInputV1(input: unknown): ReauthorizeRootInputV1 | undefined;
function parseInspectRootInputV1(input: unknown): InspectRootInputV1 | undefined;
function parseRevokeRootInputV1(input: unknown): RevokeRootInputV1 | undefined;
```

`read-context`只允许exact `["read"]`；`agent-workspace`只允许canonical `["read"] | ["read","write"] | ["read","write","execute"]`。Trusted native Rust picker是唯一path authority，JS只收到detached/deep-frozen ref/safe display/purpose/capability/revision，never absolute path/native handle。

Grant与idempotency outcome只存在于当前Host process。Same-process reauthorize selected后same id revision+1，cancel不改old row；restart后unknown old ref只能返回`host-restarted-or-unknown`并重新picker，成功时new random id revision1，不能恢复old path/authority。Revoke linearize tombstone并立即使future I/O fail；same-key same fingerprint replayoriginal outcome，changed fingerprint=`ROOT_IDEMPOTENCY_CONFLICT`。Shared Tauri topology的长期Contract owner仍是ITEM-02，但accepted WO-ITEM-02-008-A是docs-only且产品allowlist empty；它把shared Host/plugin contract16（含已被`plugin_contract.rs` include的`permissions/default.toml`，且default保持exact16）与root lifecycle6作为exact union22一次性委托给WO-ITEM-13-001单一串行实现，避免双owner、漏列default-ACL或前置环。同一页在WO-001 `done/accepted`后把exact 3-file root_guard注册串行委托给WO-002，不形成第三topology WO或同时双writer。

四个input parser是CTR-001 canonical input grammar的唯一Host-neutral source owner，固定在`packages/sdk/src/agent/ports/authorized-root-input.ts`。它们是pure、throwing-free seam：只返回detached/deep-frozen typed copy或`undefined`，不创建任何Root/Admin/Runtime error，不读取authority、Clock、state、bridge、wire或Host。Tauri把`undefined`映射为既有`ROOT_INPUT_INVALID`；MemoryHost/Mock把它映射为自身已冻结的错误与lifecycle/capability顺序。消费者不得复刻parser、导入Tauri Port/decoder或把parser返回语义扩成`null`/reason/error union。

Parser只接受`Object.prototype` plain object的exact own enumerable data descriptors；拒绝missing/extra/non-enumerable/symbol/accessor key、null/custom prototype与throwing structural trap/revoked Proxy。Array只接受`Array.prototype`、dense exact numeric enumerable data descriptors加内建own `length` data descriptor，拒绝hole、named/symbol extra、accessor index与custom prototype。Array length与所有值只能从own descriptor读取，禁止`input.length`或`input[index]`等property get。因而，Proxy包裹的Array若own prototype/keys/data descriptors/canonical values全部合法，即使其`get` trap会throw也必须accepted，且`get` trap count=`0`；`getPrototypeOf`、`ownKeys`或`getOwnPropertyDescriptor` trap throwing以及revoked Proxy必须被吸收为`undefined`。透明identity Proxy在JavaScript中无可靠可移植识别，本Contract不声称全部拒绝。

上述Array Proxy裁决是对旧Tauri input parser的有意descriptor-safe安全语义修正：旧实现通过`input.length`触发property get，本owner不得保留该行为。因此本Contract不声称全部Tauri input behavior不变；只冻结public input schema、稳定错误及其precedence、authority边界、wire、output、state machine与package/API surface不变。`ExactRef`只允许由新owner用`import { validateExactRef } from "../../kernel/admin/exact-ref.js"`复用accepted Kernel validator；其任意Admin error必须在parser边界被catch并收敛为`undefined`。purpose、capability canonical tuple、idempotency safe-ASCII `1..256` bytes、revision `1..2_147_483_647`及`expectedRevision === rootRef.revision`完全保持WO-001语义。所有允许的字符串都是closed literal或ASCII grammar，unpaired surrogate不得被trim/normalize后接受。nested ref与capabilities必须重新复制/冻结，caller事后改原object/array不得改变parsed value。

## CTR-ITEM-13-002 Path resolution

Host-internal execution-time guard（ACT-002）是 path authority。JS / IPC 永不携带绝对路径、native handle 或 lexical string authority。Input 只接受已有 `ExactRef<"authorized-root">`、ITEM-12 `PolicyTarget` path 的 `relativeSegments`、required `RootCapability`，以及 accepted `fingerprintPolicyTarget` 的 `sha256:` digest。本 Contract 不新增 public Port、Tauri command、Path DTO 或 policy evaluator。

```ts
type OpaquePathKind = "file" | "directory" | "absent-leaf";
type OpaquePathSizeClass = "empty" | "bounded" | "large";
interface OpaquePathRef {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"opaque-path">;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly grantRevision: number;
  readonly kind: OpaquePathKind;
  readonly sizeClass: OpaquePathSizeClass;
  readonly mtimeMs: number | null;
  readonly identityFingerprint: `sha256:${string}`;
  readonly safeRelativeDisplay: string;
}
```

Create target input=`rootRef + normalized relative segments`（ancestors 必须是现存 directory；leaf 允许 `absent-leaf`）。Existing target 要求 leaf 为 file 或 directory。Reject absolute、`.`/`..`、NUL/control、非 NFC、`/` `\`、reserved device 名（`NUL`/`CON`/`PRN`/`AUX`/`COM1-9`/`LPT1-9`，segment 大小写不敏感）。Relative segments 必须同时满足 ITEM-12 accepted path target 的 `1..256` 个、每段 UTF-8 `1..255` bytes、全部 segment UTF-8 bytes 合计 `<=4096`；Host guard 不得接受无法由 ITEM-12 canonicalize 的更大 lexical target。

Host 在 prepare 与每次 execution 都重新 canonicalize + assert；execution 物理结果为 authority。Walk 对每一段 `lstat`/`symlink_metadata`，不 follow 任何 symlink（含 root 内 symlink）；随后 component-wise ancestor 证明 target 在 current root 之下且不等于 root。macOS 字符/块设备、FIFO、socket 与 `/dev` 子树为 `PATH_UNSUPPORTED_TYPE`。Sensitive prefix（filesystem root、`/bin` `/sbin` `/usr` `/etc` `/dev` `/private/etc` `/private/var/root` `/System` `/Library` `/proc` `/sys`，以及 `$HOME` 下 `.ssh` `.aws` `.gnupg` `.kube` `.config/gcloud` `Library/Keychains`）为 `PATH_OUTSIDE_ROOT`。HOME 缺失时只跳过 HOME-derived prefix，system-sensitive checks 仍生效；不得用尾段匹配把任意 workspace 内的 `.ssh` 等目录扩成新 deny set。P0 仅 macOS；其他 OS fail closed。

Policy binding 只复算 ITEM-12 `prologue-policy-target-v1\0` + canonical path JSON，与 caller 提供的 current `targetFingerprint` 比等。`ExactRef<"policy-receipt">` 不是本 slice 的 lookup key；Host-authoritative receipt/lease/fence 由 CTR-ITEM-12-005 在同一 native executor command 内证明后，把已验证 fingerprint/capability/root revision 交给本 guard。Fingerprint 通过后必须再读 current grant/root，并以相同 mode 第二次 no-follow 重走全部 ancestor + leaf；第二次 walk error 或 kind/dev/ino/size/mtime facts 与第一次不完全相同都固定为 `PATH_STALE`。因此 Policy 后发生的 rename、regular replacement 或 symlink-swap 不能返回旧 `GuardedPath`，file/process I/O=0。

`OpaquePathRef` 是后续 file/command port 对 Host-private `GuardedPath` 的投影；guard 本身不公开、不跨 IPC。`identityFingerprint` 绑定 root id/revision、relative segments、kind 与现存 inode 事实，不是内容 hash，也不是 mutable source hash。其 v1 preimage 使用 NUL 分隔字段；`segments` 固定为 UTF-8 `relativeSegments.join("/")`（segment grammar 禁止 `/`，因此无歧义），整数使用无前导零十进制，absent-leaf 固定 parent dev/ino、size=`0`、mtime=`0`，且 leaf 名已包含在 segments。`sizeClass` 对同一次 `symlink_metadata` 的 `len` 分类：`empty=0`、`bounded=1..1_048_576`、`large>1_048_576`；它不是 read allowance，directory 也不表示 entry count。`safeRelativeDisplay` 使用相同 join，受 segment 总量约束最多 4351 UTF-8 bytes。产品 crate 必须在 `crates/prologue-host-tauri/src/lib.rs` 以一行 private `mod root_guard;` 编译该 module；测试 `#[path]` 不能替代。该一行的 write 由 accepted WO-ITEM-02-008-A 后继委托、且仅在 WO-001 `done/accepted` 后交给 WO-002；不得改 commands/ACL/HostState/handlers/Cargo/`authorized_root.rs`/`plugin_contract.rs`。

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
| `ROOT_INPUT_INVALID` | validation | false | none |
| `ROOT_NATIVE_PICKER_UNAVAILABLE` | unavailable | true | retry/setup |
| `ROOT_SELECTION_DENIED` | policy | true | select another root |
| `ROOT_GRANT_REQUIRED` | policy | true | reauth |
| `ROOT_GRANT_REVOKED` | policy | true | reauth |
| `ROOT_REVISION_CONFLICT` | conflict | true | inspect/reauth |
| `ROOT_IDEMPOTENCY_CONFLICT` | conflict | false | new key |
| `ROOT_PROTOCOL_INVALID` | validation | false | setup |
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

Mock root/files usevirtual refs/fingerprints/CAS/queue；Mock command/script use scripted receipts、virtual process tree/resource。Mock不得执行真实process或声称symlink/OS sandbox/Keychain enforcement。WO-001真实selected/cancel picker不得用scripted/mock chooser替代；该证明只属于既有`item_13_authorized_root_lifecycle.rs`的`harness=false` main-thread runner，且仅在exact smoke过滤参数与既有opt-in同时满足时执行。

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
