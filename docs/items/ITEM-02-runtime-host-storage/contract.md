# ITEM-02 Runtime Host Storage Contracts

Contract version：`1.0.0-rc.43`；Host protocol：`1.0`；manifest schema：`1`。

## 核心 public types

```ts
export type ExactRef<K extends string> = Readonly<{ kind: K; id: string; revision: number }>;
export type OwnerScope = Readonly<{ appId: string; ownerSubjectId: string }>;
export type RuntimeState = "starting" | "ready" | "stopping" | "stopped" | "failed";

export interface AppIdentity {
  readonly appId: string;
  readonly appVersion: string;
  readonly dataCompatibilityVersion: number;
}

export interface RuntimeIdentity {
  readonly app: AppIdentity;
  readonly ownerSubjectId: string; // 由 Host authentication 派生，不接受 public override
  readonly runtimeInstanceId: string;
  readonly namespaceDigest: `sha256:${string}`;
}

export type RuntimeModuleProjectionV1 =
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      status: "unavailable";
      reasonCode: "MODULE_IMPLEMENTATION_UNAVAILABLE" | "HOST_CAPABILITY_MISSING";
    }>
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      status: "disabled";
    }>
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      status: "ready";
      facadeBound: false;
    }>;

export interface Runtime {
  readonly identity: RuntimeIdentity;
  readonly state: RuntimeState;
  readonly hostCapabilities: HostCapabilityManifest;
  readonly capabilityTruth: RuntimeCapabilityTruthReceipt;
  projectModule(input: {
    readonly schemaVersion: 1;
    readonly module: RuntimeModuleId;
  }): RuntimeModuleProjectionV1;
  shutdown(input: { readonly deadlineMs: number }):
    Promise<ShutdownReceipt>;
}

export function createRuntime(input: {
  readonly app: AppIdentity;
  readonly host: PrologueHost;
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly adapters: readonly RuntimeAdapter[];
  readonly startup: Readonly<{ readonly deadlineMs: number; readonly signal?: AbortSignal }>;
}): Promise<Runtime>;
```

`RuntimeState`、`Runtime`、`RuntimeAdapter`、`RuntimeOperationGate`、`RuntimeAdapterAttachment` 与 `ShutdownReceipt` 的唯一 declaration/source-export owner 是 `packages/sdk/src/composition/runtime-contract.ts`（ACT-ITEM-02-006-A）。`packages/sdk/src/composition/create-runtime.ts` 只 source-export `createRuntime`，`packages/sdk/src/composition/core/runtime-lifecycle.ts` 只 source-export internal controller factory；后二者必须 type-import前述类型，不能 shadow/redeclare。上述 public types与 `createRuntime` 只有在 `WO-ITEM-02-007` accepted 后，才由 ITEM-01 explicit source-binding revision登记到 `@prologue/sdk` root并生成 API Report；ACT-006-A/007/007-A 本身不修改 package entrypoint、package manifest或 API Report。历史 `WO-ITEM-02-007` 中的 `kernel/lifecycle.ts` 路径只表示原始交付，current owner由 `WO-ITEM-02-007-A` supersede。

## Runtime identity 的唯一 authority 与算法

`AppIdentity` 是 public input；`VerifiedHostIdentity` 是未发布的 internal handoff shape。后者只能由 `Host.handshake` receipt 经 ACT-ITEM-02-002 完整校验后构造，不能从 public options、JS clock/random、environment、path、process identity 或历史 receipt 恢复：

```ts
interface VerifiedHostIdentity {
  readonly ownerSubjectId: string;
  readonly runtimeInstanceId: string;
  readonly hostInstanceId: string;
  readonly proofRef: string;
}

// internal source seam；不从 @prologue/sdk 或任何 public subpath export
declare function validateAppIdentity(input: unknown): Readonly<AppIdentity>;
declare function deriveOwnerNamespaceDigest(input: Readonly<{
  appId: string;
  ownerSubjectId: string;
}>): `sha256:${string}`;
declare function finalizeRuntimeIdentity(input: Readonly<{
  app: AppIdentity;
  verifiedHostIdentity: VerifiedHostIdentity;
}>): Readonly<RuntimeIdentity>;
```

### Exact validation

- 所有 input object 都是 closed exact object；missing/extra key、accessor/proxy 异常、array、class instance、symbol key、`null`、coercion 或 trim 后才合法的值一律拒绝。
- `appId` 是 1～128 byte 的 lowercase ASCII stable ID，exact regex 为 `^[a-z0-9]+(?:[._:-][a-z0-9]+)*$`。它不是路径、URL 或展示名；前后空白、Unicode look-alike、连续 separator、slash/backslash、control character 均拒绝。
- `appVersion` 是 1～64 byte、无前后空白且符合 SemVer 2.0.0 的 exact ASCII string；不接受 `v1.2.3`、省略 patch、leading-zero numeric identifier、range 或 coercion。build metadata 保留原文但不参与 namespace。
- `dataCompatibilityVersion` 是 integer `1..2147483647`；不接受 float、string、`NaN`、infinity 或默认值。
- `ownerSubjectId`、`runtimeInstanceId`、`hostInstanceId`、`proofRef` 均为 Host-attested opaque safe ASCII，长度 1～256 byte，exact regex `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`；这些值永不作为文件路径或 public command authority。任一字段空、超界、含空白/control/backslash/Unicode 或来自不同 receipt 时拒绝。
- `validateAppIdentity` 复制并 deep-freeze 新对象；`finalizeRuntimeIdentity` 再次验证两个 input、复制并 deep-freeze nested `app` 与 outer identity。返回值不保留 caller-owned object reference；调用后修改原输入或向返回对象写入，均不能改变任何 identity 字段。
- App input 错误映射 `RUNTIME_OPTIONS_INVALID / retry=never / recovery=fix_input`；Host identity/attestation shape 错误映射 `RUNTIME_IDENTITY_REJECTED / retry=never / recovery=reopen_runtime`。错误不得回显被拒值、proof、绝对路径或 raw cause。

### Namespace digest

namespace identity 只由 stable owner scope 决定。先按 UTF-8 构造以下 exact bytes，再做 SHA-256，输出 lowercase `sha256:<64 hex>`：

```text
UTF8("prologue-owner-namespace-v1\0" +
     "{\"appId\":" + JSON.stringify(appId) +
     ",\"ownerSubjectId\":" + JSON.stringify(ownerSubjectId) + "}")
```

键顺序固定为 `appId`、`ownerSubjectId`；禁止使用 locale sort、平台换行、对象枚举顺序或通用 JSON serializer 自行决定顺序。`appVersion`、`dataCompatibilityVersion`、`runtimeInstanceId`、`hostInstanceId`、`proofRef`、clock、path 和 random **不参与** digest：同一 app+owner 的升级、migration、重启和 Host replacement 必须继续进入同一 namespace；改变 appId 或 ownerSubjectId 必须产生不同 digest。`dataCompatibilityVersion` 由 schema migration 在该 namespace 内处理，不能通过换 namespace 逃避 migration。

### Attestation binding

`Host.handshake` 必须把 canonical AppIdentity、adapter内部 `clientHandshakeNonce`、`ownerSubjectId`、本次 `runtimeInstanceId`、manifest `hostInstanceId`、`proofRef`、protocol/capability request 与 `manifestDigest` 绑定到 `negotiatedDigest`。ACT-ITEM-02-002 在构造 `VerifiedHostIdentity` 前验证该绑定；ACT-ITEM-02-001 不重复实现 Host authentication。同一adapter以同nonce重放same handshake request可返回同一receipt；新adapter必须生成新nonce并由Host mint新的`runtimeInstanceId`，但namespace digest保持上述稳定性。

ACT-ITEM-02-002 的 JS seam 只验证 closed shape、canonical digest 与同一 receipt 的绑定；它不能把一个普通 object shape 升格为 OS 身份证明。真实 `ownerSubjectId` / `proofRef` 的认证强度由 ACT-ITEM-02-008 的 Rust/Tauri Host 和受信 transport 提供；MemoryHost 只能提供 deterministic test identity，并必须在 capability truth 中明确不具备真实 Host authentication。自定义 `PrologueHost` 是调用方注入的 trust boundary，SDK 不得把它的声明提升为 Tauri/Keychain/sandbox 保证。

### Handshake canonical bytes 与 exact error mapping

ACT-ITEM-02-002 必须提供以下两个未发布的 internal pure seams；它们可供 source-level contract test 使用，但不得从 `@prologue/sdk` 或任一 public subpath 导出：

```ts
declare function validateHostManifest(input: unknown): Readonly<HostCapabilityManifest>;
declare function validateHostHandshakeReceipt(input: Readonly<{
  request: HostHandshakeRequest;
  receipt: HostHandshakeReceipt;
}>): Readonly<{
  verifiedHostIdentity: VerifiedHostIdentity;
  manifest: HostCapabilityManifest;
  clockBaseline: ClockReading;
  negotiatedDigest: `sha256:${string}`;
}>;
```

两个 seam 都只接受 plain closed exact object；拒绝 missing/extra/symbol/inherited/accessor key、array/class/proxy/coercion、非 safe ASCII、非整数/非有限 number、duplicate capability/command/request。返回值必须复制、按下述 code-unit 顺序规范化并递归冻结，不能 alias caller input。排序比较逐 UTF-16 code unit，禁止 `localeCompare`。

生产 `handshake_v1`（ACT-ITEM-02-046 / `WO-ITEM-02-045`）必须用上述同一 UTF-8 计算 `manifestDigest`，并用同一 `identityProof` 键顺序计算 `negotiatedDigest`。`serde_json::Map` / BTreeMap 键序、`serde_json::to_string` 对 `json!` 对象的输出都不是 digest 字母表。JS `validateHostManifest` 算法不变；Rust 必须服从该 bytes。

`manifestDigest` 不包含自身。先把 capability 按 `id` code-unit 升序、每个 `commandIds` 也按 code-unit 升序，然后按固定 key 顺序构造无空白 UTF-8：

```text
UTF8("prologue-host-manifest-v1\0" +
  {"schemaVersion":1,
   "protocol":{"major":1,"minor":<integer>},
   "hostInstanceId":<JSON string>,
   "platform":<JSON string>,
   "capabilities":[
     {"id":<JSON string>,"major":<integer>,"minor":<integer>,"commandIds":[<JSON strings>]}...
   ],
   "attestationRef":<JSON string>})
```

上面换行与缩进只为阅读；实际 bytes 是逐项连接后的单行 JSON。对这些 bytes 做 SHA-256，输出 lowercase `sha256:<64 hex>`，必须 exact 等于 receipt 中 `manifestDigest`。

`HostHandshakeRequest` 的 `requiredCapabilities` entry 必须 `required=true`，`optionalCapabilities` entry 必须 `required=false`；两组各自按 `id` code-unit 升序进入 digest，同一 id 不得在任一组重复或跨组出现。`clientProtocol.min` 固定 `{major:1,minor:0}`，`max.major` 固定 1 且 `max.minor` 为 `0..65535` integer。capability id 是 1～128 byte safe ASCII，exact regex `^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:@[1-9][0-9]*)?$`；major/minor 是 `0..65535` integer。

`negotiatedDigest` 不包含 `clockBaseline` 或自身；clock 由 ACT-ITEM-02-008 在 accepted handshake 后单独采样与验证。按固定 key 顺序构造无空白 UTF-8：

```text
UTF8("prologue-host-negotiation-v1\0" +
  {"clientProtocol":{"min":{"major":1,"minor":0},"max":{"major":1,"minor":<integer>}},
   "app":{"appId":<JSON string>,"appVersion":<JSON string>,"dataCompatibilityVersion":<integer>},
   "requiredCapabilities":[{"id":<JSON string>,"minMajor":<integer>,"minMinor":<integer>,"required":true}...],
   "optionalCapabilities":[{"id":<JSON string>,"minMajor":<integer>,"minMinor":<integer>,"required":false}...],
   "identityProof":{"clientHandshakeNonce":<JSON string>,"ownerSubjectId":<JSON string>,"runtimeInstanceId":<JSON string>,"proofRef":<JSON string>},
   "hostInstanceId":<JSON string>,
   "attestationRef":<JSON string>,
   "manifestDigest":<JSON string>})
```

对这些 bytes 做 SHA-256 得到 exact lowercase digest。校验成功时，`verifiedHostIdentity` 恰好复制 `ownerSubjectId`、`runtimeInstanceId`、`hostInstanceId`、`proofRef` 四个字段并递归冻结；不存在独立接受 plain shape 的 public/internal mint function。

`clientHandshakeNonce` 是每个 Host adapter instance在第一次handshake内部生成的32-byte CSPRNG challenge，以无padding RFC 4648 base64url编码（43 ASCII chars）；它不是public factory/request字段，caller不能注入。一个adapter对same canonical `HostHandshakeRequest`固定重用同一nonce与receipt；不同adapter必须使用不同nonce，Rust Host为不同nonce mint不同`runtimeInstanceId`。Host proof与`negotiatedDigest`都绑定nonce，因此既满足同adapter重放幂等，也不会把新Runtime静默合并为旧instance。Web Crypto不可用、bytes不足、编码不canonical或nonce collision均在Host business IPC前返回`HOST_TRANSPORT_UNAVAILABLE`；禁止`Math.random`、时间、路径或process identity替代。

错误分类固定如下；错误只含 `code/retry/recovery` 与可选 safe ref，不回显 manifest、proof、App input、command、绝对路径或 raw cause：

| Invalid class | Exact code | retry / recovery |
|---|---|---|
| client protocol range 或 Host protocol 不相交 | `HOST_PROTOCOL_INCOMPATIBLE` | `never / upgrade_host` |
| manifest closed shape、schema、digest、duplicate、unknown extra known-command、cross-capability command reuse | `HOST_MANIFEST_INVALID` | `never / upgrade_host` |
| required capability absent、unknown 或 major/minor 不足 | `HOST_CAPABILITY_MISSING` | `after_capability_change / upgrade_host` |
| required known capability 存在但缺 exact command | `HOST_COMMAND_MISSING` | `after_capability_change / upgrade_host` |
| identity proof、attestation ref、manifest/negotiation binding 不一致或 negotiated digest mismatch | `RUNTIME_IDENTITY_REJECTED` | `never / reopen_runtime` |
| clock baseline 或其 closed wire shape 非法 | `HOST_RESPONSE_INVALID` | `after_restart / reopen_runtime` |

任一上述 validator failure 都必须在 verified identity 可观察前发生。是否把真实 Tauri adapter 永久置为 `quarantined` 由 ACT-ITEM-02-008 的 lifecycle 实现；ACT-ITEM-02-002 只输出可被该 lifecycle 消费的 stable error classification，不建立第二个 adapter state owner。

```ts
export interface HostCapabilityRequest {
  readonly id: string;
  readonly minMajor: number;
  readonly minMinor: number;
  readonly required: boolean;
}

export interface HostCapabilityManifest {
  readonly schemaVersion: 1;
  readonly protocol: Readonly<{ major: 1; minor: number }>;
  readonly hostInstanceId: string;
  readonly platform: "macos" | "windows" | "linux";
  readonly capabilities: readonly Readonly<{
    id: string; major: number; minor: number; commandIds: readonly string[];
  }>[];
  readonly attestationRef: string;
  readonly manifestDigest: string;
}

export interface HostHandshakeRequest {
  readonly clientProtocol: Readonly<{
    min: Readonly<{ major: 1; minor: 0 }>;
    max: Readonly<{ major: 1; minor: number }>;
  }>;
  readonly app: AppIdentity;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  readonly optionalCapabilities: readonly HostCapabilityRequest[];
}

export interface HostHandshakeReceipt {
  readonly identityProof: Readonly<{
    clientHandshakeNonce: string;
    ownerSubjectId: string;
    runtimeInstanceId: string;
    proofRef: string;
  }>;
  readonly manifest: HostCapabilityManifest;
  readonly clockBaseline: ClockReading;
  readonly negotiatedDigest: string;
}

export interface RuntimeAdapter {
  readonly module: RuntimeModuleId;
  readonly adapterId: string;
  readonly version: string;
  readonly fingerprint: string;
  readonly requiredCapabilities: readonly HostCapabilityRequest[];
  attach(input: Readonly<{
    identity: RuntimeIdentity;
    host: PrologueHost;
    operations: RuntimeOperationGate;
  }>): Promise<RuntimeAdapterAttachment>;
}

export interface RuntimeOperationGate {
  begin(ref: ExactRef<"operation">): Readonly<{ complete(): void }>;
}

export interface RuntimeAdapterAttachment {
  readonly module: RuntimeModuleId;
  readonly adapterId: string;
  readonly fingerprint: string;
  detach(): Promise<void>;
}
```

ACT-ITEM-02-007不改上述ACT-006-A type owner，但必须在任何Host/scheduler call前对runtime value冻结exact boundary：`RuntimeAdapter`是`Object.prototype`的plain closed object，own enumerable data keys恰好为`module/adapterId/version/fingerprint/requiredCapabilities/attach`；`RuntimeAdapterAttachment`恰好为`module/adapterId/fingerprint/detach`。两者均拒绝missing/extra/symbol/inherited/accessor/non-enumerable key、array/class/Proxy异常与coercion。`adapterId`是primitive ASCII string，UTF-8 byte length `1..256`且exact regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`version`复用`AppIdentity.appVersion`的canonical SemVer 2.0.0与UTF-8 `1..64` byte规则，不接受trim、`v` prefix、省略patch、range、leading-zero numeric identifier或coercion。`fingerprint`与`requiredCapabilities`不创建新grammar；它们必须与preflight取得的implemented descriptor fingerprint/required Host rows byte-equivalent。

preflight必须复制并deep-freeze每个adapter的metadata与Host-request rows，并安全读取own data-value `attach`后capture该function identity、bind到本次读取的adapter receiver；后续调用与比较只使用该snapshot/bound callable，不重读caller object。attachment resolve后先完成closed validation，只将overlap metadata `module/adapterId/fingerprint`与adapter snapshot做exact比较；再安全读取own data-value `detach`、capture其identity并bind到该attachment receiver，然后才向lifecycle转移cleanup ownership。attachment没有`version/requiredCapabilities`，不得为了“全字段相等”修改ACT-006-A type。caller之后修改adapter/attachment/Host-request input不能改变lifecycle metadata、callable identity、attach order、stack entry或cleanup target；owner-authored callable自身封闭状态仍属该adapter owner，lifecycle不伪称可冻结其closure。

`ExactRef<K>` 与 `OwnerScope` 的唯一 production declaration source是 `packages/sdk/src/kernel/identity.ts`。`packages/sdk/src/host/contract.ts` 对这两个identity types只保留恰好一条NodeNext `.js` type-only named import与恰好一条`export type { ExactRef, OwnerScope }`，用于既有Host consumer source compatibility；它不得保留local declaration、产生runtime export或成为Domain dependency。这个identity invariant不等于“整个Host文件只能有一个ImportDeclaration”：`PrologueHost`可以按已accepted topology delegation分别type-import其领域Port，但每条必须位于Contract登记的exact闭集、只用于Host composition、不在Host shadow/re-export declaration owner，且由对应topology focused gate验收。current闭集除identity edge外只有`../agent/ports/authorized-root-port.js#AuthorizedRootPort`（ITEM-13）与`../policy/ports/policy-receipt-port.js#PolicyReceiptPort`（ITEM-12）；任意新增specifier/binding须先做ITEM-02 owner/Contract correction。新consumer按架构直接从shared kernel type-import；本迁移不增加`@prologue/sdk` entrypoint/API surface，也不改变ref/owner value validation、Port shape或任何Host安全保证。

ACT-ITEM-02-002-B 在 `packages/sdk/src/host/manifest.ts` 唯一 source-export以下未发布 pure request builder；它不从 package root或Host public subpath导出：

```ts
export function createRuntimeHostHandshakeRequest(input: Readonly<{
  app: AppIdentity;
  requiredCapabilities: readonly HostCapabilityRequest[];
  optionalCapabilities: readonly HostCapabilityRequest[];
}>): Readonly<HostHandshakeRequest>;
```

current Runtime client protocol range固定为 exact `{min:{major:1,minor:0},max:{major:1,minor:0}}`。builder closed-exact校验并复制 App与两组 capability request；required/optional flag、duplicate、cross-group overlap与code-unit normalization遵循本 Contract既有 handshake rules，返回递归 frozen request。`createRuntime` 只能把 validated `compositionPlan.requiredHostCapabilities` 与 `compositionPlan.optionalHostCapabilities` 原样交给这个 builder；App/public input没有第二组 capability arrays或 protocol range override。改变 current max minor必须先修订 Host protocol Contract、fixture digest oracle与所有 Host adapters，不由 lifecycle executor选择。

## Host 与 storage ports

`AuthorizedRootPort`唯一由ITEM-13 `agent/ports/authorized-root-port.ts`声明，`PolicyReceiptPort`唯一由ITEM-12 `policy/ports/policy-receipt-port.ts`声明；`host/contract.ts`只通过separate type-only import组合这两个internal Port。下列投影记录accepted WO-ITEM-02-008-A/WO-ITEM-13-001与WO-ITEM-02-008-B/WO-ITEM-12-008的current topology，不转移declaration owner，也不新增public export、runtime import、capability、command或ACL。Required object field只冻结TypeScript composition topology，不等于该Host广告或实现对应capability；`permission-snapshot-relation@1`没有`PrologueHost` field，任何adapter/Mock都不得凭method shape推导它。

```ts
export interface PrologueHost {
  handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt>;
  readonly authorizedRoot: AuthorizedRootPort;
  readonly policyReceipt: PolicyReceiptPort;
  readonly clock: ClockPort;
  readonly atomicStore: AtomicStorePort;
  readonly journalStore: JournalStorePort;
  readonly leaseStore: LeaseStorePort;
  readonly secureContent: SecureContentHostPort;
  readonly schema: SchemaMigrationHostPort;
}

export interface ClockReading {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
  readonly clockFingerprint: string;
}

export interface ClockPort {
  now(): ClockReading;
}

export interface AtomicStorePort {
  get<T extends CanonicalStoreData>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null>;
  list<T extends CanonicalStoreData>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>>;
  commit<T extends CanonicalStoreData>(input: StoreCommit<T>): Promise<StoreCommitReceipt>;
}

export interface JournalAppendReceipt {
  readonly streamKey: string;
  readonly physicalOffset: bigint;
  readonly digest: string;
  readonly leaseFence?: bigint;
}

export interface JournalAppendIdentity {
  readonly idempotencyKey: string;
  readonly inputFingerprint: `sha256:${string}`;
}

export type JournalAppendInspection =
  | Readonly<{ kind: "absent" }>
  | Readonly<{ kind: "committed"; receipt: JournalAppendReceipt }>
  | Readonly<{ kind: "conflict" }>;

export interface JournalStorePort {
  append(input: Readonly<{
    owner: OwnerScope;
    streamKey: string;
    expectedPhysicalOffset: bigint;
    bytes: Uint8Array;
    leaseFence?: bigint;
    identity?: JournalAppendIdentity;
  }>): Promise<JournalAppendReceipt>;
  inspectAppend(input: Readonly<{
    owner: OwnerScope;
    streamKey: string;
    identity: JournalAppendIdentity;
  }>): Promise<JournalAppendInspection>;
  read(input: { owner: OwnerScope; streamKey: string; afterPhysicalOffset?: bigint; limit: number }):
    Promise<{ entries: readonly { physicalOffset: bigint; bytes: Uint8Array; digest: string }[]; end: boolean }>;
}

export interface LeaseStorePort {
  acquire(input: { owner: OwnerScope; key: string; holder: string; ttlMs: number }): Promise<LeaseSnapshot>;
  renew(input: { owner: OwnerScope; key: string; holder: string; fence: bigint; ttlMs: number }): Promise<LeaseSnapshot>;
  release(input: { owner: OwnerScope; key: string; holder: string; fence: bigint }):
    Promise<Readonly<{ key: string; holder: string; fence: bigint; released: true }>>;
}

export interface SecureContentHostPort {
  provisionKeyScope(input: {
    owner: OwnerScope; aad: string; purpose: "session"; idempotencyKey: string;
  }): Promise<{ ref: ExactRef<"secure-content">; digest: string }>;
  write(input: {
    owner: OwnerScope; aad: string; secret: SecretIngress; idempotencyKey: string;
  }): Promise<{ ref: ExactRef<"secure-content">; digest: string }>;
  authorizeUse(input: {
    owner: OwnerScope; ref: ExactRef<"secure-content">; purpose: "provider_auth" | "resource_decrypt";
    requestDigest: string;
  }): Promise<{ useTokenRef: string; expiresAtMs: number }>;
  destroy(input: {
    owner: OwnerScope; ref: ExactRef<"secure-content">; expectedRevision: number; idempotencyKey: string;
  }): Promise<SecureContentDestroyReceipt>;
  beginStage(input: {
    owner: OwnerScope; aad: string; secret: SecretIngress; idempotencyKey: string;
  }): Promise<{ ref: ExactRef<"secure-content">; digest: string }>;
  inspectStage(input: {
    owner: OwnerScope; ref: ExactRef<"secure-content">;
  }): Promise<{
    schemaVersion: 1;
    state: "unpublished" | "active" | "destroyed" | "unknown";
    ref: ExactRef<"secure-content">;
  }>;
  publish(input: {
    owner: OwnerScope; ref: ExactRef<"secure-content">; expectedRevision: number; idempotencyKey: string;
  }): Promise<{ ref: ExactRef<"secure-content">; digest: string }>;
  listUnpublished(input: {
    owner: OwnerScope; limit: number;
  }): Promise<{ schemaVersion: 1; refs: readonly ExactRef<"secure-content">[] }>;
}
```

`provisionKeyScope` 是 CTR-ITEM-02-005 的唯一 Host 内生 key API。其 input/output 都是plain closed exact own-data object，拒绝 inherited/accessor/symbol/extra/missing key；`owner`沿accepted owner validator，`purpose`唯一literal `"session"`。`aad`必须直接复用accepted private `isValidAad`：primitive well-formed/control-free Unicode scalar string，按`TextEncoder` UTF-8 byte length `1..1024`判断，拒绝C0/C1与unpaired surrogate且不trim/coerce/normalize；UTF-16 `string.length`不是边界。`idempotencyKey`必须直接复用accepted private `isValidIdentifier`：UTF-8 `1..256` bytes且exact safe-ASCII regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`，拒绝Unicode/whitespace/control/slash/backslash/leading punctuation且不trim/coerce。不得增加provision专用validator或复制同算法。Host内部用OS CSPRNG生成32-byte key material并立即包装/导入Host-managed storage；JS、IPC response、ref、digest、error、log与fixture永不出现raw/wrapped key，caller也不能提供key或seed。返回的ref/digest copied + deep-frozen；digest是安全receipt digest，不是key digest。

Host private ledger scope exact为`(ownerDigest,"provision-key-scope",idempotencyKey)`；private fingerprint canonical UTF-8 preimage为domain separator `prologue-secure-content-provision-key-scope-v1\0` 紧接无whitespace JSON object，key order exact `aad/ownerDigest/purpose`。它与write/destroy共用同一durable ledger/table owner、ref/token registry和destroy truth，但operation tag隔离：same-key/same-fingerprint只replay原ref/digest且不再次生成key，same-key/changed-fingerprint为`IDEMPOTENCY_CONFLICT`且mutation=0。commit与response之间丢失时boundary不自动retry；caller显式用完全相同input/key再次调用才能replay。destroyed record的provision replay不复活；existing `destroy`能key-first销毁该ref，existing `authorizeUse(provider_auth|resource_decrypt)`对key-scope ref安全返回`KEY_NOT_FOUND`且不泄漏record kind。

`createSecureContentBoundary({backend,clock})` outer shape与Clock不变；internal `SecureContentBackend` 与返回Port method set都从四项additive变为exact八项，顺序`provisionKeyScope/write/authorizeUse/destroy/beginStage/inspectStage/publish/listUnpublished`。`write` 仍是 `absent→active`；`beginStage` 是并行 unpublished 生命周期，不得把 `write` 改成 stage。backend stage input 与 write 同形并多 `ownerDigest`，publish/inspect/list 无 plaintext 字段。boundary单次invocation最多调用backend一次；invalid input=`RUNTIME_OPTIONS_INVALID`、backend reject=`HOST_TRANSPORT_UNAVAILABLE`、malformed response=`HOST_RESPONSE_INVALID`，其余只用accepted SecureContent code；不得从exception猜commit。WO-015 第一刀 Tauri 四新方法必须 `HOST_COMMAND_MISSING` 且 IPC=0。

```ts
export type CanonicalStoreData =
  | boolean
  | string
  | number
  | Readonly<object>;

export interface StoreGet<T extends CanonicalStoreData> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly codec: CanonicalStoreCodec<T>;
}

export interface StoreList<T extends CanonicalStoreData> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly queryFingerprint: string;
  readonly limit: number;
  readonly cursor?: string;
  readonly codec: CanonicalStoreCodec<T>;
}

export type StoreCommit<T extends CanonicalStoreData> = Readonly<{
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly expectedRevision: number;
  readonly value: Readonly<T> | null;
  readonly codec: CanonicalStoreCodec<T>;
  readonly idempotencyKey: string;
  readonly inputFingerprint: string;
} & (
  | { readonly leaseKey?: never; readonly leaseFence?: never }
  | { readonly leaseKey: string; readonly leaseFence: bigint }
)>;

export interface CanonicalStoreCodec<T extends CanonicalStoreData> {
  readonly codecId: string;
  readonly codecVersion: number;
  encode(value: Readonly<T>): Uint8Array;
  decode(bytes: Uint8Array): Readonly<T>;
}

export interface StoredEnvelope<T extends CanonicalStoreData> {
  readonly ref: ExactRef<string>;
  readonly ownerDigest: string;
  readonly codecVersion: number;
  readonly value: Readonly<T>;
  readonly valueDigest: string;
}

export interface StoreCommitReceipt {
  readonly ref: ExactRef<string>;
  readonly previousRevision: number;
  readonly revision: number;
  readonly inputFingerprint: string;
  readonly valueDigest: `sha256:${string}` | null;
  readonly leaseFence?: bigint;
}

export interface StablePage<T> {
  readonly items: readonly T[];
  readonly nextCursor?: string;
  readonly snapshotDigest: string;
}

export interface LeaseSnapshot {
  readonly key: string;
  readonly holder: string;
  readonly fence: bigint;
  readonly expiresAtMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly clockFingerprint: string;
}

export interface SecureContentDestroyReceipt {
  readonly ref: ExactRef<"secure-content">;
  readonly keyDestroyed: boolean;
  readonly cleanup: "pending" | "complete";
  readonly idempotencyKey: string;
}

/** ITEM-02唯一类型owner；物理source为kernel/core/domain/secret-ingress.ts。 */
export interface SecretIngress {
  readonly plaintext: Uint8Array;
}

export type ShutdownReceipt = Readonly<{
  readonly schemaVersion: 1;
  readonly storageFlushed: boolean;
  readonly unfinishedOperationRefs: readonly ExactRef<"operation">[];
  readonly incompleteAdapterIds: readonly string[];
  readonly completedAt: ClockReading;
} & (
  | { readonly state: "stopped"; readonly errorCode?: never }
  | {
      readonly state: "failed";
      readonly errorCode: "SHUTDOWN_TIMEOUT" | "SHUTDOWN_INCOMPLETE";
    }
)>;

export interface SchemaMigrationHostPort {
  inspect(input: Readonly<{ owner: OwnerScope; namespace: string }>):
    Promise<Readonly<{ currentVersion: number; integrityDigest: string }>>;
  apply(input: Readonly<{
    owner: OwnerScope;
    namespace: string;
    currentVersion: number;
    targetVersion: number;
    stepIds: readonly string[];
    leaseFence: bigint;
    idempotencyKey: string;
  }>): Promise<Readonly<{
    currentVersion: number;
    targetVersion: number;
    stepReceipts: readonly Readonly<{
      stepId: string; state: "prepared" | "applied" | "verified"; digest: string;
    }>[];
  }>>;
}
```

```ts
export interface RuntimeHostError extends Error {
  readonly code:
    | "RUNTIME_OPTIONS_INVALID" | "RUNTIME_IDENTITY_REJECTED" | "STORAGE_OPEN_FAILED"
    | "RUNTIME_FAILED" | "RUNTIME_CANCELLED" | "RUNTIME_STARTUP_TIMEOUT"
    | "RUNTIME_CAPABILITY_UNAVAILABLE"
    | "HOST_PROTOCOL_INCOMPATIBLE" | "HOST_MANIFEST_INVALID"
    | "HOST_CAPABILITY_MISSING" | "HOST_COMMAND_MISSING" | "HOST_TRANSPORT_UNAVAILABLE"
    | "HOST_RESPONSE_INVALID" | "NOT_FOUND"
    | "REVISION_CONFLICT" | "CURSOR_INVALID" | "STORAGE_CORRUPT"
    | "STORAGE_UNAVAILABLE" | "SEQUENCE_CONFLICT" | "LEASE_HELD" | "LEASE_LOST"
    | "CLOCK_UNSAFE" | "SECURE_CONTENT_UNAVAILABLE" | "AAD_MISMATCH"
    | "KEY_NOT_FOUND" | "PURGE_UNCERTAIN" | "IDEMPOTENCY_CONFLICT"
    | "SHUTDOWN_TIMEOUT" | "SHUTDOWN_INCOMPLETE" | "RUNTIME_NOT_READY"
    | "SCHEMA_NEWER_THAN_RUNTIME" | "SCHEMA_PATH_UNAVAILABLE"
    | "MIGRATION_LEASE_LOST" | "MIGRATION_STEP_FAILED";
  readonly retry: "never" | "same_input" | "after_restart" | "after_capability_change";
  readonly recovery:
    | "fix_input" | "retry_with_current_state" | "upgrade_host" | "upgrade_runtime"
    | "reopen_runtime" | "manual_storage_repair" | "reconcile_purge";
  readonly safeRef?: string;
  readonly causeRef?: string;
  readonly currentRevision?: number;
}

export function createRuntimeHostError(
  code: RuntimeHostErrorCode,
  context?: Readonly<{
    safeRef?: string;
    causeRef?: string;
    currentRevision?: number;
  }>,
): RuntimeHostError;
```

`ACT-ITEM-02-002-E` accepted 后，上述四个 error types 和 `createRuntimeHostError` 的唯一 declaration/policy/implementation owner 是未发布的 `packages/sdk/src/kernel/runtime-error.ts`。`packages/sdk/src/host/errors.ts` 只 exact named value/type compatibility re-export，其 value factory 与 kernel export必须 `Object.is` 同一；不得保留 local policy、wrapper、fallback 或第二 factory。`kernel/clock.ts` 与 Application/Ports 可直接依赖 kernel owner；Host/Storage 现有 import path 继续兼容。accepted predecessor test若静态检查 source owner，必须断言 Kernel唯一local implementation、Host零local implementation与exact compatibility value export同时成立；旧 Host-local regex不能推翻 owner Contract，也不能通过删除原Atomic/error policy/context oracle解决。这是 internal source-owner amendment；error name/code/shape/policy/preimage、Host protocol、package exports 与 API Report 均不变。

所有 `RuntimeHostError` 必须是 copied/frozen safe error；`message` exact 等于 `code`，不设置可枚举 raw cause。下表是除 handshake 专表外的 exact policy；同一 code 在 Tauri、MemoryHost、FaultHost 与 JS validator 中不得改变 retry/recovery：

| Code family | retry | recovery |
|---|---|---|
| `RUNTIME_OPTIONS_INVALID`、`AAD_MISMATCH`、`CURSOR_INVALID`、`IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `RUNTIME_IDENTITY_REJECTED`、`REVISION_CONFLICT`、`SEQUENCE_CONFLICT`、`LEASE_LOST`、`MIGRATION_LEASE_LOST` | `never` | identity 使用 `reopen_runtime`；其余 `retry_with_current_state` |
| `NOT_FOUND`、`KEY_NOT_FOUND` | `never` | `retry_with_current_state` |
| `LEASE_HELD`、`RUNTIME_NOT_READY` | `same_input` | `retry_with_current_state` |
| `STORAGE_UNAVAILABLE`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`CLOCK_UNSAFE`、`SHUTDOWN_INCOMPLETE` | `after_restart` | `reopen_runtime` |
| `HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`SECURE_CONTENT_UNAVAILABLE`、`RUNTIME_CAPABILITY_UNAVAILABLE` | `after_capability_change` | `upgrade_host` |
| `STORAGE_CORRUPT`、`STORAGE_OPEN_FAILED`、`MIGRATION_STEP_FAILED` | `never` | `manual_storage_repair` |
| `SCHEMA_NEWER_THAN_RUNTIME`、`SCHEMA_PATH_UNAVAILABLE` | `never` | `upgrade_runtime` |
| `PURGE_UNCERTAIN` | `never` | `reconcile_purge` |
| `RUNTIME_CANCELLED`、`RUNTIME_STARTUP_TIMEOUT`、`SHUTDOWN_TIMEOUT`、`RUNTIME_FAILED` | `never` | `reopen_runtime` |

`createRuntimeHostError` 先验证 `code`，unknown code 直接返回无 context 的 `HOST_RESPONSE_INVALID` 且不读取 context；再以 descriptor 校验 context 为 exact plain own-enumerable data object，只允许 `safeRef/causeRef/currentRevision`。`currentRevision` 是 `0..2147483647` integer且拒绝negative zero，且只在 `code="REVISION_CONFLICT"` 时**必须且仅可**存在；conflict 缺少它、其他 code 携带它、非法 number 或任何 context shape 错误，都返回无 `safeRef/causeRef/currentRevision` 的 frozen `HOST_RESPONSE_INVALID`。合法 conflict error 的 `currentRevision` 是 own enumerable immutable number；不得把它编码进 `safeRef`。其余 error 不能出现该 property。

`REVISION_CONFLICT` 的 safe payload只包含上述结构化 current revision与可选 safe ref；`SEQUENCE_CONFLICT` / `LEASE_LOST` 的 bounded current offset/fence仍只能使用它们各自后续 Contract 定义的 safe mechanism，不能借用 `currentRevision`。`retry_with_current_state` 表示调用方必须先读取当前 durable fact并创建**新** command/idempotency key，绝不是自动重放旧 input。`LEASE_HELD` 的 same-input retry 只能由上层在新 ClockPort reading 后显式调度；Port 自身无后台重试。`STORAGE_CORRUPT`、`PURGE_UNCERTAIN` 和 migration unknown window 永不自动重放。

`JournalStorePort` 的 offset/bytes 是 Host 持久化 primitive，不是 public canonical event API。只有 ITEM-04 可以定义 event sequence/cursor/subscription/backpressure。

## Storage、lease、secret 与 migration 的 mechanism contract

以下规则是 CTR-ITEM-02-003/004/005/007 的唯一机制真相。实现可以选择不同数据库、Keychain backend 或 Rust crate 内部布局，但不得改变可观察状态、canonical bytes、错误分类或 mutation owner。

### Shared closed input 与 codec boundary

- `OwnerScope` 必须是 Runtime 内部产生的 exact `{appId, ownerSubjectId}` frozen copy；Port 实现仍需重新验证，不能把 TypeScript type 当 authorization。caller 不能传 `principalId` / `subjectId` alias。
- `kind` 是 1～128 byte lowercase ASCII stable ID，regex `^[a-z0-9]+(?:[._:-][a-z0-9]+)*$`；record `id`、stream/lease `key`、holder、idempotency key、step ID 与 opaque safe ref 均为 1～256 byte ASCII，regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`。这些值从不直接拼接文件系统路径或 SQL identifier。
- digest/fingerprint input 必须是 exact lowercase `sha256:<64 hex>`；revision、codec version、schema version 是 `0..2147483647` integer；offset/fence 是 `0..u64::MAX` bigint。所有 input object closed；拒绝 extra/missing/symbol/accessor/inherited/coerced/trimmed/non-finite 值。
- `CanonicalStoreData` 是source generic的top-level admissibility boundary：只允许boolean/string/number或object，因而排除top-level `null/undefined/bigint/symbol`，同时让named `interface` 与泛型domain record无需伪造string index signature即可作为 `T`。该source type有意不能区分function/class/Date等object，也不能证明nested字段；所有 Atomic generic exact 为 `T extends CanonicalStoreData`，但TypeScript constraint不是安全边界。
- 唯一runtime live value域进一步收紧为：finite `number`、`boolean`、`string`、dense array或 plain `Object.prototype` object；array/object内部可含 `null`。object/array必须只有 own enumerable data properties，禁止 symbol、accessor、extra array key、sparse slot、cycle、class、Date/Map/Set/Error、function、bigint、`undefined`、TypedArray/ArrayBuffer与 non-finite number。`StoreCommit.value=null` 只表示delete，不能表示live value；named interface也必须经过同一descriptor validator。
- clone 必须新建 graph、保留非循环重复引用、用 `Object.defineProperty` 写 object own data property以避免 `__proto__` setter，并从叶到根 freeze；不得用 caller alias、`structuredClone`或 JSON roundtrip代替。write 输入值域错误为 `RUNTIME_OPTIONS_INVALID`；stored live decode得到非法 graph或 top-level `null` 为 `STORAGE_CORRUPT`。
- `CanonicalStoreCodec<T extends CanonicalStoreData>` 只在 JS Runtime seam 内同步运行，函数本身不跨 IPC。`codecId` 用上述 `kind` 规则，`codecVersion ∈ [1,2147483647]`。write 对同一 frozen clone调用 `encode` 两次并要求 byte-equivalent，再 decode fresh bytes、clone/freeze并 re-encode验证 roundtrip；任一次 throw、非 exact `Uint8Array`、non-deterministic bytes、bad graph/top-level null、bad roundtrip或越界均为 `RUNTIME_OPTIONS_INVALID`。read 对 fresh bytes decode→clone/freeze→re-encode，任一失败、bytes/digest不等为 `STORAGE_CORRUPT`。codec exception/cause/input永不透传。
- canonical value bytes 就是 validated codec bytes的逐 byte copy，长度固定 `0..1_048_576`；`valueDigest = SHA256(bytes)`，lowercase `sha256:`。实现不得以 `JSON.stringify(value)`、locale sort、对象枚举顺序或 Provider serializer 替代 codec truth。

### AtomicStore exact state machine

逻辑 key 是 `(owner namespace digest, kind, id)`；Host 记录 envelope schema `1`、codecId/version、revision、value bytes/valueDigest与 tombstone；idempotency 使用独立、按 `(owner namespace digest,idempotencyKey)` 唯一的 retained row，不附着于“当前/最近 record”。owner digest 必须 exact 等于 CTR-ITEM-02-001 的 namespace digest。

```text
absent --commit(value, expectedRevision=0)--> live revision 1
live N --commit(value, expectedRevision=N)--> live N+1
live N --commit(null,  expectedRevision=N)--> tombstone N+1
tombstone N --commit(value, expectedRevision=N)--> live N+1
```

- create 对从未存在的 key 只接受 `expectedRevision=0`；update/delete/recreate 必须等于 durable current revision。mismatch 为 `REVISION_CONFLICT`，error 必须携带结构化 `currentRevision`（absent 为 `0`，live/tombstone 为 durable revision），不返回 value，也不把 revision编码进 `safeRef`。
- `StoreCommit` 的 lease shape是 closed union：`leaseKey` / `leaseFence` 同时缺省，或同时存在且分别满足 safe key / u64 bigint；显式 `undefined`、单边存在均非法。`inputFingerprint` 必须 exact 等于 `SHA256(UTF8("prologue-atomic-commit-v1\0" + JSON))`；`JSON` 是无空白、固定 key 顺序 `{"ownerDigest":<JSON string>,"kind":<JSON string>,"id":<JSON string>,"expectedRevision":<integer>,"codecId":<JSON string>,"codecVersion":<integer>,"valueDigest":<JSON digest string or null>,"leaseKey":<JSON string or null>,"leaseFence":<JSON canonical unsigned-decimal string or null>}`。delete 的 `valueDigest=null`；无 lease 时 `leaseKey/leaseFence` 都为 `null`；有 lease 时 fence 是 canonical decimal **JSON string**。Host/MemoryHost 都重新编码 value 与重算 fingerprint，不信任 caller 值；禁止 generic serializer/locale/object-enumeration 决定 bytes。
- 首次成功 mutation在同一 linearization point原子写 envelope 与完整 idempotency row；`StoreCommitReceipt.valueDigest` 对 live exact 为 canonical digest、对 delete exact 为 `null`。lookup 必须先于 current record/CAS/fence/capacity：同 idempotency key + 同 inputFingerprint 返回 byte-equivalent原 receipt，不增 revision、不调用 fence；同 key + 不同 fingerprint 为 `IDEMPOTENCY_CONFLICT`。因此 `A → B → replay A` 必须返回 A 原 receipt并保持 B current record。无法证明 commit 与 row 同时 durable时返回 `STORAGE_CORRUPT`，不得猜测重放。
- deterministic JS kernel 对所有 owner合计保留 `8192` 个 idempotency rows，不自动删除/替换：容量满时已有 key仍可 replay/conflict，新 key在零 record/ledger mutation下返回 `STORAGE_UNAVAILABLE`。真实 Host必须使用 durable retained rows；未来只有 versioned Contract显式定义 retention/expiry与“已不可重放”状态后才能回收，不能 silent eviction、不能让旧 key reuse为新 mutation。
- `get` 对 absent/tombstone 返回 `null`，对 live 返回 copied/deep-frozen envelope；digest、codec identity 或 canonical re-encode 不一致为 `STORAGE_CORRUPT`。
- `list limit ∈ [1,200]`。AtomicStore value bytes 对 Host 始终 opaque；Host 不解析或执行 domain predicate、domain-field sort、Summary projection 或任意查询表达式。固定 `kind` 的唯一顺序是 `id` 按 UTF-16 code unit 升序、相同 id 再按 `revision` numeric 升序；等价完整 tuple 为 `(kind,id,revision)`。第一页在 Host 建立 owner + kind + queryFingerprint + codec 绑定的 immutable live-row snapshot window，并返回该 window 中最多 `limit` 条 raw rows。并发 create/update/delete 不改变已建立 window 的成员、bytes、ref 或 revision。
- 同一 window 的所有页面返回同一个 `snapshotDigest`；它绑定 owner、kind、queryFingerprint、codec identity、snapshot fence 与完整 window，不是 page-specific row-set digest。每条返回 envelope 仍以自己的 `valueDigest` 证明 bytes。`nextCursor` 是 Host 唯一签发和消费的 opaque single-use token，内部绑定同一 `snapshotDigest`、上述 query/codec binding 与该 raw page 最后扫描的 `(kind,id,revision)` tuple；它从该 tuple 之后继续，不暴露 tuple、snapshot 或签名内容。任意 owner/kind/query/codec/window mismatch、tamper、过期、restart 后失效或顺序/并发重复 consumption 为 `CURSOR_INVALID`；不得 fallback 到 live query或第一页。continuation 可以改变 `limit`，不能改变其他 binding。上层对 raw page 做 typed filter 后可以返回少于 `limit`、甚至 `0` 个 item；只有 `nextCursor` 缺省表示整个 raw window 已结束，上层不得为“填满”页面缓存未返回 row、建立第二 cursor 或跨多个 Host page 自动扫描。
- lease pair缺省表示该 mutation 的 Contract 未要求 lease；一旦提供，Host 必须按 exact `(owner namespace,leaseKey,leaseFence)` 在同一原子事务、record/idempotency publish前验证 current unexpired fence。旧/未知/expired fence返回 `LEASE_LOST`，且 envelope/idempotency row均不变；不能从 record id/kind隐式推导 lease key。

### Physical Journal 与 Lease exact state machine

- journal stream `(owner namespace, streamKey)` 的第一个 `physicalOffset` 是 `0n`；`expectedPhysicalOffset` 必须等于 durable next offset。成功 append 复制 1～1,048,576 bytes，记录 `digest=SHA256(bytes)`，返回刚写入 offset，并把 next offset 加一。mismatch 为 `SEQUENCE_CONFLICT`；append 与 offset advance 原子，crash 后只能观察完整 old 或完整 new entry。若 commit 后、receipt 前失联，调用方不得自动 append：先以原 `expectedPhysicalOffset` 读取该 exact offset；该 offset 不存在证明原写未提交，存在且 bytes/digest exact 相同可合成等价 applied receipt，存在其他完整 entry 则以 `SEQUENCE_CONFLICT` + current offset 进入显式 current-state recovery；next offset 已前进但该 entry 缺失、半写或 digest 不符为 `STORAGE_CORRUPT`。
- `read` 的 `afterPhysicalOffset` 是 exclusive；缺省从 offset `0n` 开始。`limit ∈ [1,200]`，按 offset 升序，单页 decoded bytes 总量不超过 8 MiB；返回 bytes 必须是新 copy并复验 digest。gap、重复 offset、digest/length 不同或半 entry 为 `STORAGE_CORRUPT`。它不生成 canonical event ID、event sequence、cursor 或 backpressure signal。
- lease key 绑定 owner namespace。没有 current lease或 durable expiry 已过时，`acquire` 原子分配严格大于该 key 历史最大值的新 fence；同 holder 在未过期时重复 acquire 返回同 snapshot，不延长 deadline；其他 holder 得 `LEASE_HELD`。fence 永不重用、rollback 或因进程重启归零；current holder 清除、过期与 takeover 必须同 historical max fence 在一个 mutation owner/transaction 中串行化。
- `ttlMs ∈ [1000,300000]`。LeaseSnapshot 同一次 Host `ClockReading` 计算 `expiresAtMs = wallTimeMs + ttlMs`、`expiresAtMonotonicMs = monotonicMs + ttlMs` 并保存 `clockFingerprint`。`acquire` 先读该 key 的 lease 行与 owner-global `mutation_clocks`，再分支：同 fingerprint 走既有 acquire（wall **且** monotonic 均未回退；active 当且仅当 `wallTimeMs < expiresAtMs` **且** `monotonicMs < expiresAtMonotonicMs`；他 holder 未过期=`LEASE_HELD`）。异 fingerprint 只用 `epoch_live`（行存在且 `wallTimeMs < expiresAtMs`）：live=`CLOCK_UNSAFE` 零写；非 live 由 `CTR-ITEM-02-032` epoch restart。overflow / same-epoch wall rollback / monotonic regression 仍 `CLOCK_UNSAFE`。不得把跨进程 `Instant` 当同一 monotonic，不得把 live 租约判过期以便静默 takeover。
- `renew` 只接受 current holder + exact current fence + 未过期同 fingerprint；从本次 Host reading 重新计算 expiry。`release` 只接受 current holder/fence并原子清除 current owner，但保留历史 max fence。holder/fence 不匹配、过期后的 renew/release、takeover 后迟到 mutation全部为 `LEASE_LOST`。
- 同进程 deterministic store 只证明 primitive；CTR-ITEM-02-008 必须用两个独立 OS process/Host client 对同一 durable lease key 跑 acquire/takeover/late-write，不能用两个 object instance 冒充。

### SecureContent exact state machine

`write` 输入必须是 closed `{owner,aad,secret,idempotencyKey}`；`aad` 是 1～1024 byte、无 control/NUL 的 UTF-8 string，`secret` 只含 exact `plaintext: Uint8Array`，长度 1～65,536 bytes。SDK 为 transport 建立独立可转移 copy，Host 接收后在 success/error/cancel/timeout 所有路径 zeroize 该 transport buffer；caller 自己持有的原 buffer 仍由 caller 负责，SDK 不得声称可远程擦除。

```text
absent --write--> active key revision 1 + ciphertext
absent --beginStage--> unpublished revision 1 + ciphertext
unpublished --publish(expectedRevision=current)--> active same id + same revision
unpublished --authorizeUse--> KEY_NOT_FOUND (token=0)
unpublished|active --destroy--> key_destroyed + cleanup pending|complete
active --authorizeUse--> short-lived opaque one-purpose token (plaintext never returns)
key_destroyed --resume cleanup--> cleanup complete
```

- encryption key 由真实 Host/Keychain 生成并持有；JS/MemoryHost 不得声称相同安全强度。AAD、owner、ref revision 与 cipher format 必须由 AEAD 绑定；跨 owner/AAD/purpose 使用为 `AAD_MISMATCH` 或 `KEY_NOT_FOUND`，与不存在同形。
- public write `digest` 是 receipt digest，绑定 ownerDigest/ref/cipher-format/AAD digest/ciphertext digest/idempotency fingerprint；它不是 plaintext digest，不能用于猜测 secret 相等性。evidence/log/error/event 不保存 plaintext、AAD 原文、ciphertext、token 或 secret length之外内容。
- 同 idempotency key + same owner/AAD/plaintext-input fingerprint 返回原 ref/receipt；异 fingerprint 为 `IDEMPOTENCY_CONFLICT`。write idempotency key 只在 owner namespace 内唯一；Host keyed fingerprint exact 绑定 ownerDigest、AAD UTF-8 bytes 与 plaintext bytes，实现可在受控 Host 内计算一次但不得把 plaintext fingerprint/key/digest返回 JS。跨 owner exact ref 一律按不存在返回 `KEY_NOT_FOUND`，不得用 `AAD_MISMATCH` 泄露 ref 存在；`AAD_MISMATCH` 只用于 owner 已匹配但 Host 内部 AEAD/AAD integrity 验证失败。
- `beginStage` 输入闭集与 `write` 相同；成功只创建 `unpublished` revision 1，digest 仍是 receipt digest。ledger scope `(ownerDigest,"secure-stage",idempotencyKey)`。`publish` 只把同 owner、content-kind、unpublished、`expectedRevision===durable revision` 的记录改为 `active`，**不增加 revision**。already-active（含 `write()` 产出）、key_scope、destroyed、跨 owner 的 publish 为 `KEY_NOT_FOUND`。`inspectStage` 跨 owner/missing/错 revision/key_scope 一律 `unknown`；同 owner content 才报告 `unpublished|active|destroyed`。`listUnpublished` 的 `limit∈[1,200]`，只返回该 owner 未销毁 unpublished content refs，按 id UTF-16 升序。`authorizeUse` 只接受 **active** exact current ref revision，返回 owner/ref/purpose/requestDigest 绑定的 opaque `useTokenRef` 与 Host-clock expiry；unpublished 与不存在同形 `KEY_NOT_FOUND`。`expiresAtMs` 必须是同一次安全 Host reading 的 `wallTimeMs + ttl`，其中固定 `ttl=60_000ms`，overflow 为 `SECURE_CONTENT_UNAVAILABLE`。token 单 purpose、单 request digest、默认 single-use，只能由 Host-internal `prologue-storage::secure_content::consume_use_token`（WO-ITEM-02-023 / CTR-ITEM-02-016）以 exact purpose + `requestDigest` 原子消费；重复/过期/错 owner/错 purpose/错 request 的消费与不存在同形，永不返回 plaintext。ACT-005 只验证 issuance boundary；JS / Tauri 不加 consume command。同事务 dispatch claim 归下一刀 ITEM-02 storage，不在 023。ACT-015 第一刀不新增 Host command。
- `destroy.expectedRevision` 必须 exact 等于 input `ref.revision` 和 durable active revision；成功时先不可逆销毁 key并原子写 durable destroy receipt，再把返回 ref revision 加一，之后才清理 ciphertext。destroy idempotency fingerprint exact 绑定 ownerDigest、input ref kind/id/revision 与 expectedRevision；same key+fingerprint 返回原 immutable receipt（包括原 `cleanup` 值），异 fingerprint 为 `IDEMPOTENCY_CONFLICT`。key 已毁后 authorize/use 为 `KEY_NOT_FOUND`；`cleanup=pending` 由 Host 内部只向 complete 前进，重放 receipt 不用后台新状态改写历史回执，也不重建 key。无法证明 key 是否已毁为 `PURGE_UNCERTAIN / reconcile_purge`，不得自动 replay destroy。
- `secure-content.ts` 的 ACT-005 内部 seam 是 `createSecureContentBoundary({ backend, clock })`：JS 只做 closed input、copied transport buffer、safe output/error validation 和 `finally` zeroize；`backend` 是不进入 public/API Report 的 Host-only typed seam，拥有 keyed fingerprint、key/ciphertext/token/destroy durable state。该 Action 禁止 JS encryption、plaintext/ciphertext store、read/export 或把 deterministic fake 宣称为 Keychain；真实 cryptography 与 Keychain 仍由 ACT-008 证明；durable token consume 归 ACT-023 / CTR-ITEM-02-016。

### Schema migration exact state machine

- 空 namespace 的 `inspect.currentVersion=0`；已初始化为 `1..2147483647`。`integrityDigest` 绑定 owner namespace、envelope schema、currentVersion、registered step-set digest 与 durable receipt head；缺失/损坏为 `STORAGE_CORRUPT`。
- Runtime 启动目标版本 exact 等于 validated `AppIdentity.dataCompatibilityVersion`。current > target 为 `SCHEMA_NEWER_THAN_RUNTIME`；current == target 只复验 integrity，不 apply；current < target 必须在冻结 migration matrix 中存在唯一、连续、无环的 forward path，否则 `SCHEMA_PATH_UNAVAILABLE`。
- `stepIds` 必须 exact 等于该唯一 path 的 ordered IDs，不能由 caller 跳步、重排、追加或用“最新 step”解析。`apply.currentVersion` 必须等于 inspect 值；stable idempotency identity 绑定 owner、namespace、current/target 与 ordered path，但**不绑定 lease fence**。canonical schema lease key是exact literal `runtime-schema`，不能从namespace推导为`schema:{namespace}`。lease fence只授权本次attempt，不进入immutable operation identity或历史receipt：恢复允许同一identity在Host已验证的same current fence或更高current fence下replay，旧/非current fence一律`MIGRATION_LEASE_LOST`。path/target不同仍为`IDEMPOTENCY_CONFLICT`。
- 每步 durable transition 只有 `prepared → applied → verified`。`prepared` 前 crash 零 schema mutation；`prepared` 后按 same idempotency/path inspect/resume；同 fence 重试或更高 valid takeover fence 都不能重跑已 verified step。无法证明 applied 与否时 namespace 进入 unavailable，不执行下一步；任一步失败为 `MIGRATION_STEP_FAILED`，旧/无效 fence 为 `MIGRATION_LEASE_LOST`。
- migration forward-only；不自动修复 corrupt data、不降 schema、不运行 Provider/tool/network effect。恢复只能 exact resume、forward repair 或人工 reconciliation。
- `schema-migration.ts` 的 ACT-006 internal seam exact 为 `createSchemaMigrationCoordinator({ host, catalog })`。`catalog` 是 copied/deep-frozen closed rows `{stepId,fromVersion,toVersion}`：stepId 遵循 safe ref；version 是 `0..2147483647` integer；每步必须 `toVersion=fromVersion+1`；step ID、fromVersion 与 edge 各自唯一；不得有 self-edge、branch、cycle、gap、range、“latest”或 executable callback。factory 返回唯一 `inspectAndMigrate({owner,namespace,targetVersion,leaseFence,idempotencyKey})`，不会把 catalog/host 暴露为 public API。
- coordinator 先调用一次 `host.inspect({owner,namespace})`，验证 closed `{currentVersion,integrityDigest}` 与 digest 格式；然后按 currentVersion 逐一查 exact `fromVersion` 直到 targetVersion，得到唯一 ordered stepIds。`current==target` 只返回 frozen `{currentVersion,targetVersion,stepReceipts:[]}` 且 `host.apply` 调用数为 0；`current>target` 为 `SCHEMA_NEWER_THAN_RUNTIME`；缺 edge、重复/非法 catalog 为 `SCHEMA_PATH_UNAVAILABLE`，均零 apply。
- 只有 plan 完整后 coordinator 才调用一次 `host.apply`，传 exact copied owner/namespace/currentVersion/targetVersion/ordered stepIds/current leaseFence/stable idempotencyKey。Host 是 `prepared/applied/verified`、step mutation、current-fence recheck、higher-fence takeover、durable idempotency 与 crash resume 的唯一 owner；JS 不运行 migration callback、不逐步调用 domain repository、不据异常猜测 step 是否已应用。
- apply success 必须是 closed response，`currentVersion=targetVersion`、`targetVersion` 等于 command，`stepReceipts` 与 planned stepIds exact 同序同长，每项 closed `{stepId,state:"verified",digest}` 且 digest canonical。missing/extra/reordered/non-verified/mismatched response 为 `STORAGE_CORRUPT`。若 uncertain window 的新 `inspect.currentVersion < target`，same path/idempotency 可在同一 current fence 或 Host 验证后的更高 takeover fence 下交给 Host resume并返回 original byte-equivalent apply response；若 `inspect.currentVersion == target`，coordinator 返回 deterministic no-op `stepReceipts:[]`，不得为取旧 receipt 再调用 apply。旧 fence、`MIGRATION_STEP_FAILED`、unknown outcome 与 raw Host failure按稳定 error policy透出/归一；JS 不在同一次调用里自动获取新 lease 或发第二个 apply。

真实Host的private migration fingerprint保留domain separator `prologue-schema-apply-v1\0`，其closed canonical JSON字段集合exact为`ownerDigest,namespace,currentVersion,targetVersion,stepIds`；沿用existing `fingerprint` helper与current `serde_json` default map serialization，实际UTF-8 key顺序exact为`currentVersion,namespace,ownerDigest,stepIds,targetVersion`，无空白；`stepIds`保留caller已经验证的ordered path。lease fence、idempotency key、Clock reading/fingerprint、holder、runtime instance与transport metadata全部排除。Host仍以`(ownerDigest,namespace,idempotencyKey)`定位retained row；fingerprint只判断该key是否绑定同一operation identity。

同一`BEGIN IMMEDIATE`内的replay控制顺序冻结为：

1. 查retained row；若存在且fingerprint不同，立即`IDEMPOTENCY_CONFLICT`，零Clock/fence/schema mutation；
2. 对same-fingerprint row或new row，以current Host Clock复验exact owner + `runtime-schema` + attempt fence；schema context中的`LEASE_LOST`必须映射`MIGRATION_LEASE_LOST`，`CLOCK_UNSAFE`保持不变；
3. same-fingerprint retained row再交叉验证receipt JSON、`schema_state` target/integrity与ordered `schema_steps`的stepId/`verified`/digest relation；receipt integrity与每步digest还必须按existing canonical公式从input namespace/ordered path/version重新计算，不能只相信两张表相等；全部exact时返回original byte-equivalent receipt，任一half fact/drift=`STORAGE_CORRUPT`；
4. 只有无retained row时才核对inspect current version并执行forward steps、发布state与retained receipt。

因此takeover后的旧fence不能借retained row绕过授权；同一identity在更高current fence下可replay原receipt且不重跑verified step。升级前由fence-bound fingerprint写入的legacy row与new canonical fingerprint不相等，必须`IDEMPOTENCY_CONFLICT`且不得adopt、rewrite、delete或从receipt反推new fingerprint。

default Runtime 的 production catalog 不能来自fixture、测试literal、目录发现、App input或空数组。已accepted的ACT-ITEM-02-006-B冻结下述internal source authority，ACT-007只能消费该actual source：

```ts
// packages/sdk/src/storage/schema-migration.ts；internal source export，package不导出
export function getCurrentRuntimeMigrationCatalog(): readonly Readonly<{
  stepId: string;
  fromVersion: number;
  toVersion: number;
}>[];
```

getter无参数、无I/O/Host call，每次返回fresh dense array与fresh/frozen closed row，两次调用不得alias；沿用本节catalog grammar且不得读取`migration-matrix-v1.json`、环境、filesystem或Runtime/App input。current production catalog exact只有：

```ts
[
  {
    stepId: "runtime-schema.compat-epoch:0-1",
    fromVersion: 0,
    toVersion: 1,
  },
]
```

该row的唯一语义是：Host在attested owner namespace下，以current schema lease/clock/idempotency authority发布compatibility epoch `0→1`、verified step receipt与`schema_state.current_version=1`。它不执行或声明SQLite建表/补列、业务数据/codec转换、SQL/callback或domain repository mutation；物理SQLite schema继续由Host open-time owner管理。Host不读取JS catalog，也不根据step ID选择实现；row name只是稳定operation path fact。current target `2+`没有production path并稳定`SCHEMA_PATH_UNAVAILABLE`，不得提前加入无真实语义的`1→2`。row ID/edge、getter copy/visibility或version boundary变化均需Contract review。

default `createRuntime`只消费此getter；internal `createRuntimeFactory`测试可注入显式synthetic getter，但receipt不得升级为production catalog evidence。Adeptify没有可直接迁移的production runtime catalog：其真实client schema演进为open-time DDL，`dataCompatibilityVersion`只做exact incompatibility reject；故本getter/row为全新实现，只借鉴分层与fail-closed边界。

ACT-ITEM-02-006-B不拥有Rust/Tauri/lifecycle source。ACT-ITEM-02-006-C唯一拥有上述真实Host alignment correction：`prologue-storage/schema.rs`负责receipt、transaction order、retained relation与schema-context `LeaseLost→MigrationLeaseLost`；`prologue-host-tauri/lib.rs`负责canonical lease key、private fingerprint与existing typed wire projection；Tauri `adapter.ts`负责target-version success projection。006-C不改Host Port、JS coordinator、lifecycle、command/ACL或public surface；现已`done/accepted`并与getter共同构成ACT-007可执行的真实migration前置。

### Runtime lifecycle、MemoryHost 与 FaultHost owner

source owner闭集固定如下：

| Source | 唯一 exports / owner |
|---|---|
| `composition/runtime-contract.ts` | 六个 public runtime type：`RuntimeState`、`Runtime`、`RuntimeAdapter`、`RuntimeOperationGate`、`RuntimeAdapterAttachment`、`ShutdownReceipt`；ACT-ITEM-02-006-A |
| `kernel/lifecycle-scheduler.ts` | `RuntimeLifecycleBudgetOutcome`、`RuntimeLifecycleScheduler`、`createRuntimeLifecycleScheduler`；ACT-ITEM-02-006-A；internal only |
| `composition/create-runtime.ts` | public source function `createRuntime` + internal `createRuntimeFactory`；ACT-ITEM-02-007 |
| `composition/core/runtime-lifecycle.ts` | internal `createRuntimeLifecycleController`；ACT-ITEM-02-007，source-path owner由ACT-ITEM-02-007-A纠偏 |

`ShutdownReceipt` 的 source type必须是 discriminated closed union：common字段固定 `schemaVersion/storageFlushed/unfinishedOperationRefs/incompleteAdapterIds/completedAt`；`state="stopped"` 时 `errorCode` 必须缺省，`state="failed"` 时 `errorCode` 必须且只能为 `SHUTDOWN_TIMEOUT | SHUTDOWN_INCOMPLETE`。这比可选字段注释优先，consumer不需要猜 failed receipt缺 code或 stopped receipt携带 code。

测试可读取但 package 不导出的 factory seam exact 为：

```ts
createRuntimeFactory({
  validateAppIdentity,
  createRuntimeHostHandshakeRequest,
  validateHostHandshakeReceipt,
  finalizeRuntimeIdentity,
  getCurrentRuntimeModuleRegistrySnapshot,
  validateRuntimeCompositionPlan,
  createCurrentRuntimeCapabilityTruth,
  createSchemaMigrationCoordinator,
  createRuntimeLifecycleController,
  validateClockReading,
  assertClockContinuity,
  validateOperationRef,
  getCurrentRuntimeMigrationCatalog,
  lifecycleScheduler,
})
```

其中 current-registry getter/truth两个 accepted seam只来自 ITEM-01 ACT-011；pre-Host plan validator必须由同一ITEM-01 owner在`capability-truth.ts`新增以下internal source export，复用现有private `parsePlan`而不是由ITEM-02复制算法：

```ts
export function validateRuntimeCompositionPlan(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
}>): Readonly<RuntimeCompositionPlan>;
```

validator先closed验证outer，再以同一registry validator与plan parser核对registry digest、plan closed shape、15-row requested/disabled严格分区、dependency closure、merged required/optional Host requests及`planDigest`，返回copied/deep-frozen plan；registry错误保持`CAPABILITY_REGISTRY_INVALID/module-registry`，plan/outer错误保持`CAPABILITY_PLAN_INVALID/composition-plan`。它只source-export、不进入root/public subpath/API Report。ACT-007先取current snapshot exact一次，再把snapshot与caller plan交给此validator，并只使用返回plan做adapter preflight/request/truth；任一composition error在Host/scheduler前归一为`RUNTIME_OPTIONS_INVALID`。clock两个 seam只来自 ACT-ITEM-02-002-C；operation-ref verdict只来自 ITEM-04 ACT-003-A；current migration catalog getter只来自上述ITEM-02 source amendment。factory不接收 registry/capability arrays/protocol range/第二 clock/ref grammar或raw catalog value。

controller 的 internal shape 恰好为：

```ts
interface RuntimeLifecycleController {
  readonly state: RuntimeState;
  readonly operations: RuntimeOperationGate;
  attachAdapter(input: Readonly<{ adapter: RuntimeAdapter; identity: RuntimeIdentity }>): Promise<void>;
  failStartup(): void;
  publishReady(input: Readonly<{
    identity: RuntimeIdentity;
    hostCapabilities: HostCapabilityManifest;
    capabilityTruth: RuntimeCapabilityTruthReceipt;
    clockBaseline: ClockReading;
    readyAt: ClockReading;
  }>): Runtime;
}

declare function createRuntimeLifecycleController(input: Readonly<{
  host: PrologueHost;
  expectedAdapters: readonly RuntimeAdapter[];
  lifecycleScheduler: RuntimeLifecycleScheduler;
  validateClockReading: typeof validateClockReading;
  assertClockContinuity: typeof assertClockContinuity;
  validateOperationRef: typeof validateOperationRef;
}>): RuntimeLifecycleController;

type RuntimeLifecycleBudgetOutcome<T> =
  | Readonly<{ status: "completed"; value: T }>
  | Readonly<{ status: "failed"; reason: unknown }>
  | Readonly<{ status: "deadline" }>
  | Readonly<{ status: "cancelled" }>;

interface RuntimeLifecycleScheduler {
  race<T>(input: Readonly<{
    phase: "startup" | "shutdown";
    deadlineMs: number;
    signal?: AbortSignal;
    operation: () => Promise<T>;
  }>): Promise<RuntimeLifecycleBudgetOutcome<T>>;
}
```

`createRuntimeFactory` exact接收上文列出的14个dependency keys，每个function dependency的type exact等于其authority source export；`validateRuntimeCompositionPlan`与`getCurrentRuntimeMigrationCatalog`均已由对应owner amendment `done/accepted`，前者是唯一pre-Host plan authority，后者是唯一default/synthetic catalog getter injection，`lifecycleScheduler` exact实现`RuntimeLifecycleScheduler`。它返回`typeof createRuntime`，不增加参数、optional dependency、default registry或protocol/Clock/ref fallback。ACT-006-C真实Host migration alignment也已`done/accepted`；ACT-007 revision 5因此design/execution均ready，不得再用candidate source、cast或duplicate helper绕过accepted authority。

14个dependency keys的lifecycle调用计数边界exact如下：验收只统计`composition/create-runtime.ts`与`composition/core/runtime-lifecycle.ts`对**factory-injected reference**的直接调用，并依各stage实际是否到达断言zero/one/repeated-by-use。authority function内部对sibling validator/getter的复用不是lifecycle第二次调用；`createSchemaMigrationCoordinator`/`createRuntimeLifecycleController`的factory调用与它们返回的`inspectAndMigrate/attachAdapter/failStartup/publishReady`方法调用分开计数；`lifecycleScheduler`只统计其`race`，startup链与shutdown链各自到达时exact一次；`validateOperationRef`按每次`operations.begin`直接调用计数；clock validators按ready/shutdown实际sample path的lifecycle direct call计数。测试只能wrap injected references，不得patch authority module内部合并统计，也不得断言“每个key对每次createRuntime都exact一次”。

controller factory只复制/capture上述exact six-key input：`host`提供adapter attach与shutdown Clock，`expectedAdapters`是preflight已验证的closed order，其余四项是shutdown/gate的唯一scheduler/validator authority。`createRuntime` 必须把factory dependencies原样传入controller factory；controller不从package/global发现替代实现。

default scheduler只用相对 monotonic timer机制与真实 `AbortSignal` listener决定等待终点；禁止 `Date.now()`、`new Date()`、`performance.timeOrigin`，不返回 timestamp、不取消或授权 durable mutation。每条 startup链和shutdown链各只调用 `race` exact一次；deadline从调用 `race` 起覆盖整条链，不能逐stage重置。scheduler先closed校验 input；phase只允许`startup|shutdown`，deadline是integer `1..300000`，operation必须function，shutdown禁止own signal，startup signal只能是真实`AbortSignal`或缺省。invalid input在thunk前使返回Promise以fresh central `RUNTIME_OPTIONS_INVALID`拒绝，不产生budget outcome。already-aborted startup signal在调用 operation thunk前返回 `cancelled`，所以 Host call为0；later abort返回同一 branch。operation thunk最多调用一次；同步throw/Promise reject成为 frozen `failed` outcome，lifecycle不读取 exception name/message来识别 timeout/cancel。deadline/cancel后 underlying Promise可以晚 settle，但 outcome不会二次改变。

`attachAdapter` 是唯一 attach-stack writer，只读preflight已冻结的adapter snapshot/bound `attach`，并校验resolved attachment的closed exact shape与overlap metadata `module/adapterId/fingerprint`。adapter的 transfer contract为：resolve valid attachment且bound `detach`已capture时 ownership才转给 lifecycle；reject保证adapter自己已保持/恢复未attached状态；pending时 ownership仍归adapter。timeout/cancel后 late valid attachment由controller exact-once调用captured/bound detach但永不入stack/ready，late reject不触发猜测性detach。malformed resolved value不调用其不可信 callable，映射`RUNTIME_FAILED`并永久拒绝ready。`failStartup()` 同步关闭 gate、使publication token永久失效，并按已确认stack反序**调用**每个captured/bound detach exact一次；每个Promise独立best-effort，一个pending/reject不阻止更早attachment被调用，cleanup error不覆盖已确定的startup primary error。

`publishReady` 只允许一次且只在所有 expected adapter已成功记录后从starting进入ready；它调用唯一 clock validator/continuity seam验证 `clockBaseline → readyAt`，保存最后accepted reading。Runtime动态state、operation gate、clock continuity、attachment stack与shutdown promise都闭包回同一controller，不能复制第二状态机。

`createRuntime` input 是 closed exact object：`compositionPlan` 必填且由 CTR-ITEM-01-006 current registry验证；不再单独接受 `requiredCapabilities/optionalCapabilities/moduleRegistry` 第二来源。`startup.deadlineMs` 是 integer `1..300000`；signal必须为真实 `AbortSignal` 或缺省，但允许 already-aborted，后者在closed preflight成功后稳定产生`RUNTIME_CANCELLED`。adapter metadata 在任何 Host call 前校验：先调用 `getCurrentRuntimeModuleRegistrySnapshot()` exact一次，再调用`validateRuntimeCompositionPlan({compositionPlan,moduleRegistry:snapshot})` exact一次；只使用其返回的frozen plan核对requested descriptor必须implemented、module/adapterId各自唯一、version canonical SemVer、fingerprint exact等于descriptor implementation fingerprint、requiredCapabilities与该descriptor required Host requests byte-equivalent，以及adapter module set exact等于validated plan.requestedModules。只比`moduleRegistryDigest`不构成plan验证。Host只按accepted `PrologueHost` Contract验证/capture本链所需`handshake`、`leaseStore.acquire/release`、`schema`、`clock.now`；MemoryHost/Tauri/custom Host的合法subtype metadata不因“exact Host outer”被拒绝，lifecycle不建立第二Host descriptor grammar。App不能用额外 adapter、自报fingerprint/capability、伪造registry或缺 adapter换取partial Runtime。任一 preflight failure=`RUNTIME_OPTIONS_INVALID`，scheduler/handshake/clock/lease/migration/attach调用均为0。

唯一 startup 调用链是：

```text
closed input + app/plan/adapter preflight
→ createRuntimeHostHandshakeRequest(app + plan capability arrays)
→ host.handshake(the one frozen request)
→ validate receipt + finalize RuntimeIdentity
→ createCurrentRuntimeCapabilityTruth(plan, accepted Host manifest)
→ require truth.ready=true and exact adapter/fingerprint match
→ acquire owner-scoped lease key "runtime-schema"
→ inspectAndMigrate(namespaceDigest, target=dataCompatibilityVersion, current fence, stable migration id)
→ release the same lease
→ attach adapters sequentially in plan module order with one shared operation gate
→ validate one Host ready clock sample continuous with handshake baseline
→ publish frozen Runtime + truth and transition starting→ready
```

capability truth 在 migration/attach 前计算；任一 required module/capability/adapter unavailable 或 truth mismatch 时 migration/lease/attach=0。migration owner exact `{appId,ownerSubjectId}`，namespace exact `identity.namespaceDigest`，holder exact `runtimeInstanceId`，lease TTL exact `startup.deadlineMs`。stable idempotency digest bytes必须按顺序拼接 `UTF8("prologue-runtime-schema-migration-v1")`、**单个 byte `0x00`**、`UTF8(canonicalJson)`，其中 canonical JSON fixed key order为`namespace,targetVersion`且无空白；再调用唯一 `sha256Digest`。反斜线字符+`0`、字符串`"\\0"`、平台换行、random、clock、fence或runtimeInstanceId都不是separator/identity。lease release是ready前required step；失败不发布Runtime。新的Runtime/fence可按Schema Migration规则接管同一stable identity，旧fence不能继续。

current registry现有15行全部`availability="unavailable"`，所以default production factory不得用于CASE-10式happy claim，也不得借Host extra capability或adapter自报fingerprint升级availability。current plan不存在可与unavailable descriptor匹配的owner adapter set，default path在Host前稳定`RUNTIME_OPTIONS_INVALID`且scheduler/handshake/lease/migration/attach=0；post-handshake `RUNTIME_CAPABILITY_UNAVAILABLE`只适用于synthetic implemented registry或未来accepted current implemented descriptor通过preflight后出现Host gap。完整happy lifecycle、migration与attach只能通过`createRuntimeFactory`显式注入synthetic implemented registry getter、与之绑定的plan validator/truth evaluator及synthetic migration catalog getter来验证，并保持test-only claim。

startup scheduler 的 deadline/abort只停止等待并分别归一为`RUNTIME_STARTUP_TIMEOUT`/`RUNTIME_CANCELLED`；它不得声称取消已提交Host mutation。任一startup failure把实例永久置`failed`、gate closed、publication token invalid。primary error一旦已确定，cleanup reject/hang不得覆盖；否则budget branch决定cancel/timeout。Host known code保持exact policy；unknown handshake/Host=`HOST_TRANSPORT_UNAVAILABLE`，malformed fulfilled Host response=`HOST_RESPONSE_INVALID`，adapter/lifecycle unknown=`RUNTIME_FAILED`。public Promise只抛fresh safe error且无半Runtime/raw cause。

late settlement矩阵固定如下；所有cleanup只调用一次、无await-publication、无retry或第二key：

| budget结束时 pending stage | late fulfilled | late rejected / malformed | 后续阶段 |
|---|---|---|---|
| handshake | validate只用于安全分类后丢弃；无Host cleanup Port | 丢弃并保持原cancel/timeout | identity/truth/lease=0 |
| lease acquire | 只有完整valid且exact绑定owner/key/holder的snapshot才调用一次same-fence release | malformed不猜fence且不release；reject丢弃 | migration/attach=0 |
| inspect/migrate | settle后调用一次已持有same lease release；mutation结果仍只由durable inspect/fence恢复 | 同样release；cleanup failure不改原error | attach=0，不在同call replay |
| lease release | late success只标内部cleanup完成 | reject/malformed不发第二release | attach=0 |
| adapter attach | late valid exact attachment立即调用其detach一次，永不入stack | malformed不调用不可信detach；reject按adapter transfer contract无lifecycle detach | 后续adapter/clock/publish=0 |

timeout/cancel时已确认attachment stack仍由`failStartup`按反序调用一次。late attachment是尚未转移owner的独立cleanup，不伪称已满足正常shutdown反序顺序。任何 late cleanup result都不能重开gate、更新public error、继续stage或复用failed Runtime；恢复只能创建新Runtime。

`RuntimeOperationGate.begin(ref)`只在state=`ready`调用 ITEM-04唯一 `validateOperationRef`。invalid verdict=`RUNTIME_OPTIONS_INVALID`且active set零变化。valid ref按 exact tuple `(kind,id,revision)` 存储，不用delimiter string；duplicate active tuple=`IDEMPOTENCY_CONFLICT`。返回 frozen permit的`complete()` exact-once，第二次=`RUNTIME_FAILED`且不能删除同ID其他revision。`starting/stopping/stopped/failed` begin均`RUNTIME_NOT_READY`。Runtime只有这一张gate；adapter不建private active truth。

`shutdown` input只含`deadlineMs`，closed exact integer `1..300000`，在状态变化前验证；无AbortSignal。首个accepted call原子`ready→stopping`并关gate，保存deadline和唯一Promise；相同deadline并发/重放共享同一Promise与receipt identity，不同deadline=`IDEMPOTENCY_CONFLICT`且无第二chain。shutdown-start clock同步采样后，controller对**整个**`drain→sequential reverse detach→final clock`只调用scheduler `race`一次。detach严格逐个反序；只有fulfilled value exact `undefined`算成功，reject或其他fulfilled value都记录ID并继续，pending由总deadline cut终止等待且不开始剩余detach。deadline后late detach settlement不得改已发布receipt或启动剩余chain。

Host storage commands都是receipt-before-success事务调用，所以无JS flush buffer/额外flush command。`storageFlushed=true`当且仅当gate drain已确认且cut时active/unconfirmed operation为空；detach或clock失败不把已确认storage事实改回false。所有refs/IDs使用fresh copy与上述stable sort。clock每次先`validateClockReading`再相对last accepted调用`assertClockContinuity`；invalid sample不替换last accepted，也不读system fallback。

shutdown partial receipt矩阵唯一为：

| Cut / final facts | state / errorCode | unfinishedOperationRefs | incompleteAdapterIds | storageFlushed | completedAt |
|---|---|---|---|---|---|
| drain在deadline前完成；全部detach成功；start/final clock连续 | `stopped` / omitted | `[]` | `[]` | `true` | final accepted reading |
| deadline发生于drain | `failed / SHUTDOWN_TIMEOUT` | cut时active exact snapshot | cut时全部尚未确认detach成功的adapter（正常为全stack） | `false` | last accepted reading |
| drain后deadline发生于某个detach | `failed / SHUTDOWN_INCOMPLETE` | `[]` | earlier rejects + current pending + 尚未开始的更早attachments | `true` | last accepted reading |
| drain后一个或多个detach reject/malformed fulfillment，但chain在deadline前结束 | `failed / SHUTDOWN_INCOMPLETE` | `[]` | exact rejected/malformed adapter IDs | `true` | final accepted reading（若合法） |
| shutdown-start clock invalid，cleanup其余部分完成 | `failed / SHUTDOWN_INCOMPLETE` | 按drain事实 | 按detach事实 | 按drain事实 | final若相对ready reading连续则用final，否则ready reading |
| final clock invalid/regress/fingerprint drift | `failed / SHUTDOWN_INCOMPLETE` | 按drain事实 | 按detach事实 | 按drain事实 | shutdown-start若accepted则用它，否则ready reading |

若同一chain同时出现多类failure，error优先级固定：`deadline during drain → SHUTDOWN_TIMEOUT`；其他deadline、任一clock incomplete或任一detach incomplete → `SHUTDOWN_INCOMPLETE`。`unfinishedOperationRefs`、`incompleteAdapterIds`、`storageFlushed`与`completedAt`始终按各自真实fact列计算，不因error优先级被清空。terminal receipt deep-frozen/no alias；failed/stopped不可restart/reopen，相同deadline只重放原receipt。

- MemoryHost 与真实 Host 跑同一 validation/codec/state-machine suite，使用显式 deterministic seed + 注入 ClockPort（ACT-012 的 VirtualClock 是后续标准实现），不读真实 clock/random。它只广告实际实现的 capability，永不广告 `kind=tauri`、Keychain、AEAD、OS sandbox、跨进程/crash durability或真实 authentication。
- FaultHost 只包裹测试 Port并按冻结 crash-point ID 在调用前或delegate成功后/receipt交付前注入；production source 不含 fault branch。它必须允许 caller 继续通过typed read/inspect检查durable state再给 `old/new/reconciliation_required` verdict，不能依据抛出的 exception、plan或observation猜是否提交。

### Bounded mutation recovery inspection companion

ACT-ITEM-02-009-A 的 companion 是 SDK source-internal Host/storage seam，不是 public `PrologueHost` field、manifest capability、package export 或 API Report surface。`packages/sdk/src/host/recovery-inspection.ts` 是以下 symbols/types 与runtime narrow helper的唯一 owner。public `MemoryHost extends PrologueHost`不变；source-internal/non-package `createMemoryHostFactory/createTauriHostFactory`的return declarations分别加强为`(CreateMemoryHostOptions)=>MemoryHost & RecoveryCapableHost`、`()=>PrologueHost & RecoveryCapableHost`，而public/future-public `createMemoryHost/createTauriHost`仍显式擦除为`MemoryHost`、`PrologueHost`。后续FaultHost public DTO/return type也只引用`PrologueHost`；它的source-private builder才保留intersection：

```ts
export const RECOVERY_INSPECTION: unique symbol;
export const ATOMIC_COMMIT_RECOVERY_INSPECTION: unique symbol;

export type AtomicCommitRecoveryInput = Readonly<{
  owner: OwnerScope;
  kind: string;
  id: string;
  expectedRevision: number;
  codecId: string;
  codecVersion: number;
  valueDigest: `sha256:${string}` | null;
  leaseKey?: string;
  leaseFence?: bigint;
  idempotencyKey: string;
  inputFingerprint: `sha256:${string}`;
}>;
export type AtomicTargetFact =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "live";
      revision: number;
      codecId: string;
      codecVersion: number;
      valueDigest: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "tombstone";
      revision: number;
      codecId: string;
      codecVersion: number;
    }>;
export type AtomicRecoveryReceipt = Readonly<{
  ref: ExactRef<string>;
  previousRevision: number;
  revision: number;
  inputFingerprint: `sha256:${string}`;
  valueDigest: `sha256:${string}` | null;
}>;
export type AtomicCommitRecoveryInspection =
  | Readonly<{ kind: "absent"; current: AtomicTargetFact }>
  | Readonly<{ kind: "committed"; receipt: AtomicRecoveryReceipt }>
  | Readonly<{ kind: "conflict" }>;

export type SchemaApplyRecoveryInput = Readonly<{
  owner: OwnerScope;
  namespace: string;
  currentVersion: number;
  targetVersion: number;
  stepIds: readonly string[];
  idempotencyKey: string;
}>;
export type SchemaApplyRecoveryInspection =
  | Readonly<{
      kind: "absent";
      state: Readonly<{ currentVersion: number; integrityDigest: `sha256:${string}` }>;
    }>
  | Readonly<{
      kind: "committed";
      receipt: Readonly<{
        currentVersion: number;
        targetVersion: number;
        stepReceipts: readonly Readonly<{
          stepId: string;
          state: "verified";
          digest: `sha256:${string}`;
        }>[];
      }>;
    }>
  | Readonly<{ kind: "conflict" }>;

export type SecureDestroyRecoveryInput = Readonly<{
  owner: OwnerScope;
  ref: ExactRef<"secure-content">;
  expectedRevision: number;
  idempotencyKey: string;
}>;
export type SecureDestroyRecoveryInspection =
  | Readonly<{ kind: "not_committed"; activeRevision: number }>
  | Readonly<{ kind: "committed"; receipt: SecureContentDestroyReceipt }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unknown" }>;

export interface MutationRecoveryInspectionPort {
  inspectAtomicCommit(input: AtomicCommitRecoveryInput): Promise<AtomicCommitRecoveryInspection>;
  inspectJournalAppend(input: Parameters<JournalStorePort["inspectAppend"]>[0]):
    ReturnType<JournalStorePort["inspectAppend"]>;
  inspectSchemaApply(input: SchemaApplyRecoveryInput): Promise<SchemaApplyRecoveryInspection>;
  inspectSecureDestroy(input: SecureDestroyRecoveryInput): Promise<SecureDestroyRecoveryInspection>;
}

export interface RecoveryCapableHost extends PrologueHost {
  readonly [RECOVERY_INSPECTION]: MutationRecoveryInspectionPort;
}

export type RecoveryInspectableAtomicStore = AtomicStorePort & Readonly<{
  [ATOMIC_COMMIT_RECOVERY_INSPECTION]:
    MutationRecoveryInspectionPort["inspectAtomicCommit"];
}>;

export function getMutationRecoveryInspection(
  host: PrologueHost,
): MutationRecoveryInspectionPort | undefined;
```

所有 input 遵守 Shared closed input；不合法时在 ledger/Clock/storage 前 `RUNTIME_OPTIONS_INVALID`。Host lifecycle/capability/command/attested-owner admission 不得弱于对应 ordinary Port；identity fingerprint drift投影为 union `conflict`，不抛 `IDEMPOTENCY_CONFLICT`。返回值全部 copied/deep-frozen，不含 raw bytes/value/path/error/Clock/lease/token/key material。Host的`RECOVERY_INSPECTION`与Atomic kernel的`ATOMIC_COMMIT_RECOVERY_INSPECTION`都必须是own data symbol descriptor，exact flags `enumerable=false,writable=false,configurable=false`。`getMutationRecoveryInspection()`只读Host该symbol descriptor，不枚举Host string keys、不调用Host；它再要求companion `Object.isFrozen=true`、own string names exact四方法、own symbols为0、每项均为data-function descriptor且无extra/accessor，shape不符返回`undefined`。FaultHost在新wrapper上用同样descriptor传递**同一**companion object identity；类型不进public declaration。

Atomic carrier 的类型流固定为：source-internal `createAtomicStoreKernel(...) -> RecoveryInspectableAtomicStore`；`MemoryHostDependencies`与`CapturedDependencies`仍是exact-eight own-key object，但其中`createAtomicStoreKernel`的private return必须保留该intersection，existing bind/cast不得降成ordinary Port；private `atomicKernel`同时供public Port与companion closure使用。honesty `CandidateAtomicPort`/exact-eight return type也加入同一intersection，`wrapAtomic`读取已验证的hidden data descriptor，把**同一 function value identity**用同样non-enumerable/non-writable/non-configurable descriptor装到wrapped Port；不包裹、不计side-effect、不按任意symbol枚举，missing/malformed立即使oracle失败。public host object的`atomicStore`字段显式标成`AtomicStorePort`，public `MemoryHost`与`createMemoryHost` declaration只见ordinary Port；source-internal factory可见intersection但不得被package/barrel重导出。Tauri同理由source-internal factory保留intersection，public `createTauriHost`仍按`PrologueHost`return；任何package/API declaration出现hidden symbol/type均为失败。

companion 的 thrown code 闭集固定如下；表外的 `NOT_FOUND/KEY_NOT_FOUND/REVISION_CONFLICT/IDEMPOTENCY_CONFLICT/CLOCK_UNSAFE/LEASE_*` 不得从inspection抛出，其中absence、identity drift与key visibility已由closed union表达：

| Method | Allowed thrown codes beyond the common Host gate |
|---|---|
| all four common gate | `RUNTIME_OPTIONS_INVALID`、`RUNTIME_NOT_READY`、`RUNTIME_IDENTITY_REJECTED`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID` |
| `inspectAtomicCommit` / `inspectJournalAppend` | `STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE` |
| `inspectSchemaApply` | `SCHEMA_PATH_UNAVAILABLE`（Memory capability absent only）、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE` |
| `inspectSecureDestroy` | `SECURE_CONTENT_UNAVAILABLE`、`PURGE_UNCERTAIN` |

字段grammar必须复用对应mutation已accepted validator，不建立inspection-only宽松路径。Atomic不增加第五个named export：`atomic-store.ts` existing `computeAtomicCommitFingerprint`的单一exported signature接收ordinary input或source-internal `AtomicCommitRecoveryInput` exact-shape union，先按互斥own-key set裁决shape，再共用同一private owner/kind/id/revision/codec/digest/lease validators与`commitFingerprintPreimage`；`leaseKey/leaseFence`必须同时缺省或同时存在。Atomic hidden method与Tauri adapter都调用该函数并自行比较supplied digest；该file source export闭集仍exact `AtomicCommitFingerprintInput/AtomicStoreKernelOptions/computeAtomicCommitFingerprint/createAtomicStoreKernel`，不得用多条exported overload declaration制造重复export。Journal原样复用`inspectAppend`。`schema-migration.ts` source-internal pure `snapshotSchemaApplyInput(input, "mutation"|"inspection")`是owner/namespace/version/ordered steps/idempotency与mutation-only fence两种closed shape的唯一validator/snapshot seam；`secure-content.ts`把existing private destroy preflight提升为source-internal pure `snapshotSecureDestroyInput(input)`，是owner/ref/revision/idempotency grammar的唯一seam。两个seam均返回fresh frozen owner+ownerDigest+identity copy，只抛`RUNTIME_OPTIONS_INVALID`；mutation form可复制leaseFence scalar，但seam不读stage/capability/ledger、不调用Clock/Lease Port或验证current authority，也不计算Host-private fingerprint。Memory mutation+inspection与Tauri adapter mutation+inspection必须共用，禁止在consumer复制grammar。

两个新增pure seam的单一exported signature/output也冻结：`snapshotSchemaApplyInput(input: unknown, form: "mutation"|"inspection")`返回以own `form`判别的fresh frozen union；两支共同exact keys为`form,owner,ownerDigest,namespace,currentVersion,targetVersion,stepIds,idempotencyKey`，mutation支在`stepIds`后exact多`leaseFence`。`namespace===ownerDigest`，`currentVersion`为`0..2147483646`、`targetVersion`为`currentVersion+1..2147483647`（coordinator的`current==target`从不进入apply），dense copied `stepIds.length===target-current`并且safe/unique/order-preserved；mutation fence沿用canonical u64 bigint。`snapshotSecureDestroyInput(input: unknown)`返回exact frozen `owner,ownerDigest,ref,expectedRevision,idempotencyKey`且`ref.kind="secure-content"`、`ref.revision===expectedRevision`。两个source regression的export-owner oracle必须加入这些唯一函数名，并用同一boundary corpus同时调用ordinary mutation与inspection；Memory/adapter只能named import，禁止本地复制owner/ref/version/step validator。

- **Atomic full identity：** source input的logical field order固定为`owner,kind,id,expectedRevision,codecId,codecVersion,valueDigest,leaseKey?,leaseFence?,idempotencyKey,inputFingerprint`；accepted existing grammar仍是revision整数`0..2147483647`、codecVersion整数`1..2147483647`、canonical SHA-256 digest与lease fence bigint`0..18446744073709551615`。caller canonical preimage exact为 UTF-8 `prologue-atomic-commit-v1\0` + **无空白** JSON `{"ownerDigest":<JSON string>,"kind":<JSON string>,"id":<JSON string>,"expectedRevision":<JSON integer>,"codecId":<JSON string>,"codecVersion":<JSON integer>,"valueDigest":<JSON digest string|null>,"leaseKey":<JSON string|null>,"leaseFence":<JSON quoted canonical u64 decimal|null>}`；string必须用`JSON.stringify` escape，不得依赖object insertion。`inputFingerprint` 必须等于该preimage的SHA-256；Atomic hidden method/Tauri adapter在queue/bridge前、direct Rust `atomic_get_v1 mode="inspect"` handler在transaction/SQL前分别重算，mismatch=`RUNTIME_OPTIONS_INVALID`且bridge/SQL/ledger read/mutation=0。
- **Atomic accepted Rust ledger frame：** current `handle_atomic_commit` 对value bytes重算`valueDigest`，再以current `fingerprint("prologue-atomic-commit-v1", json!(...))`产生并传给`atomic.rs::commit`的server fingerprint；`atomic_idempotency.fingerprint`持久化的是该server值，不是caller `inputFingerprint`。current Cargo未开`serde_json/preserve_order`，因此`serde_json::to_string(json!(...))`的server JSON无空白、key顺序exact为`codecId,codecVersion,expectedRevision,id,kind,leaseFence,leaseKey,ownerDigest,valueDigest`；strings用serde JSON escape，revision/version/fence为JSON unsigned number，缺lease两值为`null`。inspect handler必须调用同一helper/json frame重算server fingerprint，不用caller digest查ledger。
- **Atomic result/legacy：** 唯一 authority 为同一 JS records/idempotency closure 或 SQLite `atomic_records/atomic_idempotency`。well-formed same-key row与server fingerprint不同返回`conflict`且零mutation；matching row必须绑定full preimage的`kind/id/expectedRevision/codec/valueDigest/optional lease identity`，且receipt内`kind/id`等于input、`previousRevision===expectedRevision`、`revision===expectedRevision+1`、`valueDigest`等于input，再把已单独验证的caller fingerprint投影到source receipt。Rust existing receipt JSON不新增field；所有由pre-009-A、Contract-valid `atomic_commit_v1`写入的旧row按原server frame直接可读，不建migration owner、不adopt/rewrite/delete；越过accepted numeric/shape grammar的历史数据不升级为兼容承诺，稳定fail closed。malformed ledger/fingerprint/receipt=`STORAGE_CORRUPT`。任何current raw row先过exact invariant：live重算bytes digest且bytes/digest同时存在，tombstone两者同时缺省；current revision小于receipt，或equal时live/tombstone/codec/valueDigest与preimage/receipt relation不匹配，稳定`STORAGE_CORRUPT`。current更高可为后续mutation；无ledger返回带codec的current `absent|live|tombstone`。literal `permission-snapshot` 继续 `RUNTIME_OPTIONS_INVALID`；Rust ledger未保留的lease fence不得虚构。
- **Journal：** companion 原样委托 accepted `inspectAppend`，不增 ledger、wire 或 relation validator。
- **Schema：** 每个Host复用自己apply mutation的exact fingerprint owner：Memory existing `prologue-memory-schema-apply-v1` preimage，Tauri/Rust existing `prologue-schema-apply-v1` canonical JSON；两者均排除`leaseFence/idempotencyKey/clock/holder`。matching ledger必须在同一只读线性化区间验证 receipt、state、input顺序的全部 verified steps 与 digest；half/drift=`STORAGE_CORRUPT`。无 ledger 只返回当前 state，不apply/resume、不读 Clock/获取或验证lease。
- **Secure destroy：** 唯一 authority为同一 records/destroy ledger，且每个Host复用自己destroy mutation fingerprint：Memory existing `prologue-memory-secure-destroy-v1`，Tauri/Rust existing `prologue-secure-destroy-v1`。matching fingerprint且receipt/exact destroyed tombstone/wrapped-key absent relation完整才`committed`，half/malformed/key authority不可证=`PURGE_UNCERTAIN`。无 ledger且exact ref在expected revision仍active/wrapped-key present才`not_committed`；missing/already-destroyed/wrong revision/inaccessible均`unknown`，避免存在性oracle。禁止调用`authorizeUse`、mint token、读Clock、改cleanup或重建key。

三个 Tauri additive DTO 复用 existing command/method。Atomic no-lease literal serialization order exact为`mode,owner,kind,id,expectedRevision,codecId,codecVersion,valueDigest,idempotencyKey,inputFingerprint`；full-lease在`valueDigest`后增`leaseKey,leaseFence`，其中wire fence是canonical u64 decimal string。Schema exact为`mode,owner,namespace,currentVersion,targetVersion,stepIds,idempotencyKey`；Secure exact为`mode,owner,ref,expectedRevision,idempotencyKey`。legacy exact request不加 `mode`且serialized bytes不变；Journal 复用已有 mode union。current `TauriBridge.atomicGet/schemaInspect/secureDestroy` 均接受`unknown`，所以无需修改`bridge.ts`；topology继续 exact 27 commands / 9 capabilities / 27 bridge methods，default16/root4/receipt3/relation4/ACL 都不变，但 adapter decoder/projector、Rust handler/storage 与tests必须真实修改，不得声称“零 DTO 变化”。

inspection result own-key闭集也不得扩张：Atomic outer为`kind,current`或`kind,receipt`或仅`kind`；current分别仅`kind`、`kind,revision,codecId,codecVersion,valueDigest`、`kind,revision,codecId,codecVersion`，receipt仅`ref,previousRevision,revision,inputFingerprint,valueDigest`。Schema outer同样为`kind,state`/`kind,receipt`/仅`kind`，state仅`currentVersion,integrityDigest`，receipt仅`currentVersion,targetVersion,stepReceipts`且每步仅`stepId,state,digest`。Secure outer为`kind,activeRevision`、`kind,receipt`或仅`kind`，committed receipt沿accepted exact `ref,keyDestroyed,cleanup,idempotencyKey`且`keyDestroyed=true`。adapter对missing/extra/accessor/inherited/malformed result永久quarantine为`HOST_RESPONSE_INVALID`；JSON key顺序只在上段明确冻结的request serialization与fingerprint frame有语义，result只冻结own-key set/type/value。

`FX-ITEM-02-013` 顶层exact为`schemaVersion/topology/variants`；topology exact `{commandCount:27,capabilityCount:9,bridgeMethodCount:27}`。variants是按`operation` code-unit排序的atomic/journal/schema/secure四行，普通行exact keys为`operation,commandId,bridgeMethod,legacyRequestKeys,inspectRequestKeys,inspectionKinds`；atomic行exact多`inspectLeaseRequestKeys,currentKinds`，两个inspect key arrays分别冻结上述no-lease/full-lease literal order，`currentKinds` exact为`["absent","live","tombstone"]`。该fixture只冻结wire/topology，不作caseId-dispatched fake、不以expected值反向配置实现。

每个inspection可复用Memory mutation queue或SQLite `BEGIN IMMEDIATE`获得pre/post线性化视图，但insert/update/delete必须为0；不新增Map/table/relation digest/fact cache/shadow ledger。Memory只证明same-instance parity且`securityEvidence="none"`；OS-temp SQLite close/reopen证明Atomic/Schema/Secure retained facts，Journal沿用accepted reopen证据。FaultHost、ITEM-04/12/13都不持有这些ledger，caller也不得自动replay/repair/compensate。

### FaultHost test-only public contract 与唯一机制

`fault-host.ts` 的future `@prologue/sdk/testing` source surface exact为以下六个exports；WO-010不激活package entrypoint，package root、Host production subpath与其他package subpath不得重导出，发布归ITEM-01。即使未发布，source declaration emit也必须按下面public形状擦除internal type/symbol。它只模拟call boundary的transport loss，不模拟process kill、SQLite/Keychain内部crash或真实durability：

```ts
export type FaultHostPointId =
  | 'atomic.commit.before-call'
  | 'atomic.commit.after-commit-before-receipt'
  | 'journal.append.before-call'
  | 'journal.append.after-commit-before-receipt'
  | 'schema.apply.before-call'
  | 'schema.apply.after-commit-before-receipt'
  | 'secure.destroy.before-call'
  | 'secure.destroy.after-commit-before-receipt';

export interface FaultPlan {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: FaultHostPointId;
  readonly occurrence: number;
}

export interface FaultObservation {
  readonly schemaVersion: 1;
  readonly faultId: string;
  readonly pointId: FaultHostPointId;
  readonly state: 'armed' | 'fired';
  readonly reached: number;
}

export interface CreateFaultHostOptions {
  readonly schemaVersion: 1;
  readonly delegate: PrologueHost;
  readonly plan: FaultPlan;
}

export interface FaultHost {
  readonly host: PrologueHost;
  inspect(): FaultObservation;
}

export function createFaultHost(options: CreateFaultHostOptions): FaultHost;
```

options/plan都是closed copied/deep-frozen input；extra/missing/symbol/accessor/inherited/coerced字段一律`RUNTIME_OPTIONS_INVALID`。`faultId`遵循Shared closed input的safe-ref规则且只作test correlation；`occurrence`是`1..32`整数。public delegate只是`PrologueHost`；factory在建立state前调用009-A source-internal `getMutationRecoveryInspection(delegate)`做own-symbol runtime narrow，缺失或malformed则`RUNTIME_OPTIONS_INVALID`且零delegate call。source-private builder可持有`PrologueHost & RecoveryCapableHost`以传递同一companion object identity，但public `CreateFaultHostOptions/FaultHost/createFaultHost`声明中不得出现internal type或symbol；future testing source declaration emit也必须擦除，且本WO不改package entrypoint/API Report。wrapper不自己持有durable fact；factory只读取方法/symbol shape，不调用handshake/clock/storage、不改变delegate。返回outer object与每次`inspect()`结果deep-frozen；`inspect`无参数且不会读取delegate，结果exact五个key，不含delegate identity、request、receipt、outcome、error、secret、path或任意正文。没有reset、rearm、append plan、public scheduler或动态point mutation；新fault必须创建新harness。

wrapper不用`Proxy`/Reflect/generic method-name dispatch，必须逐Port覆盖current `PrologueHost` exact surface。pass-through闭集为：`handshake`；`authorizedRoot.requestGrant/reauthorize/inspect/revoke`；`policyReceipt.issue/inspect/revoke`；`clock.now`；AtomicStore `get/list`；JournalStore `inspectAppend/read`；LeaseStore `acquire/renew/release`；SecureContent `provisionKeyScope/write/authorizeUse`；Schema `inspect`；以及同一`RECOVERY_INSPECTION` companion object identity。对当前plan未selected的其他mutation与point fired后的全部method同样pass-through。每个调用只能直接调用同名delegate exact一次并原样返回其accepted value/error；`RECOVERY_INSPECTION`用non-enumerable/non-writable/non-configurable own symbol descriptor传递原对象，不包装、不调用、不进fault gate。只允许以下四个mutation method经过selected fault gate：

| Mutation | before point | after point |
|---|---|---|
| `atomicStore.commit` | `atomic.commit.before-call` | `atomic.commit.after-commit-before-receipt` |
| `journalStore.append` | `journal.append.before-call` | `journal.append.after-commit-before-receipt` |
| `schema.apply` | `schema.apply.before-call` | `schema.apply.after-commit-before-receipt` |
| `secureContent.destroy` | `secure.destroy.before-call` | `secure.destroy.after-commit-before-receipt` |

`reached`只计selected point的eligible boundary arrival，控制顺序唯一如下：before-call boundary在typed mutation admission完成、即将调用delegate时已经到达，因此同步先`reached += 1`；若新值等于`occurrence`，同一同步gate原子转`fired`并抛由accepted RuntimeHostError factory产生的`HOST_TRANSPORT_UNAVAILABLE / after_restart / reopen_runtime`，该调用delegate次数为0；若尚未到点才调用delegate，之后delegate成功或失败都不回退已到达的before计数。after-commit-before-receipt boundary只有delegate fulfilled并产出receipt后才到达，此时同步进入gate并先检查state；仍armed才`reached += 1`，等于`occurrence`时丢弃本receipt、原子转`fired`并抛同一safe error。delegate reject不曾到达after boundary，原stable error透出且`reached`不变。

first-fire是全harness唯一：并发after调用可同时进入delegate，但只有第一个在successful continuation中把armed推进到occurrence的调用fire；任何稍后continuation若观察到`fired`，必须原样返回自己的receipt且不再计数。before gate依JS同步run-to-completion同样只能first-fire一次。non-selected call、`inspect()`与fired后admitted call都不计；fired observation的`reached`永久exact等于`occurrence`。wrapper不缓存mutation input/receipt，不自动retry/replay/rollback，也不把after成功事实放进observation side channel。

`FX-ITEM-02-006` 顶层exact keys为`schemaVersion/cases`，schemaVersion exact `1`，cases是dense 12-row array并按`caseId` UTF-16 code-unit严格递增。每row own enumerable data keys按literal order exact为`caseId,pointId,operation,phase,occurrence,expectedDelegateCalls,callerErrorCode,inspectionKind,expectedVerdict,autoReplayAllowed`；没有candidate-dispatch字段。12个独立literal tuple依上述key order exact为：

```text
["CASE-01-atomic-before-call", "atomic.commit.before-call", "atomic.commit", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "absent", "old", false]
["CASE-02-atomic-after-commit", "atomic.commit.after-commit-before-receipt", "atomic.commit", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false]
["CASE-03-journal-before-call", "journal.append.before-call", "journal.append", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "absent", "old", false]
["CASE-04-journal-after-commit", "journal.append.after-commit-before-receipt", "journal.append", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false]
["CASE-05-schema-before-call", "schema.apply.before-call", "schema.apply", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "absent", "old", false]
["CASE-06-schema-after-commit", "schema.apply.after-commit-before-receipt", "schema.apply", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false]
["CASE-07-secure-before-call", "secure.destroy.before-call", "secure.destroy", "before_call", 1, 0, "HOST_TRANSPORT_UNAVAILABLE", "not_committed", "old", false]
["CASE-08-secure-after-commit", "secure.destroy.after-commit-before-receipt", "secure.destroy", "after_commit_before_receipt", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "committed", "new", false]
["CASE-09-atomic-conflict", "atomic.commit.after-commit-before-receipt", "atomic.commit", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "conflict", "reconciliation_required", false]
["CASE-10-journal-conflict", "journal.append.after-commit-before-receipt", "journal.append", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "conflict", "reconciliation_required", false]
["CASE-11-schema-conflict", "schema.apply.after-commit-before-receipt", "schema.apply", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "conflict", "reconciliation_required", false]
["CASE-12-secure-unknown", "secure.destroy.after-commit-before-receipt", "secure.destroy", "ambiguous_inspection", 1, 1, "HOST_TRANSPORT_UNAVAILABLE", "unknown", "reconciliation_required", false]
```

`phase`只为`before_call|after_commit_before_receipt|ambiguous_inspection`，`expectedVerdict`只为`old|new|reconciliation_required`，`autoReplayAllowed`恒false。fixture的`caseId`与expected字段只供human-readable regression；不得传给`createFaultHost`、delegate、companion或verdict function，candidate不得按它们分派。独立`ORACLE-02`从自己冻结的literal重新比较fixture，并直接构造runtime input/expected fact；它不消费candidate/parity自报。verdict只消费 `RECOVERY_INSPECTION` 的 closed union：

- atomic：`absent.current`只在与caller原old fact exact相符时判old；`committed.receipt`与caller intended revision/digest exact相符时判new；`conflict`、跳revision或stable error都reconcile。
- journal：`absent`判old，matching `committed.receipt`判new，`conflict`或stable error判reconcile；不自动append。
- schema：`absent.state`只在与caller原state exact相符时判old，matching ordered `committed.receipt`判new，`conflict`、advanced/unknown state或stable error都reconcile；companion不resume。
- secure destroy：`not_committed`且activeRevision exact判old，matching `committed.receipt`判new，`conflict|unknown`或`PURGE_UNCERTAIN`判reconcile；不以`KEY_NOT_FOUND`或authorizeUse作证据。

FaultHost/fixture/test只证明caller在known call boundary的recovery分类、no-auto-replay与MemoryHost parity。真实SQLite transaction old/new、migration prepared/applied/verified、Keychain key-first purge、cross-process lease与process crash仍只能由ACT-008/011 Rust/real Host evidence证明；任何mock/fixture通过的receipt必须保持`securityEvidence=none`且不能投影为production capability。

### MemoryHost test-only source contract 与唯一机制

ACT-ITEM-02-009 revision 4 只交付以下四个未来testing-surface source exports；它不修改package entrypoint、export map或API Report，也不使`@prologue/sdk/testing`可消费，发布激活唯一归ITEM-01。除此四个之外，`memory-host.ts`必须named source-export `createMemoryHostFactory`供同一package source与honesty test direct import；该factory同样不进入package/API surface，也不计为第五个testing-surface export。revision 3未accepted honesty test因把不可观察私有事实交给AST/self-report而作废，只保留为`BLOCK-ITEM-02-009-04`失败证据。激活后package root、`@prologue/sdk/host/tauri`与其他public subpath仍不得重导出它们。Adeptify `createMemoryClientCoreHost`只作为行为参考，旧`kind:"tauri"`、caller manifest、model fetch、fault hooks与readable secure-content行为不进入canonical surface；ITEM-30日后拥有compat cutover：

```ts
export type MemoryHostCapabilityId =
  | "clock.monotonic@1"
  | "secure-content@1"
  | "storage.atomic@1"
  | "storage.journal@1"
  | "storage.lease@1"
  | "storage.schema-migration@1";

export interface CreateMemoryHostOptions {
  readonly schemaVersion: 1;
  readonly seed: `sha256:${string}`;
  readonly ownerSubjectId: string;
  readonly platform: "macos" | "windows" | "linux"; // explicit simulated target, not environment discovery
  readonly capabilities: readonly MemoryHostCapabilityId[];
  readonly secureContentMode: "disabled" | "opaque_test_vault";
  readonly clock: ClockPort;
}

export interface MemoryHost extends PrologueHost {
  readonly kind: "memory";
  readonly securityEvidence: "none";
}

export function createMemoryHost(options: CreateMemoryHostOptions): MemoryHost;
```

outer options必须是plain closed exact object。`seed` exact regex为`^sha256:[a-f0-9]{64}$`；`ownerSubjectId`沿用CTR-ITEM-02-001 safe Host identity规则；`platform`只是显式测试目标并进入manifest，不读取当前OS。`capabilities`必须按code-unit严格递增、无duplicate、只含上述六个ID且必须含`clock.monotonic@1`；`secureContentMode="opaque_test_vault"`当且仅当list含`secure-content@1`，否则`RUNTIME_OPTIONS_INVALID`。`clock`是调用方持有的窄Port，factory只验证同步`now` callable并保留该Port引用；它不接管advance/restart、不读取其额外test-control成员。无默认options、无manifest override、无fallback capability。

source-level internal seam `createMemoryHostFactory(dependencies)`不从任何package export；dependencies exact eight，验收测试可wrap这些reference但不能改变public options或state machine。default `createMemoryHost`组合ACT-001～007 accepted validators/kernels、`sha256Digest`与一个只服务test identity的source-local base64url primitive，不复制Host validator或store state machine：

```ts
declare function createMemoryHostFactory(dependencies: Readonly<{
  validateAppIdentity: typeof validateAppIdentity;
  validateHostHandshakeReceipt: typeof validateHostHandshakeReceipt;
  createAtomicStoreKernel: typeof createAtomicStoreKernel;
  createJournalStoreKernel: typeof createJournalStoreKernel;
  createLeaseStoreKernel: typeof createLeaseStoreKernel;
  createSecureContentBoundary: typeof createSecureContentBoundary;
  sha256(input: Uint8Array): `sha256:${string}`;
  base64url(input: Uint8Array): string;
}>): (options: CreateMemoryHostOptions) => MemoryHost & RecoveryCapableHost;
```

八项真实source signature边界冻结为：`validateAppIdentity(input: unknown)`、`validateHostHandshakeReceipt(input: unknown)`；`createAtomicStoreKernel({cursorEpoch,assertCurrentFence?}) -> RecoveryInspectableAtomicStore`，且`MemoryHostDependencies/CapturedDependencies`不得把返回类型降回`AtomicStorePort`；`createJournalStoreKernel({assertCurrentFence?}) -> JournalStorePort`；`createLeaseStoreKernel({clock}) -> LeaseStoreKernel`（含`assertCurrentFence`）；`createSecureContentBoundary({backend,clock}) -> SecureContentHostPort`；`sha256` exact等于`sha256Digest(Uint8Array)`；`base64url(Uint8Array)->string`是factory-owned窄primitive，仓库当前没有第二个package/source authority。Schema不在八项内：MemoryHost只实现public `SchemaMigrationHostPort.inspect/apply`，测试编排可消费accepted `createSchemaMigrationCoordinator({host,catalog}) -> {inspectAndMigrate}`，但不能把coordinator/private callback变成candidate counter。`getKnownCommands`、neutral parser/decoder、schema coordinator/private schema state、inspect/evidence hook都不能为验收临时扩入factory dependency。public `createMemoryHost`仍在factory result的return boundary显式上转型为`MemoryHost`。

为避免MemoryHost复制manifest command truth，ACT-ITEM-02-009只把`packages/sdk/src/host/manifest.ts`现有private getter改为以下source-internal named export，`memory-host.ts`直接import；factory dependency list不增加它、不inject、不建第三map。此修订只允许在声明前加入`export`，`KNOWN_CAPABILITY_COMMANDS`表、lookup算法、返回值与所有manifest/digest行为逐字节不变；它不进入package export或API Report：

```ts
export function getKnownCommands(id: string): readonly string[] | undefined;
```

MemoryHost lifecycle exact为`created → handshaking → ready`，handshake protocol/input/manifest/receipt/error仍由CTR-ITEM-02-002验证；business Port在ready前一律`RUNTIME_NOT_READY`。首次handshake按固定domain separators从seed与canonical request导出test-only `hostInstanceId`、43-char nonce、`runtimeInstanceId`、`proofRef`、`attestationRef`与negotiated digest；same object对byte-equivalent request返回原deep-frozen receipt且不重采clock，不同request为`IDEMPOTENCY_CONFLICT`。两个factory instance在相同seed/options/request/schedule下故意byte-deterministic；需要模拟新Runtime identity时测试必须给不同seed。所有test-only ref以`memory-test:` safe prefix标识，不能冒充Host attestation strength。

manifest只包含configured capability exact rows；候选闭集永远只为`clock.monotonic@1`、`secure-content@1`、`storage.atomic@1`、`storage.journal@1`、`storage.lease@1`、`storage.schema-migration@1`，每行major=1/minor=0并经`getKnownCommands`读取CTR-ITEM-02-002唯一command map。即使`PrologueHost`有required topology fields，MemoryHost也绝不广告`authorized-root@1`、`policy-receipt@1`或`permission-snapshot-relation@1`；后者也绝不成为MemoryHost/PrologueHost field。未配置required capability在任何mutation前为`HOST_CAPABILITY_MISSING`；optional缺失只从accepted manifest省略。MemoryHost的`kind/securityEvidence`是test surface honesty，manifest `platform`只是显式模拟值；任何测试或capability truth不得从shape/command map推导Tauri、Keychain、AEAD、sandbox、跨进程或crash durability。

`authorizedRoot`与`policyReceipt`是现有`PrologueHost` required fields，MemoryHost object shape必须分别保留四方法与三方法的capability-honest topology stubs；只有`permission-snapshot-relation`不得成为Host field。stubs不复用/调用`createTauriAuthorizedRootPort`、`createTauriPolicyReceiptPort`或任何Tauri bridge/wire decoder。四个root methods必须消费ITEM-13 `WO-ITEM-13-010` accepted的四个neutral parser；三个receipt methods必须消费ITEM-12既有pure domain input decoders `decodePolicyReceiptIssueFacts`、`decodePolicyReceiptInspectInput`、`decodePolicyReceiptRevokeInput`。这些pure parser/domain decoder是必需的input裁决，不计作side effect；其reject或throw统一映射central `RUNTIME_OPTIONS_INVALID`，不得复制任一grammar。合法input在`created/handshaking`返回`RUNTIME_NOT_READY`，在`ready`返回`HOST_CAPABILITY_MISSING`。七个method在所有分支对Tauri wire/transport decoder、Clock、Atomic/Journal/Lease/SecureContent/Schema、picker、secret与IPC的调用数仍必须为0，永不返回`ROOT_*`、`POLICY_RECEIPT_*`或`SANDBOX_*`；下述证据分层决定每项由runtime还是review证明，不允许把未接线计数器或方法体AST写成运行时证据。

state owner exact如下：Atomic/Journal/Lease直接组合accepted kernels和private copied-byte Map backend；schema private state只实现Host `inspect/apply`并由accepted coordinator验证catalog/path/fence；每个owner namespace独立。missing capability的direct Port调用分别返回`STORAGE_UNAVAILABLE`、`SECURE_CONTENT_UNAVAILABLE`或`SCHEMA_PATH_UNAVAILABLE`，public Port事实/receipt不变；private state未触达由fresh scoped review核对，不由`stateDigest`自报。Map不得保存caller object、generic record bag、raw error或unsorted enumeration；所有keys、pages、receipts和errors按前置Contract canonical copy/freeze。

`opaque_test_vault`不是JS encryption：write通过`createSecureContentBoundary`复制transport，private backend只保存owner digest、AAD keyed-input fingerprint、opaque ref/revision、receipt/token/destroy facts，不保留plaintext、ciphertext、DEK或可逆材料；transport copy在finally归零且caller buffer不变。provision只生成deterministic fake ref/receipt事实，不生成或保存key bytes；authorize/destroy跑CTR-ITEM-02-005同状态机；`securityEvidence`仍为`none`。disabled模式不建立backend record且所有四方法为`SECURE_CONTENT_UNAVAILABLE`。runtime instrumentation必须wrap `createSecureContentBoundary`收到的四个backend callbacks并证明stub期间调用增量为0、write结束后captured transport buffer已归零；private backend是否另存副本只能由fresh scoped review裁决，公共返回值的字符串扫描不能替代该结论。

#### MemoryHost honesty evidence boundary

revision 4的证据分成三个互不替代的层：

1. **runtime direct facts**：只读created/ready Host、真实handshake/manifest与public Port结果；instrument caller-owned `clock.now`、exact-eight reference及其返回的Atomic/Journal/Lease/Secure Ports，并在secure factory boundary wrap同一backend callbacks。首次handshake必须在`handshaking`状态对自产receipt调用注入的`validateHostHandshakeReceipt` exact一次，validator wrapper可在该调用栈上直接调用七个public stub观察pre-ready code；这不是candidate inspect。
2. **real shared-suite receipt**：Phase B honesty test必须实际调用`runItem02ContractSuite`两次并独立decode返回值；`memory-host.contract.test.ts`通过或suite自报IDs都不能替代此层。
3. **fresh scoped code review**：沿actual scoped diff核对direct named imports与owner、七parser/decoder调用、`getKnownCommands`唯一command source、private schema零stub引用、无picker/IPC/Tauri wire/transport/第二secret路径，以及Map不留plaintext/key/ciphertext/DEK。AST只可机械读取ImportDeclaration/module specifier/owner名字；不得用method-body regex、inline call-count、reachable-call-graph或assignment allowlist冒充runtime或review裁决。

MemoryHost、factory与suite不得增加`inspect()`、state dump、call-counter export、candidate-owned evidence object或第二digest API。不可由现有边界运行时观察的事实必须留在第三层；若验收坚持把它们全部移入Vitest runtime，WO重新`blocked`，不得用自报seam补洞。

shared suite同样只作为本 revision 的未激活test source fragment，ITEM-01日后可从`@prologue/sdk/testing`激活；source contract exact为：

```ts
export interface Item02ContractHarnessClock extends ClockPort {
  advanceBy(deltaMs: number): void;
  restart(input: Readonly<{ wallTimeMs: number; monotonicMs: number }>): void;
}
export interface Item02ContractSuiteInput {
  readonly createHost: typeof createMemoryHost;
  readonly createClock: (seed: `sha256:${string}`) => Item02ContractHarnessClock;
  readonly options: Omit<CreateMemoryHostOptions, "clock">;
}
export interface Item02ContractSuiteReceipt {
  readonly schemaVersion: 1;
  readonly hostKind: "memory";
  readonly securityEvidence: "none";
  readonly assertionIds: readonly string[];
  readonly capabilityIds: readonly MemoryHostCapabilityId[];
  readonly stateDigest: `sha256:${string}`;
}
export function runItem02ContractSuite(input: Item02ContractSuiteInput): Promise<Item02ContractSuiteReceipt>;
```

suite input是closed exact object，`options`仍按factory规则验证且不得含clock；suite内部固定运行`ASSERT-01`～`ASSERT-12`产品场景，并以`ASSERT-13`作为closed receipt projection step，caller不能传cases、skip、expected result或security override。suite不拥有“自己的receipt可信”这一验收结论；receipt只在前12项通过后生成并deep-freeze，不含seed、owner、secret、raw state、clock绝对值或异常正文。Phase B honesty的13项都必须绑定真实direct fact，不存在candidate observation provider：

| ID | 必须由Phase B直接得到的fact |
|---|---|
| `ASSERT-01` | missing/extra options均为`RUNTIME_OPTIONS_INVALID`，且Clock/exact-eight factory增量为0 |
| `ASSERT-02` | same seed/options/request identity facts byte-equivalent；different seed改变test identity但不改变owner namespace算法 |
| `ASSERT-03` | same Host/input replay原frozen receipt且Clock不增；changed request=`IDEMPOTENCY_CONFLICT` |
| `ASSERT-04` | 真handshake manifest是configured exact six rows、command IDs等于Contract独立literal投影，三项forbidden capability缺席 |
| `ASSERT-05` | 七stub在invalid/created/handshaking/ready的直接code矩阵、forbidden-family=0、可instrument边界增量=0、handshake receipt不变 |
| `ASSERT-06` | Atomic revision/replay/conflict/copy/owner-isolation的public commit/get结果 |
| `ASSERT-07` | Journal offset/replay/copied bytes的public append/read结果 |
| `ASSERT-08` | Lease injected-clock expiry/takeover/stale/restart的public acquire/renew结果 |
| `ASSERT-09` | disabled SecureContent四方法fail closed，secret getter读取数0 |
| `ASSERT-10` | fake provision/write/use/destroy public receipts不透明、captured transport已归零、destroy后`KEY_NOT_FOUND`；private retained state另由review裁决；`FX-ITEM-02-004`的`CASE-20-fake-state-no-retention/inspect-test-state`不得进入honesty oracle |
| `ASSERT-11` | 同一Host/owner先以public `leaseStore.acquire`取得exact key `runtime-schema`的current fence，再以该fence验证Schema public inspect/apply/same-fence replay；Clock推进与takeover后old fence stale、higher current fence replay，并覆盖unavailable；不以coordinator/private callback计数自证 |
| `ASSERT-12` | frozen redacted stable error与两个同schedule Host的独立bounded public transcript core byte-equivalent |
| `ASSERT-13` | honesty oracle实际调用shared suite两次所得receipt的exact keys/order/freeze/redaction/repeatability与independent digest equality |

`stateDigest`不是private Map/state证明。suite与honesty oracle各自建立exact transcript core `{schemaVersion:1,facts}`；`facts`必须是按`ASSERT-01`～`ASSERT-12`顺序的dense 12-row array，每row exact `{assertionId,outcome,errorCode,factDigest}`：`outcome`只为`passed|errored`，`errorCode`只为`null`或ASCII 1..64-byte stable code，`factDigest`只为`sha256:${64-lower-hex}`。每项fact preimage只允许对应direct-observation矩阵中的boolean、0..64 bounded count、stable code、canonical ref/digest和bounded enum；fixed-key no-whitespace JSON不得超过4096 UTF-8 bytes。整个core的fixed-key JSON不得超过8192 UTF-8 bytes；禁止seed、owner、idempotency key、raw receipt/body/bytes/error/message/cause/path、absolute Clock reading、secret/AAD/plaintext/ciphertext/key/DEK。两边分别从每项preimage计算`factDigest=SHA256(UTF8(fixed-key no-whitespace JSON))`，再按ID顺序计算：

```text
SHA256(UTF8("prologue-item-02-contract-transcript-v1\0" +
            factDigest(ASSERT-01) + "\n" + ... + factDigest(ASSERT-12)))
```

`ASSERT-12`的fact record只含stable-error判定与两个独立public transcript core的digest/equality，不含最终`stateDigest`，因此无循环。suite的`ASSERT-13`只投影receipt；Phase B honesty才要求两次真实suite output的`stateDigest` repeatable且exact等于oracle独立计算值。任何handshake receipt hash、candidate `stateDigest()/inspect()`、内部Map dump或oracle自行投影suite-shaped receipt均不是合法preimage。

独立honesty oracle必须在candidate source之前由fresh acceptance-test author写入并冻结。Phase A只验证runner mechanics：literal 13 assertion IDs、六mutant IDs、closed observation decoder、同一judge接受最小runner fixture并拒绝mutants及missing/forged/skipped records；fixture不实现handshake/Atomic/Journal/Lease/Secure/Schema，且不得把`ASSERT-06`～`ASSERT-13`标记为产品通过。Phase A candidate/suite/getter load count必须为0。Phase B才由同一judge收集上表真实direct observations、实际调用suite并验证receipt；implementation writer不得修改honesty file。

六mutant仍是对同一subject的mechanical wrapper/transform：MUT-01/02改manifest/relation shape，MUT-03交换stage code，MUT-04替换为forbidden error family，MUT-05只让caller Clock、Atomic/Journal/Lease/Secure Port或captured backend runtime counter增量非0，MUT-06只在source projection加入forbidden Tauri named import/module specifier。禁止按mutant ID、`expectedKilled`、caseId、expected value或literal存在性直接失败。MUT-05未运行时覆盖的private schema/picker/IPC/Tauri-wire/second-secret半边必须由fresh scoped review逐项确认；MUT-06的AST只解析import/static owner boundary，不得扩成method-body或call-graph判定。

### Clock exact reading 与 projection

public `ClockReading`/`ClockPort` 只在ACT-002拥有的`host/contract.ts`声明，并从既有SDK public surface导出；任何后继不得重复声明、shadow、扩展或增加第二个public Clock。ACT-ITEM-02-002-C 先创建未发布 internal `kernel/clock.ts` 并唯一 source-export `validateClockReading` 与 `assertClockContinuity`；`host/manifest.ts` 的 handshake baseline校验与 ACT-ITEM-02-007 lifecycle只导入这两个 seam，不保留 private duplicate reading validator。后置 ACT-ITEM-02-012只在同一source owner下 additive加入`projectClockReading`，并交付VirtualClock/projection/parity；它不重新实现前两个函数。最终 `kernel/clock.ts` exact exports为：

```ts
export function validateClockReading(input: unknown): ClockReading;
export function assertClockContinuity(input: Readonly<{
  previous: ClockReading;
  current: ClockReading;
}>): ClockReading;
export function projectClockReading(input: Readonly<{
  baseline: ClockReading;
  elapsedMs: number;
}>): ClockReading;
```

- `ClockReading`输入必须为plain object且own data keys恰好`wallTimeMs/monotonicMs/clockFingerprint`；无symbol、accessor、inherited/extra/missing key。两个时间值是`0..Number.MAX_SAFE_INTEGER` integer，fingerprint遵循shared 1～256-byte safe-ref。validator不trim/coerce/alias，返回copied/deep-frozen reading；shape/value错误映射ACT-002 exact `HOST_RESPONSE_INVALID`，不回显input。
- `assertClockContinuity`分别验证两个reading，只接受same fingerprint且current wall/monotonic均大于等于previous；成功返回copied/frozen current。fingerprint不同、wall rollback或monotonic regression统一`CLOCK_UNSAFE`；不clamp、`Math.max`、换系统clock、用另一个字段补偿或修改任一input。
- `projectClockReading`是 closed kernel envelope，不读任何 clock。检查顺序固定为 outer shape → baseline → elapsed → overflow；一旦命中即停止，不得为了更“具体”的 elapsed/overflow 码继续往下看。
  1. outer 必须是 `Object.prototype` plain object，own enumerable data keys 恰好 `baseline/elapsedMs`；missing/extra/symbol/inherited/accessor/class/array/null/Proxy trap → `HOST_RESPONSE_INVALID`。
  2. `baseline` 只交给已验收 `validateClockReading`；其 shape/value（含任一时间字段的 `-0`、非有限、非整数、越界、非法 fingerprint）→ `HOST_RESPONSE_INVALID`。
  3. `elapsedMs` 必须通过与 `isClockTime` 相同的规则：`typeof number`、`Number.isInteger`、不是 `-0`、`0..Number.MAX_SAFE_INTEGER`。`-0`、`NaN`、`±Infinity`、小数、负数、unsafe integer、非 number → `CLOCK_UNSAFE`。
  4. wall 或 monotonic 与 elapsed 的加法任一超过 `Number.MAX_SAFE_INTEGER` → `CLOCK_UNSAFE`。
  成功则对两字段加 exact elapsed、保留 baseline fingerprint，返回 fresh frozen copy。ACT-008 adapter 仍拥有采样和 quarantine lifecycle，其 finite/nonnegative 投影必须与此 reference byte-equivalent；adapter 本地 sample 的 `-0` 语义仍归 ACT-008，本切片不得改 `adapter.ts`。

ACT-012 只在 `packages/sdk/src/testing/virtual-clock.ts` 交付 source fragment，**不**激活 `@prologue/sdk/testing`、package export map 或 API Report。发布归属 ITEM-01 后续 WO。本切片验证只能 relative-import `../../src/testing/virtual-clock.js`。source-export 恰好：

```ts
export interface CreateVirtualClockOptions {
  readonly schemaVersion: 1;
  readonly seed: `sha256:${string}`;
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
}
export interface VirtualClock extends ClockPort {
  advanceBy(deltaMs: number): ClockReading;
  restart(input: Readonly<{ wallTimeMs: number; monotonicMs: number }>): ClockReading;
}
export function createVirtualClock(options: CreateVirtualClockOptions): VirtualClock;
```

VirtualClock 错误优先级同样是 outer shape → options/seed/numeric fields → control/elapsed：

| Surface | 先检查 | 命中码 |
|---|---|---|
| `createVirtualClock(options)` | outer closed `{schemaVersion,seed,wallTimeMs,monotonicMs}`；`schemaVersion===1`；seed exact `^sha256:[a-f0-9]{64}$`；两时间字段与 accepted `isClockTime` 相同（含拒绝 `-0`） | 全部 `RUNTIME_OPTIONS_INVALID`，无 clock 对象 |
| `advanceBy(deltaMs)` | 与 projection `elapsedMs` 同一 numeric 规则；随后做双字段 overflow | 非法/`-0`/overflow 一律 `CLOCK_UNSAFE`，state 不变 |
| `restart({wallTimeMs,monotonicMs})` | outer closed two-key object；两字段 `isClockTime`（含拒绝 `-0`）；然后 private epoch `+1` | shape/value=`RUNTIME_OPTIONS_INVALID`；epoch 超过 `Number.MAX_SAFE_INTEGER`=`CLOCK_UNSAFE`；两种失败都不改 state |

seed 不含默认值，不读 clock/random/env/process/path。initial fingerprint exact `virtual-clock:<64 lowercase seed hex>:0`（hex 为 seed 去掉 `sha256:` 前缀）。每次成功 restart 将 private epoch exact+1 并产生 `virtual-clock:<64 seed hex>:<epoch>`；允许新 epoch 数值低于旧 epoch。`now()` 只复制/freeze 当前 state。`advanceBy(0)` 不改 epoch/fingerprint。无 caller fingerprint、set/rewind/system-sync/timer/auto-advance。

Tauri adapter 在 accepted Host baseline 后只用同一 adapter/WebView lifetime 的 `performance.now()` 计算 elapsed；first finite sample 只建立 local origin 并投影 elapsed=0，之后 `elapsed=floor(current-origin)`。source 非有限、origin/current 负数、local regression、safe-integer conversion/加法 overflow 或 Host fingerprint 漂移即永久 quarantine 并返回 `CLOCK_UNSAFE`，该 adapter 后续 IPC=0；不得读取 `performance.timeOrigin`、`Date.now()`、`new Date()`、timezone 或另一个 JS wall clock。navigation/reload 销毁旧 adapter 并由新 handshake 产生新 fingerprint。

JS projection 只供 scheduling/read-only verdict；所有 durable mutation、lease、grant 与 deadline 仍由 Rust Host 用 current sample/fence 复验。Runtime/MemoryHost 对同一 reading schedule 的 verdict/error 必须相同。VirtualClock/MemoryHost/fixture/Fake bridge 不具备 real Host clock、WebView lifecycle、OS restart 或 production Keychain claim。

### FX-ITEM-02-010 literal oracle

Oracle owner 是本 CTR 冻结的 literals，不是 candidate helper。`packages/sdk/test/fixtures/item-02/clock-port-v1.json` 必须与本节 JSON **逐 byte 相等**（2-space indent、LF、无 trailing comma、key 顺序如下）。顶层 own keys 恰好且顺序为 `schemaVersion/seed/initialReading/cases`。`schemaVersion=1`。`seed` 固定为 UTF-8 `"abc"` 的 SHA-256：`sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`。`initialReading` exact `{wallTimeMs:10000,monotonicMs:5000}`。fingerprint 常量：

- `FP0` = `virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0`
- `FP1` = `virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:1`
- `TAURI_FP` = `clock:tauri-fixture-v1`

每行独立：virtual/kernel 行各自从 fixture seed+initialReading 或该行 `input` 重建，不隐式接力。JSON 不编码 `NaN`/`Infinity`/`-0`；`CLK-14` 用 `localSampleKind:"nan"`，test 只在 boundary 构造 `Number.NaN`。`-0` 与复合非法输入不进 fixture，由 WO-012 `PREC-*` 在 test boundary 构造。

每行 exact own keys 且顺序为 `caseId,target,operation,input,expected`。`target` closed `kernel|virtual|tauri|memory|rust`。`operation` closed `now|advance|restart|continuity|project|host-clock|lease-clock`。`expected` exact own keys 且顺序为 `status,code,reading,facts`：`status` 只为 `ok|error`；`ok` 时 `code=null`；`error` 时 `code` 为稳定码；`reading` 为 closed `ClockReading` 或 `null`。摘要：`CLK-01` virtual now initial；`CLK-02` zero advance；`CLK-03` +250；`CLK-04` overflow no-mutation；`CLK-05` same-epoch continuity；`CLK-06` wall rollback；`CLK-07` monotonic regression；`CLK-08` fingerprint drift；`CLK-09` restart epoch 1；`CLK-10` old checkpoint；`CLK-11` Tauri baseline；`CLK-12` floor elapsed 2；`CLK-13` regression quarantine；`CLK-14` nan sample；`CLK-15` kernel overflow project；`CLK-16` Memory old-lease restart；`CLK-17` Rust two-sample via `init_for_test`。完整 literals 如下，`CLK-16` seed 必须是 fixture seed 全文。

```json
{
  "schemaVersion": 1,
  "seed": "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  "initialReading": {
    "wallTimeMs": 10000,
    "monotonicMs": 5000
  },
  "cases": [
    {
      "caseId": "CLK-01-virtual-initial-now",
      "target": "virtual",
      "operation": "now",
      "input": {},
      "expected": {
        "status": "ok",
        "code": null,
        "reading": {
          "wallTimeMs": 10000,
          "monotonicMs": 5000,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "facts": {
          "repeatable": true
        }
      }
    },
    {
      "caseId": "CLK-02-virtual-zero-advance",
      "target": "virtual",
      "operation": "advance",
      "input": {
        "deltaMs": 0
      },
      "expected": {
        "status": "ok",
        "code": null,
        "reading": {
          "wallTimeMs": 10000,
          "monotonicMs": 5000,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "facts": {
          "epochUnchanged": true
        }
      }
    },
    {
      "caseId": "CLK-03-virtual-positive-advance",
      "target": "virtual",
      "operation": "advance",
      "input": {
        "deltaMs": 250
      },
      "expected": {
        "status": "ok",
        "code": null,
        "reading": {
          "wallTimeMs": 10250,
          "monotonicMs": 5250,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "facts": {
          "epochUnchanged": true
        }
      }
    },
    {
      "caseId": "CLK-04-virtual-overflow-no-mutation",
      "target": "virtual",
      "operation": "advance",
      "input": {
        "deltaMs": 9007199254740991
      },
      "expected": {
        "status": "error",
        "code": "CLOCK_UNSAFE",
        "reading": null,
        "facts": {
          "stateUnchanged": true
        }
      }
    },
    {
      "caseId": "CLK-05-kernel-same-epoch",
      "target": "kernel",
      "operation": "continuity",
      "input": {
        "previous": {
          "wallTimeMs": 10000,
          "monotonicMs": 5000,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "current": {
          "wallTimeMs": 10250,
          "monotonicMs": 5250,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        }
      },
      "expected": {
        "status": "ok",
        "code": null,
        "reading": {
          "wallTimeMs": 10250,
          "monotonicMs": 5250,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "facts": {}
      }
    },
    {
      "caseId": "CLK-06-kernel-wall-rollback",
      "target": "kernel",
      "operation": "continuity",
      "input": {
        "previous": {
          "wallTimeMs": 10250,
          "monotonicMs": 5250,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "current": {
          "wallTimeMs": 10249,
          "monotonicMs": 5250,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        }
      },
      "expected": {
        "status": "error",
        "code": "CLOCK_UNSAFE",
        "reading": null,
        "facts": {}
      }
    },
    {
      "caseId": "CLK-07-kernel-monotonic-regression",
      "target": "kernel",
      "operation": "continuity",
      "input": {
        "previous": {
          "wallTimeMs": 10250,
          "monotonicMs": 5250,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "current": {
          "wallTimeMs": 10250,
          "monotonicMs": 5249,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        }
      },
      "expected": {
        "status": "error",
        "code": "CLOCK_UNSAFE",
        "reading": null,
        "facts": {}
      }
    },
    {
      "caseId": "CLK-08-kernel-fingerprint-drift",
      "target": "kernel",
      "operation": "continuity",
      "input": {
        "previous": {
          "wallTimeMs": 10250,
          "monotonicMs": 5250,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "current": {
          "wallTimeMs": 10250,
          "monotonicMs": 5250,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:1"
        }
      },
      "expected": {
        "status": "error",
        "code": "CLOCK_UNSAFE",
        "reading": null,
        "facts": {}
      }
    },
    {
      "caseId": "CLK-09-virtual-restart-new-epoch",
      "target": "virtual",
      "operation": "restart",
      "input": {
        "wallTimeMs": 1,
        "monotonicMs": 0
      },
      "expected": {
        "status": "ok",
        "code": null,
        "reading": {
          "wallTimeMs": 1,
          "monotonicMs": 0,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:1"
        },
        "facts": {
          "epoch": 1
        }
      }
    },
    {
      "caseId": "CLK-10-kernel-old-checkpoint",
      "target": "kernel",
      "operation": "continuity",
      "input": {
        "previous": {
          "wallTimeMs": 10000,
          "monotonicMs": 5000,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "current": {
          "wallTimeMs": 1,
          "monotonicMs": 0,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:1"
        }
      },
      "expected": {
        "status": "error",
        "code": "CLOCK_UNSAFE",
        "reading": null,
        "facts": {}
      }
    },
    {
      "caseId": "CLK-11-tauri-baseline",
      "target": "tauri",
      "operation": "host-clock",
      "input": {
        "baseline": {
          "wallTimeMs": 10000,
          "monotonicMs": 5000,
          "clockFingerprint": "clock:tauri-fixture-v1"
        },
        "localSamples": [10]
      },
      "expected": {
        "status": "ok",
        "code": null,
        "reading": {
          "wallTimeMs": 10000,
          "monotonicMs": 5000,
          "clockFingerprint": "clock:tauri-fixture-v1"
        },
        "facts": {
          "firstReadingEqualsBaseline": true,
          "additionalClockIpc": 0
        }
      }
    },
    {
      "caseId": "CLK-12-tauri-floor",
      "target": "tauri",
      "operation": "host-clock",
      "input": {
        "baseline": {
          "wallTimeMs": 10000,
          "monotonicMs": 5000,
          "clockFingerprint": "clock:tauri-fixture-v1"
        },
        "localSamples": [10.25, 12.9]
      },
      "expected": {
        "status": "ok",
        "code": null,
        "reading": {
          "wallTimeMs": 10002,
          "monotonicMs": 5002,
          "clockFingerprint": "clock:tauri-fixture-v1"
        },
        "facts": {
          "elapsedMs": 2,
          "additionalClockIpc": 0
        }
      }
    },
    {
      "caseId": "CLK-13-tauri-regression",
      "target": "tauri",
      "operation": "host-clock",
      "input": {
        "baseline": {
          "wallTimeMs": 10000,
          "monotonicMs": 5000,
          "clockFingerprint": "clock:tauri-fixture-v1"
        },
        "localSamples": [20, 19]
      },
      "expected": {
        "status": "error",
        "code": "CLOCK_UNSAFE",
        "reading": null,
        "facts": {
          "terminalQuarantine": true,
          "additionalClockIpc": 0
        }
      }
    },
    {
      "caseId": "CLK-14-tauri-nonfinite",
      "target": "tauri",
      "operation": "host-clock",
      "input": {
        "baseline": {
          "wallTimeMs": 10000,
          "monotonicMs": 5000,
          "clockFingerprint": "clock:tauri-fixture-v1"
        },
        "localSampleKind": "nan",
        "localSamples": null
      },
      "expected": {
        "status": "error",
        "code": "CLOCK_UNSAFE",
        "reading": null,
        "facts": {
          "terminalQuarantine": true,
          "additionalClockIpc": 0
        }
      }
    },
    {
      "caseId": "CLK-15-kernel-overflow-project",
      "target": "kernel",
      "operation": "project",
      "input": {
        "baseline": {
          "wallTimeMs": 9007199254740990,
          "monotonicMs": 5000,
          "clockFingerprint": "virtual-clock:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad:0"
        },
        "elapsedMs": 2
      },
      "expected": {
        "status": "error",
        "code": "CLOCK_UNSAFE",
        "reading": null,
        "facts": {}
      }
    },
    {
      "caseId": "CLK-16-memory-lease-restart",
      "target": "memory",
      "operation": "lease-clock",
      "input": {
        "hostOptions": {
          "schemaVersion": 1,
          "seed": "sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
          "ownerSubjectId": "owner:clock-port",
          "platform": "linux",
          "capabilities": ["clock.monotonic@1", "storage.lease@1"],
          "secureContentMode": "disabled"
        },
        "app": {
          "appId": "com.prologue.clock-port",
          "appVersion": "1.0.0",
          "dataCompatibilityVersion": 1
        },
        "lease": {
          "key": "clock-lease-v1",
          "holder": "runtime-a",
          "ttlMs": 1000
        },
        "restart": {
          "wallTimeMs": 1,
          "monotonicMs": 0
        }
      },
      "expected": {
        "status": "error",
        "code": "CLOCK_UNSAFE",
        "reading": null,
        "facts": {
          "sameReadingBeforeRestart": true,
          "mutationCount": 0
        }
      }
    },
    {
      "caseId": "CLK-17-rust-two-sample",
      "target": "rust",
      "operation": "host-clock",
      "input": {
        "pluginEntry": "init_for_test",
        "handshakeNonce": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
        "appId": "com.prologue.clock-port",
        "appVersion": "1.0.0",
        "dataCompatibilityVersion": 1,
        "requiredCapability": "clock.monotonic@1"
      },
      "expected": {
        "status": "ok",
        "code": null,
        "reading": null,
        "facts": {
          "sampleCount": 2,
          "sameFingerprint": true,
          "nonDecreasing": true,
          "closedReading": true,
          "productionKeychain": false
        }
      }
    }
  ]
}
```

Consumer 规则：

- `VAL-ITEM-02-007` 解释 `kernel|virtual|tauri|memory` 行；`CLK-12` 的 expected reading 必须等于 `projectClockReading({baseline,elapsedMs:2})`。`CLK-17` 只核对 fixture literal，不在 Vitest 里起 Cargo/plugin。
- `VAL-ITEM-02-031` 是 rust 行唯一执行者：`item_02_clock.rs` 用 `include_str!("../../../packages/sdk/test/fixtures/item-02/clock-port-v1.json")` 读同一文件，只执行 `target=="rust"` 的行。入口必须是已验收 `#[cfg(test)] pub(crate) init_for_test()`（integration test 按 `plugin_contract.rs` 用 `#[path = "../src/lib.rs"] mod plugin_under_test`），禁止 `prologue_host_tauri::init()`。`init_for_test` 使用 `KeychainVault::isolated("com.prologue.test.item02.synthetic")` + in-memory SQLite，零 production Keychain（`com.prologue.host.v1`）与零 OS 文件。cleanup owner 是该测试进程 drop `HostState`；不新增 production backdoor，不要求 Keychain delete。真实 Keychain 仍只由 `VAL-ITEM-02-029` / ACT-008 证明。
- 删除未登记的 `VAL-ITEM-02-028`。本切片不另建 `--candidate/--companion` mutant runner。


## Tauri public factory 与 closed IPC bridge

`@prologue/sdk/host/tauri` 的 runtime export **恰好只有**：

```ts
export function createTauriHost(): PrologueHost;
```

- 唯一public source owner是 `packages/sdk/src/host/tauri.ts`。其runtime语义恰好为 `export { createTauriHost } from "./tauri/adapter.js"`：public function identity必须与`adapter.ts` export相同，不得包装、复制Host业务、读取environment或导出factory/bridge/transport/decoder/command/type。
- current `packages/sdk/package.json` 的 `./host/tauri` 必须继续exact绑定 `types=./dist/host/tauri.d.ts`、`import=./dist/host/tauri.js`；ITEM-01 build/entrypoint owner只把上述public source编译/打包到该target，不取得ITEM-02 Host业务owner。production consumer唯一从 `@prologue/sdk/host/tauri` named-import `createTauriHost`，不得deep import `host/tauri/adapter|bridge`。
- factory 无参数；消费者不能注入 `invoke`、command name、decoder、manifest、clock、path、secret reader 或 fallback。
- `adapter.ts` 可调用 `bridge.ts` 的 internal typed transport seam；该 seam 只给 ITEM-02 source-level tests 使用，不进入 package declaration、API Report 或任一 public subpath。
- 默认 transport 只动态加载固定版本 `@tauri-apps/api/core` 的 `invoke`。模块缺失、非 Tauri 环境或 transport reject 统一为 `HOST_TRANSPORT_UNAVAILABLE`，raw message/stack/command args 不进入 public error。
- Rust thin shell 只调用 `prologue_host_tauri::init()` 安装名为 `prologue-host` 的 Tauri plugin；App 不复制 command handler，不把 storage/keychain state 提升为产品 owner。


```ts
type TauriSecureProvisionKeyScopeInputV1 = Readonly<{
  owner: OwnerScope;
  aad: string;
  purpose: "session";
  idempotencyKey: string;
}>;

type TauriSecureProvisionKeyScopeReceiptV1 = Readonly<{
  ref: ExactRef<"secure-content">;
  digest: `sha256:${string}`;
}>;

declare function createTauriBridge(input: Readonly<{
  invoke(command: string, payload: unknown): Promise<unknown>;
}>): Readonly<{
  handshake(input: unknown): Promise<unknown>;
  clockSample(input: unknown): Promise<unknown>;
  atomicCommit(input: unknown): Promise<unknown>;
  atomicGet(input: unknown): Promise<unknown>;
  atomicList(input: unknown): Promise<unknown>;
  journalAppend(input: unknown): Promise<unknown>;
  journalRead(input: unknown): Promise<unknown>;
  leaseAcquire(input: unknown): Promise<unknown>;
  leaseRelease(input: unknown): Promise<unknown>;
  leaseRenew(input: unknown): Promise<unknown>;
  secureAuthorizeUse(input: unknown): Promise<unknown>;
  secureDestroy(input: unknown): Promise<unknown>;
  secureProvisionKeyScope(input: TauriSecureProvisionKeyScopeInputV1): Promise<unknown>;
  secureWrite(input: unknown): Promise<unknown>;
  schemaApply(input: unknown): Promise<unknown>;
  schemaInspect(input: unknown): Promise<unknown>;
}>;

declare function createTauriHostFactory(dependencies: Readonly<{
  createBridge(): ReturnType<typeof createTauriBridge>;
  createHandshakeNonce(): string;
  monotonicNow(): number;
  validateHostHandshakeReceipt: typeof validateHostHandshakeReceipt;
}>): () => PrologueHost & RecoveryCapableHost;
```

`invoke`与unknown只存在于未发布构造boundary；返回bridge没有generic dispatch、command-name参数或public decoder。source-internal factory保留recovery intersection，但public `createTauriHost`必须将由default dependencies构造的factory result显式上转型为`PrologueHost`：dynamic Tauri invoke、Web Crypto 32-byte nonce和`performance.now()`；tests只能注入internal factory，不能改变public factory签名或API Report。

`secureProvisionKeyScope` 是closed bridge的第16个、也是唯一Host-only key provision method：

- adapter在ready时capture/freeze handshake-attested exact `{appId,ownerSubjectId}`，每个owner-bound Port先做same-owner gate；mismatch直接`RUNTIME_IDENTITY_REJECTED`且IPC=0。provision随后调用accepted `createSecureContentBoundary`：boundary负责closed own-data validation/copy并向private backend传`{owner,ownerDigest,aad,purpose,idempotencyKey}`；adapter backend只把`{owner,aad,purpose,idempotencyKey}`交给bridge，故bridge/wire不信任或传输caller/JS-derived `ownerDigest`，Rust从attested owner重新派生。`purpose`只能是`"session"`，AAD与idempotency key分别复用accepted `isValidAad` / `isValidIdentifier`，不得在adapter/bridge/Rust复制另一套grammar。
- Rust success value exact `{ref,digest}`；bridge仍把transport output视为`unknown`并做closed response validation，只有valid `ExactRef<"secure-content">`和lowercase `sha256:<64hex>`才投影为copied/deep-frozen `TauriSecureProvisionKeyScopeReceiptV1`。receipt digest绑定owner/ref/operation/idempotency fact但不是key digest，JS/IPC/log/error永无raw/wrapped key、seed、private fingerprint或token。
- input invalid=`RUNTIME_OPTIONS_INVALID`且IPC=0；pre-ready=`RUNTIME_NOT_READY`且IPC=0；missing capability/command分别按accepted `HOST_CAPABILITY_MISSING/HOST_COMMAND_MISSING`；attested-owner mismatch=`RUNTIME_IDENTITY_REJECTED`且在lookup/key generation/storage前零mutation；same key changed fingerprint=`IDEMPOTENCY_CONFLICT`；backend unavailable=`SECURE_CONTENT_UNAVAILABLE`；transport reject=`HOST_TRANSPORT_UNAVAILABLE`；malformed response=`HOST_RESPONSE_INVALID`。public error只使用accepted safe fields，不复制AAD/owner/raw cause。
- Port/bridge不接受`AbortSignal`、deadline或caller timeout，也不设hidden per-call timer；invoke Promise在transport settle前可以永久pending。enclosing Runtime lifecycle只可按自己的total budget停止等待并报告真实unfinished fact，不得settle/cancel或retry该underlying mutation。commit后response loss不得自动retry，映射safe transport failure；caller只能以exact same input/key发起新调用来replay原receipt。destroy后的provision replay返回原receipt但不复活key；恢复terminal adapter failure只能创建new `createTauriHost()` instance。
- source-level mock只可从未发布`createTauriHostFactory`注入fake bridge/nonce/monotonic source，验证exact input/output/error/timeout/replay/quarantine与zero-key-bytes；它保持`securityEvidence=none`且不能证明Keychain/CSPRNG/ACL。真实Rust plugin/ACL由`VAL-ITEM-02-024`证明，real Keychain由`VAL-ITEM-02-029`证明；accepted JS key-scope predecessor由`VAL-ITEM-02-032`回归。直接consumer是`SecureContentHostPort`及ITEM-04 encrypted Session；App/ITEM-01 package consumer只看public `createTauriHost`。

Adapter lifecycle 是闭集：

```text
created
  → handshaking(manifest command exactly once)
  → sampling_clock(exact clock command exactly once)
  → ready
  ↘ quarantined
```

`created/handshaking/sampling_clock` 阶段调用任一非 handshake Port 均为 `RUNTIME_NOT_READY` 且 IPC=0。首次handshake前生成并冻结一个nonce；相同canonical handshake input在`ready`后返回同一receipt且IPC不增加，不同input返回`IDEMPOTENCY_CONFLICT`。任一nonce/manifest/wire/clock/typed error envelope不合法即进入永久`quarantined`，该adapter instance后续所有调用均`HOST_RESPONSE_INVALID`且IPC=0；恢复只能创建新Host/Runtime instance。

### Capability → command exact mapping

实际 invoke command ID 与 manifest 中每个已知 capability 的 `commandIds` 都必须等于下表；顺序按 code-unit 升序规范化后进入 manifest digest。缺失、重复、跨 capability 复用、额外 command 或把 bootstrap handshake 放入业务 capability 均为 `HOST_MANIFEST_INVALID`。未知 optional capability 可保留为不可调用 truth；未知 required capability 为 `HOST_CAPABILITY_MISSING`，绝不 silent fallback。

| Scope / capability | Exact invoke command IDs |
|---|---|
| bootstrap（不进入 capability row） | `plugin:prologue-host\|handshake_v1` |
| `clock.monotonic@1` | `plugin:prologue-host\|clock_sample_v1` |
| `storage.atomic@1` | `plugin:prologue-host\|atomic_commit_v1`、`plugin:prologue-host\|atomic_get_v1`、`plugin:prologue-host\|atomic_list_v1` |
| `storage.journal@1` | `plugin:prologue-host\|journal_append_v1`、`plugin:prologue-host\|journal_read_v1` |
| `storage.lease@1` | `plugin:prologue-host\|lease_acquire_v1`、`plugin:prologue-host\|lease_release_v1`、`plugin:prologue-host\|lease_renew_v1` |
| `secure-content@1` | `plugin:prologue-host\|secure_authorize_use_v1`、`plugin:prologue-host\|secure_destroy_v1`、`plugin:prologue-host\|secure_provision_key_scope_v1`、`plugin:prologue-host\|secure_write_v1` |
| `storage.schema-migration@1` | `plugin:prologue-host\|schema_apply_v1`、`plugin:prologue-host\|schema_inspect_v1` |

映射到 Port 的调用链固定为：

```text
public createTauriHost()
→ adapter local input/owner/limit validation
→ exact capability + command advertisement revalidation
→ bridge encodes one command-specific payload
→ @tauri-apps/api/core invoke(exact constant, exact envelope)
→ Rust plugin exact decoder + Host implementation
→ exact success | typed-error envelope
→ bridge exact-key/output validation + stable error mapping
→ immutable Port receipt
```

### Wire schema 与 codec

每个 command 的 request 都是 `{schemaVersion: 1, payload: <command-specific exact object>}`；success 是 `{schemaVersion: 1, status: "ok", value: <command-specific exact object>}`；failure 是 `{schemaVersion: 1, status: "error", error: {code, retry, recovery, safeRef?, causeRef?, currentRevision?}}`。`currentRevision` 在 wire上仍是 JSON number `0..2147483647` integer且拒绝negative zero，并且只对 `REVISION_CONFLICT` required、对其他 code forbidden；missing/extra、wrong code-field relation、string/bigint/non-integer/越界值使整个 error envelope非法，adapter只生成无 untrusted context 的本地 `HOST_RESPONSE_INVALID`。所有对象拒绝其他 extra/missing key，所有 discriminant 使用 closed union；Host raw error、Rust enum debug text、绝对路径、AAD、plaintext 和 OS stack 永不透传。

- public `bigint` 在 wire 上编码为 canonical unsigned decimal string：`0|[1-9][0-9]*`，上限 `u64::MAX`；前导零、负数、指数、小数和 JS number 一律拒绝。
- `Uint8Array` 使用无换行 RFC 4648 standard base64；decode 后复算 canonical base64 与 byte limit。journal 单 entry 最大 1 MiB，单页最多 200 entries / 8 MiB；secret plaintext 最大 64 KiB。
- optional 字段只能缺省，不能发送 `undefined`/`null` 代替；数组按对应 Contract 的稳定顺序，manifest/capability/command set 拒绝 duplicate。
- `atomic_*`、`journal_*`、`lease_*`、`secure_*`、`schema_*` 分别一一映射同名 Port method；`secure_provision_key_scope_v1` request只含owner/AAD/`purpose="session"`/idempotency key，response只含ref/digest；bridge 不接受 `{command,args}`、`Record<string, unknown>`、raw JSON string 或任意 action switch。
- `handshake_v1` 只返回 identity proof 与 manifest。adapter 校验后调用 `clock_sample_v1`，把 Host reading 加入最终 `HostHandshakeReceipt.clockBaseline`，然后才进入 `ready`。

`ClockPort.now()` 是同步的、只读的 Host-derived projection：adapter以accepted `clockBaseline`与该instance的first finite `performance.now()`建立local origin，返回`baseline.wall/monotonic + floor(current-origin)`，fingerprint始终等于baseline。它不得读取`performance.timeOrigin`、`Date.now()`、系统时区或另一个wall clock；local monotonic regression、非有限/负elapsed、safe-integer overflow或Host fingerprint漂移均为`CLOCK_UNSAFE`。navigation/reload不会续用旧object或旧fingerprint。所有持久化mutation/lease/deadline最终仍由Rust Host以自身clock/fence复验；JS projection不能授权或延长Host capability。

### Rust workspace、Tauri ACL 与 Host implementation contract

ACT-ITEM-02-008 的 Rust source authority是`crates/Cargo.toml` workspace，exact members按code-unit为`prologue-host-contract`、`prologue-host-tauri`、`prologue-storage`，resolver=`3`、workspace package version=`1.0.0-rc.3`、edition=`2024`、rust-version=`1.96`。`crates/Cargo.lock`是唯一开发锁；三个member不得有独立workspace、git/path escape或浮动major dependency。生产package名分别为`prologue-host-contract`、`prologue-storage`、`tauri-plugin-prologue-host`，第三者`[lib].name="prologue_host_tauri"`，因此consumer依赖alias固定为：

```toml
prologue-host-tauri = { package = "tauri-plugin-prologue-host", path = "../node_modules/@prologue/sdk/native/prologue-host-tauri" }
```

`tauri-plugin-prologue-host/build.rs`只调用`tauri_plugin::Builder`为上表16个snake_case command生成permission；`permissions/default.toml`的`default` set只含对应16个`allow-*`，不含path/network/process/shell/window/global scope。plugin builder identifier恰为`prologue-host`，`init()`只注册exact handlers与一个process-owned state。Tauri v2 App默认不能调用plugin command；consumer必须在自己的capability file显式加入`prologue-host:default`。权限缺失是Tauri ACL deny，不允许adapter改走core invoke alias、App自建command或plugin扩大default scope。`secure_provision_key_scope_v1`由同一process-owned secure service验证handshake-attested owner、持有CSPRNG/key provider/SQLite ledger；payload owner不一致必须在lookup/key generation前拒绝。

Focused Rust plugin gate固定为`VAL-ITEM-02-024`：direct Cargo只运行`crates/prologue-host-tauri/tests/plugin_contract.rs`。positive oracle要求Tauri 2.11.5 test app通过`prologue_host_tauri::init()`安装后，protocol manifest、registered handler、generated permission与`default` allow set四个集合exact等于上表16 commands，并让handshake/clock/provision的typed happy path到synthetic backend可达。negative oracle覆盖absent/partial/extra/swap ACL或handler、closed wire malformed与attested-owner mismatch，并证明deny发生在key generation/storage前。recovery oracle要求denied call零mutation、同一installed test app随后correctly-bound valid request成功且command/permission set不变。该gate不声称real WebView/navigation或Keychain；`VAL-ITEM-02-032`只回归accepted JS key-scope source，不能替代它。

Rust内部调用链固定为：

```text
Tauri generated ACL (prologue-host:default)
→ exact #[tauri::command] handler
→ protocol-v1 closed decoder
→ HostState identity/clock/storage/key-provider service
→ one SQLite BEGIN IMMEDIATE transaction when mutating
→ closed success | stable typed-error envelope
→ redacted Rust cause evidence retained outside JS receipt
```

command handler只做decode、调用typed service、encode；不得持有第二套CAS/lease/migration/secure state。所有blocking SQLite/Keychain operation使用Tauri blocking task boundary，panic/join failure映射safe `STORAGE_UNAVAILABLE`或`SECURE_CONTENT_UNAVAILABLE`，不占用async runtime线程，也不把raw cause跨IPC。

### macOS identity、SQLite 与 SecureContent reference mechanism

P0 macOS implementation固定以下mechanism；换crate或内部函数布局可以，但改变observable/security语义必须contract review：

1. **Host/owner identity**：plugin process启动以OS CSPRNG mint `hostInstanceId`。macOS login Keychain的fixed service/account分别保存owner subject、attestation HMAC key与secure KEK；service prefix=`com.prologue.host.v1`，account分别=`owner-subject`、`attestation-key`、`secure-kek`。缺项只允许原子create-once，读取/创建竞争后重新读取winner；value malformed、duplicate/collision或Keychain unavailable均fail closed。`ownerSubjectId`是Keychain内32-byte random的opaque `owner:` base64url ref，不是username/home/path/device name。每个new handshake nonce由Host mint新`runtimeInstanceId`，`proofRef`是Keychain-held HMAC-SHA256对exact negotiation preimage的opaque `proof:` ref；JS只验证shape/binding，永不接收key。
2. **Database owner/path**：Tauri Host从`AppHandle.path().app_data_dir()`内部解析并realpath验证单一`prologue/host-v1.sqlite3`；path永不进Port/error/evidence。SQLite打开固定`foreign_keys=ON`、`journal_mode=WAL`、`synchronous=FULL`、bounded busy timeout；初始化schema与每次mutation都由一个connection owner执行。所有identifier/value走prepared parameter；业务kind/id绝不拼SQL identifier或filesystem path。
3. **Tables and transactions**：closed schema至少分别拥有`atomic_records`、`atomic_idempotency`、`journal_entries`、`journal_streams`、`leases`（含historical max fence）、`schema_state`、`schema_steps`、`secure_content`、`secure_idempotency`、`secure_use_tokens`。owner namespace digest进入每个primary/unique key；CAS+idempotency、journal entry+next offset、lease current+historical fence、migration step transition、secure key deletion+tombstone各自在一个`BEGIN IMMEDIATE`/commit owner内。constraint/busy/corruption必须按本Contract稳定映射，禁止last-writer-wins或exception猜commit。
4. **SecureContent encryption**：每条content使用OS CSPRNG 32-byte DEK；plaintext以AES-256-GCM、fresh 96-bit nonce加密，DEK以Keychain KEK和独立fresh nonce包装。content AAD bytes exact为`UTF8("prologue-secure-content-aad-v1\0" + canonical {ownerDigest,refKind,refId,refRevision,aad})`；wrapped-key AAD另绑定owner/ref/cipher format。SQLite只保存ciphertext/nonces/wrapped DEK/AAD digest与state，永不保存plaintext、KEK或unwrapped DEK。write idempotency fingerprint使用Keychain-held key做HMAC并只在Host比较；不返回plaintext digest。
5. **Authorize/destroy**：authorize验证owner/ref/AAD integrity后签发Host-state内opaque、60秒、single-use token；token只可由 `consume_use_token`（CTR-ITEM-02-016）以exact purpose+requestDigest原子consume，JS永不取得plaintext或consume入口。destroy在一个transaction先删除wrapped DEK并写durable destroyed receipt/tombstone，commit后才best-effort删除ciphertext；因此cleanup pending仍不可解密。所有plaintext、DEK、KEK copy与transport buffer在success/error/cancel/panic guard中zeroize；无法证明key deletion为`PURGE_UNCERTAIN`，不得重建或自动重放。


### Multi-process lease conformance contract（P1）

CTR-ITEM-02-008只定义conformance evidence，不增加SDK public export、Tauri command或production test seam。Rust integration test可从同workspace消费ACT-008 `prologue-storage`的typed internal-crate API，但`prologue-host-tauri`对consumer的library export仍只有`init()`；测试不得通过`pub test_support`、env-selected DB path、raw SQLite connection或generic command改变production surface。

真实process定义为两个由parent test以`std::process::Command(current_exe)`创建、PID不同、各自拥有独立address space/connection/service object的child。thread、tokio task、两个Tauri MockRuntime/WebView、两个MemoryHost/FaultHost/object或同process的两个SQLite connection都不满足R-09。parent只拥有schedule/barrier/child lifecycle与receipt聚合，不得打开数据库；两个child必须从同一bootstrap frame获得同一canonical OS-temp SQLite path并分别通过accepted typed seam访问它。path、PID和child nonce只在test process内用于断言，任何stdout/evidence/fixture只保留`processCount=2`、`databaseKind="os-temp-sqlite"`、`threadSubstitution=false`与`distinctProcessProofDigest`。

child control protocol exact为NDJSON schema 1：bootstrap后command是closed `{schemaVersion:1,commandId,caseId,operation,input}`，response是closed `{schemaVersion:1,commandId,caseId,status,code,fence,revision,stateDigest}`。`commandId`在单child严格递增且request/response exact匹配；unknown/extra/missing/duplicate/out-of-order frame、noncanonical bigint/digest、child EOF/crash/timeout或stderr raw cause均使validation fail。允许的operation exact为`lease.acquire|lease.renew|atomic.commit|shutdown`；`shutdown`只清理child，不写store。parent的最初race必须先收到两个ready，再发送同一barrier release；不得用sleep、OS scheduler先后、wall timeout或固定client ID选winner。实际acquire success者映射`initial-holder`，`LEASE_HELD`者映射`initial-contender`，后续case只用role，因此任一client获胜均得到同一canonical verdict。

`FX-ITEM-02-009`顶层exact为`schemaVersion/processProtocol/processCount/clients/cases`：`processProtocol="parent-ndjson-v1"`、`processCount=2`、clients exact code-unit排序`client-a`,`client-b`。cases exact 10行、按`caseId`排序，每行exact keys为`caseId,actor,operation,barrier,clock,expectedCode,expectedFence,expectedMutation`；actor只为`both|initial-holder|initial-contender|client-a|client-b`，operation只为上述lease/atomic动作，barrier是safe exact ref或null，clock exact closed `{wallTimeMs,monotonicMs,clockFingerprint}`。schedule唯一语义为：

1. simultaneous acquire：一项success、一项`LEASE_HELD`，唯一current holder、fence=1；winner不预设；
2. current-holder renew：success、fence仍1、expiry延长；
3. pre-expiry contender acquire：`LEASE_HELD`、state不变；
4. exact-expiry contender takeover：success、current holder切换、fence必须为2而非复用1；
5. initial-holder late renew：`LEASE_LOST`、state不变；
6. initial-holder以fence1执行atomic commit：`LEASE_LOST`且target revision/value不变；
7. current holder以fence2执行同target commit：success且revision exact +1；
8. isolated clock lease baseline：client-a success取得fence1；
9. client-b以不同clockFingerprint尝试takeover：`CLOCK_UNSAFE`且holder/fence不变；
10. client-a以monotonic regression renew：`CLOCK_UNSAFE`且holder/fence不变。

每个lease/atomic mutation都必须由SQLite `BEGIN IMMEDIATE` owner在同一transaction重检current holder/fence/ClockReading；child不可在读后由caller判定授权，也不可用last-writer-wins、exception guessing、cached fence或retry升级权限。late mutation失败的authoritative proof同时包含stable code、unchanged revision与post-case stateDigest；clock unsafe的proof同时包含stable code与unchanged holder/fence digest。未知process结果不得自动重启child后重放mutation；本test在child crash/EOF时整体验证失败，不把它升级为process recovery claim。


## 合同表

Authorized-root additive projection：accepted WO-ITEM-02-008-A是docs-only delegation，产品allowlist empty。CTR-ITEM-02-002的existing16 command / 6 capability与`prologue-host:default` exact16逐项不变；`permissions/default.toml`是该exact16的唯一ACL事实源，且已被`plugin_contract.rs` `include_str!`，因此进入ITEM-02 shared Host/plugin contract16而不是union外第二源。WO-ITEM-13-001以一次性exact union22 owner（shared16+semantic6）新增`authorized-root@1`与四个typed commands，并以独立`prologue-host:authorized-root` permission exact4显式授权；随后WO-ITEM-13-002消费008-A冻结的exact 3-file串行委托（`lib.rs`仅一行private `mod root_guard;`、`root_guard.rs`、`item_13_root_guard.rs`）。两份WO现均`done/accepted`，20/7 topology、default16/root4、真实Gate4与private root guard已验收；未新建第三topology WO，也未改变shared owner或扩大commands/ACL/HostState/handlers/Cargo/`authorized_root.rs`/`plugin_contract.rs`边界。

PolicyReceipt additive projection：accepted WO-ITEM-02-008-B也是docs-only delegation，产品allowlist empty。它登记optional `policy-receipt@1`与`policy_receipt_inspect_v1/issue_v1/revoke_v1`三个exact typed commands、bridge methods `policyReceiptInspect/Issue/Revoke`及独立`prologue-host:policy-receipt` permission exact3；default16与authorized-root root4保持逐项不变、三组pairwise disjoint。WO-ITEM-13-001/002均`done/accepted`并完成20/7 root-guard回归后，WO-ITEM-12-008已消费一次性exact union20（ITEM-02 shared12+ITEM-12 semantic8）、实现CTR-ITEM-12-003并`done/accepted`，accepted topology现为23/8；shared长期owner未转移。Malformed PolicyReceipt typed envelope沿用ACT-ITEM-02-008 whole-adapter terminal quarantine：current call=`HOST_RESPONSE_INVALID`、该adapter后续全部Port IPC=0，不建立per-Port lifecycle owner。ITEM-02只拥有capability/command/ACL/bridge/closed wire truth，不解释Policy decision、TTL或receipt state；delegation未登记sandbox、Effect/fence/touch、generic invoke或public export。

Permission snapshot relation additive projection：accepted WO-ITEM-02-008-C是docs-only delegation，产品allowlist empty。它为CTR-ITEM-12-011 publication dependency登记optional `permission-snapshot-relation@1`、exact `permission_rule_set_reference_inspect_v1` / `permission_rule_set_tombstone_v1` / `permission_snapshot_get_v1` / `permission_snapshot_publish_v1`四命令，对应exact bridge methods `permissionRuleSetReferenceInspect` / `permissionRuleSetTombstone` / `permissionSnapshotGet` / `permissionSnapshotPublish`，并登记独立`prologue-host:permission-snapshot-relation` permission exact4。WO-ITEM-12-009-A现已消费该delegation并`done/accepted`，accepted topology为27 commands / 9 capabilities；default16/root4/receipt3/relation4 pairwise disjoint。四个command-specific request/response是WO-008-C §4.1.1 exact own-data DTO；invalid/duplicate=`RUNTIME_OPTIONS_INVALID`，typed get marker miss与initial missing/tombstoned target=`NOT_FOUND`，target race=`REVISION_CONFLICT(currentRevision)`，unmarked collision/malformed durable bytes/new-protocol receipt half state=`STORAGE_CORRUPT`，same-key drift=`IDEMPOTENCY_CONFLICT`，SQLite unavailable=`STORAGE_UNAVAILABLE`。Rust只decode stored-record frame、snapshot fixed-key JSON与definition fixed-key bytes并按WO-ITEM-12-004-A direct hash，不复制rule canonicalizer。

ITEM-02拥有SQLite connection、`permission_snapshot_publications` marker、single edge table+target index、monotonic guard head、typed `BEGIN IMMEDIATE` physical seam、atomic retained operation receipt、Host command/ACL/bridge与literal reserved-kind fence；ITEM-12唯一拥有dependency graph含义、candidate/edge writer、live Admin target projection与future release/GC。Snapshot row+全体edges+marker+guard updates+specialized/atomic receipts必须一次commit，operation replay在Clock/fence/current target/guard前并交叉验证两类receipt与durable relation；没有externally committed staging。Typed `permission_snapshot_get_v1`必须核对marker+row+edge set，且是future `PermissionSnapshotStorePort.get`唯一production路径。Public Rust `atomic::commit/list`在ordinary validation/DB前对reserved `permission-snapshot`返回existing `RUNTIME_OPTIONS_INVALID`，handler只能defense in depth；generic get可观察legacy/raw row但没有publication authority，unmarked row不能adopt。

Accepted WO-ITEM-12-009-A已把CTR-ITEM-12-006 Admin factory closed input改为required `{owner,store,clock,referenceTruth}`，删除default/no-active fallback；production显式注入internal Tauri relation factory，14/8 Memory test只注入count-zero scripted adapter且不声明Host durability。Permission-rule-set registration/stored-record codec继续exact `1/1`，outer/nested bytes/schema、旧v1 live/tombstone与prepared/committed ledger保持可读可重放。Exact legacy prepared只在`guardRevision/count=0/0`、accepted legacy no-active digest、current edges0/head absent时等价empty并返回原prepared guard；edge/head/digest drift=`guard_changed`。Matching old atomic receipt只可收口该same command，committed old ledger仍ledger-first replay；这不是generic migration/adopt。`PrologueHost`/public `createTauriHost`不加field，governance/API-report的`@prologue/sdk/host/tauri`仍`unavailable`。WO-ITEM-12-009-A已按CTR-006/011完成shared18+physical5+semantic8 exact union31，其中四generated command TOML+reference纳入same diff，PolicyReceipt regression只改two 23→27 length literals且default16不变；Release/GC、context-current、aggregate/source resolver/revalidate仍不在本projection。

File-read additive projection：accepted WO-ITEM-02-008-D是docs-only delegation；后继 WO-ITEM-13-003 已 `done/accepted`，accepted topology 现为 31 commands / 10 capabilities，含 optional `file-read@1` 与 `file_list_v1` / `file_find_v1` / `file_grep_v1` / `file_read_text_v1`。`PrologueHost` 不加 file field。

Host sandbox additive projection：WO-ITEM-02-016是docs-only delegation，产品allowlist empty。它登记optional `host-sandbox@1`与`host_sandbox_capabilities_v1` / `host_sandbox_apply_v1` / `host_sandbox_assert_v1` / `host_sandbox_revoke_v1`四个exact typed commands、bridge methods `hostSandboxCapabilities` / `hostSandboxApply` / `hostSandboxAssert` / `hostSandboxRevoke`及独立`prologue-host:host-sandbox` permission exact4；default16/root4/receipt3/relation4/file-read4保持逐项不变、六组pairwise disjoint。accepted topology 仍为 31/10，直至 WO-ITEM-12-005 产品 accepted 后才得写 35/11。composition = internal `createTauriHostSandboxPort`，不加 `PrologueHost` field。ITEM-02只拥有capability/command/ACL/bridge/closed envelope；lease TTL/epoch、Policy/Effect/fence binding、OS adapter 归 ITEM-12。本页关闭 `BLOCK-12-005-03` 登记半边，不把 12-005 标 ready，不实现 lease。

Host execute-program additive projection：WO-ITEM-02-031是docs-only delegation，产品allowlist empty。它登记optional `execute-program@1`与`execute_program_v1` / `cancel_program_v1`两个exact typed commands、bridge methods `executeProgram` / `cancelProgram`及独立`prologue-host:execute-program` permission exact2；default16/root4/receipt3/relation4/file-read4/file-write2/host-sandbox4/model.network4/dispatch-fence3/authorization-grant3保持逐项不变、十一组pairwise disjoint。accepted topology 仍为 47/15，直至 WO-ITEM-13-006 leftover Host 产品 accepted 后才得写 49/16。composition = internal `createTauriCommandPort`，不加 `PrologueHost` field，不是 `FilePort` / `ScriptPort`。ITEM-02只拥有capability/command/ACL/bridge/closed envelope；execute/cancel 语义、same-command assert+spawn、secret injection、tree-kill 归 ITEM-13。一次产品实现委托 WO-ITEM-13-006 父页 leftover Host。本页关闭 13-006 leftover Host 的 ITEM-02 登记半边，不把 13-006 / 12-005 / 03-010 / 03-012 标 ready，不实现 spawn。

Host item04-session additive projection：WO-ITEM-02-032是docs-only delegation，产品allowlist empty。它登记optional `item04-session@1`与`item04_session_get_v1` / `item04_session_commit_v1`两个exact typed commands、bridge methods `item04SessionGet` / `item04SessionCommit`及独立`prologue-host:item04-session` permission exact2；default16/root4/receipt3/relation4/file-read4/file-write2/host-sandbox4/model.network4/dispatch-fence3/authorization-grant3/execute-program2保持逐项不变、十二组pairwise disjoint。accepted topology 仍为 49/16，直至 WO-ITEM-04-011 leftover Host 产品 accepted 后才得写 51/17。composition = internal `createTauriItem04SessionPort`，不加 `PrologueHost` field，不是 AtomicStore / SessionP0ApiV1 / leftover-pin attach。ITEM-02只拥有capability/command/ACL/bridge/closed envelope；get/commit 语义、schema gate、codec 归 ITEM-04。一次产品实现委托 WO-ITEM-04-011 父页 leftover Host。本页关闭 `BLOCK-04-011-11` 的 ITEM-02 登记半边，不把 04-011 / 03-019 / 05-012 标 ready，不实现 Session 表。

Host file-write additive projection：WO-ITEM-02-027是docs-only delegation，产品allowlist empty。它登记optional `file-write@1`与`file_prepare_patch_v1` / `file_commit_patch_v1`两个exact typed commands、bridge methods `filePreparePatch` / `fileCommitPatch`及独立`prologue-host:file-write` permission exact2；default16/root4/receipt3/relation4/file-read4/host-sandbox4/model.network4/dispatch-fence3保持逐项不变、九组pairwise disjoint。accepted topology 仍为 42/13，直至 WO-ITEM-13-004 产品 accepted 后才得写 44/14。composition = internal `createTauriFileWritePort`，不加 `PrologueHost` field，不是完整 `FilePort`，不混入 `FileReadPort`。ITEM-02只拥有capability/command/ACL/bridge/closed envelope；prepare/commit 语义、same-command assert+touch、checkpoint/secret-scan 消费归 ITEM-13。本页关闭 `BLOCK-13-004-07` 登记半边，不把 13-004 / 12-005 / 03-012 标 ready，不实现 touch。

Host authorization-grant additive projection：WO-ITEM-02-029是docs-only delegation，产品allowlist empty。它登记optional `authorization-grant@1`与`authorization_grant_issue_v1` / `authorization_grant_inspect_v1` / `authorization_grant_revoke_v1`三个exact typed commands、bridge methods `authorizationGrantIssue` / `authorizationGrantInspect` / `authorizationGrantRevoke`及独立`prologue-host:authorization-grant` permission exact3；default16/root4/receipt3/relation4/file-read4/file-write2/host-sandbox4/model-network4/dispatch-fence3保持逐项不变、十组pairwise disjoint。candidate Port 三方法是已验收 PolicyReceipt/DispatchFence issue/inspect/revoke triad，不是 CTR-ITEM-10-003 行字段。crate-internal `lookup_authorization_grant` 不是 JS command；nonce consume 不是 JS command。reserved kind `authorization-grant` 对 generic atomic commit/list fail closed；专用 SQLite 表跨重启仍在，禁止 process-private HashMap / 003-A-E 空表 / 10-004 pair persist 冒充 nonce 权威。本页不冻 Grant 行列，不发明 `ExactRef<"response-channel">`。accepted topology 仍为 44/14，直至 WO-ITEM-10-003 产品 accepted 后才得写 47/15。composition = internal `createTauriAuthorizationGrantPort`，不加 `PrologueHost` field。ITEM-02只拥有capability/command/ACL/bridge/closed envelope/reserved-kind 表许可/lookup 缝；Grant 行字段、mint 语义与 consume 时机归 ITEM-10。一次产品实现委托 WO-ITEM-10-003 父页。本页关闭 `BLOCK-10-003-02` 的 ITEM-02 登记半边，不把 10-003 / 12-005 / 03-012 / 13-004 标 ready。

Host model-network additive projection：WO-ITEM-02-018是docs-only delegation，产品allowlist empty。它登记optional `model.network@1`与`model_network_prepare_v1` / `model_network_execute_v1` / `model_network_inspect_v1` / `model_network_cancel_v1`四个exact typed commands、bridge methods `modelNetworkPrepare` / `modelNetworkExecute` / `modelNetworkInspect` / `modelNetworkCancel`及独立`prologue-host:model-network` permission exact4；default16/root4/receipt3/relation4/file-read4/host-sandbox4保持逐项不变、七组pairwise disjoint。accepted topology 仍为 31/10，直至 WO-ITEM-03-012 产品 accepted 后才得写 35/11。composition = internal `createTauriModelNetworkHostPort`，不加 `PrologueHost` field。ITEM-02只拥有capability/command/ACL/bridge/closed envelope；route profile、prepare/execute 语义与 native ledger 归 ITEM-03。本页关闭 `BLOCK-03-012-03` 登记半边，不把 03-012 标 ready，不实现发网。

Host model-network HTTP/TLS crate additive projection：WO-ITEM-02-022是docs-only delegation，产品allowlist empty。它冻结 workspace/plugin 直接依赖 `http = "1.5.0"` 与 `rustls = { version = "0.23.43", default-features = false, features = ["std"] }`，并把 `crates/Cargo.toml` / `crates/Cargo.lock` / `crates/prologue-host-tauri/Cargo.toml` 一次写入委托给 WO-ITEM-03-012-T。不得登记 `reqwest`/`hyper`/`hickory`/`tokio`。012-S §4.3 十七路径领取权不变。本页关闭 `BLOCK-03-012-04` crate 登记半边，不把 03-012 标 ready，不实现 live send。

Host model-network execute Channel additive projection：WO-ITEM-02-030是docs-only delegation，产品allowlist empty。它登记 command-specific open/channel：**无第五 command**。运输 primitive 是已 pin 的 Tauri 2.11 `Channel`（crate `tauri = "=2.11.5"`，JS `@tauri-apps/api` `2.11.1`），挂在已冻 `plugin:prologue-host|model_network_execute_v1` 的 invoke sibling 键 `frames` 上。execute 开 channel 后 invoke own keys 恰好 `schemaVersion` / `payload` / `frames`；`frames` wire 是 `` `__CHANNEL__:<callbackId>` ``，禁止写入 `payload` 或任何 digest。prepare/inspect/cancel 仍恰好 `{schemaVersion,payload}`。Channel 用户消息外层仍是 schema-1 `{status:"ok", value}`，`value` 归 CTR-ITEM-03-012。关闭 = Host drop Channel（Tauri `{end:true}`，不进 `onmessage`）。cancel 仍走 `model_network_cancel_v1`；AbortSignal 不进 wire。无新 ACL（仍 `allow-model-network-execute-v1`）。禁止 `listen`/`emit`/`addPluginListener` 与任何 plugin event 名。禁止把 Tauri 内建 `plugin:__TAURI_CHANNEL__|fetch` 登记进 prologue-host command/ACL。backpressure = Host 将 HTTP read 与下一次 `Channel.send` 串行且未送出帧至多 1；不发明 ACK command / 第二 Channel。execute success 禁止含 body bytes / frames 数组。accepted topology 仍为 44/14。composition 仍是 `createTauriModelNetworkHostPort`，不加 `PrologueHost` field。一次产品实现委托 WO-ITEM-03-012 父页。本页关闭 `BLOCK-03-012-09` 的 ITEM-02 开 channel 登记半边，不把 03-012 / 12-005 / 10-003 / 13-004 标 ready，不实现 live send。

SecureContent token consume additive projection：WO-ITEM-02-023 冻结 `prologue-storage` `consume_use_token` / `consume_use_token_in`（CTR-ITEM-02-016）。权威是已有 `secure_use_tokens.consumed` 列，不是 Host-private 表。无 JS method、无新 Tauri command、42/13 不变。重复/过期/错 purpose/错 digest/不存在同形 `KEY_NOT_FOUND`。本页关闭 012 leftover 的 consume 产品半边，不解 08 ledger，不把 03-012 标 ready。

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumer | Version |
|---|---|---|---|---|---|
| CTR-ITEM-02-001 | `createRuntime` / identity / internal identity seam | public input只含closed AppIdentity、Host、current-registry composition plan、owner-authored adapters与startup total deadline/signal；capability arrays/registry无第二输入；current snapshot preflight→唯一`[1.0,1.0]` request→handshake→identity→truth→migration lease→ordered attach→continuous ready clock；每链scheduler一次，already/later abort均cancel；成功只返回frozen ready Runtime+truth；public input无owner/principal/subject/instance/proof override | `RUNTIME_OPTIONS_INVALID`、`RUNTIME_IDENTITY_REJECTED`、`RUNTIME_CANCELLED`、`RUNTIME_STARTUP_TIMEOUT`、`STORAGE_OPEN_FAILED`、`RUNTIME_FAILED`、`RUNTIME_CAPABILITY_UNAVAILABLE` 及 exact Host/migration code | synthetic verified lifecycle + MemoryHost；App composition、ITEM-27/30 | SDK SemVer；public type owner/input/startup order/budget、attestation/registry authority、namespace或migration preimage bytes变化均breaking |
| CTR-ITEM-02-002 | `createTauriHost` / `Host.handshake` / closed IPC+ACL bridge | 唯一public source `packages/sdk/src/host/tauri.ts`只做同identity named re-export，package `./host/tauri`只发布无参数`createTauriHost`；current Runtime request builder唯一冻结client range`[1.0,1.0]`并复制app/plan required/optional requests；每adapter内部生成32-byte nonce，按canonical bytes、exact 16-method bridge/command map与`prologue-host:default`最小ACL返回Host-attested identity+manifest+Host clock baseline；same adapter/input幂等，新adapter nonce/runtime identity不同；baseline使用唯一clock validator；真实Keychain/HMAC与quarantine归ACT-008 | `HOST_PROTOCOL_INCOMPATIBLE`、`HOST_MANIFEST_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`RUNTIME_IDENTITY_REJECTED`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`RUNTIME_NOT_READY`、`IDEMPOTENCY_CONFLICT` | VAL-008 typed adapter、VAL-024 Rust plugin/ACL、VAL-029 real macOS Keychain；Runtime、MemoryHost、App composition与Tauri thin consumer只从public subpath导入 | protocol major/current range；manifest/wire schema 1；request builder、nonce/proof/canonical digest、bridge/command/permission map、trust boundary或public export变化为contract review |
| CTR-ITEM-02-003 | `AtomicStorePort` / internal permission-snapshot physical relation seam | owner-bound typed key/query、`CanonicalStoreData` codec、`expectedRevision`、canonical bytes、full-retained idempotency key与optional exact lease key/fence；返回 immutable envelope/constant-digest raw page/single-use cursor/nullable-digest commit receipt。Source-internal recovery companion以owner/kind/id/expectedRevision/codec/valueDigest/optional lease/key/caller fingerprint完整preimage查询同ledger/record，先独立验证caller digest，再按current Rust server frame重算retained fingerprint，返回`absent(current absent|live|tombstone)|committed(receipt)|conflict`；existing row零迁移且全程不读Clock/lease。Literal `permission-snapshot`由relation private transaction唯一写：public Rust generic atomic commit/list/companion在ordinary validation/DB前拒绝，generic get无marker authority；typed relation get核对marker+row+edge set；specialized/atomic receipt cross-check，exact legacy prepared only same-command completion | `RUNTIME_OPTIONS_INVALID`、`NOT_FOUND`、`REVISION_CONFLICT(currentRevision)`、`CURSOR_INVALID`、`IDEMPOTENCY_CONFLICT`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE` | deterministic CAS JS kernel + source-internal Memory/Tauri recovery parity；all repositories、ITEM-27；ITEM-12 relation只消费008-C union31；14/8 scripted count-zero adapter不证明Rust durability | envelope schema 1；capabilities `storage.atomic@1`及optional `permission-snapshot-relation@1`；companion不进package/API；value domain/bounds、reserved-kind fence、marker/edge/guard/receipt transaction、legacy prepared digest、fingerprint frame、retention/revision/lease/cursor语义变化均需 contract review |
| CTR-ITEM-02-004 | physical `JournalStorePort` / `LeaseStorePort` | exact physical offset或lease fence；identity-bearing append另带optional retained `{idempotencyKey,inputFingerprint}`，entry+identity row同linearization point；`inspectAppend`按owner+stream+identity返回`absent/committed/conflict`，committed含原append receipt | `SEQUENCE_CONFLICT`、`IDEMPOTENCY_CONFLICT`、`LEASE_HELD`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE` | deterministic JS + SQLite/Tauri parity；ITEM-04/10/23 | capabilities `storage.journal@1`,`storage.lease@1`；retained append identity schema 1；command set仍exact16 |
| CTR-ITEM-02-005 | `SecureContentHostPort` | caller-secret ingress/write；Host-attested same-owner gate先于IPC，Host-only `provisionKeyScope({owner,aad,purpose:"session",idempotencyKey})->{ref,digest}`返回frozen exact secure-content ref与receipt digest；provision AAD与write共用single validators；该Port无`AbortSignal`、deadline或hidden timeout，pending invoke保持pending；response loss只允许caller显式same-input replay；authorize-use、destroy共享durable owner/idempotency/ref/token/destroy truth。Source-internal destroy companion只读同destroy ledger+tombstone+wrapped-key authority，返回`not_committed|committed|conflict|unknown`，不authorize/mint token/read Clock；永无 plaintext/key read output | `RUNTIME_OPTIONS_INVALID`、`RUNTIME_NOT_READY`、`RUNTIME_IDENTITY_REJECTED`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`SECURE_CONTENT_UNAVAILABLE`、`AAD_MISMATCH`、`KEY_NOT_FOUND`、`PURGE_UNCERTAIN`、`IDEMPOTENCY_CONFLICT` | VAL-032 JS fake boundary只证明key-scope predecessor；VAL-008 typed bridge、VAL-024 Rust plugin/ACL、VAL-029 real Keychain与source-internal recovery parity分别证明其边界；Credential/Resource/ITEM-27、ITEM-04 Session为消费者 | capability `secure-content@1`；Host protocol仍1.0；companion不进package/API；validator/preimage/command/owner、receipt、timeout/replay或key/destroy boundary变化需contract review；cipher format 独立版本 |
| CTR-ITEM-02-006 | `runtime.shutdown` | closed total deadline `[1,300000]`；单gate先拒新请求，start clock后对drain→sequential reverse detach→final clock只race一次；按exact cut矩阵返回schema-1 frozen discriminated stopped/failed receipt、真实sorted unfinished refs/incomplete adapters、storage fact与最后连续Host clock；同deadline共享同Promise/receipt | `SHUTDOWN_TIMEOUT`、`SHUTDOWN_INCOMPLETE`、`RUNTIME_NOT_READY`、`IDEMPOTENCY_CONFLICT` | controllable lifecycle Host + never-settle/late-settle matrix；App/process | receipt schema 1；gate/order/total-budget/cut/error-priority/partial-fact/fallback/replay语义变化 breaking |
| CTR-ITEM-02-007 | schema compatibility / migration | namespace、current/target integer version、ordered exact step IDs、stable idempotency identity、current lease fence；current production catalog exact只有internal `runtime-schema.compat-epoch:0-1 (0→1)`，只发布compatibility epoch/verified receipt，不拥有物理DDL；返回每步 receipt 和 final version；同一path可由Host验证的更高fence接管，旧fence拒绝。Source-internal companion从同idempotency/state/ordered-step relation返回`absent(state)|committed(receipt)|conflict`，不读Clock/lease且不apply/resume | `SCHEMA_NEWER_THAN_RUNTIME`、`SCHEMA_PATH_UNAVAILABLE`、`MIGRATION_LEASE_LOST`、`MIGRATION_STEP_FAILED`、`STORAGE_CORRUPT`、`IDEMPOTENCY_CONFLICT` | scripted migration Host + source-internal Memory/Tauri recovery parity；startup/ITEM-30 | migration protocol 1；companion不进package/API；steps/idempotency path immutable；target `2+`无current path；fence是可替换授权epoch |
| CTR-ITEM-02-008 | 多窗口/多进程 lease conformance（P1） | parent编排两个`current_exe` child process；两者独立连接同一OS-temp SQLite并通过typed storage seam执行winner-relative exact 10-case acquire/renew/takeover/late fenced atomic/clock-unsafe schedule；返回bounded redacted process proof与case receipts | `LEASE_HELD`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_UNAVAILABLE` | real two-process deterministic harness + fixture/TS/independent static-model 验收测试；Headless/worker/mutation owner | `storage.lease@1` conformance；P1；只有real child-process Cargo evidence可关闭R-09，primitive/mock/fixture availability不能 |
| CTR-ITEM-02-009 | `ClockPort` / deterministic time | public type只由Host contract声明；ACT-002-C先拥有closed reading validation/same-epoch continuity并供handshake/lifecycle只读消费；ACT-012只additive交付`projectClockReading`与source-only VirtualClock，并按outer→baseline→elapsed/options/control解释复合非法输入与逐字段`-0`。Tauri从accepted baseline与同adapter monotonic elapsed投影；receipt始终保留最后连续accepted reading，无system fallback。`FX-ITEM-02-010` 17-row literals是唯一 schedule oracle | `CLOCK_UNSAFE`、`HOST_CAPABILITY_MISSING`、`HOST_RESPONSE_INVALID`、`RUNTIME_NOT_READY`、`RUNTIME_OPTIONS_INVALID` | VAL-007 relative-source Vitest + VAL-031 `init_for_test` Rust command；VirtualClock/MemoryHost/fake bridge只证明deterministic parity。`@prologue/sdk/testing` 发布归ITEM-01 | capability `clock.monotonic@1`；reading/wire/fixture schema 1；source owner、public type、continuity/projection、epoch/restart、testing package activation或error解释变化均breaking |
| CTR-ITEM-02-013 | source-internal `ResourceReferenceTxnPort` | 一次 owner-bound 调用 = 一次 crate-private `BEGIN IMMEDIATE`：put published-head、fence（重读 head + 打开 in-use + CAS `operation` Atomic 行）、close uses、purge-prepare（open-use=0 才关 refgate）、inspect `"none"|"in-use"`。不扩 `AtomicStorePort`。三 reserved kind 对 generic commit/list fail closed。不进 `PrologueHost` / package | `RUNTIME_OPTIONS_INVALID`、`RESOURCE_NOT_FOUND`、`RESOURCE_EXPIRED`、`RESOURCE_IN_USE`、`REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`、`CLOCK_UNSAFE`、`STORAGE_UNAVAILABLE`、`RECONCILIATION_REQUIRED` | JS Memory 只证形状；Rust SQLite failpoint 证 rollback/one-winner；004-B/008 消费 Port | kinds/index schema 1；WO-ITEM-02-013；把 Atomic 改成 multi-record 或把 SQL 暴露给 JS 为 breaking/security |
| CTR-ITEM-02-014 | source-internal `ResourceContentAuthorityPort` | put/destroy/inspect published + orphan content authority；cleanup ciphertext after `keyDestroyed:true`。方法集与 ITEM-04 `ResultResourcePurgeEffectsPort` 逐字同形（另加测试 `put*`）。SecureContent 调用恒 0。不进 `PrologueHost` / package | `RUNTIME_OPTIONS_INVALID`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`PURGE_UNCERTAIN`、`STORAGE_UNAVAILABLE`、`RECONCILIATION_REQUIRED` | JS Memory 只证形状；Rust SQLite failpoint 证 wipe-before-commit rollback；008 消费 Port | authority schema 1；WO-ITEM-02-014；把 SecureContent 当 ResultResource substrate 或把 key 暴露给 JS 为 breaking/security |
| CTR-ITEM-02-015 | kernel `canonicalSafeIntegerDecimalBytes`（017） | unknown → UTF-8 decimal bytes 或 `undefined`；`0..9007199254740991` | 无 code；非法 `undefined` | focused `FX-ITEM-02-017`；后继 05-007-D / 008 / 009 / 010 | `1`；改范围/前导零/符号或把 02-011 标 ready 为 breaking |
| CTR-ITEM-02-016 | Host-internal `consume_use_token`（023） | `{token_ref,owner_digest,purpose,request_digest,now_monotonic_ms}` → `{ref_id,purpose,request_digest}`；`consumed=0→1` 在一次 `BEGIN IMMEDIATE`；JS/command=0 | `RUNTIME_OPTIONS_INVALID`、`KEY_NOT_FOUND`（重复/过期/错绑定/缺行/已毁同形）、`STORAGE_UNAVAILABLE` | focused `FX-ITEM-02-018` + SQLite reopen；后继 ITEM-02 同事务刀与 012 execute。Memory ≠ durable | `1`；加 JS consume / 新 command / 可区分失败码 / 把 03-012 标 ready 为 breaking |
| CTR-ITEM-02-017 | Host-internal `claim_dispatch`（024） | `{owner_digest,runtime_instance,attempt_id,attempt_revision,dispatch_fingerprint}` → `{status:"claimed"|"dispatching_ambiguous",...}`；本页只 INSERT `claimed`；generic atomic 拒 `model-network-dispatch`；JS/command=0 | `RUNTIME_OPTIONS_INVALID`、`IDEMPOTENCY_CONFLICT`、`STORAGE_UNAVAILABLE`、`STORAGE_CORRUPT` | focused `FX-ITEM-02-019` + reopen；后继 `012-U`。不得当 execute 已通 | `1`；加 JS command / 写 streaming / 把 03-012 标 ready 为 breaking |
| CTR-ITEM-02-018 | Host-internal `promote_dispatch_ambiguous`（025） | 已 commit 的 `claimed` + token → 同事务 consume 且 `status=dispatching_ambiguous`；replay 不再 consume | `RUNTIME_OPTIONS_INVALID`、`NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`KEY_NOT_FOUND`、`STORAGE_UNAVAILABLE`、`STORAGE_CORRUPT` | focused `FX-ITEM-02-020`；后继 `012-V`。不得当 live send 已通 | `1`；加 JS command / 写 streaming / 标 03-012 ready 为 breaking |
| CTR-ITEM-02-019 | ExactRef 单一 owner + Host type-only 拓扑（026） | `ExactRef`/`OwnerScope` 只在 `kernel/identity.ts` 声明；Host 一条 identity re-export + 五条已验收 Port type-only import | oracle `declaration-count` / `type-import` / `type-export` | focused CASE-02/03 + 005 freeze 回归 | `1`；再声明 ExactRef / 未知 specifier / 标 03-012 ready 为 breaking |
| CTR-ITEM-02-020 | Host permission-ceiling semantic digest（028） | `createHostPhysicalCapabilitySourceV1({schemaVersion:1,selectedAuthorizedRoot})` → `{current()}`；binding `{schemaVersion:1,sourceVersion:"host-physical-capability-v1",sourceRef,contentDigest}`；preimage 只绑 opaque authorized-root exact revision 与诚实 file-read proven / file-write closed / sandbox `none` / network send closed / process exec none；排除 instance/attestation/clock/path/grant/`manifestDigest` | `RUNTIME_OPTIONS_INVALID` | focused `FX-ITEM-02-021`；ITEM-12 `issue` 消费 `current()` 当 `hostPhysicalCapability`。Memory ≠ OS/send | `1`；改 tag/诚实字面、复用 `manifestDigest`、加 Host field、标 12-009 / 13-004 / 03-012 ready 为 breaking |
| CTR-ITEM-02-021 | ready Runtime `projectModule`（007 leftover） | 闭集 `{schemaVersion:1,module}`；`module` 为十五 `RuntimeModuleId` 之一；投影 `capabilityTruth.effectiveModules`：unavailable 原样 `reasonCode`，disabled 无 reason，ready leftover-pin `facadeBound:false`；extra/未知 module = `RUNTIME_OPTIONS_INVALID` 且 Host=0；`state≠ready` = `RUNTIME_NOT_READY`。不返回 domain facade，不加 `runtime.models` | `RUNTIME_OPTIONS_INVALID`、`RUNTIME_NOT_READY` | focused `FX-ITEM-02-022`；03-019 / 04-014 后继绑定 facade | `1`；加 facade 对象 / `runtime.models` 属性 / 标 03-019 ready 为 breaking |
| CTR-ITEM-02-022 | opaque `StorageTransactionHandle`（008 leftover） | `transaction::attach(store,ownerDigest)` → opaque owner-bound handle；`write`=`BEGIN IMMEDIATE`；`read`=read-snapshot；同一 write 两条 reserved kind `storage-txn-handle` probe 原子提交；failpoint AfterFirstUpsert 两条回滚；generic `atomic::commit`/`list` 拒该 kind；无私有构造；不暴露 SQL/path；JS/command=0 | `RUNTIME_OPTIONS_INVALID`、`STORAGE_UNAVAILABLE` | focused `FX-ITEM-02-023`；04-011 后继消费 handle，不得当 Session ledger 已通 | `1`；加 JS command / `commitMany` / 把 04-011 标 ready 为 breaking |
| CTR-ITEM-02-023 | Kernel ExactRef closed decoder + canonical bytes | `decodeExactRefV1(unknown, expectedKind)`、`encodeCanonicalExactRefV1(unknown, expectedKind)`与`decodeCanonicalExactRefBytesV1(unknown, expectedKind)`返回 frozen `ok/invalid` result；成功值是detached frozen `ExactRef<K>`或fresh canonical bytes；Admin adapter把object `invalid`唯一映射为既有`ADMIN_INPUT_INVALID` | Kernel seam不抛领域错误；Admin wrapper仍为`ADMIN_INPUT_INVALID`；Admin tombstone/freeze分别保持`STORAGE_CORRUPT`/既有undefined-contract映射；Host/Effect保持各自既有外部错误映射 | Kernel direct oracle + ITEM-06 exact-ref 125-case oracle + Admin tombstone/freeze + Host/Effect focused regression | `1`；改kind/id/revision grammar、NUL tag/key order/strict UTF-8/canonical identity、让Kernel抛AdminError、创建第二canonical decoder/encoder或新增public export均breaking |
| CTR-ITEM-02-024 | storage-owned ResultResource crypto Port + Host-private key authority implementation + transaction-scoped head/authority seam；后继topology registration | attested owner/stage/target/command relation → wrapped DEK envelope；bounded chunk plaintext + exact AAD → ciphertext/nonce/tag；inverse read仅在owner/relation/AEAD完整时返回zeroizing plaintext；bounded list relation → owner-bound opaque MAC。013/014 wrapper保留，新增crate-private in-transaction head/orphan insert/read/promotion。冻结`item04-result-resource@1`、explicit ACL和十条typed command，实际登记委托04-024 | 非法relation/foreign owner=`RUNTIME_OPTIONS_INVALID`；unwrap/AEAD/key不可用=`RESOURCE_UNAVAILABLE`；损坏=`RESOURCE_INTEGRITY_FAILED`；destroy/half authority沿014既有`PURGE_UNCERTAIN`/not-found同形映射；任何失败plaintext=0、write=0或transaction全回滚 | Rust authority/MAC/restart/tamper oracle + real macOS Keychain smoke + 013/014 regression；唯一生产消费者`WO-ITEM-04-024` | `1`；Port、durable AAD/MAC字段或顺序、cipher format、transaction owner、capability/command/ACL闭集变化均breaking；当前topology仍51/17，04-024目标61/18 |
| CTR-ITEM-02-025 | ordinary schema direct-IPC namespace fence | attested owner + ordinary inspect/apply payload → 仅当`namespace == owner_digest`进入既有schema read/Clock/lease/mutation | mismatch=`RUNTIME_OPTIONS_INVALID`且Clock/lease/schema effect=0 | direct Tauri oracle + Host/Storage schema回归；Runtime migration consumer | authorization correction；wire/API/schema版本不变 |
| CTR-ITEM-02-026 | crate-private published-head read relation seam | `StorageReadSession` + exact resource/Session/revision/manifest/initial-retention relation → `Ok(())`；复用013 reserved kind、HEAD codec、Atomic reader并验证row/value/digest/canonical bytes | caller grammar非法=`RUNTIME_OPTIONS_INVALID`对应`OptionsInvalid`；期待published但row absent/deleted/malformed/任一关系漂移=`RECONCILIATION_REQUIRED`；I/O=`STORAGE_UNAVAILABLE` | source unit oracle；唯一直接消费者为修订后的04-024 published relation verifier | source-internal `1`；不改变013 write codec/row/public/API；暴露raw row/HeadValue或复制SQL为breaking/security |
| CTR-ITEM-02-031 | source-internal generic atomic batch companion | hidden `ATOMIC_BATCH_STORE`提供同owner/kind/codec、1..100 non-null items的`commitBatch/inspectBatch`；单SQLite transaction复用`atomic_records + atomic_idempotency`，只写一条batch ledger；optional explicit-only且与ordinary Atomic独立的`storage.atomic-batch@1`绑定单一`atomic_batch_v1` `commit|inspect` | `RUNTIME_OPTIONS_INVALID`、`CLOCK_UNSAFE`、`IDEMPOTENCY_CONFLICT`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`、accepted lifecycle/identity/transport/capability errors；CAS返回closed `revision_conflict` | `FX-ITEM-02-024` Memory capability honesty、FaultHost committed-only after gate、Tauri Clock attestation、SQLite/reopen/concurrency；唯一当前产品消费者`WO-ITEM-27-008` | schema/capability/wire=`1`；hidden symbol、fingerprint、receipt/relation、transaction owner或ACL闭集变化为breaking/security review |
| CTR-ITEM-02-032 | OS-process `lease::acquire` epoch restart | 同 sqlite 新进程异 HostClock fingerprint；`epoch_live`=该 key 行存在且 `wallTimeMs < expiresAtMs`；非 live 则覆盖 owner-global `mutation_clocks` 并 `fence=max+1` | live 异 fingerprint=`CLOCK_UNSAFE` 零写；同 fingerprint 回退=`CLOCK_UNSAFE`；live 同 fingerprint 他 holder=`LEASE_HELD` | `storage_conformance` `lease_epoch_restart_*` file DB；01-109 同库两 OS 进程。Memory ≠ OS restart | `1`；把 fingerprint 当跨进程 monotonic、live 静默 takeover、atomic 自行 restart 为 breaking |
| CTR-ITEM-02-033 | 生产 leaseful `atomic_commit_v1` receipt 投影（047） | leaseful success own `leaseFence` canonical u64 decimal string = 本次 commit fence；JS 投影 bigint；lease-less 恰好五键、键缺席不是 null | 生产 adapter presence/value 不匹配=`HOST_RESPONSE_INVALID`；ITEM-04 mismatch 仍 `STORAGE_CORRUPT` | focused fake-bridge + `plugin_contract` leased/lease-less；01-109 WebView prepare。Memory ≠ 生产证据 | `1`；把 leaseful 五键当成合法生产 receipt、改 ITEM-04 `validateReceipt` 或新 command 为 breaking |
| CTR-ITEM-02-034 | model-network domain envelope 不被通用 decoder 改写（048） | `modelNetworkInspect` 等四方法传递原始 success/error envelope；`MODEL_NETWORK_NOT_FOUND` 原样到达 ITEM-03 decoder | 通用 `parseWireError` 不得把该码改写成 `HOST_RESPONSE_INVALID`；invoke 失败仍 `HOST_TRANSPORT_UNAVAILABLE` | focused `createTauriBridge` + durable inspectBinding；01-109 WebView。Memory ≠ 本条 | `1`；继续吞掉领域码、把 network 写入 default16 或 Host import `src/model/**` 为 breaking |
| CTR-ITEM-02-035 | 生产 atomicGet 缺行投影 JS null（049） | success `value=null`、JS `undefined`、已解包 `null` → `AtomicStorePort.get===null` | 畸形非 null=`HOST_RESPONSE_INVALID` quarantine；invoke throw=`HOST_TRANSPORT_UNAVAILABLE` | focused bridge+adapter；01-109 WebView 空 catalog。Memory ≠ 本条 | `1`；继续把缺行改写成 `HOST_RESPONSE_INVALID` 为 breaking |
| CTR-ITEM-02-036 | 生产 atomicGet 省略 value 的 ok envelope 为缺行（050） | `{schemaVersion:1,status:"ok"}` 无 value → `get()===null` | 畸形=`HOST_RESPONSE_INVALID`；不改 list/handshake 通用 decoder | focused `createTauriBridge`；01-109。Memory ≠ 本条 | `1`；继续把省略 value 当损坏为 breaking |

### CTR-ITEM-02-023 Kernel ExactRef closed decoder（035）

`packages/sdk/src/kernel/core/domain/exact-ref.ts` 是 ExactRef value grammar、closed own-data/object+canonical-byte decode、detached frozen copy与 canonical bytes 的canonical实现 owner；`kernel/core/index.ts` 只做明确 named internal export。object输入必须是普通对象，own enumerable data keys恰好`kind/id/revision`，无 symbol、accessor、继承、Proxy trap逃逸或额外字段；expected kind与value kind均满足既有UTF-8/regex边界，id与revision边界逐字保持。byte输入只接受exact `Uint8Array`与fixed native `ArrayBuffer` backing，经captured intrinsic读取内部slot、fatal UTF-8 decode、精确tag和重新编码逐字比较；own `buffer` descriptor、Proxy、typed-array/ArrayBuffer subclass、SharedArrayBuffer、resizable/detached buffer、malformed UTF-8、错tag、trailing bytes与可解析但非canonical的JSON/key order/escaping均零hook返回`invalid`。

Kernel seam返回frozen discriminated result，不抛Admin、Host或其他领域错误，也不携带原输入。canonical encode success每次返回fresh `Uint8Array`，bytes仍精确为``prologue-exact-ref-v1\0{"kind":...,"id":...,"revision":...}``固定顺序；canonical-byte decode success返回detached frozen ref。`packages/sdk/src/kernel/admin/exact-ref.ts` 仅消费object seam并保留历史`validateExactRef/canonicalExactRefBytes`入口及`ADMIN_INPUT_INVALID`行为；Admin tombstone/freeze reader仅消费Kernel byte seam并保持各自既有损坏映射；它们不再拥有grammar、decoder或preimage。Host与Effect只消费Kernel result并保持各自现有catch/result映射。

R-C按模块迁移前，仓库仍存在历史模块内嵌ExactRef-shaped object reader；它们不是canonical owner，也不是允许新增的兼容表面。CTR-ITEM-02-023 revision 1先冻结Kernel seam、全仓唯一preimage/byte parser和本次Kernel/Admin/Host/Effect迁移边界；Admin attachment、Composition strategy、Function及其余模块reader必须在各自module-local core WO中迁入该seam。不得用035的局部acceptance宣称全仓object reader已清零。

## State、error 与版本不变量

- Runtime：`starting → ready → stopping → stopped`；`starting|ready|stopping → failed`。capability truth 在migration/attach前验证；operation gate在ready时开放、stopping前原子关闭；`failed/stopped` 不可复用。
- AtomicStore create 必须 `expectedRevision=0`；update/delete/recreate 必须等于当前 revision；conflict携带唯一结构化 `currentRevision`。commit receipt绑定 canonical input digest与 retained idempotency key，live `valueDigest`为digest、delete为`null`；lease authorization必须显式绑定成对 `leaseKey/leaseFence`。
- list `limit ∈ [1, 200]`，只按 opaque value 之外的 `(kind,id,revision)` 稳定排序；同一 `snapshotDigest` 标识完整 immutable raw window。cursor 由 Host 唯一签发/单次消费，并绑定 owner、kind、query digest、codec、window 与最后扫描 raw tuple，不能跨 query/owner/codec/window 使用；上层过滤允许稀疏 page，`nextCursor` 缺省才表示结束。
- Lease `ttlMs ∈ [1000, 300000]`；所有 mutation receipt 记录 fence；expired holder 的迟到 commit 必须失败。
- Journal identity scope exact为`(owner namespace digest,streamKey,idempotencyKey)`；same fingerprint+exact offset/bytes/receipt relation replay原receipt，changed fingerprint conflict。lookup在fence/offset前；retained row与entry同transaction且永久保留，row/entry半事实或relation drift=`STORAGE_CORRUPT`。无identity的legacy append维持physical-only语义且没有full-lifetime replay保证。
- Domain/Application 禁止直取 `Date.now()`、系统时区或进程 timer 作为事实源。wall time 只用于显示和持久绝对 deadline；monotonic time 用于同一 clock epoch 内的顺序/时长。wall rollback、monotonic regression、fingerprint/epoch 漂移使旧短期 grant/lease 失效并返回 `CLOCK_UNSAFE`，不得延长或缩短为 silent success。
- `OwnerScope` 的字段只允许 `appId + ownerSubjectId`，且只在 `kernel/identity.ts` 声明；`principalId`/`subjectId` 不是 wire alias。public facade 不接受 `OwnerScope` command input，只有 Runtime-derived internal Port/record 可以携带它；TypeScript结构与Host兼容re-export均不替代运行时认证/授权。
- `SecretIngress.plaintext` 上限 64 KiB；Host 接收后必须 zeroize transport buffer。Public error/event/evidence 不得出现 secret、AAD 原文、绝对路径或 Host raw cause。
- schema migration 是 forward-only；每个 step 持久化 `prepared → applied → verified` receipt。stable operation identity绑定path而非fence；只允许Host验证后的更高current fence接管，旧fence永远拒绝。无法证明 applied/verified 时 namespace 不进入 ready。
- current accepted global known capability manifest有19项；MemoryHost可广告闭集为`clock.monotonic@1`、`secure-content-stage@1`、`secure-content@1`、`storage.atomic@1`、`storage.journal@1`、`storage.lease@1`、`storage.schema-migration@1`。`WO-ITEM-02-044` accepted时只增加第20项`storage.atomic-batch@1`与Memory第八项广告，并保持它与ordinary Atomic独立；其余真实Host explicit opt-in不得由Memory伪造。未来optional能力仍须先做Contract review；伪造已知capability/command map是`HOST_MANIFEST_INVALID`。
- `RuntimeHostError.code`、Runtime state、Host protocol major、manifest/envelope/migration schema version 都是 closed public discriminant；`currentRevision` 仅属于 `REVISION_CONFLICT` 的 closed control fact。新增 code/state 是 additive minor；改变 error field-code relation、wire number规则、现有语义或移除字段是 major/contract review。

### CTR-ITEM-02-015 Canonical safe-integer decimal bytes（017）

`WO-ITEM-02-017` 已验收 `canonicalSafeIntegerDecimalBytes`。不实现 FRAME、SHA、007 deadline 或 Host。

- **Surface：** `packages/sdk/src/kernel/canonical-integer.ts#canonicalSafeIntegerDecimalBytes`。无 public export。
- **输入 / 输出：** unknown → `Uint8Array` 或 `undefined`。
- **稳定错误：** 无 code；非法一律 `undefined`。
- **Mock / 消费方：** focused `FX-ITEM-02-017`。后继 05-007-D。
- **版本：** `1`。改范围 / 前导零 / 符号为 breaking。

### CTR-ITEM-02-016 SecureContent token consume（023）

`WO-ITEM-02-023` 已验收 Host-internal durable consume。不实现 012-08 ledger、同事务 claim、live send 或 JS command。

- **Surface：** `prologue_storage::secure_content::{consume_use_token,consume_use_token_in}`。无 public export。无 `PrologueHost` field。
- **输入 / 输出：** closed `{token_ref,owner_digest,purpose,request_digest,now_monotonic_ms}` → `{ref_id,purpose,request_digest}`。永无 plaintext / key。
- **稳定错误：** 形错=`RUNTIME_OPTIONS_INVALID`；重复/过期/错 owner/purpose/digest/缺行/已毁=`KEY_NOT_FOUND` 同形。
- **Mock / 消费方：** focused `FX-ITEM-02-018`。后继同事务刀与 012 execute。Memory ≠ Host。
- **版本：** `1`。加 JS consume 或把 03-012 标 ready 为 breaking。

### CTR-ITEM-02-017 durable model-network `claimed`（024）

`WO-ITEM-02-024` 已验收 Host-internal durable `claimed`。不实现 012-U 接线、consume、`dispatching_ambiguous` 或 live send。

- **Surface：** `prologue_storage::model_network_dispatch::{claim_dispatch,claim_dispatch_in,inspect_dispatch}`。无 public export。无 `PrologueHost` field。
- **输入 / 输出：** closed five-key → `{status:"claimed"|"dispatching_ambiguous",attempt_id,attempt_revision,dispatch_fingerprint}`。本页只 INSERT `claimed`。
- **稳定错误：** 形错=`RUNTIME_OPTIONS_INVALID`；异 fingerprint=`IDEMPOTENCY_CONFLICT`。损坏 status=`STORAGE_CORRUPT`。
- **Mock / 消费方：** focused `FX-ITEM-02-019`。后继 `012-U`。Memory ≠ Host。
- **版本：** `1`。加 JS command 或把 03-012 标 ready 为 breaking。025 修订：`inspect` / `claim` 遇已 `dispatching_ambiguous` 同 fingerprint 返回该 receipt，不是 Corrupt。

### CTR-ITEM-02-019 ExactRef 单一 owner + Host type-only 拓扑（026）

`WO-ITEM-02-026` 纠偏：`ExactRef` / `OwnerScope` 只在 `kernel/identity.ts` 声明。Function prepare-freeze 两文件 type-only 消费 kernel。Host 恰好一条 identity re-export，其余 type-only import 只许已验收五条 Port。

- **Surface：** declaration owner 不变。本页只改消费者与 CASE-02 oracle。
- **输入 / 输出：** N/A runtime。
- **稳定错误：** oracle `declaration-count` / `type-import` / `type-export` / `host-local-declaration`。
- **Mock / 消费方：** `FX-ITEM-02-012`；005 freeze 回归。
- **版本：** `1`。再声明 ExactRef / 未知 specifier / 标 03-012 ready 为 breaking。

### CTR-ITEM-02-018 consume + `dispatching_ambiguous` 同事务（025）

`WO-ITEM-02-025` 已验收从已 commit `claimed` 前进。不实现 012-V 接线或 live send。

- **Surface：** `promote_dispatch_ambiguous` / `promote_dispatch_ambiguous_in`。无 public export。
- **输入 / 输出：** closed eight-key → `{status:"dispatching_ambiguous",…}`。replay 不再 consume。
- **稳定错误：** 形错=`RUNTIME_OPTIONS_INVALID`；无 claim=`NOT_FOUND`；consume 失败=`KEY_NOT_FOUND`。
- **Mock / 消费方：** `FX-ITEM-02-020`。后继 `012-V`。
- **版本：** `1`。live send 或标 03-012 ready 为 breaking。

### CTR-ITEM-02-020 Host permission-ceiling semantic digest（028）

`WO-ITEM-02-028` 交付跨 Host instance 稳定的 `hostPhysicalCapability` producer。关闭 `BLOCK-12-009-02` 的 ITEM-02 半边。不实现 12-009 `issue`、OS sandbox-exec、live send 或 file-write 产品。不得把 `HostCapabilityManifest.manifestDigest` 代入 snapshot。

- **Surface：** `packages/sdk/src/host/physical-capability.ts#createHostPhysicalCapabilitySourceV1`。`current()` 是 ITEM-12 的 consume 方法。无 public export。无 `PrologueHost` field。42/13 不变。
- **输入 / 输出：** closed `{schemaVersion:1,selectedAuthorizedRoot:ExactRef<"authorized-root">}` → `{current(): HostPhysicalCapabilityBindingV1}`。binding 四键与 CTR-ITEM-12-011 `PermissionSourceBindingV1` 同构；`sourceRef` 为所选 root，不是 `null`。`contentDigest=sha256Digest(preimage)`，preimage exact：

```text
UTF8("prologue-host-physical-capability-v1\0")
|| U32(1)
|| T("host-physical-capability-v1")
|| X(selectedAuthorizedRoot)
|| T("proven")
|| T("closed")
|| T("none")
|| U32(0)
|| T("closed")
|| T("none")
```

`U32`/`F`/`T`/`X` 与 ITEM-12 snapshot 同形（`X` 固定 `canonicalExactRefBytes(ref,"authorized-root")`）。诚实字面顺序：fileRead proven、fileWrite closed、sandboxOsAdapter none、empty provenBoundaries、networkSend closed、processExec none。排除 host instance、attestation、nonce、clock、platform、raw path、grant、PolicyReceipt、`manifestDigest`。
- **稳定错误：** 非法输入=`RUNTIME_OPTIONS_INVALID`。不发明新 code。不回显 path/root/grant/instance。
- **Mock / 消费方：** focused `FX-ITEM-02-021`。ITEM-12 `issue` 后继只读 `current()`。不得当 OS isolation / live send / file-write 已通。
- **版本：** `1`。改 tag/顺序/诚实字面、把 write/send/exec 标 proven、加 Host field、复用 `manifestDigest`、或把 12-009 / 13-004 / 03-012 整页标 ready 为 breaking。

### CTR-ITEM-02-022 opaque StorageTransactionHandle（008 leftover）

`WO-ITEM-02-008` leftover 交付 opaque owner-bound transaction handle。关闭 `BLOCK-04-011-07` 的 ITEM-02 producer 半边。不实现 Session/Operation native ledger、013 attach 冒充、`commitMany` 或 JS command。

- **Surface：** `prologue_storage::transaction::{attach,StorageTransactionHandle,commit_two_probes}`。`write` / `read` hooks。无 public SDK export。无 `PrologueHost` field。
- **输入 / 输出：** `ownerDigest` = `sha256:` + 64 小写 hex → handle；同一 write 两条 probe `{id,value}` 原子提交；read-snapshot 读回 bytes。永无 SQL / path / connection。
- **稳定错误：** 形错 owner/id/value=`RUNTIME_OPTIONS_INVALID`；failpoint=`STORAGE_UNAVAILABLE` 且两条 absent。generic commit/list 对该 kind=`RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-02-023`。04-011 后继只消费 handle，不得当 Session ledger 已通。
- **版本：** `1`。加 JS command / `commitMany` / 标 04-011 ready 为 breaking。

### CTR-ITEM-02-024 ResultResource authority / transaction seam

`prologue-storage`拥有窄`ResourceCryptoAuthority` Port，Host-private `ResourceKeyAuthorityHandle`实现它；依赖方向只能是`host-tauri → prologue-storage`。handle只能由attested Host state创建，绑定owner与活Host instance；raw DEK只在Rust zeroizing调用栈存在。durable envelope由既有per-owner KEK使用AES-256-GCM包裹，AAD绑定owner、authority、stage、target resource revision、command fingerprint与codec version，但不绑定阻止restart reopen的process epoch。同一Host进程内的Resource KEK首次获取按`(service, account)`线性化；只有Keychain `NoEntry`允许创建，其他读取错误fail closed，生成/读取/decoded key均zeroize。chunk nonce唯一，plaintext closed bound为`1..=262_144` bytes，AAD再绑定index与length。Port只额外允许对ResultResource list的bounded canonical relation做owner-bound MAC；同owner restart可验，owner/query/snapshot/watermark/last tuple漂移拒绝，不形成generic signer。

013的published-head codec/CAS/idempotency owner与014的authority state/destroy owner不变；新增helper只让04-024在同一个`BEGIN IMMEDIATE`内复用既有规则，禁止复制SQL/codec或从TS顺序双写。当前014 deterministic occupancy blob不具备加密能力，不能进入本Contract success path。后继Host topology仅source-internal，permission不进default，不增加public`PrologueHost`field或generic dispatcher。

### CTR-ITEM-02-025 Schema direct-IPC namespace fence

普通Rust `schema_inspect_v1` / `schema_apply_v1`与TS validator、recovery inspect branch共享同一authority：`namespace`必须逐字等于attested owner digest。mismatch在schema read、Clock授权、lease检查、idempotency/schema mutation前返回`RUNTIME_OPTIONS_INVALID`且effect=0。crate-internal`schema::inspect/apply`仍保留显式namespace能力；Host Port、wire、catalog、runtime-schema lease/fingerprint与API不变。module namespace不能借此Contract进入public Schema Port。

### CTR-ITEM-02-030 M2 Tauri SecureContent stage / publish / recovery

- **Policy/Approval applicability：** 本Contract的AtomicStore、SecureContent `beginStage/publish`与recovery inspection是opaque physical persistence primitive。它们消费调用方既有owner/runtime identity与已验证command/capability/ACL/input/idempotency authority，但不创建领域Effect、PolicyReceipt或ApprovalRequest，也不重跑外层审批。若AppData由需要授权的Agent/Tool/领域命令触发，唯一Effect/Policy/Approval链由外层命令owner在进入AppData前完成；直接App-owned且产品Contract不要求审批的CRUD不会仅因调用本primitive自动新增审批。该边界不允许JS/AppData伪造或绕过外层authority，也不弱化Host identity、capability/ACL、CAS、secret与recovery检查。
- **Surface：** existing `SecureContentHostPort.beginStage | inspectStage | publish | listUnpublished`获得真实Tauri producer；`packages/sdk/src/host/recovery-inspection.ts`作为唯一type owner追加并source-internal export `SecureContentStageRecoveryInputV1 | SecureContentStageRecoveryInspectionV1 | SecureContentPublishRecoveryInputV1 | SecureContentPublishRecoveryInspectionV1`，`MutationRecoveryInspectionPort`追加同名stage/publish inspect方法。新增独立optional `secure-content-stage@1`，只绑定`secure_begin_stage_v1 | secure_inspect_stage_v1 | secure_list_unpublished_v1 | secure_publish_v1`；accepted `secure-content@1`仍只含旧四command。total command `61→65`（含bootstrap）、capability-bound command `60→64`、capability `18→19`、default permission exact `16`。
- **输入 / 输出：** recovery exact exported types如下；ITEM-27只能逐字消费四type与本Contract的两个fingerprint helper。stage/publish inspection均fresh copied/frozen、schema 1、closed `absent|committed|conflict|unknown`；stage committed另携带`unpublished|active|destroyed`。`aadDigest/contentDigest/inputFingerprint`仅接受canonical `sha256:`+64小写hex，`expectedRevision=ref.revision∈1..2147483647`。execute payload own-key分别exact `{owner,aad,plaintext,idempotencyKey}`与`{owner,ref,expectedRevision,idempotencyKey}`且无mode；recovery inspect payload分别exact `{mode:"inspect",owner,aadDigest,contentDigest,idempotencyKey,inputFingerprint}`与`{mode:"inspect",owner,ref,expectedRevision,idempotencyKey,inputFingerprint}`。extra/symbol/inherited/accessor/missing均在effect前拒绝。
- **稳定错误：** closed input=`RUNTIME_OPTIONS_INVALID`；缺capability/ACL=`HOST_CAPABILITY_MISSING|HOST_COMMAND_MISSING`；transport/malformed=`HOST_TRANSPORT_UNAVAILABLE|HOST_RESPONSE_INVALID`；storage/keychain unavailable=`SECURE_CONTENT_UNAVAILABLE`；unpublished authorize及publish missing/foreign/active-without-own-ledger/destroyed同形`KEY_NOT_FOUND`；revision drift=`REVISION_CONFLICT`；same-key/different-input=`IDEMPOTENCY_CONFLICT`；half/corrupt publication relation=`PURGE_UNCERTAIN`，recovery projection=`unknown`。无raw cause/path/body/owner/AAD。
- **Storage：** additive table exact为`secure_content_publications(owner_digest,ref_id,ref_revision,state,stage_input_fingerprint,stage_receipt_digest,publish_input_fingerprint,publish_receipt_digest)`；PK=`(owner_digest,ref_id)`，FK同列指向`secure_content`且`ON DELETE RESTRICT`，revision范围`1..2147483647`，state CHECK=`unpublished|active`，publish fingerprint/digest必须随active成对存在、随unpublished成对缺席。open先对新库/既有库统一启用并确认`PRAGMA foreign_keys=ON`；新库baseline与既有库open-time upgrade复用一个private DDL literal，执行`BEGIN IMMEDIATE + CREATE TABLE IF NOT EXISTS + exact shape verify`；不ALTER/drop/backfill。upgrade crash回滚，reopen重试；existing shape drift=`STORAGE_CORRUPT`。legacy及旧`write()`无publication row永远解释为active。
- **Fingerprints / recovery：** stage input tag=`prologue-secure-stage-input-v1\0`，按NUL分隔依次绑定Host-attested ownerDigest、aadDigest、Host-recomputed contentDigest、idempotencyKey；publish input tag=`prologue-secure-publish-input-v1\0`，依次绑定ownerDigest、`secure-content`、ref id/revision、expectedRevision、idempotencyKey。receipt tags分别`prologue-secure-stage-receipt-v1\0`、`prologue-secure-publish-receipt-v1\0`并绑定同一identity。owner ledger missing（含foreign/missing）对stage=`absent`；exact stage ledger+relation=`committed`，fingerprint drift=`conflict`，half/corrupt=`unknown`。publish ledger missing且missing/foreign/unpublished=`absent`，active/legacy但无own ledger=`conflict`，exact ledger+active/not-destroyed=`committed`，destroyed或half/corrupt=`unknown`。inspect只读一个snapshot且Clock/Keychain/token/mutation=0。
- **Fingerprint owner：** 同一owner文件source-internal export pure `computeSecureContentStageRecoveryInputFingerprintV1` / `computeSecureContentPublishRecoveryInputFingerprintV1`；输入分别是对应recovery input去掉`inputFingerprint`后的exact五键，输出canonical digest。ITEM-27只能调用helper，禁止复制canonical byte算法。
- **行为：** stage content、publication row、stage ledger在一个`BEGIN IMMEDIATE`全成或全不成；publish state与publish ledger同理。same-key/same-input replay原receipt且material effect=0；stage或publish并发same-key只一个writer，其余replay；publish different-key只有一个winner，其余沿accepted行为`KEY_NOT_FOUND`。authorize只允许active或legacy/no-row；unpublished拒绝。destroy可key-first销毁unpublished，destroyed不可publish/authorize/list。list只返回same-owner、not-destroyed、exact unpublished relation，code-unit排序、limit=`1..200`；half relation=`PURGE_UNCERTAIN`。
- **Mock / 消费方：** MemoryHost、FaultHost、Tauri共用stage/recovery/fault/restart/concurrency conformance；FaultHost新增stage/publish `before-call|after-commit-before-receipt`，但Memory `securityEvidence="none"`且不能证明真实Keychain/SQLite/跨进程durability。唯一foreign consumer为`WO-ITEM-27-013`，AppData durable intent/header仍归ITEM-27。
- **版本：** capability/wire/storage/publication/recovery=`1`。改变same-revision publish、legacy-active、unpublished deny、canonical tag/preimage、own-key闭集、inspection union、capability/command set或permission隔离均为breaking/security review。

```ts
export type SecureContentStageRecoveryInputV1 = Readonly<{
  schemaVersion: 1;
  owner: OwnerScope;
  aadDigest: `sha256:${string}`;
  contentDigest: `sha256:${string}`;
  idempotencyKey: string;
  inputFingerprint: `sha256:${string}`;
}>;
export type SecureContentStageRecoveryInspectionV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "committed";
      receipt: Readonly<{
        ref: ExactRef<"secure-content">;
        digest: `sha256:${string}`;
      }>;
      state: "unpublished" | "active" | "destroyed";
    }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unknown" }>;

export type SecureContentPublishRecoveryInputV1 = Readonly<{
  schemaVersion: 1;
  owner: OwnerScope;
  ref: ExactRef<"secure-content">;
  expectedRevision: number;
  idempotencyKey: string;
  inputFingerprint: `sha256:${string}`;
}>;
export type SecureContentPublishRecoveryInspectionV1 =
  | Readonly<{ kind: "absent" }>
  | Readonly<{
      kind: "committed";
      receipt: Readonly<{
        ref: ExactRef<"secure-content">;
        digest: `sha256:${string}`;
      }>;
    }>
  | Readonly<{ kind: "conflict" }>
  | Readonly<{ kind: "unknown" }>;

export function computeSecureContentStageRecoveryInputFingerprintV1(
  input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    aadDigest: `sha256:${string}`;
    contentDigest: `sha256:${string}`;
    idempotencyKey: string;
  }>,
): `sha256:${string}`;
export function computeSecureContentPublishRecoveryInputFingerprintV1(
  input: Readonly<{
    schemaVersion: 1;
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }>,
): `sha256:${string}`;
```

### CTR-ITEM-02-031 generic atomic batch / terminal inspection

- **Source surface：** `kernel/store.ts`唯一声明hidden `ATOMIC_BATCH_STORE: unique symbol`、`AtomicBatchStorePort.commitBatch/inspectBatch`与`AtomicBatchCapableStore`；不进入package/API或`PrologueHost`。Commit source闭集=`owner,kind,codec,items,idempotencyKey,inputFingerprint`，item闭集=`id,expectedRevision,value,inputFingerprint`；Inspect source闭集把codec改为`codecId,codecVersion`且item=`id,expectedRevision,valueDigest,inputFingerprint`。Commit result=`committed(receipt)|revision_conflict(id,currentRevision)`；Inspect=`absent(current[])|committed(receipt)|conflict`。Receipt exact为schemaVersion 1 + batch fingerprint + ordered non-null item receipts，无lease。Memory/Tauri在同一个store object上以`enumerable:false, configurable:false, writable:false`挂deep-frozen companion并再freeze store。Memory不以property existence表达capability：companion恒挂，exact source validation后按lifecycle/owner/`storage.atomic-batch@1`广告gate；缺失时`HOST_CAPABILITY_MISSING`且Clock/backend/state=0。
- **Admission：** items必须是稠密原生Array，长度`1..100`、顺序有意义、ID唯一；所有项共享top-level owner/kind/codec，value non-null且无lease。codec在deep-frozen caller copy上double encode并decode→encode，三份bytes相同且各`0..1_048_576` bytes。extra/symbol/accessor/inherited/coerced、duplicate、reserved kind、unsafe integer或非canonical wire在Clock/bridge/SQL前`RUNTIME_OPTIONS_INVALID`；mixed owner/kind/codec因item无这些键而只能作为extra被拒绝。
- **Wire / topology：** `atomic_batch_v1` commit payload exact=`mode,owner,kind,codecId,codecVersion,items,idempotencyKey,inputFingerprint,clock`，item exact=`id,expectedRevision,value,inputFingerprint`，value为canonical padded standard base64；inspect payload移除Clock/value，item改为digest shape。success payload exact沿用source三种closed union。Rust persisted `AtomicBatchReceipt{schemaVersion,inputFingerprint,items}`及item使用camelCase、deny_unknown_fields。新增optional explicit-only `storage.atomic-batch@1`与`prologue-host:storage-atomic-batch`；topology=66 total/65 capability-bound/20 capabilities，default16与`storage.atomic@1` exact3不变。Memory capability union/manifest加入同一ID与唯一command，可只选batch不选ordinary Atomic；batch仍工作，ordinary Atomic维持既有unavailable结果。
- **Fingerprint bytes：** item仍用ordinary no-lease frame。batch bytes exact为UTF-8 `prologue-atomic-batch-commit-v1\0` + no-whitespace fixed-key JSON：top order=`ownerDigest,kind,codecId,codecVersion,itemCount,items`，item order=`id,expectedRevision,valueDigest,inputFingerprint`；string用JSON escaping，整数为无前导零base-10 JSON integer，items保序；key与Clock不入fingerprint。`FX-ITEM-02-024` literal digest固定`sha256:1bfadb0306ee17c17772b22bcfb191b8c3282086af889434f2145c5365d2d7ed`，其完整literal/preimage由`WO-ITEM-02-044` §2.3冻结并由TS/Rust独立oracle消费。
- **Commit priority / transaction：** source invalid→lifecycle/identity/capability/command→wire/fingerprint/Host clock attestation；Host fingerprint mismatch=`CLOCK_UNSAFE`且发生在进入Storage前，retained ledger不能绕过。Rust operation固定`atomic-batch-commit-v1`，只复用existing `atomic_records + atomic_idempotency`，不改DDL/`sqlite.rs`/writer。单个`BEGIN IMMEDIATE`先ledger：same fingerprint验证relation并在durable Clock/CAS前replay，different=`IDEMPOTENCY_CONFLICT`；无ledger才assert mutation Clock，再按输入顺序验证全部CAS，首错返回closed revision_conflict且整transaction回滚；全CAS通过才准备全部receipts、写全部records与one batch ledger。禁止per-item ordinary ledger。retained replay验收必须区分错误Host fingerprint（`CLOCK_UNSAFE`、Storage/Clock=0）与正确fingerprint但wall/monotonic回退（允许ledger-first replay）。
- **Inspect relation：** 一个`BEGIN DEFERRED` transaction。ledger absent只在每项可证明pre-state时返absent：expected=0必须missing；expected>0必须row revision exact expected（live/tombstone均可）。expected>0 missing、revision回退、target/later、或mixed pre/target/later均`STORAGE_CORRUPT`。matching ledger逐项验证previous=expected、revision=expected+1、ordered identity/digest；current missing/回退=corrupt，equal必须live且codec/digest相同，higher允许later。ledger fingerprint drift=`conflict`。Inspect无Clock/write/replay/repair。
- **Fault / concurrency：** FaultHost复用existing `atomic.commit.before-call|after-commit-before-receipt`；wrapper atomicStore自身挂hidden companion，batch before共用现有gate，但after只在fulfilled `kind=committed`时推进occurrence/可能fire；fulfilled `revision_conflict`与rejection均不推进，inspect只读透传，禁止原样复用delegate companion绕过fault。armed after-point必须证明CAS conflict后`reached=0`且下一个committed仍可触发。same-key two-connection为一写+一ledger-first replay、双committed同receipt且第二方Clock/CAS=0；different-key/same facts为一committed+一first-ordered-item revision_conflict，loser Clock upsert随transaction回滚且durable effect=0。最终N records、winner one ledger、owner one Clock row。
- **ITEM-27 adapter：** `AppDataAtomicHeaderBatchV1`顶层仍仅`owner,items`，每项继续携带用户command key与ordinary fingerprint。`WO-ITEM-27-008`必须先closed-validate非空且全部item key逐字相同，再以共同值作为generic batch key；禁止只取第一项、修改27-005 Port、JS循环或AppData table/command。
- **Error / version：** 稳定错误为`RUNTIME_OPTIONS_INVALID|RUNTIME_NOT_READY|RUNTIME_IDENTITY_REJECTED|HOST_CAPABILITY_MISSING|HOST_COMMAND_MISSING|HOST_TRANSPORT_UNAVAILABLE|HOST_RESPONSE_INVALID|CLOCK_UNSAFE|IDEMPOTENCY_CONFLICT|STORAGE_CORRUPT|STORAGE_UNAVAILABLE`；CAS只走closed result。schema/capability/wire=`1`；Memory不证明reopen，真实Rust file DB证明restart。

### CTR-ITEM-02-032 OS-process lease epoch restart（046）

- **Surface：** 无新 public export、command、ACL。`lease::acquire` 在同一 `BEGIN IMMEDIATE` 内处理 `mutation_clocks` fingerprint 与该 key 的 live 判定。
- **输入 / 输出：** `epoch_live` = 该 key 的 lease 行存在且 caller `wallTimeMs < expiresAtMs`（跨进程只看 wall）。同 fingerprint 保持既有 acquire（`same_epoch_active` 仍用 wall **且** monotonic）。异 fingerprint + `epoch_live` = `CLOCK_UNSAFE` 且零写。异 fingerprint + 非 live = 覆盖 owner-global `mutation_clocks` 为本次 reading，并 `fence = historicalMax+1` 成功 acquire。`mutation_clocks` PK 是 `owner_digest`：一次成功 epoch restart 是该 owner 的新 clock epoch；其它 key 不被 takeover，但其旧 fingerprint mutation 随后 `CLOCK_UNSAFE`。
- **稳定错误：** 不新增码。同 fingerprint 回退仍 `CLOCK_UNSAFE`。`epoch_live` 同 fingerprint 他 holder 仍走既有 `LEASE_HELD`。atomic/journal 不得自行 epoch restart；无先行 acquire 的新 fingerprint mutation 仍 `CLOCK_UNSAFE`。
- **Mock / 消费方：** `prologue-storage` file DB focused 证明四分支；01-109 同库两 OS 进程是真实消费者。Memory Host / 清库第二进程不能关闭本条。
- **版本：** `1`。把 HostClock fingerprint 持久成跨进程 monotonic，或允许 live 租约上静默 takeover，均为 breaking。

### CTR-ITEM-02-033 production leaseful atomic commit receipt（047）

- **Surface：** 无新 public export、command、ACL。`StoreCommitReceipt` 仍是五键加 optional `leaseFence?: bigint`。
- **输入 / 输出：** `atomic_commit_v1` 在 commit input 同时携带 `leaseKey`/`leaseFence` 且 Storage 成功时，success object 必须 own `leaseFence` 为 canonical unsigned decimal string，值等于本次入参 fence。JS adapter 投影 bigint，presence/value 与 `StoreCommit` union exact 匹配。lease-less 成功对象恰好 `ref,previousRevision,revision,inputFingerprint,valueDigest`，不得写 `leaseFence: null`。
- **稳定错误：** adapter 对缺席、多余、JSON number、非 decimal string 或 fence 不等于 input 返回既有 `HOST_RESPONSE_INVALID` 并 quarantine。不新增码。ITEM-04 继续把 mismatch 当 `STORAGE_CORRUPT`。
- **Mock / 消费方：** fake-bridge focused 证明投影；`plugin_contract` 证明真实 plugin JSON。Memory `frozenReceipt` 已符合，不能关闭本条。01-109 WebView `operations.prepare` 是产品消费者。
- **版本：** `1`。生产 leaseful 五键 receipt、或为迁就它放松 ITEM-04 `validateReceipt`，均为 breaking。

### CTR-ITEM-02-034 model-network domain envelope decode（048）

- **Surface：** 无新 public export、command、ACL。四条 `modelNetwork*` bridge 方法仍挂已冻结 command 名。
- **输入 / 输出：** 原始 plugin 返回的 `{schemaVersion,status,value|error}` envelope 必须原样交给 ITEM-03 `decodeModelNetworkTransport`。`error.code=MODEL_NETWORK_NOT_FOUND` 且 retry/recovery 为 never/fix_input 时不得在 Host 层改写成 `HOST_RESPONSE_INVALID`。
- **稳定错误：** invoke 抛错仍 `HOST_TRANSPORT_UNAVAILABLE`。畸形 snapshot 仍由 ITEM-03 判 `HOST_RESPONSE_INVALID`。
- **Mock / 消费方：** focused fake transport 经 `createTauriBridge`；durable `inspectBinding`；01-109 WebView。Memory 不能关闭本条。
- **版本：** `1`。通用 `parseWireError` 继续吞领域码为 breaking。

### CTR-ITEM-02-035 production atomicGet missing-row null（049）

- **Surface：** 无新 public export、command、ACL。`AtomicStorePort.get` 缺行仍是 `null`。
- **输入 / 输出：** 缺行 success `value=null`、JS `undefined`、或已解包 `null` → `get()` 返回 `null`。present envelope 仍投影 `StoredEnvelope`。
- **稳定错误：** 畸形非 null 对象=`HOST_RESPONSE_INVALID` 并 quarantine。invoke 抛错仍 `HOST_TRANSPORT_UNAVAILABLE`。不新增码。
- **Mock / 消费方：** focused fake transport 经 `createTauriBridge` + adapter `get`。Memory 不能关闭本条。01-109 WebView 是观察。
- **版本：** `1`。继续把缺行改写成 `HOST_RESPONSE_INVALID` 为 breaking。

### CTR-ITEM-02-036 production atomicGet omitted-value absent（050）

- **Surface：** 无新 public export、command、ACL。只扩展 `atomicGet` 专用解码。
- **输入 / 输出：** `{schemaVersion:1,status:"ok"}` 无 `value` 键 → `get()===null`。`value=null/undefined` 与裸 null 仍 null。
- **稳定错误：** 畸形非上述对象=`HOST_RESPONSE_INVALID` quarantine。不改 `decodeTransport`。
- **Mock / 消费方：** focused `createTauriBridge`。Memory 不能关闭。01-109 观察。
- **版本：** `1`。继续把省略 value 的 ok envelope 当损坏为 breaking。
