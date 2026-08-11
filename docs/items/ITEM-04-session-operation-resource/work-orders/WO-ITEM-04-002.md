# WO-ITEM-04-002 — Session application service 与 owner-bound repository

> 这是本 Work Order 的唯一技术任务书。两个 source-conformance amendment 已 accepted；本任务从下列 exact post-amendment 五文件 candidate继续 Session/CAS/fixture/oracle 业务验收。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-002` |
| Design anchor / revision | `session-service-rc.5` / `5` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-04 Session Operation Resource |
| Contract / Behavior | `CTR-ITEM-04-001`；`BEH-ITEM-04-001/002/004/005/007/010/012/015/022` |
| 已完成前置 | `WO-ITEM-04-001`、`WO-ITEM-04-001-A`、`WO-ITEM-04-002-A`、`WO-ITEM-02-001`、`WO-ITEM-02-002-C`、`WO-ITEM-02-002-D`、`WO-ITEM-02-002-E`、`WO-ITEM-02-003`、`WO-ITEM-02-005`、`WO-ITEM-02-005-A` |
| 未完成前置 | 无 |

Revision 5 不改 revision 4 冻结的 Session/CAS/oracle 语义；它只增加并消费已完成的 Application source-conformance 前置。下列 rc.4 bytes 是 amendment 前历史 preimage，不是当前执行输入或 accepted业务结果：

| changes-requested candidate | reviewed SHA-256 | 结论 |
|---|---|---|
| `packages/sdk/src/session/application/session-service.ts` | `262cdf43bfebcb5ae697896aaf0bc9d76c2f4434ad42c43e00f620c9fc2d9432` | 仍有 Application→Host value/type edges；由 WO04-002-A 定点修订 |
| `packages/sdk/src/session/ports/session-repository.ts` | `fbfb9b381dd43a44b9062317468848fa0030e5b56ec67775d485cd7f46d112de` | rc.4 业务 candidate；WO04-002-A read-only |
| `packages/sdk/test/fixtures/item-04/session-service-v1.json` | `1c713d691e0c39c413d1102bac466ef6f65a23200f047909e254509b647b9ac4` | rc.4 24/18/9/8 candidate；WO04-002-A read-only |
| `packages/sdk/test/item-04/session-service.test.ts` | `744be7afd6732087a369758d2f9a5180b0661bb34ec08304686022a9529999f7` | rc.4 18-case candidate；由 WO04-002-A 只修 wiring/AST oracle |

上述四 SHA 只保留 revision chain。`WO-ITEM-04-002-A` accepted WO bytes SHA-256 为 `e8c6f725270102f97583e1ea1959a0aef35cabfe3663fe4f8e70ade751c4f110`；当前唯一业务 edit starting point 为：

| post-amendment candidate | exact SHA-256 | 本任务权限 |
|---|---|---|
| `packages/sdk/src/session/ports/session-effects.ts` | `ec6afb3dc1ac92a98b8829eb499ffa4268aa617846df0beb8d7de9a9dda88b62` | accepted source；read-only |
| `packages/sdk/src/session/application/session-service.ts` | `2415062af511d68a4ec6e1d62f08db878c87b6a7930493f9eebecf9100f8ad26` | 允许按本 WO 修复业务逻辑 |
| `packages/sdk/src/session/ports/session-repository.ts` | `e54490a8e0be37b560efdae4b0f3da9ff74a9ef63d0df8738e1e9ba9e8a9d059` | revision 5 review candidate；继续修复业务逻辑 |
| `packages/sdk/test/fixtures/item-04/session-service-v1.json` | `8243df51501de3588f01327e1b3e088dfa800eaa27be1531244363292b301d51` | revision 5 review candidate；继续修复 literal oracle |
| `packages/sdk/test/item-04/session-service.test.ts` | `995652d7ad481a8d4973e84e025518a05b79599774e974d3cbcf2188652fff7b` | revision 5 review candidate；保留 accepted AST oracle并消除candidate自证 |

source-conformance acceptance 不等于本 WO 业务验收；执行者必须保留 `SessionEffectsPort` 与 AST oracle，不得用业务修复重新引入 Host edge。

独立 reviewer 对上述 revision 5 candidate给出 `changes_requested`。以下五项均已由本 WO/Contract冻结，可在现有四文件 allowlist 内修复，不需要新增设计语义：

1. decode/reserve/replay 每条 command 都必须由 repository owner-bound地重算 exact intrinsic `commandFingerprint`；合法digest但preimage不匹配一律 `STORAGE_CORRUPT`、effect 0。
2. `commitSession` 必须先读取真实 durable current command row，并 exact 比较 command revision/valueDigest/record；synthetic self-consistent envelope不得提交 Session。
3. CASE006 的30条control edge必须由test-local literal或accepted WO001 oracle独立生成；不得捕获candidate service的`next`再作为candidate repository expected/control。
4. S20 stale/missing/foreign/purged/visible五分支的完整输入必须进入fixture executable literal steps；runner不得在源码另写真实输入。
5. 只允许 canonical `RuntimeHostError` exact descriptors透传；allowlisted code的plain object、extra/accessor/Proxy/revoked/secret-bearing error必须安全归一且不泄漏。

Revision 2 的历史 rejected candidate 仍保留如下，便于证明 revision chain，但同样不是 accepted source：

| changes-requested candidate | reviewed SHA-256 | 结论 |
|---|---|---|
| `packages/sdk/src/session/application/session-service.ts` | `fb38c80b5499250245f648afb38344089e6abd5a84785c0ff7afbf5c6c0cabda` | durable claim / exact get / command-fact hardening 待修 |
| `packages/sdk/src/session/ports/session-repository.ts` | `f58df5d92ba207c567854d0d27f919695f2ec329533048109694a3176c30ce02` | durable claim CAS / exact edge delta 待修 |
| `packages/sdk/test/fixtures/item-04/session-service-v1.json` | `19bc1cf166c6c3e443451be52e31fa22e4ad88be67421e6913159a95a5e23089` | schedule expected 非真实 oracle，必须重写 |
| `packages/sdk/test/item-04/session-service.test.ts` | `0f561181579457e67eb93f2ccffdb47b19c14644f68da32aa8f57080bda515c8` | 15-test suite 未驱动冻结矩阵，必须重写为第 7 节 exact 18 cases |

原 revision 4 的 business Contract、codec schema、command stage、error closed set、AtomicStore relation 与 independent oracle 全部保持。Revision 5 只用 accepted kernel error owner + `SessionEffectsPort/1` 替换越层 dependency，不改可观察 Session 结果。

## 0. Source 前置与解锁规则

本任务的 API、codec、状态机、幂等、CAS、Clock、SecureContent、crash recovery、测试和原四业务文件范围仍已冻结。`WO-ITEM-02-002-D` 与 `WO-ITEM-04-001-A` 已 accepted：current Session Domain零 Host import，shared types只有 kernel一个 declaration owner；`SessionCreateInput`、`SessionArchiveInput`、`SessionMutationReceipt`由本 WO 的 Application service唯一声明，Domain只提供 `SessionSnapshot`与窄 `SessionKeyDestructionProof`。但 Application仍直接 import Host error/Contract，所以本页是 `ready/blocked`。

以下解锁条件均已完成；执行者仍须逐项核验 accepted source digest，不得按文件名或“latest”猜测：

1. `WO-ITEM-02-002-D` 已 accepted：`ExactRef<K>` / `OwnerScope` 唯一在 `kernel/identity.ts` 声明，Host只 type re-export；其两个 source SHA已回填第2节；
2. `WO-ITEM-04-001-A` accepted：两份 Domain零Host import，`SessionKeyDestructionProof/1` source已验收；
3. `WO-ITEM-02-002-E` accepted；`kernel/runtime-error.ts`是唯一 error implementation owner，Host只compatibility re-export；
4. `WO-ITEM-04-002-A` accepted；service 零Host edge，新 `SessionEffectsPort/1` 零Host/error mirror/generic invoke/public export；
5. reviewer已把第2节与页首 candidate回填为 exact post-amendment SHA-256；不得沿用 amendment 前 digest或按“latest”选择；
6. 页首所有 amendment均 `done`且五文件 pre-run scoped status无 owner冲突。

当前 accepted `SecureContentHostPort` 只有 `write({secret:{plaintext}})`，但 encrypted Session create 没有 secret input，JS 也不得提供、生成或读取 Session key bytes。常量、Session ID、hash、Clock、`Math.random()`、Web Crypto 或新增 caller `keyBytes` 都不是合法替代。

上游 amendment 已由 `WO-ITEM-02-005-A` 实现并通过独立复审：

```ts
provisionKeyScope(input: {
  owner: OwnerScope;
  aad: string;
  purpose: "session";
  idempotencyKey: string;
}): Promise<{ ref: ExactRef<"secure-content">; digest: string }>;
```

Host 内部生成 key，和 existing `write` 共用 durable idempotency/ref/token/destroy truth，JS 永不见明文。accepted source 摘要已写入第 2 节；实现时若任一摘要、签名、owner、destroy truth或错误语义漂移，仍须零写入停止并交回 source owner，不能在 Session 层适配猜测。

## 1. 功能与目标

### 1.1 用户结果

App 在同一 Runtime owner 下可以可靠地：

- 创建 ephemeral 或 encrypted Session；encrypted key只由Host provision，Session只保存opaque ref。
- 获取 immutable P0 Session snapshot。
- 用 expected revision + idempotency key archive/restore，CAS只接受一个并发winner。
- 两阶段 purge：先把 active/archived Session durable推进 `purging`，再以Host key-destroy truth推进 `purged`。
- 在进程重启、response loss或并发冲突后读取 command facts并用相同input/key显式恢复；不从异常猜commit、不自动重放未知Host副作用。

### 1.2 明确非目标

- 不重写 `WO-ITEM-04-001` pure Session core、metadata defaults/hash/ref/owner grammar。
- 不实现 public Session facade/package export/API report、list/directory/cursor、purge preview/impact/resource cascade、P1 metadata、event/operation/resource或Rust codec。
- 不实现Host destroy/provision、Tauri command/backend/ACL、MemoryHost/FaultHost；只调用 accepted ITEM-02 Ports。
- 不创建第二Clock、store、owner、key、idempotency或current-state truth；不读 `Date.now()`、timer、random、env、path、SQL或raw Host invoke。
- 不接受 `AbortSignal`/timeout，不后台retry/poll/reconcile，不把Memory fake称为encryption/durability证据。

## 2. 必要背景与系统边界

执行者必须逐项SHA-256核对；漂移、missing或相近声明均 `precondition_failed`、零写入。

| Accepted source | SHA-256 | 消费事实 |
|---|---|---|
| amended `packages/sdk/src/session/domain/session.ts` | `911188d0e0e656f92fb627342e39c179333cb8d0f7615ea89049530dada9cfab` | pure create/transition/P0 projector；Domain-owned narrow key-destroy proof；零Host import |
| amended `packages/sdk/src/kernel/identity.ts` | `c69d754bcf8f74690257daa12b9925812f732e01043eb13fcafb4ef2121ed360` | Runtime owner/namespace与 shared `ExactRef` / `OwnerScope` 唯一authority |
| amended `packages/sdk/src/kernel/clock.ts` | `417b02a9475f4c6e414a82547d46e6f6a9a8b81c9e9474b4af0af93ea188e545` | `validateClockReading` / `assertClockContinuity`；same-layer error import |
| `packages/sdk/src/storage/atomic-store.ts` | `d597793093553a40bf0118b958f1f93aa86b91a697e126b8ee216eec2f30b5d1` | typed codec、CAS、full-retained idempotency、commit fingerprint |
| new `packages/sdk/src/kernel/runtime-error.ts` | `694134e7899540c87dfc6078e45b4a3bfbd514171beaa3a57801886265825d83` | stable safe RuntimeHostError 唯一 type/policy/factory owner |
| amended `packages/sdk/src/host/errors.ts` | `4a9fa8532638dad0b3a1d176c3f5421a2850fcaef50d4bf00502ec4e8d8af48e` | compatibility-only named re-export；service不import |
| amended `packages/sdk/src/host/contract.ts` | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` | AtomicStore/Clock/SecureContent exact Port，含 provision；shared types仅兼容type re-export |
| amended `packages/sdk/src/host/manifest.ts` | `e4bee75ae5066ae4dceb06438738140973f1757d38ac24d3649ee1a7d9e9ceb0` | secure provision known command truth |
| amended `packages/sdk/src/host/secure-content.ts` | `5a36b02d8bee5fe189e5ae96d19ffca707e9c36e674594df105c660f686baf4c` | Host-only provision/destroy boundary、response-loss |

上表与页首 post-amendment candidate 已由独立 reviewer精确回填，本页现为 `ready/ready`。Source-level前置还包括：Node `24.14.0`、Vitest `4.1.10`、TypeScript `5.9.3` 已存在于当前workspace；执行不安装/更新依赖。

## 3. 架构位置与调用链

```text
future runtime.sessions facade（后续 owner；注入已验证 RuntimeIdentity）
→ SessionApplicationService（本 WO；单 Runtime owner 的 use-case/saga owner）
→ SessionRepository（本 WO；owner-bound typed AtomicStore adapter）
→ AtomicStorePort（ITEM-02；durable record/CAS/idempotency truth）

encrypted create only:
SessionApplicationService
→ SessionEffectsPort.provisionSessionKeyScope（accepted WO04-002-A）
→ composition adapter → SecureContentHostPort.provisionKeyScope（accepted ITEM-02-005-A）
→ Host internal key generation / durable receipt

encrypted finish purge only:
SessionApplicationService
→ SessionEffectsPort.destroySessionKeyScope（accepted WO04-002-A）
→ composition adapter → SecureContentHostPort.destroy（accepted ITEM-02-005）
→ verified destroy receipt

all new commands:
SessionApplicationService → SessionEffectsPort.sampleClock once
→ validateClockReading / assertClockContinuity
→ pure Session core proposal
→ repository CAS → immutable receipt/snapshot
```

- service factory以一个validated `RuntimeIdentity`建立owner scope；public-shaped每个method没有owner参数。
- repository factory同样封装owner；每次AtomicStore call传同一copied/frozen owner，读回 `ownerDigest` 必须等于Runtime namespace digest。
- `SessionCoreRecord` 是domain truth；Atomic envelope revision必须等于`record.ref.revision`。command/claim rows只是saga/idempotency truth，不能充当第二current Session。
- 同factory instance的mutation走一个private FIFO single-writer queue；不同Runtime/process仍由AtomicStore CAS/claim决定winner。read/recovery inspection可并发，只读durable facts。

## 4. 技术逻辑

### 4.1 `session/ports/session-repository.ts`

该文件source-export恰好以下symbols，不export codec internals、AtomicStorePort、owner或raw envelope：

```ts
export type SessionCommandKind =
  | "create" | "set-archive-state" | "begin-purge" | "finish-purge";

export type SessionCommandStage =
  | "prepared"
  | "key-scope-dispatched" | "key-scope-recorded"
  | "destroy-dispatched" | "destroy-outcome-unknown" | "destroy-recorded"
  | "proposal-recorded" | "session-committed" | "completed";

export interface SessionStoredRecord {
  readonly schemaVersion: 1;
  readonly core: SessionCoreRecord;
  readonly acceptedClock: ClockReading;
}

export interface SessionCommandRecord {
  readonly schemaVersion: 1;
  readonly commandId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly kind: SessionCommandKind;
  readonly sessionId: string;
  readonly requestedRevision: number;
  readonly persistence: SessionPersistence | null;
  readonly targetState: "active" | "archived" | null;
  readonly acceptedClock: ClockReading;
  readonly stage: SessionCommandStage;
  readonly keyScopeRef: ExactRef<"secure-content"> | null;
  readonly keyScopeReceiptDigest: `sha256:${string}` | null;
  readonly destroyReceipt: SecureContentDestroyReceipt | null;
  readonly proposal: SessionStoredRecord | null;
  readonly resultRef: ExactRef<"session"> | null;
  readonly resultState: SessionState | null;
  readonly resultChangedFieldsDigest: `sha256:${string}` | null;
}

export interface SessionCreateClaim {
  readonly schemaVersion: 1;
  readonly sessionId: string;
  readonly commandId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly status: "reserved" | "committed";
}

export interface SessionStoredEnvelope {
  readonly ref: ExactRef<"session">;
  readonly valueDigest: `sha256:${string}`;
  readonly record: SessionStoredRecord;
}

export interface SessionCommandEnvelope {
  readonly revision: number;
  readonly valueDigest: `sha256:${string}`;
  readonly record: SessionCommandRecord;
}

export interface SessionRepository {
  getSession(sessionId: string): Promise<SessionStoredEnvelope | null>;
  getCommand(commandId: string): Promise<SessionCommandEnvelope | null>;
  getCreateClaim(sessionId: string): Promise<Readonly<SessionCreateClaim> | null>;
  reserveCreateClaim(input: Readonly<SessionCreateClaim>): Promise<Readonly<SessionCreateClaim>>;
  commitCreateClaim(input: Readonly<{ sessionId: string; commandId: string; commandFingerprint: `sha256:${string}` }>): Promise<Readonly<SessionCreateClaim>>;
  reserveCommand(input: Readonly<SessionCommandRecord>): Promise<SessionCommandEnvelope>;
  advanceCommand(input: Readonly<{ current: SessionCommandEnvelope; next: SessionCommandRecord }>): Promise<SessionCommandEnvelope>;
  commitSession(input: Readonly<{ command: SessionCommandEnvelope; record: SessionStoredRecord; expectedRevision: number }>): Promise<SessionStoredEnvelope>;
}

export function createAtomicSessionRepository(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  atomicStore: AtomicStorePort;
}>): SessionRepository;
```

所有input/output plain closed exact、copied、recursively frozen；invalid factory/input/codec data用accepted safe `RuntimeHostError`，stored malformed为`STORAGE_CORRUPT`。`get*` 不把另一owner或missing区分，且不list/search fallback。

### 4.2 `session/application/session-service.ts`

`SessionSnapshot` 是本 service复用的 Domain public-shaped type。其余三个 Application contract由本文件唯一声明并 source-export；不得从Domain import不存在的同名类型、不得在Domain/fixture/public facade复制。source-export恰好：

```ts
export interface SessionCreateInput {
  readonly sessionId: string;
  readonly persistence: "ephemeral" | "encrypted";
  readonly idempotencyKey: string;
}

export interface SessionArchiveInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly targetState: "active" | "archived";
  readonly idempotencyKey: string;
}

export interface SessionMutationReceipt {
  readonly ref: ExactRef<"session">;
  readonly state: "active" | "archived" | "purging" | "purged";
  readonly commandFingerprint: `sha256:${string}`;
  readonly changedFieldsDigest: `sha256:${string}`;
  readonly idempotencyReplay: boolean;
}

export interface SessionBeginPurgeInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface SessionFinishPurgeInput {
  readonly ref: ExactRef<"session">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export type SessionRecoveryInspection =
  | Readonly<{ status: "not-found" }>
  | Readonly<{ status: "completed"; ref: ExactRef<"session">; state: "active" | "archived" | "purging" | "purged" }>
  | Readonly<{ status: "resumable"; commandKind: SessionCommandKind; nextStep: "provision-key-scope" | "commit-session" | "destroy-key-scope" }>
  | Readonly<{ status: "reconciliation-required"; commandKind: "finish-purge"; reason: "destroy-outcome-unknown" }>;

export interface SessionApplicationService {
  create(input: SessionCreateInput): Promise<SessionSnapshot>;
  get(ref: ExactRef<"session">): Promise<SessionSnapshot>;
  setArchiveState(input: SessionArchiveInput): Promise<SessionMutationReceipt>;
  beginPurge(input: SessionBeginPurgeInput): Promise<SessionMutationReceipt>;
  finishPurge(input: SessionFinishPurgeInput): Promise<SessionMutationReceipt>;
  inspectRecovery(input: Readonly<{ idempotencyKey: string }>): Promise<SessionRecoveryInspection>;
}

export function createSessionApplicationService(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  repository: SessionRepository;
  effects: SessionEffectsPort;
}>): SessionApplicationService;
```

在 public-shaped type层，service只从 `../domain/session.js` type-import `SessionSnapshot`；`SessionCreateInput`不依赖`SessionPersistence` alias，`SessionMutationReceipt`不依赖`SessionState` alias。实现仍可从同一 Domain source import本页要求的 pure functions；不得因此把三个 Application types移回Domain。

`inspectRecovery`只读，不调用Clock/Host/mutation。恢复执行只发生在caller显式重调原method且input/idempotency key完全相同；startup/background不得调用mutation。

本 WO 不export `SessionApi` 或package surface。后续facade把 `beginPurge/finishPurge`组合进preview/cascade policy；这里不擅自伪造impact digest、resource count或Host purge manifest。

## 5. Contract

### CTR-ITEM-04-001

- **Surface：** internal `SessionRepository` / `createAtomicSessionRepository` 与 `SessionApplicationService` / `createSessionApplicationService`；本 WO 不增加 package/public facade。
- **输入 / 输出：** owner-bound closed Session create/get/archive/restore/begin-purge/finish-purge/recovery input，经 Clock、AtomicStore 与 SecureContent Port 编排为 immutable P0 Session snapshot、mutation receipt或 recovery inspection。
- **稳定错误：** `SESSION_INVALID`、`SESSION_NOT_FOUND`、`REVISION_CONFLICT`、`IDEMPOTENCY_CONFLICT`、`PURGE_UNCERTAIN`；accepted `CLOCK_UNSAFE`、`STORAGE_*`、`SECURE_CONTENT_*`、`HOST_*` 保持原类型和安全上下文透出。
- **Mock / 消费方：** independent fixture + scripted AtomicStore/Clock/SecureContent test doubles；后续 Session public facade、Operation/ResultResource 与 Runtime composition。
- **版本：** Session repository/command/create-claim codec schema `1`、command/preimage schema `1`；字段、stage、digest、owner、Clock、Host 或 recovery 语义变化必须先修订 ITEM-04 Contract/Behavior。

#### 5.1 public-shaped input rules

- object与nested ref必须plain exact own enumerable data keys；拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy/coercion/explicit undefined optional。
- `sessionId`、ref ID、idempotency key复用accepted safe ASCII：`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`，UTF-8 `1..256`，不trim；revision `1..2147483647`、拒绝negative zero。create expected Store revision固定0。
- `persistence` exact `ephemeral|encrypted`；target exact `active|archived`。
- `get`要求kind exact `session`且revision是资源身份的一部分，不是“查询 latest”提示。exact优先级为：closed ref shape/value → owner-bound repository read/envelope corruption → missing、foreign owner或internal `purged` 统一 `SESSION_NOT_FOUND` → 可见non-purged current revision与input ref revision不等返回`REVISION_CONFLICT(currentRevision)` → project snapshot。不得对stale ref返回current/latest snapshot，不得在purged/foreign分支泄露current revision。
- service不接受owner/time/keyScopeRef/destroy receipt/command fingerprint/AbortSignal/metadata override。

#### 5.2 command fingerprint / IDs

command fingerprint独立于Clock、Host receipt和current store value，exact preimage为UTF-8：

```text
prologue-session-command-v1\0
{"kind":K,"ownerNamespaceDigest":O,"persistence":P,"requestedRevision":R,"sessionId":S,"targetState":T}
```

JSON key order exact如上；`P`只对create为string，其余`null`；`T`只对set-archive为string，其余`null`；create `R=0`，其余等于input expectedRevision。无whitespace/BOM/LF。`commandFingerprint=sha256(preimage)`。

raw idempotency key不持久化、不返回。command ID exact：

```text
session-command:<hex(sha256(UTF8(
  "prologue-session-command-id-v1\0" + O + "\0" + rawIdempotencyKey
)))>
```

同owner key对不同kind/input定位同command row，随后fingerprint不等稳定`IDEMPOTENCY_CONFLICT`。Host operation keys只从command ID派生：

```text
session-host-provision:<64hex sha256(commandId)>
session-host-destroy:<64hex sha256(commandId)>
```

Store stage keys exact：

```text
session-store:<commandId>:claim
session-store:<commandId>:claim:committed
session-store:<commandId>:command:<fromRevision>:<toStage>
session-store:<commandId>:record:<targetRevision>
```

第一个 key 只用于create-claim `absent/store revision 0 → reserved/store revision 1`；第二个 key 只用于`reserved/store revision 1 → committed/store revision 2`。两次commit的value、expected revision、Atomic fingerprint和idempotency key均不同，绝不复用full-retained ledger key。每个固定stage transition重放同key+same computed Atomic fingerprint；response loss后reload若已前进则继续，若未前进则same-key replay。

Mutation success 的 `changedFieldsDigest` 在进入completed前写入command row，exact为：

```text
sha256(UTF8("prologue-session-changed-fields-v1\0" +
  {"keyScopeRefCleared":B,"state":S}))
```

其中JSON无空白/LF，key order exact如上；archive/restore/begin-purge的`B=false`，encrypted finish-purge为`true`，ephemeral finish-purge为`false`，`S`为proposal state。initial response固定`idempotencyReplay=false`，completed command replay固定`true`；其余ref/state/fingerprint/digest必须byte-equivalent。create返回其revision-1 proposal的P0 snapshot，不返回mutation receipt。

#### 5.3 three codecs

Repository只使用：

| kind | codec ID / version | value |
|---|---|---|
| `session.core` | `prologue.session.core` / `1` | `SessionStoredRecord` |
| `session.command` | `prologue.session.command` / `1` | `SessionCommandRecord` |
| `session.create-claim` | `prologue.session.create-claim` / `1` | `SessionCreateClaim` |

Codec必须test-local independent oracle可复算：UTF-8 canonical JSON，plain exact graph，key逐UTF-16 code-unit排序，number为safe integer canonical decimal，string用JSON escaping；无undefined/NaN/Infinity/-0/BigInt/date/class/accessor/symbol/surrogate/cycle，max bytes沿AtomicStore 1MiB。decode必须byte round-trip等价，否则`STORAGE_CORRUPT`。

`session.core` Atomic ID=Session ID，envelope kind必须 `session.core`，owner digest必须Runtime namespace，envelope revision必须等于core ref revision。command ID为Atomic ID；claim ID=Session ID。任何关系不等均corrupt，不交给domain猜。

Create claim是独立durable saga fact，不得从`session.core`、command stage或内存Promise合成：

1. `reserveCreateClaim`只接受exact `status="reserved"`，对missing row以expected revision `0`、reservation key和`computeAtomicCommitFingerprint`提交；receipt必须previous `0`、revision/ref revision `1`。existing row只能是revision `1/reserved`或revision `2/committed`，其他关系为`STORAGE_CORRUPT`。
2. `getCreateClaim`只解码并返回exact raw claim row。它不读`session.core`来升级status，不会把`reserved`合成为`committed`。
3. `commitCreateClaim`先读raw claim、command和Session。新commit必须：claim是revision `1/reserved`且sessionId/commandId/fingerprint exact；command是同owner create、stage `session-committed`、proposal/resultRef均指向同一revision-1 Session；`session.core` durable revision `1`与proposal canonical byte-equivalent。然后仅把claim `status` 改为`committed`，以expected revision `1`、exact key `session-store:<commandId>:claim:committed`和fresh computed Atomic fingerprint提交；receipt必须previous `1`、revision/ref revision `2`及exact fingerprint/valueDigest。
4. reload若已是revision `2/committed`且identity exact，直接返回且commit count `0`；identity mismatch为`STORAGE_CORRUPT`。response loss后raw仍reserved则用同second-phase key/fingerprint重放，raw已committed则只验证并继续。不得从Session存在性猜commit。

Repository调用 `computeAtomicCommitFingerprint` 计算每个Atomic commit fingerprint，不复制其preimage算法。返回receipt的kind/id/revision/fingerprint/valueDigest逐字段核对；malformed/不一致为`STORAGE_CORRUPT`。

本 WO 的 `commitValue` 永远不向 `StoreCommit` 传 `leaseKey` / `leaseFence`。因此每个返回 receipt 的 own enumerable data keys 必须恰好是 `ref,previousRevision,revision,inputFingerprint,valueDigest`；`leaseFence` 必须 absent。receipt 出现 `leaseFence` 时，无论值为 `0n`、任意nonnegative bigint、negative bigint、number/string、accessor或其他shape，均为上游 relation损坏：在任何下一command stage、Host call或Session commit前返回`STORAGE_CORRUPT`，新增effect与durable commit均为0。这里不是改变 CTR-ITEM-02-003：AtomicStore 的通用规则仍是 receipt lease presence/value 必须与对应 commit input exact匹配；只是本 Session repository 的所有 commit input 都属于 union 的 lease-less branch。

Command stage只允许以下edges；任何跳步、回退、kind不适用stage或completed内容缺失均`STORAGE_CORRUPT`：

| Kind | Allowed monotonic path |
|---|---|
| create ephemeral | `prepared → proposal-recorded → session-committed → completed` |
| create encrypted | `prepared → key-scope-dispatched → key-scope-recorded → proposal-recorded → session-committed → completed` |
| set-archive-state / begin-purge | `prepared → proposal-recorded → session-committed → completed` |
| finish-purge ephemeral | `prepared → proposal-recorded → session-committed → completed` |
| finish-purge encrypted success | `prepared → destroy-dispatched → destroy-recorded → proposal-recorded → session-committed → completed` |
| finish-purge encrypted uncertain | `prepared → destroy-dispatched → destroy-outcome-unknown`；显式same-command invocation可 `→ destroy-recorded`，不得经新command/key |

`advanceCommand` 还必须执行“已持久事实只增不改”的exact edge delta。所有edge中 `schemaVersion/commandId/commandFingerprint/kind/sessionId/requestedRevision/persistence/targetState/acceptedClock` canonical byte-equivalent；下表未列的fact字段必须与current canonical byte-equivalent，不得从non-null改值或回到null：

| Exact edge | 唯一允许delta |
|---|---|
| create encrypted `prepared → key-scope-dispatched` | 仅`stage` |
| finish encrypted `prepared → destroy-dispatched` | `stage`；`keyScopeRef: null → current Session exact key ref` |
| 其他`prepared → proposal-recorded` | `stage`；`proposal: null → exact pure proposal` |
| `key-scope-dispatched → key-scope-recorded` | `stage`；`keyScopeRef`/`keyScopeReceiptDigest` 由null一次设为accepted Host fact |
| `key-scope-recorded → proposal-recorded` | `stage`；`proposal` 由null一次设定 |
| `destroy-dispatched → destroy-outcome-unknown` | 仅`stage` |
| `destroy-dispatched|destroy-outcome-unknown → destroy-recorded` | `stage`；`destroyReceipt` 由null一次设定，必须保留same `keyScopeRef` |
| `destroy-recorded → proposal-recorded` | `stage`；`proposal` 由null一次设定，必须保留full destroy receipt |
| `proposal-recorded → session-committed` | `stage`；`resultRef/resultState`由null设为proposal exact ref/state；non-create的`resultChangedFieldsDigest`由null设为重算值，create仍null |
| `session-committed → completed` | 仅`stage` |

“exact pure proposal”不是“shape合法且state看起来正确”。Repository 必须在首次写入 proposal 的 edge 上，用accepted Domain函数和当时owner-bound current Session重算 expected，再比较candidate proposal canonical bytes：

| Proposal edge family | exact source facts / expected |
|---|---|
| create ephemeral `prepared → proposal-recorded` | `createSessionCore(runtimeIdentity,sessionId,persistence="ephemeral",createdAtMs=acceptedClock.wallTimeMs)`；不存在key property |
| create encrypted `key-scope-recorded → proposal-recorded` | 同上但 `persistence="encrypted"` 且 key ref exact等于已durable `keyScopeRef`；receipt digest保持在command，不进入core |
| archive / restore `prepared → proposal-recorded` | 先读同owner current Session，要求revision=`requestedRevision`；以current exact record、targetState和command acceptedClock调用`transitionSessionCore` |
| begin purge `prepared → proposal-recorded` | 同owner/current/revision exact；以`begin-purge`和command acceptedClock重算 |
| finish ephemeral `prepared → proposal-recorded` | current exact为purging+ephemeral；以`finish-purge/not-required`重算 |
| finish encrypted `destroy-recorded → proposal-recorded` | current exact为purging+encrypted，command `keyScopeRef` exact等于current key；full destroy receipt关系已验证；只复制narrow +1 proof给Domain后重算 |

每个expected wrapper必须恰好为`{schemaVersion:1,core:<pure result>,acceptedClock:<command acceptedClock>}`。candidate `proposal.acceptedClock`、core owner/namespace/ref、createdAtMs、updatedAtMs、state、persistence、key presence/ref任一不同均`STORAGE_CORRUPT`且Atomic commit 0；禁止用“ref + state + wallTime大致相等”替代canonical comparison。create proposal前 Session必须missing；mutation proposal前 current必须仍是requested revision。response-loss replay若Session已等于proposal revision，只允许canonical byte-equivalent既有proposal继续，不得把latest重算为新proposal。

此外，encrypted finish `prepared → destroy-dispatched` 的唯一新增 `keyScopeRef` 必须来自一次owner-bound current Session read，且current必须是same id、revision=`requestedRevision`、state=`purging`、persistence=`encrypted`；candidate key kind/id/revision必须canonical exact等于current key。任意别的non-null safe ref仍是`STORAGE_CORRUPT`、Host call 0、Atomic commit 0。

Repository decode/reserve负责验证单row intrinsic relation，advance/commit负责验证需要current Session的cross-row relation；不能因为decode无法看到历史current而放弃edge-time验证。`commitSession`须再次要求command stage/proposal/expected revision exact；current仍是requested revision时按上表验证，current已是proposal revision时只接受canonical byte-equivalent response-loss replay，其他revision保持accepted CAS conflict语义。

Repository decode、reserve和advance均重算non-create `resultChangedFieldsDigest`，不只检查digest grammar。`B=true` 当且仅当encrypted finish-purge，其他为false；`S=proposal.core.state`。persisted destroy receipt还必须有exact derived Host idempotency key、same key ref ID与revision `+1`。任何合法stage下的fact rewrite、forged result digest、proposal/current/key relation漂移、proposal replacement或Host fact replacement均`STORAGE_CORRUPT`，Atomic commit count `0`。

## 6. 行为与边界

### 6.1 通用顺序

每个mutation invocation：

1. 在入队前closed validate并复制input；失败零repository/Clock/Host。
2. 进入per-service FIFO；派生commandId/fingerprint，先读existing command。
3. existing fingerprint不同→`IDEMPOTENCY_CONFLICT`；completed→返回原logical result并`idempotencyReplay=true`，不采Clock、不调用Host、不commit。
4. 若是新command，读取Session/claim并完成owner/state/ref/revision preflight；之后Clock `now()` exact一次，`validateClockReading`，existing Session还需 `assertClockContinuity(previous,current)`。
5. reserve durable command（create还先reserve claim）；response loss用same Store key恢复。
6. 仅按durable stage执行下一步Host/pure proposal/Session CAS；每步receipt先写command row再进入下一步。
7. mark completed；返回fresh frozen snapshot/receipt。logical result来自command/session durable fact，不能从本地Promise缓存成为唯一truth。

同一logical command replay绝不再次采Clock；所有proposal使用command row已保存reading。Clock failure=`CLOCK_UNSAFE`/accepted Host error，command在尚未reserved时零写；reserved后保持resumable且不换reading。service不读system clock。

### 6.2 create

```text
validate → no existing command → claim(sessionId, expected 0)
→ sample Clock once → reserve command(prepared)
ephemeral: createSessionCore(key absent)
encrypted: persist key-scope-dispatched
  → Host.provisionKeyScope(owner, aad, purpose=session, derived key)
  → persist key-scope-recorded(ref,digest)
  → createSessionCore(same ref)
→ persist proposal-recorded
→ Atomic session.core commit expectedRevision=0
→ verify durable revision=1 → session-committed
→ Atomic claim revision 1/reserved
   --session-store:<commandId>:claim:committed-->
   revision 2/committed
→ completed → projectP0SessionSnapshot
```

AAD exact为`prologue-session-key-scope-v1:<ownerNamespaceDigest>:<sessionId>`。JS不生成/接收 key bytes。两个different idempotency keys争同sessionId：create claim CAS唯一winner；loser若claim command/fingerprint不等返回`REVISION_CONFLICT(currentRevision=1 if Session committed, otherwise 0)`，不得provision第二key。若winner provision后crash但Session未commit，same original command恢复；其他command仍被claim挡住。Session commit与claim commit之间crash时，Session revision 1可见但claim仍必须保持raw revision 1/reserved；restart只能由same command执行second-phase CAS，不得在read path合成committed。claim commit response loss时，重启读到raw revision 2/committed后零commit继续completed；读到reserved则只能重放exact second-phase key/fingerprint。

### 6.3 exact Session get

`get(ref)` 在入口closed copy exact `{kind,id,revision}`，然后只做owner-bound repository read：

1. malformed ref在repository/Clock/Host/commit前返回`SESSION_INVALID`。
2. repository missing、foreign owner的同ID或current internal record已`purged`，均返回完全同形`SESSION_NOT_FOUND`；不附带current revision/ref。stored envelope/owner/revision/digest关系损坏仍先`STORAGE_CORRUPT`，不降级not-found。
3. current为可见`active|archived|purging`且`current.ref.revision !== input.ref.revision`时，返回`REVISION_CONFLICT`，唯一extra是bounded safe `currentRevision`。
4. 只有owner、ID、kind、revision均exact时才project并返回snapshot，且snapshot ref必须byte-equivalent于input ref。get始终Clock/Host/Atomic commit count `0`，不得返回latest或从command/claim推测Session。

### 6.4 archive / restore / begin purge

读取exact current record并要求input ref revision和expectedRevision都等于current；ref与expected不等先`SESSION_INVALID`，current不等为`REVISION_CONFLICT(currentRevision)`。sample/command reserve后调用pure `transitionSessionCore`：

- active→archived / archived→active；same target与purging/purged=`INVALID_TRANSITION`。
- active|archived→purging；archive/restore之后不允许旧revision begin。

proposal写command后以Atomic `expectedRevision=current` commit；one winner，loser得到accepted `REVISION_CONFLICT`，command保持proposal-recorded供caller刷新后决定，不自动改expectedRevision或新建command。成功核对revision exact+1，完成receipt。

### 6.5 finish purge

- current必须purging；ephemeral使用pure `finish-purge/not-required`，不调用SecureContent。
- encrypted必须有keyScopeRef。先durable写`destroy-dispatched` fence，再exact一次调用 `destroy({owner,ref,expectedRevision:ref.revision,idempotencyKey:derived})`。
- accepted Host boundary先 exact validate receipt。service只在 `receipt.keyDestroyed === true`、`receipt.ref.kind === "secure-content"`、ID与current `keyScopeRef.id` exact相同、revision exact `currentKeyScopeRef.revision + 1`时写`destroy-recorded`并 fresh copy/freeze Domain input `{kind:"destroyed",proof:{ref:{kind,id,revision},keyDestroyed:true}}`。完整 Host receipt及其 `cleanup` / `idempotencyKey`只留在 Application/repository recovery fact，永不传给Domain。
- well-shaped receipt但任一上述 relation不成立时不得cast/默认为成功：command进入`destroy-outcome-unknown`，向pure core传`{kind:"unknown"}`，Session commit=0并返回`PURGE_UNCERTAIN`。malformed Host response仍按accepted Host boundary error处理。
- sync throw/reject/malformed/unknown response写`destroy-outcome-unknown`并返回`PURGE_UNCERTAIN`；Session保持purging。service本次不retry、不换key、不猜destroy。
- caller显式重调完全相同finish input/key时，existing stage `destroy-outcome-unknown`允许调用同一Host destroy key一次以查询/replay durable Host truth；仍unknown则仍purging。`inspectRecovery`自身不调用。
- verified key destroyed后即便Session CAS/response丢失，也只需same command继续proposal/commit；绝不重建key。purged internal record清key ref，public get按not-found。

### 6.6 Error闭集、mapping与优先级

Domain/session errors返回public-shaped `SessionOperationError` safe shape：

| code | retry / recovery | extra |
|---|---|---|
| `SESSION_INVALID` | `never/fix_input` | none |
| `SESSION_NOT_FOUND` | `never/refresh_ref` | none；owner mismatch同形 |
| `REVISION_CONFLICT` | `never/refresh_ref` | required `currentRevision` only |
| `INVALID_TRANSITION` | `never/refresh_ref` | none |
| `IDEMPOTENCY_CONFLICT` | `never/fix_input` | none |
| `PURGE_UNCERTAIN` | `after_reconcile/reconcile` | safe session ref only |

ITEM-02 infrastructure errors（`CLOCK_UNSAFE`、`STORAGE_*`、`SECURE_CONTENT_*`、`HOST_*`及它们accepted retry/recovery/context）保持 `RuntimeHostError` 原样安全透出；本 WO不建立第二Host error factory或错误降级。未来facade/runtime统一error surface是后续owner。

优先级 exact：factory/input shape → ref/expected relation → existing command fingerprint/replay → owner-bound command/claim/session read与corruption → not-found/claim conflict → current revision → state transition → Clock validation/continuity → durable command reserve → Host provision/destroy → proposal/Session CAS → durable claim second-phase CAS → result projection。既有same-key completed replay在Clock/Host/current state之前返回；不得因后来Session revision变化破坏原receipt。`get`不读command，专用第 6.3 节优先级，purged/foreign的隐藏先于visible-revision conflict。

Error/log/evidence不得包含owner subject、namespace、idempotency key、AAD、SecureContent key/ref ID、record/codec bytes、title/content、absolute path、raw cause/stack；allowlisted safe Session ref只可出现在本文明确的Session error field。`currentRevision`只随revision conflict且为bounded integer。

### 6.7 Crash、response loss、并发、取消与安全边界

| Fence | loss/crash 后事实 | 显式恢复 |
|---|---|---|
| before command reserve | 无command；Host/Session mutation=0 | 原调用可首次执行并重新采Clock |
| claim reservation response lost | reload raw revision 1/reserved | reservation key/fingerprint same-key replay；不另采Clock |
| command commit response lost | reload exact command stage | same stage key/fingerprint replay；不另采Clock |
| Session committed / claim still reserved | Session revision 1 + raw claim revision 1/reserved | same command用`...:claim:committed` CAS 1→2；get不合成 |
| claim committed response lost | raw claim revision 2/committed或revision 1/reserved | committed则零commit继续；reserved则same second-phase key/fingerprint replay |
| provision dispatch前 | Host call=0 | same command继续 |
| provision call response lost | Host可能已commit | same Host key显式replay；绝不生成JS key/新Host key |
| proposal/store commit response lost | Atomic full ledger/current envelope证明old/new | same Store key replay/verify |
| destroy dispatch前 | destroy call=0 | same command继续 |
| destroy response lost | key outcome unknown，Session仍purging | `PURGE_UNCERTAIN`；caller same command显式Host replay |
| destroy proven、Session commit loss | key永久destroyed，Session可能仍purging | same command只推进proposal/CAS；不重建key |
| completed response lost | command completed + Session fact | replay frozen logical result，flag true |

- queue不代替CAS：同instance按arrival FIFO；cross-instance claim/CAS linearize。绝不last-write-wins、silent rebase或自动创建新idempotency key。
- read在mutation中间只看Atomic current Session；prepared command/provision不会发布partial Session。purged internal record不公开。
- API没有AbortSignal/deadline。caller丢弃Promise不撤销已发mutation；service继续到当前durable fence，但不启动后台retry。shutdown/restart恢复只靠rows。
- service不能inspect Host private ledger/token/key/ciphertext；只能使用Port receipt。Memory fake只证明orchestration parity，不证明Host key或durability。
- owner隔离贯穿claim/command/core/Host。任何跨owner probing得到not-found/safe Host error，timing/counter/evidence不暴露存在性。

## 7. 验收

### 7.1 Fixture `FX-ITEM-04-015` closed schema 与 independent oracle

重写 `packages/sdk/test/fixtures/item-04/session-service-v1.json`。当前 changes-requested bytes从未accepted，所以这不是修改已发布fixture。新文件必须UTF-8/LF/final LF/no BOM；top-level key order exact：

```json
{
  "schemaVersion": 1,
  "fixtureId": "FX-ITEM-04-015",
  "owners": [],
  "clockReadings": [],
  "codecOracles": [],
  "commandOracles": [],
  "schedules": [],
  "negativeCases": []
}
```

- `owners` exact两row、code-unit order；row exact `{ownerId,runtimeIdentity,namespaceDigest}`。
- `clockReadings` exact8row；row exact `{readingId,wallTimeMs,monotonicMs,clockFingerprint}`，含same epoch、wall rollback、monotonic rollback、fingerprint drift。
- `codecOracles` exact 9 row，core/command/claim各exact 3 row；row exact `{oracleId,codecId,codecVersion,value,canonicalUtf8Hex,digest}`。
- `commandOracles` exact8 row，exact `{oracleId,ownerId,idempotencyKey,input,preimageUtf8Hex,commandId,commandFingerprint,hostIdempotencyKey}`。
- `schedules` exact24 row，row exact `{caseId,steps,expected}`；step closed `{actor,operation,input,faultPoint,outcome}`，expected closed `{serviceResult,hostCalls,clockCalls,storeCommits,sessionState,sessionRevision,commandStage,stateDigest}`。
- `negativeCases` exact18 row，closed `{caseId,boundary,invalidKind,value,expectedCode,zeroEffects}`；accessor/symbol/Proxy/nonfinite用`invalidKind`由test本地构造。

每个schedule step的`input`必须是可执行literal closed object，或closed `{commandOracleId:<exact K-ID>}`引用对应command oracle；字符串`"fixture-literal"`、空placeholder或只在test source另写真实input均禁止。test runner逐step设置literal fault、调用candidate service/repository并从真实返回/错误和spy/raw rows收集：

```text
observed = {
  serviceResult, hostCalls, clockCalls, storeCommits,
  sessionState, sessionRevision, commandStage
}
```

其中`storeCommits`来自scripted Store distinct durable revision ledger，不是attempt数组长度；`commandStage`来自raw command row，不通过candidate recovery projection猜。runner必须先断言`observed` deep-equal `schedule.expected`去掉`stateDigest`后的literal object，再校验literal expected的`stateDigest`，最后才把该row标为consumed。helper若只接收caseId、手写expected code/counters或candidate result摘要后自行补值，均不算消费。

24个 schedule case ID exact且顺序如下；不得改名、用placeholder outcome/fault、用一个“shape test”代替执行：

| # | Exact schedule case ID | 必须驱动的候选行为 |
|---:|---|---|
| 1 | `S01-create-ephemeral` | clean create；Clock 1/Host 0；raw claim revision 2/committed；Session active revision 1 |
| 2 | `S02-create-encrypted` | provision exact once；opaque ref only；raw claim committed；Session active revision 1 |
| 3 | `S03-create-same-replay` | same command completed replay；Clock/Host/commit all 0 |
| 4 | `S04-create-changed-conflict` | same raw key/different fingerprint → `IDEMPOTENCY_CONFLICT`；Clock/Host/commit 0 |
| 5 | `S05-create-claim-race` | two keys/two service instances；唯一claim reservation winner；loser currentRevision 0或1；最终raw committed |
| 6 | `S06-archive` | active revision 1 → archived revision 2；operation durable commit delta exact 5 |
| 7 | `S07-restore` | archived revision 2 → active revision 3；operation durable commit delta exact 5 |
| 8 | `S08-same-target-invalid` | visible same target → `INVALID_TRANSITION`；Clock/Host/commit 0 |
| 9 | `S09-begin-purge` | active/archived → purging revision +1；operation durable commit delta exact 5 |
| 10 | `S10-finish-ephemeral` | purging ephemeral → purged revision +1；Host 0；operation durable commit delta exact 5 |
| 11 | `S11-finish-encrypted` | destroy exact once；full receipt durable/Application-only；narrow proof；purged revision +1；operation durable commit delta exact 7 |
| 12 | `S12-provision-throw-before` | dispatch fence durable；Host throw-before；restart inspection resumable；caller explicit same command completes with same Host key |
| 13 | `S13-provision-response-loss` | Host commit then response loss；restart explicit replay same Host key；Clock replay 0 |
| 14 | `S14-destroy-throw-before` | destroy fence then throw-before → durable unknown/`PURGE_UNCERTAIN`；inspection no effect；explicit replay only |
| 15 | `S15-destroy-response-loss` | Host destroy truth exists but response lost；restart still reconciliation-required；explicit same key completes |
| 16 | `S16-claim-reserve-response-loss` | reservation commit response lost；reload/replay same reservation key；唯一raw revision-1 row |
| 17 | `S17-command-reserve-response-loss` | prepared command response lost；restart loads same reading/stage；Clock replay 0 |
| 18 | `S18-session-commit-response-loss` | session.core revision-1 commit response lost；replay same record key/fingerprint；不生成revision 2 |
| 19 | `S19-claim-commit-response-loss` | second-phase claim 1→2 response lost；restart reads raw committed并零claim commit继续completed |
| 20 | `S20-get-exact-ref` | visible exact succeeds；visible stale → conflict/currentRevision；missing/foreign/purged → indistinguishable not-found；从不返latest |
| 21 | `S21-same-instance-fifo` | 用deferred Store/Clock gate证明arrival A完成durable fence后B才进mutation body；可见revision/state按A→B |
| 22 | `S22-cross-instance-cas` | 两service同expected revision；唯一Session CAS winner，loser conflict且不rebase |
| 23 | `S23-clock-unsafe` | wall rollback、monotonic rollback、fingerprint drift各独立；Clock exact once；command/Host/Session commit 0 |
| 24 | `S24-corruption-owner-host-matrix` | owner isolation、codec/envelope/Atomic receipt corruption、wrong destroy kind/id/revision/false/malformed、restart inspection；均按literal expected fail closed |

Fixture `expected.storeCommits` 表示“本 schedule 测量窗口内新增的distinct durable revisions”，不是Port call attempts；fixture setup必须先完成并将Host/Clock/Store attempt与durable counters全部归零。clean baseline固定：ephemeral create `7`、encrypted create `9`、archive/restore/begin/ephemeral finish各`5`、encrypted finish `7`。response-loss schedule通过step trace另断言exact Port attempts和idempotency keys，重放不得增加第二durable revision。`stateDigest` 必须由test-local canonical JSON + Node SHA-256对该row `expected`除`stateDigest`外的literal fields计算，不得取candidate output回填。

Revision 4 对上一fixture中已发现的矛盾作如下强制修正；这些不是示例，Terra必须修改literal row并重算对应`stateDigest`：

| Row | revision-4 exact correction |
|---|---|
| `S05-create-claim-race` | two actor steps；`serviceResult="one-snapshot+one-REVISION_CONFLICT"`、`commandStage="winner:completed,loser:none"`、Clock 1、Host 0、distinct commits 7、active revision 1 |
| `S08-same-target-invalid` | setup停在archived revision 2后归零；失败后`sessionState="archived"`、`sessionRevision=2`、`commandStage="none"`、Clock/Host/distinct commit均0 |
| `S21-same-instance-fifo` | two actor steps；A archive后B begin-purge；`serviceResult="two-receipts"`、`commandStage="first:completed,second:completed"`；最终`sessionState="purging"`、`sessionRevision=3`、`clockCalls=2`、`storeCommits=10`；不得保留`active` |
| `S22-cross-instance-cas` | two actor steps；`serviceResult="one-receipt+one-REVISION_CONFLICT"`；测量窗口内两个prepared command + 两个proposal + 一个Session winner + winner session-committed/completed，故`storeCommits=7`；最终archived revision 2；`commandStage="winner:completed,loser:proposal-recorded"`，loser不得被伪报completed或自动rebase |
| `S23-clock-unsafe` | wall/monotonic/fingerprint三个subcase分别独立setup+归零；每个subcase `clockCalls=1`、Host/command/Session distinct commit 0、active revision 1、`commandStage="none"`；top expected按“每个subcase”计，不得聚合成3或把setup Clock算入 |

其余20 rows也必须由同一个 literal runner逐字段复核，不因未列入上表而沿用旧candidate expected。race/matrix schedule 的`steps`必须为每个actor/branch保留独立closed step和literal outcome；top expected是该row冻结aggregate，不能只记录winner。`S24`只汇总owner/core/command/claim codec/envelope/revision/digest corruption与A/B/A isolation（每个probe setup后归零，corruption probe effect 0）；destroy Host wrong/throw矩阵由CASE-014独立承担，不能为了维持`hostCalls=0`而在S24口头声称已执行Host分支。

18个 negative case ID exact且顺序为：`N01-missing`、`N02-extra`、`N03-symbol`、`N04-inherited`、`N05-accessor`、`N06-class`、`N07-array`、`N08-proxy`、`N09-explicit-undefined`、`N10-empty-id`、`N11-unicode-id`、`N12-invalid-id-prefix`、`N13-wrong-ref-kind`、`N14-negative-zero`、`N15-nonfinite-revision`、`N16-invalid-persistence`、`N17-invalid-target`、`N18-invalid-factory-port`。N01–N17驱动对应public input/ref boundary，expected `SESSION_INVALID`且repository/Clock/Host/commit exact 0；N18必须用missing/accessor/Proxy-shaped Repository/Atomic/Clock/SecureContent variants驱动两factory，expected `RUNTIME_OPTIONS_INVALID`且effect 0。每row必须被候选调用exact一次，并比较actual caught code与before/after repository-get/commit/Clock/provision/destroy counters；不得只检查JSON keys，也不得把手写的`"SESSION_INVALID", true`传给consumption helper伪装observed result。

Negative construction必须由row的`boundary/invalidKind/value`分派，literal value不是注释：N12必须使用fixture `"-bad"`，N16使用`"durable"`，N17使用`"paused"`；其他scalar也逐字使用fixture value。accessor/symbol/Proxy/class/array/inherited/explicit-undefined由`invalidKind`选择固定builder，但builder不能另写与row冲突的替代值。N18每个factory variant单独记录零effect，aggregate consumption仍exact一次。

Independent oracle必须同时满足：

1. test以Node `crypto.createHash("sha256")`和test-local canonical JSON算literal codec/command/AAD/derived-key/digest expected，不导入candidate helper产生expected；transition expected只用literal table或accepted WO001 fixture。8个command oracle除自校验preimage外，必须各自驱动candidate对应owner/idempotency/input，随后从raw Store command/Host spy读取actual commandId、fingerprint和可选Host key逐字段比较；只在CASE-001重算fixture自身hash不算candidate消费。
2. scripted AtomicStore必须捕获candidate传入的production codec。9个codec oracle每个都做双向比对：`candidate codec.encode(literal value)` byte-equal fixture hex/digest；`candidate codec.decode(fixture literal bytes)` deep-equal fresh frozen value；noncanonical bytes/malformed graph/超1MiB fail closed。不得仅让fixture canonicalizer自己重算fixture。
3. Atomic commit receipt mutant每个独立运行；missing/extra/accessor，ref kind/id/revision，previousRevision，revision，inputFingerprint，valueDigest，以及任意present `leaseFence`（含valid `0n`/positive bigint、negative、wrong type、accessor）均必须在下一stage/Host/Session effect前`STORAGE_CORRUPT`。唯一成功control是exact five-key receipt且`leaseFence` absent；错误路径新增durable commit只能是产生被测receipt的当前commit，后续effect/commit exact 0。
4. raw claim oracle必须直接查scripted Atomic rows/canonical bytes/revision，不通过candidate `getCreateClaim`作唯一oracle；必须杀死“Session存在即合成committed”和“second-phase CAS缺失”mutant。
5. CASE-006 direct repository matrix必须枚举第 5.3 节每个allowed edge family；每个edge先有一个仅改allowlisted delta的control成功，然后对所有非allowlisted command字段逐字段single mutation（包括base identity、acceptedClock与每个既有fact）并断言commit 0 + `STORAGE_CORRUPT`。allowlisted new fact还要逐个杀relation mutant：wrong current key、key receipt digest rewrite、destroy receipt kind/id/revision/keyDestroyed/cleanup/idempotency、proposal acceptedClock/owner/namespace/ref/createdAt/updatedAt/state/persistence/key presence/ref、result ref/state/digest、null regression。不能用一个encrypted-create path代表archive/restore/begin/ephemeral finish/encrypted finish或两种destroy recovery edge。
6. CASE-015 corruption matrix必须分别覆盖`session.core`、`session.command`、`session.create-claim`的envelope ref kind/id/revision、ownerDigest、codecVersion、valueDigest、canonical bytes和值内关系；每个mutant独立setup并断言read/service fail closed、Clock/Host/commit 0。owner A create → owner B same-ID not-found/create → owner A exact read构成A/B/A，不允许只测core digest。
7. fake provision只返fixture opaque ref/digest，不产生key并显式断言security claim none。scripted Clock/Host/Store必须能defer精确调用，用于证明FIFO、before/after-response-loss、零自动retry与restart恢复，不用真实timeout猜时序。

Fixture无secret/key/ciphertext/token/owner real identity/path/raw error。任一schedule/negative/codec row未被候选消费、expected与实际语义矛盾，或单点mutant不能使exact case失败，本WO即不可accepted。

### 7.2 Exact write allowlist / denylist

唯一允许修改4个文件：

1. `packages/sdk/src/session/application/session-service.ts`（修订 changes-requested candidate）
2. `packages/sdk/src/session/ports/session-repository.ts`（修订 changes-requested candidate）
3. `packages/sdk/test/fixtures/item-04/session-service-v1.json`（重写 changes-requested oracle）
4. `packages/sdk/test/item-04/session-service.test.ts`（重写为exact 18 cases）

deny：其余 `packages/**`、全部 `crates/**`、`docs/**`、root/package manifest、lockfile、API report、dist/build/coverage/cache/snapshot/artifact/evidence、真实Keychain/provider/network。尤其不得改 accepted read-only `session/ports/session-effects.ts`、`session/domain/session.ts`、ITEM-02 source/test、Tauri/Memory/FaultHost、package exports。需要第5个 writable 文件或Contract/error/state change立即停止设计review；不得扩大scope。

实现前后记录这4 path的scoped status并保留用户既有改动；禁止 reset/clean/checkout/stash。

### 7.3 Exact read-only validation env + argv

所有validation：`cwd=/Users/yijunwang/code/prologue`、network off、expected exit0；child env显式 `CI=1`、`NO_COLOR=1`；exact versions Node `24.14.0`、Vitest `4.1.10`、TypeScript `5.9.3`。禁止 `corepack/pnpm/npm/npx/yarn/bun`、install/update、formatter、coverage、snapshot update、真实Host smoke。

Preflight argv：

```text
["node","--version"] => "v24.14.0"
["node","node_modules/vitest/vitest.mjs","--version"] => "vitest/4.1.10 ..."
["node","node_modules/typescript/bin/tsc","--version"] => "Version 5.9.3"
```

Vitest direct argv（`--no-cache` required）：

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-04/session-service.test.ts"]
timeout=180s
```

TypeScript direct argv：

```text
["node","node_modules/typescript/bin/tsc",
 "--noEmit","--strict","--target","ES2024",
 "--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node",
 "packages/sdk/src/session/application/session-service.ts",
 "packages/sdk/src/session/ports/session-repository.ts",
 "packages/sdk/test/item-04/session-service.test.ts"]
timeout=180s
```

必须经OS-temp zero-drift wrapper按上述顺序spawn；wrapper本身只读，所有child显式env。spawn前后对repo `pnpm-lock.yaml`（若存在）与`node_modules/**`做recursive path/type/size/SHA-256 snapshot；任一新增/删除/改变立即fail并列changed relative paths。argv逐项exact，不得注入config/cache/update/coverage flag；任何cache/coverage/snapshot/artifact repo write都失败。wrapper只能在`mktemp -d`，finally删除。

最后：

```text
["git","diff","--check","--","packages/sdk/src/session/application/session-service.ts","packages/sdk/src/session/ports/session-repository.ts","packages/sdk/test/fixtures/item-04/session-service-v1.json","packages/sdk/test/item-04/session-service.test.ts"]
["git","status","--short","--","packages/sdk/src/session/application/session-service.ts","packages/sdk/src/session/ports/session-repository.ts","packages/sdk/test/fixtures/item-04/session-service-v1.json","packages/sdk/test/item-04/session-service.test.ts"]
```

第二条与pre-run scoped status比对；只允许4 path预期diff。不能用package manager wrapper或实现者自选tsconfig代替direct commands。

### 7.4 Acceptance matrix 与 Definition of Done

Test file必须且只能有exact `18` 个top-level `test(...)`，名称以下列case ID开头；不得用`test.each`、嵌套动态test或一个alias生成不可数的top-level cases。每个case中可用literal loop覆盖其冻结mutant rows：

| Exact top-level case | 必须关闭的 oracle |
|---|---|
| `CASE-001-fixture-closure` | top-level/row exact keys、counts 2/8/9/8/24/18、exact IDs/order、所有row被消费一次、literal stateDigest/command/hash |
| `CASE-002-production-surface` | exact source exports/imports/factory Port capture/owner binding/static deny scan；无deep import、ambient I/O/time/random |
| `CASE-003-codec-bidirectional` | 9 production codec encode/decode双向literal oracle、round-trip、deep-freeze、noncanonical/corrupt/size deny |
| `CASE-004-atomic-receipt-relations` | 第7.1节全receipt字段与lease-presence mutant；本WO lease-less，所以任意present lease均fail closed，只有absent control成功 |
| `CASE-005-durable-create-claim` | reserve revision 1/raw reserved；second key CAS 1→2/raw committed；response loss/restart/zero duplicate commit；two-key race |
| `CASE-006-command-edge-deltas` | every allowed control edge family + 每edge所有non-allowlisted single-field rewrite + allowlisted fact relation mutants；current key/exact pure proposal/changedFieldsDigest重算；Host/proposal/result facts retained |
| `CASE-007-ephemeral-lifecycle-exact-get` | S01/S06–S10/S20；visible exact/stale、purged hidden、snapshot/receipt freeze |
| `CASE-008-encrypted-lifecycle-proof` | S02/S11；provision/destroy exact calls；full receipt only Application；narrow proof +1；JS secret 0 |
| `CASE-009-fifo-and-cross-cas` | S21/S22 deferred deterministic gates；arrival FIFO与cross-instance one winner/no rebase |
| `CASE-010-clock-once-continuity` | S23 + replay；each new command exact once；replay 0；wall/monotonic/fingerprint unsafe |
| `CASE-011-provision-fences-restart` | S12/S13；dispatch-before-call，throw-before/response-loss，same Host key explicit replay，inspect effect 0 |
| `CASE-012-store-response-loss` | S16–S19；claim reserve/command/session/claim-commit before+after facts；no duplicate revision/Clock/Host |
| `CASE-013-destroy-unknown-restart` | S14/S15；durable unknown + PURGE_UNCERTAIN；no auto retry；restart inspect；explicit same-key only |
| `CASE-014-host-receipt-deny-matrix` | wrong kind/id/revision/keyDestroyed/idempotency key/malformed/throw；no Domain proof/Session commit；full receipt fields retained on success |
| `CASE-015-owner-corruption-isolation` | S24 owner A/B/A、missing indistinguishable，core/command/claim各自ref/owner/digest/revision/codec/bytes/value-relation corruption；每mutant effect 0 |
| `CASE-016-idempotency-priority-redaction` | S03/S04/S08；completed replay before Clock/Host/current；ref/expected priority；error exact descriptors/no sensitive context |
| `CASE-017-negative-zero-effects` | 18 negative rows由fixture boundary/invalidKind/value exact构造一次；actual code + before/after repository/Clock/Host/commit counts逐row比较 |
| `CASE-018-factory-and-independent-strength` | invalid factory variants；caller alias mutation/deep-freeze；24 schedule observed tuple确实逐字段匹配fixture expected；command oracle连接candidate outputs；每类指定mutant必须杀死 |

Static deny scan exact：`Date.now|Math.random|randomUUID|crypto.getRandomValues|setTimeout|setInterval|console|invoke\(|keyBytes|plaintext|Record<string, unknown>` 不得出现在production新文件（type boundary的`unknown`允许）。test还必须source-scan exact 18 top-level IDs，断言24 schedule、18 negative、9 codec oracle的consumption counters均为`1`，避免“fixture存在但没有驱动候选”。

DoD：

- `WO-ITEM-02-002-E` 与 `WO-ITEM-04-002-A` accepted，第2节与 post-amendment candidate SHA已由 reviewer回填，本页为`ready/ready`。
- exact APIs、3 codecs/preimages、durable claim 0→1→2、lease-less Atomic receipt、command/current/key exact edge delta、session CAS、exact-ref get、FIFO single writer与Clock sampling全部按revision 5实现。
- exact 18 top-level cases全过；24 schedules、18 negatives、9 codec rows均驱动candidate且能杀死指定mutant；candidate test/helper不生成expected。
- only 4-file allowlist changed；无package/lock/artifact/node_modules drift。
- direct Vitest `--no-cache`、direct ES2024 strict tsc、CI/NO_COLOR zero-drift wrapper、scoped whitespace全exit0。
- 上一candidate只能作为four-file edit starting point，不能出现“accepted/current oracle”声明；reviewer必须独立核raw claim、stale get、edge rewrite与fixture consumption。
- 未解决项必须为 `[]`；若Host provision source仍未accepted，本任务未完成且不得提交产品代码。

## 8. 失败与恢复

- 任一 accepted source 摘要、签名或语义漂移：零写入停止并报告 source owner，不在四文件实现中兼容猜测。
- 开工后每个crash/response-loss fence只按第6.7节command/claim/Session CAS与Host receipt恢复；不得从exception猜commit、换key、silent rebase或后台auto replay。
- key destroy已证明后不可回滚或重建；Session commit尚未证明时保持internal purging并以same command推进，public不伪报purged。
- partial implementation只回退本WO四个allowlist path；不得reset/clean/stash用户改动或修改上游source。

## 9. 开工顺序

1. 核对页首为 `ready/ready`、`WO-ITEM-02-002-E` / `WO-ITEM-04-002-A` 与其他前置均为 `done`、第2节不存在 `PENDING_*`，并逐项验证 accepted source/candidate 摘要；任一漂移零写入停止。
2. 执行者核对所有accepted pins、4-path pre-run status与exact tool versions。
3. 依次修复typed repository/codec → durable claim second-phase CAS → command exact edge delta → exact-ref get/control order → independent fixture/test；不并行修改Host或pure core。首次自测前先删除fixture/test中仅shape/self-proof的oracle路径，不允许为保持15/15 green而保留已拒绝case结构。
4. 用第7节CI/NO_COLOR zero-drift wrapper运行direct Vitest、direct strict tsc和scoped whitespace；reviewer逐case核对后才能标done。

### 9.1 Accepted handoff（2026-08-10）

| Path | Accepted SHA-256 | 结论 |
|---|---|---|
| `packages/sdk/src/session/ports/session-effects.ts` | `ec6afb3dc1ac92a98b8829eb499ffa4268aa617846df0beb8d7de9a9dda88b62` | accepted WO04-002-A source；本 WO read-only |
| `packages/sdk/src/session/application/session-service.ts` | `fcdbdf5c26c98592192da452da1575a786a7bd4232267ed7d467103622957e34` | owner-bound Session application service；canonical error boundary |
| `packages/sdk/src/session/ports/session-repository.ts` | `76f872fbf427732fc73111444a0ab47d48f92e2124771e7fb52435c30a6db85b` | claim 0→1→2、exact command/session CAS、corruption fail-closed |
| `packages/sdk/test/fixtures/item-04/session-service-v1.json` | `76d85caddcdaf31e6b7eb39d78eeabf791a36a2f205a230f4b80ab2faa3bfcb7` | 24 schedules / 18 negatives / 9 codecs / 8 commands literal oracle |
| `packages/sdk/test/item-04/session-service.test.ts` | `640a330f5e4dc782f0da91c297abf618ea90c56ac797f23b39e5364524b3ec8e` | exact 18 cases；30 independent controls / 594 mutants；AST gate |

独立 reviewer 验收：Blocker/P1/P2均为0，`unresolved=[]`；direct Vitest `18/18`、ES2024 strict TypeScript、scoped diff均通过。`pnpm-lock.yaml + node_modules` 前后均为1433 entries，review wrapper digest `e4bbe29f5643adf8f22c50e686a96deb923094f051f8b39ba8c32666428787d5`。已证明 intrinsic fingerprint、durable command identity、S20 fixture literal、S24四类grammar-valid corruption、canonical RuntimeHostError与source-conformance均闭合。
