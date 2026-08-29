# ITEM-04 Session Operation Resource Contracts

Contract version：`1.0.0-rc.29`；Session core schema `1`；Session repository codec `1`；operation/attempt schema `1`；Operation stored aggregate/command preimage `1`（`CTR-ITEM-04-122`只纠正同schema projection owner，不升版）；prepared-Attempt retry failure projection `1`；existing Operation terminal replay projection仍为accepted `1`且DTO/bytes/exact key set不变，不证明hidden retry/final flags；event envelope/cursor/payload registry `1`；event source union additive minor；event subscription/queue policy `1`；resource manifest/index/command `1`；resource internal input/prerequisite Port `2`；resource use-guard/batch-guard preimage `1`（算法已冻，字面 hex 待 `WO-ITEM-04-007-B` `BLOCK-04-007-B-01`）；retention-control `1`；purge-ledger `1`；GC-cursor `1`；recovery observation/classification/status/preimage `1`；Recovery module-core topology `1`；Directory extension topology `1`。

## Public state 与 refs

```ts
export type SessionState = "active" | "archived" | "purging" | "purged"; // P0 Domain classifySessionStateV1({ state })；未知字面 SESSION_INVALID
export type SessionPersistence = "ephemeral" | "encrypted"; // P0 Domain classifySessionPersistenceV1({ persistence })；未知字面 SESSION_INVALID
export type OperationState =
  | "prepared" | "running" | "completed" | "failed" | "cancelled"
  | "reconciliation_required";
export type AttemptState =
  | "prepared" | "dispatched" | "receiving" | "committed"
  | "failed" | "cancelled" | "unknown"; // P0 Domain classifyAttemptStateV1({ state })；unknown 合法；其余未知字面 OPERATION_INVALID
export type ResultResourceKind = "text" | "binary" | "json" | "multimodal" | "evidence"; // P0 Domain classifyResultResourceKindV1({ kind })；未知字面 RESOURCE_INVALID
export type ResultResourceUsePurpose = "model-input" | "function-input" | "tool-input" | "artifact-read" | "export"; // P0 Domain classifyResultResourceUsePurposeV1({ purpose })；未知字面 RESOURCE_INVALID

export interface OperationHandle<T> {
  readonly ref: ExactRef<"operation">;
  snapshot(): Promise<OperationSnapshot>;
  events(input?: Readonly<{ readonly after?: EventCursor; readonly bufferLimit?: number; readonly signal?: AbortSignal }>):
    CanonicalEventSubscription;
  result(): Promise<TerminalResult<T>>;
  cancel(input: { readonly expectedRevision: number; readonly idempotencyKey: string; readonly reasonCode?: string }):
    Promise<OperationSnapshot>;
}
```

### Operation ExactRef value owner

Shared `ExactRef<K>` / `OwnerScope` 的结构类型与generic value grammar/decoder只由Kernel core拥有；`host/contract.ts`仅有type-only compatibility re-export，ITEM-04 Domain不得通过该兼容路径依赖Host，也不得重复声明。`packages/sdk/src/session/core/domain/operation-ref.ts`只拥有`ExactRef<"operation">`的Operation-specific frozen verdict seam，必须委托`packages/sdk/src/kernel/core/index.ts#decodeExactRefV1`，source exports恰好为：

```ts
export type OperationRefValidationResult =
  | Readonly<{ readonly status: "valid"; readonly ref: ExactRef<"operation"> }>
  | Readonly<{ readonly status: "invalid" }>;

export function validateOperationRef(input: unknown): OperationRefValidationResult;
```

validator 是 pure、同步、non-throwing seam；任意 Proxy/descriptor trap异常也只能返回 frozen `{status:"invalid"}`。valid input 必须是 prototype exact `Object.prototype` 的 plain object，own enumerable data keys 恰好按语义为 `kind,id,revision`；拒绝 missing/extra/symbol/inherited/accessor/class/array/Proxy/coercion。`kind` exact 为 `operation`。`id` 是 UTF-8 1～256 bytes 的 safe ASCII，regex exact `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`，不 trim，拒绝 slash、backslash、whitespace、control 与 Unicode。`revision` 是 primitive integer `1..2147483647` 且 `!Object.is(revision,-0)`；`0` 只可用于 create command expected revision，永远不是 exact resource ref revision。

valid verdict、nested ref 与 invalid verdict 都必须 fresh copied、递归 frozen、无 caller alias。validator 不读取 clock/random/path/environment，不验证 owner/existence/state，不创建 error；consumer 自己把 invalid verdict映射到其 owner 的 safe input error。ITEM-02 lifecycle gate固定映射 `RUNTIME_OPTIONS_INVALID` 且 active set零变化；ITEM-04 command/query fixed映射其 public input validation policy。ref比较/排序只按 `kind,id,revision`，string 使用逐 UTF-16 code unit `<`/`>`，revision numeric；禁止 delimiter key 与 `localeCompare`。

```ts
export interface SessionSnapshot {
  readonly ref: ExactRef<"session">;
  readonly state: Exclude<SessionState, "purged">;
  readonly persistence: SessionPersistence;
  readonly title?: string;
  readonly tags: readonly string[];
  readonly favorite: boolean;
  readonly metadataFingerprint: `sha256:${string}`;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly keyScopeRef?: ExactRef<"secure-content">;
}

export interface SessionCreateInput {
  readonly sessionId: string;
  readonly persistence: "ephemeral" | "encrypted";
  readonly idempotencyKey: string;
}

/** P1 S-09 metadata mutation surface；P0 Session CRUD 不依赖此输入。 */
export interface SessionUpdateInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly title?: string | null;
  readonly tags?: readonly string[];
  readonly favorite?: boolean;
  readonly idempotencyKey: string;
}

export interface SessionArchiveInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly targetState: "active" | "archived";
  readonly idempotencyKey: string;
}

export interface SessionPurgePreviewInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
}

export interface SessionPurgePreview {
  readonly ref: ExactRef<"session">;
  readonly operationCount: number;
  readonly resourceCount: number;
  readonly encryptedContentCount: number;
  readonly keyDestructionRequired: boolean;
  readonly impactDigest: string;
  readonly expiresAtMs: number;
}

export interface SessionPurgeInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly expectedImpactDigest: string;
  readonly idempotencyKey: string;
}

export interface SessionPurgeReceipt {
  readonly ref: ExactRef<"session">;
  readonly keyDestroyed: boolean;
  readonly ciphertextCleanup: "pending" | "complete";
  readonly resourceCount: number;
  /** Host purge ledger 中的有界安全 manifest；不依赖已销毁的 Session content key。 */
  readonly purgeManifestRef: ExactRef<"purge-manifest">;
  readonly impactDigest: string;
  readonly commandFingerprint: string;
  readonly idempotencyReplay: boolean;
}

export interface SessionMutationReceipt {
  readonly ref: ExactRef<"session">;
  readonly state: "active" | "archived" | "purging" | "purged";
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly idempotencyReplay: boolean;
}

export interface SessionListInput {
  readonly states?: readonly SessionState[];
  readonly persistence?: SessionPersistence;
  readonly limit: number;
  readonly cursor?: string;
}

export interface SessionDirectoryEntry {
  readonly ref: ExactRef<"session">;
  readonly state: Exclude<SessionState, "purged">;
  readonly persistence: SessionPersistence;
  readonly safeTitle?: string;
  /** P1 S-09 projection；P0 core directory returns []/false and does not filter on them. */
  readonly tags: readonly string[];
  readonly favorite: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly lastActivityAtMs: number;
  readonly operationCounts: Readonly<{
    active: number;
    terminal: number;
    reconciliationRequired: number;
  }>;
}

export interface SessionDirectoryInput {
  readonly states?: readonly Exclude<SessionState, "purged">[];
  readonly persistence?: SessionPersistence;
  /** P1 S-09 filters；unsupported before the P1 extension is installed. */
  readonly tagsAny?: readonly string[];
  readonly favorite?: boolean;
  readonly updatedAfterMs?: number;
  readonly sort: "updated_desc" | "created_desc";
  readonly limit: number;
  readonly cursor?: string;
}
```

Source ownership必须区分：`SessionSnapshot`（以及`SessionState` / `SessionPersistence`）唯一来自`packages/sdk/src/session/core/domain/session-lifecycle.ts`；`SessionCreateInput`、`SessionArchiveInput`、`SessionMutationReceipt`当前唯一在`packages/sdk/src/session/core/application/session-service.ts`声明并source-export，Domain不得声明或转出它们。WO-ITEM-04-002历史验收时的flat service path只保留为历史事实，不再是current owner。current service在这些public-shaped types中只type-import`SessionSnapshot`；create persistence与mutation state union按上文inline冻结，避免为这三个Application contracts制造第二Domain owner。未来public facade只re-export accepted source type，不复制interface。

### Session core domain source

`packages/sdk/src/session/core/domain/session-lifecycle.ts`是Session core identity/state、narrow key-destruction proof与P0 default metadata projection的唯一source owner。它从ITEM-02 accepted Kernel identity seam type-import`RuntimeIdentity`、`ExactRef`、`OwnerScope`，并只调用accepted`validateAppIdentity`、`deriveOwnerNamespaceDigest`、`sha256Digest`；不得import`SecureContentDestroyReceipt`、Store、SecureContent boundary、Clock、Host、Port、Application或adapter，也不得声明第二identity/ref/hash/error factory。source exports exact为：

```ts
export interface SessionCoreRecord {
  readonly schemaVersion: 1;
  readonly owner: OwnerScope;
  readonly ownerNamespaceDigest: `sha256:${string}`;
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  readonly persistence: SessionPersistence;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
  readonly keyScopeRef?: ExactRef<"secure-content">;
}

export interface CreateSessionCoreInput {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly sessionId: string;
  readonly persistence: SessionPersistence;
  readonly createdAtMs: number;
  readonly keyScopeRef?: ExactRef<"secure-content">;
}

export interface SessionKeyDestructionProof {
  readonly ref: ExactRef<"secure-content">;
  readonly keyDestroyed: true;
}

export type SessionKeyDisposition =
  | Readonly<{ readonly kind: "not-required" }>
  | Readonly<{ readonly kind: "destroyed"; readonly proof: SessionKeyDestructionProof }>
  | Readonly<{ readonly kind: "unknown" }>;

export type SessionStateCommand =
  | Readonly<{ readonly kind: "set-archive-state"; readonly targetState: "active" | "archived" }>
  | Readonly<{ readonly kind: "begin-purge" }>
  | Readonly<{ readonly kind: "finish-purge"; readonly keyDisposition: SessionKeyDisposition }>;

export interface TransitionSessionCoreInput {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly record: SessionCoreRecord;
  readonly expectedRevision: number;
  readonly command: SessionStateCommand;
  readonly updatedAtMs: number;
}

export interface ProjectP0SessionSnapshotInput {
  readonly runtimeIdentity: RuntimeIdentity;
  readonly record: SessionCoreRecord;
}

export type SessionDomainErrorCode =
  | "SESSION_INVALID" | "SESSION_NOT_FOUND" | "REVISION_CONFLICT"
  | "INVALID_TRANSITION" | "PURGE_UNCERTAIN";

export type SessionDomainResult<T> =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<T> }>
  | Readonly<{ readonly status: "error"; readonly code: Exclude<SessionDomainErrorCode, "REVISION_CONFLICT"> }>
  | Readonly<{ readonly status: "error"; readonly code: "REVISION_CONFLICT"; readonly currentRevision: number }>;

export function createSessionCore(input: unknown): SessionDomainResult<SessionCoreRecord>;
export function transitionSessionCore(input: unknown): SessionDomainResult<SessionCoreRecord>;
export function projectP0SessionSnapshot(input: unknown): SessionDomainResult<SessionSnapshot>;
```

`SessionState`、`SessionPersistence`、`SessionSnapshot` 是未来 public facade 的唯一 source types，但本 Action 不改 package entrypoint；其余 symbol 永远 internal。三个函数均 pure、同步、non-throwing，返回 fresh recursively frozen verdict/value且不保留 caller alias。`unknown` boundary 只接受 prototype exact `Object.prototype`、exact own enumerable data keys；拒绝 missing/extra/symbol/inherited/accessor/class/array/Proxy/coercion/explicit-undefined optional。

Session ID 与 SecureContent ref ID 使用 exact safe ASCII `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`、UTF-8 `1..256` bytes；revision 是 integer `1..2147483647` 且拒绝 negative zero；time 是 integer `0..Number.MAX_SAFE_INTEGER`。Runtime identity 必须是 closed accepted shape，nested App 通过 `validateAppIdentity`，owner namespace 必须等于 `deriveOwnerNamespaceDigest({appId,ownerSubjectId})`；record 不保存 `runtimeInstanceId`，所以同 app+owner restart 不改变 Session owner。任何 Host authentication claim仍只属于 ITEM-02 handshake。

create 固定生成 `state="active"`、Session revision `1`、`createdAtMs=updatedAtMs`。`encrypted` 必须有 exact `keyScopeRef`，`ephemeral` 必须没有该 property。pure transition 是待提交 proposal，不是 CAS receipt：先 closed validation与owner binding，再比较 `expectedRevision`，最后执行下表并使 Session ref revision exact `+1`、`updatedAtMs >= previous.updatedAtMs`；所有 owner/core/metadata外字段保持不变：

| From | Command | To / error |
|---|---|---|
| `active` | `set-archive-state(archived)` | `archived` |
| `archived` | `set-archive-state(active)` | `active` |
| `active` / `archived` | `begin-purge` | `purging` |
| `purging` ephemeral | `finish-purge(not-required)` | `purged` |
| `purging` encrypted | `finish-purge(destroyed)` with proof exact same key kind/id, proof revision `keyScopeRef.revision+1` and literal `keyDestroyed=true` | `purged`；clear `keyScopeRef`；proof不进入persisted record |
| `purging` encrypted | `finish-purge(unknown)` or well-shaped proof that cannot prove destruction | unchanged + `PURGE_UNCERTAIN` |
| any other pair, including same-target archive/restore or any transition from `purged` | — | unchanged + `INVALID_TRANSITION` |

Owner mismatch returns only `SESSION_NOT_FOUND`；CAS mismatch returns only frozen `{status:"error",code:"REVISION_CONFLICT",currentRevision}`；malformed shape/value, timestamp regression, revision exhaustion or persistence/key contradiction returns `SESSION_INVALID`。No error verdict includes title, key ref, owner, absolute path, raw cause or record contents。

P0 projection only accepts owner-matched non-purged record and fixes title property absent, fresh frozen `tags=[]`, `favorite=false` and:

```text
sha256(UTF8("prologue-session-metadata-v1\0" +
  "{\"title\":null,\"tags\":[],\"favorite\":false}"))
= sha256:000b2414d77bc1d9ff7d82471b20cbf96463b73b57a435735ca23d8904270ee5
```

P1 metadata normalization/mutation remains exclusively CTR-ITEM-04-012 / ACT-ITEM-04-012-B and must compose over `SessionCoreRecord` rather than modify this P0 default projector。

### Session application / repository source boundary

ACT-ITEM-04-002/002-A 的accepted行为在current topology中由四个owner承载：`packages/sdk/src/session/core/application/session-service.ts`唯一拥有Application控制顺序与service types；`packages/sdk/src/session/core/ports/session-repository.ts`唯一拥有semantic records/八方法repository Port；`packages/sdk/src/session/core/ports/session-effects.ts`唯一拥有窄Effects Port；`packages/sdk/src/session/adapters/atomic-session-repository.ts`唯一拥有Atomic factory、三codec、Store映射、durable relation与Host/Storage错误映射。旧flat Application/Ports路径只保留在accepted WO历史记录中，不再是current owner，也不提供shim。

Application与semantic Ports只消费上述pure core，不修改或复制identity/ref/hash/transition。service factory exact依赖是 verified `RuntimeIdentity`、typed `SessionRepository`、同领域 `SessionEffectsPort`；caller command没有owner/time/key bytes/key ref/Host receipt输入。`SessionEffectsPort/1` 只定义 `sampleClock(): unknown`、`provisionSessionKeyScope({owner,aad,idempotencyKey}): Promise<unknown>`、`destroySessionKeyScope({owner,ref,expectedRevision,idempotencyKey}): Promise<unknown>`；它只 type-import kernel identity，不 import/re-export Host Contract/receipt/error，不定义 Clock/Host/error 第二 owner，不提供 raw/generic invoke、`write`、`authorizeUse` 或 `fail(code)`。Application继续自己完成 clock/receipt closed validation、dispatch fence、narrow proof 与 error mapping；稳定 runtime error只从 ITEM-02 accepted `kernel/runtime-error.ts` owner消费。future composition 负责用 accepted Host Clock/SecureContent 实现该窄 Port，本 Item不扩大 public/package surface。Atomic adapter factory只接受Runtime identity + `AtomicStorePort`并封装owner，使用exact三个kind/codec：`session.core/prologue.session.core@1`、`session.command/prologue.session.command@1`、`session.create-claim/prologue.session.create-claim@1`。Session envelope revision必须等于core ref revision；owner digest必须等于Runtime namespace；关系或codec round-trip异常为`STORAGE_CORRUPT`。

新command先按owner+raw idempotency key派生opaque command ID，再核对绑定kind/session/revision/persistence/target的canonical SHA-256 fingerprint；raw key不存储/返回。command/claim rows full-retained并通过AtomicStore CAS推进monotonic stage；Session current truth仍只有`session.core`。create claim有两个独立durable CAS：`session-store:<commandId>:claim` 用于absent/revision 0 → reserved/revision 1，`session-store:<commandId>:claim:committed` 用于reserved/revision 1 → committed/revision 2；两者各自拥有fresh Atomic fingerprint与full-retained ledger entry。`getCreateClaim`只返raw row，禁止根据Session或command合成committed。同service mutation FIFO single-writer，跨Runtime/process由claim/CAS linearize，禁止last-write-wins或silent rebase。new command只采一次accepted Clock reading并持久化；replay/recovery复用reading且Clock call=0，continuity rollback/fingerprint漂移fail closed。

ACT-ITEM-04-002 的所有 Atomic `StoreCommit` 都是lease-less union branch，不含`leaseKey/leaseFence`；对应 receipt own keys中也必须没有`leaseFence`。receipt presence必须与commit input exact匹配，因此本 repository 收到任意present `leaseFence`（包括合法nonnegative bigint）都视为`STORAGE_CORRUPT`并在下一effect前停止；这不改变其他Item使用leaseful Atomic commit的通用Contract。

Session Application `get(ExactRef<"session">)` 是exact identity read，不是latest query。closed ref后先owner-bound read/codec validation；missing、foreign owner或internal purged统一`SESSION_NOT_FOUND`；可见non-purged current revision不等返回`REVISION_CONFLICT(currentRevision)`；只有revision exact才返回byte-equivalent ref的snapshot。get不读command/claim、不调Clock/Host、不commit，绝不对stale ref返回latest。

Command row的所有已durable facts只增不改。每个allowed stage edge只能写入该edge唯一新fact；base identity/acceptedClock、既有key ref/digest、full destroy receipt、proposal、result ref/state/digest必须canonical byte-equivalent保留。允许新增proposal的edge必须在commit前以accepted `createSessionCore/transitionSessionCore`、Runtime owner、command acceptedClock和当时exact current Session重算，并要求整个`SessionStoredRecord` canonical byte-equivalent；shape、state或ref局部相等不够。encrypted finish dispatch写入的key ref必须canonical exact等于current purging Session key。proposal wrapper的acceptedClock必须exact等于command acceptedClock，core owner/ref/createdAt/updatedAt/persistence/state/key任一漂移均`STORAGE_CORRUPT`且零commit。non-create `changedFieldsDigest`在decode/reserve/advance均从proposal state与“encrypted finish是否clear key ref”重算，不接受仅grammar合法的forged digest。合法stage下的fact rewrite、cross-row relation漂移与stage跳转同样为`STORAGE_CORRUPT`且零commit。

Encrypted create通过 `SessionEffectsPort.provisionSessionKeyScope` 消费 CTR-ITEM-02-005 accepted additive Host operation；future adapter固定绑定 `purpose="session"`，Application/caller不能选择 purpose。Host内部生成key，JS永不接收/提供key bytes。service在effect call前写dispatch fence，raw receipt后在Application做与原Contract相同的exact validation并写command fact，再用ref调用pure create；response loss只允许caller显式same-key replay。Purge exact两阶段：active/archived→purging先CAS；encrypted finish先durable destroy-dispatch fence，再通过 `destroySessionKeyScope` 调用existing Host destroy。Application对raw receipt再次exact确认 ref kind/id/current key/revision +1/`keyDestroyed===true`，才 fresh copy/freeze `{ref,keyDestroyed:true}` 为 `SessionKeyDestructionProof`并交 pure Domain。Host receipt的 `cleanup`、`idempotencyKey`与完整 receipt永不进入Domain；不能证明则映射`unknown`，Session保持purging+`PURGE_UNCERTAIN`，无startup/background自动destroy/replay。purged internal record清key ref且public get隐藏。

ACT-ITEM-04-002 source-level service method set exact为`create/get/setArchiveState/beginPurge/finishPurge/inspectRecovery`；同文件唯一声明/export `SessionCreateInput`、`SessionArchiveInput`、`SessionMutationReceipt`，并从Domain复用 `SessionSnapshot`，不得从Domain导入同名不存在类型。`inspectRecovery`只读command facts且无Clock/Host/mutation。它不实现list/directory、purge preview/impact/resource cascade、public facade或Tauri/Memory Host。它不依赖 ITEM-06 Admin Registry；execution须等待 WO-ITEM-02-002-D与WO-ITEM-04-001-A accepted并回填真实 source SHA。

## Session、Operation 与 Event APIs

### Operation / Attempt pure Domain source（ACT-ITEM-04-003）

ACT-ITEM-04-003把Operation和全部Attempt保存为**一个logical aggregate**。这样每次Attempt变化只提交一个record，公开snapshot中的`attempt.operationRef`与`operation.attemptRefs`都从同一aggregate当前revision投影，不会形成互相追逐revision的双记录。ACT-004后续只给这个aggregate增加owner-bound repository、lease、durable idempotency与CAS，不得拆成两个顺序commit。

三份source的内部export固定如下；它们不是package public export：

```ts
export type Sha256Fingerprint = `sha256:${string}`;

export type AttemptTerminalV1 =
  | Readonly<{ readonly kind: "committed"; readonly terminalFingerprint: Sha256Fingerprint }>
  | Readonly<{ readonly kind: "failed"; readonly terminalFingerprint: Sha256Fingerprint; readonly errorCode: string; readonly causeRef?: string; readonly retryEligible: boolean }>
  | Readonly<{ readonly kind: "cancelled"; readonly terminalFingerprint: Sha256Fingerprint; readonly reasonCode?: string }>;

export interface AttemptRecordV1 {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly revision: number;
  readonly ordinal: number;
  readonly state: AttemptState;
  readonly dispatchFingerprint?: Sha256Fingerprint;
  readonly resolutionReceiptRef?: string;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly usageReceiptDigests: readonly Sha256Fingerprint[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly terminal?: AttemptTerminalV1;
  readonly evidenceDigest?: Sha256Fingerprint;
  readonly reasonCode?: string;
}

export type OperationTerminalV1 =
  | Readonly<{ readonly kind: "completed"; readonly terminalFingerprint: Sha256Fingerprint; readonly terminalResultRef?: ExactRef<"result-resource"> }>
  | Readonly<{ readonly kind: "failed"; readonly terminalFingerprint: Sha256Fingerprint; readonly errorCode: string; readonly causeRef?: string; readonly retryEligible: boolean }>
  | Readonly<{ readonly kind: "cancelled"; readonly terminalFingerprint: Sha256Fingerprint; readonly reasonCode?: string }>;

export interface OperationRecordV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"operation">;
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly state: OperationState;
  readonly inputFingerprint: Sha256Fingerprint;
  readonly retryOf?: ExactRef<"operation">;
  readonly attempts: readonly AttemptRecordV1[];
  readonly terminal?: OperationTerminalV1;
  readonly reconciliationEvidenceDigest?: Sha256Fingerprint;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface CreateOperationInputV1 {
  readonly operationId: string;
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly inputFingerprint: Sha256Fingerprint;
  readonly createdAtMs: number;
}

export interface RetryOperationAsNewInputV1 {
  readonly source: OperationRecordV1;
  readonly newOperationId: string;
  readonly inputFingerprint: Sha256Fingerprint;
  readonly allowedOverrideFingerprint?: Sha256Fingerprint;
  readonly createdAtMs: number;
}

export type OperationAttemptCommandV1 =
  | Readonly<{ readonly kind: "prepare-attempt"; readonly operationRef: ExactRef<"operation">; readonly attemptId: string; readonly nowMs: number; readonly safeRetryFingerprint?: Sha256Fingerprint }>
  | Readonly<{ readonly kind: "mark-dispatched"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly dispatchFingerprint: Sha256Fingerprint; readonly resolutionReceiptRef?: string; readonly nowMs: number }>
  | Readonly<{ readonly kind: "mark-receiving"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly acceptedEventDigest: Sha256Fingerprint; readonly nowMs: number }>
  | Readonly<{ readonly kind: "settle-attempt"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly outcome: Readonly<{ readonly kind: "completed"; readonly terminalResultRef?: ExactRef<"result-resource"> } | { readonly kind: "failed"; readonly errorCode: string; readonly causeRef?: string; readonly retryEligible: boolean; readonly final: boolean } | { readonly kind: "cancelled"; readonly reasonCode?: string }>; readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[]; readonly resultResourceRefs: readonly ExactRef<"result-resource">[]; readonly terminalFingerprint: Sha256Fingerprint; readonly nowMs: number }>
  | Readonly<{ readonly kind: "mark-unknown"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly evidenceDigest: Sha256Fingerprint; readonly reasonCode: string; readonly nowMs: number }>
  | Readonly<{ readonly kind: "reconcile-attempt"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly evidenceDigest: Sha256Fingerprint; readonly outcome: Readonly<{ readonly kind: "completed"; readonly terminalResultRef?: ExactRef<"result-resource"> } | { readonly kind: "failed"; readonly errorCode: string; readonly causeRef?: string } | { readonly kind: "cancelled"; readonly reasonCode?: string }>; readonly terminalFingerprint: Sha256Fingerprint; readonly nowMs: number }>
  | Readonly<{ readonly kind: "cancel-operation"; readonly operationRef: ExactRef<"operation">; readonly attemptRef?: ExactRef<"attempt">; readonly terminalFingerprint: Sha256Fingerprint; readonly reasonCode?: string; readonly nowMs: number }>
  | Readonly<{ readonly kind: "fail-validation"; readonly operationRef: ExactRef<"operation">; readonly terminalFingerprint: Sha256Fingerprint; readonly errorCode: string; readonly nowMs: number }>
  | Readonly<{ readonly kind: "fail-preparation"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly terminalFingerprint: Sha256Fingerprint; readonly errorCode: string; readonly causeRef?: string; readonly retryEligible: boolean; readonly final: boolean; readonly nowMs: number }>;

export interface TransitionOperationInputV1 {
  readonly record: OperationRecordV1;
  readonly command: OperationAttemptCommandV1;
}

export interface ProjectAttemptSnapshotInputV1 {
  readonly record: OperationRecordV1;
  readonly attemptRef: ExactRef<"attempt">;
}

export interface OperationMutationProposalV1 {
  readonly beforeRef: ExactRef<"operation">;
  readonly after: OperationRecordV1;
  readonly changedAttemptRef?: ExactRef<"attempt">;
}

export type OperationDomainErrorCode =
  | "OPERATION_INVALID" | "OPERATION_NOT_FOUND" | "ATTEMPT_NOT_FOUND"
  | "REVISION_CONFLICT" | "INVALID_TRANSITION" | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED" | "RETRY_NOT_SAFE";

export type OperationDomainResult<T> =
  | Readonly<{ readonly status: "ok"; readonly value: Readonly<T> }>
  | Readonly<{ readonly status: "no_change"; readonly value: Readonly<T> }>
  | Readonly<{ readonly status: "error"; readonly code: Exclude<OperationDomainErrorCode, "REVISION_CONFLICT"> }>
  | Readonly<{ readonly status: "error"; readonly code: "REVISION_CONFLICT"; readonly currentRevision: number }>;

export type AttemptRefValidationResult =
  | Readonly<{ readonly status: "valid"; readonly ref: ExactRef<"attempt"> }>
  | Readonly<{ readonly status: "invalid" }>;

export function validateAttemptRef(input: unknown): AttemptRefValidationResult;
export function createOperation(input: unknown): OperationDomainResult<OperationRecordV1>;
export function retryOperationAsNew(input: unknown): OperationDomainResult<OperationRecordV1>;
export function transitionOperation(input: unknown): OperationDomainResult<OperationMutationProposalV1>;
export function projectOperationSnapshot(input: unknown): OperationDomainResult<OperationSnapshot>;
export function projectAttemptSnapshot(input: unknown): OperationDomainResult<AttemptSnapshot>;
```

`packages/sdk/src/session/core/domain/operation-aggregate.ts`唯一拥有Operation/Attempt record、create/retry、value validation、command/reducer/proposal与snapshot projector；`operation-classification.ts`只以canonical alias投影kind/state classifier；`operation-ref.ts`只拥有Operation-specific verdict。Operation ref必须调用accepted `validateOperationRef`；Attempt ref grammar固定为`kind="attempt"`、同一safe ASCII/UTF-8 1～256-byte ID边界和revision `1..2147483647`，由aggregate内`validateAttemptRef`唯一实现。Session及receipt/resource refs是Application已经验证的typed facts；Domain仍做closed shape/kind/id/revision检查，但不查询owner/existence/latest。

控制与revision规则固定为：

- create产生prepared revision-1 Operation、attempts空；所有applied command使Operation revision恰好`+1`与`updatedAtMs=nowMs>=previous`；新Attempt revision 1，改变Attempt时其revision恰好`+1`。
- projection从aggregate当前revision构造所有`AttemptSnapshot.operationRef`，并从每个Attempt当前revision构造`OperationSnapshot.attemptRefs`；internal record不存反向exact ref，因此无悬空revision。
- `prepare-attempt`首次把prepared Operation变为running并创建ordinal 1；后续只允许running、末Attempt为non-final failed且`retryEligible=true`并present `safeRetryFingerprint`时创建ordinal+1。cancelled/unknown不在旧Operation内retry，unknown返回`RECONCILIATION_REQUIRED`。
- `settle-attempt failed(final=false)`只在`retryEligible=true`时保留Operation running；其它settle使Operation terminal。`mark-unknown`同时产生Attempt unknown与Operation reconciliation_required；该状态唯一可变edge是`reconcile-attempt`。
- prepared Operation或running+prepared Attempt可在dispatch前cancel；dispatch后无terminal fact不能走该edge。public retry只允许failed/cancelled source：failed要求`retryEligible=true`或present override authorization；input fingerprint改变也要求`allowedOverrideFingerprint`；成功时创建新prepared Operation并保存`retryOf=source.ref`，旧aggregate不变。
- terminal相同`terminalFingerprint`（reconcile另要求相同evidenceDigest）返回`no_change`且零revision；不同binding返回`IDEMPOTENCY_CONFLICT`。所有其它terminal command为`INVALID_TRANSITION`。

所有入口同步、pure、non-throwing、fresh recursively frozen。先closed decode/ref/record与aggregate invariant，再比command refs/revision，再比terminal binding，最后查transition；该顺序对应`OPERATION_INVALID → OPERATION_NOT_FOUND/ATTEMPT_NOT_FOUND → REVISION_CONFLICT → IDEMPOTENCY_CONFLICT → RECONCILIATION_REQUIRED/RETRY_NOT_SAFE/INVALID_TRANSITION → proposal`。SHA-256 fingerprint须为lowercase 64 hex；safe code/ref为UTF-8 1～128 bytes；attempts与各receipt/resource-ref数组各最多64且无duplicate exact tuple；time是`0..Number.MAX_SAFE_INTEGER` integer。正文、secret、raw frame、path与arbitrary object不进入record。

### Operation Application / Repository source（ACT-ITEM-04-004）

ACT-ITEM-04-004只将accepted pure aggregate包装成owner-bound durable service，不改Domain。Atomic mapping唯一为`operation.aggregate` / `prologue.operation.aggregate@1`，id是Operation ID，Atomic revision恰好等于Operation ref revision。每个applied Application command恰好调用一次accepted create/transition/retry，并最多一次single-record fenced Atomic CAS；`no_change`、same-key replay与query零commit。`prepareAttempt`与`markDispatched`是两个独立显式命令，各自最多一commit，不存在双commit `beginAttempt`。

stored value exact为`{schemaVersion:1,operation,lastAcceptedClock,commandFacts}`。`commandFacts`是同一aggregate内bounded append-only receipts，不是第二record/index/ledger；其长度恰好等于Operation revision，按revision 1～N排列，最多258，旧fact byte-equivalent保留。每fact exact保存opaque command ID、command fingerprint/kind、accepted Clock、committed Operation ref及optional changed Attempt ref；raw idempotency key不持久。encoded aggregate最多1,048,576 bytes，超限在Atomic前返`OPERATION_LIMIT_EXCEEDED`。

command ID exact为`sha256(UTF8("prologue-operation-command-id-v1\0" + ownerNamespaceDigest + "\0" + rawKey))`。command fingerprint exact为`sha256(UTF8("prologue-operation-command-v1\0" + canonicalJson))`，canonical root key order为`schemaVersion/ownerNamespaceDigest/commandKind/operationId/operationRevision/targetOperationId/attemptId/attemptRevision/payload`，absent用`null`，payload只含normalized closed safe fields。Store idempotency key为`operation-store:<command-id-hex>`，Store input fingerprint必须由accepted Atomic helper对exact commit计算，不得复用command fingerprint。

repository以`openMutation(operationId)`返回internal guard，guard封装derived lease key、Runtime holder、30000ms TTL和fence，公开caller与Application input都不含raw lease fence。same service按Operation ID FIFO，different IDs可并行。same command ID/fingerprint从embedded fact replay时Clock/Domain/commit均0；changed binding=`IDEMPOTENCY_CONFLICT`。CAS loser不重读后silent rebase。`markDispatched` 只有`disposition="applied"`授权该caller的单次dispatch，`replayed/no_change`的external call必须为0。Journal在本Action调用0。

```ts
export interface SessionApi {
  create(input: SessionCreateInput): Promise<SessionSnapshot>;
  /** P1 S-09；P0 facade omits this method from its exported interface. */
  update(input: SessionUpdateInput): Promise<SessionSnapshot>;
  setArchiveState(input: SessionArchiveInput): Promise<SessionMutationReceipt>;
  previewPurge(input: SessionPurgePreviewInput): Promise<SessionPurgePreview>;
  purge(input: SessionPurgeInput): Promise<SessionPurgeReceipt>;
  get(ref: ExactRef<"session">): Promise<SessionSnapshot>;
  list(input: SessionListInput): Promise<StablePage<SessionSnapshot>>;
  listDirectory(input: SessionDirectoryInput): Promise<StablePage<SessionDirectoryEntry>>;
}

export interface OperationCommandPort {
  prepare(input: PrepareOperationInput): Promise<OperationMutationReceipt>;
  prepareAttempt(input: PrepareAttemptInput): Promise<OperationMutationReceipt>;
  markDispatched(input: MarkDispatchedInput): Promise<OperationMutationReceipt>;
  markReceiving(input: MarkReceivingInput): Promise<OperationMutationReceipt>;
  settleAttempt(input: SettleAttemptInput): Promise<OperationMutationReceipt>;
  markAttemptUnknown(input: MarkAttemptUnknownInput): Promise<OperationMutationReceipt>;
  reconcileAttempt(input: ReconcileAttemptInput): Promise<OperationMutationReceipt>;
  cancel(input: CancelOperationInput): Promise<OperationMutationReceipt>;
  failValidation(input: FailOperationValidationInput): Promise<OperationMutationReceipt>;
  retryAsNewOperation(input: RetryOperationInput): Promise<OperationMutationReceipt>;
}

export interface OperationQueryApi {
  get(ref: ExactRef<"operation">): Promise<OperationSnapshot>;
  list(input: OperationListInput): Promise<OperationListPage>;
  replayTerminal(ref: ExactRef<"operation">): Promise<OperationTerminalProjection>;
}

export interface SessionReadonlyProjection {
  readonly sessionRef: ExactRef<"session">;
  readonly readonly: true;
  readonly completeness: "complete" | "partial";
  readonly reliableThrough?: EventCursor;
  readonly operationRefs: readonly ExactRef<"operation">[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly gapRefs: readonly string[];
  readonly projectionDigest: string;
}

export interface SessionReadonlyReplayApi {
  readProjection(input: Readonly<{
    sessionRef: ExactRef<"session">;
    through?: EventCursor;
  }>): Promise<SessionReadonlyProjection>;
  replayEvents(input: Readonly<{
    sessionRef: ExactRef<"session">;
    after?: EventCursor;
    through?: EventCursor;
    limit: number;
  }>): AsyncIterable<CanonicalEvent>;
}

export interface CanonicalEventWriter {
  append(input: AppendCanonicalEventInput): Promise<CanonicalEventReceipt>;
}

export interface CanonicalEventPageReader {
  read(input: ReadCanonicalEventsInput): Promise<CanonicalEventPage>;
}

export interface SubscribeCanonicalEventsInput {
  readonly streamRef: ExactRef<"event-stream">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly after?: EventCursor;
  readonly bufferLimit: number;
  readonly signal?: AbortSignal;
}

export interface CanonicalEventSubscription extends AsyncIterableIterator<CanonicalEvent> {
  next(): Promise<IteratorResult<CanonicalEvent, undefined>>;
  return(): Promise<IteratorResult<CanonicalEvent, undefined>>;
  [Symbol.asyncIterator](): CanonicalEventSubscription;
}

export interface CanonicalEventSubscriber {
  subscribe(input: SubscribeCanonicalEventsInput): CanonicalEventSubscription;
}

export interface CanonicalEventReader extends CanonicalEventPageReader, CanonicalEventSubscriber {}

export type EventJournalWakeOutcome =
  | Readonly<{ kind: "advanced" }>
  | Readonly<{ kind: "cancelled" }>;

export interface EventJournalWakePort {
  waitForAdvance(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    after?: EventCursor;
    signal: AbortSignal;
  }>): Promise<EventJournalWakeOutcome>;
}

export function measureCanonicalSafeEventPayloadBytes(event: CanonicalEvent): number;
```

```ts
export type OperationKind =
  | "model_call" | "product_function" | "agent_run" | "tool_execution"
  | "effect" | "app_data" | "background"; // P0 Domain classifyOperationKindV1({ kind })；未知字面 OPERATION_INVALID

export interface OperationSnapshot {
  readonly ref: ExactRef<"operation">;
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly state: OperationState;
  readonly inputFingerprint: string;
  readonly retryOf?: ExactRef<"operation">;
  readonly attemptRefs: readonly ExactRef<"attempt">[];
  readonly terminalResultRef?: ExactRef<"result-resource">;
  readonly errorCode?: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface AttemptSnapshot {
  readonly ref: ExactRef<"attempt">;
  readonly operationRef: ExactRef<"operation">;
  readonly ordinal: number;
  readonly state: AttemptState;
  readonly dispatchFingerprint?: string;
  readonly resolutionReceiptRef?: string;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly usageReceiptDigests: readonly Sha256Fingerprint[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly errorCode?: string;
}

export interface PrepareOperationInput {
  readonly kind: OperationKind;
  readonly sessionRef: ExactRef<"session">;
  readonly operationId: string;
  readonly inputFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface PrepareAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptId: string;
  readonly safeRetryFingerprint?: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface MarkDispatchedInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly dispatchFingerprint: `sha256:${string}`;
  readonly resolutionReceiptRef?: string;
  readonly idempotencyKey: string;
}

export interface MarkReceivingInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly acceptedEventDigest: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface SettleAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly outcome:
    | Readonly<{ readonly kind: "completed"; readonly terminalResultRef?: ExactRef<"result-resource"> }>
    | Readonly<{ readonly kind: "failed"; readonly errorCode: string; readonly causeRef?: string; readonly retryEligible: boolean; readonly final: boolean }>
    | Readonly<{ readonly kind: "cancelled"; readonly reasonCode?: string }>;
  readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly terminalFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface MarkAttemptUnknownInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly evidenceDigest: `sha256:${string}`;
  readonly reasonCode: string;
  readonly idempotencyKey: string;
}

export interface ReconcileAttemptInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly evidenceDigest: `sha256:${string}`;
  readonly outcome:
    | Readonly<{ readonly kind: "completed"; readonly terminalResultRef?: ExactRef<"result-resource"> }>
    | Readonly<{ readonly kind: "failed"; readonly errorCode: string; readonly causeRef?: string }>
    | Readonly<{ readonly kind: "cancelled"; readonly reasonCode?: string }>;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export interface CancelOperationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly reasonCode?: string;
  readonly idempotencyKey: string;
}

export interface FailOperationValidationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly errorCode: string;
  readonly idempotencyKey: string;
}

export interface RetryOperationInput {
  readonly sourceRef: ExactRef<"operation">;
  readonly newOperationId: string;
  readonly inputFingerprint: `sha256:${string}`;
  readonly allowedOverrideFingerprint?: `sha256:${string}`;
  readonly idempotencyKey: string;
}

export type OperationCommandKindV1 =
  | "prepare-operation" | "prepare-attempt" | "mark-dispatched" | "mark-receiving"
  | "settle-attempt" | "mark-unknown" | "reconcile-attempt"
  | "cancel-operation" | "fail-validation" | "retry-as-new";

export interface OperationMutationReceipt {
  readonly disposition: "applied" | "replayed" | "no_change";
  readonly commandKind: OperationCommandKindV1;
  readonly commandFingerprint: `sha256:${string}`;
  readonly committedOperationRef: ExactRef<"operation">;
  readonly changedAttemptRef?: ExactRef<"attempt">;
  readonly operation: OperationSnapshot;
}

export interface OperationListInput {
  readonly sessionRef?: ExactRef<"session">;
  readonly kinds?: readonly OperationKind[];
  readonly states?: readonly OperationState[];
  readonly limit: number;
  readonly cursor?: string;
}

export interface OperationListPage {
  readonly items: readonly OperationSnapshot[];
  readonly nextCursor?: string;
  readonly snapshotDigest: `sha256:${string}`;
}

export type OperationTerminalProjection =
  | Readonly<{ readonly state: "completed"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly terminalFingerprint: Sha256Fingerprint; readonly terminalResultRef?: ExactRef<"result-resource">; readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[]; readonly usageReceiptDigests: readonly Sha256Fingerprint[]; readonly resultResourceRefs: readonly ExactRef<"result-resource">[] }>
  | Readonly<{ readonly state: "failed"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly terminalFingerprint: Sha256Fingerprint; readonly errorCode: string; readonly causeRef?: string; readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[]; readonly usageReceiptDigests: readonly Sha256Fingerprint[]; readonly resultResourceRefs: readonly ExactRef<"result-resource">[] }>
  | Readonly<{ readonly state: "failed"; readonly operationRef: ExactRef<"operation">; readonly attemptRef?: never; readonly terminalFingerprint: Sha256Fingerprint; readonly errorCode: string; readonly causeRef?: string; readonly usageReceiptRefs: readonly []; readonly usageReceiptDigests: readonly []; readonly resultResourceRefs: readonly [] }>
  | Readonly<{ readonly state: "cancelled"; readonly operationRef: ExactRef<"operation">; readonly attemptRef: ExactRef<"attempt">; readonly terminalFingerprint: Sha256Fingerprint; readonly reasonCode?: string; readonly usageReceiptRefs: readonly ExactRef<"usage-receipt">[]; readonly usageReceiptDigests: readonly Sha256Fingerprint[]; readonly resultResourceRefs: readonly ExactRef<"result-resource">[] }>
  | Readonly<{ readonly state: "cancelled"; readonly operationRef: ExactRef<"operation">; readonly attemptRef?: never; readonly terminalFingerprint: Sha256Fingerprint; readonly reasonCode?: string; readonly usageReceiptRefs: readonly []; readonly usageReceiptDigests: readonly []; readonly resultResourceRefs: readonly [] }>;
```

```ts
export type CanonicalEventId = string & { readonly __brand: "CanonicalEventIdV1" };
export type EventCursor = string & { readonly __brand: "EventCursorV1" };
export type EventDigest = `sha256:${string}`;
export type SafeEventValue =
  | null | boolean | number | string
  | readonly SafeEventValue[]
  | Readonly<{ readonly [key: string]: SafeEventValue }>;

export type CanonicalEventSourceV1 =
  | Readonly<{
      kind: "operation-command-fact";
      ref: ExactRef<"operation">;
      commandId: EventDigest;
      commandFingerprint: EventDigest;
    }>
  | Readonly<{
      kind: "board-mutation-fact";
      ref: ExactRef<"task-board">;
      mutationId: EventDigest;
      mutationFingerprint: EventDigest;
    }>
  | Readonly<{
      kind: "agent-run-transition-fact";
      ref: ExactRef<"agent-run">;
      transitionId: EventDigest;
      transitionFingerprint: EventDigest;
      operationFact: Readonly<{
        ref: ExactRef<"operation">;
        commandId: EventDigest;
        commandFingerprint: EventDigest;
      }>;
    }>;

export interface CanonicalEventIntentV1 {
  readonly schemaVersion: 1;
  readonly eventId: CanonicalEventId;
  readonly streamRef: ExactRef<"event-stream">;
  readonly occurredAtMs: number;
  readonly kind: string;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly safePayload: SafeEventValue;
  readonly payloadSchemaVersion: number;
  readonly source: CanonicalEventSourceV1;
}

export interface CanonicalEventRecordV1 {
  readonly schemaVersion: 1;
  readonly eventId: CanonicalEventId;
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
  readonly occurredAtMs: number;
  readonly kind: string;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly safePayload: SafeEventValue;
  readonly payloadSchemaVersion: number;
  readonly prevDigest: EventDigest | null;
  readonly digest: EventDigest;
}

export interface CanonicalEvent extends CanonicalEventRecordV1 {
  readonly cursor: EventCursor;
}

export interface AppendCanonicalEventInput {
  readonly intent: CanonicalEventIntentV1;
}

export interface CanonicalEventReceipt {
  readonly streamRef: ExactRef<"event-stream">;
  readonly sequence: bigint;
  readonly eventId: CanonicalEventId;
  readonly digest: EventDigest;
  readonly cursor: EventCursor;
}

export interface ReadCanonicalEventsInput {
  readonly streamRef: ExactRef<"event-stream">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly after?: EventCursor;
  readonly limit: number;
}

export interface CanonicalEventPage {
  readonly events: readonly CanonicalEvent[];
  readonly nextCursor?: EventCursor;
  readonly end: boolean;
}

export interface CanonicalEventPayloadDescriptor {
  readonly kind: string;
  readonly schemaVersion: number;
  readonly maxEncodedBytes: number;
  validate(input: unknown):
    | Readonly<{ ok: true; value: SafeEventValue }>
    | Readonly<{ ok: false; code: "EVENT_INVALID" }>;
}

export interface CanonicalEventPayloadRegistry {
  get(input: Readonly<{ kind: string; schemaVersion: number }>):
    CanonicalEventPayloadDescriptor | null;
}

export interface EventJournalStorePort {
  append(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: EventDigest;
    intent: CanonicalEventIntentV1;
  }>): Promise<Readonly<{
    event: CanonicalEventRecordV1;
    encodedEventDigest: EventDigest;
    replayed: boolean;
  }>>;
  read(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    afterSequence?: bigint;
    limit: number;
  }>): Promise<Readonly<{
    entries: readonly Readonly<{
      event: CanonicalEventRecordV1;
      encodedEventDigest: EventDigest;
    }>[];
    end: boolean;
  }>>;
  inspect(input: Readonly<{
    streamRef: ExactRef<"event-stream">;
    eventId: CanonicalEventId;
    intentFingerprint: EventDigest;
  }>): Promise<
    | Readonly<{ kind: "absent" }>
    | Readonly<{ kind: "committed"; event: CanonicalEventRecordV1; encodedEventDigest: EventDigest }>
    | Readonly<{ kind: "conflict" }>
    | Readonly<{ kind: "reconciliation_required" }>
  >;
}
```

### Canonical event producer source（additive design amendment）

已验收 `operation-command-fact` 分支与现有 wire 原样保留；上述 `board-mutation-fact` 与 `agent-run-transition-fact` 是 additive target Contract，当前实现尚未接受这两个字面，不得把本页设计冻结报告为代码或产品能力已交付。三个分支共用同一 ITEM-04 journal/sequence/cursor/reader/subscriber，不允许 producer 另建 event ledger。

实现分两层且不能互相等待：ITEM-04-owned generic seam 只负责 source union 的 closed structural decode、每个分支的 exact ref/digest grammar、Board/Agent 的 `eventId` 与 primary source ID 确定性关系、intent fingerprint 分支及现有 journal append identity；它不读取或证明 foreign Board/Run business fact。已 accepted Operation 分支是兼容例外：generic `validateCanonicalEventIntent` 继续只校验旧结构与 `source.ref===operationRef`，不新增 `eventId`↔`commandId` 检查；该 exact relation继续只由 accepted Operation repository 的 fact/aggregate relation validator验证。这个 generic seam 已足以独立设计、实现和验收，不等待 ITEM-09 event kind/payload/fact envelope。ITEM-09-owned `BoardEventPort` 之后负责 mutation fingerprint、committed Board ref、owning Session stream、payload descriptor 与 retained intent 的 exact relation，再调用 generic writer；ITEM-08/04 lifecycle relation adapter同理必须先证明 retained Run fact + Operation fact relation，才可把 Agent producer intent交给 generic writer。generic seam accepted 只关闭外国 producer 的“可表达/可 append”前置，不冒充 producer relation 已交付。

| source | authoritative business fact / exact owner | ITEM-04 可消费边界 | deterministic event identity | consumers |
|---|---|---|---|---|
| `operation-command-fact` | `OperationCommandFactV1`，ITEM-04 | same Operation fact 内已保留的 immutable intent；generic seam不重复验证ID relation，accepted repository继续验证 | 保持 `evt_${commandId hex}` | ITEM-03/05/08/10/14/24 等现有 consumer |
| `board-mutation-fact` | authoritative Board envelope 中的 committed mutation fact + full immutable intent，ITEM-09 ACT-002 | generic seam 只校验 source/event identity；ITEM-09-owned `BoardEventPort` 才校验并交付从该 fact 读出的 intent；ITEM-04 不读 Board codec/repository | `evt_board_${mutationId hex}` | ITEM-09 subscribe；ITEM-24 只读 projection |
| `agent-run-transition-fact` | 与 Run state 同一 authoritative Run CAS 提交的 retained transition fact，ITEM-08 | ITEM-04 先对账其声明的 deterministic Operation command fact，再用两个 durable fact 编译同一 intent 并 append；ITEM-04 不写 Run | `evt_run_${transitionId hex}` | ITEM-08 public Agent event projector；ITEM-15 lifecycle adapter；ITEM-24 只读 projection |

`mutationId` / `mutationFingerprint` 的 preimage 归 ITEM-09，`transitionId` / `transitionFingerprint` 及 lifecycle payload/cause/status 的 preimage 归 ITEM-08；它们均必须是 `sha256:<64 lowercase hex>`。ITEM-04 只冻结 source 闭集、Board/Agent event-ID 映射、safe payload registry 门、append identity 与 journal recovery，不反向生成外国 business ID。三分支都以 `(owner namespace, streamRef, eventId, canonical intent fingerprint)` 为 retained append identity；同 identity + same intent 恒返原 receipt，same eventId + changed event fields 或 source kind/ref/primary ID 必须 fail closed，sequence 只在 journal commit 时由 ITEM-04 分配。

closed validator 分支冻结如下；全部结果必须 fresh copied、递归 frozen、拒绝 unknown kind、missing/extra/accessor/inherited key、非法 exact ref/digest、安全正文超限与非法 envelope：

- `operation-command-fact` source exact 四键 `kind/ref/commandId/commandFingerprint`；`operationRef` 必填且等于 `source.ref`，`attemptRef` 保持旧 optional 语义。generic validator **不**校验 `eventId` 与 `commandId`；Operation repository仍校验 exact `evt_${commandId hex}`、fact fingerprint/ref/attempt/payload/aggregate relation。
- `board-mutation-fact` source exact 四键 `kind/ref/mutationId/mutationFingerprint`；`eventId === "evt_board_" + mutationId.slice(7)`；`operationRef` 与 `attemptRef` 均必须 absent。
- `agent-run-transition-fact` source exact 五键 `kind/ref/transitionId/transitionFingerprint/operationFact`，nested `operationFact` exact 三键 `ref/commandId/commandFingerprint`；`eventId === "evt_run_" + transitionId.slice(7)`；`operationRef===operationFact.ref`，`attemptRef` 必须 absent。

intent fingerprint 保持 `sha256("prologue.event-intent.v1\\0" + JSON.stringify(canonicalIntent))` 与既有 canonical intent 外层字段顺序。source 对象有且仅有三个 preimage 分支：Operation `{kind,ref,commandId}`（byte-compatible）；Board `{kind,ref,mutationId}`；Agent `{kind,ref,transitionId,operationFact:{ref,commandId}}`。`commandFingerprint` / `mutationFingerprint` / `transitionFingerprint` 以及 nested `operationFact.commandFingerprint` 均排除，避免自引用；其 exact match必须由该 source owner 的 relation validator 在 `append` 前验证。generic seam只证明结构，不证明 producer fingerprint 或 foreign fact；fingerprint-only foreign mismatch由producer以 `EVENT_INVALID` 或 `RECONCILIATION_REQUIRED` 且 journal write=0 失败，不依赖journal检测。

`CanonicalEventRecordV1` wire没有 `source`，因此 materialize只消费已验证intent并投影原record字段，record encode/decode必须直接校验record envelope，不能再构造 synthetic Operation source。Board/Agent materialize→encode→decode须与Operation走同一event digest/wire；已有Operation record bytes、event fixture literals、intent fingerprint与Operation command/fact wire不得变化。append response loss/restart仍只按retained `(streamRef,eventId,intentFingerprint)` 恢复原receipt，不在foreign producer或Store Port增加状态。

#### Board mutation source

ITEM-09 的 create/mutate 只能以一次 authoritative Board AtomicStore CAS 同时提交 snapshot、last-command/mutation fact 与 full immutable `CanonicalEventIntentV1`。CAS 失败时 append=0；CAS 已 durable 但响应丢失时，same-key replay 必须读回该 retained fact，不重跑 reducer，再把原 intent 交给 ITEM-04。append 前 crash 重交原 intent；append 后响应丢失由 journal retained identity 恢复原 sequence/cursor/receipt。不写 `projected` flag，journal identity 是唯一投影事实。

关系必须 exact：`source.ref` 等于该 CAS 提交后的 Board ref，`source.mutationId/mutationFingerprint` 等于 retained fact，`eventId === "evt_board_" + mutationId.slice("sha256:".length)`，`occurredAtMs` 只来自 fact 内已持久化的 accepted clock，`streamRef={kind:"event-stream",id:owningSessionRef.id,revision:1}`。Board 分支的 canonical `operationRef` / `attemptRef` 必须 absent；Board/Node/Run 关系只进入已登记的 bounded safe payload，不扩展 event envelope。

同 Board 的后续 mutation 不得覆盖尚未对账的 fact/intent：ITEM-09 必须先以 same intent 完成 drain/replay，或在同一 authoritative envelope 保留有界、按 mutation order 可重放的 facts；不得用第二 pending table、Operation-fact workaround 或第二 CAS 标记 projected。`streamRef` 必须是 ITEM-09 经 accepted Run-root read seam 验证后保留的 owning Session stream；ITEM-04 不从 Board/Run 反查该关系。Board event kind/schema/safe payload descriptor 归 ITEM-09 定义并注册到 ITEM-04 registry，注册缺失或 payload/source relation 错误在 append 前以 `EVENT_INVALID` 且 journal write=0 失败。

#### Agent Run lifecycle source topology

唯一责任链是：

```text
ITEM-08 authoritative Run CAS
  (Run before/after + retained transition fact + deterministic Operation command binding)
→ ITEM-04 Operation application replays/commits that exact command fact when the edge requires alignment
→ ITEM-04 compiles one immutable CanonicalEventIntentV1 from the retained Run fact + exact Operation fact
→ ITEM-04 canonical journal append
→ ITEM-08-007 / ITEM-15 / ITEM-24 read-only consumers
```

Run CAS 是 lifecycle business transition 的唯一 authoritative commit；Operation fact 是 ITEM-04-owned alignment/recovery fact，event journal 是唯一 canonical publication fact。三者不是一个物理 transaction，不得连续写两个 CAS 后宣称原子，也不得让 Operation fact 反过来写或推断 Run transition。Run CAS 前 Operation/event write=0；Run CAS 已 durable 后，Operation 或 event 滞后都不回滚 Run。

每个 retained transition fact 必须能在 restart 后重建同一 Operation command binding 与 event projection。Operation commit 响应丢失时，ITEM-04 以 same command ID/fingerprint 从 `OperationCommandFactV1` 恢复 exact committed ref；absent 可用 same command 显式重调，conflict/malformed/unknown 则 `RECONCILIATION_REQUIRED` 且 event append=0。Operation fact 对齐后才编译 intent，因此 final `operationRef` 必须等于 `source.operationFact.ref`。append 响应丢失仍只经 `(streamRef,eventId,intentFingerprint)` 恢复原 receipt；不再写 Run CAS 标记 projected。

关系同样 exact：`source.ref` 等于提交 transition 后的 Run ref，`source.transitionId/transitionFingerprint` 等于 retained fact，`eventId === "evt_run_" + transitionId.slice("sha256:".length)`，`occurredAtMs` 来自该 fact 的 accepted clock，`streamRef={kind:"event-stream",id:run.sessionRef.id,revision:1}`，`operationRef===source.operationFact.ref`，`attemptRef` 必须 absent。Run before/after revision、lifecycle cause/status 与 exact refs 只经 ITEM-08 登记的 bounded safe payload 进入 final event。

同 Run 的 transition facts 必须按 committed Run revision 有界保留且按序 drain，不得用只保留 `lastCommand` 的覆盖槽丢掉未 append 事件。但是 exact Run envelope key/schema/capacity/read-drain Port、`SessionStart | SessionEnd | Stop | StopFailure` 的 production writer 与 Run edge→Operation command/event payload 映射仍归 ITEM-08 冻结；这些未关闭前不得编码 Agent relation adapter/producer、把 generic structural branch 当作 lifecycle source 已交付，或把任何相关 producer WO 标 `ready/ready`。ITEM-04 generic source union/closed decode/event-ID/fingerprint 分支可以先独立实现。`ACT-ITEM-08-004` 不是 SessionEnd writer，`ACT-ITEM-08-008` 只是 scripted candidate，`ACT-ITEM-08-007` 永远只读；Hook target envelope/event 不能反向成为 canonical source。

source fact unavailable/gap 发生在 producer/drain 边界，不伪造 canonical event；ITEM-15 只能在后续 docs-only mapping 中把该结果映射为它自己的 `HOOK_EVENT_SOURCE_UNAVAILABLE | HOOK_EVENT_SOURCE_GAP`。ITEM-04 `EVENT_GAP` 仍只表示 canonical journal read chain 缺口，不代表 foreign source fact 缺失。

## ResultResource 与 recovery APIs

ACT-ITEM-04-007 的source graph固定为 `session/application/resource-service.ts → kernel/clock.ts + same-domain Domain/Ports`。Application用accepted `validateClockReading`的source-private `ReturnType`表达已校验reading，不直接import、re-export或shadow `host/contract.ts` 的 `ClockReading`；type-only与value edge执行同一依赖方向。`ClockReading`的唯一声明owner仍是ITEM-02 Host Contract，`ResourceStorePort`可以在自身Port Contract中type-import该类型，durable stage仍保存完整三字段reading。该历史source correction不改变当时的ResultResource shape；当前CTR-ITEM-04-121则明确只把source-internal create/regenerate input与prerequisite Port升到revision `2`，manifest/Store/native/public/API/runtime仍保持不变，也不得通过Port re-export或architecture exemption洗掉Application→Host边。

```ts
export type ResultResourceRetention =
  | Readonly<{ kind: "session" }>
  | Readonly<{ kind: "until"; expiresAtMs: number }>
  | Readonly<{ kind: "pinned" }>;

export interface ResultResourceCreateInput {
  readonly resourceId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly chunks: AsyncIterable<Uint8Array>;
  readonly declaredBytes: number;
  readonly maxBytes: number;
  readonly expectedContentDigest: `sha256:${string}`;
  readonly lineage: readonly ExactRef<"result-resource">[];
  /** 与 producedByAttemptRef 必须同时present或同时absent；仅用于source-internal binding。 */
  readonly producedByOperationRef?: ExactRef<"operation">;
  /** manifest v1只持久化此ref与由Operation relation生成的attemptFenceDigest。 */
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly idempotencyKey: string;
  readonly signal?: AbortSignal;
}

export interface HostResultResourceSourceInput {
  readonly resourceId: string;
  readonly sessionRef: ExactRef<"session">;
  readonly sourceRef: OpaqueFileRef;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly declaredBytes?: number;
  readonly maxBytes: number;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly retention: ResultResourceRetention;
  readonly idempotencyKey: string;
}

export interface HostResultResourceBatchInput {
  readonly items: readonly HostResultResourceSourceInput[];
  readonly maxTotalBytes: number;
  readonly atomicPublish: true;
  readonly signal?: AbortSignal;
  readonly batchIdempotencyKey: string;
}

export interface ResultResourceRegenerateInput extends Omit<ResultResourceCreateInput, "resourceId" | "lineage" | "producedByOperationRef" | "producedByAttemptRef"> {
  readonly sourceRef: ExactRef<"result-resource">;
  readonly expectedRevision: number;
  /** 与 regenerationAttemptRef 共同定位retained transition fact；不写入manifest v1。 */
  readonly regenerationOperationRef: ExactRef<"operation">;
  /** 绑定后以 {attemptRef, dispatchFenceDigest} 与source producer identity比较。 */
  readonly regenerationAttemptRef: ExactRef<"attempt">;
  readonly additionalLineage?: readonly ExactRef<"result-resource">[];
}

export interface ResultResourceListInput {
  readonly sessionRef: ExactRef<"session">;
  readonly kinds?: readonly ResultResourceSnapshot["kind"][];
  readonly retentionKinds?: readonly ResultResourceRetention["kind"][];
  readonly limit: number;
  readonly cursor?: string;
}

export interface ResultResourceApi {
  create(input: ResultResourceCreateInput): Promise<ResultResourceSnapshot>;
  regenerate(input: ResultResourceRegenerateInput): Promise<ResultResourceSnapshot>;
  get(ref: ExactRef<"result-resource">): Promise<ResultResourceSnapshot>;
  list(input: ResultResourceListInput): Promise<StablePage<ResultResourceSnapshot>>;
  read(input: Readonly<{
    ref: ExactRef<"result-resource">;
    range?: Readonly<{ offset: number; length: number }>;
    signal?: AbortSignal;
  }>): AsyncIterable<Uint8Array>;
}

/** CTR-ITEM-04-121 source-internal prerequisite Port revision 2；不是public surface。 */
export interface AttemptResourceFence {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly sessionRef: ExactRef<"session">;
  readonly dispatchFenceDigest: `sha256:${string}`;
  readonly purpose: "resource-create" | "resource-regenerate";
}

export interface ResultResourceAttemptBindingPort {
  bindDispatchedAttempt(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    sessionRef: ExactRef<"session">;
    purpose: "resource-create" | "resource-regenerate";
    sourceRef?: ExactRef<"result-resource">;
  }>): Promise<AttemptResourceFence>;
}

/** `setRetention`/`purge`/`runGc`归CTR-ITEM-04-006，`intakeFromHost`归CTR-ITEM-04-014；它们不属于ACT-007 semantic API。禁止把 content `expectedRevision` 或 raw `leaseFence` 当作 retention/GC CAS。 */

/**
 * `bindForUse` 属于 CTR-ITEM-04-005 / ACT-007-B，不是 public `ResultResourceApi` 方法。
 * factory 返回 `ResultResourceApi & ResultResourceUseBindingPort`。
 * Port 字段与 WO-ITEM-03-009 §4.2 逐字相同；实现 / 字面 hex 仍待 `WO-ITEM-04-007-B`。
 * bind 不写 durable in-use；fence 同事务复验归 `BLOCK-03-009-04` / ACT-004+008。
 */
export interface ResultResourceUseBinding {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: `sha256:${string}`;
  readonly manifestDigest: `sha256:${string}`;
  readonly useGuardDigest: `sha256:${string}`;
}

export interface ResultResourceUseBindingPort {
  bindForUse(input: Readonly<{
    sessionRef: ExactRef<"session">;
    refs: readonly ExactRef<"result-resource">[];
    purpose: "model-input" | "function-input" | "tool-input" | "artifact-read" | "export";
  }>): Promise<Readonly<{
    bindings: readonly ResultResourceUseBinding[];
    batchGuardDigest: `sha256:${string}`;
  }>>;
}

/**
 * use-guard / use-batch preimage `1`。只许 accepted `encodeCanonicalJsonValueV1` + `sha256Digest`。
 * limits exact：maxDepth 8、maxNodes 256、maxObjectProperties 16、maxArrayItems 32、
 * maxStringUtf8Bytes 512、maxCanonicalBytes 16384。
 * useGuardValue keys：domain=`prologue.result-resource.use-guard.v1`、manifestDigest、
 * ownerScopeDigest、ref、retention（published visibility）、schemaVersion=1、sessionRef。
 * batchValue keys：domain=`prologue.result-resource.use-batch.v1`、ownerScopeDigest、
 * purpose、schemaVersion=1、sessionRef、useGuardDigests（first-occurrence 顺序）。
 * `digest(value)=sha256Digest(encodeCanonicalJsonValueV1({schemaVersion:1,value,limits}).bytes)`。
 * Golden 字面 hex（accepted encoder；禁止 candidate 回填）：
 * owner=`sha256:d2128b661a37215b0087900c9639449e6226850e24b395624222f5df171d0b4d`
 * U-001 use=`sha256:06440c4e2b9c9ce764e47d5510c7ec9d481c24aef6dfc0cd1740e5296b6b58cb`
 * U-001 batch model-input=`sha256:f84be841412716ec8c3a746f4742fd20a39a04696ea20eba989c79c3ebe84869`
 * U-004 batch export=`sha256:d2e75efdac7726376cea97cfb4f2659973ebf8999adf61eece73075ccb103116`
 * U-002 batch `[one,two-chunks]`=`sha256:4a02c4f53fbc0419a5f196332b502b9a311ce77d40a5c3d3fe0bb95219dd861d`
 */

/** `OpaqueFileRef` 与 native inspect/direct-to-staging stream Port 由 CTR-ITEM-13-013 唯一拥有。ITEM-04 只给它一次性 opaque staging sink capability，并拥有 batch orchestration、manifest-set validation/publish 与 orphan/GC。App/public facade 永远拿不到 staging ref、Port 或 byte stream。 */

export interface ResultResourceSnapshot {
  readonly ref: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly state: "published";
  readonly kind: "text" | "binary" | "json" | "multimodal" | "evidence";
  readonly mediaType: string;
  readonly byteLength: number;
  readonly contentDigest: string;
  readonly lineage: readonly ExactRef<"result-resource">[];
  readonly producedByAttemptRef?: ExactRef<"attempt">;
  readonly retention: ResultResourceRetention;
  readonly retentionRevision: number;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface ResultResourceRetentionMutationReceipt {
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly retention: ResultResourceRetention;
  readonly applied: boolean;
  readonly updatedAtMs: number;
  readonly replayed: boolean;
}

export interface ResultResourcePurgeReceipt {
  readonly ref: ExactRef<"result-resource">;
  readonly previousRetentionRevision: number;
  readonly retentionRevision: number;
  readonly keyDestroyed: true;
  readonly cleanup: "pending" | "complete";
  readonly purgedAtMs: number;
  readonly replayed: boolean;
}

export type ResultResourceGcScope =
  | Readonly<{ kind: "owner" }>
  | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>;

export interface ResultResourceGcReceipt {
  readonly inspected: number;
  readonly purged: number;
  readonly skippedInUse: number;
  readonly skippedChanged: number;
  readonly cleanupCompleted: number;
  readonly cleanupPending: number;
  readonly unpublishedOrphansPurged: number;
  readonly nextCursor?: string;
}

export interface ResultResourceRetentionApi {
  setRetention(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRetentionRevision: number;
    retention: ResultResourceRetention;
    idempotencyKey: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourceRetentionMutationReceipt>;
  purge(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRetentionRevision: number;
    idempotencyKey: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourcePurgeReceipt>;
  runGc(input: Readonly<{
    scope: ResultResourceGcScope;
    limit: number;
    cursor?: string;
    signal?: AbortSignal;
  }>): Promise<ResultResourceGcReceipt>;
}

export type Sha256Digest = Sha256Fingerprint;

export type ResultResourceRetentionControlV1 =
  | Readonly<{
      schemaVersion: 1;
      ref: ExactRef<"result-resource">;
      sessionRef: ExactRef<"session">;
      manifestDigest: Sha256Digest;
      retentionRevision: number;
      retention: ResultResourceRetention;
      updatedAtMs: number;
      state: "available";
    }>
  | Readonly<{
      schemaVersion: 1;
      ref: ExactRef<"result-resource">;
      sessionRef: ExactRef<"session">;
      manifestDigest: Sha256Digest;
      retentionRevision: number;
      retention: ResultResourceRetention;
      updatedAtMs: number;
      state: "purging";
      purgeCommandFingerprint: Sha256Digest;
      purgeGuardDigest: Sha256Digest;
      preparedAtMs: number;
      keyDestruction: "pending" | "unknown";
    }>
  | Readonly<{
      schemaVersion: 1;
      ref: ExactRef<"result-resource">;
      sessionRef: ExactRef<"session">;
      manifestDigest: Sha256Digest;
      retentionRevision: number;
      retention: ResultResourceRetention;
      updatedAtMs: number;
      state: "purged";
      purgeCommandFingerprint: Sha256Digest;
      purgeGuardDigest: Sha256Digest;
      keyDestroyed: true;
      cleanup: "pending" | "complete";
      purgedAtMs: number;
    }>;

/**
 * ITEM-04 consumer Port：ACT-008 只通过它销毁/核验/清理 ResultResource 与 orphan stage authority。
 * ITEM-02 之后必须接受能实现本 Port 的 Host resource authority；本 Item 不在 ITEM-02 文件发明 Host Port。
 * key/path/handle/cipher bytes/raw fence 永不进入 JS。SecureContentHostPort 调用数恒 0。
 */
export interface ResultResourcePurgeEffectsPort {
  destroyContentAuthority(input: Readonly<{
    ref: ExactRef<"result-resource">;
    manifestDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
    idempotencyKey: string;
  }>): Promise<ResultResourceDestroyedProof>;
  inspectContentDestruction(input: Readonly<{
    ref: ExactRef<"result-resource">;
    manifestDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceDestructionInspection>;
  destroyOrphanAuthority(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    authorityDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceOrphanDestroyedProof>;
  inspectOrphanDestruction(input: Readonly<{
    stageRef: ResultResourceOrphanStageRef;
    authorityDigest: Sha256Digest;
    purgeGuardDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<ResultResourceOrphanDestructionInspection>;
  cleanupCiphertext(input: Readonly<{
    target:
      | Readonly<{ kind: "published"; ref: ExactRef<"result-resource"> }>
      | Readonly<{ kind: "orphan"; stageRef: ResultResourceOrphanStageRef }>;
    purgeGuardDigest: Sha256Digest;
    destructionReceiptDigest: Sha256Digest;
    commandFingerprint: Sha256Digest;
  }>): Promise<Readonly<{
    cleanup: "pending" | "complete";
    cleanupReceiptDigest: Sha256Digest;
  }>>;
}

export interface ResultResourceDestroyedProof {
  readonly kind: "destroyed";
  readonly ref: ExactRef<"result-resource">;
  readonly manifestDigest: Sha256Digest;
  readonly purgeGuardDigest: Sha256Digest;
  readonly keyDestroyed: true;
  readonly destructionReceiptDigest: Sha256Digest;
  readonly cleanup: "pending" | "complete";
}

export interface ResultResourceOrphanDestroyedProof {
  readonly kind: "destroyed";
  readonly stageRef: ResultResourceOrphanStageRef;
  readonly purgeGuardDigest: Sha256Digest;
  readonly keyDestroyed: true;
  readonly destructionReceiptDigest: Sha256Digest;
  readonly cleanup: "pending" | "complete";
}

export type ResultResourceDestructionInspection =
  | Readonly<{ kind: "active" }>
  | Readonly<{ kind: "unknown" }>
  | Readonly<ResultResourceDestroyedProof>;

export type ResultResourceOrphanDestructionInspection =
  | Readonly<{ kind: "active" }>
  | Readonly<{ kind: "unknown" }>
  | Readonly<ResultResourceOrphanDestroyedProof>;

declare const orphanStageBrand: unique symbol;
export type ResultResourceOrphanStageRef = string & { readonly [orphanStageBrand]: true };

// Recovery capability / Clock 是 Session-owned semantic shape；composition负责投影 Host Contract。
// ACT-009 不 import/re-export Host Contract或validateHostManifest，不返回 hostInstanceId / attestation / commandIds。

export interface RecoveryCapabilityRequestV1 {
  readonly id: string;
  readonly minMajor: number;
  readonly minMinor: number;
  readonly required: boolean;
}

export interface RecoveryStatusClockReadingV1 {
  readonly wallTimeMs: number;
  readonly monotonicMs: number;
  readonly clockFingerprint: string;
}

export interface RecoveryStatusClockPort {
  now(): RecoveryStatusClockReadingV1;
}

export type RecoveryInspectionContext = "startup" | "live";

export type RecoverySourceCoverage = Readonly<{
  operation: "complete";
  event: "complete" | "pending" | "not-required" | "unavailable";
  resource: "complete" | "not-required" | "unavailable";
  externalOutcome: "complete" | "not-required" | "unavailable";
}>;

export interface RecoveryOperationFactV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"operation">;
  readonly sessionRef: ExactRef<"session">;
  readonly state: OperationState;
  readonly updatedAtMs: number;
  readonly aggregateDigest: Sha256Digest;
  readonly terminalBindingDigest?: Sha256Digest;
}

export type RecoveryExternalOutcomeV1 =
  | Readonly<{ kind: "not-applicable" }>
  | Readonly<{
      kind: "current-runtime-active";
      dispatchFenceDigest: Sha256Digest;
      livenessProofDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "known-not-dispatched";
      dispatchFenceDigest: Sha256Digest;
      proofDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "terminal-receipt";
      terminal: "completed" | "failed" | "cancelled";
      dispatchFenceDigest: Sha256Digest;
      receiptDigest: Sha256Digest;
      terminalBindingDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "outcome-unknown";
      dispatchFenceDigest: Sha256Digest;
      unknownFactDigest: Sha256Digest;
    }>;

export interface RecoveryAttemptFactV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"attempt">;
  readonly operationRef: ExactRef<"operation">;
  readonly state: AttemptState;
  readonly ordinal: number;
  readonly aggregateDigest: Sha256Digest;
  readonly dispatchFenceDigest?: Sha256Digest;
  readonly terminalBindingDigest?: Sha256Digest;
}

export type RecoveryEventSummaryV1 =
  | Readonly<{ kind: "not-required" }>
  | Readonly<{
      kind: "complete";
      streamRef: ExactRef<"event-stream">;
      lastSequence: bigint;
      tailDigest: Sha256Digest;
      terminalEventBindingDigest?: Sha256Digest;
    }>
  | Readonly<{
      kind: "projection-pending";
      streamRef: ExactRef<"event-stream">;
      intentDigest: Sha256Digest;
      durableThroughSequence: bigint;
    }>
  | Readonly<{
      kind: "gap";
      streamRef: ExactRef<"event-stream">;
      reliablePrefixDigest: Sha256Digest;
      gapDigest: Sha256Digest;
    }>;

export type RecoveryResourceSummaryV1 =
  | Readonly<{ kind: "not-required" }>
  | Readonly<{
      kind: "complete";
      publishedCount: number;
      bindingSetDigest: Sha256Digest;
      staging: "none" | "writing" | "releasable";
    }>
  | Readonly<{
      kind: "publish-pending";
      stageBindingDigest: Sha256Digest;
      terminalBindingDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "outcome-unknown";
      stageBindingDigest: Sha256Digest;
      unknownFactDigest: Sha256Digest;
    }>
  | Readonly<{
      kind: "cleanup-pending";
      bindingSetDigest: Sha256Digest;
    }>;

export interface RecoveryOperationObservationV1 {
  readonly schemaVersion: 1;
  readonly context: RecoveryInspectionContext;
  readonly operation: RecoveryOperationFactV1;
  readonly attempts: readonly RecoveryAttemptFactV1[];
  readonly controllingAttemptRef?: ExactRef<"attempt">;
  readonly externalOutcome: RecoveryExternalOutcomeV1;
  readonly event: RecoveryEventSummaryV1;
  readonly resource: RecoveryResourceSummaryV1;
  readonly coverage: RecoverySourceCoverage;
  readonly requiredCapabilities: readonly RecoveryCapabilityRequestV1[];
  readonly dispatchManifestDigest?: Sha256Digest;
  readonly observationDigest: Sha256Digest;
}

export type RecoveryStatusScope =
  | Readonly<{ kind: "runtime" }>
  | Readonly<{ kind: "session"; sessionRef: ExactRef<"session"> }>;

export interface RecoveryWindowCountsV1 {
  readonly relevantOperationCount: number;
  readonly runningOperationCount: number;
  readonly terminalLocalPendingCount: number;
  readonly reconciliationRequiredCount: number;
  readonly degradedOperationCount: number;
  readonly cleanupPendingCount: number;
  readonly resourceReconciliationRequiredCount: number;
}

export interface RecoveryStatusWindowV1 {
  readonly schemaVersion: 1;
  readonly scope: RecoveryStatusScope;
  readonly snapshotGenerationDigest: Sha256Digest;
  readonly sourceHealth:
    | "complete"
    | "event-degraded"
    | "resource-degraded"
    | "external-outcome-degraded";
  readonly counts: RecoveryWindowCountsV1;
  readonly observations: readonly RecoveryOperationObservationV1[];
  readonly requiredCapabilities: readonly RecoveryCapabilityRequestV1[];
  readonly windowDigest: Sha256Digest;
}

export interface RecoveryStatusSourcePort {
  readWindow(input: Readonly<{
    context: RecoveryInspectionContext;
    scope: RecoveryStatusScope;
    itemLimit: number;
    signal?: AbortSignal;
  }>): Promise<RecoveryStatusWindowV1>;
}

export type RecoveryCapabilityVerdict = "available" | "missing" | "incompatible";

export interface RecoveryCapabilityTruthV1 {
  readonly schemaVersion: 1;
  readonly manifestDigest: Sha256Digest;
  readonly negotiatedDigest: Sha256Digest;
  readonly verdicts: readonly Readonly<{
    request: RecoveryCapabilityRequestV1;
    verdict: RecoveryCapabilityVerdict;
  }>[];
  readonly truthDigest: Sha256Digest;
}

export interface RecoveryCapabilityTruthPort {
  inspectRequired(input: Readonly<{
    requests: readonly RecoveryCapabilityRequestV1[];
    signal?: AbortSignal;
  }>): Promise<RecoveryCapabilityTruthV1>;
}

export type RecoveryDecision =
  | "resumable"
  | "terminal_local"
  | "reconciliation_required";

export type RecoveryHealth = "complete" | "degraded";

export type RecoveryReasonCode =
  | "source_projection_incomplete"
  | "required_capability_missing"
  | "capability_manifest_drift"
  | "operation_reconciliation_required"
  | "attempt_outcome_unknown"
  | "external_outcome_unknown"
  | "resource_outcome_unknown"
  | "event_gap_detected"
  | "terminal_receipt_available"
  | "terminal_operation_committed"
  | "event_projection_pending"
  | "resource_publish_pending"
  | "current_runtime_active"
  | "dispatch_proved_not_started"
  | "attempt_prepared_no_dispatch"
  | "operation_prepared_no_attempt"
  | "resource_cleanup_pending"
  | "orphan_reconciliation_pending";

export interface RecoveryClassification {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly decision: RecoveryDecision;
  readonly health: RecoveryHealth;
  readonly reasonCodes: readonly RecoveryReasonCode[];
  readonly observationDigest: Sha256Digest;
  readonly classificationDigest: Sha256Digest;
}

export interface RecoveryClassifier {
  classify(input: Readonly<{
    observation: RecoveryOperationObservationV1;
    capabilities: RecoveryCapabilityTruthV1;
  }>): RecoveryClassification;
}

export function createRecoveryClassifier(): RecoveryClassifier;

export type RecoveryStatusKind = "idle" | "running" | "attention_required" | "degraded";

export interface RecoveryStatusItem {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly decision: RecoveryDecision;
  readonly health: RecoveryHealth;
  readonly reasonCodes: readonly RecoveryReasonCode[];
  readonly classificationDigest: Sha256Digest;
}

export interface RecoveryStatusSnapshot {
  readonly scope: RecoveryStatusScope;
  readonly status: RecoveryStatusKind;
  readonly runningOperationCount: number;
  readonly terminalLocalPendingCount: number;
  readonly reconciliationRequiredCount: number;
  readonly degradedOperationCount: number;
  readonly cleanupPendingCount: number;
  readonly resourceReconciliationRequiredCount: number;
  readonly items: readonly RecoveryStatusItem[];
  readonly truncated: boolean;
  readonly checkedAtMs: number;
  readonly sourceSnapshotDigest: Sha256Digest;
  readonly stateDigest: Sha256Digest;
}

export interface RecoveryStatusApi {
  inspect(input: Readonly<{
    scope: RecoveryStatusScope;
    itemLimit: number;
    signal?: AbortSignal;
  }>): Promise<RecoveryStatusSnapshot>;
}

export function createRecoveryStatusApi(input: Readonly<{
  source: RecoveryStatusSourcePort;
  capabilities: RecoveryCapabilityTruthPort;
  clock: RecoveryStatusClockPort;
  classifier: RecoveryClassifier;
}>): RecoveryStatusApi;
```

```ts
export interface SessionOperationError extends Error {
  readonly code:
    | "SESSION_INVALID" | "SESSION_NOT_FOUND" | "SESSION_ARCHIVED" | "SESSION_PURGING" | "REVISION_CONFLICT"
    | "SESSION_PURGE_PREVIEW_STALE" | "SESSION_REPLAY_RANGE_INVALID"
    | "PURGE_UNCERTAIN" | "OPERATION_NOT_FOUND" | "INVALID_TRANSITION"
    | "OPERATION_INVALID" | "ATTEMPT_NOT_FOUND" | "IDEMPOTENCY_CONFLICT" | "RECONCILIATION_REQUIRED" | "RETRY_NOT_SAFE" | "OPERATION_LIMIT_EXCEEDED" | "LEASE_LOST"
    | "EVENT_SEQUENCE_CONFLICT" | "EVENT_INVALID" | "CURSOR_INVALID" | "EVENT_GAP"
    | "SUBSCRIPTION_INVALID" | "SUBSCRIPTION_LIMIT_EXCEEDED" | "SUBSCRIPTION_CONCURRENT_NEXT"
    | "SUBSCRIPTION_UNAVAILABLE" | "SUBSCRIPTION_OVERFLOW" | "SUBSCRIPTION_CANCELLED" | "RESOURCE_INVALID"
    | "RESOURCE_NOT_FOUND" | "RESOURCE_INTEGRITY_FAILED" | "RESOURCE_EXPIRED"
    | "RESOURCE_CANCELLED" | "RESOURCE_READ_CONCURRENT_NEXT" | "RESOURCE_UNAVAILABLE"
    | "RANGE_INVALID" | "RESOURCE_IN_USE" | "RESOURCE_REGENERATION_ATTEMPT_INVALID" | "GC_LEASE_LOST"
    | "RESOURCE_RETENTION_INVALID" | "RESOURCE_RETENTION_CANCELLED"
    | "RESOURCE_PURGE_CANCELLED" | "RESOURCE_GC_CANCELLED" | "RESOURCE_PURGE_UNAVAILABLE"
    | "RESOURCE_SOURCE_INVALID" | "RESOURCE_SOURCE_REPLACED" | "RESOURCE_SOURCE_DENIED"
    | "RESOURCE_TOO_LARGE" | "RESOURCE_BATCH_TOO_LARGE" | "RESOURCE_INTAKE_CANCELLED"
    | "RESOURCE_INTAKE_RECONCILIATION_REQUIRED"
    | "RECOVERY_EVIDENCE_CORRUPT" | "RECOVERY_CAPABILITY_MISSING"
    | "RECOVERY_STATUS_INVALID" | "RECOVERY_STATUS_CANCELLED"
    | "OPERATION_NOT_TERMINAL" | "PROJECTION_CURSOR_INVALID";
  readonly retry: "never" | "same_input" | "new_operation" | "after_reconcile";
  readonly recovery: "fix_input" | "refresh_ref" | "retry_as_new" | "reconcile" | "repair_storage";
  readonly sessionRef?: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly resourceRef?: ExactRef<"result-resource">;
  readonly streamRef?: ExactRef<"event-stream">;
  readonly lastDeliveredCursor?: EventCursor;
  readonly causeRef?: string;
  readonly currentRevision?: number;
}
```

`SessionOperationError`只冻结跨ITEM-04 Application boundary的结构性统一surface与closed union；它不是必须由某个central source导出的class或factory。各Application source-local private implementation负责自己拥有的code family：ACT-006的`application/event-subscription.ts`是八个subscription code的唯一source owner，private `EventSubscriptionError`必须符合上面字段、`retry`/`recovery`和optional context的结构约束。ACT-005 reader的`CURSOR_INVALID`/`EVENT_GAP`进入subscription boundary时只供分类，必须转换为fresh frozen safe error并丢弃原对象/raw cause。后续public facade只作结构投影，不复制policy、增加第二subscription error owner或要求不存在的central factory。

`currentRevision` 必须且只可出现在 `code="REVISION_CONFLICT"`，值为 integer `0..2147483647` 且拒绝 negative zero；任何其他 code 带该字段、conflict 缺该字段或非法值都属于 malformed error，不能交给 public consumer。`SESSION_INVALID` 只表示 closed Session command/domain value 不合法，不回显被拒输入。

ResultResource publish的unknown-response映射必须唯一：authoritative inspection证明同fingerprint已published时返回原snapshot；signal已abort且仍为staging时返回`RESOURCE_CANCELLED`；signal未abort且仍为staging时返回`RESOURCE_UNAVAILABLE`，固定`retry="same_input"`、`recovery="repair_storage"`，只允许caller使用同一idempotency key与完全相同command显式resume。inspect返回`absent`、关系矛盾、malformed或仍无法证明时返回`RECONCILIATION_REQUIRED`，固定`retry="after_reconcile"`、`recovery="reconcile"`；不得自动重新消费caller stream/Attempt。

Owner 由 Runtime 注入。Consumers 不能持有 repository/writer，只能获得 `OperationCommandPort` 的窄 capability 或 public handle。

## Exact transition table

| Entity | From | Command | To | 额外条件 |
|---|---|---|---|---|
| Operation | prepared | `prepareAttempt` | running | Attempt prepared以single aggregate CAS durable |
| Operation | running | settle retryable non-final failure | running | Attempt failed且`retryEligible=true`；Operation无terminal |
| Operation | running | fail prepared Attempt retryable non-final | running | current last Attempt必须prepared且无dispatch/resolution/evidence；cause own-key absent；Attempt failed且`retryEligible=true`；复用`fail-preparation` fact |
| Operation | running | fail prepared Attempt final | failed | current last Attempt必须prepared且无dispatch/resolution/evidence；optional safe cause在command/fact fingerprint/Attempt/Operation terminal一致绑定；Attempt/Operation failed且`retryEligible=false`；Product Function legacy省略cause并委托此branch |
| Operation | running | prepare safe retry Attempt | running | previous Attempt failed且retryEligible；safe retry fingerprint present；new ordinal+1 |
| Operation | prepared | cancel | cancelled | 零 dispatch |
| Operation | prepared | fail validation | failed | 零 dispatch |
| Operation | running | settle success/final failure/cancel | completed/failed/cancelled | terminal receipt 与 Attempt 同事务 |
| Operation | running | mark unknown | reconciliation_required | 已 dispatch 且结果不可证明 |
| Operation | reconciliation_required | reconcile receipt | completed/failed/cancelled | 人工/Host evidence exact digest |
| Operation | completed/failed/cancelled | replay | unchanged | 零新 Attempt/外部调用 |
| Operation | failed/cancelled | retryAsNewOperation | unchanged；返回新 prepared Operation | 新 id/key，`retryOf` 指向旧 Operation |
| Attempt | prepared | `markDispatched` | dispatched | 独立Application command；caller不传lease fence；只`applied`授权一次dispatch |
| Attempt | prepared | cancel | cancelled | 零 dispatch |
| Attempt | dispatched | accepted first-content source fact | receiving | producer先持久化immutable safe event intent；journal投影可滞后且不回滚Attempt |
| Attempt | dispatched/receiving | settle | committed/failed/cancelled | 一次 terminal receipt |
| Attempt | dispatched/receiving | lose result evidence | unknown | 不可自动重放 |
| Attempt | unknown | reconcile receipt | committed/failed/cancelled | exact external/Host receipt |
| RetentionControl | available | `setRetention` changed target | available | `expectedRetentionRevision` exact；未过期；`until.expiresAtMs` 严格大于本次唯一 Clock wall；revision exact `+1` |
| RetentionControl | available | `setRetention` structural-equal target | unchanged | `applied=false`；仍保留 command fact；不改 `updatedAtMs` |
| RetentionControl | available and expired | `setRetention` any | unchanged + `RESOURCE_EXPIRED` | write 0；不可 rescue 为 session/pinned/until |
| RetentionControl | available | `preparePublishedPurge` | purging | 同一 transaction 关闭 new reference、active count exact 0、control `N→N+1` |
| RetentionControl | available | `preparePublishedPurge` in-use | unchanged + `RESOURCE_IN_USE` | Host/destroy 0；无 count/consumer 泄漏 |
| RetentionControl | purging | `acceptKeyDestruction` | purged | 只接受 literal `keyDestroyed:true` + exact ref/manifest/guard |
| RetentionControl | purging | destroy outcome unknown | purging `keyDestruction="unknown"` | `PURGE_UNCERTAIN`；不自动 destroy/rollback/重建 |
| RetentionControl | purged cleanup pending | `recordCleanup` | purged cleanup complete | 不再 destroy；original purge receipt 不改写 |
| RetentionControl | purged / foreign / absent | `setRetention` | `RESOURCE_NOT_FOUND` | 同形；write 0 |

所有未列 transition 返回 `INVALID_TRANSITION`；terminal entity 不被覆盖。`pinned` 只排除 automatic expired GC；explicit purge 与已确认 Session purge 仍可删除。纯 lineage 不阻止正文 purge。

## Contract 表

| Contract ID | Surface | Exact input/output | Error codes | Mock / consumers | Version |
|---|---|---|---|---|---|
| CTR-ITEM-04-001 | `runtime.sessions` core + internal Session domain/application/repository source | public typed create/exact-ref get/list、active↔archived restore、preview+purge；mutation带key+expectedRevision并返回immutable snapshots/pages/receipts。pure core拥有identity/transition/P0 projection；application/repository拥有owner-bound 3-codec command/claim/session CAS、claim 0→1 reserved + 1→2 committed 双ledger key、lease-less receipt exact presence、current/key/pure-proposal逐edge relation、command fact只增不改、single-writer、one Clock sample、Host-only encrypted key provision与two-phase destroy/recovery；no latest ref/no synthesized claim/no JS key/no auto replay。title/tags/favorite只由P1 CTR-ITEM-04-012扩展 | Session codes `SESSION_INVALID`、`SESSION_NOT_FOUND`、`SESSION_ARCHIVED`、`SESSION_PURGING`、`REVISION_CONFLICT(currentRevision)`、`INVALID_TRANSITION`、`PURGE_UNCERTAIN`、`IDEMPOTENCY_CONFLICT`；ITEM-02 Clock/Store/Secure/Host errors保持其safe code | literal lifecycle + exact 24-schedule/18-negative/9-codec service fixture，逐row比较observed result/Host/Clock/distinct commits/Session/command；independent hash/codec/transition/Atomic-receipt/every-edge mutation oracle、core/command/claim corruption matrix、Memory repo；App/Function/Agent/ITEM-27 | Session core/repository codec/command preimage schema 1、metadata fingerprint 1；claim ledger key/ref exact-read/fact-retention/state/ref/key-proof/error/owner/CAS/stage变化breaking；SemVer；encrypted create gated by accepted WO-ITEM-02-005-A |
| CTR-ITEM-04-002 | Operation command/query + internal pure/durable single aggregate | accepted pure create/retry/transition/project与unique refs；owner-bound `operation.aggregate/prologue.operation.aggregate@1`；embedded bounded command facts，event-producing新fact可含exactly one immutable `CanonicalEventIntentV1`且command fingerprint绑定完整intent；per-ID FIFO + internal 30s lease + fenced CAS；new command one Clock/one Domain/最多one commit；exact get/list/terminal safe projection | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`REVISION_CONFLICT(currentRevision)`、`INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`RETRY_NOT_SAFE`、`OPERATION_LIMIT_EXCEEDED`；ITEM-02 Lease/Clock/Store safe errors | accepted Domain 36 + ACT-004 24 fixture/8 descriptor + ACT-005 outbox relation regression；Model/Function/Agent/Tool/Effect | Domain/stored aggregate/fact/command preimage/query projection schema 1；fact event-intent extension 1；one-commit/fact retention/lease/state/edge/ref/error变化breaking |
| CTR-ITEM-04-122 | Operation command-fact replay canonical projection correction | event-producing Operation command首次provisional intent与repository读回validated intent必须先投影到同一Operation-specific schema-1 preimage：outer intent/source保持既有顺序，source排除self fingerprint，safePayload exact `commandKind,commandPayloadDigest,operationKind,operationRevision,operationState,attemptRevision?`；same key/command/original refs replay historical fact | 沿用CTR-002；same payload不得误报`IDEMPOTENCY_CONFLICT`；五类command任一已冻结有效payload等价类drift仍必须conflict，existing binding mismatch保持原错误；corrupt relation仍fail closed | `FX-ITEM-04-125`五command+response-loss/restart+完整有效payload矩阵；accepted `canonical-event-source-union.test.ts`锁定generic Event byte compatibility；`provider-usage-terminal.test.ts`真实证明`applied→replayed→new-key no_change`；existing Operation/Usage tests | Contract/doc revision 1；stored aggregate/command/event schema、既有first-applied fingerprints与immutable facts byte-compatible，public/Port/state/security/idempotency语义不变 |
| CTR-ITEM-04-123 | Recovery status module-core topology | schema-1 observation/window/truth、pure classifier与status inspect归Session core；internal `HostCapabilityRequest/ClockPort` nominal owner改为Session-owned request/clock Port且runtime shape不变；operation/attempt/session/event-stream分别复用唯一decoder，只有event-stream保留允许`/`的Event grammar；旧三flat specifier删除无shim | 沿用CTR-007；invalid仍`RECOVERY_EVIDENCE_CORRUPT`或既有status错误，Host/raw事实不进入core | production/package consumer 0；testing/composition 2；direct import tests 4 + topology 1；clean-installed只作package/public非回归；native recovery/Runtime facade仍unavailable | topology revision 1；internal nominal Port source/name改变；recovery runtime shape/schema/wire/digest/reason/public/API/runtime capability不变 |
| CTR-ITEM-04-003 | canonical event writer/page-reader + internal Store Port | internal producer提交immutable `CanonicalEventIntentV1`；source闭集为已accepted Operation fact + additive Board mutation fact + additive Agent Run transition fact。generic validator校验Board/Agent ID↔primary ID与ref absence/presence；Operation generic validator/wire/fingerprint byte-compatible且exact ID relation只归accepted repository。writer在owner-bound stream lease内分配sequence并返回receipt；record codec不依赖source；page-reader要求exact stream ref、optional operation/attempt filter、opaque cursor与limit `1..200`。writer/page-reader分离，ACT-005无subscribe；Store Port提供append/read/inspect且不暴露physical offset | `EVENT_INVALID`、`IDEMPOTENCY_CONFLICT`、`CURSOR_INVALID`、`EVENT_GAP`、`EVENT_SEQUENCE_CONFLICT`、`RECONCILIATION_REQUIRED`；foreign source unavailable/gap在producer/drain边界处理，不伪造journal error；ITEM-02 Lease/Storage safe errors保持稳定映射 | existing exact 100-case `FX-ITEM-04-004` + additive exact24 `FX-ITEM-04-123` + accepted Journal/Lease/WO-ITEM-02-004-A；ITEM-09/08 internal producers，08-007/ITEM-15/24 reader only；generic seam不证明foreign fact | event envelope/cursor/payload registry 1；source union additive minor；Operation wire/fingerprint unchanged；sequence/stream generation/digest/Port method set breaking；retained Journal append identity primitive已accepted |
| CTR-ITEM-04-004 | event subscription/backpressure | 独立exact stream/filter/after + required `bufferLimit ∈ [1,256]` + opaque AbortSignal；lazy AsyncIterator固定reader limit1；injected `EventJournalWakePort`只作hint；queue encoded safe payload≤1MiB；Runtime/stream active caps 64/16 | ordered canonical event；delivery cursor只随`next()`推进；`SUBSCRIPTION_INVALID`、`SUBSCRIPTION_LIMIT_EXCEEDED`、`SUBSCRIPTION_CONCURRENT_NEXT`、`CURSOR_INVALID`、`EVENT_GAP`、`SUBSCRIPTION_UNAVAILABLE`、`SUBSCRIPTION_OVERFLOW`、`SUBSCRIPTION_CANCELLED` | exact108 scripted reader/wake/slow subscriber；OperationHandle、ITEM-08/17/24 | subscription/queue policy 1；cursor schema 1；buffer/cap/wake/iterator semantics breaking；writer/Journal/adapter不在surface |
| CTR-ITEM-04-005 | ResultResource semantic create/get/list/read/regenerate + internal Store/prerequisite Ports + `bindForUse`（ACT-007-B） | required metadata/declaredBytes/maxBytes/expectedContentDigest、single-consumer async chunks、lineage/retention/key/signal；attempt-produced create用paired optional `producedByOperationRef + producedByAttemptRef`，regenerate用required `regenerationOperationRef + regenerationAttemptRef`定位retained dispatch relation并做source CAS；producer identity固定为`{attemptRef,attemptFenceDigest}`，仅两项都same才拒绝，同Attempt ref+不同dispatch fence允许；exact ref/range；一个authoritative semantic publish；返回immutable ref/metadata/page/bounded verified stream。`bindForUse`：same-Session published refs first-occurrence `1..32` + closed purpose → metadata bindings + `batchGuardDigest`；`openVerifiedRead`/body/path=0；不写 in-use。literal guard hex已由accepted `WO-ITEM-04-007-B`闭合 | `RESOURCE_INVALID`、`RESOURCE_CANCELLED`、`RESOURCE_NOT_FOUND`、`RESOURCE_INTEGRITY_FAILED`、`RESOURCE_EXPIRED`、`IDEMPOTENCY_CONFLICT`、`RESOURCE_REGENERATION_ATTEMPT_INVALID`、`RANGE_INVALID`、`RESOURCE_TOO_LARGE`、`REVISION_CONFLICT(currentRevision)`、`RESOURCE_READ_CONCURRENT_NEXT`、`RESOURCE_UNAVAILABLE`、`RECONCILIATION_REQUIRED`。binding Session missing/foreign/stale→`RESOURCE_NOT_FOUND`；Attempt relation missing/foreign/stale→`RESOURCE_REGENERATION_ATTEMPT_INVALID`；Host `RUNTIME_NOT_READY|HOST_CAPABILITY_MISSING|STORAGE_UNAVAILABLE`→`RESOURCE_UNAVAILABLE`；corrupt envelope/fact、`STORAGE_CORRUPT|HOST_RESPONSE_INVALID`→`RECONCILIATION_REQUIRED`；这些binding/composition失败均Store/Clock/body=0。source/next producer identity两项都same也为`RESOURCE_REGENERATION_ATTEMPT_INVALID`，但发生在source manifest读取后的Application比较：`store.getPublished(sourceRef)=1`，其他ResultResource Store methods=0、Clock=0、body=0。bindForUse integrity/malformed仍映`RECONCILIATION_REQUIRED`，与expired/unavailable分码；foreign/absent/purged同形`RESOURCE_NOT_FOUND` | exact136 corruptible semantic Store/readonly fence fake + `FX-ITEM-04-023` exact24 bind oracle + `FX-ITEM-04-124` production relation/error oracle；Model/Function/Agent/Artifact/ITEM-27；ACT-011复用同Port实现真实encrypted native adapter | source-internal create/regenerate input与prerequisite Port revision 2；manifest/index/chunk/command format 1且manifest v1不加Operation字段；use-guard/batch-guard preimage 1；ACT-007 fake不声明encryption/durability；retention/purge/GC与Host intake不在本surface；bind 不授权 dispatch |
| CTR-ITEM-04-006 | ResultResource retention/purge/internal GC | `expectedRetentionRevision` + key → narrow mutation/purge receipt；internal `runGc({scope,limit,cursor?,signal?})` 一次 Clock sample，禁止 `leaseFence`/`expiresBeforeMs`/holder；snapshot CAS 与 content `ref.revision` 分离；ITEM-04 consumer `ResultResourcePurgeEffectsPort` 是 Host resource authority 的唯一消费面 | `RESOURCE_INVALID`、`CURSOR_INVALID`、`RESOURCE_RETENTION_INVALID`、`RESOURCE_RETENTION_CANCELLED`、`RESOURCE_PURGE_CANCELLED`、`RESOURCE_GC_CANCELLED`、`RESOURCE_NOT_FOUND`、`RESOURCE_EXPIRED`、`REVISION_CONFLICT(currentRevision=retentionRevision)`、`IDEMPOTENCY_CONFLICT`、`RESOURCE_IN_USE`、`GC_LEASE_LOST`、`RESOURCE_PURGE_UNAVAILABLE`、`PURGE_UNCERTAIN`、`RECONCILIATION_REQUIRED` | `FX-ITEM-04-017` exact128；ACT-007 current projection、ACT-009/010/011/012-A/014/016；ITEM-02 必须后置接受能实现 PurgeEffects 的 Host authority | retention-control/purge-ledger/GC-cursor/preimage `1`；SecureContent 调用数恒 0 |
| CTR-ITEM-04-007 | Recovery classifier / safe status snapshot | owner-bound consistent `RecoveryStatusSourcePort.readWindow` + `RecoveryCapabilityTruthPort.inspectRequired` + one Clock + pure sync `classify`；input 是 closed observation / capability truth / Runtime-or-Session scope + `itemLimit ∈ [0,64]`，不是 raw snapshot、`evidenceRefs` 或 caller `hostManifestDigest`。返回 `decision + health`、closed 18-code reasons、six full counts 与 bounded `idle/running/attention_required/degraded` snapshot。`externalOutcome` 只认 Operation-owned closed proof | `RECOVERY_STATUS_INVALID`、`RECOVERY_STATUS_CANCELLED`、`SESSION_NOT_FOUND`、`RECOVERY_CAPABILITY_MISSING`、`RECOVERY_EVIDENCE_CORRUPT` | scripted consistent window + verdict + VirtualClock；Runtime startup / ACT-010/011/014 / ITEM-03/05/17/25/27 只读 | observation/classification/status/preimage/FX-007/011 schema 1；no status-bar DTO；writes/effects 0 |
| CTR-ITEM-04-008 | Public retry linkage | exact failed/cancelled Operation + new key + allowed override digest；返回 new prepared Operation with `retryOf`，old unchanged | `OPERATION_NOT_TERMINAL`、`RETRY_NOT_SAFE`、`IDEMPOTENCY_CONFLICT` | operation fixture；Function/App recovery | linkage schema 1 |
| CTR-ITEM-04-009 | Event read-only projection port | ITEM-24 receives `read/subscribe` capability without append token；返回 same event page/stream，no writer | `PROJECTION_CURSOR_INVALID` maps from cursor error | projection fake；ITEM-24 only | follows CTR-ITEM-04-003 and CTR-ITEM-04-004 |
| CTR-ITEM-04-010 | Session directory / archive restore / purge preview（P0） | owner-bound safe directory query + stable cursor + active↔archived restore；preview digest required by key-first purge；P0 不实现 tags/favorite filter 或 metadata mutation | `SESSION_NOT_FOUND`、`REVISION_CONFLICT`、`CURSOR_INVALID`、`SESSION_PURGE_PREVIEW_STALE`、`PURGE_UNCERTAIN` | directory/recycle fixture；native App shell/ITEM-27/30 | directory/preview schema 1；P0；no product view state |
| CTR-ITEM-04-011 | read-only Session replay（P1） | exact Session ref + optional through/range cursors；返回 immutable complete/partial projection 与 canonical events | `SESSION_NOT_FOUND`、`CURSOR_INVALID`、`EVENT_GAP`、`SESSION_REPLAY_RANGE_INVALID` | frozen journal projector；history/export/ITEM-30 | replay projection schema 1；P1 independent release gate；zero write capability |
| CTR-ITEM-04-012 | Session metadata / tags / favorite（P1） | exact Session ref + expected revision + normalized title/tags/favorite mutation；directory filters bind owner/query/sort/revision | `SESSION_NOT_FOUND`、`REVISION_CONFLICT`、`CURSOR_INVALID`、`SESSION_METADATA_INVALID`、`IDEMPOTENCY_CONFLICT` | Nexus metadata/favorite fixture；native App/ITEM-27/30 | metadata/filter schema 1；P1 independent release gate；no view state |
| CTR-ITEM-04-013 | verified remote projection import use-case（P2） | ITEM-26 SyncPort pull staging ref、remote cursor/base revision、content digests、source device/attestation、owner/schema envelope、idempotency key；validate 后经 ITEM-04 application service append/import | `SYNC_IMPORT_UNAVAILABLE`、`SYNC_IMPORT_OWNER_MISMATCH`、`SYNC_IMPORT_SCHEMA_UNSUPPORTED`、`SYNC_IMPORT_DIGEST_INVALID`、`SYNC_IMPORT_BASE_CONFLICT`、`SYNC_IMPORT_RECONCILIATION_REQUIRED` | synthetic sync staging fake；ITEM-26 only | import schema 1；P2；not public in V1；ITEM-04 remains sole local journal writer |
| CTR-ITEM-04-014 | Host-side ResultResource streaming intake（P0） | consume CTR-ITEM-13-013；`1..32` Host-issued `OpaqueFileRef` + per-item/total byte caps + exact Session/retention/lineage/key；native Host inspect→direct staging stream→digest/identity recheck→atomic manifest-set publish | `RESOURCE_SOURCE_INVALID`、`RESOURCE_SOURCE_REPLACED`、`RESOURCE_SOURCE_DENIED`、`RESOURCE_TOO_LARGE`、`RESOURCE_BATCH_TOO_LARGE`、`RESOURCE_INTAKE_CANCELLED`、`RESOURCE_INTAKE_RECONCILIATION_REQUIRED` | bounded native stream fake + real Tauri files；Pocket Museum/Collision/Flyleaf source | intake protocol 1；M-07/REL-03/REL-06；no WebView bytes；ITEM-13 owns source Port |
| CTR-ITEM-04-015 | testing-only Memory composition / parity factory | `createSessionOperationResourceMemory({schemaVersion:1,seed,runtimeIdentity,clock,faultPlan})` → frozen kit `{kind:"memory",capabilities,apis,controller}`。`apis` 只暴露 accepted CTR-001～007 application surfaces；`apis.resultResources` 必须是 `ResultResourceApi & ResultResourceUseBindingPort`。composition 始终注入 Memory `ResourceReferenceTxnPort`（挂在 `session-operation.ts`，一次 generation barrier）；无 `resourceUse` 仍 004 单 CAS。`controller.inspect` 同步安全计数/digest；`crashAndReopen` 只重建 view。capability 固定 `securityEvidence:"none"`、`durability:"process_memory_only"`、`processRestart:false`、`crossProcessCoordination:false`、`resourceContentProtection:"plaintext_process_memory"`。16 semantic fault points，read-only 两点只允许 `before_call`。不复制 CTR-001～007 state owner | factory `RUNTIME_OPTIONS_INVALID`、`RUNTIME_IDENTITY_REJECTED`、closed-view `RUNTIME_NOT_READY`；Port/Application 错误仍归原 CTR；capacity `STORAGE_UNAVAILABLE` | VirtualClock + one-shot semantic fault；ACT-011/014-A 只读 | factory/capability/fault/reopen/inspection schema 1；`FX-ITEM-04-018` predecessor **849** + local **96**；不得声称 Host/Keychain/process-crash |
| CTR-ITEM-04-016 | session-persistence domain（001-C） | closed `{ persistence }` → frozen `{ persistence }`；`ephemeral\|encrypted` | `SESSION_INVALID` | focused `FX-ITEM-04-026`；后继 001 session core | `1`；key destroy / 011 整页进入本切片为 breaking |
| CTR-ITEM-04-017 | session-state domain（001-D） | closed `{ state }` → frozen `{ state }`；`active\|archived\|purging\|purged` | `SESSION_INVALID` | focused `FX-ITEM-04-027`；后继 001 session core | `1`；转移表 / 011 整页进入本切片为 breaking |
| CTR-ITEM-04-018 | operation-kind domain（003-B） | closed `{ kind }` → frozen `{ kind }`；7 字面 | `OPERATION_INVALID` | focused `FX-ITEM-04-028`；后继 003 aggregate | `1`；aggregate / 011 整页进入本切片为 breaking |
| CTR-ITEM-04-019 | result-resource-kind domain（007-D） | closed `{ kind }` → frozen `{ kind }`；`text\|binary\|json\|multimodal\|evidence` | `RESOURCE_INVALID` | focused `FX-ITEM-04-029`；后继 007 resource core | `1`；body / bind / 011 整页进入本切片为 breaking |
| CTR-ITEM-04-020 | result-resource-purpose domain（007-E） | closed `{ purpose }` → frozen `{ purpose }`；`model-input\|function-input\|tool-input\|artifact-read\|export` | `RESOURCE_INVALID` | focused `FX-ITEM-04-030`；后继 007-B bind | `1`；bind / 011 整页进入本切片为 breaking |
| CTR-ITEM-04-021 | attempt-state domain（003-C） | closed `{ state }` → frozen `{ state }`；7 字面且 `unknown` 合法 | `OPERATION_INVALID` | focused `FX-ITEM-04-031`；后继 003 aggregate | `1`；aggregate / 011 整页进入本切片为 breaking |
| CTR-ITEM-04-022 | preparation stage-edge domain（003-D） | closed `{ currentStage, nextStage, factKind }` → frozen 三元组；四邻接 | `OPERATION_INVALID` | focused `FX-ITEM-04-032`；后继 004 Preparation Port | `1`；Port / CAS / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-023 | prepared-input write-intent domain（007-F） | closed 四键 → frozen write intent；字面 `preparation_input` / `application/json` | `RESOURCE_INVALID` | focused `FX-ITEM-04-033`；后继 persist Port | `1`；persist / body / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-024 | preparation begin-intent domain（004-C） | closed 七键 → frozen begin intent；字面 `product_function` | `OPERATION_INVALID` | focused `FX-ITEM-04-034`；后继 Preparation Port | `1`；CAS / Port / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-025 | prepared-input persist-record domain（007-G） | closed 五键 → frozen persist record；size `1..16777216` | `RESOURCE_INVALID` | focused `FX-ITEM-04-035`；后继 Store write | `1`；Store / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-026 | preparation begin-proposal domain（004-D） | closed `{ intent, nowMs }` → frozen after 投影；running + prepared ordinal 1 | `OPERATION_INVALID` | focused `FX-ITEM-04-036`；后继 004 CAS | `1`；CAS / Port / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-027 | preparation deadline-gate domain（004-E） | closed 三键 → `{ outcome: active\|expired }` | `OPERATION_INVALID` | focused `FX-ITEM-04-037`；后继 checkDeadline Port | `1`；Clock / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-028 | preparation begin CAS application（004-F） | closed 七键 → 一次 Clock + 一次 CAS 提交 004-D after-record；envelope rev 1 / operation rev 2 | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-038`；后继 05-007 begin Port | `1`；007 整页 / callContext / 新 command kind 进入本切片为 breaking |
| CTR-ITEM-04-029 | prepared-input Store write（007-H） | closed 八键 → 已有 Store publish；preparation fence 代替 dispatch | `RESOURCE_INVALID`、`RESOURCE_UNAVAILABLE`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT` | focused `FX-ITEM-04-039`；后继 05-007 write Port | `1`；callContext / 007 整页 / Domain 配对进入本切片为 breaking |
| CTR-ITEM-04-030 | prepared-input recover（007-I） | closed 五键 → 007-H receipt 去掉 valueFingerprint；publish=0 | `RESOURCE_INVALID`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT` | focused `FX-ITEM-04-040`；后继 05-007 recover | `1`；callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-031 | prepared-input body read（007-J） | closed 五键 → fresh Uint8Array；publish=0 | `RESOURCE_INVALID`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RESOURCE_INTEGRITY_FAILED` | focused `FX-ITEM-04-041`；后继 05-007 / WO-008 read | `1`；callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-032 | preparation deadline check application（004-G） | closed 三键 → `{ outcome: active\|expired }`；get+Clock，commit=0 | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE` | focused `FX-ITEM-04-042`；后继 05-007 checkDeadline | `1`；callContext / recordStage / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-033 | preparation inspect application（004-H） | closed `{ operationRef }` → resume `operation_prepared` + 空 facts；Clock/commit=0 | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-043`；后继 05-007 inspect / resume | `1`；callContext / recordStage / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-034 | preparation stage-proposal domain（004-I） | closed 五键 → after 投影；op/attempt rev +1，状态不变 | `OPERATION_INVALID` | focused `FX-ITEM-04-044`；后继 004-J CAS | `1`；CAS / 003 转移表 / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-035 | preparation stage CAS application（004-J） | closed 六键 → 一次 Clock + 一次 CAS 提交 004-I after；第一邻接 rev 3 | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE` | focused `FX-ITEM-04-045`；后继 05-007 recordStage | `1`；callContext / 后继三边 / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-036 | preparation stage follow-on CAS（004-K） | 同一方法放开其余三边；currentStage 由已有 stage fact 条数推导 | 同 004-J | focused `FX-ITEM-04-046`；后继 05-007 其余 recordStage | `1`；callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-037 | preparation inspect follow-on（004-L） | closed `{ operationRef }` → resume 当前 stage + 空 facts | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-047`；后继 05-007 inspect | `1`；callContext / finalize / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-038 | preparation finalize-proposal domain（004-M） | closed `{ record, nowMs }` → after 投影；stage=`ready`；rev +1，状态不变 | `OPERATION_INVALID` | focused `FX-ITEM-04-048`；后继 004-N CAS | `1`；CAS / binding / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-039 | preparation finalize CAS application（004-N） | closed 四键 → 一次 Clock + 一次 CAS 提交 004-M after；四边后 rev 7 | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE` | focused `FX-ITEM-04-049`；后继 05-007 finalize | `1`；callContext / binding / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-040 | preparation inspect ready（004-O） | closed `{ operationRef }` → resume `ready` + 空 facts | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-050`；后继 05-007 inspect ready | `1`；callContext / binding / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-041 | preparation finalize binding digest（004-P） | closed 六键 → finalize CAS，payload 含 `bindingDigest` / `preparedFingerprint` | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE` | focused `FX-ITEM-04-051`；后继 inspect binding | `1`；完整 binding 对象 / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-042 | preparation inspect binding digest（004-Q） | 004-P finalize 后 resume `ready` + `binding` 两 digest；004-N 无该键 | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-052`；后继 05-007 inspect | `1`；完整 binding 对象 / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-043 | preparation fail-preparation domain（003-E） | running + last prepared → failed/failed；007-F 七码 | `OPERATION_INVALID`、`INVALID_TRANSITION` | focused `FX-ITEM-04-053`；后继 004 fail CAS | `1`；改 fail-validation / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-044 | preparation fail-preparation CAS（004-R） | closed 五键 → 一次 CAS 提交 003-E / 003-F | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`CLOCK_UNSAFE` | focused `FX-ITEM-04-054`；后继 05-007 fail | `1`；callContext / binding / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-045 | preparation fail-preparation copy（003-F） | failed + failed terminal 允许无 dispatch；003-E after 可 copy | copy 失败=`undefined` | focused `FX-ITEM-04-055`；后继 004-R CAS | `1`；改转移表 / 发明 dispatch digest / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-046 | preparation inspect fail（004-S） | fail-preparation 后 `outcome=failed` + 原 `errorCode`；resume 不变 | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-056`；后继 05-007 inspect fail | `1`；callContext / 完整 binding / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-047 | preparation deadline follow-on prefix（004-T） | 同一 checkDeadline：前缀允许 `0..4` 条 stage fact；started=begin Clock | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE` | focused `FX-ITEM-04-057`；后继 05-007 checkDeadline | `1`；persist total / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-048 | preparation stage fact payload（004-U） | 同一 recordStage：stored fact 带 `{ currentStage, nextStage, fact }` | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE` | focused `FX-ITEM-04-058`；后继 inspect facts | `1`；inspect 投影 / persist total / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-049 | preparation inspect facts prefix（004-V） | 同一 inspect：resume `facts` 为 durable prefix；fail 仍 `[]` | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-059`；后继 05-007 inspect | `1`；callContext / persist total / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-050 | preparation begin persist total（004-W） | 同一 begin：`prepare-operation` fact 带 `{ operationTotalMs }`；fingerprint 不变 | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE` | focused `FX-ITEM-04-060`；后继 checkDeadline 读 stored total | `1`；改 fingerprint / checkDeadline 闭集 / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-051 | preparation deadline stored-total reconcile（004-X） | 同一 checkDeadline 三键；stored 缺失或 ≠ caller → `RECONCILIATION_REQUIRED` | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE` | focused `FX-ITEM-04-061`；后继 05-007 checkDeadline | `1`；改成两键 / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-052 | preparation deadline clock read（004-Y） | 004-X 同三键 → `{ started, expires, clockFingerprint }`；零 Clock | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-062`；后继 05 DeadlineV1 | `1`；007-D / DeadlineV1 / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-053 | preparation inspect cancel（004-Z） | cancel-operation 后 `outcome=cancelled` + `FUNCTION_CANCELLED`；fail / resume 不变 | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-063`；后继 05-007 inspect / signal | `1`；AbortSignal / reasonCode / callContext / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-054 | preparation cancelled signal（004-AA） | 004-Z cancelled 五键 → `{ signal }` 且 `aborted===true` | `OPERATION_INVALID` | focused `FX-ITEM-04-064`；后继 05 wrap / live abort | `1`；controller 登记 / callContext / abort reason / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-055 | preparation live signal registry（004-AB） | resume 下 `{ signal }` 同实例；cancel applied 后 abort | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-065`；后继 callContext / 05 wrap | `1`；完整 callContext / abort reason / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-056 | preparation finalize/inspect BindingV1 object（004-AC） | 004-P 六键 + `bindingObject` → inspect `binding.object` | `OPERATION_INVALID` 等 004-P 码 | focused `FX-ITEM-04-066` | `1`；改 004-P 六键 / function domain / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-057 | Product Function begin-run reserve（004-AD） | ready object + 四键 → 同一 Operation `run_reserved` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`FUNCTION_RUN_ALREADY_BOUND` | focused `FX-ITEM-04-067` | `1`；第二 Operation / mark-dispatched / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-058 | Product Function run join/lease（004-AE） | begin `execute\|resume\|join_running`；release 放下 hold | 同 004-AD + release extra-key | focused `FX-ITEM-04-068` | `1`；persist lease / 发明 digest / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-059 | Product Function builder fence（004-AF） | `run_reserved` + 闭集 fact → `builder_invocation_fenced` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-069` | `1`；调用 builder / 发明 digest / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-060 | Product Function prompt persist（004-AG） | fenced + receipt 四键 → `prompt_persisted` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-070` | `1`；发明 digest / 调用 builder / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-061 | prompt-intent Resource body（007-K） | opaque bytes → `product_function_prompt_intent` write/recover/read | `RESOURCE_INVALID`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RESOURCE_INTEGRITY_FAILED` | focused `FX-ITEM-04-071` | `1`；codec / receiptDigest / 007 整页进入本切片为 breaking |
| CTR-ITEM-04-062 | Product Function existing-attempt persist（004-AH） | `prompt_persisted` + 010-D 三键 → inspect `run.attempt` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-072` | `1`；改 run.stage / mark-dispatched / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-063 | Product Function prepared-request persist（004-AI） | `prompt_persisted` + `requestBodyDigest` → inspect `run.request` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-073` | `1`；改 run.stage / mark-dispatched / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-064 | Product Function dispatch-prepare persist（004-AJ） | `prompt_persisted` + `phase=prepare` → inspect `run.prepare` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-074` | `1`；改 run.stage / mark-dispatched / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-065 | Product Function dispatch-route persist（004-AK） | `prompt_persisted` + P0 `routeKey` → inspect `run.route` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-075` | `1`；改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-066 | Product Function dispatch-auth persist（004-AL） | `prompt_persisted` + `method=POST` + P0 `authScheme` → inspect `run.auth` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-076` | `1`；改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-067 | Product Function dispatch-header persist（004-AM） | `prompt_persisted` + content-type → inspect `run.header` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-077` | `1`；改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-068 | Product Function dispatch-profile persist（004-AN） | `prompt_persisted` + 012-E 闭集 → inspect `run.profile` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-078` | `1`；改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-069 | Product Function execute-intent persist（004-AP） | `prompt_persisted` + 010-K 五键 → inspect `run.executeIntent` | `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED` | focused `FX-ITEM-04-079` | `1`；改 run.stage / mark-dispatched / origin / persist `profileRef` / 04-011 整页进入本切片为 breaking |
| CTR-ITEM-04-099 | settle-attempt Usage ref+digest 绑定（004-AQ） | 三键闭集 → 等长冻结 `{ schemaVersion:1, usageReceiptRefs, usageReceiptDigests }` | `OPERATION_INVALID` | focused `FX-ITEM-04-109` | `1`；改 settle 命令形 / 查 Store / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking |
| CTR-ITEM-04-100 | settleAttempt Usage 绑定接线（004-AR） | 七键 + optional `usageReceiptDigests` → 现有 settle receipt；空 refs 缺键或 `[]` 成功 | `OPERATION_INVALID` | focused `FX-ITEM-04-110` | `1`；查 Store / 改 Attempt 记录 / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking |
| CTR-ITEM-04-101 | Attempt 写入 usageReceiptDigests（004-AS） | settle 成功 → stored Attempt / snapshot / replayTerminal 等长 digest（含空）；Domain copy 缺键默认 `[]` | 非法形状走现有 Attempt copy 失败 | focused `FX-ITEM-04-111` | `1`；查 Store / 再包一层 CAS / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking |
| CTR-ITEM-04-128 | Operation terminal replay complete evidence | exact terminal Operation ref → 三种terminal共同返回owner-stored fingerprint与Result/Usage evidence；有Attempt返回final Attempt ref，合法zero-attempt failed/cancelled省略Attempt并返回空arrays | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`REVISION_CONFLICT`、`INVALID_TRANSITION`、`RECONCILIATION_REQUIRED`、`STORAGE_CORRUPT` | focused `FX-ITEM-04-126`；后继`WO-ITEM-03-029` rev24 | projection `1` additive internal correction；改写Contract/schema/state/public或查Store/latest为breaking |
| CTR-ITEM-04-129 | generic prepared-Attempt failure + retry authorization projection | module-internal `failAttemptPreparation`只接受exact current running Operation + last controlling prepared Attempt；`final=true/retryEligible=false`可带optional safe `causeRef`并terminalize Operation，`final=false/retryEligible=true`要求cause absent且保持Operation running；inspection只投影current retryable prepared-stage owner facts，consumer自行计算`safeRetryFingerprint`；existing `replayTerminal` exact DTO/bytes/key set不变且不证明hidden flags | `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`REVISION_CONFLICT`、`INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`STORAGE_CORRUPT`；沿用Lease/Clock/Store safe errors | `FX-ITEM-04-127`真实Operation repository/service reopen；Product Function legacy method委托；M2 foreign Operation consumer | design revision `4` / retry projection `1`；terminal replay projection保持accepted `1`；existing operation/attempt/fact/repository schema与state literal不升版；新增fact kind/row/schema/state、public/Host/composition、改变terminal replay surface或从其推导hidden flags、投影downstream failure为breaking |
| CTR-ITEM-04-130 | M3 Agent lifecycle Operation binding + Event adapters（04-032） | `bind` 08-034 request；`append` 08-034 `AgentLifecycleEventIntentV1` | opaque citation+relationToken；opaque event receipt 四键 | get throw=`AGENT_LIFECYCLE_RELATION_UNAVAILABLE`；bind extra/mismatch=`RECONCILIATION_REQUIRED`；append extra/wrong source=`EVENT_INVALID`；journal 五码原样 | focused `FX-ITEM-04-128` Memory prepare+get；后继 08-016 | Port `1` / design revision `3`；`session-state-event-resource` 追加 `AgentLifecycleEventPortV1.append` 一条 sink；sibling relation / 第二 ledger / 第二 Event family / composition / 08 writers 为 breaking |
| CTR-ITEM-04-102 | settleAttempt 注入 get 核对 store digest（004-AT） | 缺 `usageReceipts` → 004-AS；绑 get 后 compile 成功才逐条 get，digest 逐字节相等才进现有 CAS | `OPERATION_INVALID`（Clock/commit=`0`）；factory 非法 = `RUNTIME_OPTIONS_INVALID` | focused `FX-ITEM-04-112` | `1`；再包一层 CAS / import `model/**` / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking |
| CTR-ITEM-04-103 | type-only SessionP0ApiV1（014-A leftover） | source-internal 五 type / 零 value；methods exact `create,get,setArchiveState`；`SessionApplicationService` assignable；ExactRef 不从本文件 re-export | 无 runtime error | focused `FX-ITEM-04-113`；后继 `runtime.sessions` / 014-A 整页 | `1`；加 factory / `runtime.sessions` / wrapping `projectModule` / 占用 `FX-ITEM-04-021` / 标 014-A 整页 ready 为 breaking |
| CTR-ITEM-04-104 | type-only OperationP0ApiV1（014-A leftover） | source-internal 五 type / 零 value；methods exact `prepare,get,cancel`；`OperationApplicationService` assignable；leftover-pin `markDispatched` / list / replay / retry exact-absent | 无 runtime error | focused `FX-ITEM-04-114`；后继 native ledger / 014-A 整页 | `1`；加 factory / `runtime.operations` / wrapping `markDispatched` / wrapping AtomicStore native ledger / 占用 `FX-ITEM-04-021` / 标 014-A 整页 ready 为 breaking |
| CTR-ITEM-04-105 | type-only ResultResourceP0ApiV1（014-A leftover） | source-internal 五 type / 零 value；methods exact `create,get,read`；`ResultResourceApi` assignable；list / regenerate / GC / `leaseFence` exact-absent | 无 runtime error | focused `FX-ITEM-04-115`；后继 native ledger / ITEM-01 barrel / 014-A 整页 | `1`；加 factory / `runtime.resultResources` / wrapping GC / wrapping ITEM-01 barrel / 占用 `FX-ITEM-04-021` / 标 014-A 整页 ready 为 breaking |
| CTR-ITEM-04-106 | type-only RecoveryStatusP0ApiV1（014-A leftover） | source-internal 五 type / 零 value；methods exact `inspect`；`RecoveryStatusApi` assignable；resume / retry / reconcile / cleanup / GC / leftover-pin `markDispatched` exact-absent | 无 runtime error | focused `FX-ITEM-04-116`；后继 native ledger / 05-012 command / ITEM-01 barrel / 014-A 整页 | `1`；加 factory / wrapping native ledger / wrapping 05-012 command / wrapping ITEM-01 barrel / 占用 `FX-ITEM-04-021` / 标 014-A 整页 ready 为 breaking |
| CTR-ITEM-04-107 | type-only EventP0ApiV1（014-A leftover） | source-internal 五 type / 零 value；methods exact `subscribe`；`CanonicalEventSubscriber` assignable；leftover-pin `append` / page `read` / `markDispatched` exact-absent | 无 runtime error | focused `FX-ITEM-04-117`；后继 native ledger / 05-012 command / ITEM-01 barrel / 014-A 整页 | `1`；加 factory / wrapping leftover-pin `append` / wrapping native ledger / wrapping 05-012 command / wrapping ITEM-01 barrel / 占用 `FX-ITEM-04-021` / 标 014-A 整页 ready 为 breaking |
| CTR-ITEM-04-108 | type-only SessionDirectoryP0ApiV1（014-A leftover） | source-internal 五 type / 零 value；methods exact `getDirectoryEntry`；`SessionDirectoryOwnerBoundGetApiV1` assignable；list / purge / HMAC / leftover-pin `markDispatched` exact-absent | 无 runtime error | focused `FX-ITEM-04-118`；后继 native ledger / 05-012 command / ITEM-01 barrel / 014-A 整页 | `1`；加 factory / wrapping list HMAC / wrapping native ledger / wrapping 05-012 command / wrapping ITEM-01 barrel / 占用 `FX-ITEM-04-021` / 标 014-A 整页 ready 为 breaking |
| CTR-ITEM-04-124 | Directory extension topology / Session flat closure | 25个surviving accepted surface迁入8个未装配extension closure；CTR-081/092/093/095标historical/superseded并退役；29旧flat specifier删除无shim；四处Session ref统一Kernel checked decoder | 沿用CTR-070～080/082～091/094/096～098；`SESSION_INVALID`、`SESSION_NOT_FOUND`、`SESSION_FILTER_UNSUPPORTED`、`CURSOR_INVALID`、`RUNTIME_OPTIONS_INVALID`、`STORAGE_CORRUPT`；foreign/missing同形 | production/package/runtime/composition0；direct tests26+topology1；clean consumer只作非回归 | topology 1；public/API/schema/digest/state/availability不变；Directory/list/purge-preview仍stable unavailable |
| CTR-ITEM-04-109 | type-only SessionP0PartialV1（014-A leftover） | source-internal 四 type / 零 value；keys exact `sessions` / `operations` / `resultResources`；三 014-A leftover producer assignable；events / recovery / directory / five-key / `runtime.sessions` value exact-absent | 无 runtime error | focused `FX-ITEM-04-119`；后继 native ledger / 05-012 command / ITEM-01 barrel / 014-A 整页 | `1`；加 factory / wrapping native ledger / wrapping 05-012 command / wrapping ITEM-01 barrel / wrapping five-key / 占用 `FX-ITEM-04-021` / 标 014-A 整页 ready 为 breaking |
| CTR-ITEM-04-110 | type-only SessionRecoverP0PartialV1（014-A leftover） | source-internal 四 type / 零 value；keys exact `sessions` / `operations` / `recovery`；三 014-A leftover producer assignable；resume / retry / reconcile / resultResources / native ledger exact-absent | 无 runtime error | focused `FX-ITEM-04-120`；后继 native ledger / 05-012 command / ITEM-01 barrel / 014-A 整页 | `1`；加 factory / wrapping native ledger / wrapping resume / wrapping ITEM-01 barrel / wrapping 04-011 / 占用 `FX-ITEM-04-021` / 标 014-A 整页 ready 为 breaking |
| CTR-ITEM-04-111 | `Item04Storage::attach`（011 leftover） | crate-internal attach 消费 leftover-pin handle；namespace `item04-storage` 必须已 apply step `item04-storage-v1`；opaque；Debug 无 path/SQL；JS/command=0；无 item04 Session 表 | `RUNTIME_OPTIONS_INVALID` | focused `FX-ITEM-04-121`；不得当 native Session ledger / Host ITEM-04 command / 多表 txn 已通 | `1`；加 JS command / Session 表 / wrapping handle 当 ledger / 标 04-011 整页 ready 为 breaking |
| CTR-ITEM-04-070 | Session purge-preview digest（012-C） | 14 键闭集 → `{ schemaVersion:1, impactDigest }` | `SESSION_INVALID` | focused `FX-ITEM-04-080` | `1`；改 preimage / list/purge / 标 012-A ready 为 breaking |
| CTR-ITEM-04-071 | Session purge-preview TTL / stale（012-D） | `nowMs + 300000`；`now >= expires` → stale | `SESSION_INVALID`、`SESSION_PURGE_PREVIEW_STALE` | focused `FX-ITEM-04-081` | `1`；改 TTL / Date.now / 标 012-A ready 为 breaking |
| CTR-ITEM-04-072 | Session directory operation 分桶 / 计数（012-E） | 六字面 → 三桶；`states` → 三计数 | `SESSION_INVALID` | focused `FX-ITEM-04-082` | `1`；改分桶 / clamp overflow / 标 012-A ready 为 breaking |
| CTR-ITEM-04-073 | Session directory lastActivity max（012-F） | session + ops + events 取 max | `SESSION_INVALID` | focused `FX-ITEM-04-083` | `1`；改 max 语义 / 标 012-A ready 为 breaking |
| CTR-ITEM-04-074 | Session directory P0 filter 拒绝（012-G） | own `tagsAny`/`favorite` → unsupported | `SESSION_FILTER_UNSUPPORTED`、`SESSION_INVALID` | focused `FX-ITEM-04-084` | `1`；空数组/false 当忽略 / 标 012-A ready 为 breaking |
| CTR-ITEM-04-075 | Session directory sort 主字段（012-H） | `updated_desc`/`created_desc` → primary + descending | `SESSION_INVALID` | focused `FX-ITEM-04-085` | `1`；改 primary 名 / 标 012-A ready 为 breaking |
| CTR-ITEM-04-076 | Session directory cursor logical V1（012-I） | 九键闭集 → 冻结同形 | `SESSION_INVALID` | focused `FX-ITEM-04-086` | `1`；改九键 / JS HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-077 | Session directory P0 query 规范化（012-J） | 先 012-G 再 012-H；缺省 states 三字面 | `SESSION_INVALID`、`SESSION_FILTER_UNSUPPORTED` | focused `FX-ITEM-04-087` | `1`；发明 queryDigest / 标 012-A ready 为 breaking |
| CTR-ITEM-04-078 | Session directory P0 entry 投影（012-L） | 012-F + 012-E → 无 safeTitle 的 P0 entry | `SESSION_INVALID` | focused `FX-ITEM-04-088` | `1`；出现 safeTitle / 标 012-A ready 为 breaking |
| CTR-ITEM-04-079 | Session directory P0 首页投影（012-M） | 012-J + 012-L + 012-H → items，无 nextCursor | `SESSION_INVALID`、`SESSION_FILTER_UNSUPPORTED` | focused `FX-ITEM-04-089` | `1`；发明 cursor/HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-080 | Session directory cursor↔query sort 绑定（012-N） | 012-J + 012-I；sort 必须相同 | `SESSION_INVALID`、`SESSION_FILTER_UNSUPPORTED`、`CURSOR_INVALID` | focused `FX-ITEM-04-090` | `1`；发明 queryDigest/HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-081 | **historical / superseded by CTR-124** Session directory get-entry 绑定（012-O） | 历史请求 ref=entry ref fragment；current链由CTR-090/091/094覆盖，source/test/fixture退役 | `SESSION_INVALID`、`SESSION_NOT_FOUND` | historical `FX-ITEM-04-091`；不再是current gate | schema 1历史记录保留；不得恢复第二binding owner |
| CTR-ITEM-04-082 | Session directory cursor 窗口上界（012-P） | 012-I 后 `lastPrimaryAtMs <= snapshotUpperBoundAtMs` | `CURSOR_INVALID` | focused `FX-ITEM-04-092` | `1`；放宽越界 / HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-083 | Session directory cursor 严格 after（012-Q） | 012-P + 012-L → `before|equal|after` | `SESSION_INVALID`、`CURSOR_INVALID` | focused `FX-ITEM-04-093` | `1`；发明 HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-084 | Session directory continuation page（012-R） | 012-N + 012-P + 012-Q → 仅 `after` items，无 nextCursor | `SESSION_INVALID`、`SESSION_FILTER_UNSUPPORTED`、`CURSOR_INVALID` | focused `FX-ITEM-04-094` | `1`；发明 HMAC/nextCursor / 标 012-A ready 为 breaking |
| CTR-ITEM-04-085 | Session directory cursor 窗口身份（012-S） | 012-P 后 owner/generation/queryDigest 不透明相等 | `SESSION_INVALID`、`CURSOR_INVALID` | focused `FX-ITEM-04-095` | `1`；发明 queryDigest/HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-086 | Session directory cursor last-tuple 锚点（012-T） | entries 中恰好一条 012-Q `equal` | `SESSION_INVALID`、`CURSOR_INVALID` | focused `FX-ITEM-04-096` | `1`；放宽缺锚点 / HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-087 | Session directory page ref 去重（012-U） | 012-L entries 不得重复 ref | `SESSION_INVALID` | focused `FX-ITEM-04-097` | `1`；放宽重复 / HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-088 | Session directory page 顺序校验（012-V） | 012-U 后相邻项必须符合 012-A §4.3 顺序 | `SESSION_INVALID` | focused `FX-ITEM-04-098` | `1`；放宽逆序 / HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-089 | Session directory Source Port get-one（012-W） | 闭集 factory 捕获 `get`；observation \| null | `SESSION_INVALID`、`RUNTIME_OPTIONS_INVALID`、`STORAGE_CORRUPT` | focused `FX-ITEM-04-099` | `1`；加 list / HMAC / queryDigest / 标 012-A ready 为 breaking |
| CTR-ITEM-04-090 | Session directory source→entry 投影（012-X） | 012-W observation + ref → P0 entry（application，因依赖 Port 编译） | `SESSION_INVALID`、`SESSION_NOT_FOUND` | focused `FX-ITEM-04-100` | `1`；把 NOT_FOUND 写成 INVALID / 标 012-A ready 为 breaking |
| CTR-ITEM-04-091 | Session directory getDirectoryEntry Application（012-Y） | 捕获 012-W get + 012-X → P0 entry | `SESSION_INVALID`、`SESSION_NOT_FOUND`、`RUNTIME_OPTIONS_INVALID`、`STORAGE_CORRUPT` | focused `FX-ITEM-04-101` | `1`；加 list / HMAC / 标 012-A ready 为 breaking |
| CTR-ITEM-04-092 | **historical / superseded by CTR-124** Session directory archive委托（012-Z） | 历史第二层decoder/delegator退役；archive唯一owner为Session core `setArchiveState` | historical errors | historical `FX-ITEM-04-102`；不再是current gate | 不得恢复第二archive wrapper |
| CTR-ITEM-04-093 | **historical / superseded by CTR-124** Session directory get+archive factory（012-AA） | 历史无owner组合退役；owner-bound get保留、archive回Session core | historical `RUNTIME_OPTIONS_INVALID` | historical `FX-ITEM-04-103`；不再是current gate | 不得恢复无ownercomposition |
| CTR-ITEM-04-094 | Session directory owner / runtimeIdentity 绑定（012-AB） | 捕获 identity；012-W 观察 digest 不等 → NOT_FOUND | `RUNTIME_OPTIONS_INVALID`、`SESSION_NOT_FOUND` | focused `FX-ITEM-04-104` | `1`；只在 P0 entry 上比 owner / 标 012-A ready 为 breaking |
| CTR-ITEM-04-095 | **historical / superseded by CTR-124** owner-bound get+archive factory（012-AC） | 历史重复组合退役；CTR-094 owner-bound get继续current，archive回Session core | historical `RUNTIME_OPTIONS_INVALID` | historical `FX-ITEM-04-105`；不再是current gate | 不得恢复第二组合owner |

## Testing Memory composition（CTR-ITEM-04-015）

ACT-010 唯一拥有 testing factory。production Session/Operation/Event/Resource/Retention/Recovery 状态机仍归 CTR-001～007。Memory 不得成为第二 owner。

固定容量：Session 128、Operation aggregate 256、physical event 8192、resource record 256、resource bytes 67108864、active subscription 64。options 不得放大。超限在 commit 前 `STORAGE_UNAVAILABLE`，零 partial。

`createSessionOperationResourceMemory` 只接受 closed own-data `CreateSessionOperationResourceMemoryOptionsV1`。factory 成功不采样 Clock、不创建 Session/Operation/Event/Resource。`faultPlan` 最多一个 one-shot；`event.wake.wait` 与 `recovery.source.read-window` 只支持 `before_call`。`inspect` 不调 Clock/Domain/effects。`crashAndReopen` 的 `processRestart` 永远是 `false`。

capability / controller / 16 point 表与 WO-ITEM-04-010 §5.1～5.5 同文。internal Port 必须 type-import accepted interfaces，禁止 `as unknown as` / `Record<string, unknown>`。

### CTR-ITEM-04-016 Session-persistence domain（001-C）

`WO-ITEM-04-001-C` 已验收 `classifySessionPersistenceV1` 的二字面。不实现 key destroy、Host 或 011 整页。

- **Surface：** current `packages/sdk/src/session/core/domain/session-classification.ts#classifySessionPersistenceV1`；历史accepted source为`session/domain/session-persistence.ts`。无public export。
- **输入 / 输出：** closed `{ persistence }` → frozen `{ persistence }`。
- **稳定错误：** `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-026`。后继 001 session core。
- **版本：** `1`。key destroy / 011 整页进入本切片为 breaking。

### CTR-ITEM-04-017 Session-state domain（001-D）

`WO-ITEM-04-001-D` 已验收 `classifySessionStateV1` 的四字面。不实现转移表、purge 或 Host。

- **Surface：** current `packages/sdk/src/session/core/domain/session-classification.ts#classifySessionStateV1`；历史accepted source为`session/domain/session-state.ts`。无public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-027`。后继 001 session core。
- **版本：** `1`。转移表 / 011 整页进入本切片为 breaking。

### CTR-ITEM-04-018 Operation-kind domain（003-B）

`WO-ITEM-04-003-B` 已验收 `classifyOperationKindV1` 的 7 字面。不实现 aggregate、转移表或 Host。

- **Surface：** current `packages/sdk/src/session/core/domain/operation-classification.ts#classifyOperationKindV1`；历史accepted source为`session/domain/operation-kind.ts`。无public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-028`。后继 003 aggregate。
- **版本：** `1`。aggregate / 011 整页进入本切片为 breaking。

### CTR-ITEM-04-019 Result-resource-kind domain（007-D）

`WO-ITEM-04-007-D` 已验收 `classifyResultResourceKindV1` 的五字面。不实现 body、digest、bind 或 Host。

- **Surface：** `packages/sdk/src/session/domain/result-resource-kind.ts#classifyResultResourceKindV1`。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `RESOURCE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-029`。后继 007 resource core。
- **版本：** `1`。body / bind / 011 整页进入本切片为 breaking。

### CTR-ITEM-04-020 Result-resource-purpose domain（007-E）

`WO-ITEM-04-007-E` 已验收 `classifyResultResourceUsePurposeV1` 的五字面。不实现 bind 或 Host。

- **Surface：** `packages/sdk/src/session/domain/result-resource-purpose.ts#classifyResultResourceUsePurposeV1`。无 public export。
- **输入 / 输出：** closed `{ purpose }` → frozen `{ purpose }`。
- **稳定错误：** `RESOURCE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-030`。后继 007-B bind。
- **版本：** `1`。bind / 011 整页进入本切片为 breaking。

### CTR-ITEM-04-021 Attempt-state domain（003-C）

`WO-ITEM-04-003-C` 已验收 `classifyAttemptStateV1` 的 7 字面。**`unknown` 合法。** 不实现 aggregate、转移表或 Host。

- **Surface：** current `packages/sdk/src/session/core/domain/operation-classification.ts#classifyAttemptStateV1`；历史accepted source为`session/domain/attempt-state.ts`。无public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-031`。后继 003 aggregate。
- **版本：** `1`。aggregate / 011 整页进入本切片为 breaking。

### CTR-ITEM-04-022 Preparation stage-edge domain（003-D）

`WO-ITEM-04-003-D` 已验收 `classifyProductFunctionPreparationStageEdgeV1` 的 05-007 §3.3 四邻接。不实现 Port、CAS 或 003 转移表。

- **Surface：** `packages/sdk/src/session/domain/preparation-stage-edge.ts#classifyProductFunctionPreparationStageEdgeV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen `{ currentStage, nextStage, factKind }`。
- **稳定错误：** `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-032`。后继 004 Preparation Port。
- **版本：** `1`。Port / CAS / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-023 Prepared-input write-intent domain（007-F）

`WO-ITEM-04-007-F` 已验收 `compilePreparedInputResourceWriteIntentV1` 的 05-007 §3.4 write 字面。不实现 persist、body 或 Port。

- **Surface：** `packages/sdk/src/session/domain/prepared-input-write-intent.ts#compilePreparedInputResourceWriteIntentV1`。无 public export。
- **输入 / 输出：** closed 四键 → frozen write intent。
- **稳定错误：** `RESOURCE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-033`。后继 persist Port。
- **版本：** `1`。persist / body / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-024 Preparation begin-intent domain（004-C）

`WO-ITEM-04-004-C` 已验收 `compileProductFunctionPreparationBeginIntentV1` 的 05-007 §3.3 begin 闭集。不实现 CAS、Clock 或 Port。

- **Surface：** `packages/sdk/src/session/domain/preparation-begin-intent.ts#compileProductFunctionPreparationBeginIntentV1`。无 public export。
- **输入 / 输出：** closed 七键 → frozen begin intent。
- **稳定错误：** `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-034`。后继 Preparation Port。
- **版本：** `1`。CAS / Port / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-025 Prepared-input persist-record domain（007-G）

`WO-ITEM-04-007-G` 已验收 `compilePreparedInputResourcePersistRecordV1` 的 05-007 §3.4 persist 记录。不实现 Store write。

- **Surface：** `packages/sdk/src/session/domain/prepared-input-persist-record.ts#compilePreparedInputResourcePersistRecordV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen persist record。
- **稳定错误：** `RESOURCE_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-035`。后继 Store write。
- **版本：** `1`。Store / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-026 Preparation begin-proposal domain（004-D）

`WO-ITEM-04-004-D` 已验收 `proposeProductFunctionPreparationBeginV1` 的一次 create+prepare-attempt after-record。不实现 Store CAS 或 Clock。

- **Surface：** `packages/sdk/src/session/domain/preparation-begin-proposal.ts#proposeProductFunctionPreparationBeginV1`。无 public export。
- **输入 / 输出：** closed `{ intent, nowMs }` → frozen after 投影。
- **稳定错误：** `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-036`。后继 004 CAS。
- **版本：** `1`。CAS / Port / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-027 Preparation deadline-gate domain（004-E）

`WO-ITEM-04-004-E` 已验收 `classifyProductFunctionPreparationDeadlineV1` 的 checkDeadline 三数闸。不实现 Clock 或 timer。

- **Surface：** `packages/sdk/src/session/domain/preparation-deadline-gate.ts#classifyProductFunctionPreparationDeadlineV1`。无 public export。
- **输入 / 输出：** closed 三键 → frozen `{ outcome }`。
- **稳定错误：** `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-037`。后继 checkDeadline Port。
- **版本：** `1`。Clock / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-028 Preparation begin CAS application（004-F）

`WO-ITEM-04-004-F` 已验收 `beginProductFunctionPreparation`：一次 Clock + 一次 CAS 提交 004-D after-record。不实现 callContext、recordStage 或 007 整页。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#beginProductFunctionPreparation`。加入 `OperationCommandPort`。无 public facade export。
- **输入 / 输出：** closed 七键 → `OperationMutationReceipt`。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-038`。后继 05-007 begin Port。
- **版本：** `1`。007 整页 / callContext / 新 command kind 进入本切片为 breaking。

### CTR-ITEM-04-029 Prepared-input Store write（007-H）

`WO-ITEM-04-007-H` 已验收 `createPreparedInputResourceWriter`：007-G 记录经已有 Store publish 写成 `preparation_input`。preparation fence 填已有 `attemptFenceDigest`。不走 `bindDispatchedAttempt`。不加入 `ResultResourceApi` 五方法。不实现 callContext。

- **Surface：** `packages/sdk/src/session/application/resource-service.ts#createPreparedInputResourceWriter`。不加入 `ResultResourceApi` 五方法。无 public facade export。
- **输入 / 输出：** closed 八键 → frozen receipt（无 ITEM-05 `receiptDigest`）。
- **稳定错误：** `RESOURCE_INVALID`、`RESOURCE_UNAVAILABLE`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-04-039`。后继 05-007 write Port。
- **版本：** `1`。callContext / 007 整页 / 改 Domain 配对进入本切片为 breaking。

### CTR-ITEM-04-030 Prepared-input recover（007-I）

`WO-ITEM-04-007-I` 已验收 `recoverPreparedInput`：按 exact refs + `expectedContentDigest` 读回 007-H receipt（无 valueFingerprint）。不 rewrite。不实现 callContext。

- **Surface：** `createPreparedInputResourceWriter().recoverPreparedInput`。无 public facade export。
- **输入 / 输出：** closed 五键 → 007-H receipt 去掉 `valueFingerprint`。
- **稳定错误：** `RESOURCE_INVALID`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-04-040`。后继 05-007 recover。
- **版本：** `1`。callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-031 Prepared-input body read（007-J）

`WO-ITEM-04-007-J` 已验收 `readPreparedInput`：007-I 校验后经已有 `openVerifiedRead` 读回 bytes。不 rewrite。不实现 callContext。

- **Surface：** `createPreparedInputResourceWriter().readPreparedInput`。无 public facade export。
- **输入 / 输出：** closed 五键 → fresh `Uint8Array`。
- **稳定错误：** `RESOURCE_INVALID`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RESOURCE_INTEGRITY_FAILED`。
- **Mock / 消费方：** focused `FX-ITEM-04-041`。后继 05-007 / WO-008 read。
- **版本：** `1`。callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-032 Preparation deadline check application（004-G）

`WO-ITEM-04-004-G` 已验收 `checkProductFunctionPreparationDeadline`：004-F begin Clock + `operationTotalMs` + 一次 now → 004-E。不 persist。不实现 callContext / recordStage。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#checkProductFunctionPreparationDeadline`。加入 `OperationCommandPort`。无 public facade export。
- **输入 / 输出：** closed 三键 → frozen `{ outcome:"active"|"expired" }`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-04-042`。后继 05-007 `checkDeadline` Port。
- **版本：** `1`。callContext / recordStage / 007 整页 / persist `operationTotalMs` 进入本切片为 breaking。

### CTR-ITEM-04-033 Preparation inspect application（004-H）

`WO-ITEM-04-004-H` 已验收 `inspectProductFunctionPreparation`：读 004-F 记录，投影 `operation_prepared` 空 facts。不实现 callContext / recordStage。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#inspectProductFunctionPreparation`。加入 `OperationCommandPort`。无 public facade export。
- **输入 / 输出：** closed `{ operationRef }` → frozen `{ outcome:"resume", stage:"operation_prepared", facts:[], operationRef, attemptRef }`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-043`。后继 05-007 `inspect` / begin resume。
- **版本：** `1`。callContext / recordStage / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-034 Preparation stage-proposal domain（004-I）

`WO-ITEM-04-004-I` 已验收 `proposeProductFunctionPreparationStageV1`：003-D 邻接 + Attempt/Operation revision +1，状态仍 `running` / `prepared`。不改 `transitions.ts`。

- **Surface：** `packages/sdk/src/session/domain/preparation-stage-proposal.ts#proposeProductFunctionPreparationStageV1`。无 public export。
- **输入 / 输出：** closed `{ record, currentStage, nextStage, fact, nowMs }` → frozen after 投影（含 `after`）。
- **稳定错误：** `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-044`。后继 004-J CAS。
- **版本：** `1`。CAS / 003 转移表 / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-035 Preparation stage CAS application（004-J）

`WO-ITEM-04-004-J` 已验收 `recordProductFunctionPreparationStage`：一次 Clock + 一次 CAS 提交 004-I after-record。只收口第一邻接。不改 `transitions.ts`。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionPreparationStage`。加入 `OperationCommandPort`。无 public facade export。
- **输入 / 输出：** closed 六键 → `OperationMutationReceipt`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-04-045`。后继 05-007 `recordStage` Port。
- **版本：** `1`。callContext / 后继三边 / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-036 Preparation stage follow-on CAS（004-K）

`WO-ITEM-04-004-K` 已验收同一 `recordProductFunctionPreparationStage` 的后继三边。currentStage 由已有 `record-preparation-stage` 条数推导。不改 `transitions.ts`。

- **Surface：** 同一 Application 方法。无 public facade export。
- **输入 / 输出：** closed 六键 → `OperationMutationReceipt`；四邻接均可。
- **稳定错误：** 同 CTR-ITEM-04-035。
- **Mock / 消费方：** focused `FX-ITEM-04-046`。后继 05-007 其余 recordStage。
- **版本：** `1`。callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-037 Preparation inspect follow-on（004-L）

`WO-ITEM-04-004-L` 已验收 `inspectProductFunctionPreparation` 按 stage fact 条数投影当前 stage。facts 仍空。不实现 callContext / finalize。

- **Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。
- **输入 / 输出：** closed `{ operationRef }` → frozen `{ outcome:"resume", stage, facts:[], operationRef, attemptRef }`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-047`。后继 05-007 inspect。
- **版本：** `1`。callContext / finalize / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-038 Preparation finalize-proposal domain（004-M）

`WO-ITEM-04-004-M` 已验收 `proposeProductFunctionPreparationFinalizeV1`：revision +1，投影 `ready`，状态仍 `running` / `prepared`。不改 `transitions.ts`。不写 binding。

- **Surface：** `packages/sdk/src/session/domain/preparation-finalize-proposal.ts#proposeProductFunctionPreparationFinalizeV1`。无 public export。
- **输入 / 输出：** closed `{ record, nowMs }` → frozen after 投影（含 `after`）。
- **稳定错误：** `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-048`。后继 004-N CAS。
- **版本：** `1`。CAS / binding / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-039 Preparation finalize CAS application（004-N）

`WO-ITEM-04-004-N` 已验收 `finalizeProductFunctionPreparation`：四条 stage fact 之后一次 Clock + 一次 CAS 提交 004-M after-record。不写 binding。不改 `transitions.ts`。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#finalizeProductFunctionPreparation`。加入 `OperationCommandPort`。无 public facade export。
- **输入 / 输出：** closed 四键 → `OperationMutationReceipt`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-04-049`。后继 05-007 finalize Port。
- **版本：** `1`。callContext / binding / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-040 Preparation inspect ready（004-O）

`WO-ITEM-04-004-O` 已验收 `inspectProductFunctionPreparation` 在 `finalize-preparation` 后投影 `ready`。facts 仍空。不实现 binding / callContext。

- **Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。
- **输入 / 输出：** closed `{ operationRef }` → frozen `{ outcome:"resume", stage:"ready", facts:[], operationRef, attemptRef }`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-050`。后继 05-007 inspect ready。
- **版本：** `1`。callContext / binding / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-041 Preparation finalize binding digest（004-P）

`WO-ITEM-04-004-P` 已验收 `finalizeProductFunctionPreparationBinding`。004-N 四键方法不变。不实现完整 binding 对象或 callContext。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#finalizeProductFunctionPreparationBinding`。无 public facade export。
- **输入 / 输出：** closed 六键 → `OperationMutationReceipt`（`commandKind=finalize-preparation`）；第七条 fact payload 含两 digest。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-04-051`。后继 inspect binding。
- **版本：** `1`。完整 binding 对象 / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-042 Preparation inspect binding digest（004-Q）

`WO-ITEM-04-004-Q` 已验收 `inspectProductFunctionPreparation` 在 004-P finalize 后投影两 digest。004-N finalize 无 `binding` 键。facts 仍空。

- **Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。
- **输入 / 输出：** closed `{ operationRef }` → 004-O 形状；004-P 后另带 `binding: { bindingDigest, preparedFingerprint }`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-052`。后继 05-007 inspect binding。
- **版本：** `1`。完整 binding 对象 / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-043 Preparation fail-preparation domain（003-E）

`WO-ITEM-04-003-E` 已验收 `transitionOperation` 命令 `fail-preparation`。running + last prepared → failed/failed。不改 `fail-validation`。

- **Surface：** current `packages/sdk/src/session/core/domain/operation-aggregate.ts`命令`fail-preparation`；历史accepted source为`session/domain/transitions.ts`。无public export。
- **输入 / 输出：** closed fail-preparation 命令 → after-record failed/failed，或 `OPERATION_INVALID` / `INVALID_TRANSITION`。
- **稳定错误：** `OPERATION_INVALID`、`INVALID_TRANSITION`。
- **Mock / 消费方：** focused `FX-ITEM-04-053`。后继 004 fail CAS。
- **版本：** `1`。改 fail-validation / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-044 Preparation fail-preparation CAS（004-R）

`WO-ITEM-04-004-R` 已验收 `failProductFunctionPreparation`。closed 五键 → 一次 Clock + 一次 CAS 提交 003-E after-record。不改 `fail-validation`。无 event intent。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#failProductFunctionPreparation`。加入 `OperationCommandPort`。无 public facade export。
- **输入 / 输出：** closed 五键 → `OperationMutationReceipt`（`commandKind=fail-preparation`）。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`INVALID_TRANSITION`、`IDEMPOTENCY_CONFLICT`、`CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-04-054`。后继 05-007 fail Port。
- **版本：** `1`。callContext / binding / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-045 Preparation fail-preparation copy（003-F）

`WO-ITEM-04-003-F` 已验收 `copyAttemptRecordForDomain`：`failed` + failed terminal 允许无 `dispatchFingerprint`。003-E after-record 经 `copyOperationRecordForDomain` equal。不改 `transitions.ts`。

- **Surface：** current `packages/sdk/src/session/core/domain/operation-aggregate.ts#copyAttemptRecordForDomain`；历史accepted source为`session/domain/attempt.ts`。无public export。
- **输入 / 输出：** failed + failed terminal，dispatch 可缺 → 冻结 Attempt；否则 `undefined`。
- **稳定错误：** copy 失败即 `undefined`。
- **Mock / 消费方：** focused `FX-ITEM-04-055`。后继 004-R CAS。
- **版本：** `1`。改转移表 / 发明 dispatch digest / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-046 Preparation inspect fail（004-S）

`WO-ITEM-04-004-S` 已验收 `inspectProductFunctionPreparation` 在 `fail-preparation` 后投影 `outcome=failed` + 原 `errorCode`。004-Q resume 不变。Clock/CAS=0。

- **Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。
- **输入 / 输出：** closed `{ operationRef }` → fail 后 `{ outcome:"failed", facts:[], operationRef, attemptRef, errorCode }`；其余保持 004-Q。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-056`。后继 05-007 inspect fail。
- **版本：** `1`。callContext / 完整 binding / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-047 Preparation deadline follow-on prefix（004-T）

`WO-ITEM-04-004-T` 已验收 `checkProductFunctionPreparationDeadline` 前缀扩到 004-L 的 `0..4` 条 `record-preparation-stage`。started 取 begin fact Clock，不取后继 `lastAcceptedClock`。finalize / fail 仍 `RECONCILIATION_REQUIRED`。不 persist `operationTotalMs`。

- **Surface：** 同一 `checkProductFunctionPreparationDeadline`。无 public facade export。
- **输入 / 输出：** closed 三键 → `{ outcome:"active"|"expired" }`；前缀 `prepare-operation` + `prepare-attempt` + `0..4` stage facts。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-04-057`。后继 05-007 checkDeadline Port。
- **版本：** `1`。persist total / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-048 Preparation stage fact payload（004-U）

`WO-ITEM-04-004-U` 已验收 `recordProductFunctionPreparationStage` 把 004-J fingerprint payload 写入 `record-preparation-stage` fact。inspect `facts` 仍空。004-P finalize payload 不变。不从 fingerprint 反解。

- **Surface：** 同一 `recordProductFunctionPreparationStage`。无 public facade export。
- **输入 / 输出：** closed 六键不变；stored stage fact 带 `{ currentStage, nextStage, fact }`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-04-058`。后继 inspect `facts` 投影。
- **版本：** `1`。inspect 投影 / persist total / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-049 Preparation inspect facts prefix（004-V）

`WO-ITEM-04-004-V` 已验收 `inspectProductFunctionPreparation` 在 resume 路径把 004-U `payload.fact` 按序投影为 durable `facts`。fail 仍空。不从 fingerprint 反解。

- **Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。
- **输入 / 输出：** closed `{ operationRef }` → resume `facts` 为 004-I fact 前缀；fail 仍 `[]`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-059`。后继 05-007 inspect。
- **版本：** `1`。callContext / persist total / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-050 Preparation begin persist total（004-W）

`WO-ITEM-04-004-W` 已验收 `beginProductFunctionPreparation` 把 `operationTotalMs` 写入 `prepare-operation` fact.payload。fingerprint 仍是 `{ inputFingerprint, kind, sessionRef }`。checkDeadline 仍吃调用方 total。

- **Surface：** 同一 `beginProductFunctionPreparation`。无 public facade export。
- **输入 / 输出：** closed 七键不变；第一条 fact 带 `{ operationTotalMs }`。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-04-060`。后继 checkDeadline 读 stored total。
- **版本：** `1`。改 fingerprint / checkDeadline 闭集 / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-051 Preparation deadline stored-total reconcile（004-X）

`WO-ITEM-04-004-X` 已验收 `checkProductFunctionPreparationDeadline` 对账 004-W stored total。三键不变。payload 缺失或 ≠ caller 为 `RECONCILIATION_REQUIRED`。不改成两键。

- **Surface：** 同一 `checkProductFunctionPreparationDeadline`。无 public facade export。
- **输入 / 输出：** closed 三键 → `{ outcome:"active"|"expired" }`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`、`CLOCK_UNSAFE`。
- **Mock / 消费方：** focused `FX-ITEM-04-061`。后继 05-007 checkDeadline。
- **版本：** `1`。改成两键 / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-052 Preparation deadline clock read（004-Y）

`WO-ITEM-04-004-Y` 已验收 `readProductFunctionPreparationDeadlineClock`：004-X 同闸，投影 begin Clock + stored total。不采样 Clock。不装配 007-D / `DeadlineV1`。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#readProductFunctionPreparationDeadlineClock`。加入 `OperationCommandPort`。无 public facade export。
- **输入 / 输出：** closed 三键 → frozen `{ startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint }`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`ATTEMPT_NOT_FOUND`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-062`。后继 05 `DeadlineV1` 装配。
- **版本：** `1`。007-D / `DeadlineV1` / `callContext` / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-053 Preparation inspect cancel（004-Z）

`WO-ITEM-04-004-Z` 已验收 `inspectProductFunctionPreparation` 在 `cancel-operation` 后投影 `outcome=cancelled` + 固定 `FUNCTION_CANCELLED`。fail / resume 不变。Clock/CAS=0。不投影 `reasonCode`。不注入 `AbortSignal`。

- **Surface：** 同一 `inspectProductFunctionPreparation`。无 public facade export。
- **输入 / 输出：** closed `{ operationRef }` → cancel 后 `{ outcome:"cancelled", facts:[], operationRef, attemptRef, errorCode:"FUNCTION_CANCELLED" }`；fail / resume 保持 004-S / 004-V。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-063`。后继 05-007 inspect / signal。
- **版本：** `1`。`AbortSignal` / `reasonCode` / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-054 Preparation cancelled signal（004-AA）

`WO-ITEM-04-004-AA` 已验收 `projectProductFunctionPreparationCancelledSignal`：004-Z cancelled 五键 → frozen `{ signal }` 且 `aborted===true`。不传 abort reason。不建 controller 登记。不装配 `callContext`。

- **Surface：** `packages/sdk/src/session/application/preparation-cancel-signal.ts#projectProductFunctionPreparationCancelledSignal`。无 public facade export。
- **输入 / 输出：** closed `{ outcome, facts, operationRef, attemptRef, errorCode }` → `{ signal }`；fail / resume / extra-key → `OPERATION_INVALID`。
- **稳定错误：** `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-064`。后继 05 wrap / live in-flight abort。
- **版本：** `1`。controller 登记 / `callContext` / abort reason / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-055 Preparation live signal registry（004-AB）

`WO-ITEM-04-004-AB` 已验收 `readProductFunctionPreparationLiveSignal`：inspect resume 下惰性 mint 同一 `signal`；`cancel` `applied` 后 abort 且不传 reason。不装配 `callContext`。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#readProductFunctionPreparationLiveSignal` 与 `preparation-live-signal.ts`。无 public facade export。
- **输入 / 输出：** closed `{ operationRef }` → `{ signal }`；cancel 后再读为 `RECONCILIATION_REQUIRED`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-065`。后继 callContext / 05 wrap。
- **版本：** `1`。完整 callContext / abort reason / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-063 Product Function prepared-request persist（004-AI）

`WO-ITEM-04-004-AI` 交付 `recordProductFunctionPreparedRequest`：`prompt_persisted` 上记下 `requestBodyDigest`。不改 run.stage。不 mark-dispatched。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionPreparedRequest`。无 public export。
- **输入 / 输出：** 五键 → mutation receipt；inspect `run.request` 两键。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-073`。后继 004-AJ。
- **版本：** `1`。改 run.stage / mark-dispatched / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-064 Product Function dispatch-prepare persist（004-AJ）

`WO-ITEM-04-004-AJ` 交付 `recordProductFunctionDispatchPrepare`：`prompt_persisted` 上记下 `phase=prepare`。不改 run.stage。不 mark-dispatched。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionDispatchPrepare`。无 public export。
- **输入 / 输出：** 五键 → mutation receipt；inspect `run.prepare` 两键。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-074`。后继 008-STAMP / 004-AK。
- **版本：** `1`。改 run.stage / mark-dispatched / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-065 Product Function dispatch-route persist（004-AK）

`WO-ITEM-04-004-AK` 交付 `recordProductFunctionDispatchRoute`：`prompt_persisted` 上记下 P0 `routeKey`。不改 run.stage。不 mark-dispatched。不发明 origin / digest。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionDispatchRoute`。无 public export。
- **输入 / 输出：** 五键 → mutation receipt；inspect `run.route` 两键。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-075`。后继 008 persist route / 004-AL。
- **版本：** `1`。改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-066 Product Function dispatch-auth persist（004-AL）

`WO-ITEM-04-004-AL` 交付 `recordProductFunctionDispatchAuth`：`prompt_persisted` 且已有 `run.route` 后记下 `method=POST` 与 P0 `authScheme`。不改 run.stage。不 mark-dispatched。不发明 origin / digest。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionDispatchAuth`。无 public export。
- **输入 / 输出：** 六键 → mutation receipt；inspect `run.auth` 三键。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-076`。后继 008 persist auth / 004-AM。
- **版本：** `1`。改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-067 Product Function dispatch-header persist（004-AM）

`WO-ITEM-04-004-AM` 交付 `recordProductFunctionDispatchHeader`：`prompt_persisted` 且已有 `run.auth` 后记下唯一 `content-type: application/json`。不改 run.stage。不 mark-dispatched。不发明 origin / digest。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionDispatchHeader`。无 public export。
- **输入 / 输出：** 六键 → mutation receipt；inspect `run.header` 三键。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-077`。后继 008-WRAP / 004-AN。
- **版本：** `1`。改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-068 Product Function dispatch-profile persist（004-AN）

`WO-ITEM-04-004-AN` 交付 `recordProductFunctionDispatchProfile`：`prompt_persisted` 且已有 `run.header` 后记下官方 012-E 闭集。不改 run.stage。不 mark-dispatched。不发明 origin / digest。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionDispatchProfile`。无 public export。
- **输入 / 输出：** 六键 → mutation receipt；inspect `run.profile` 七键。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-078`。后继 008-CITE 至 008-YANK 已验收。JS 侧 profile 车道已收口；下一主链路依赖 `BLOCK-03-012-05`。
- **版本：** `1`。改 run.stage / mark-dispatched / origin / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-095 historical owner-bound get+archive factory（012-AC；superseded by CTR-124）

`WO-ITEM-04-012-AC`历史上验收了`bindSessionDirectoryOwnerBoundApplicationV1`，但它只组合current CTR-094 get与现已退役的CTR-092 archive wrapper，production/runtime/composition consumer=0。`WO-ITEM-04-028`删除该source、test与`FX-ITEM-04-105` current gate；owner-bound get继续由CTR-094承载，archive唯一owner回到Session core `setArchiveState`。

- **Surface：** historical only；current production declaration/export为0。
- **稳定错误：** historical `RUNTIME_OPTIONS_INVALID`不再构成current runtime path。
- **Mock / 消费方：** historical fixture记录保留在本文，不保留执行fixture/test。
- **版本：** schema `1`历史事实不改；恢复第二组合owner为breaking。

### CTR-ITEM-04-096 Session directory list first-page Application（012-AD）

`WO-ITEM-04-012-AD` 已交付 Application `bindSessionDirectoryListFirstPageV1`。捕获 entries，listFirstPage 必须调用 012-M，再对投影 items 去重。不得把投影喂回 012-V。无 nextCursor。不 HMAC。不发明 queryDigest。不调 Port.list。

- **Surface：** Application `bindSessionDirectoryListFirstPageV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, entries}` → `{ listFirstPage }`。`listFirstPage(query)` → `{schemaVersion, items}`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-106`。不得当 listDirectory / HMAC / 012-A 整页已通。
- **版本：** `1`。加 HMAC / queryDigest / 标 012-A ready 为 breaking。

### CTR-ITEM-04-097 Session directory list continuation Application（012-AE）

`WO-ITEM-04-012-AE` 已交付 Application `bindSessionDirectoryListContinuationV1`。捕获 entries，listContinuation 必须调用 012-R，再对投影 items 去重。不得把投影喂回 012-V。cursor `queryDigest` 只原样绑定。无 nextCursor。不 HMAC。不调 Port.list。

- **Surface：** Application `bindSessionDirectoryListContinuationV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, entries}` → `{ listContinuation }`。`listContinuation({schemaVersion, query, cursor})` → `{schemaVersion, items}`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-107`。不得当 listDirectory / HMAC / 012-A 整页已通。
- **版本：** `1`。加 HMAC / 自算 queryDigest / 标 012-A ready 为 breaking。

### CTR-ITEM-04-098 Session directory list pages kit（012-AF）

`WO-ITEM-04-012-AF` 已交付 Application `bindSessionDirectoryListPagesV1`。一次 bind 必须调用 012-AD 与 012-AE。不重写 012-M/R。无 nextCursor。不 HMAC。不调 Port.list。

- **Surface：** Application `bindSessionDirectoryListPagesV1`。无 public export。
- **输入 / 输出：** `{schemaVersion, entries}` → `{ listFirstPage, listContinuation }`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-108`。不得当 listDirectory / HMAC / 012-A 整页已通。
- **版本：** `1`。重写 012-M/R / 加 HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-094 Session directory owner / runtimeIdentity 绑定（012-AB）

`WO-ITEM-04-012-AB` 已验收 Application `bindSessionDirectoryOwnerBoundGetV1`。捕获 RuntimeIdentity，在 012-W 观察上比较 `session.ownerNamespaceDigest`。foreign 与 miss 同形 `SESSION_NOT_FOUND`。不只包 012-X。无 list。不 HMAC。

- **Surface：** Application `bindSessionDirectoryOwnerBoundGetV1`。无 public export。无 list。
- **输入 / 输出：** `{schemaVersion, runtimeIdentity, source:{get}}` → `{ getDirectoryEntry }`。
- **稳定错误：** factory 仅 `RUNTIME_OPTIONS_INVALID`。foreign / miss / purged = `SESSION_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-04-104`。后继 owner-bound facade。不得当 list / HMAC 已通。
- **版本：** `1`。加 list / HMAC / 只在 P0 entry 上比 owner / 标 012-A ready 为 breaking。

### CTR-ITEM-04-093 historical get+archive factory（012-AA；superseded by CTR-124）

`WO-ITEM-04-012-AA`历史上验收了无owner `bindSessionDirectoryApplicationV1`，production/runtime/composition consumer=0，且current Directory get必须owner-bound。`WO-ITEM-04-028`删除该source、test与`FX-ITEM-04-103` current gate；不得恢复无owner get或第二archive组合。

- **Surface：** historical only；current production declaration/export为0。
- **稳定错误：** historical `RUNTIME_OPTIONS_INVALID`不再构成current runtime path。
- **Mock / 消费方：** historical fixture记录保留在本文，不保留执行fixture/test。
- **版本：** schema `1`历史事实不改；恢复无ownercomposition为breaking。

### CTR-ITEM-04-092 historical archive delegate（012-Z；superseded by CTR-124）

`WO-ITEM-04-012-Z`历史上验收了`bindSessionDirectoryArchiveV1`转发wrapper；surviving/external production consumer=0，当前仅有CTR-093/095两个同批退役组合factory的internal production incoming。Session core service已是唯一archive mutation owner并保留public type seam。`WO-ITEM-04-028`原子删除该wrapper、两个internal consumer及各自test/fixture，不删除S-01 archive行为。

- **Surface：** historical only；current archive surface为Session core `setArchiveState`。
- **稳定错误：** Session core继续拥有既有archive errors；historical wrapper不再是错误owner。
- **Mock / 消费方：** historical fixture记录保留在本文，不保留执行fixture/test。
- **版本：** schema `1`历史事实不改；恢复第二archive wrapper为breaking。

### CTR-ITEM-04-091 Session directory getDirectoryEntry Application（012-Y）

`WO-ITEM-04-012-Y` 已验收 Application `bindSessionDirectoryGetV1`。捕获 012-W Port `get`，再走 012-X。Port null / purged = `SESSION_NOT_FOUND`。不 list。不 HMAC。

- **Surface：** Application `bindSessionDirectoryGetV1`。无 public export。无 list。
- **输入 / 输出：** `{schemaVersion, source:{get}}` → `{ getDirectoryEntry }`。get → P0 entry | NOT_FOUND。
- **稳定错误：** `SESSION_INVALID` | `SESSION_NOT_FOUND` | `RUNTIME_OPTIONS_INVALID` | `STORAGE_CORRUPT`。
- **Mock / 消费方：** focused `FX-ITEM-04-101`。后继 public facade。不得当 list / HMAC 已通。
- **版本：** `1`。加 list / HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-090 Session directory source→entry 投影（012-X）

`WO-ITEM-04-012-X` 已验收 Application `compileSessionDirectorySourceEntryV1`。012-W observation + request ref → 012-L 同形 P0 entry。purged / ref 不对 = `SESSION_NOT_FOUND`。不 HMAC。放在 application 层因为必须调用 Port 观察编译。

- **Surface：** Application `compileSessionDirectorySourceEntryV1`。无 public export。
- **输入 / 输出：** ref + 012-W observation → P0 entry。purged / mismatch → `SESSION_NOT_FOUND`。
- **稳定错误：** `SESSION_INVALID` | `SESSION_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-04-100`。后继 Application get。不得当 list / HMAC 已通。
- **版本：** `1`。把 NOT_FOUND 写成 INVALID / 标 012-A ready 为 breaking。

### CTR-ITEM-04-089 Session directory Source Port get-one（012-W）

`WO-ITEM-04-012-W` 已验收 Port `bindSessionDirectorySourcePortV1`。闭集 factory 捕获 `get`。get 输入只有 `sessionRef`。planted 观察闭集校验；坏行 = `STORAGE_CORRUPT`。不 list。不 HMAC。不计算 queryDigest。

- **Surface：** Port `bindSessionDirectorySourcePortV1`。无 public export。无 `list`。
- **输入 / 输出：** `{schemaVersion,get}` → 冻结 Port。get → observation | null。
- **稳定错误：** `SESSION_INVALID` | `RUNTIME_OPTIONS_INVALID` | `STORAGE_CORRUPT`。
- **Mock / 消费方：** focused `FX-ITEM-04-099`。后继 Application get。不得当 list / HMAC 已通。
- **版本：** `1`。加 list / 发明 queryDigest / HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-088 Session directory page 顺序校验（012-V）

`WO-ITEM-04-012-V` 已验收 Domain `compileSessionDirectoryPageOrderV1`。先 012-U 去重，再按 012-H `primary` 降序、id UTF-16 升序、revision 降序检查相邻项。逆序 = `SESSION_INVALID`。不重排。不 HMAC。

- **Surface：** Domain `compileSessionDirectoryPageOrderV1`。无 public export。
- **输入 / 输出：** sort + entries → `{ schemaVersion:1, items }`。逆序 / 重复 → `SESSION_INVALID`。
- **稳定错误：** 仅 `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-098`。后继 list page。不得当 HMAC 已通。
- **版本：** `1`。放宽逆序 / HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-087 Session directory page ref 去重（012-U）

`WO-ITEM-04-012-U` 已验收 Domain `compileSessionDirectoryPageUniqV1`。012-L entries 不得出现相同 `ref.kind/id/revision`。重复 = `SESSION_INVALID`。保持输入顺序，不重排。不 HMAC。

- **Surface：** Domain `compileSessionDirectoryPageUniqV1`。无 public export。
- **输入 / 输出：** entries → `{ schemaVersion:1, items }`。重复 ref → `SESSION_INVALID`。
- **稳定错误：** 仅 `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-097`。后继 list page。不得当 HMAC 已通。
- **版本：** `1`。放宽重复 / HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-086 Session directory cursor last-tuple 锚点（012-T）

`WO-ITEM-04-012-T` 已验收 Domain `compileSessionDirectoryCursorAnchorV1`。012-P cursor + entries：必须恰好一条 012-Q `equal`。0 条 = `CURSOR_INVALID`（tuple 不存在）。多于一条 = `SESSION_INVALID`。不 HMAC。

- **Surface：** Domain `compileSessionDirectoryCursorAnchorV1`。无 public export。
- **输入 / 输出：** cursor + entries → 那条 012-L `equal` entry。缺锚点 → `CURSOR_INVALID`。
- **稳定错误：** `SESSION_INVALID` | `CURSOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-096`。后继 list continuation。不得当 HMAC 已通。
- **版本：** `1`。放宽缺锚点 / HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-085 Session directory cursor 窗口身份（012-S）

`WO-ITEM-04-012-S` 已验收 Domain `compileSessionDirectoryCursorIdentityV1`。012-P 合法后，请求的 `ownerNamespaceDigest` / `snapshotGeneration` / `queryDigest` 必须与 cursor 对应字段逐项相等。不等或形错 = `CURSOR_INVALID`。不计算 queryDigest。不 HMAC。

- **Surface：** Domain `compileSessionDirectoryCursorIdentityV1`。无 public export。
- **输入 / 输出：** cursor + 三身份字段 → 012-P 冻结 cursor。任一不等 → `CURSOR_INVALID`。
- **稳定错误：** `SESSION_INVALID` | `CURSOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-095`。后继 list Application。不得当 HMAC / queryDigest 公式已通。
- **版本：** `1`。发明 queryDigest / HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-084 Session directory continuation page（012-R）

`WO-ITEM-04-012-R` 已验收 Domain `compileSessionDirectoryContinuationPageV1`。012-N bind + 012-P 窗口后，只保留 012-Q `after` 的 012-L entries，再按 012-H 排序并截断 `limit`。无 nextCursor。不 HMAC。

- **Surface：** Domain `compileSessionDirectoryContinuationPageV1`。无 public export。
- **输入 / 输出：** query + cursor + entries → `{ schemaVersion:1, items }`。`before`/`equal` 丢弃。坏 cursor → `CURSOR_INVALID`。
- **稳定错误：** `SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED` | `CURSOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-094`。后继 list Application。不得当 HMAC / nextCursor 已通。
- **版本：** `1`。发明 HMAC / nextCursor / 标 012-A ready 为 breaking。

### CTR-ITEM-04-083 Session directory cursor 严格 after（012-Q）

`WO-ITEM-04-012-Q` 已验收 Domain `classifySessionDirectoryAfterCursorV1`。012-P 合法 cursor 与 012-L observation 比较：primary 降序、id UTF-16 升序、revision 降序。输出 `before|equal|after`。不 HMAC。

- **Surface：** Domain `classifySessionDirectoryAfterCursorV1`。无 public export。
- **输入 / 输出：** cursor + observation → `{ schemaVersion:1, relation }`。坏 cursor → `CURSOR_INVALID`。坏 observation / extra-key → `SESSION_INVALID`。
- **稳定错误：** `SESSION_INVALID` | `CURSOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-093`。后继 list continuation。不得当 HMAC 已通。
- **版本：** `1`。发明 HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-082 Session directory cursor 窗口上界（012-P）

`WO-ITEM-04-012-P` 已验收 Domain `compileSessionDirectoryCursorWindowV1`。012-I 合法后 `lastPrimaryAtMs <= snapshotUpperBoundAtMs`。越界或 012-I 失败 = `CURSOR_INVALID`。不 HMAC。

- **Surface：** Domain `compileSessionDirectoryCursorWindowV1`。无 public export。
- **输入 / 输出：** 012-I 九键 → 冻结同形。越界 → `CURSOR_INVALID`。
- **稳定错误：** 仅 `CURSOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-092`。后继 list。不得当 HMAC 已通。
- **版本：** `1`。放宽越界 / HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-081 historical get-entry binding（012-O；superseded by CTR-124）

`WO-ITEM-04-012-O`历史上验收了`compileSessionDirectoryGetEntryV1`，但current source→entry/get/owner链CTR-090/091/094已经执行相同exact ref binding，production consumer=0。`WO-ITEM-04-028`删除该source、test与`FX-ITEM-04-091` current gate，避免第二binding owner。

- **Surface：** historical only；current exact binding由CTR-090/091/094承载。
- **稳定错误：** current链继续保持`SESSION_INVALID | SESSION_NOT_FOUND`。
- **Mock / 消费方：** historical fixture记录保留在本文，不保留执行fixture/test。
- **版本：** schema `1`历史事实不改；恢复第二binding owner为breaking。

### CTR-ITEM-04-080 Session directory cursor↔query sort 绑定（012-N）

`WO-ITEM-04-012-N` 已验收 Domain `compileSessionDirectoryCursorBindV1`。012-J query + 012-I logical。`sort` 必须相同。不复算 `queryDigest`。不 HMAC。

- **Surface：** Domain `compileSessionDirectoryCursorBindV1`。无 public export。
- **输入 / 输出：** query + logical cursor → 冻结 `{query,cursor}`。P1 filter 原码。sort 不一致 → `CURSOR_INVALID`。
- **稳定错误：** `SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED` | `CURSOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-090`。后继 list continuation。不得当 HMAC/list 已通。
- **版本：** `1`。发明 queryDigest/HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-079 Session directory P0 首页投影（012-M）

`WO-ITEM-04-012-M` 已验收 Domain `compileSessionDirectoryFirstPageV1`。012-J + 012-L + 012-H。无 `nextCursor`。

- **Surface：** Domain `compileSessionDirectoryFirstPageV1`。无 public export。
- **输入 / 输出：** query + entries → 冻结 `items`。P1 filter 原码。其它 → `SESSION_INVALID`。
- **稳定错误：** `SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED`。
- **Mock / 消费方：** focused `FX-ITEM-04-089`。后继 list。不得当 cursor 已通。
- **版本：** `1`。发明 nextCursor/HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-078 Session directory P0 entry 投影（012-L）

`WO-ITEM-04-012-L` 已验收 Domain `compileSessionDirectoryEntryV1`。经 012-F / 012-E 投影 P0 安全条目。无 `safeTitle`。`tags=[]`。`favorite=false`。

- **Surface：** Domain `compileSessionDirectoryEntryV1`。无 public export。
- **输入 / 输出：** 闭集 window 事实 → 冻结 P0 entry。其它 → `SESSION_INVALID`。
- **稳定错误：** 仅 `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-088`。后继 getDirectoryEntry。不得当 list 已通。
- **版本：** `1`。出现 `safeTitle` / 标 012-A ready 为 breaking。

### CTR-ITEM-04-077 Session directory P0 query 规范化（012-J）

`WO-ITEM-04-012-J` 已验收 Domain `compileSessionDirectoryQueryV1`。先 012-G 再 012-H。缺省 `states` 为 `active/archived/purging`。不发明 `queryDigest`。

- **Surface：** Domain `compileSessionDirectoryQueryV1`。无 public export。
- **输入 / 输出：** 规范化 query。`favorite`/`tagsAny` → `SESSION_FILTER_UNSUPPORTED`。其它非法 → `SESSION_INVALID`。
- **稳定错误：** `SESSION_INVALID` | `SESSION_FILTER_UNSUPPORTED`。
- **Mock / 消费方：** focused `FX-ITEM-04-087`。后继 list。不得当 queryDigest/list 已通。
- **版本：** `1`。发明 queryDigest / 标 012-A ready 为 breaking。

### CTR-ITEM-04-076 Session directory cursor logical V1（012-I）

`WO-ITEM-04-012-I` 交付 Domain `compileSessionDirectoryCursorLogicalV1`。九键闭集经 012-H 校验 `sort` 后冻结同形。不 HMAC、不编 token。

- **Surface：** `packages/sdk/src/session/domain/session-directory-cursor-logical.ts#compileSessionDirectoryCursorLogicalV1`。无 public export。
- **输入 / 输出：** 九键 → 冻结同形。其它 → `SESSION_INVALID`。
- **稳定错误：** 仅 `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-086`。后继 native token。不得当 HMAC/list 已通。
- **版本：** `1`。改九键 / 在 JS 做 HMAC / 标 012-A ready 为 breaking。

### CTR-ITEM-04-075 Session directory sort 主字段（012-H）

`WO-ITEM-04-012-H` 交付 Domain `compileSessionDirectorySortPrimaryV1`。`updated_desc`→`lastActivityAtMs`，`created_desc`→`createdAtMs`，方向恒 `descending`。不编 cursor。

- **Surface：** `packages/sdk/src/session/domain/session-directory-sort-primary.ts#compileSessionDirectorySortPrimaryV1`。无 public export。
- **输入 / 输出：** `{schemaVersion:1,sort}` → `{schemaVersion:1,sort,primary,direction:"descending"}`。其它 → `SESSION_INVALID`。
- **稳定错误：** 仅 `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-085`。后继 cursor。不得当 list 已通。
- **版本：** `1`。改 primary 名 / 标 012-A ready 为 breaking。

### CTR-ITEM-04-074 Session directory P0 filter 拒绝（012-G）

`WO-ITEM-04-012-G` 交付 Domain `classifySessionDirectoryP0FilterV1`。own enumerable data key 含 `tagsAny` 或 `favorite`（含 `false` / `[]`）→ `SESSION_FILTER_UNSUPPORTED`。非对象 / accessor → `SESSION_INVALID`。不 list。

- **Surface：** `packages/sdk/src/session/domain/session-directory-p0-filter.ts#classifySessionDirectoryP0FilterV1`。无 public export。
- **输入 / 输出：** 无上述 own key → `{schemaVersion:1,unsupported:false}`。任一 own key 存在 → `SESSION_FILTER_UNSUPPORTED`。
- **稳定错误：** `SESSION_FILTER_UNSUPPORTED` | `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-084`。后继 012-A query。不得当 012-B 已通。
- **版本：** `1`。把空数组/false 当忽略 / 标 012-A ready 为 breaking。

### CTR-ITEM-04-073 Session directory lastActivity max（012-F）

`WO-ITEM-04-012-F` 交付 Domain `compileSessionDirectoryLastActivityV1`。`lastActivityAtMs = max(sessionUpdatedAtMs, operationUpdatedAtMs..., eventOccurredAtMs...)`。两数组空则等于 session。不读 repository / backlink。

- **Surface：** `packages/sdk/src/session/domain/session-directory-last-activity.ts#compileSessionDirectoryLastActivityV1`。无 public export。
- **输入 / 输出：** 四键 → `{schemaVersion:1,lastActivityAtMs}`。非法 → `SESSION_INVALID`。
- **稳定错误：** 仅 `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-083`。后继 012-A directory。不得当 backlink/list 已通。
- **版本：** `1`。改 max 语义 / 标 012-A ready 为 breaking。

### CTR-ITEM-04-072 Session directory operation 分桶 / 计数（012-E）

`WO-ITEM-04-012-E` 交付 Domain `classifySessionDirectoryOperationBucketV1` 与 `compileSessionDirectoryOperationCountsV1`。`prepared|running`→`active`；`completed|failed|cancelled`→`terminal`；`reconciliation_required`→`reconciliationRequired`。overflow / 非法 → `SESSION_INVALID`。不 list。

- **Surface：** `packages/sdk/src/session/domain/session-directory-operation-counts.ts`。无 public export。
- **输入 / 输出：** `{schemaVersion:1,state}` → `{schemaVersion:1,bucket}`。`{schemaVersion:1,states}` → `{schemaVersion:1,active,terminal,reconciliationRequired}`。
- **稳定错误：** 仅 `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-082`。后继 012-A directory。不得当 list 已通。
- **版本：** `1`。改分桶字面 / clamp overflow / 标 012-A ready 为 breaking。

### CTR-ITEM-04-071 Session purge-preview TTL / stale（012-D）

`WO-ITEM-04-012-D` 交付 Domain `compileSessionPurgePreviewExpiryV1` 与 `classifySessionPurgePreviewExpiryV1`。TTL 恒 `300000`。溢出 / 非法形 `SESSION_INVALID`。`nowMs >= expiresAtMs` → `SESSION_PURGE_PREVIEW_STALE`。不采样 Clock。不 `Date.now`。

- **Surface：** `packages/sdk/src/session/domain/session-purge-preview-expiry.ts`。无 public export。
- **输入 / 输出：** `{schemaVersion:1,nowMs}` → `{schemaVersion:1,expiresAtMs}`。`{schemaVersion:1,nowMs,expiresAtMs}` 且 `now < expires` → `{schemaVersion:1,stale:false}`。
- **稳定错误：** `SESSION_INVALID` | `SESSION_PURGE_PREVIEW_STALE`。
- **Mock / 消费方：** focused `FX-ITEM-04-081`。后继 012-A preview。不得当 Clock/purge 已通。
- **版本：** `1`。改 TTL / 改 `>=` / Date.now / 标 012-A ready 为 breaking。

### CTR-ITEM-04-070 Session purge-preview digest（012-C）

`WO-ITEM-04-012-C` 交付 Host-无关 Domain `compileSessionPurgePreviewDigestV1`。按 012-A §4.7 NUL preimage 计算 `impactDigest`。无 JS public export。不 list / 不 purge / 不 Clock。

- **Surface：** `packages/sdk/src/session/domain/session-purge-preview-digest.ts#compileSessionPurgePreviewDigestV1`。无 public export。
- **输入 / 输出：** 14 键闭集 → `{ schemaVersion:1, impactDigest }`。其它 → `SESSION_INVALID`。
- **稳定错误：** 仅 `SESSION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-080`。后继 012-A preview。不得当 list/purge 已通。
- **版本：** `1`。改 preimage / 标 012-A ready / 进 Host 为 breaking。

### CTR-ITEM-04-069 Product Function execute-intent persist（004-AP）

`WO-ITEM-04-004-AP` 已验收 `recordProductFunctionExecuteIntent`：`prompt_persisted` 且已有 `run.profile` / `run.request` / `run.attempt` 后记下 010-K 五键。不改 run.stage。不 mark-dispatched。不发明 origin / digest。已关闭 `BLOCK-05-008-05` / 010 `runPreparedAttempt` 的 execute-intent 五键可 durable 半边。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionExecuteIntent`。无 public export。
- **输入 / 输出：** 八键 → mutation receipt；inspect `run.executeIntent` 六键。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-079`。008 后继必须等本页 accepted。不要冻 Host execute / 004-AO。
- **版本：** `1`。改 run.stage / mark-dispatched / origin / persist `profileRef` / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-099 settle-attempt Usage ref+digest 绑定（004-AQ）

`WO-ITEM-04-004-AQ` 已验收 Domain `compileUsageSettleBindingV1`：闭集三键等长绑定 caller 已给的 Usage ref+digest。空+空合法。不改 `transitions.ts`。不查 013 store。不调 `settleAttempt`。

- **Surface：** current `packages/sdk/src/session/core/domain/operation-aggregate.ts#compileUsageSettleBindingV1`；历史accepted source为`session/domain/usage-settle-binding.ts`。无public export。
- **输入 / 输出：** `{schemaVersion, usageReceiptRefs, usageReceiptDigests}` → 冻结等长 `{ schemaVersion:1, usageReceiptRefs, usageReceiptDigests }`。
- **稳定错误：** 仅 `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-109`。后继 settle Application。不得当 digest CAS / 013 store 已通。
- **版本：** `1`。改 settle 命令形 / 查 Store / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking。

### CTR-ITEM-04-100 settleAttempt Usage 绑定接线（004-AR）

`WO-ITEM-04-004-AR` 已验收 Application `settleAttempt` 调用 `compileUsageSettleBindingV1`，并最小修订 Domain `settle-attempt` 命令形加 `usageReceiptDigests`。空 refs 缺键或 `[]` 兼容。不改 Attempt 记录字段。不查 013 store。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#settleAttempt`；current `packages/sdk/src/session/core/domain/operation-aggregate.ts`拥有`settle-attempt`命令形，历史accepted source为`session/domain/transitions.ts`。无public export。
- **输入 / 输出：** 现有七键 + optional `usageReceiptDigests` → 现有 mutation receipt。非空 refs 必须等长合法 digest。
- **稳定错误：** 本刀新增路径仅 `OPERATION_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-110`。不得当 013 store 已通 / Attempt digest 字段已写。
- **版本：** `1`。查 Store / 改 Attempt 记录 / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking。

### CTR-ITEM-04-101 Attempt 写入 usageReceiptDigests（004-AS）

`WO-ITEM-04-004-AS` 已验收 Attempt 记录加 `usageReceiptDigests`：`nextAttempt` 写入 004-AR 已 compile 的数组；copy/project 与 completed `replayTerminal` 读回等长 digest（含空）。Domain copy 缺键默认 `[]`，不在 copy 强制等长。不改 `usage-settle-binding.ts`。不查 013 store。

- **Surface：** current `packages/sdk/src/session/core/domain/operation-aggregate.ts` copy/project/`nextAttempt`；`operation-service.ts#replayTerminal` completed；历史accepted source为`session/domain/attempt.ts`与`transitions.ts`。无public export。
- **输入 / 输出：** 已 compile 的 settle command → stored Attempt / AttemptSnapshot / completed replayTerminal 带 `usageReceiptDigests`（含 `[]`）。
- **稳定错误：** 本刀不新增错误码。非法 digest 形状走现有 Attempt copy 失败。
- **Mock / 消费方：** focused `FX-ITEM-04-111`。不得当 013 store 已通 / 004 或 011 整页 ready。
- **版本：** `1`。查 Store / 再包一层 CAS / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking。

### CTR-ITEM-04-102 settleAttempt 注入 get 核对 store digest（004-AT）

`WO-ITEM-04-004-AT` 已验收 CAS 前只读核对：factory optional `usageReceipts:{get}`；compile 成功后对每个 `usage-receipt` ref 调注入 get，stored `receiptDigest` 必须与 compile 后 digest 逐字节相等。缺该键保持 004-AS。不是再包一层 CAS。禁止 import `model/**`。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#createOperationApplicationService` optional `usageReceipts`；`settleAttempt` compile 后、现有 CAS 前只读核对。无 public export。无 Port 文件。
- **输入 / 输出：** 缺 `usageReceipts` → 004-AS。绑 get 后空 refs 成功且 get=`0`；非空逐条 get，digest 相等才进现有 CAS。
- **稳定错误：** 本刀新增 settle 路径仅 `OPERATION_INVALID`（Clock/commit=`0`）。factory 非法 `usageReceipts` = `RUNTIME_OPTIONS_INVALID`。不得泄漏 `USAGE_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-04-112`。测试注入 fake get。不得当 013 store 已接到产品 / 004 或 011 整页 ready。
- **版本：** `1`。再包一层 CAS / import `model/**` / 发明 FRAME / 标 004 或 011 整页 ready 为 breaking。

### CTR-ITEM-04-112 Host fail-closed get/commit（011 leftover）

`WO-ITEM-04-011` leftover remaining unique 已 `ready/done/accepted`：复用 Item 13 Host fail-closed 模式，接通 `WO-ITEM-02-032` 已登记的 optional `item04-session@1` 两 command。accepted topology 现为 51/17，default16 不变。它只证明 typed route 可达且 fail closed，不交付 Session ledger、表、codec 或真实 persist。父页仍 `incomplete / blocked`，禁止 `04-011-A`。

- **Surface：** `packages/sdk/src/host/tauri/item04-session.ts#createTauriItem04SessionPort`（source-internal）+ `TauriBridge.item04SessionGet|item04SessionCommit` + `plugin:prologue-host|item04_session_get_v1|item04_session_commit_v1` + explicit `prologue-host:item04-session` ACL。factory 不从 `packages/sdk/src/host/tauri.ts` export；无 `PrologueHost` field、package/API Report 或 public Session value。
- **输入 / 输出：** get/commit 都只接收 closed own enumerable data `{schemaVersion:1,sessionId}`；`sessionId` 为 `1..256` safe ASCII 且匹配 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`。wire 外层固定 `{schemaVersion:1,payload:<request>}`。本切片无成功输出；合法请求到 handler 后稳定失败，Session read/write、SQL、codec 与 `Item04Storage` persist 均为 0。
- **稳定错误：** 非 plain data、accessor/inherited/Proxy failure、缺/多键、unknown schema、非法 `sessionId`、caller supplied `origin`/`path`/`fetch`/generic invoke = `RUNTIME_OPTIONS_INVALID`（`never` / `fix_input`），bridge/invoke=0 或 handler 前拒绝。合法请求 = `STORAGE_UNAVAILABLE`（`after_restart` / `reopen_runtime`），persist=0。ACL 未授与 transport failure 沿用既有 Host transport code；畸形 Host envelope=`HOST_RESPONSE_INVALID`。不发明 `SESSION_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-04-122` 驱动 JS fake bridge；Rust `item_04_session` 测试真实 Tauri ACL/handler。Mock 不能证明 ACL、native durability 或 Session persist。当前 direct consumer 只有 focused test；后继真实 composition 必须等待 native ledger Contract accepted。
- **版本：** request/capability/commands/permission 均为 `1`，Host protocol 仍 `1.0`。改 command/method/sessionId grammar/ACL membership、写入 default16、第三 command、公开 factory/Host field或启用真实成功输出，均须 ITEM-02 + ITEM-04 Contract review。

### CTR-ITEM-04-111 Item04Storage::attach（011 leftover）

`WO-ITEM-04-011` leftover remaining unique 交付 crate-internal `Item04Storage::attach`。producer 为已验收 `StorageTransactionHandle` 与 `schema::inspect`/`apply`。不 wrapping leftover-pin handle 当 native Session ledger。不 wrapping AtomicStore reopen。不 wrapping 05-012 command。不 Host ITEM-04 command。不写 Session/Operation 表。禁止 `04-011-A`。不得把 04-011 整页标 ready。

- **Surface：** `prologue_storage::item04::{attach,Item04Storage}`。无 public SDK export。无 `PrologueHost` field。
- **输入 / 输出：** `schema::inspect(owner,"item04-storage")` 必须 `current_version==1` 且 integrity=`sha256("item04-storage-v1")`；成功返回 opaque `Item04Storage`（namespace/step/schemaVersion 只读）。永无 SQL / path / connection。
- **稳定错误：** 无 schema / 错 step / 他 owner = `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-04-121`。不得当 native Session ledger / Host ITEM-04 command / 多表 txn / 04-011 整页已通。不得占用 `FX-ITEM-04-021` / `113`～`120`。
- **版本：** `1`。加 JS command / Session 表 / wrapping handle 当 ledger / 标 04-011 整页 ready 为 breaking。

### CTR-ITEM-04-110 type-only SessionRecoverP0PartialV1（014-A leftover）

`WO-ITEM-04-014-A` leftover remaining unique 交付 source-internal type-only `SessionRecoverP0PartialV1`。producer 为已验收 014-A leftover `SessionP0ApiV1` / `OperationP0ApiV1` / `RecoveryStatusP0ApiV1`。不 wrapping leftover-pin handle 当 native Session ledger。不 wrapping leftover-pin 当 resume/retry/reconcile。不 wrapping 05-012 command。不 wrapping five-key / `runtime.sessions` value。不激活 ITEM-01 barrel。禁止 `014-C` / `04-011-A`。不得把 04-011 整页标 ready。

- **Surface：** `packages/sdk/src/session/public/session-recover-p0-partial.ts`。无 package / API Report export。
- **输入 / 输出：** compile-time consumer 看见四 named type；value export 空集；三键 closed unknown；三 producer assignable。
- **稳定错误：** 无 runtime error。多余 Partial key / 缺 `sessions`/`operations`/`recovery` 由 strict tsc 拒绝。
- **Mock / 消费方：** focused `FX-ITEM-04-120`。不得当 native ledger / resume / ITEM-01 barrel / 014-A 整页 / 04-011 已通。不得占用 `FX-ITEM-04-021` / `113`～`119`。
- **版本：** `1`。加 factory / wrapping native ledger / wrapping resume / wrapping ITEM-01 barrel / 标 04-011 或 014-A 整页 ready 为 breaking。

### CTR-ITEM-04-109 type-only SessionP0PartialV1（014-A leftover）

`WO-ITEM-04-014-A` leftover remaining unique 交付 source-internal type-only `SessionP0PartialV1`。producer 为已验收 014-A leftover `SessionP0ApiV1` / `OperationP0ApiV1` / `ResultResourceP0ApiV1`。不 wrapping leftover-pin handle 当 native Session ledger。不 wrapping 05-012 command。不 wrapping five-key / `runtime.sessions` value。不激活 ITEM-01 barrel。22-method / TestKit 诚实 out of scope。禁止 `014-C` / `04-011-A`。

- **Surface：** `packages/sdk/src/session/public/session-p0-partial.ts`。无 package / API Report export。
- **输入 / 输出：** compile-time consumer 看见四 named type；value export 空集；三键 closed unknown；三 producer assignable。
- **稳定错误：** 无 runtime error。多余 Partial key / 缺 `sessions`/`operations`/`resultResources` 由 strict tsc 拒绝。
- **Mock / 消费方：** focused `FX-ITEM-04-119`。不得当 native ledger / 05-012 command / ITEM-01 barrel / 014-A 整页 / TestKit 已通。不得占用 `FX-ITEM-04-021` / `113`～`118`。
- **版本：** `1`。加 factory / WeakMap / wrapping native ledger / wrapping 05-012 command / wrapping ITEM-01 barrel / wrapping five-key / 标 014-A 整页 ready 为 breaking。

### CTR-ITEM-04-108 type-only SessionDirectoryP0ApiV1（014-A leftover）

`WO-ITEM-04-014-A` leftover remaining unique 交付 source-internal type-only `SessionDirectoryP0ApiV1`。producer 为已验收 `SessionDirectoryOwnerBoundGetApiV1.getDirectoryEntry`。不 wrapping leftover-pin `markDispatched`。不 wrapping AtomicStore 当 native Session ledger。不 wrapping 05-012 command。不 wrapping list / HMAC / purge。不激活 ITEM-01 barrel。禁止 `014-C` / `04-011-A` / `012-K`。

- **Surface：** `packages/sdk/src/session/public/session-directory-p0-api.ts`。无 package / API Report export。
- **输入 / 输出：** compile-time consumer 看见五 named type；value export 空集；一方法 closed unknown；`SessionDirectoryOwnerBoundGetApiV1` assignable。
- **稳定错误：** 无 runtime error。多余 method / 缺 `getDirectoryEntry` / list / purge 由 strict tsc 拒绝。
- **Mock / 消费方：** focused `FX-ITEM-04-118`。不得当 native ledger / 05-012 command / ITEM-01 barrel / 014-A 整页 / TestKit 已通。不得占用 `FX-ITEM-04-021` / `113`～`117`。
- **版本：** `1`。加 factory / WeakMap / wrapping list HMAC / wrapping native ledger / wrapping 05-012 command / wrapping ITEM-01 barrel / 标 014-A 整页 ready 为 breaking。

### CTR-ITEM-04-124 Directory extension topology / Session flat closure

`WO-ITEM-04-028`只重组012-C～AF accepted fragments。Entry、query、cursor、page、purge-preview、get-one source、owner-bound get与page helper分别归入8个`session/extensions/directory`叶子文件；extension无barrel、不进入Session core index/public/package/runtime/composition。29个旧flat source/specifier物理删除无shim，`session/{application,domain,ports}`生产文件归零。

`CTR-ITEM-04-081/092/093/095`只保留historical记录：get-entry重复binding已被090/091/094链覆盖；archive delegate回到Session core唯一mutation owner；两个get+archive组合factory均无production consumer且退役。四份source/test/fixture不再是current gate，不得用wrapper恢复第二owner。其余`CTR-070～080/082～091/094/096～098/108`的runtime shape、named surface、validation、digest/preimage、freeze/copy、call order/count与errors保持，由8个extension叶子继续承载。

Surviving四处Session ExactRef必须使用Kernel `decodeExactRefV1(...,"session")`并检查verdict；成功fresh-copy/freeze。Entry固定为root→ref decode→state classification→persistence classification→lastActivity→operationCounts→统一判错；ref失败时后四类仍各调用一次并返回`SESSION_INVALID`。Application source-entry先验证observation再验证requested ref；它不拥有上游source调用，失败只保证后继entry projection为0。Canonical Source Port先验证request：坏request时backing `get`为0并返回`SESSION_INVALID`；valid request调用backing `get`一次后再验证planted observation，后者坏ref时保持`get=1`并返回`STORAGE_CORRUPT`。Application get对任意注入source先调用`get`一次，再由source-entry验证返回值；invalid requested ref + 合法observation固定为`get=1`后`SESSION_INVALID`，坏result也不得倒推source调用为0。Cursor tuple fields不是ExactRef。Directory/list/purge-preview仍stable unavailable；012-A的native window、HMAC cursor、complete impact、outer command与recovery blockers不变。

### CTR-ITEM-04-126 Host 经 Session core index 消费 ResultResource Domain（030）

`WO-ITEM-04-030` 把 `host/tauri/item04-result-resource.ts` 的 ResultResource Domain specifier 从 `session/core/domain/result-resource.js` 改到 `session/core/index.ts`。Session core 内部路径与 ITEM-04 owner tests 深路径保持。不改变 stage/publish/read 行为与错误码；无 public export、无旧路径 shim。

- **Surface：** `packages/sdk/src/session/core/index.ts`。不是 package public。
- **输入 / 输出：** 既有 validator/digest/type 保持；只改外国 specifier。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** Host Tauri ResultResource store；ITEM-04 owner tests 仍可深路径。
- **版本：** topology revision `1`。外国 production 恢复 `session/core/domain/` 为 breaking。

### CTR-ITEM-04-125 Session adapter 脱离 Host contract（029）

`WO-ITEM-04-029` 把 Session production adapter 的 Clock/Store 类型与 runtime error 从 `host/contract` / `host/errors` 改到 Kernel。Session production（不含 `session/testing`）零 `host/` specifier。不改变 persist/CAS/journal 行为与错误码；无 public export、无旧路径 shim。Host Tauri 仍实现 Session Port，不属于本刀。

- **Surface：** Session adapter 继续是内部装配面。Clock/Store/runtime-error owner 是 Kernel。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-04 topology + 既有 focused suites。测试可继续 import Host 实现与 `PrologueHost`。
- **版本：** topology revision `1`。Session production 再 import Host contract/errors 为 breaking。

### CTR-ITEM-04-107 type-only EventP0ApiV1（014-A leftover）

`WO-ITEM-04-014-A` leftover remaining unique 交付 source-internal type-only `EventP0ApiV1`。producer 为已验收 `CanonicalEventSubscriber.subscribe`。不 wrapping leftover-pin `journal.append`。不 wrapping page `read` 当 App facade。不 wrapping AtomicStore 当 native Session ledger。不 wrapping 05-012 command。不激活 ITEM-01 barrel。禁止 `014-C` / `04-011-A`。

- **Surface：** `packages/sdk/src/session/public/event-p0-api.ts`。无 package / API Report export。
- **输入 / 输出：** compile-time consumer 看见五 named type；value export 空集；一方法 closed unknown；`CanonicalEventSubscriber` assignable。
- **稳定错误：** 无 runtime error。多余 method / 缺 `subscribe` / leftover-pin `append` / page `read` 由 strict tsc 拒绝。
- **Mock / 消费方：** focused `FX-ITEM-04-117`。不得当 native ledger / 05-012 command / ITEM-01 barrel / 014-A 整页 / TestKit 已通。不得占用 `FX-ITEM-04-021` / `113`～`116`。
- **版本：** `1`。加 factory / WeakMap / wrapping leftover-pin `append` / wrapping native ledger / wrapping 05-012 command / wrapping ITEM-01 barrel / 标 014-A 整页 ready 为 breaking。

### CTR-ITEM-04-106 type-only RecoveryStatusP0ApiV1（014-A leftover）

`WO-ITEM-04-014-A` leftover remaining unique 交付 source-internal type-only `RecoveryStatusP0ApiV1`。producer 为已验收 `RecoveryStatusApi.inspect`。不 wrapping leftover-pin `markDispatched`。不 wrapping AtomicStore 当 native Session ledger。不 wrapping 05-012 command。不激活 ITEM-01 barrel。resume / retry / reconcile / cleanup 诚实 out of scope。禁止 `014-C` / `04-011-A`。

- **Surface：** `packages/sdk/src/session/public/recovery-status-p0-api.ts`。无 package / API Report export。
- **输入 / 输出：** compile-time consumer 看见五 named type；value export 空集；一方法 closed unknown；`RecoveryStatusApi` assignable。
- **稳定错误：** 无 runtime error。多余 method / 缺 `inspect` / resume/retry/reconcile 由 strict tsc 拒绝。
- **Mock / 消费方：** focused `FX-ITEM-04-116`。不得当 native ledger / 05-012 command / ITEM-01 barrel / 014-A 整页 / TestKit 已通。不得占用 `FX-ITEM-04-021` / `113` / `114` / `115`。
- **版本：** `1`。加 factory / WeakMap / wrapping native ledger / wrapping 05-012 command / wrapping ITEM-01 barrel / 标 014-A 整页 ready 为 breaking。

### CTR-ITEM-04-105 type-only ResultResourceP0ApiV1（014-A leftover）

`WO-ITEM-04-014-A` leftover remaining unique 交付 source-internal type-only `ResultResourceP0ApiV1`。producer 为已验收 `ResultResourceApi` create/get/read。不 wrapping leftover-pin `markDispatched`。不 wrapping AtomicStore 当 native Session ledger。不 wrapping GC / `leaseFence`。不激活 ITEM-01 barrel。list / regenerate 诚实 out of scope。禁止 `014-C` / `04-011-A`。

- **Surface：** `packages/sdk/src/session/public/result-resource-p0-api.ts`。无 package / API Report export。
- **输入 / 输出：** compile-time consumer 看见五 named type；value export 空集；三方法 closed unknown；`ResultResourceApi` assignable。
- **稳定错误：** 无 runtime error。多余 method / 缺 `read` / `list` / `gc` 由 strict tsc 拒绝。
- **Mock / 消费方：** focused `FX-ITEM-04-115`。不得当 `runtime.resultResources` / native ledger / ITEM-01 barrel / 014-A 整页 / TestKit 已通。不得占用 `FX-ITEM-04-021` / `113` / `114`。
- **版本：** `1`。加 factory / WeakMap / `runtime.resultResources` / wrapping GC / wrapping ITEM-01 barrel / 标 014-A 整页 ready 为 breaking。

### CTR-ITEM-04-104 type-only OperationP0ApiV1（014-A leftover）

`WO-ITEM-04-014-A` leftover remaining unique 交付 source-internal type-only `OperationP0ApiV1`。producer 为已验收 `OperationApplicationService` prepare/get/cancel。不 wrapping leftover-pin `markDispatched`。不 wrapping AtomicStore 当 native Session ledger。不把 Operation 绑成 `@prologue/sdk/session` value barrel。list / replay / retry / ProductFunction begin 诚实 out of scope。禁止 `014-C` / `04-011-A`。

- **Surface：** `packages/sdk/src/session/public/operation-p0-api.ts`。无 package / API Report export。
- **输入 / 输出：** compile-time consumer 看见五 named type；value export 空集；三方法 closed unknown；`OperationApplicationService` assignable。
- **稳定错误：** 无 runtime error。多余 method / 缺 `cancel` / leftover-pin `markDispatched` 由 strict tsc 拒绝。
- **Mock / 消费方：** focused `FX-ITEM-04-114`。不得当 `runtime.operations` / native ledger / 014-A 整页 / TestKit 已通。不得占用 `FX-ITEM-04-021` / `113`。
- **版本：** `1`。加 factory / WeakMap / `runtime.operations` / wrapping `markDispatched` / wrapping AtomicStore native ledger / 标 014-A 整页 ready 为 breaking。

### CTR-ITEM-04-103 type-only SessionP0ApiV1（014-A leftover）

`WO-ITEM-04-014-A` leftover remaining unique 交付 source-internal type-only `SessionP0ApiV1`。producer 为已验收 `SessionCreateInput` / `SessionArchiveInput` / `SessionMutationReceipt` / `SessionSnapshot`。不 wrapping `projectModule`。不把现有 `SessionSnapshot` re-export 绑成 `@prologue/sdk/session`。directory/list/purge/P1 与 `runtime.sessions` 诚实 out of scope。禁止 `014-C`。

- **Surface：** `packages/sdk/src/session/public/session-p0-api.ts`。无 package / API Report export。
- **输入 / 输出：** compile-time consumer 看见五 named type；value export 空集；三方法输入/输出与 `SessionApplicationService` create/get/setArchiveState 同形。
- **稳定错误：** 无 runtime error。多余 method / 缺 `setArchiveState` / P1 `update` 由 strict tsc 拒绝。
- **Mock / 消费方：** focused `FX-ITEM-04-113`。不得当 `runtime.sessions` / 014-A 整页 / TestKit 已通。不得占用 `FX-ITEM-04-021`。
- **版本：** `1`。加 factory / WeakMap / `runtime.sessions` / wrapping `projectModule` / 标 014-A 整页 ready 为 breaking。

### CTR-ITEM-04-062 Product Function existing-attempt persist（004-AH）

`WO-ITEM-04-004-AH` 交付 `recordProductFunctionPreparedAttempt`：`prompt_persisted` 上记下 existing-attempt 三键。不改 run.stage。不 mark-dispatched。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#recordProductFunctionPreparedAttempt`。无 public export。
- **输入 / 输出：** 六键 → mutation receipt；inspect `run.attempt` 三键。
- **稳定错误：** `OPERATION_INVALID`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-072`。后继 008 编排。
- **版本：** `1`。改 run.stage / mark-dispatched / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-061 prompt-intent Resource body（007-K）

`WO-ITEM-04-007-K` 交付 `createPromptIntentResourceWriter`：把 caller opaque bytes 写成 `product_function_prompt_intent`，并 recover/read。不发明 codec，不计算 receiptDigest。

- **Surface：** `packages/sdk/src/session/application/resource-service.ts#createPromptIntentResourceWriter`。不加入 `ResultResourceApi` 五方法。
- **输入 / 输出：** write 八键 → receipt；recover 五键 → 无 fingerprint 的 receipt；read 五键 → bytes。
- **稳定错误：** `RESOURCE_INVALID`、`RESOURCE_UNAVAILABLE`、`RESOURCE_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RESOURCE_INTEGRITY_FAILED`。
- **Mock / 消费方：** focused `FX-ITEM-04-071`。后继 05 编排。
- **版本：** `1`。codec / receiptDigest / callContext / 007 整页进入本切片为 breaking。

### CTR-ITEM-04-060 Product Function prompt persist（004-AG）

`WO-ITEM-04-004-AG` 交付 `recordProductFunctionPrompt`：fence 后一次 CAS 记下 prompt-intent receipt。不写正文，不调 PromptBuilder。

- **Surface：** `operation-service.ts#recordProductFunctionPrompt`。
- **输入 / 输出：** 七键 → mutation receipt；inspect `prompt_persisted`。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-070`。后继 05 persist / 007 body writer。
- **版本：** `1`。发明 digest / 调用 builder / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-059 Product Function builder fence（004-AF）

`WO-ITEM-04-004-AF` 交付 `fenceProductFunctionBuilderInvocation`：`run_reserved` 上一次 CAS 追加 fence。不调 PromptBuilder，不装配 callContext。

- **Surface：** `operation-service.ts#fenceProductFunctionBuilderInvocation`。
- **输入 / 输出：** `{operationRef,expectedStage,fact,stageIdempotencyKey}` → mutation receipt。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-069`。后继 008 builder。
- **版本：** `1`。调用 builder / 发明 digest / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-058 Product Function run join/lease（004-AE）

`WO-ITEM-04-004-AE` 在 004-AD CAS 后发 process-local `execute` / `resume` / `join_running`，并提供 `releaseProductFunctionRunLease`。不 persist lease，不发明 digest。

- **Surface：** `beginProductFunctionRun` 的 `runOutcome`；`releaseProductFunctionRunLease`。
- **输入 / 输出：** begin 同 004-AD；release `{operationRef}` → `{released:true}`。
- **稳定错误：** 同 004-AD；release extra-key `OPERATION_INVALID`；未 reserved `RECONCILIATION_REQUIRED`。
- **Mock / 消费方：** focused `FX-ITEM-04-068`。后继 008 begin。
- **版本：** `1`。persist lease / 发明 digest / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-057 Product Function begin-run reserve（004-AD）

`WO-ITEM-04-004-AD` 交付 Application `beginProductFunctionRun`：ready + `binding.object` 上一次 CAS 追加 `begin-product-function-run`。Attempt 仍 `prepared`。inspect 投影 `run.stage=run_reserved`。不覆盖 lease / dispatch / 008 整页。

- **Surface：** `packages/sdk/src/session/application/operation-service.ts#beginProductFunctionRun`。无 public export。
- **输入 / 输出：** `{schemaVersion:1,operationRef,commandFingerprint,idempotencyKey}` → mutation receipt。
- **稳定错误：** `OPERATION_INVALID`、`OPERATION_NOT_FOUND`、`IDEMPOTENCY_CONFLICT`、`RECONCILIATION_REQUIRED`、`FUNCTION_RUN_ALREADY_BOUND`。
- **Mock / 消费方：** focused `FX-ITEM-04-067`。后继 008 begin。
- **版本：** `1`。新建第二 Operation / 改 004-AC 七键 / 04-011 整页进入本切片为 breaking。

### CTR-ITEM-04-056 Preparation finalize/inspect BindingV1 object（004-AC）

`WO-ITEM-04-004-AC` 交付 `finalizeProductFunctionPreparationBindingObject`：004-P 前缀闸 + payload `bindingObject`；inspect 投影 `binding.object`。不改 004-P 六键。不 import `function/**`。

- **Surface：** `operation-service.ts#finalizeProductFunctionPreparationBindingObject`。无 public facade export。
- **输入 / 输出：** 七键 → finalize receipt；inspect ready + `binding.object`。
- **稳定错误：** 同 004-P。
- **Mock / 消费方：** focused `FX-ITEM-04-066`。后继 05 persist consumer。
- **版本：** `1`。改 004-P 六键 / function domain / 04-011 整页进入本切片为 breaking。

`apis.resultResources` 是 accepted `createResultResourceApplicationService` 返回值，可直接调用 `bindForUse`；bind 仍不是 `ResultResourceApi` 方法。Memory `ResourceReferenceTxnPort` 与 Operation repository / `readWindow` 共用一次 generation；849 中 bind 24 + dispatch-use 16 是 Memory-kit 行，不是 predecessor-vitest 旁路。

`FX-ITEM-04-018` predecessor 按 accepted fixture 重数：九套 809 + bindForUse 24 + dispatch-use 16 = **849**；local 96；合计 945。旧账 1050 作废。

### CTR-ITEM-04-113 Operation / Attempt aggregate module-local core

- **Surface：** source-internal explicit `packages/sdk/src/session/core/index.ts` named exports；`operation-aggregate.ts`唯一拥有Operation/Attempt record、command、transition、snapshot与usage settle binding，`operation-classification.ts`只投影canonical kind/state，`operation-ref.ts`只投影Operation-specific verdict。七条旧flat source删除无shim；不新增package value export。
- **输入 / 输出：** existing Operation/Attempt record、command、Domain result、snapshot、ref/classification verdict与usage ref/digest binding逐字段、descriptor、freeze和revision语义不变。
- **稳定错误：** `OPERATION_INVALID`与既有Domain status不变；Kernel ExactRef invalid只映射原`{status:"invalid"}`，不透传foreign error、cause或context。
- **Mock / 消费方：** existing Operation Application/repository、Composition lifecycle、Recovery、Memory parity、ModelCall回归与全部accepted ITEM-04 literal behavior fixtures；source-conformance fixture只允许更新source path/import topology。
- **Owner / 版本：** Operation/Attempt aggregate、transition、classification各一个owner；ExactRef grammar唯一owner为Kernel core；topology revision`1`。operation/attempt schema、command preimage、public/API/runtime capability版本不变。

### CTR-ITEM-04-114 Session lifecycle module-local core

- **Surface：** source-internal explicit`packages/sdk/src/session/core/index.ts`追加Session lifecycle/classification named exports；`session-lifecycle.ts`唯一拥有Session record、create/transition/P0 projector与future-public-shaped types，`session-classification.ts`只以canonical aliases投影state/persistence classifier。旧三flat source删除无shim；不新增package value export。
- **输入 / 输出：** existing Session record、command、Domain result、snapshot与classification verdict逐字段、descriptor、freeze、revision和metadata digest不变。
- **稳定错误：** `SESSION_INVALID`、`SESSION_NOT_FOUND`、`REVISION_CONFLICT`、`INVALID_TRANSITION`、`PURGE_UNCERTAIN`不变。
- **Mock / 消费方：** existing Session service/repository/directory、Memory parity、type-only Session P0 facade与accepted literal behavior fixtures；source-conformance fixture只更新Session source path/import topology。
- **Owner / 版本：** lifecycle/type owner与classification owner各一；topology revision`1`。Session schema/repository codec/command preimage、public/API/runtime capability版本不变。

### CTR-ITEM-04-115 Session Application / semantic Ports / Atomic adapter inversion

- **Surface：** source-internal explicit Session core Application/Port exports与`adapters/atomic-session-repository.ts` factory；旧flat Application/Ports source/specifier删除无shim；package/public named value surface不变。
- **输入 / 输出：** Session service五方法、recovery inspection、semantic repository八方法、Effects三方法、records/envelopes与factory runtime/wire逐字段不变；两个private structural alias冻结accepted Clock readonly三字段与destroy receipt exact四字段，后者`keyDestroyed` source type显式收窄为literal`true`且不改变bytes/运行时分支。
- **稳定错误：** Session六类stable error与既有canonical Host/Storage error映射不变；不新增adapter error mirror或把Store error暴露进core。
- **Mock / 消费方：** current public type facade、ITEM-04 Memory/testing composition、session-service exact fixture、memory parity与clean-installed consumer；native Session ledger成功composition仍不存在。
- **Owner / 版本：** Application控制顺序、semantic Port、Atomic codec/Store relation与Host response validation各一个owner；topology revision`1`。三codec/schema/command preimage/wire/public/API/runtime capability版本不变。

### CTR-ITEM-04-116 Canonical Event semantic core / Journal adapter inversion

- **Surface：** source-internal explicit Event core Domain/Application/Port exports与`adapters/event-journal-store.ts` factory；旧五flat source/specifier删除无shim；package/public named value surface不变。
- **输入 / 输出：** Event intent/source/record/page/receipt/subscription、semantic Store三方法与wake一方法逐字段不变；模块内唯一Event-ref closed decoder保留当前ID含`/`grammar；wire/cursor/digest bytes不变。
- **稳定错误：** Event、cursor、gap、sequence、reconciliation、subscription及既有Host/Storage error映射不变；不把Store/lease/fence错误type带入core。
- **Mock / 消费方：** Operation outbox、Event P0 type facade、ITEM-04 Memory/testing composition、accepted Journal/source-union/backpressure/Memory fixtures与clean-installed consumer；native Event ledger成功composition仍不存在。
- **Owner / 版本：** Domain codec/ref validator、Journal/cursor、Subscription、semantic Ports与Journal/lease adapter各一个owner；topology revision`1`。schema/payload/source union/public/API/runtime capability版本不变。

### CTR-ITEM-04-117 ResultResource current-retention projection correction

- **Surface：** existing ResultResource create/get/list/read/regenerate/bindForUse、retention mutation与Store/Retention Store方法逐字段不变；`ResultResourceSnapshot.retention/retentionRevision`、expiry、list filter与use-guard消费current available control。
- **状态 / 错误：** available可读；get/read/bindForUse/published replay的purged=`RESOURCE_NOT_FOUND`、purging=`RESOURCE_UNAVAILABLE`、expired=`RESOURCE_EXPIRED`；list late purged/purging/expired/filter mismatch隐藏。所有方法的control absent/malformed或ref/session/manifestDigest drift=`RECONCILIATION_REQUIRED`、definite Store unavailable=`RESOURCE_UNAVAILABLE`。Store按current control解释`retentionKinds/snapshotWallTimeMs`，Application仍逐项重验control。
- **Owner：** immutable manifest、mutable retention control、Store filter与Application projection各一owner；不回写manifest、不建shadow state/cache/fallback。
- **版本：** manifest/control schema和canonical bytes、ref revision、content/use/batch digest、Port/public/API/runtime capability均不变；这是accepted Contract实现纠偏。

### CTR-ITEM-04-118 ResultResource semantic core / operation-resource-use adapter inversion

- **Surface：** source-internal ResultResource core Domain/Application/semantic Ports、Operation reference transaction adapter与Memory testing owner；旧14 flat specifier删除无shim；Operation factory DI由raw txn换成semantic fence；Operation repository把既有aggregate kind/canonical codec开放为internal named export供adapter/testing复用；package/public value surface不变。
- **输入 / 输出：** ResultResource/Retention/Store/Operation dispatch-use全部accepted字段及021 current-control行为逐字段不变；adapter Operation codec/receipt bytes不变。
- **稳定错误：** existing ResultResource/Retention/Operation closed error与safe context不变；raw transaction error只由adapter映射，不进入core。
- **Mock / 消费方：** ITEM-04 Memory/TestKit、Operation/Recovery/Preparation、103 direct tests、ITEM-05 Function consumers与clean-installed SDK；native ResultResource Store仍unavailable。
- **Owner / 版本：** Domain/Application/semantic Ports、Operation transaction adapter、Operation repository canonical codec、Memory raw transaction/testing adapter各一owner；testing复用同一个codec与generation且不定义第二parser；topology revision`1`，schema/wire/digest/preimage/public/API/runtime capability版本不变。

### CTR-ITEM-04-119 Operation Application / repository module-core inversion

- **Surface：** source-internal Operation preparation Domain、Application、semantic Ports与Atomic/operation-use adapters；旧11 flat source/specifier删除无shim；public/package named surface不变。
- **输入 / 输出：** accepted Operation/preparation/run/dispatch/settle/reconcile input、snapshot、receipt、fact、record、envelope、list、signal逐字段不变；canonical codec/digest bytes不变。
- **稳定错误：** Operation/Clock/lease/CAS/idempotency/Host/Storage/ResultResource-use existing closed error、safe context、response-loss与restart语义不变；raw Host/Storage facts不进入core。
- **Mock / 消费方：** ITEM-04 Memory/TestKit、Function ITEM-05 structural consumers、136 direct tests与clean-installed SDK；production ModelCall composition仍未安装。
- **Owner：** preparation Domain、Operation Application、semantic repository、Atomic codec/repository、raw resource transaction与Memory各一owner。
- **版本：** topology revision`1`，schema/wire/digest/public/API/runtime capability版本不变。

### CTR-ITEM-04-120 Production ResultResource Store / Host route

- **Surface：** existing `ResultResourceStorePort`由source-internal `createTauriItem04ResultResourceStorePort`实现；optional capability `item04-result-resource@1`只含02-036冻结的十条typed commands，explicit ACL `prologue-host:item04-result-resource`，不进default、不增加public`PrologueHost`field或Runtime facade。
- **输入 / 输出：** accepted stage/chunk/finalize/publish/get/control/list/openVerifiedRead字段逐字不变；chunk最大256KiB，read command每次最大256KiB。native先验证physical chunk/index/root/AEAD，再投影Port要求的response-relative index/offset/digest；list cursor固定57-byte binary/76-char canonical base64url且`<=256`，绑定owner/session/query/snapshot/watermark与由anchor ordinal重建的last tuple并由owner MAC鉴权。native只返回bounded manifest/control/receipt/plaintext chunk；body、ciphertext、nonce、wrapped DEK、authority、path、SQL不进入其他输出。
- **Schema owner：** `SqliteStore::open`是唯一physical DDL writer；全新空库才在单一transaction安装canonical DDL，任一existing footprint在任何DDL前纯只读验证全部v1必需表/列/PK/unique/FK/index/critical CHECK。ResultResource attach再次只读attest。不得创建module schema marker，十command不得安装/修复schema。existing missing/destructive drift=`STORAGE_CORRUPT`且DDL/business/crypto/plaintext effect=0，nullable/defaulted additive shape允许；未来需要安装/backfill/transform时另立ITEM-02 migration前置。
- **原子 / 恢复：** begin写不可见stage+command+orphan authority；publish一个`BEGIN IMMEDIATE`完成manifest/index visibility、retention revision1 available control、013 canonical head、authority promotion、command与publish ordinal。response loss只检查完整staging或完整published；restart复用stage原accepted ClockReading；无自动replay/GC。
- **稳定错误：**沿用CTR-005的`RESOURCE_INVALID/NOT_FOUND/INTEGRITY_FAILED/EXPIRED/TOO_LARGE/REVISION_CONFLICT/IDEMPOTENCY_CONFLICT/UNAVAILABLE/RECONCILIATION_REQUIRED`与021 current-control映射；Host每command拥有自己的required/optional closed keys并在attestation/storage/Keychain前完成字段类型与canonical value decode。所有published inspect/get/control/list/read在同一read transaction共同验证manifest scalar/current-control canonical JSON+scalar/published command与02-038 exact head，Head使用immutable manifest initial retention；current control为available时再验证014 active authority。purging/purged按021隐藏/映射且不得要求active key或复制014 owner；任一应验证关系漂移时public manifest/plaintext exact0。direct publish replay必须经同一完整published read inspection。
- **Mock / 消费方：** existing Memory只做semantic parity；真实证据为Rust file reopen、Tauri explicit ACL、AEAD/tamper、publish failpoints和macOS Keychain restart smoke。本Contract交付production Store adapter/factory，当前production consumer=0；直接后继ModelCall production composition负责第一次真实装配，不把本页冒充Runtime/public/retention/GC/recovery完成。
- **Owner / 版本：** ITEM-04拥有ResultResource publish write-set与transaction orchestration、stage/chunk/index/manifest/control/store adapter及physical schema attestation；ITEM-02只拥有transaction substrate/handle、013/014 in-transaction helpers与Keychain/AEAD/MAC实现、Host protocol。Host实现storage Port，storage不依赖Host；initial/current retention共用同一物理owner。physical schema shape、Host capability/command schema均为`1`；改Port/manifest/control/digest/AAD/MAC/command闭集均breaking。

### CTR-ITEM-04-121 Production ResultResource binding / Application composition

- **问题与最小纠偏：** `AttemptRecordV1.id`只在一个Operation aggregate的`attempts[]`内唯一；当前`ResultResourceAttemptBindingPort`只有`attemptRef + sessionRef`，不能从owner-wide durable truth唯一定位Operation。testing遍历全部aggregate并取首个命中不构成production Contract。`ResultResourceCreateInput`因此新增paired optional `producedByOperationRef`，它必须与`producedByAttemptRef`同时present或同时absent；`ResultResourceRegenerateInput`的`Omit`同时排除这两个producer refs，并新增required `regenerationOperationRef`与既有required `regenerationAttemptRef`；`bindDispatchedAttempt`输入同步新增required `operationRef`。这些是Session module core的source-internal input/prerequisite Port revision `2`纠偏；manifest v1仍只保存accepted `producedByAttemptRef + attemptFenceDigest`，绝不新增Operation字段，public P0仍是type-only `unknown`，package/API/runtime surface不变。
- **Session binding：** production adapter捕获同一composition的validated `RuntimeIdentity`，只调用`SessionRepository.getSession(sessionRef.id)`一次，要求envelope exact ref等于请求、`record.core.ownerNamespaceDigest === runtimeIdentity.namespaceDigest`、state为`active|archived`且value digest合法。`resourceFenceDigest = sha256(UTF8("prologue.session.resource-fence.v1\0" + ownerNamespaceDigest + "\0" + sessionId + "\0" + decimalRevision + "\0" + state + "\0" + valueDigest))`。Application继续只允许active direct-create/regeneration，attempt-output/read/list沿accepted模式处理；purging/purged、missing、stale或malformed fail closed且Store/Clock/body effect为0。
- **Attempt binding：** adapter以请求`operationRef.id`对`OperationRepository.get`做一次direct read，不调用`list`。envelope/current aggregate必须same owner且其Session exact等于请求；current aggregate ref可以高于请求revision，**不得**要求二者exact相等或把latest ref替换caller ref。retained `commandFacts`中必须恰有一条与请求`{operationRef,attemptRef}` exact相等、kind为`mark-dispatched|mark-receiving`的fact，其中`operationRef`语义就是该transition fact的`committedOperationRef`。dispatch分支直接取该`mark-dispatched.commandFingerprint`；receiving分支的fact只证明请求relation，必须再找到同Attempt ID唯一更早的`mark-dispatched` fact，并取后者command fingerprint。返回`operationRef/attemptRef/sessionRef/purpose`逐项等于请求，`dispatchFenceDigest`恒为该immutable mark-dispatched command fingerprint。prepared/terminal fact本身、wrong revision、wrong Operation、duplicate/缺失dispatch relation及corrupt fact一律拒绝。Operation后来settle或restart不删除历史fact，故same Resource command可在response loss后对账；禁止把current mutable state、latest ref、aggregate value digest或caller raw dispatch fingerprint冒充immutable fence。
- **Producer identity / regenerate：** canonical producer identity只由`{attemptRef,attemptFenceDigest}`两项构成，不含Operation ref。Application在任何Resource Store/Clock/body调用前，先用required `regenerationOperationRef + regenerationAttemptRef`绑定next dispatch relation；binding成功后才读取source manifest并与其`{producedByAttemptRef,attemptFenceDigest}`比较。仅当attempt exact ref与fence digest **两项都相同** 时返回`RESOURCE_REGENERATION_ATTEMPT_INVALID`。跨Operation复用同一Attempt exact ref但dispatch fence不同属于不同producer identity，必须允许继续publish；任一单项不同都不得以“same Attempt”拒绝。Operation ref只用于无歧义地读取canonical fact，不进入manifest v1，也不改变其wire/digest。
- **Application composition：** `createResultResourceProductionBindings({runtimeIdentity,sessionRepository,operationRepository})`位于Session adapter层，捕获canonical namespace并只实现上述两个semantic Ports；Operation envelope `ownerDigest`也必须等于该namespace。`composeTauriItem04ResultResourceApplication({host,runtimeIdentity})`位于唯一`src/composition/`根：使用adapter公开internal seam创建Atomic Session/Operation repositories，消费accepted `composeTauriItem04ResultResourceStore(host)`，把`host.clock.now()`投影为`ResultResourceClockPort.sampleClock()`，并以同一runtime identity的owner scope调用`createResultResourceApplicationService`。Host必须已handshake ready；owner/identity/capability不一致fail closed。factory返回source-internal `ResultResourceApi & ResultResourceUseBindingPort`，供未来ITEM-03 composition消费，不新增public export、Runtime facade或Host field。
- **唯一owner / 版本：** Session envelope、Operation aggregate/command facts、ResultResource Store各保持唯一durable owner；本Contract不建Attempt index、relation table、cache、second ledger或cross-store transaction。Operation relation只用于验证并生成immutable fence，不写入Resource manifest新字段。source-internal input/prerequisite Port revision升为`2`；Store/manifest/control/digest/native command仍为`1`且byte-compatible。Memory/TestKit只同步新input的parity，不是production producer/evidence。
- **错误 / 消费者：** binding/composition classification冻结为：Session missing/foreign/stale=`RESOURCE_NOT_FOUND`；Operation↔Attempt retained relation missing/foreign/stale=`RESOURCE_REGENERATION_ATTEMPT_INVALID`；Host `RUNTIME_NOT_READY`、`HOST_CAPABILITY_MISSING`、`STORAGE_UNAVAILABLE`=`RESOURCE_UNAVAILABLE`；corrupt/malformed Session或Operation envelope、retained fact、`STORAGE_CORRUPT`或`HOST_RESPONSE_INVALID`=`RECONCILIATION_REQUIRED`。malformed adapter output也映`RECONCILIATION_REQUIRED`。这些binding/composition失败均在Resource Store、Clock和body iterator前结束，三者调用数为0。same producer identity则在next binding成功后由Application读取source manifest并映`RESOURCE_REGENERATION_ATTEMPT_INVALID`；该row精确为`store.getPublished(sourceRef)=1`、其他ResultResource Store methods=0、Clock=0、body=0。错误不得泄漏owner、digest、body、path或Operation payload。accepted后的首个计划consumer为`WO-ITEM-03-029`，只关闭其`BLOCK-03-029-01`；artifact mapping、Usage terminal source和Host preparation/attachment仍由ITEM-03拥有。

## Event、resource 与 limits

`CTR-ITEM-04-122`冻结Operation-specific command-fact fingerprint projection为唯一order owner。`mark-receiving`、`settle-attempt`、`mark-unknown`、`reconcile-attempt`与带prepared Attempt的`cancel-operation`都会携带`attemptRevision`；generic Event validator可按自己的safe-value规则fresh-copy并重排对象，但首次和read/restart replay进入command fingerprint前都必须重投影为既有schema-1 byte顺序。这样保留已经durable的fingerprint/fact且不需要迁移。每类command的全部已冻结有效payload等价类必须保留same-key different-payload conflict；settle至少逐类覆盖outcome、valid Usage ref+digest pair、resource ref和terminal fingerprint，其他command覆盖适用event/evidence/reason字段，且不得用invalid shape或source/AST形态断言替代行为。accepted Event authority继续冻结generic wire/fingerprint；031真实consumer必须证明`applied → replayed → new-key no_change`。不得把修复放到Usage、generic Event、repository codec或stored fact rewrite，也不得通过直接相信stored fingerprint跳过same-payload比较。`fail-validation`与无Attempt cancel保持无`attemptRevision`的negative control。

实现验收时，Operation-specific projection必须显式重建 outer intent、source-without-self-fingerprint 与 safe payload 三层字段顺序；仅对读回对象做局部 safe payload reorder、依赖对象当前 insertion order、或对 generic Event 做 recursive sort 都不满足本 Contract。`FX-ITEM-04-125` 的五个 literal preimage byte length 与 fingerprint 同时作为既有首次写入兼容证据。

### CTR-ITEM-04-123 Recovery status module-core topology

`WO-ITEM-04-027`只迁移accepted Recovery status链路，并对CTR-007的internal nominal type owner作最小修订：Domain精确拥有capability request/truth、fact、observation、classification与pure classifier；Ports拥有window/source/capability/clock DTO与三个窄Port；Application拥有status item/snapshot/API。`HostCapabilityRequest/ClockPort`改名为Session-owned `RecoveryCapabilityRequestV1/RecoveryStatusClockPort`，当前testing consumer同刀换向；runtime四字段request、三字段reading、同步`now()`、schema/digest/public/API不变。Port不import或re-export Host Contract，testing/composition只作同形投影。

Status exact schedule固定为：request validation/pre-abort；`readWindow`；post-read abort；只验证window envelope/scope relation/count/order/window digest，不提前closed-decode nested observation/ref；`inspectRequired`；post-capability abort；truth/request-order/digest validation；Clock一次并验证reading；post-clock abort；最后按window顺序逐项`projectTruth → classify`并在classifier内验证nested ref/observation digest，全部成功后才聚合。前置fence失败时后继Port/Clock/classifier调用数为0；第N个classification失败则source/capability/Clock均已各调用一次、classifier已调用N次、后续classification与聚合为0。保持既有cancel/Port/`RECOVERY_EVIDENCE_CORRUPT`/`CLOCK_UNSAFE`/`HOST_RESPONSE_INVALID` precedence。`checkedAtMs`不进入state digest。

Ref owner固定为：operation=`validateOperationRef`、attempt=`validateAttemptRef`、session=Kernel `decodeExactRefV1`、event-stream=Event `decodeCanonicalEventRefV1`。所有成功值fresh-copy/freeze；invalid classifier fact映`RECOVERY_EVIDENCE_CORRUPT`，invalid status scope映`RECOVERY_STATUS_INVALID`。只有event-stream沿accepted Event grammar允许`/`，其他kind不得拓宽。旧三flat specifier删除无shim。Recovery schema-1、wire、digest/preimage、18 reason codes、errors、public/API、native/Runtime maturity及无auto-dispatch语义全部不变。

- `CanonicalEventIntentV1`只接收producer已经持久化的business occurrence time、closed source ref+digest与typed bounded payload。Operation/Board可交付same fact内已保留的full intent；Agent lifecycle只能由 ITEM-04 从retained Run transition fact + exact Operation fact确定性编译。generic ACT-005 writer不读取foreign Board/Run/Result/Usage repository，也不生成producer business fact。event lag不回滚business fact。
- `operation-command-fact` 分支的 immutable intent只嵌入同一个Operation aggregate的新`OperationCommandFactV1.eventIntent`；mark-receiving/settle/unknown/reconcile/cancel/fail-validation要求一条，其余command禁止。该分支的source ref/command ID/fingerprint、operation/attempt ref与fact exact对应；旧fact byte-equivalent保留。Board 分支改由same Board CAS内的mutation fact保留full intent；Agent lifecycle分支由same Run CAS内的transition fact + exact Operation fact重建。Journal retained identity是projection truth，不回写`projected`状态、不增加第二business CAS。
- 每个Session identity family使用`ExactRef<"event-stream">`，`id=sessionRef.id`、初始generation/revision `1`；logical sequence=`physicalOffset+1`、first `prevDigest=null`、same stream严格连续。`streamKey`、physical offset、owner namespace与lease fence均为Store内部事实。
- `CanonicalEvent` fields fixed：`schemaVersion`、`eventId`、`streamRef`、`sequence: bigint`（starts 1）、`occurredAtMs`、`kind`、`operationRef?`、`attemptRef?`、`safePayload`、`payloadSchemaVersion`、`prevDigest`、`digest`、`cursor`。
- event/payload/intent/filter digest使用各自domain separator与canonical UTF-8 bytes；cursor绑定owner、stream/filter digest、last sequence/digest、journal generation，base64url无padding且对consumer opaque。Reconnect uses exclusive `after` semantics and never duplicates sequence.
- `SafeEventValue`只接受closed own enumerable plain data；max depth 8、nodes 512、array 256、object keys 128、key 128 UTF-8 bytes、string 4096 UTF-8 bytes、finite safe integer；symbol/accessor/inherited/class/Proxy异常/explicit undefined拒绝，输出fresh recursively frozen。
- subscriber memory bounded by first of 256 queued events or 1 MiB encoded safe payload。Overflow terminates subscriber with last-delivered cursor; producer/journal continue.
- event safe payload max 16 KiB encoded；正文/binary/raw model/tool frame forbidden，使用 exact ResultResource ref。
- ResultResource chunk size 256 KiB；single range response max 4 MiB；resource manifest max 64 KiB；resource size cap comes from caller policy and cannot exceed Host capability。
- Host intake batch 固定 `items 1..32`；每项 `maxBytes 1MiB..512MiB`，`maxTotalBytes 1MiB..2GiB` 且不得超过 Host capability/Policy 的更窄值。Host 必须逐 256 KiB chunk 更新累计计数并在越限前停止；public/JS heap/IPC 从不出现 file bytes、绝对路径或 native handle。inspect 与每次 read/commit 都复验 source identity/owner/grant；replacement、grant revoke、MIME/size drift 全批 publish=0。
- `atomicPublish: true` 表示所有 source 都先进入不可见 staging；只有每项 complete、digest/identity/declared size/lineage/owner 全部通过时一个 manifest-set transaction 发布全部 resources。任一失败/取消/unknown 时公开 snapshot count=0；complete staging 也只成为 fenced orphan，按 CTR-ITEM-04-006 GC。Host stream dispatch 后 receipt unknown 不自动重读 source，进入 reconciliation。
- resource create publishes manifest only after all chunk digests and lineage are durable。Published resource immutable；regeneration先绑定durable dispatch relation，并要求next `{attemptRef,attemptFenceDigest}`不与source producer identity两项都相同，再创建source-first lineage的新revision；同Attempt ref但不同dispatch fence合法。
- ResultResource content generation 与 retention control 分离。manifest `retention` 是 publish-time initial，永不因 set/purge/GC 改写；同一 publish transaction 必须创建 `ResultResourceRetentionControlV1` revision `1`。`ref.revision` 只表示 immutable content generation。`setRetention`/`purge` CAS 只认 `expectedRetentionRevision`。`ResultResourceSnapshot.retention` 是 current control 投影，`retentionRevision` 是 control CAS；control absent / manifest digest drift fail closed，不得从 manifest 猜 current retention。
- `setRetention` 只返回 `ResultResourceRetentionMutationReceipt`，不得返回 full content snapshot。`runGc` 是 composition-internal；public facade 只投影 `setRetention`/`purge`。GC input 只有 `scope/limit/cursor?/signal?`，禁止 `leaseFence`、`expiresBeforeMs`、holder。Application 恰好 sample accepted Clock 一次，用 validated wall time 判断 expired/orphan；禁止 `Date`/`performance`。
- GC lease 由 Application 内部 acquire：key `resource-gc-v1:<scopeDigest>`，TTL `30_000ms`，remaining monotonic `<=10_000ms` 时在下一 candidate 前 renew；token 不可 public export。candidate 顺序 `cleanup-pending → expired-published → releasable-orphan`，limit `1..100`，一次一个 in flight。orphan 仅当 durable fence 为 closed releasable 且 `releasableAtMs + 86_400_000 <= scanAtMs`。
- ITEM-04 `preparePublishedPurge` 是 reference-close + control CAS + command fact 的唯一 transaction 边界；ITEM-02 之后必须提供能原子实现它的 primitive，本 Contract 不发明 ITEM-02 Host Port。ITEM-04 consumer `ResultResourcePurgeEffectsPort` 是 Host resource authority 的唯一消费面；SecureContent 调用数恒 0。key-first：success 只接受 literal `keyDestroyed:true`；unknown 保持 purging 并返回 `PURGE_UNCERTAIN`；cleanup pending 仍是 purge success。
- new resource stage把accepted `ClockReading {wallTimeMs,monotonicMs,clockFingerprint}`与command fact同一durable边界保存；staging inspection返回fresh validated reading。same-command restart复用原reading且Clock calls=0，不允许用digest代替可恢复reading或重新采样改变manifest时间。
- `FX-ITEM-04-006`每row必须携带closed `given` durable/Port facts（Clock、Session/Attempt、initial manifests/directory、inspect sequence、fault/read/race plan）；fake只从given构造。caseId/resourceId/expected result或calls不得选择fake行为。
- ResultResource `get/list/regenerate` 只按 exact ref 或 owner-bound Session directory 访问；regenerate 要求 CAS 并生成新 revision，staging orphan 只能由 fenced GC 清除，不能出现在 public list。
- `bindForUse`（ACT-007-B）只读 published same-Session manifest metadata，refs first-occurrence raw `1..32`，`openVerifiedRead`/body/path=0，不写 durable in-use。foreign/absent/purged 同形 `RESOURCE_NOT_FOUND`；expired=`RESOURCE_EXPIRED`；unavailable=`RESOURCE_UNAVAILABLE`；manifest/digest 畸形=`RECONCILIATION_REQUIRED`。use-guard/batch-guard preimage `1` 算法与literal hex已由accepted `WO-ITEM-04-007-B`闭合。
- regenerate 的 lineage 第一项必须是 `sourceRef`；其余 `additionalLineage` 保持 caller 顺序并去重。`regenerationOperationRef + regenerationAttemptRef`必须绑定同owner/Session的合法dispatched/receiving relation；绑定所得`{attemptRef,dispatchFenceDigest}`只有两项都等于source `{producedByAttemptRef,attemptFenceDigest}`时才拒绝，同Attempt ref+不同fence允许。Operation relation不持久化到manifest v1；CAS/binding校验失败不发布manifest，旧revision永久不被覆盖。
- Session title 最大 256 UTF-8 bytes；tags 经 NFC normalize、去重、按 code point 排序，最多 32 个且每个最大 64 bytes；favorite 默认 false。三者均受同一 expectedRevision/CAS 保护，directory filter/cursor 绑定规范化后的 tags/favorite。
- Session create 的 pure core record revision固定为 `1`；application/repository commit仍必须以 AtomicStore create `expectedRevision=0` 取得 durable revision `1` 并核对 exact record ref。后续 pure transition只产生 current revision `+1` proposal；same-key replay、CAS linearization、concurrent winner与 durable receipt只归 ACT-ITEM-04-002 / CTR-ITEM-02-003，Domain 不持有 idempotency ledger、lock或第二 current-state truth。
- encrypted Session 的 core record在 active/archived/purging期间必须携带 exact SecureContent key ref；ephemeral不得携带。`purging→purged` 对 encrypted只接受Application从 CTR-ITEM-02-005 exact validated、same-ref/revision+1、`keyDestroyed=true` Host receipt复制出的 `SessionKeyDestructionProof`；Host `cleanup`/`idempotencyKey`不进入Domain。unknown不自动 destroy/replay，保持 purging并返回`PURGE_UNCERTAIN`。purged record只供内部cleanup/recovery，public P0 projection/get/list均按不存在处理。
- Session directory 只含安全元数据、计数和 exact refs；不含 transcript、prompt、Nexus view filter/Card/Tab。Purge preview digest 绑定 Session revision、影响集与 expiry，purge 不接受过期/漂移 preview；`setArchiveState(targetState="active")` 是 archived Session 的 restore，purging/purged 永不可 restore。
- Session directory cursor 绑定 owner、filters、sort、snapshot window 与末项 `(lastActivityAtMs, sessionId, revision)`；active/archive 都使用 CAS，purging/purged 不可 restore。
- read-only Session projection 只能从 canonical journal 和 immutable terminal receipts 重建；`through` 为 inclusive、`after` 为 exclusive；`partial` 保留 reliable prefix + gap refs，所有 replay 方法都没有 mutation/Provider/Tool capability。
- `RecoveryStatusApi` 只投影同一 consistent window 内的 safe observation。`degraded` 表示 required source/capability 不完整；`attention_required` 表示 reconciliation 或 resource-unknown count > 0；`running` 覆盖 running / terminal-local pending / cleanup-pending；其余为 `idle`。classifier 是纯 sync，不读 repository、不调 Host/Provider/Tool/Effect。`resumable` 不是 startup auto-dispatch。`checkedAtMs` 只作展示，不进入 `stateDigest`。foreign/absent Session 同形 `SESSION_NOT_FOUND`。App status bar 只能消费 snapshot 后走各 owner 的显式 reconcile/retry/reauth。
- NX-DLG-005 draft、NX-DLG-006 split view 与 status-bar layout 是 App/UI object，不进入 SDK；App 可用 ITEM-27 typed AppData/view profile + Session snapshot/readonly replay/recovery status 构建这些体验。排除 UI DTO 不等于丢弃底层持久化、回放或恢复能力。
- ITEM-24 telemetry/audit projection may lag/fail/rebuild; it cannot change canonical sequence, block business commit, append a replacement event or mint cursors。
- ITEM-26 SyncPort 只能把 pull 结果写入 content-addressed staging；只有 CTR-ITEM-04-013 能在 owner/schema/digest/base/conflict 全部验证后，通过现有 journal/application commands 导入为新的 local canonical facts。Sync adapter 不得直接写 Session/Event/Resource repository、伪造原 sequence 或建立第二 local truth；unknown import 只读 local receipt 对账，不重复 pull/push/import。
- `SessionOperationError.code`、Session/Operation/Attempt state、event cursor/envelope 与 resource manifest version 都是 closed public discriminant；新增成员为 additive minor，改变 transition、cursor 或 terminal 语义是 breaking review。

### CTR-ITEM-04-127 — M2 Session / Operation runtime source（design revision 2）

- **Surface：** source-internal `packages/sdk/src/session/adapters/m2-session-source.ts#createM2SessionSourceV1` / `M2SessionSourceV1`与`packages/sdk/src/session/public/m2-session-runtime.ts`同形module-local facade；01-026前无package/global Runtime激活。八方法闭集与owner委托exact为：`createSession(SessionCreateInput)→SessionSnapshot`=`SessionApplicationService.create`；`resumeSession(ExactRef<"session">)→SessionSnapshot`=`SessionApplicationService.get`；`createOperation(PrepareOperationInput)→OperationMutationReceipt`=`OperationApplicationService.prepare`；`prepareAttempt(PrepareAttemptInput)→OperationMutationReceipt`=`OperationApplicationService.prepareAttempt`；`inspectOperation(ExactRef<"operation">)→OperationSnapshot`=`OperationApplicationService.get`；`readEvents(ReadCanonicalEventsInput)→CanonicalEventPage`=`CanonicalEventPageReader.read`；`inspectResultResource(ExactRef<"result-resource">)→M2ResultResourceHandleV1`；`inspectRecovery(Parameters<RecoveryStatusApi["inspect"]>[0])→RecoveryStatusSnapshot`=`RecoveryStatusApi.inspect`。
- **输入 / 输出：** object input按accepted owner shape做closed copy/freeze（source schema version为`1`，不增加不存在的`schemaVersion`字段）；direct ref先做Kernel exact kind/grammar copy，再由owner service校验ownership/current revision。`createSession`保持accepted `SessionSnapshot`且没有`disposition`；只有两个Operation mutation返回accepted `OperationMutationReceipt`，`disposition=applied|replayed|no_change`且current refs只来自owner receipt。`M2ResultResourceHandleV1`为fresh frozen `{snapshot,read}`；snapshot来自owner exact `get`，bound `read({range?,signal?})`只能把同一`snapshot.ref`交给捕获的`ResultResourceApi.read`，caller不能替换ref；live signal/stream是唯一非DTO capability，body/binary不进入snapshot/event/error。recovery只返回既有fresh frozen status snapshot，不返回action/command handle。
- **稳定错误：** 不新增source-specific code、错误class或第二映射owner；factory dependency malformed=`RUNTIME_OPTIONS_INVALID`，各method input malformed保持其accepted `SESSION_INVALID|OPERATION_INVALID|EVENT_INVALID|RESOURCE_INVALID|RECOVERY_STATUS_INVALID`。`resumeSession`是Session owner direct exact-get：foreign/absent=`SESSION_NOT_FOUND`，same ID stale=`REVISION_CONFLICT(currentRevision)`。`inspectRecovery`是独立RecoveryStatus错误闭集：request/pre-abort=`RECOVERY_STATUS_INVALID|RECOVERY_STATUS_CANCELLED`；`readWindow|inspectRequired` rejection必须原样进入现有`mapPortError`，只有`SESSION_NOT_FOUND|RECOVERY_CAPABILITY_MISSING|RECOVERY_STATUS_CANCELLED|RECOVERY_EVIDENCE_CORRUPT`四个识别码保留，任何其他code、malformed output、unrecognized/raw throw（包括source层`REVISION_CONFLICT|HOST_RESPONSE_INVALID`）统一=`RECOVERY_EVIDENCE_CORRUPT`。session-scope same ID/different revision是source evidence drift，也必须先映`RECOVERY_EVIDENCE_CORRUPT`；不能借用`resumeSession` stale语义。Event/Resource owner已识别的`STORAGE_UNAVAILABLE`由readWindow折进coverage/sourceHealth并返回degraded snapshot，abort仍映`RECOVERY_STATUS_CANCELLED`；本revision不改变RecoveryStatusApi既有Clock专属error branch，但repository/source/capability failure不得冒充该branch。其他六个非Recovery委托继续各自accepted owner错误，不用一个跨method `HOST_RESPONSE_INVALID`规则覆盖。context只含bounded exact refs/revision/cursor/digest，无正文、binary、secret、raw cause或绝对路径。
- **Mock / 消费方：** deterministic Mock与production共用八方法create/exact-resume/Operation disposition+replay/cursor/bound-resource-read/recovery fault+restart+concurrency conformance；Mock不证明Host durability、Keychain、capability negotiation或OS isolation。直接消费者为`WO-ITEM-03-029`、`WO-ITEM-05-021`与唯一integration writer `WO-ITEM-01-026`；`WO-ITEM-04-032`不消费本Contract。production recovery test必须装配真实ITEM-04 Atomic/Journal/ResultResource adapters与deterministic Kernel stores，不能以Memory/testing coordinator冒充production source。
- **版本：** source schema version`1`；`M2SessionHostCapabilityTruthPortV1`与recovery adapter schema version均为`1`。design revision 2对internal Recovery owner做两项additive correction：accepted Attempt上限`32→64`、resource `publishedCount 1024→4096`，旧范围的observation/resource digest byte-exact；以及此前未覆盖的合法`Operation running + highest failed(retryEligible=true)` classification从reconciliation纠正为resumable，此组合的classification digest随正确decision改变，其他literal不变。本轮error correction只让031服从既有RecoveryStatus `mapPortError`，不增加/删除error code、字段或分支；`resumeSession` stale和`inspectRecovery` evidence drift原本就是两个owner语义。DTO field/schema/digest domain/public/API均不升版；实现仍拒绝33..64或1025..4096是兼容性bug。改变八方法闭集/owner委托、closed input、Session snapshot/Operation disposition、exact resume、event cursor、bound resource handle、其他recovery classification/call order、capability safe truth或canonical error owner为breaking；package/public激活另归01-026。

production recovery装配唯一位于`packages/sdk/src/session/adapters/m2-session-recovery.ts`。factory closed capture verified runtime identity，以及`SessionRepository.getSession`、`OperationRepository.list`、`CanonicalEventRecoveryInspectionReaderV1.inspectRetainedIntents`、`ResultResourceStorePort.getPublished/getControl`、`RecoveryStatusClockPort.now`与`M2SessionHostCapabilityTruthPortV1.inspect`；不得capture任何write/get-latest/openMutation/append/publish/stage/delete/lease/execute/raw Host方法。Event seam由既有Event owner在`session/core/application/event-journal.ts`用`createCanonicalEventRecoveryInspectionReaderV1({store:Pick<EventJournalStorePort,"inspect">})`创建；reader method exact为`inspectRetainedIntents({intents,signal?})→Promise<CanonicalEventRecoveryInspectionV1>`，其中`intents`是按Operation `commandFacts` append index提供的全部`0..258` fresh frozen `{retainedIndex,intent:CanonicalEventIntentV1}`rows，`retainedIndex`为原数组中`0..257`的strictly increasing unique safe integer。reader在owner内部closed copy、去重、计算canonical intent fingerprint、逐个调用store inspect并验证relation，返回一个fresh frozen folded inspection。adapter不得只检查current fact、复制fingerprint/evidence digest或自行判断旧intent已投影。

Recovery canonical owner新增且只新增四个窄builder：`session/core/domain/recovery.ts#buildRecoveryOperationObservationV1`接收不含`observationDigest`的validated schema-1 projection seed并返回既有`RecoveryOperationObservationV1`；同文件`buildRecoveryCapabilityTruthV1`接收不含`truthDigest`的safe verdict seed并返回既有`RecoveryCapabilityTruthV1`；同文件`buildRecoveryResourceProjectionV1(input)→{resource:RecoveryResourceSummaryV1,coverage:"complete"|"not-required"|"unavailable"}`接收下述exact ResultResource read facts并唯一完成relation validation、total fold与Resource evidence digests；`session/core/application/recovery-status.ts#buildRecoveryStatusWindowV1`接收不含`windowDigest`的validated window seed并返回既有`RecoveryStatusWindowV1`。四者在`session/core/index.ts` named export；四个builder分别复用其Recovery owner现有canonical frame/preimage helper生成自身拥有的digest，caller不传digest。`m2-session-recovery.ts`出现本地Recovery/Event/Resource evidence domain、手写frame/hash、zero-digest占位或digest caller input即失败。

module-owned capability consumer Port唯一位于`packages/sdk/src/session/core/ports/m2-session-host-capability-truth.ts`并由`session/core/index.ts` named export：`M2SessionHostCapabilityTruthPortV1.inspect({signal?})→Promise<M2SessionHostCapabilityTruthV1>`；fresh frozen safe truth exact为`{schemaVersion:1,manifestDigest,negotiatedDigest,capabilities:[{id,major:1,minor}]}`。digest匹配`^sha256:[0-9a-f]{64}$`；id匹配accepted Host capability ASCII grammar、UTF-8 `1..128`bytes并按UTF-16 code-unit升序且唯一；minor为`0..65535`safe integer。不含command IDs、Host identity/platform/attestation/raw handshake/secret。recovery capability adapter每次inspect只调用truth Port一次，按原request顺序输出：id缺失=`missing`，`major!==1`或minor不足=`incompatible`，否则=`available`，并交给`buildRecoveryCapabilityTruthV1`生成truth digest。

真实producer不在ITEM-04：`WO-ITEM-01-026`必须实现exact factory `createM2SessionHostCapabilityTruthProducerV1({truth:M2SessionHostCapabilityTruthV1})→M2SessionHostCapabilityTruthPortV1`。factory closed validate/copy已完成Host handshake且与同一Runtime identity绑定的safe projection，`inspect`对pre-abort保持`RECOVERY_STATUS_CANCELLED`并每次返回fresh frozen copy；不能保留raw handshake、Host object或caller mutable truth。producer只在ready attachment lifetime创建，detach后由01-026 Runtime facade gate在调用它之前返回`RUNTIME_NOT_READY`且truth inspect=0，不让ITEM-04另建lifecycle owner。031只用deterministic test producer验证consumer Contract，不声称production producer或composition已完成。foreign exit exact为：01-026用同一verified ready handshake的manifest/negotiated digest与capability versions创建此producer、注入031 source、通过shutdown fence与clean installed-package consumer；该exit阻塞M2 integration/consumer-proven，不阻塞031在Contract review通过后的module-source实现。若01-026无法从现有handshake唯一产生这些safe字段，必须停在foreign blocker并回到Contract review。

recovery固定复用`RecoveryStatusApi.inspect`的`source.readWindow→capability.inspectRequired→clock.now once→classify`。Session scope以ref ID做owner-bound get并要求returned current ref exact相等；Operation scan固定`limit=200`与`sha256(UTF8("prologue-m2-session-recovery-operation-scan-v1\0"+runtimeIdentity.namespaceDigest))` query fingerprint，扫完所有cursor且每页`snapshotDigest` exact相同，按`updatedAtMs DESC, ref.id ASC, ref.revision DESC`排序后再按exact Session lineage过滤。runtime scope不调用Session get；session scope absent/foreign=`SESSION_NOT_FOUND`，returned id相同但revision不同是window evidence drift=`RECOVERY_EVIDENCE_CORRUPT`。该source error进入既有`mapPortError`后保持同码且capability/Clock/classify=0；`REVISION_CONFLICT`只属于八方法中另一个`resumeSession` direct exact-get，不属于`inspectRecovery`。`snapshotGenerationDigest` exact取Operation page `snapshotDigest`；0页时仍必须取得repository返回的唯一snapshot digest，不以本地Clock合成。

#### Durable fact → RecoveryObservation exact projection

共同规则：`operation.aggregateDigest=envelope.valueDigest`；每个`attempt.aggregateDigest`也exact取包含它的同一validated `envelope.valueDigest`，由attempt ref/state/ordinal在Recovery owner fact preimage中区分，不在adapter发明第二Attempt digest。Recovery owner的`MAX_ATTEMPTS` exact扩为`64`，ordinal合法范围同步为`1..64`；adapter必须投影全部Attempts，不得截断。attempt按ordinal升序；controlling attempt是唯一nonterminal（`prepared|dispatched|receiving|unknown`），若不存在则为最高ordinal terminal attempt，完全无Attempt才省略。Operation owner允许的历史形态是：除最后Attempt外，所有旧Attempt都必须`failed + retryEligible=true`；最后Attempt按下表控制当前状态。多个nonterminal、nonterminal不是最高ordinal、terminal Operation含nonterminal、ref/session/owner/revision不一致均=`RECOVERY_EVIDENCE_CORRUPT`。

| validated Operation / Attempt durable state | controlling attempt | `externalOutcome` / coverage | event / resource / capabilities |
|---|---|---|---|
| Operation=`prepared`，attempts=`[]` | absent | `not-applicable` / `not-required` | 按下述E/R表；required capabilities=`[]`，dispatch manifest absent |
| Operation=`running`，最高Attempt=`prepared`且无dispatch fingerprint | 该Attempt | `not-applicable` / `not-required` | 按E/R表；capabilities=`[]` |
| Operation=`running`，最高Attempt=`dispatched|receiving`且有dispatch fingerprint | 该Attempt | Recovery owner以该fingerprint构造`outcome-unknown`；coverage=`unavailable`，不得声称active或known-not-dispatched | 按E/R表；capabilities=`[]` |
| Operation=`running`，最高Attempt=`failed`且Attempt terminal `retryEligible=true` | 该failed Attempt | 有dispatch fingerprint=`terminal-receipt(terminal=failed,receiptDigest=terminalBindingDigest=Attempt terminal fingerprint)/complete`；无dispatch=`not-applicable/not-required` | classifier在其他evidence无reconciliation/degraded时exact=`resumable`；有terminal receipt保留既有`terminal_receipt_available`reason，无dispatch不新增reason；不得把Operation误判terminal或corrupt |
| Operation=`reconciliation_required`，最高Attempt=`unknown`且有dispatch fingerprint + evidence digest | 该Attempt | `outcome-unknown.dispatchFenceDigest=dispatchFingerprint`、`unknownFactDigest=evidenceDigest`；coverage=`complete` | 按E/R表；capabilities=`[]` |
| Operation=`completed|failed|cancelled`，最高terminal Attempt有dispatch fingerprint与matching terminal fingerprint | 最高terminal Attempt | `terminal-receipt`，terminal把`committed→completed`，receipt/terminal binding exact取Attempt terminal fingerprint；coverage=`complete` | 按E/R表；Operation/Attempt terminal fingerprint必须matching，否则corrupt |
| Operation=`completed|failed|cancelled`，最高terminal Attempt无dispatch fingerprint，或合法terminal Operation无Attempt | 最高terminal Attempt或absent | `not-applicable` / `not-required`；local terminal只由matching Operation/Attempt terminal binding证明 | 按E/R表；capabilities=`[]` |
| 其他组合；running+failed但`retryEligible!==true`；`unknown`缺evidence；dispatched/receiving缺dispatch；terminal kind/state不匹配 | N/A | 不生成observation | `RECOVERY_EVIDENCE_CORRUPT`，Clock/capability/classify=0 |

classifier revision 2在coverage/capability/manifest均完整、event非gap、resource/external非outcome-unknown时，先识别`operation.state=running + controlling.state=failed + controlling.terminalBindingDigest存在`；外部证据必须是无dispatch时`not-applicable`或有matching dispatch时`terminal-receipt(failed)`，然后返回`resumable`。该分支位于generic terminal-receipt→terminal_local之前；它不重开旧Attempt、不自动创建新Attempt，只表达调用方可沿Operation owner的既有retry路径继续。任何coverage unavailable仍按既有规则=`reconciliation_required/degraded`。

#### Event retained-intent read-only fold

E表不再只看current fact。adapter先验证`commandFacts.length===operation.ref.revision`、facts append-only relation与唯一current fact，再把每个含`eventIntent`的fact投影成`{retainedIndex:该fact原index,intent}`并按原index升序一次性交给`inspectRetainedIntents({intents,signal})`；无intent也必须传空数组并消费owner返回的`not-required`。Event owner在任何Store call前完成全input closed validation与dedupe plan：验证每个intent、要求全部非空rows具有同一个exact `streamRef`（Operation canonical producer固定为该Session event stream），再以`(streamRef,eventId)`为identity保留首次原index。重复且canonical intent fingerprint相同只inspect一次；不同stream、index drift或同identity不同fingerprint=`RECOVERY_EVIDENCE_CORRUPT`且Store=0。不得按lexical重排，不得保存projected marker或第二ledger。

`CanonicalEventRecoveryInspectionV1` exact shape为`{schemaVersion:1,kind,streamRef?,retainedIntentCount,inspectedIntentCount,committedIntentCount,pendingIntentCount,durableThroughSequence,committedPrefixDigest,inspectionDigest,pendingSetDigest?,lastCommitted?}`。`kind=not-required|complete|pending|gap|unavailable`；`streamRef`在非空input必有且为空input时省略；`lastCommitted={sequence,eventDigest}`只在至少一个exact committed时存在。四项count都是`0..258` safe integer：`retainedIntentCount=input.length`（去重前），`inspectedIntentCount=unique identity count`（正常返回时也exact等于Store inspect calls），`committedIntentCount=unique committed count`，`pendingIntentCount=inspectedIntentCount-committedIntentCount`，因此后者包含absent/reconciliation/unavailable rows。每个unique intent调用Store `inspect`一次；只有返回committed event的stream/eventId/intent relation、encoded digest与record digest全部由Event owner验证后才算已投影。`durableThroughSequence`是dedup retained顺序中首个非committed之前的连续committed prefix最后sequence，空prefix=`0n`；all committed的`lastCommitted`取最高sequence。fold precedence exact为：malformed/relation conflict/Store `conflict`→throw corrupt；否则任一accepted safe `STORAGE_UNAVAILABLE` failure→`unavailable`；否则任一`reconciliation_required`→`gap`；否则任一`absent`→`pending`；否则有intent→`complete`；零intent→`not-required`。Store malformed/unknown throw不能伪装safe unavailable并统一映`RECOVERY_EVIDENCE_CORRUPT`；pre-abort或两次Store call之间abort映`RECOVERY_STATUS_CANCELLED`且后续calls=0。reader即使先遇到absent/reconciliation/unavailable仍继续inspect其余unique intents，以便形成total evidence。

Event evidence只由Event owner生成，算法exact为`sha256(UTF8(domain+"\0"+JSON.stringify(body)))`，object字段顺序按本文列出、所有可空字段显式为`null`而非省略：

- `inspectionDigest` domain=`prologue.event-recovery-inspection.v1`，body=`{schemaVersion:1,kind,items:[{retainedIndex,eventId,streamRef,intentFingerprint,verdict,sequence,eventDigest,encodedEventDigest}]}`；`verdict` tag exact为`committed|absent|reconciliation_required|unavailable`，`streamRef` nested字段顺序固定`kind,id,revision`，items保持dedup后的retained顺序，非committed后三字段为`null`。
- `committedPrefixDigest` domain=`prologue.event-recovery-committed-prefix.v1`，body=`{schemaVersion:1,items:[{retainedIndex,eventId,streamRef,intentFingerprint,sequence,eventDigest,encodedEventDigest}]}`；只含连续committed prefix，空数组也hash。
- `pendingSetDigest` domain=`prologue.event-recovery-pending-set.v1`，body=`{schemaVersion:1,items:[{retainedIndex,eventId,streamRef,intentFingerprint}]}`；只含absent rows，按retained顺序；无absent则字段省略。

Event→Recovery summary：`not-required→not-required/not-required`；`complete→complete(lastCommitted.sequence,lastCommitted.eventDigest)/complete`；`pending→projection-pending(intentDigest=pendingSetDigest,durableThroughSequence)/pending`；`gap→gap(reliablePrefixDigest=committedPrefixDigest,gapDigest=inspectionDigest)/complete`；`unavailable→同形gap/unavailable`。terminal event binding只在terminal current fact的intent包含在committed fold且relation matching时取Operation terminal fingerprint；存在任一pending/gap/unavailable时不声称terminal event binding。

#### Resource evidence owner与total fold

R表闭集为全部`0..64` Attempts各自`0..64 resultResourceRefs`加Operation `terminalResultRef`，exact去重后按`id ASC,revision ASC`排序。Operation owner保证completed terminalResultRef已包含在最后committed Attempt，因此最大unique count=`4096`；Recovery owner的`publishedCount` accepted bound exact从`1024`扩为`4096`，`4097`仍corrupt，adapter不得截断或分页丢失。

`buildRecoveryResourceProjectionV1` exact signature为`(input:Readonly<{sessionRef:ExactRef<"session">;expectedRefs:readonly ExactRef<"result-resource">[];reads:readonly Readonly<{ref:ExactRef<"result-resource">;published:{kind:"found";manifest:ResultResourcePublishedManifestV1}|{kind:"absent"}|{kind:"unavailable"};control:{kind:"found";value:ResultResourceRetentionControlV1}|{kind:"absent"}|{kind:"unavailable"}}>[];}>)→Readonly<{resource:RecoveryResourceSummaryV1;coverage:"complete"|"not-required"|"unavailable"}>`。`expectedRefs`是上述sorted unique闭集，`reads`必须1:1同序。adapter的exact read mapping只有：typed `getPublished|getControl` value=`found`，`null=absent`，accepted error code `STORAGE_UNAVAILABLE=unavailable`；malformed/raw/unknown/foreign error不能伪装unavailable并统一映`RECOVERY_EVIDENCE_CORRUPT`。builder重新closed validate所有facts及ref/session/manifest/control relation，任何foreign session、manifest/control ref或manifestDigest mismatch、rows缺失/extra/out-of-order均corrupt。

Resource evidence由Recovery owner既有framed-digest helper唯一生成：`frameUtf8(token)=uint32-be(UTF8(token).byteLength)||UTF8(token)`，`digestFrames(tokens)=sha256(concat(tokens.map(frameUtf8)))`；所有下列token各自frame一次且domain固定为preimage首token。每row先生成`controlEvidenceDigest`：domain=`prologue-recovery-resource-control-evidence-v1`，随后依序frame explicit `ref kind,id,revision,session kind,id,revision,manifestDigest,retentionRevision,retention kind,expiresAtMs-or-"-",updatedAtMs,state,purgeCommandFingerprint-or-"-",purgeGuardDigest-or-"-",preparedAtMs-or-"-",keyDestruction-or-"-",keyDestroyed-or-"-",cleanup-or-"-",purgedAtMs-or-"-"`；数字用canonical base-10，boolean用`true`，非found control的digest token为`"-"`。`bindingSetDigest` domain=`prologue-recovery-resource-binding-set-v1`，先frame canonical row count，再按expectedRefs顺序frame`ref kind,id,revision,published tag,manifestDigest-or-"-",control tag,controlEvidenceDigest-or-"-"`，两个tag exact取closed variant的`found|absent|unavailable`。`stageBindingDigest` domain=`prologue-recovery-resource-stage-binding-v1`，依次frame session kind/id/revision与bindingSetDigest。`unknownFactDigest` domain=`prologue-recovery-resource-unknown-fact-v1`，frame stageBindingDigest与canonical reason count，再按ref顺序与每row固定reason precedence `published-unavailable,control-unavailable,published-absent,control-absent,purged-complete` frame `ref kind,id,revision,reason`。absence只能用上述`"-"`/closed verdict，不省字段；adapter不得传digest。

Resource fold precedence是total且只跑一次：① 任何relation/shape corrupt→throw；② 任一unknown reason→`outcome-unknown(stageBindingDigest,unknownFactDigest)/unavailable`；③ 否则任一control=`purging`或`purged+cleanup=pending`→`cleanup-pending(bindingSetDigest)/complete`；④ 非空且全部published/control found+available→`complete(publishedCount=N,bindingSetDigest,staging=none)/complete`；⑤ 空集→`not-required/not-required`。因此同一Operation同时含purging与`purged+cleanup=complete`时②必胜，不能误折叠为cleanup-pending。当前read set不能证明stage，永不生成`publish-pending`或`complete.staging=writing|releasable`。

window counts由同一全量observation集一次性构造：`relevantOperationCount=过滤后总数`；`runningOperationCount=Operation.state===running`（包括retryable failed controlling Attempt）；`terminalLocalPendingCount=terminal Operation且event=projection-pending或resource=cleanup-pending`；`reconciliationRequiredCount=Operation reconciliation_required、controlling unknown、external/resource outcome-unknown或event gap的并集数`，但合法running+retryable-failed本身不计；`degradedOperationCount=任一coverage unavailable的并集数`；`cleanupPendingCount=resource cleanup-pending数`；`resourceReconciliationRequiredCount=resource outcome-unknown数`。`sourceHealth` precedence exact为任一event unavailable→`event-degraded`，否则任一resource unavailable→`resource-degraded`，否则任一external unavailable→`external-outcome-degraded`，否则`complete`。status沿既有owner order：capability degraded或sourceHealth非complete或degraded count>0→`degraded`；否则任一reconciliation/resource-reconciliation count>0→`attention_required`；否则任一running/terminal-local-pending/cleanup count>0→`running`；否则`idle`。`requiredCapabilities`是observations request-key排序去重union；当前producer每个observation exact为`[]`且无`dispatchManifestDigest`。`itemLimit`只截断排序后的observations，不改变全量counts/union。

observation/window/truth/Resource recovery evidence最终只能由上述Recovery owner builders生成，Event evidence只能由Event owner reader生成；现有durable truth不能证明staged、external liveness、known-not-dispatched或current-runtime-active时，只产生表中degraded/outcome-unknown/reconciliation，不查latest、不自动mutation/retry/reconcile或创建Attempt。

### CTR-ITEM-04-128 Operation terminal replay complete evidence

`WO-ITEM-04-033`只扩充既有`OperationApplicationService.replayTerminal`的module-internal只读projection。输入仍是exact terminal Operation ref；repository只`get(ref.id)`一次，不做latest/list/Store旁路。三种terminal共同返回final `operationRef`、Operation owner持久化的`terminalFingerprint`、`usageReceiptRefs`、`usageReceiptDigests`与`resultResourceRefs`。completed必有final `attemptRef`；failed/cancelled在accepted terminal Attempt存在时返回其exact ref，合法`fail-validation`或无Attempt cancel则省略并返回三个fresh frozen空数组。既有completed `terminalResultRef`、failed `errorCode/causeRef`、cancelled `reasonCode`逐字段不变。

有Attempt时，Application始终选择aggregate最后、controlling Attempt并再次验证它与Operation terminal的kind/fingerprint/code/reason/cause/retry relation；不扫描或声称其他历史Attempt不可能拥有相同terminal字段。两个exact-ref arrays做dense/unique/max-64 closed copy；Usage digest array只做dense/max-64/grammar并允许不同Usage refs按位置绑定相同digest，随后要求refs/digests等长。completed optional terminalResultRef属于同一Attempt results。任一失败=`STORAGE_CORRUPT`，不得用空数组吞错。nonterminal、reconciliation、not-found与stale ref沿用既有码。成功值fresh deep-frozen；同service、fresh service/repository reopen与并发read逐字段一致，mutation/Clock/lease/Host/Provider/Usage/ResultResource I/O均为0。

该stored fingerprint只是ITEM-04 terminal command的opaque idempotency binding，不是M2 public terminal digest。schema、codec、aggregate、command、state machine、revision、public/package/API与composition均不变；Model只能消费该owner projection，不得查询Store或扩写DTO。fixture=`FX-ITEM-04-126`，版本=`1`。

### CTR-ITEM-04-129 Generic prepared-Attempt failure / retry authorization projection

`WO-ITEM-04-034` revision 4 已`ready/done/accepted`（implementation review=`ACCEPT 0/0/2`）。它在既有Operation owner内补齐prepared Attempt失败的generic producer与只读恢复投影。它不是新的retry policy：producer只把调用方已经给出的safe failure fact写进当前aggregate；projection只证明“当前最后一次、发生在dispatch前、owner已经durable接受且允许显式safe retry”的事实。是否创建下一Attempt仍由foreign consumer显式调用既有`prepareAttempt`决定，ITEM-04不自动retry、不选择Provider/Function、不采样backoff或预算。

#### Surface 与 closed shapes

`OperationApplicationService`与module-local `session/core/index.ts`新增且只新增以下internal surface；名称与字段不得再出现第二套同义API：

```ts
export interface FailAttemptPreparationInput {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly errorCode: string;
  readonly retryEligible: boolean;
  readonly final: boolean;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly idempotencyKey: string;
  readonly causeRef?: string;
}

export interface InspectRetryableAttemptFailureInputV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
}

export type RetryableAttemptFailureProjectionV1 = Readonly<{
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly errorCode: string;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly retryEligible: true;
  readonly final: false;
  readonly usageReceiptRefs: readonly [];
  readonly usageReceiptDigests: readonly [];
  readonly resultResourceRefs: readonly [];
}>;
```

`failAttemptPreparation`只接纳七个required own enumerable data keys与optional `causeRef`，且不允许extra/symbol/accessor/throwing或revoked Proxy；optional key absent与present必须分开判断，own `causeRef:undefined`不是absent并稳定`OPERATION_INVALID`。refs、fingerprint、idempotency key沿用Operation owner accepted decoder，`errorCode/causeRef`沿用safe Domain text grammar（UTF-8 `1..128` bytes）。flags只允许两个exact pair：`{final:true,retryEligible:false}`或`{final:false,retryEligible:true}`；`causeRef`只允许在final pair present，retry pair必须own-key absent。其他flags或cause presence组合在repository/Clock/Domain/CAS前拒绝。before必须为exact current `Operation.state="running"`，`attemptRef`必须是aggregate最后、controlling且`state="prepared"`的Attempt；它不得有dispatch fingerprint、resolution receipt、Usage/Result evidence或terminal。不存在/foreign/stale/ref drift与非法transition按既有Operation错误顺序fail closed。

`final=true/retryEligible=false`继续产生Operation `failed` terminal和Attempt `failed` terminal；optional cause present时，Domain command、Attempt terminal与Operation terminal都保存同一closed-copied `causeRef`，existing command fact以绑定该payload的`commandFingerprint`持久证明同一cause，不新增fact payload field/schema。`final=false/retryEligible=true`只产生Attempt `failed` terminal，Operation保持`running`且没有Operation terminal/cause。两branch都把三类evidence保存为空；不接受caller evidence，也不读取Usage/ResultResource owner。Domain继续使用existing `kind="fail-preparation"` command与state literals；Application继续写existing `OperationCommandFactV1 kind="fail-preparation"`和同一aggregate row。不得新增fact kind、event、row、index、schema、codec或state enum。

为了保持既有Product Function receipt/fingerprint与same-key restart byte-compatible，final pair且cause absent时Operation command binding payload继续exact使用accepted `{terminalFingerprint,errorCode}` preimage；cause present时additive使用`{terminalFingerprint,errorCode,causeRef}`；retry pair使用`{terminalFingerprint,errorCode,retryEligible:true,final:false}`且cause absent。`failProductFunctionPreparation`保留现有五键input、七码`PREPARATION_FAIL_CODES`、error与receipt shape，只在closed validation后委托`failAttemptPreparation({...raw,retryEligible:false,final:true})`并始终省略cause；不得复制第二套mutation/CAS/replay逻辑。相同command/key/payload在同service、response-loss恢复与fresh service后返回historical `replayed`且第二次Clock/Domain/CAS为0；相同key但error/fingerprint/cause presence/cause value/final-retry branch任一不同=`IDEMPOTENCY_CONFLICT`且不写。

#### Retryable failure inspection 与后继 safe Attempt

`inspectRetryableAttemptFailure`只接纳exact `{schemaVersion:1,operationRef}`，只调用repository `get(operationRef.id)`一次。它要求exact current Operation仍为`running`，aggregate最后Attempt为`failed`、terminal `kind="failed"`、`retryEligible=true`，且current retained last controlling command fact是relation-valid的`fail-preparation`并指向该Attempt；Attempt的dispatch fingerprint、resolution receipt、Usage refs/digests与Result refs必须全部absent/empty。满足时逐字段closed copy并返回上面的fresh deep-frozen projection，保留owner顺序且不暴露command fact、Clock、raw envelope或cause。

terminal Operation、prepared/dispatched/receiving/unknown/current nonretryable failure、已经创建successor Attempt、由`settleAttempt`或其他downstream producer产生的failed Attempt都以`INVALID_TRANSITION`拒绝；`reconciliation_required`保持`RECONCILIATION_REQUIRED`；stale Operation ref保持`REVISION_CONFLICT(currentRevision)`；malformed aggregate/fact/ref relation或evidence不为空=`STORAGE_CORRUPT`。inspect不得扫描历史Attempt找一条可用failure、不得latest/list、不得返回absent union、不得mutation/Clock/lease/Host/Provider/Usage/ResultResource I/O。

foreign consumer消费projection中的current `operationRef`、prior `attemptRef/errorCode/terminalFingerprint`与empty evidence等owner facts，并按自己的frozen Contract计算`safeRetryFingerprint`；它再显式调用accepted exact input `prepareAttempt({operationRef,attemptId,idempotencyKey,safeRetryFingerprint:<consumer-computed>})`。ITEM-04/aggregate只closed验证该fingerprint present并把它绑定进new `prepare-attempt` command/fact fingerprint，不比较它与prior terminal fingerprint逐字相等，也不拥有foreign计算算法。该调用继续服从CTR-ITEM-04-002：new Attempt ordinal `+1`、revision `1`、state `prepared`，Operation仍running；最多64 Attempts且第65个不写。新Attempt durable后，旧failed Attempt不再是current last controlling failure，旧Operation ref也已stale；再次inspect或复用旧Attempt不能重新授权。Attempt上限、FIFO/lease/CAS/revision与并发行为保持accepted Contract，不自动advance。

#### Terminal replay、恢复与版本

existing `replayTerminal`的两个failed arms保持CTR-ITEM-04-128 accepted DTO、JSON bytes、own enumerable exact key set与projection version逐字不变：attempt-bound cause-absent keys exact为`[state,operationRef,attemptRef,terminalFingerprint,errorCode,usageReceiptRefs,usageReceiptDigests,resultResourceRefs]`，zero-attempt cause-absent exact为`[state,operationRef,terminalFingerprint,errorCode,usageReceiptRefs,usageReceiptDigests,resultResourceRefs]`；cause present只在`errorCode`后插入既有`causeRef`，其余顺序与descriptor不变。不得新增`retryEligible`或`final`，也不得为本WO升版。accepted Operation允许terminal failed内部为`retryEligible=true,final=true`，因此foreign consumer不得从legacy projection缺键推导默认false，也不得向fresh terminal proof注入任何hidden retry flag。new generic `failAttemptPreparation` final input自身只允许`retryEligible=false/final=true`，该约束仅证明这个command首次写入的branch，不把legacy replay DTO升级成可证明flags的projection。retry branch没有Operation terminal；显式`retryEligible:true/final:false`只由`inspectRetryableAttemptFailure`为current nonterminal prepared-stage failure返回，不能伪装成terminal replay。

本Contract是internal additive design revision `4`：prepared-Attempt retry failure projection version=`1`；existing OperationTerminalProjection保持accepted version=`1`且不升版。operation/attempt stored schema、repository codec/row、fact kind/schema、command kind/state literals、public/package/API Report、Host、composition与Runtime capability不升版。`FX-ITEM-04-127`必须用可跨factory reopen的真实Operation repository/service验证final/retry、final cause absent/present/own-undefined、cause terminal/fact-fingerprint/replay relation、legacy bytes、terminal replay failed arms exact-key/descriptor/JSON-byte regression且明确没有`retryEligible/final`，并以accepted internal terminal `true/true` control证明缺键不能推导hidden flags；fresh inspect显式`retryEligible:true/final:false`、consumer-computed safe fingerprint binding、same-key/response-loss/concurrency、successor/old failure失效、64 Attempt上限、hostile decode及逐路径Clock/Domain/CAS/repository call counts。若实现需要修改repository schema/codec/fact kind、改变`replayTerminal` DTO/version、从legacy replay推导hidden flags或新增row/state，停止并保持`blocked`。
