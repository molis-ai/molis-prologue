# WO-ITEM-02-002 Host 协议、Manifest 与握手校验

> 本文件是该任务的完整技术需求书。执行者只需读取本文件，以及“前置产物”列出的已完成源码；不得从相邻 Item、聊天记录或未来实现猜设计。

> **后置 source-owner amendment：** 本任务验收时 `ExactRef<K>` / `OwnerScope` 位于 `host/contract.ts` 的历史事实，由 `WO-ITEM-02-002-D` 在不改变结构/Port/public surface的前提下迁到 `kernel/identity.ts`；Host仅保留 type compatibility re-export。002-D accepted后，本文所有“Host contract是唯一 declaration source”的旧实现描述均由该 amendment取代，不能作为新 consumer继续依赖Host层的依据。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-002` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |

## 1. 功能与目标

为所有 Runtime 建立一份共同的 Host 协议基础：统一公共 Host/Storage Port 类型、稳定安全错误、Host capability manifest 校验，以及握手 receipt 的纯 TypeScript 绑定校验。

完成后，下游可以把一份不可信 Host receipt 交给 `validateHostHandshakeReceipt`，只在以下事实全部一致时得到内部 `VerifiedHostIdentity`：

- Host protocol 与 client range 兼容；
- manifest 是 closed shape，capability 与 command 映射准确，digest 与 canonical bytes 一致；
- required capability 存在且版本充足；optional capability 缺失时不自动启用或降级；
- owner、Runtime instance、Host instance、proof、attestation 和 manifest digest 被同一 negotiated digest 绑定；
- clock baseline 是安全、有限、非负、整数的 Host reading。

本任务不声称普通 JavaScript object 已被 OS 认证。真实 nonce challenge 比对、Keychain/HMAC、Tauri IPC、ACL 和 adapter quarantine 由后续 Tauri Host 任务负责。

## 2. 必要背景与系统边界

### 前置产物

`WO-ITEM-02-001` 已验收。执行者可以且只需要直接消费：

```text
packages/sdk/src/kernel/identity.ts
├── AppIdentity
├── RuntimeIdentity
├── VerifiedHostIdentity          # 唯一类型 owner；本任务只能 type-import
├── validateAppIdentity
├── deriveOwnerNamespaceDigest
└── finalizeRuntimeIdentity

packages/sdk/src/kernel/sha256.ts
├── sha256Bytes
├── sha256Hex
└── sha256Digest                  # 唯一同步 browser-safe SHA source
```

以下 owner 规则不可改变：

- `packages/sdk/src/kernel/identity.ts` 唯一定义 `AppIdentity`、`RuntimeIdentity` 和 internal `VerifiedHostIdentity`。`contract.ts` 与 `manifest.ts` 不得重声明、shadow 或重新导出 `VerifiedHostIdentity`。
- `packages/sdk/src/kernel/sha256.ts` 是全 SDK 唯一同步 browser-safe SHA-256 source；`manifest.ts` 必须导入它，不得复制 compression constants/loop、导入 `node:crypto` 或另建 digest helper。
- `packages/sdk/src/host/contract.ts` 从本任务起唯一源码定义 `ExactRef<K>` 与 `OwnerScope`。后续 Item 和 WO 必须 type-import，不能复制同形类型。
- `OwnerScope` 只能由已建立的 Runtime identity 在内部形成，不是 public command input，也不是 authentication proof。
- `ExactRef` 是精确的 `kind + id + revision`；任何运行时 validator 由实际资源 owner 实现，本任务只确立唯一类型。

### 下游消费者

- Atomic/Journal/Lease/SecureContent/Schema tasks 使用 `contract.ts` 的唯一 Port 类型。
- Runtime lifecycle 组合 `validateAppIdentity → Host.handshake → validateHostHandshakeReceipt → finalizeRuntimeIdentity`。
- MemoryHost 复用同一 command map、canonical digest 和 validator，但只声明 test security strength。
- Tauri Host 复用同一协议与错误分类，并额外负责真实 nonce、IPC、ACL、Keychain/HMAC 和 quarantine。
- ITEM-03、ITEM-04、ITEM-06 等只能导入这里的 `ExactRef` / `OwnerScope`，不得建立第二 owner。

### 明确非目标

- 不调用 Tauri、Rust、Keychain、SQLite、网络、文件系统或系统 clock。
- 不生成 nonce、owner、Runtime instance、Host instance、proof 或 attestation。
- 不实现 `createTauriHost`、MemoryHost、Runtime lifecycle、storage kernel 或 SecureContent。
- 不验证真实 HMAC/OS principal；不把 MemoryHost 或 custom Host 提升为 Tauri security evidence。
- 不创建新的 package subpath，不修改 package entrypoint，不导出 raw transport、generic invoke、decoder 或 command name 参数。
- 不把 unknown optional capability 自动变成可用 capability；optional 缺失只表示 unavailable。

## 3. 架构位置与调用链

```text
App / Runtime composition
→ validateAppIdentity(app)                                  # WO-001
→ PrologueHost.handshake(request)                           # Host boundary
→ validateHostManifest(receipt.manifest)                    # 本任务：纯校验
→ validate required/optional capability result              # 本任务：纯校验
→ recompute manifestDigest + negotiatedDigest               # 本任务：exact bytes
→ validate clockBaseline                                    # 本任务：纯校验
→ return { verifiedHostIdentity, manifest, clockBaseline,
           negotiatedDigest }                               # frozen, no alias
→ finalizeRuntimeIdentity({app, verifiedHostIdentity})       # WO-001
→ capability truth / storage / Runtime lifecycle             # 后续任务
```

组件职责：

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `host/contract.ts` | Host/Storage 公共类型及 `ExactRef`、`OwnerScope` 唯一 source owner | validator、状态、I/O、错误实现 |
| `host/errors.ts` | `RuntimeHostError` 类型、固定 code policy 和安全错误 factory | raw cause、动态 message、重试执行 |
| `host/manifest.ts` | known command map、使用 accepted `kernel/sha256.ts` 的 canonical digest、manifest/receipt closed validation | 第二 SHA 实现、transport、认证、nonce 生成、quarantine |
| `host-handshake-v1.json` | 手写、无敏感的 digest/oracle 和正负协议样例 | candidate 运行后生成预期值 |
| `handshake.test.ts` | 独立验证协议、错误、不可变和 trust boundary | 测试 Tauri/Keychain/真实 clock |

## 4. 技术逻辑

### 4.1 `contract.ts` 的唯一类型面

该文件只含 type/interface declaration，不含执行逻辑。它必须 `import type { AppIdentity } from "../kernel/identity.js"`；不得重声明 `AppIdentity` 或 `VerifiedHostIdentity`。

必须声明并 `export` 以下 exact 类型。它们是 source exports；其中 public types 最终由既有 package-root owner 统一 re-export，本 WO 不修改 entrypoint。

```ts
export type ExactRef<K extends string> = Readonly<{
  kind: K;
  id: string;
  revision: number;
}>;

export type OwnerScope = Readonly<{
  appId: string;
  ownerSubjectId: string;
}>;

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
    id: string;
    major: number;
    minor: number;
    commandIds: readonly string[];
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

export interface ClockReading {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
  readonly clockFingerprint: string;
}

export interface ClockPort {
  now(): ClockReading;
}
```

`contract.ts` 还必须预先声明下游共同消费的唯一 Host Port 类型，后续任务实现这些接口但不得重新定义：

```ts
export interface PrologueHost {
  handshake(input: HostHandshakeRequest): Promise<HostHandshakeReceipt>;
  readonly clock: ClockPort;
  readonly atomicStore: AtomicStorePort;
  readonly journalStore: JournalStorePort;
  readonly leaseStore: LeaseStorePort;
  readonly secureContent: SecureContentHostPort;
  readonly schema: SchemaMigrationHostPort;
}

export interface AtomicStorePort {
  get<T>(input: StoreGet<T>): Promise<StoredEnvelope<T> | null>;
  list<T>(input: StoreList<T>): Promise<StablePage<StoredEnvelope<T>>>;
  commit<T>(input: StoreCommit<T>): Promise<StoreCommitReceipt>;
}

export interface StoreGet<T> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly codec: CanonicalStoreCodec<T>;
}

export interface StoreList<T> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly queryFingerprint: string;
  readonly limit: number;
  readonly cursor?: string;
  readonly codec: CanonicalStoreCodec<T>;
}

export interface StoreCommit<T> {
  readonly owner: OwnerScope;
  readonly kind: string;
  readonly id: string;
  readonly expectedRevision: number;
  readonly value: Readonly<T> | null;
  readonly codec: CanonicalStoreCodec<T>;
  readonly idempotencyKey: string;
  readonly inputFingerprint: string;
  readonly leaseFence?: bigint;
}

export interface CanonicalStoreCodec<T> {
  readonly codecId: string;
  readonly codecVersion: number;
  encode(value: Readonly<T>): Uint8Array;
  decode(bytes: Uint8Array): Readonly<T>;
}

export interface StoredEnvelope<T> {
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
  readonly valueDigest: string;
  readonly leaseFence?: bigint;
}

export interface StablePage<T> {
  readonly items: readonly T[];
  readonly nextCursor?: string;
  readonly snapshotDigest: string;
}

export interface JournalStorePort {
  append(input: {
    owner: OwnerScope;
    streamKey: string;
    expectedPhysicalOffset: bigint;
    bytes: Uint8Array;
    leaseFence?: bigint;
  }): Promise<{
    streamKey: string;
    physicalOffset: bigint;
    digest: string;
  }>;
  read(input: {
    owner: OwnerScope;
    streamKey: string;
    afterPhysicalOffset?: bigint;
    limit: number;
  }): Promise<{
    entries: readonly {
      physicalOffset: bigint;
      bytes: Uint8Array;
      digest: string;
    }[];
    end: boolean;
  }>;
}

export interface LeaseSnapshot {
  readonly key: string;
  readonly holder: string;
  readonly fence: bigint;
  readonly expiresAtMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly clockFingerprint: string;
}

export interface LeaseStorePort {
  acquire(input: {
    owner: OwnerScope;
    key: string;
    holder: string;
    ttlMs: number;
  }): Promise<LeaseSnapshot>;
  renew(input: {
    owner: OwnerScope;
    key: string;
    holder: string;
    fence: bigint;
    ttlMs: number;
  }): Promise<LeaseSnapshot>;
  release(input: {
    owner: OwnerScope;
    key: string;
    holder: string;
    fence: bigint;
  }): Promise<Readonly<{
    key: string;
    holder: string;
    fence: bigint;
    released: true;
  }>>;
}

export interface SecretIngress {
  readonly plaintext: Uint8Array;
}

export interface SecureContentDestroyReceipt {
  readonly ref: ExactRef<"secure-content">;
  readonly keyDestroyed: boolean;
  readonly cleanup: "pending" | "complete";
  readonly idempotencyKey: string;
}

export interface SecureContentHostPort {
  write(input: {
    owner: OwnerScope;
    aad: string;
    secret: SecretIngress;
    idempotencyKey: string;
  }): Promise<{
    ref: ExactRef<"secure-content">;
    digest: string;
  }>;
  authorizeUse(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    purpose: "provider_auth" | "resource_decrypt";
    requestDigest: string;
  }): Promise<{
    useTokenRef: string;
    expiresAtMs: number;
  }>;
  destroy(input: {
    owner: OwnerScope;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<SecureContentDestroyReceipt>;
}

export interface SchemaMigrationHostPort {
  inspect(input: Readonly<{
    owner: OwnerScope;
    namespace: string;
  }>): Promise<Readonly<{
    currentVersion: number;
    integrityDigest: string;
  }>>;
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
      stepId: string;
      state: "prepared" | "applied" | "verified";
      digest: string;
    }>[];
  }>>;
}
```

本任务只声明这些 Port；不实现或验证其 storage 行为。字段、方法名、optional 位置和 return shape 不得自行调整。

### 4.2 `errors.ts` 的唯一安全错误 factory

必须导出：

```ts
export type RuntimeHostErrorCode =
  | "RUNTIME_OPTIONS_INVALID" | "RUNTIME_IDENTITY_REJECTED"
  | "STORAGE_OPEN_FAILED" | "RUNTIME_FAILED" | "RUNTIME_CANCELLED"
  | "RUNTIME_STARTUP_TIMEOUT" | "RUNTIME_CAPABILITY_UNAVAILABLE"
  | "HOST_PROTOCOL_INCOMPATIBLE" | "HOST_MANIFEST_INVALID"
  | "HOST_CAPABILITY_MISSING" | "HOST_COMMAND_MISSING"
  | "HOST_TRANSPORT_UNAVAILABLE" | "HOST_RESPONSE_INVALID"
  | "NOT_FOUND" | "REVISION_CONFLICT" | "CURSOR_INVALID"
  | "STORAGE_CORRUPT" | "STORAGE_UNAVAILABLE" | "SEQUENCE_CONFLICT"
  | "LEASE_HELD" | "LEASE_LOST" | "CLOCK_UNSAFE"
  | "SECURE_CONTENT_UNAVAILABLE" | "AAD_MISMATCH" | "KEY_NOT_FOUND"
  | "PURGE_UNCERTAIN" | "IDEMPOTENCY_CONFLICT"
  | "SHUTDOWN_TIMEOUT" | "SHUTDOWN_INCOMPLETE" | "RUNTIME_NOT_READY"
  | "SCHEMA_NEWER_THAN_RUNTIME" | "SCHEMA_PATH_UNAVAILABLE"
  | "MIGRATION_LEASE_LOST" | "MIGRATION_STEP_FAILED";

export type RuntimeHostErrorRetry =
  | "never" | "same_input" | "after_restart" | "after_capability_change";

export type RuntimeHostErrorRecovery =
  | "fix_input" | "retry_with_current_state" | "upgrade_host"
  | "upgrade_runtime" | "reopen_runtime" | "manual_storage_repair"
  | "reconcile_purge";

export interface RuntimeHostError extends Error {
  readonly code: RuntimeHostErrorCode;
  readonly retry: RuntimeHostErrorRetry;
  readonly recovery: RuntimeHostErrorRecovery;
  readonly safeRef?: string;
  readonly causeRef?: string;
}

export function createRuntimeHostError(
  code: RuntimeHostErrorCode,
  context?: Readonly<{ safeRef?: string; causeRef?: string }>,
): RuntimeHostError;
```

Factory 规则：

- `message === code`；`name === "RuntimeHostError"`。
- `code/retry/recovery` 是 enumerable own data property；只有传入合法值时才增加 enumerable `safeRef` / `causeRef`。
- safe ref 是 1～256 byte safe ASCII，regex `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`。非法 context 不能进入错误；factory 以 `HOST_RESPONSE_INVALID` 的固定 policy 返回安全错误，而不是回显 context。
- `stack` 固定为 non-enumerable `undefined`；不得设置 `cause`，不得保留 context alias；返回对象冻结。
- factory 不执行 retry，也不包装 raw exception/message/stack/path/secret。

本任务用到的 exact policy：

| Code | retry | recovery |
|---|---|---|
| `HOST_PROTOCOL_INCOMPATIBLE` | `never` | `upgrade_host` |
| `HOST_MANIFEST_INVALID` | `never` | `upgrade_host` |
| `HOST_CAPABILITY_MISSING` | `after_capability_change` | `upgrade_host` |
| `HOST_COMMAND_MISSING` | `after_capability_change` | `upgrade_host` |
| `RUNTIME_IDENTITY_REJECTED` | `never` | `reopen_runtime` |
| `HOST_RESPONSE_INVALID` | `after_restart` | `reopen_runtime` |

其余 code 必须按以下固定族映射，供后续任务复用：

- `RUNTIME_OPTIONS_INVALID`、`AAD_MISMATCH`、`CURSOR_INVALID`、`IDEMPOTENCY_CONFLICT` → `never / fix_input`
- `REVISION_CONFLICT`、`SEQUENCE_CONFLICT`、`LEASE_LOST`、`MIGRATION_LEASE_LOST`、`NOT_FOUND`、`KEY_NOT_FOUND` → `never / retry_with_current_state`
- `LEASE_HELD`、`RUNTIME_NOT_READY` → `same_input / retry_with_current_state`
- `STORAGE_UNAVAILABLE`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`CLOCK_UNSAFE`、`SHUTDOWN_INCOMPLETE` → `after_restart / reopen_runtime`
- `HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`SECURE_CONTENT_UNAVAILABLE`、`RUNTIME_CAPABILITY_UNAVAILABLE` → `after_capability_change / upgrade_host`
- `STORAGE_CORRUPT`、`STORAGE_OPEN_FAILED`、`MIGRATION_STEP_FAILED` → `never / manual_storage_repair`
- `SCHEMA_NEWER_THAN_RUNTIME`、`SCHEMA_PATH_UNAVAILABLE` → `never / upgrade_runtime`
- `PURGE_UNCERTAIN` → `never / reconcile_purge`
- `RUNTIME_CANCELLED`、`RUNTIME_STARTUP_TIMEOUT`、`SHUTDOWN_TIMEOUT`、`RUNTIME_FAILED` → `never / reopen_runtime`

### 4.3 Known capability 与 command map

`manifest.ts` 必须把下面映射定义为 copied、递归冻结的 internal source constant。输入/输出均按 UTF-16 code unit 升序；禁止 `localeCompare`。

| Capability | Exact commandIds |
|---|---|
| `clock.monotonic@1` | `plugin:prologue-host\|clock_sample_v1` |
| `secure-content@1` | `plugin:prologue-host\|secure_authorize_use_v1`、`plugin:prologue-host\|secure_destroy_v1`、`plugin:prologue-host\|secure_write_v1` |
| `storage.atomic@1` | `plugin:prologue-host\|atomic_commit_v1`、`plugin:prologue-host\|atomic_get_v1`、`plugin:prologue-host\|atomic_list_v1` |
| `storage.journal@1` | `plugin:prologue-host\|journal_append_v1`、`plugin:prologue-host\|journal_read_v1` |
| `storage.lease@1` | `plugin:prologue-host\|lease_acquire_v1`、`plugin:prologue-host\|lease_release_v1`、`plugin:prologue-host\|lease_renew_v1` |
| `storage.schema-migration@1` | `plugin:prologue-host\|schema_apply_v1`、`plugin:prologue-host\|schema_inspect_v1` |

`plugin:prologue-host|handshake_v1` 是 bootstrap command，不得出现在任何 capability row。完整生产 ACL 后续共有 15 个 command：1 handshake + 上表 14 个业务/clock command。

已知 manifest capability 只允许上面 6 个 ID，major 必须为 `1`，minor 为 `0..65535`。某个 capability 可以整行缺失；一旦出现，command set 必须完全符合映射：

- duplicate、extra、cross-capability reuse 或 bootstrap command → `HOST_MANIFEST_INVALID`；
- 已知 capability row 缺 command → `HOST_COMMAND_MISSING`；
- unknown manifest row → `HOST_MANIFEST_INVALID`；
- unknown required request 或 required row 缺失/版本不足 → `HOST_CAPABILITY_MISSING`；
- unknown/absent optional request 不失败，也不出现在 accepted manifest truth 中。

版本满足规则不留给执行者推断：已知 `...@1` request 的 `minMajor` 必须 exact `1`；required request 只有在 manifest 同 ID row 的 `major=1` 且 `minor >= minMinor` 时满足。unknown required 一律 missing。known optional 若缺 row、`minMajor != 1` 或 minor 不足，只保持 unavailable，不使握手失败；它不能触发降级、别名或合成 capability。

### 4.4 Closed validation

所有 object 必须是 `Object.prototype` 的 plain object，own keys exact；拒绝 array、class instance、`null`、symbol key、inherited key、accessor、Proxy trap 异常、missing/extra key、coercion 和 trim 后才合法的值。Validator 不得读取 accessor value；捕获底层异常后只抛稳定错误。

基础值：

- capability ID：1～128 byte，regex `^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:@[1-9][0-9]*)?$`；
- version number：integer `0..65535`；manifest schema exact `1`；protocol major exact `1`；
- `hostInstanceId`、`attestationRef`、owner/runtime/proof 与 clock fingerprint：1～256 byte safe ASCII，regex `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`；
- digest：exact lowercase `sha256:<64 hex>`；
- `clientHandshakeNonce`：无 padding RFC 4648 base64url，exact 43 ASCII chars，decode 后 exact 32 bytes，重新编码必须相同；
- `wallTimeMs` / `monotonicMs`：integer `0..Number.MAX_SAFE_INTEGER`；
- platform：`macos | windows | linux`；
- code-unit sort：逐 UTF-16 code unit 比较；不得依赖 locale。

`HostHandshakeRequest` exact 规则：

- `clientProtocol.min` 必须 exact `{major:1, minor:0}`；`max.major=1`，`max.minor=0..65535`。
- `app` 必须调用 WO-001 的 `validateAppIdentity`，不能复制 App validator。
- required entry 必须 `required=true`；optional entry 必须 `required=false`。
- 两组分别按 ID 规范化；组内 duplicate 或跨组同 ID 拒绝为 `RUNTIME_OPTIONS_INVALID`。
- Host manifest minor 大于 client max minor 时为 `HOST_PROTOCOL_INCOMPATIBLE`。

### 4.5 Canonical bytes 与 digest

`manifest.ts` 必须 source-export 以下 internal seams，供后续 MemoryHost/Tauri conformance 复用，但 package entrypoint 不得导出：

```ts
export function deriveHostManifestDigest(input: unknown): `sha256:${string}`;
export function deriveHostNegotiatedDigest(input: unknown): `sha256:${string}`;
export function validateHostManifest(input: unknown): Readonly<HostCapabilityManifest>;
export function validateHostHandshakeReceipt(input: unknown): Readonly<{
  verifiedHostIdentity: import("../kernel/identity.js").VerifiedHostIdentity;
  manifest: HostCapabilityManifest;
  clockBaseline: ClockReading;
  negotiatedDigest: `sha256:${string}`;
}>;
```

实现文件必须用 `import type { VerifiedHostIdentity } from "../kernel/identity.js"`，返回该唯一类型；不得在任何 Host 文件声明同形 interface/type，也不得提供独立 `createVerifiedHostIdentity` mint function。

`deriveHostManifestDigest` 的 input 是 manifest 去掉 `manifestDigest` 后的 exact closed object。capabilities 与 commandIds 先规范化，再按以下固定 key 顺序生成单行、无空白 UTF-8：

```text
UTF8("prologue-host-manifest-v1\0" +
  "{\"schemaVersion\":1," +
   "\"protocol\":{\"major\":1,\"minor\":" + minor + "}," +
   "\"hostInstanceId\":" + JSON.stringify(hostInstanceId) + "," +
   "\"platform\":" + JSON.stringify(platform) + "," +
   "\"capabilities\":[" + canonicalCapabilityRows + "]," +
   "\"attestationRef\":" + JSON.stringify(attestationRef) + "}")
```

每个 row 固定为：

```text
{"id":<JSON string>,"major":<integer>,"minor":<integer>,"commandIds":[<JSON strings>]}
```

`deriveHostNegotiatedDigest` 的 input exact 为 `{request, identityProof, hostInstanceId, attestationRef, manifestDigest}`，按下面固定顺序生成：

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

上面换行仅用于阅读；实际 JSON 必须单行、无空格。只能对 individual string 使用 `JSON.stringify`；禁止把 caller object 直接交给 generic serializer 来决定 key order。必须从 `../kernel/sha256.js` 导入 accepted 同步 browser-safe SHA-256；生产源码不得复制算法、导入 `node:crypto` 或使用异步 WebCrypto 改变 validator signature。

### 4.6 Validator 控制顺序

`validateHostManifest`：

1. closed-shape 验证 outer/protocol/capability row/command array；
2. 验证基础值、known capability、duplicate 和 command ownership；
3. code-unit sort copied rows/commands；
4. 重算 manifest digest 并 exact 比对；
5. 返回全新递归冻结 manifest，不保留任何 input array/object alias。

`validateHostHandshakeReceipt({request, receipt})`：

1. closed 验证 outer exact `{request,receipt}`；
2. 完整验证并复制 request，包括调用 `validateAppIdentity`；
3. 调用 `validateHostManifest`；
4. 验证 protocol intersection；
5. 验证 required/optional capability 与 exact command 结果；
6. 验证 identity proof、nonce shape、Host/attestation ref 与 clock baseline；
7. 用规范化 request、receipt identity、manifest host/attestation/digest 重算 negotiated digest；
8. digest exact 一致后，才从 receipt 四字段构造 copied/frozen `VerifiedHostIdentity`；
9. 返回 copied、递归冻结的 `{verifiedHostIdentity,manifest,clockBaseline,negotiatedDigest}`。

注意：本 validator 证明的是 receipt 内部各字段被同一个 digest 绑定。它没有 adapter 本地 expected nonce，也不验证 HMAC，因此不能声称真实 caller/OS authentication。后续 Tauri adapter 必须在调用本 validator 前后额外比对自己生成的 nonce，并负责 transport trust 与 quarantine。

## 5. Contract

### CTR-ITEM-02-002

- **Surface：** `PrologueHost.handshake`、Host/Storage Port types、internal `validateHostManifest` / `validateHostHandshakeReceipt`；`createTauriHost` 仍由后续 Tauri adapter 实现。
- **输入 / 输出：** 输入是 closed `HostHandshakeRequest` 与不可信 `HostHandshakeReceipt`；按 protocol → manifest → capability/command → identity/attestation/digest → clock 顺序验证，只在全部通过后返回 copied/deep-frozen `VerifiedHostIdentity`、manifest、clock baseline 与 negotiated digest。`ExactRef` / `OwnerScope` 在 `contract.ts` 唯一定义；`VerifiedHostIdentity` type-import WO-001 唯一类型。
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`HOST_PROTOCOL_INCOMPATIBLE`、`HOST_MANIFEST_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`RUNTIME_IDENTITY_REJECTED`、`HOST_RESPONSE_INVALID`，均使用 `errors.ts` 固定 retry/recovery policy 且不泄露 raw input/cause。
- **Mock / 消费方：** MemoryHost、Tauri Host、Runtime lifecycle、Atomic/Journal/Lease/SecureContent/Schema Port，以及 ITEM-03/04/06 等 `ExactRef` / `OwnerScope` consumers；Mock 可证明协议 parity，不能证明 Tauri/Keychain/OS authentication。
- **版本：** Host protocol major `1`、manifest schema `1`；canonical bytes、capability-command map、nonce/proof binding、error policy、public Port/type shape 或 export boundary 变化必须 contract review。

本 WO 实现 `CTR-ITEM-02-002` 的 pure TypeScript 部分：

- protocol major `1`；manifest/wire schema `1`；client range `[1.0, 1.x]`；
- manifest/capability/command/canonical digest 是 closed contract；
- same input 是否幂等、新 adapter 是否换 nonce、真实 proof 是否有效，由 Host adapter 实现；本任务不建 adapter state；
- output 的 `VerifiedHostIdentity` 只能交给 `finalizeRuntimeIdentity`，不能从 public package surface mint；
- `ExactRef` / `OwnerScope` 是这里的唯一公共基础类型 source；public commands 不接受 owner override。

错误的第一分类规则：

| Failure | Exact error |
|---|---|
| invalid internally-authored request/App/duplicate request ID | `RUNTIME_OPTIONS_INVALID` |
| protocol major/minor range 不兼容 | `HOST_PROTOCOL_INCOMPATIBLE` |
| manifest shape/schema/digest/unknown row/duplicate/extra/reuse | `HOST_MANIFEST_INVALID` |
| required capability absent/unknown/version insufficient | `HOST_CAPABILITY_MISSING` |
| present known capability missing exact command | `HOST_COMMAND_MISSING` |
| identity/proof/attestation/manifest-negotiation binding mismatch | `RUNTIME_IDENTITY_REJECTED` |
| nonce shape或 clock baseline 非法 | `HOST_RESPONSE_INVALID` |

任一 failure 都不得返回 partial manifest 或 identity，不得在 error/log 中出现 input、App metadata、nonce、proof、command、绝对路径或 raw cause。

## 6. 行为与边界

- 验证全部成功前，没有 `VerifiedHostIdentity` 可观察。
- 输入排序差异可以规范化；duplicate 不是排序问题，必须拒绝。
- optional 缺失只是 unavailable，不使用更低版本、别名 command、额外 capability 或 fake fallback。
- 调用后修改 request、receipt、nested arrays、manifest、clock 或 proof，不能改变返回结果。
- 返回的 outer、manifest、protocol、capability row、command array、identity 和 clock 全部 `Object.isFrozen(...) === true`。
- accessor/Proxy 抛出的 raw error 只能被归一为稳定错误；validator 不读取 accessor getter。
- digest mismatch 不尝试修复、重签或采用 candidate 提供的 digest。
- 纯校验没有外部副作用，失败不需要 rollback；恢复方式只由稳定 error policy 表达。
- MemoryHost receipt 即使通过结构/digest validator，仍不等于 Tauri、Keychain、sandbox 或 OS authentication 证据。
- custom `PrologueHost` 是调用方提供的 trust boundary；SDK 不为其声明升级 security strength。

## 7. 验收

### 唯一允许修改

- `packages/sdk/src/host/contract.ts`
- `packages/sdk/src/host/errors.ts`
- `packages/sdk/src/host/manifest.ts`
- `packages/sdk/test/fixtures/item-02/host-handshake-v1.json`
- `packages/sdk/test/item-02/handshake.test.ts`

不得修改 `identity.ts`、package entrypoint、package.json、lockfile、其他测试、任何 docs、Rust/Tauri、storage implementation 或其他 Item 文件。不得新增第六个文件。

### Fixture / oracle

`host-handshake-v1.json` 必须是手写 schema `1` fixture，顶层 exact keys：

```text
schemaVersion, fixtureId, validCase, negativeCases
```

- `fixtureId = "FX-ITEM-02-001"`。
- `validCase` exact keys：`request,receipt,manifestPreimage,manifestDigest,negotiatedPreimage,negotiatedDigest,verifiedHostIdentity`。
- 两个 preimage 使用 JSON escaped `\u0000` 表示 NUL，解析后必须逐 byte 等于 canonical input；digest 是预先写入的 lowercase SHA-256 oracle。
- `negativeCases` 按 `caseId` code-unit 严格递增；每 row exact `{caseId,mutation,expectedCode}`。
- 测试通过显式 closed `mutation` union 构造攻击输入，禁止任意 JSON path/eval/generic patch。
- fixture 不含 secret、真实 owner、真实 nonce、系统信息、绝对路径或运行时生成时间。

至少包含以下 22 个稳定验收案例：

| Case | Trigger | Expected |
|---|---|---|
| `CASE-01` | valid request + receipt | exact four-field identity、normalized manifest/clock、oracle digests，全递归冻结 |
| `CASE-02` | manifest capability/command 输入顺序变化 | 同一 canonical digest 和 normalized output |
| `CASE-03` | Host protocol major `0` / `2` | `HOST_PROTOCOL_INCOMPATIBLE` |
| `CASE-04` | Host minor 大于 client max | `HOST_PROTOCOL_INCOMPATIBLE` |
| `CASE-05` | duplicate capability or command | `HOST_MANIFEST_INVALID` |
| `CASE-06` | unknown manifest capability | `HOST_MANIFEST_INVALID` |
| `CASE-07` | extra known command or bootstrap command in row | `HOST_MANIFEST_INVALID` |
| `CASE-08` | command reused across capability rows | `HOST_MANIFEST_INVALID` |
| `CASE-09` | known row missing exact command | `HOST_COMMAND_MISSING` |
| `CASE-10` | required capability absent | `HOST_CAPABILITY_MISSING` |
| `CASE-11` | unknown required capability | `HOST_CAPABILITY_MISSING` |
| `CASE-12` | required capability version insufficient | `HOST_CAPABILITY_MISSING` |
| `CASE-13` | unknown/absent optional request | accepted without fallback or added manifest row |
| `CASE-14` | required flag wrong, request duplicate/cross-group duplicate | `RUNTIME_OPTIONS_INVALID` |
| `CASE-15` | owner/runtime/proof/host/attestation 单字段改变 | `RUNTIME_IDENTITY_REJECTED` |
| `CASE-16` | manifest digest mismatch | `HOST_MANIFEST_INVALID` |
| `CASE-17` | negotiated digest mismatch | `RUNTIME_IDENTITY_REJECTED` |
| `CASE-18` | nonce padding、wrong alphabet、42/44 chars、decoded length != 32 | `HOST_RESPONSE_INVALID` |
| `CASE-19` | negative/fraction/non-finite/unsafe clock 或 unsafe fingerprint | `HOST_RESPONSE_INVALID` |
| `CASE-20` | outer/nested missing/extra/symbol/inherited/accessor/class/array | exact stable error，getter 不执行且无 raw cause |
| `CASE-21` | 成功后 mutate 所有 source object/array | output byte-equivalent 且 frozen/no alias |
| `CASE-22` | error factory 含 raw Error/path/secret 或非法 safe ref | message/code/policy 安全且无 cause/stack/input leak |

测试中的 digest oracle必须使用 Node test-only `node:crypto` 或 fixture 预写 bytes 交叉验证；不能调用 candidate 的 derive function 来证明 candidate 自己正确。生产 `manifest.ts` 仍禁止 `node:crypto`。

### Definition of Done

- [x] `ExactRef`、`OwnerScope` 只在 `contract.ts` 定义；Host 文件不重复 `VerifiedHostIdentity`。
- [x] `contract.ts` 的所有 exact type shape 可独立 typecheck，未增加 public package subpath或 deep import 要求。
- [x] safe error factory 覆盖完整 code policy，并通过 redaction/freeze 测试。
- [x] manifest 与 negotiated digest 对手写 preimage/oracle 逐 byte 一致。
- [x] 22 个案例全部有明确 assertion；失败时没有 partial identity、alias、raw cause 或 security overclaim。
- [x] diff 只有 5 个 allowlist 文件；无 lockfile、generated output、artifact/evidence 目录。

### 必跑命令

`VAL-ITEM-02-010`（只验收本 WO，不依赖未来 Item02 测试）：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/handshake.test.ts"]
timeout: 120s
expected exit: 0
```

## 8. 失败与恢复

- 开工时若 WO-001 的 identity 或唯一 `kernel/sha256.ts` 产物缺失、未验收或 symbol 与本 WO 不同：零产品写入，报告 `contract_review_required`。
- 若实现需要修改 `identity.ts`、新增 shared utility 文件、改变五文件 owner 或改变 public/Port type：停止，不扩大 allowlist。
- 若 accepted synchronous browser-safe digest 无法从 `kernel/sha256.ts` 消费：停止并请求设计调整；不得在 `manifest.ts` 复制算法、偷偷引入 Node runtime dependency或新增 dependency/lockfile。
- 测试失败时修实现或 test construction；不得删除案例、改 oracle、放宽 validator 或把错误改为 generic throw。
- 本任务无外部副作用；不存在自动 retry、部分提交、crash replay 或 reconciliation。
- 发现真实 Tauri authentication、nonce collision、IPC 或 quarantine 需求时留给其 owner，不在本任务造假实现。

## 9. 开工顺序

1. 确认页首 `设计状态=ready`、`执行状态=ready`，并读取 WO-001 已验收的 `identity.ts` exports。
2. 先实现 `contract.ts` 的唯一类型面，再实现 `errors.ts` 的完整 policy/factory。
3. 在 `manifest.ts` 实现 known command map、closed readers、canonical digest、manifest validator、receipt validator；最后才构造 identity。
4. 手写 fixture canonical preimage/digest，完成独立 oracle 和 22-case focused test。
5. 运行必跑命令并检查 diff 只含五条 allowlist path。
6. 交付时只报告：改动文件、测试命令结果、尚未解决的 Contract 冲突；不生成额外 evidence/artifact/manifest。
