# WO-ITEM-02-005 SecureContent boundary

> 本文件是该任务的完整技术需求书。执行者只需读取本文件和“前置产物”列出的已验收源码；不得从聊天记录、相邻 Item 或未来 Host 实现补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-005` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 前置状态 | `WO-ITEM-02-002` 已验收；本 WO 可独立执行，不依赖 `WO-ITEM-02-003/004` |

**2026-08-19 leftover：durable consume 领取页是 [`WO-ITEM-02-023`](./WO-ITEM-02-023.md)。** 本页仍无 consume 方法；页首保持 `ready/done`。不得把本页标为本刀 ready。

## 1. 功能与目标

为 Prologue 建立唯一的 JavaScript SecureContent 边界：App 可以把一段 secret 交给已经认证并声明 `secure-content@1` 的 Host，得到 opaque `secure-content` ref；之后只能申请绑定 owner、ref、purpose 和 request digest 的短期单次使用 token，或按 key-first 顺序不可逆销毁该 ref。SDK 永远没有 plaintext read、decrypt、reveal 或 export 能力。

本任务只实现三件事：

1. 对 `write / authorizeUse / destroy` 做 closed input validation、copy、稳定错误和 immutable output projection；
2. 把 caller plaintext 复制到一块独立 transport `Uint8Array`，并在 backend Promise 以成功或任意 rejection settle 后于 `finally` 擦零该 exact copy；public methods没有 `AbortSignal` 或 timeout输入，本任务不声称可以主动取消、强制settle或擦除一个永不settle调用中的buffer；
3. 冻结 Host-only typed backend seam、60 秒 token issuance、write/destroy idempotency、key-first purge 与 fake-vault 能力边界，供真实 Tauri Host 和 MemoryHost 后续分别实现。

用户可观察结果：Runtime JavaScript 只能看到 opaque ref、receipt digest、opaque use-token ref、expiry 和 destroy receipt；任何调用、错误、日志或测试输出都不包含 plaintext、raw AAD、ciphertext、DEK、KEK、private keyed fingerprint 或 Host raw cause。

本任务不证明真实加密或持久性。真实 macOS Keychain、AES-256-GCM、SQLite transaction、native buffer zeroization、token 原子消费和真实 crash recovery由 `WO-ITEM-02-008` 验收；本任务的 fake backend 永远只是 `securityEvidence=none` 的测试机制。

## 2. 必要背景与系统边界

### 2.1 前置产物与唯一 owner

执行前必须确认以下已验收源码存在且 signature 未变化：

```text
packages/sdk/src/kernel/identity.ts
├── deriveOwnerNamespaceDigest   # owner namespace 的唯一算法
packages/sdk/src/host/contract.ts
├── ExactRef / OwnerScope        # 唯一公共类型 owner
├── ClockReading / ClockPort
├── SecretIngress
├── SecureContentDestroyReceipt
└── SecureContentHostPort
packages/sdk/src/host/errors.ts
├── RuntimeHostError
├── RuntimeHostErrorCode
└── createRuntimeHostError       # 唯一 error policy/factory
```

唯一直接前置是已经完成的 `WO-ITEM-02-002`。`WO-ITEM-02-003/004` 分别拥有AtomicStore与Journal/Lease实现，与本任务没有source或运行时前置关系；不得为了机械顺序把它们的未完成状态解释为SecureContent blocker。

本 WO 按 `ITEM-02 contract 1.0.0-rc.15`、`behavior 1.0.0-rc.10` 实现 `CTR-ITEM-02-005`、`BEH-ITEM-02-005/006/007/011/012`。若上述类型、error policy、Contract 或 Behavior 版本不同，保持零产品写入并报告 `contract_review_required`。

唯一 owner 固定如下：

| 事实 / 状态 | 唯一 owner | 本任务可以做什么 |
|---|---|---|
| owner namespace digest | `kernel/identity.ts` | 只调用并把任意失败归一为 invalid Port input；不复制算法 |
| public Port/type | `host/contract.ts` | 只 type-import；不重声明 public shape |
| stable error policy | `host/errors.ts` | 只调用 factory；不建立第二 error class/policy |
| transport plaintext copy | `host/secure-content.ts` | 每次 write 独立创建、只传一次、`finally` 擦零 |
| keyed input fingerprint、secret ref、cipher/key、idempotency ledger、token、destroy/purge durable state | injected `SecureContentBackend` | JS boundary 只传 validated command、验证 closed result；不缓存这些状态 |
| caller plaintext buffer | caller | boundary 不修改，也不声称可以远程擦除 |
| real encryption / Keychain / native durability | `WO-ITEM-02-008` Rust/Tauri Host | 本任务不实现、不模拟、不宣称 |
| deterministic fake secure state | `WO-ITEM-02-009` MemoryHost private backend | 只能保存不可逆 test fingerprint 与 opaque facts，安全等级始终为 none |

### 2.2 下游消费者

- `WO-ITEM-02-006` 只消费已冻结的 key/purge recovery 事实，不读取 secret。
- `WO-ITEM-02-008` 通过同一 backend semantics 实现 Tauri typed commands、Keychain/AEAD、durable idempotency、token state 与 key-first cleanup。
- `WO-ITEM-02-009` 实现 `opaque_test_vault`，复用本任务的 boundary；它不得保存 readable bytes 或广告真实安全能力。
- `WO-ITEM-02-010` 在 `secure.destroy` 的 call boundary 注入 response loss；production boundary 不增加 fault branch。
- ITEM-03 Credential、ITEM-04 ResultResource、ITEM-27 AppData 只保存 opaque ref并申请 purpose-bound use；不得 deep-import backend 或获得 plaintext。

### 2.3 明确非目标

- 不增加 `read`、`decrypt`、`reveal`、`export`、`list`、`inspectSecret`、debug snapshot 或任何返回 plaintext/ciphertext/key 的 API。
- 不在 JavaScript/WebCrypto/Node crypto 中实现 production encryption，不把 hash、XOR、base64、obfuscation 或 deterministic fake 称为加密。
- 不实现 Provider request、Resource decrypt、token consumption、Credential schema、AppData repository、Tauri bridge、Keychain、SQLite 或 product policy。
- 不在 boundary 中建立 Map/ledger/queue、生成 ref/token、计算 private keyed fingerprint、自动 retry、轮询 cleanup 或重建 key。
- 不修改 package entrypoint/API Report；本任务新增的 backend types 是 source-internal seam，不从 `@prologue/sdk` 或任一 public subpath导出。

## 3. 架构位置与调用链

### 3.1 Write 链路

```text
Credential / Resource / AppData application owner
→ SecureContentHostPort.write(closed owner, aad, SecretIngress, idempotencyKey)
→ validate exact descriptors and bounds; derive ownerDigest
→ copy caller plaintext once into independent transport Uint8Array
→ SecureContentBackend.write(validated fields + transport copy)
→ Host atomically computes private keyed fingerprint and applies/replays write
→ validate closed backend result; copy/freeze opaque ref + receipt digest
→ finally transportPlaintext.fill(0) on every settled path
→ caller receives opaque immutable receipt or stable redacted RuntimeHostError
```

### 3.2 Authorize 链路

```text
Host-owned Provider / Resource operation preparation
→ SecureContentHostPort.authorizeUse(owner, exact current ref, purpose, requestDigest)
→ closed validation
→ injected ClockPort.now() exactly once
→ validate same reading; checked wall + monotonic 60_000 ms deadlines
→ SecureContentBackend.authorizeUse(..., issuedAt, both deadlines,
                                    ttlMs=60_000, singleUse=true)
→ backend binds token to owner/ref/purpose/request/clock epoch
→ validate token ref and exact public expiresAtMs
→ opaque immutable token receipt; no plaintext
```

`authorizeUse` 只签发 token。真正的 consumer 必须在 Host 内以 exact purpose + requestDigest 原子 consume；消费成功后 token 永久失效。ACT-005 没有 consume 方法，因此它只能证明 issuance command 和 backend binding，不能把测试 backend 说成已经证明真实单次消费。

### 3.3 Destroy / recovery 链路

```text
application owner
→ destroy(owner, current ref N, expectedRevision=N, idempotencyKey)
→ closed validation; mismatch stops before backend
→ backend serializes owner/ref/idempotency decision
→ irreversibly remove key authority
→ atomically persist tombstone + immutable destroy receipt(ref revision N+1)
→ best-effort ciphertext cleanup (pending → complete internally)
→ boundary validates/copies/freezes receipt
```

若 call 在 receipt 交付前失联，boundary 不从 exception 猜结果，也不自动重放。backend 只能依据 durable idempotency/key-authority fact返回 original receipt、`KEY_NOT_FOUND` 或 `PURGE_UNCERTAIN`；无法证明 key 是否已毁时必须 `PURGE_UNCERTAIN / reconcile_purge`，禁止重建 key或伪造成功。

### 3.4 组件与副作用边界

| # | 组件 | 输入 → 输出 | 副作用 / 线性化边界 |
|---:|---|---|---|
| 1 | boundary factory validator | exact `{backend,clock}` → frozen three-method Port | 纯验证；不调用 clock/backend |
| 2 | write preflight | untrusted command → copied owner/AAD/key + transport bytes | backend call前完成；invalid input零 clock/backend调用 |
| 3 | typed backend | validated command → closed discriminated result | 唯一 secure state owner；真实实现必须 durable transaction |
| 4 | authorize clock gate | one Host-derived reading → checked dual deadline | 每次 authorize exact一次；write/destroy不读 clock |
| 5 | output/error projector | backend result/raw rejection → frozen receipt/safe error | 丢弃 raw input/cause；不缓存 backend facts |
| 6 | write finally guard | transport bytes → all zero | backend resolve/reject后必执行；caller buffer不变 |
| 7 | fixture/test fake | synthetic secret schedule → independent oracle/assertions | test-only；不得成为 real Host security proof |

## 4. 技术逻辑

### 4.1 Exact source API

`packages/sdk/src/host/secure-content.ts` 只能 source-export 以下四个 symbols；它们不进入 package root、`@prologue/sdk/testing` 或 `@prologue/sdk/host/tauri` declarations：

```ts
import type {
  ClockPort,
  ClockReading,
  ExactRef,
  OwnerScope,
  SecureContentDestroyReceipt,
  SecureContentHostPort,
} from "./contract.js";

export type SecureContentBackendErrorCode =
  | "SECURE_CONTENT_UNAVAILABLE"
  | "AAD_MISMATCH"
  | "KEY_NOT_FOUND"
  | "PURGE_UNCERTAIN"
  | "IDEMPOTENCY_CONFLICT"
  | "HOST_TRANSPORT_UNAVAILABLE"
  | "HOST_RESPONSE_INVALID"
  | "CLOCK_UNSAFE";

export type SecureContentBackendResult<T> =
  | Readonly<{ status: "ok"; value: Readonly<T> }>
  | Readonly<{
      status: "error";
      code: SecureContentBackendErrorCode;
      safeRef?: string;
      causeRef?: string;
    }>;

export interface SecureContentBackend {
  write(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    aad: string;
    transportPlaintext: Uint8Array;
    idempotencyKey: string;
  }>): Promise<SecureContentBackendResult<Readonly<{
    ref: ExactRef<"secure-content">;
    digest: `sha256:${string}`;
  }>>>;

  authorizeUse(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    ref: ExactRef<"secure-content">;
    purpose: "provider_auth" | "resource_decrypt";
    requestDigest: `sha256:${string}`;
    issuedAt: ClockReading;
    ttlMs: 60000;
    expiresAtMs: number;
    expiresAtMonotonicMs: number;
    singleUse: true;
  }>): Promise<SecureContentBackendResult<Readonly<{
    useTokenRef: string;
    expiresAtMs: number;
  }>>>;

  destroy(input: Readonly<{
    owner: OwnerScope;
    ownerDigest: `sha256:${string}`;
    ref: ExactRef<"secure-content">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<SecureContentBackendResult<SecureContentDestroyReceipt>>;
}

export function createSecureContentBoundary(input: Readonly<{
  backend: SecureContentBackend;
  clock: ClockPort;
}>): SecureContentHostPort;
```

约束：

- factory outer input是plain closed exact `{backend,clock}`；missing/extra/symbol/inherited/accessor key为 `RUNTIME_OPTIONS_INVALID`，且 factory 不调用依赖。
- backend必须是own enumerable data methods恰好 `write/authorizeUse/destroy` 的对象；test control放在独立 closure，不得通过 extra method进入seam。
- clock必须提供own data `now` function；可以另有 testing control methods，但 boundary只保存绑定后的 `now` 调用，不读取其他字段。
- factory完成descriptor/function验证后，必须各自exact一次capture并bind原始`backend.write/authorizeUse/destroy`与`clock.now`，保留原对象作为`this`；后续command只调用这些captured functions，不重新读取可变source object属性。构造后替换、删除或重定义原对象方法不能改变已返回Port，也不能触发新getter。
- 返回值own enumerable methods恰好 `write/authorizeUse/destroy`，outer object冻结。没有 index signature、generic dispatch、read/export或 debug method。
- `SecureContentBackendResult` 在运行时仍按 closed discriminated union验证；TypeScript type不能替代 hostile Host validation。

### 4.2 Shared closed validation

所有 command/nested object必须是 `Object.prototype` plain object，own enumerable data keys exact。拒绝 array、class、`null`、symbol、inherited/accessor、Proxy trap exception、missing/extra key、coercion、trim后才合法和值为显式 `undefined` 的 optional 字段。getter不得执行；底层异常只能变成 stable error。

| 值 | Exact 规则 |
|---|---|
| owner | exact `{appId,ownerSubjectId}`；复制后调用唯一 `deriveOwnerNamespaceDigest`；任意失败为 `RUNTIME_OPTIONS_INVALID` |
| AAD | well-formed Unicode scalar string；UTF-8 byte length `1..1024`；拒绝 U+0000–U+001F、U+007F–U+009F 和 unpaired surrogate；不 trim、不 normalize |
| plaintext | ordinary fixed `Uint8Array`，byte length `1..65536`；拒绝 Buffer、其他 TypedArray、detached/resizable/SharedArrayBuffer-backed view；validation后同步复制 |
| idempotency key / ref id / token ref | UTF-8 `1..256` bytes；ASCII regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` |
| exact ref | closed `{kind:"secure-content",id,revision}`；revision integer `1..2147483647` |
| expected revision | integer `1..2147483647` 且 exact等于 input `ref.revision`；mismatch为 `RUNTIME_OPTIONS_INVALID`，backend调用数0。boundary不把合法但不存在的高revision预判成absent；backend若对`ref.revision=2147483647`谎报destroy success，因无法形成合法`N+1` receipt而按malformed success返回`HOST_RESPONSE_INVALID` |
| digest / request digest | lowercase exact `^sha256:[a-f0-9]{64}$` |
| purpose | exact `provider_auth | resource_decrypt` |
| ClockReading | closed exact `{wallTimeMs,monotonicMs,clockFingerprint}`；两个时间为 `0..Number.MAX_SAFE_INTEGER` integer；fingerprint为UTF-8 `1..256` bytes safe ASCII `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$` |

`write` 的控制顺序固定：

1. 读取并复制 closed owner/AAD/idempotency metadata；验证 `SecretIngress` outer exact只含 `plaintext`。
2. 在任何 backend调用前创建 `transportPlaintext = new Uint8Array(callerPlaintext)`；之后 caller mutation不能改变 command。
3. 只把 transport copy传给backend一次；outer backend command与 nested owner复制并冻结，但 transport本身保持可擦写。
4. backend result先closed validate，再构造新的 frozen public receipt；不返回 backend object alias。
5. 在最外层 `finally` 对该 exact transport copy执行 `fill(0)`。backend不得 detach/resize这块 seam buffer；native transport产生的额外 copy由native Host自己的guard擦零。
6. success、typed failure、raw throw与任意Promise rejection均走同一finally。测试可以让backend以预先构造的rejection模拟“下层已取消/已超时并settle”，但三个public method都没有`AbortSignal`/timeout字段，boundary不主动取消、不启动timer，也不声称能让pending Promise强制settle。永不settle的backend Promise不会触发JavaScript finally；这属于backend liveness failure，不是zeroize success。
7. `finally`擦零先于public Promise settle。正常擦零后，先前已得到的valid success或typed failure保持原结论；若hostile backend违反closed seam而detach/resize buffer，或`fill(0)`/post-fill all-zero verification抛错，必须捕获并丢弃先前success，以`HOST_RESPONSE_INVALID`失败。raw `TypeError`/message/stack不逃逸；detached view在JS侧已不可读，但boundary仍不得声称backend/native copy已擦除。

caller原buffer从不修改。测试必须同时持有 caller buffer 与 backend收到的 exact transport reference，证明前者逐byte保持、后者在调用settle后逐byte为0。

### 4.3 Canonical AAD 与 private keyed fingerprint

Boundary验证并传递原始 well-formed AAD；不做 Unicode normalization。真实 Host必须按以下 bytes 绑定 content AEAD，key order fixed，实际 JSON单行无空白：

```text
UTF8("prologue-secure-content-aad-v1\0" +
  "{\"ownerDigest\":" + JSON.stringify(ownerDigest) +
   ",\"refKind\":\"secure-content\"" +
   ",\"refId\":" + JSON.stringify(ref.id) +
   ",\"refRevision\":" + ref.revision +
   ",\"aad\":" + JSON.stringify(aad) + "}")
```

write idempotency的 private fingerprint preimage不是 generic JSON，也不进入 JS output。Host按以下 binary framing构造；`u32be` 是4-byte unsigned big-endian length：

```text
UTF8("prologue-secure-content-write-input-v1\0")
|| u32be(len(UTF8(ownerDigest))) || UTF8(ownerDigest)
|| u32be(len(UTF8(aad)))         || UTF8(aad)
|| u32be(len(transportPlaintext))|| transportPlaintext
```

- 真实 Host 使用 Host-held fingerprint key 对该 preimage 做 HMAC-SHA-256；key、preimage、HMAC值不返回 JavaScript，临时 bytes均擦零。
- `opaque_test_vault` 可以用固定 synthetic test key产生 deterministic private HMAC仅用于比较，但必须将它标成 test-only且不保留preimage/plaintext。它不是encryption或production security proof。
- public write `digest` 是 backend receipt digest，只允许 lowercase `sha256:` shape；它绑定 owner/ref/cipher format/AAD digest/ciphertext digest/private idempotency fact，但不是 `SHA256(plaintext)`，不能用来判断两个secret是否相同。
- 同 idempotency key 的 collision domain exact为 `(ownerDigest,"write",idempotencyKey)`；same private fingerprint返回original frozen ref/digest，different fingerprint为 `IDEMPOTENCY_CONFLICT`，不生成第二ref。

destroy idempotency的 private fingerprint使用同一 Host-held key与独立domain，canonical bytes为：

```text
UTF8("prologue-secure-content-destroy-input-v1\0" +
  "{\"ownerDigest\":" + JSON.stringify(ownerDigest) +
   ",\"refKind\":\"secure-content\"" +
   ",\"refId\":" + JSON.stringify(ref.id) +
   ",\"refRevision\":" + ref.revision +
   ",\"expectedRevision\":" + expectedRevision + "}")
```

destroy collision domain exact为 `(ownerDigest,"destroy",idempotencyKey)`；write与destroy的相同文本key不共享receipt。

### 4.4 Typed backend result 与 safe error

Backend不得通过raw exception传递业务分类。成功和已知失败都使用 `SecureContentBackendResult`：

- success own keys exact `status,value`；failure own keys只允许 `status,code` 加可选own data `safeRef/causeRef`，显式undefined非法；
- `safeRef/causeRef` 沿用 `errors.ts` 的safe ASCII规则，绝不包含 AAD、secret、token、path或backend message；
- failure code由唯一 `createRuntimeHostError` 映射，boundary不复制retry/recovery表；
- raw throw/rejection按BEH-ITEM-02-011统一 `HOST_TRANSPORT_UNAVAILABLE`；raw Error/message/stack/cause全部丢弃。`SECURE_CONTENT_UNAVAILABLE`只由fulfilled typed failure表达capability/key-provider/backend service不可用；
- malformed discriminant、extra/missing field、非法safe ref或 malformed success output统一 `HOST_RESPONSE_INVALID`；不返回partial value；
- injected clock throw、malformed reading、fingerprint非法为 `CLOCK_UNSAFE`；checked deadline overflow按CTR-ITEM-02-005固定为 `SECURE_CONTENT_UNAVAILABLE`，backend调用数0。

错误判定优先级必须closed，禁止用“看起来像RuntimeHostError”的raw object绕过typed result：

1. factory/public input invalid最先返回`RUNTIME_OPTIONS_INVALID`，clock/backend调用均为0；
2. authorize的clock failure在backend前分类为`CLOCK_UNSAFE`或deadline-overflow `SECURE_CONTENT_UNAVAILABLE`；
3. backend Promise reject无条件当transport rejection处理，即使rejected value带`code`字段，也映射`HOST_TRANSPORT_UNAVAILABLE`；业务code只有通过fulfilled、closed `status="error"` result才能保留；
4. fulfilled result先验证outer discriminant与failure shape；valid typed failure立即用central factory重建safe error，不读取success shape；
5. `status="ok"`再验证operation-specific value、input binding与expiry；任何错为`HOST_RESPONSE_INVALID`；
6. write无论上述哪一分支都先完成finally zeroize；detach/resize/fill/post-verify failure覆盖先前success或typed failure为`HOST_RESPONSE_INVALID`。

稳定分类：

| Trigger | code | retry / recovery |
|---|---|---|
| factory/public command/AAD/secret/ref/revision/purpose/digest非法 | `RUNTIME_OPTIONS_INVALID` | `never / fix_input` |
| fulfilled typed result确认capability/key provider/backend service不可用，或deadline overflow | `SECURE_CONTENT_UNAVAILABLE` | `after_capability_change / upgrade_host` |
| owner已匹配但Host内AEAD/AAD integrity失败 | `AAD_MISMATCH` | `never / fix_input` |
| absent、cross-owner、destroyed或non-current ref | `KEY_NOT_FOUND` | `never / retry_with_current_state` |
| 无法证明key destruction authority | `PURGE_UNCERTAIN` | `never / reconcile_purge` |
| same operation/key但private fingerprint改变 | `IDEMPOTENCY_CONFLICT` | `never / fix_input` |
| accepted backend transport failure | `HOST_TRANSPORT_UNAVAILABLE` | `after_restart / reopen_runtime` |
| malformed backend result或hostile transport-copy detach/resize/zeroize failure | `HOST_RESPONSE_INVALID` | `after_restart / reopen_runtime` |
| injected Host clock不安全 | `CLOCK_UNSAFE` | `after_restart / reopen_runtime` |

跨owner ref必须在检查AAD/integrity前返回与absent完全同形的 `KEY_NOT_FOUND`，防止泄露ref存在。`AAD_MISMATCH` 只用于owner/ref已匹配但Host内部integrity验证失败。Boundary没有日志调用；测试也不得把raw input/captured transport/backend state写到failure message或snapshot。

### 4.5 Write / authorize / destroy state machine

```text
absent
  --write(valid, first idempotency fingerprint)--> active ref revision 1

active ref N
  --authorizeUse(valid + safe clock)------------> active ref N + new opaque token
  --destroy(expectedRevision=N)-----------------> key_destroyed ref N+1

key_destroyed + cleanup pending
  --Host internal cleanup resume----------------> key_destroyed + cleanup complete
```

#### Write

- Backend serializes by owner+write-idempotency key。首次成功必须同时发布 active ref revision `1` 与 idempotency receipt；boundary拒绝其他write revision。
- same key/same private fingerprint返回 byte-equivalent original receipt；changed AAD或任一 plaintext byte为 `IDEMPOTENCY_CONFLICT`。
- concurrent same-key/same-input calls最多执行一次secret creation并都取得same receipt；same-key/different-input只能一方成为winner，另一方conflict。Boundary不预选winner也不创建queue，linearization归backend。
- response在backend commit后丢失时，boundary不自动retry；上层显式以same key/input重试后只能得到original receipt或stable unavailable error，不能mint第二ref。

#### Authorize use 与唯一 Clock authority

- 每次调用只接受active exact current ref。Boundary validation完成后调用注入的 `clock.now()` exactly once，复制/freeze reading，并用同一reading checked计算：

```text
ttlMs = 60000
expiresAtMs = issuedAt.wallTimeMs + ttlMs
expiresAtMonotonicMs = issuedAt.monotonicMs + ttlMs
```

- 对`createSecureContentBoundary`这条in-process seam，注入的`ClockPort`是本次issuance唯一clock authority：boundary只采样一次，backend不得再采样另一个clock、替换reading或按第二reading重算deadline。Backend必须把传入的exact reading/deadlines与 token绑定 `ownerDigest + exact ref + purpose + requestDigest + clockFingerprint + both deadlines + singleUse=true`。
- `WO-ITEM-02-008` 的真实native command必须保持相同“one issuance command → one authoritative Host reading → one pair of deadlines”语义：要么向boundary注入由同一authenticated Host owner提供的reading，要么在native command内完成整条sample+commit并由adapter只做closed receipt projection；禁止用JS projection算一组deadline、Rust再用独立reading算另一组然后择一。无论哪种实现，caller都不能注入reading，Host仍在token consume时按原clock fingerprint/monotonic deadline复验authority。
- 控制顺序exact为：public input validation → one clock sample → reading validation → checked dual addition → one backend call → fulfilled result discriminant → typed error或success shape → `expiresAtMs` exact equality → frozen output。backend success后不再读clock；wrong expiry为`HOST_RESPONSE_INVALID`且不自动发第二次authorize。
- success value own keys exact `useTokenRef,expiresAtMs`；public expiry必须exact等于boundary计算值。token ref safe、opaque且不编码owner/secret/path。
- authorize没有idempotency key；每次成功可签发不同token，但每个token都只能由对应Host operation原子消费一次。并发authorize不得复用同一个bearer token。
- duplicate、expired、wrong-purpose、wrong-request、wrong-clock-epoch token的真实consume与不存在同形。此consume行为由 [`WO-ITEM-02-023`](./WO-ITEM-02-023.md) 领取；本 WO 不增加方法。clock-epoch 列不在 008 表内，023 只比 monotonic expiry。
- destroy与authorize并发由backend按ref线性化：authorize先线性化可得到token，但destroy后该token消费仍必须因key authority消失而失败；destroy先线性化则authorize=`KEY_NOT_FOUND`。

#### Destroy / key-first purge

- backend先查 `(ownerDigest,"destroy",idempotencyKey)`：same fingerprint即使ref已destroyed也返回original immutable receipt；changed fingerprint=`IDEMPOTENCY_CONFLICT`。
- 新destroy只对active exact ref生效。key authority不可逆删除和durable tombstone/idempotency receipt必须在同一Host mutation owner中成立，然后才返回 ref revision `N+1`、`keyDestroyed=true`。
- ciphertext cleanup只在key loss后执行。首次公开receipt的 `cleanup` 可以是 `pending|complete`；若为pending，Host内部可继续到complete，但same idempotency replay必须保留original receipt的pending值，不用新cleanup state改写历史receipt。
- key destroyed后authorize、different destroy key和cross-owner访问均为 `KEY_NOT_FOUND`；不得依据残留ciphertext恢复/重建key。
- 如果Host能证明key仍active，则此次未应用；若能证明key已毁且receipt durable，same key可返回original receipt；两者都不能证明时只返回 `PURGE_UNCERTAIN`，不自动destroy/replay/compensate。

### 4.6 Opaque fake vault 的硬边界

`secure-content.contract.test.ts` 可以在test closure内实现 typed fake backend；production `secure-content.ts` 不实现fake state。后续 MemoryHost backend也必须遵守：

允许持久化到fake private state的字段闭集：

```text
ownerDigest
private AAD/input fingerprint
opaque test ref + revision
opaque write receipt digest
write/destroy idempotency key + private fingerprint + original receipt
token ref + exact ref + purpose + requestDigest + clock fingerprint/deadlines + consumed boolean
destroyed/keyDestroyed/cleanup facts
```

禁止持久化：caller或transport plaintext、raw AAD、base64 secret、ciphertext、nonce、DEK、KEK、可逆材料、public plaintext digest、raw Error/path或generic command object。Fake backend处理write时必须在return/throw前完成private fingerprint计算，随后只保留闭集facts；boundary finally再擦零transport copy。

Fake backend不得实现AES/WebCrypto、不得把hash包装成ciphertext、不得提供read/debug bytes，也不得设置或暗示 `kind=tauri`、Keychain、AEAD、OS sandbox、cross-process或crash durability。MemoryHost surface仍必须显式 `kind="memory"`、`securityEvidence="none"`。

### 4.7 Concurrency、crash 与 response-loss

Boundary每个call独立，不持有跨call state或全局mutex。Backend必须以单一mutation owner串行化同owner的write/destroy ledger与ref state；真实Host在一个durable transaction内完成compare、key-authority change与receipt。

| Window | 可证明事实 | Boundary / caller行为 |
|---|---|---|
| write backend调用前失败 | 无ref/idempotency state | transport若已创建则擦零；stable error；不自动retry |
| write commit后receipt丢失 | outcome未知但same-key ledger可对账 | boundary不猜；显式same key/input只允许original receipt或stable failure |
| destroy backend调用前失败 | key仍active | 无success；不得把exception直接解释为old，需current Host fact |
| key未删除且durable检查可证 | old | 上层可按恢复策略发新attempt；boundary自己不retry |
| key删除+tombstone/receipt durable | new | same idempotency返回original receipt；authorize=`KEY_NOT_FOUND` |
| key已删、ciphertext cleanup前crash | new + cleanup pending | 永久不可读；restart只forward cleanup，不重建key |
| key authority无法证明 | reconciliation | `PURGE_UNCERTAIN`；禁止自动重放、rollback或fabricated receipt |
| backend success value malformed | commit可能已发生 | `HOST_RESPONSE_INVALID`；不得用malformed fields合成receipt或自动调用第二次 |

Tests可以让fake backend在commit后故意reject来模拟response loss，但只能证明boundary不auto-retry和idempotency replay行为，不能称为process crash、SQLite durability或Keychain evidence。

## 5. Contract

### CTR-ITEM-02-005

- **Surface：** 既有 `SecureContentHostPort`；本任务只增加source-internal `SecureContentBackendErrorCode`、`SecureContentBackendResult`、`SecureContentBackend` 与 `createSecureContentBoundary`，不增加public export。
- **输入 / 输出：** `write`接收owner/AAD/1..65536-byte `SecretIngress`/idempotency key并只返回active revision-1 opaque ref+receipt digest；`authorizeUse`接收active exact ref/purpose/request digest并以一次Host Clock reading签发60秒、single-use、purpose/request-bound opaque token；`destroy`要求expected revision exact match并返回revision+1、`keyDestroyed=true`、immutable cleanup receipt。所有结果copied/frozen，永无plaintext read output。
- **稳定错误：** domain为 `SECURE_CONTENT_UNAVAILABLE`、`AAD_MISMATCH`、`KEY_NOT_FOUND`、`PURGE_UNCERTAIN`、`IDEMPOTENCY_CONFLICT`；invalid caller input为 `RUNTIME_OPTIONS_INVALID`；共享Host/clock boundary可返回 `HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`CLOCK_UNSAFE`，全部复用既有exact policy且无raw cause。
- **Mock / 消费方：** typed opaque fake vault，始终security none；Credential、Resource、ITEM-27及真实Tauri Host。Mock只证明boundary/state parity，不能证明Keychain、AEAD、native zeroization、token原子消费或crash durability。
- **版本：** capability `secure-content@1`；source seam schema `1`；cipher format独立版本。Port method/field、AAD/fingerprint bytes、TTL/single-use binding、idempotency scope、key-first order、error或security claim变化必须contract review。

## 6. 行为与边界

| Behavior | 本任务必须证明 | 本任务不能声称 |
|---|---|---|
| `BEH-ITEM-02-005` Idempotency | write/destroy same operation+owner+key+private fingerprint返回original receipt；changed fingerprint conflict；并发只有一个mutation owner | JS boundary不生成private fingerprint/ref或取代Host ledger |
| `BEH-ITEM-02-006` Crash / recovery | before/after response-loss不自动retry；只有durable private fact可把result分类为old/new；malformed success不能合成receipt | fake rejection不证明真实process crash或SQLite/Keychain transaction |
| `BEH-ITEM-02-007` Key-first purge | key authority先于cleanup消失；pending仍不可用；replay不改写历史cleanup；uncertain=`PURGE_UNCERTAIN` | boundary/fake不证明真实key已从Keychain或native memory删除 |
| `BEH-ITEM-02-011` Redaction | input/output/error/backend result验证不泄露secret、raw AAD、token detail、path或raw cause；transport copy每个settled path擦零 | 不声称可以擦除caller buffer或backend私自创建的额外copy |
| `BEH-ITEM-02-012` Mock parity | fake只保存closed opaque facts、没有read/export、security strength none；同schedule产生deterministic receipt | fake不得升级为Tauri、authentication、AEAD、sandbox、cross-process或durable security proof |

补充不变量：

- owner isolation在backend检查AAD/integrity前完成；跨owner与absent同形。
- output outer/ref对象全部新建并冻结；caller/backend后续mutation不能改变已返回结果。
- token expiry同时绑定wall/monotonic与clock fingerprint；public只返回wall expiry，Host消费时仍复验monotonic/epoch和key authority。
- boundary不使用 `Date.now()`、`new Date()`、`performance`、timer、random、environment、path、locale sort或generic serializer。
- public/source API中只有三个SecureContent动作；任何read/export/decrypt/debug symbol都使验收失败。

## 7. 验收

### 7.1 唯一允许修改

- `packages/sdk/src/host/secure-content.ts`
- `packages/sdk/test/fixtures/item-02/secure-content-v1.json`
- `packages/sdk/test/item-02/secure-content.contract.test.ts`

不得修改或新增其他文件。尤其禁止修改 `host/contract.ts`、`host/errors.ts`、`kernel/identity.ts`、`kernel/sha256.ts`、package entrypoint、package.json、lockfile、其他测试、任何 docs、Rust/Tauri、storage implementation或其他 Item。不得新增第四个文件。

### 7.2 Fixture / oracle

`secure-content-v1.json` 必须手写，顶层own keys exact且顺序固定：

```text
schemaVersion, fixtureId, owners, clockReadings, schedule, negativeCases
```

- `schemaVersion=1`；`fixtureId="FX-ITEM-02-004"`。
- `owners` exact `{ownerA,ownerB}`；每个owner exact `{appId,ownerSubjectId}`，固定为 `test.prologue/owner-a` 与 `test.prologue/owner-b`。
- `clockReadings` 按 `readingId` code-unit严格递增；每row key order exact `{readingId,sourceKind,wallTimeMs,monotonicMs,clockFingerprint}`，且是closed union：`sourceKind="return"` 时后三项必须分别为safe integer、safe integer、safe fingerprint；`sourceKind="throw"` 时后三项必须全为`null`，test clock抛固定synthetic Error；`sourceKind="nan-wall"` 时`wallTimeMs=null`、其余两项合法，test clock据此返回`wallTimeMs=NaN`。至少包含normal `100000/50000/clock-secure-01`、wall checked-add overflow、monotonic checked-add overflow、throw和nan-wall；JSON本身不写NaN/Infinity，也不使用generic marker/eval。
- `schedule` 按 `caseId` code-unit严格递增；每row own keys exact `{caseId,operation,actor,input,backendMode,expected}`。`operation` closed `write|authorize|destroy|cleanup|consume-probe|inspect-test-state`；`actor` closed `ownerA|ownerB|none`；`backendMode` closed `normal|raw-reject|typed-error|malformed-success|commit-then-reject|purge-uncertain`。`consume-probe`只调用test closure，不是`SecureContentBackend`或public Port方法，不能算真实Host token-consumption evidence。
- operation-specific `input` 是closed union：write exact `{aad,plaintextBase64,idempotencyKey}`；authorize exact `{refAlias,purpose,requestDigest,readingId}`；destroy exact `{refAlias,expectedRevision,idempotencyKey}`；cleanup exact `{refAlias}`；consume probe exact `{tokenAlias,purpose,requestDigest,readingId}`；inspect exact `{assertionId}`。
- `expected` 是closed union：success exact `{status:"ok",refAlias,revision,digest?,tokenAlias?,expiresAtMs?,cleanup?}`；failure exact `{status:"error",code}`；state assertion exact `{status:"state",recordCount,tokenCount,plaintextRetained,rawAadRetained,securityEvidence}`。optional key缺省，禁止null/undefined占位。
- plaintext只用synthetic base64 transport值，测试decode后立即放入caller `Uint8Array`；fixture/test failure output不得打印decoded bytes。private fingerprint oracle必须用test-only Node `createHmac("sha256", fixedSyntheticKey)`对第4.3节exact bytes独立计算，不能调用candidate helper。
- `negativeCases` 按 `caseId` code-unit严格递增；每row exact `{caseId,mutation,expectedCode}`，mutation为test source内closed enum，不得使用JSON path/eval/generic patch。

Fixture schedule至少覆盖以下固定事实：first write、same replay、changed AAD、changed plaintext、concurrent same/different fingerprint、owner-crossing authorize、normal authorize、two-token uniqueness、destroy mismatch、key-first pending、same destroy replay、cleanup后的历史receipt、post-destroy authorize、commit-then-response-loss replay、purge uncertain、raw reject、malformed success与final fake-state no-retention。

### 7.3 Focused 验收案例

`secure-content.contract.test.ts` 必须逐case独立assert，不得只断言“没有throw”，也不得从candidate output回填expected：

| Case | Trigger | Exact expected result |
|---|---|---|
| `CASE-01` | factory/backend/clock或public command含missing/extra/symbol/inherited/accessor/class/coerced value | `RUNTIME_OPTIONS_INVALID`；getter/clock/backend调用数0；无partial Port/state |
| `CASE-02` | valid write success | backend收到与caller不alias的exact bytes；output只有frozen ref revision1/digest；settle后transport全0而caller bytes不变 |
| `CASE-03` | backend typed error、raw reject、模拟cancel/timeout rejection | 每条正常settled path transport全0；typed code用central policy；raw=`HOST_TRANSPORT_UNAVAILABLE`；无message/stack/cause/secret leak |
| `CASE-04` | same write key/owner/AAD/plaintext sequential或concurrent replay | backend只创建一次ref；所有success byte-equivalent；revision保持1 |
| `CASE-05` | same write key改变AAD或任一plaintext byte | `IDEMPOTENCY_CONFLICT/never/fix_input`；无第二ref/record；两块transport均擦零 |
| `CASE-06` | independent Node HMAC oracle跑第4.3节length-framed bytes | owner/AAD/plaintext任一变化改变private fingerprint；无normalization/generic JSON/plaintext digest output |
| `CASE-07` | ownerB用ownerA exact-looking ref authorize/destroy | `KEY_NOT_FOUND`且与absent错误byte-equivalent；不先暴露AAD mismatch/ref存在 |
| `CASE-08` | authorize使用normal ClockReading | clock exact一次；backend收到same frozen reading、两个+60000 deadlines、`singleUse=true`；返回frozen token且expiry exact |
| `CASE-09` | 连续/并发authorize同ref/purpose/request | 每次可得不同opaque token；fake private facts均single-use且绑定exact fields；public/API无consume/read方法，本case不扩大真实consume claim |
| `CASE-10` | clock sourceKind为throw/nan-wall，或safe reading任一deadline checked-add overflow | malformed/throw=`CLOCK_UNSAFE`；overflow=`SECURE_CONTENT_UNAVAILABLE`；均backend调用0、token state不变；本case不凭空声称stateless boundary能检测跨调用clock drift |
| `CASE-11` | backend token含extra/unsafe token/wrong expiry、destroy对max revision谎报success、other malformed success，或write backend detach/resize transport使finally无法完成fill/post-verify | `HOST_RESPONSE_INVALID`；raw TypeError不逃逸；无partial receipt/token或擦除完成声明；boundary不发第二次backend call |
| `CASE-12` | destroy expectedRevision不等于ref revision | `RUNTIME_OPTIONS_INVALID`且backend mutation0 |
| `CASE-13` | valid destroy of active ref | output exact same kind/id、revision N+1、`keyDestroyed=true`、input idempotency key、pending或complete；result/ref frozen |
| `CASE-14` | same destroy replay；fake cleanup从pending推进complete后再次replay | same original receipt，包含original pending；key不重建；different destroy fingerprint conflict或destroyed ref `KEY_NOT_FOUND` |
| `CASE-15` | authorize或test consume probe在线性化destroy之后 | `KEY_NOT_FOUND`；之前签发但未消费token也不能越过已消失key authority |
| `CASE-16` | destroy commit后response被丢弃，再显式same-key replay | boundary不auto-retry；backend mutation count1；explicit replay返回original receipt |
| `CASE-17` | backend不能证明key deletion | `PURGE_UNCERTAIN/never/reconcile_purge`；调用数1；无retry、key recreation、cleanup success或synthetic receipt |
| `CASE-18` | Port构造后替换/删除backend或clock方法，caller/backend mutate command/source/result；serialize errors/output/test state | 已构造Port仍调用factory时captured且保留原`this`的四个functions，后续结果不变；无plaintext/raw AAD/ciphertext/key/private fingerprint/path/raw cause；fake state retained flags均false |
| `CASE-19` | static source/export check | source只四个internal exports/三Port methods；无crypto/WebCrypto/AES/base64 storage/Map/Date/random/read/decrypt/export/debug或第二error policy |
| `CASE-20` | actual diff检查 | 只有三条allowlist path；无dependency、entrypoint、generated file或额外目录 |

### 7.4 Definition of Done

- [ ] exact internal backend API与三文件allowlist实现；没有第四个文件、public export或前置owner修改。
- [ ] closed factory/command/result validation、owner isolation、AAD/secret bounds、copy/freeze/no-alias和central safe errors全部通过。
- [ ] write每个settled path擦零transport且caller bytes不变；same/different idempotency和并发只产生一个正确mutation owner。
- [ ] authorize只用一次Clock reading、双deadline exact +60000、opaque unique single-use binding；没有plaintext或consume/read API，测试不扩大真实security claim。
- [ ] destroy exact revision+1、key-first、immutable replay、pending cleanup、post-destroy deny、response-loss和`PURGE_UNCERTAIN`全部通过且无自动retry/key recreation。
- [ ] fixture closed schema、20个focused cases和scoped strict TypeScript check通过；fake只保留closed opaque facts且security classification为none。

### 7.5 必跑命令

Focused Vitest：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/secure-content.contract.test.ts"]
timeout: 180s
expected exit: 0
```

Scoped strict TypeScript（flags与`tsconfig.base.json`一致，不依赖尚未创建的package tsconfig）：

```text
cwd: /Users/yijunwang/code/prologue
argv: ["corepack","pnpm","exec","tsc","--noEmit","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest","packages/sdk/src/host/secure-content.ts","packages/sdk/test/item-02/secure-content.contract.test.ts"]
timeout: 120s
expected exit: 0
```

两条命令都必须通过。Vitest内还必须静态核对source/export和Git diff allowlist；不得通过删除case、修改central Contract/error或忽略type error制造通过。

## 8. 失败与恢复

- 页首已为 `ready/ready` 且唯一前置 `WO-ITEM-02-002` 已验收；若实际source不再满足该前置，零产品写入并报告blocker。`WO-ITEM-02-003/004` 的状态不阻塞本任务。
- 任一前置type/error factory/owner digest signature与第2/4节不同：停止并报告 `contract_review_required`；不得在本文件owner内复制替代品。
- 若实现需要public backend/export、plaintext read、consume方法、第四个文件、第二Clock/error owner、JS encryption或可读fake state：说明现有方案被越界，停止而不是扩大allowlist。
- input validation或backend调用前失败：无backend state；若transport已创建仍必须擦零；caller bytes不回滚也不修改。
- write response未知：boundary不自动retry；上层只可按same idempotency ledger/current Host fact显式恢复，不能因exception生成第二ref。
- destroy response未知：只接受可证明active old、durable destroyed new或`PURGE_UNCERTAIN`；key destruction不可rollback，不能重建key或把ciphertext存在当active。
- malformed backend success可能对应已提交Host mutation；返回`HOST_RESPONSE_INVALID`并停止，不自动发第二个command，也不从malformed字段拼receipt。
- 测试失败只修三条allowlist中的实现、fixture或test construction；不得放宽Contract、删case、改central error policy或把fake结果说成real Host proof。

## 9. 开工顺序

1. 确认页首同时为 `设计状态=ready`、`执行状态=ready`，并确认唯一前置`WO-ITEM-02-002`仍为done。
2. 核对第2.1节四个前置source symbols、Contract/Behavior version与exact signatures；不一致立即停止。
3. 先实现第4.1/4.2节factory、closed readers、copy/finally-zeroize和safe result/error projector；先跑validation/zeroize cases。
4. 再实现authorize one-clock/deadline和destroy output/state boundary；production source仍不加入ledger/fake/crypto。
5. 在test文件内按第4.6节实现typed opaque fake backend；按第7.2节手写fixture和独立Node HMAC oracle。
6. 完成第7.3节20个focused cases，运行第7.5节两条命令，并确认实际diff只有三条allowlist path。
7. 交付只报告改动文件、命令结果和未解决Contract冲突；不生成额外结果目录或清单。
