# WO-ITEM-02-009 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-009` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 1. 功能与目标

SDK consumers and later App adapters receive one deterministic in-memory PrologueHost for contract tests. It behaves like the accepted ITEM-02 ports under a caller-controlled ClockPort, but explicitly identifies itself as memory-only and never turns a JavaScript mock into evidence for Tauri, real authentication, Keychain, AEAD, sandbox, cross-process coordination or crash durability.

**本次交付：** 交付 @prologue/sdk/testing 的 capability-honest deterministic MemoryHost：closed seed/owner/platform/capability/fake-secure/ClockPort options、kind=memory/securityEvidence=none、handshake-first lifecycle、accepted ITEM-02 kernel composition与固定13断言共享Contract suite；candidate regression和design-frozen独立contract test共同证明Mock不冒充Tauri、authentication、Keychain/AEAD、OS sandbox、跨进程或crash durability。

## 2. 必要背景与系统边界

Every later Runtime, Provider and consumer test needs a cheap Host. The Adeptify-derived memory host mixed model fetching, fault hooks, caller manifests, system time/randomness and readable secret behavior, so copying it would create a second architecture and false security claims. This task freezes one narrow replacement before other Items build tests on ambiguous mock behavior.

**系统位置：** @prologue/sdk/testing creates the MemoryHost; the MemoryHost validates a canonical handshake, advertises only configured capabilities and delegates storage behavior to accepted ITEM-02 kernels; the shared suite drives the same public Port semantics; production Apps still use createTauriHost through the real native boundary.

**上游已冻结事实**

- WO-ITEM-02-001 owns owner identity, namespace bytes and isolation; MemoryHost consumes that authority rather than accepting arbitrary owner overrides per call.
- WO-ITEM-02-002 owns handshake DTO validation, manifest command mapping and stable Host errors.
- WO-ITEM-02-003 owns AtomicStore codec, CAS, revision and idempotency fingerprint semantics.
- WO-ITEM-02-004 owns copied journal bytes, physical offsets, lease expiry and monotonically increasing fences.
- WO-ITEM-02-005 owns secure-content transport zeroize, opaque authorization and key-first destroy semantics.
- WO-ITEM-02-006 owns the closed schema catalog, deterministic path, fence and resume contract.
- WO-ITEM-02-007 owns lifecycle and operation-gate composition; MemoryHost is a Host implementation and cannot create a second Runtime lifecycle.

**下游消费者**

- WO-ITEM-02-010 layers deterministic fault injection around this honest baseline; fault behavior may not be mixed into createMemoryHost options.
- WO-ITEM-02-012 supplies the standard VirtualClock and runs MemoryHost/Tauri clock parity; this task only consumes the ClockPort and never advances time itself.
- Later Item contract tests import @prologue/sdk/testing and may rely only on capabilities present in the accepted manifest.
- ITEM-30 maps Adeptify createMemoryClientCoreHost users to this narrow testing factory while dropping the old fake-Tauri and readable-secret behavior.

**不做**

- Do not implement or emulate Tauri IPC, Keychain, AEAD, OS sandbox, process isolation, filesystem, network, model/provider fetch or real crash durability.
- Do not add model responses, fault injection, transport overrides, caller manifest, arbitrary capability strings or default options to createMemoryHost.
- Do not change accepted Host/storage public contracts, kernel algorithms, stable errors, schema catalog or Runtime lifecycle.
- Do not use Date, performance, Math.random, randomUUID, process/environment/path identity, localeCompare or object-enumeration order as truth.
- Do not retain readable secret material or report memory-only tests as real Host/security evidence.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | Closed option validator<br>memory-host.ts | schemaVersion, canonical seed, ownerSubjectId, simulated platform, sorted unique capability subset, secureContentMode and ClockPort → Validated immutable factory configuration | Invalid/extra/missing fields, unknown capabilities and secure-mode mismatch return RUNTIME_OPTIONS_INVALID with zero state |
| 3 | Deterministic test identity<br>memory-host.ts internal factory seam | Validated seed plus canonical handshake request and fixed domain separators → memory-test host/runtime identity, nonce, proof refs and negotiated digest | No system randomness, time, process, path or caller manifest; all refs remain explicitly test-only |
| 4 | Handshake lifecycle gate<br>MemoryHost | Canonical HostHandshakeRequest → Deep-frozen receipt and configured-capability manifest | Before ready all business ports deny; same request replays without clock/state changes and changed replay conflicts |
| 5 | Capability admission<br>MemoryHost port wrappers | Ready state, requested Port and configured capability set → Accepted kernel call or stable unavailable error | Missing capability denies before mutation; no shape-based or command-map-based capability inference |
| 6 | In-memory storage kernels<br>Accepted AtomicStore/JournalStore/LeaseStore seams | Owner-scoped canonical request, revision/offset/fence/idempotency and injected ClockReading → Copied deterministic value/journal/lease receipt | Maps store only canonical copied state and receipt facts; no generic JSON store or last-write-wins |
| 7 | Opaque test secure-content boundary<br>MemoryHost secure seam | Owner, AAD, copied plaintext transport and idempotency identity → memory-test opaque ref/use token/destroy receipt | Transient copy is zeroized; retained state has metadata and digests only, never plaintext/ciphertext/DEK or encryption claim |
| 8 | In-memory schema Host seam<br>MemoryHost schema state plus accepted coordinator | Closed namespace/catalog path, current/target version, lease fence and idempotency key → Verified deterministic migration receipt | No arbitrary callback, filesystem, database or crash-durability claim |
| 9 | Fixed shared ITEM-02 contract suite<br>item-02-contract-suite.ts | createHost, createClock and closed factory options without clock → Deep-frozen receipt containing exactly ASSERT-01 through ASSERT-13 and capability/state digests | Caller cannot skip, reorder or replace cases; suite creates and owns its ClockPort instance |

## 4. 技术逻辑

### 模块职责

- **RESP-01** memory-host.ts owns closed option validation, deterministic test identity, handshake-first capability wrappers and in-memory dependency composition.
- **RESP-02** item-02-contract-suite.ts owns the fixed 13-case cross-Host harness and its bounded receipt, not production state.
- **RESP-03** memory-host.contract.test.ts owns focused regression examples and may not define the authoritative contract.
- **RESP-04** The design-frozen contract test owns independent static and executable checks and is immutable to the executor.

### 必须实现的机制

- **MECH-01** Export exactly MemoryHostCapabilityId, CreateMemoryHostOptions, MemoryHost and createMemoryHost from the testing surface; keep createMemoryHostFactory source-internal.
- **MECH-02** Validate the exact option object, canonical sha256 seed, non-empty owner, three-platform enum, code-unit sorted unique six-capability subset, injected ClockPort and secure-mode/capability equivalence.
- **MECH-03** Derive every test identity, nonce, proof and state digest from the seed, canonical request and fixed domain separators; prefix opaque refs with memory-test:.
- **MECH-04** Use created -> handshaking -> ready; same request returns the exact frozen receipt without another clock/state read and a changed replay returns IDEMPOTENCY_CONFLICT.
- **MECH-05** Build the manifest from configured capabilities only, with the frozen command map; every absent Port denies before mutation.
- **MECH-06** Compose accepted atomic, journal, lease, secure-content and schema seams and store only copied canonical state, revisions, offsets, fences, receipts and digests.
- **MECH-07** Sample injected clock.now exactly once per lease, token or deadline decision and reuse that reading; never advance the clock internally.
- **MECH-08** opaque_test_vault retains owner/AAD/input fingerprint/ref/revision/destroy/token facts only, zeroizes its copied transport buffer in finally and leaves the caller buffer unchanged.
- **MECH-09** runItem02ContractSuite always executes ASSERT-01 through ASSERT-13, creates the ClockPort from the supplied factory and returns a closed deep-frozen receipt.
- **MECH-10** Run VAL-017 and VAL-025 independently for the exact revision, record both receipts and accept only when every assertion and mutation proof passes.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| absent | closed valid options | created | kind is memory<br>securityEvidence is none<br>zero business mutation |
| created | first valid handshake request | handshaking | identity derives only from seed and request<br>manifest contains configured capabilities only |
| handshaking | receipt validates | ready | receipt is deep frozen<br>business ports become capability-gated |
| ready | same byte-equivalent handshake | ready | same receipt object/facts<br>no clock read or state mutation |
| ready | changed handshake request | ready | IDEMPOTENCY_CONFLICT<br>identity and manifest unchanged |
| lease_held | injected monotonic time reaches expiry and another holder acquires | lease_taken_over | new fence is greater<br>old holder renew receives LEASE_LOST |
| secure_content_live | idempotent destroy | secure_content_destroyed | keyDestroyed is true as test fact only<br>later authorize is KEY_NOT_FOUND<br>no readable bytes remain |

### 禁止替代实现

- **NO-01** Do not report kind=tauri, real/production securityEvidence or infer security from command-shaped methods.
- **NO-02** Do not accept a caller manifest, arbitrary capabilities, partial options, defaults or legacy MemoryClientCoreHost hooks.
- **NO-03** Do not use Date, performance, Math.random, randomUUID, process/environment/path facts or localeCompare.
- **NO-04** Do not implement storage as Record<string, unknown>, generic JSON fingerprints, object enumeration or last-write-wins.
- **NO-05** Do not retain plaintext, ciphertext, DEK, readable secret debug state or return secret bytes after write.
- **NO-06** Do not copy or edit predecessor kernel/error/manifest algorithms inside the three output files.
- **NO-07** Do not let the shared suite accept a case list, skipped assertion, precreated ClockPort or custom expected error map.
- **NO-08** Do not add model fetch, Provider, fault injection, filesystem/network or product behavior to MemoryHost.
- **NO-09** Do not edit the contract test suite, design, Work Order or predecessor outputs to make validation pass.

## 5. Contract

### CTR-ITEM-02-001

- **Surface：** `createRuntime` / identity / internal identity seam
- **输入 / 输出：** public input 只含 closed AppIdentity、Host、required current-registry composition plan、exact owner-authored adapters 与 startup deadline/signal；capability arrays/registry无第二输入；按 preflight→handshake→identity→truth→migration lease→ordered attach→ready 生成 frozen Runtime；成功只返回 `state=ready` Runtime + capability truth；public input 无 owner/principal/subject/instance/proof override
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RUNTIME_IDENTITY_REJECTED`、`RUNTIME_CANCELLED`、`RUNTIME_STARTUP_TIMEOUT`、`STORAGE_OPEN_FAILED`、`RUNTIME_FAILED`、`RUNTIME_CAPABILITY_UNAVAILABLE` 及 exact Host/migration code
- **Mock / 消费方：** synthetic verified lifecycle + MemoryHost；App composition、ITEM-27/30
- **版本：** SDK SemVer；input、startup order、attestation/registry authority、namespace bytes 或 identity field semantics 变化均 breaking

### CTR-ITEM-02-002

- **Surface：** `createTauriHost` / `Host.handshake` / closed IPC+ACL bridge
- **输入 / 输出：** factory无参数且public runtime export只有`createTauriHost`；每adapter内部生成32-byte nonce，handshake接收ACT-002-B builder生成的current client range exact `[1.0,1.0]`、app、required/optional requests，按canonical bytes、fixed command map与`prologue-host:default`最小ACL返回Host-attested owner/runtime/host identity+manifest+Host clock baseline；same adapter/input幂等，新adapter nonce/runtime identity不同；ACT-002只验证shape/digest/binding，真实Keychain/HMAC authentication与quarantine归ACT-008；非handshake Port只在ready可调用
- **稳定错误：** `HOST_PROTOCOL_INCOMPATIBLE`、`HOST_MANIFEST_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`RUNTIME_IDENTITY_REJECTED`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`RUNTIME_NOT_READY`、`IDEMPOTENCY_CONFLICT`
- **Mock / 消费方：** independent typed transport+ACL 验收测试、Rust mock IPC与real macOS Keychain smoke；Runtime、MemoryHost、Tauri thin consumer
- **版本：** protocol major；manifest/wire schema 1；nonce/proof/canonical digest、command/permission map、trust boundary或public export变化为contract review

### CTR-ITEM-02-003

- **Surface：** `AtomicStorePort`
- **输入 / 输出：** owner-bound typed key/query、`expectedRevision`、canonical bytes；返回 envelope/page/commit receipt
- **稳定错误：** `NOT_FOUND`、`REVISION_CONFLICT`、`CURSOR_INVALID`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`
- **Mock / 消费方：** CAS memory store；all repositories、ITEM-27
- **版本：** envelope schema 1；capability `storage.atomic@1`

### CTR-ITEM-02-004

- **Surface：** physical `JournalStorePort` / `LeaseStorePort`
- **输入 / 输出：** exact physical offset 或 lease fence；返回 append/lease receipt
- **稳定错误：** `SEQUENCE_CONFLICT`、`LEASE_HELD`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`
- **Mock / 消费方：** deterministic stores；ITEM-04/10/23
- **版本：** capabilities `storage.journal@1`,`storage.lease@1`

### CTR-ITEM-02-005

- **Surface：** `SecureContentHostPort`
- **输入 / 输出：** ingress/write、authorize-use、destroy；永无 plaintext read output
- **稳定错误：** `SECURE_CONTENT_UNAVAILABLE`、`AAD_MISMATCH`、`KEY_NOT_FOUND`、`PURGE_UNCERTAIN`、`IDEMPOTENCY_CONFLICT`
- **Mock / 消费方：** opaque fake vault；Credential/Resource/ITEM-27
- **版本：** capability `secure-content@1`；cipher format 独立版本

### CTR-ITEM-02-006

- **Surface：** `runtime.shutdown`
- **输入 / 输出：** closed deadline `[1,300000]`；单 operation gate先拒新请求、等待drain、reverse detach；返回 schema-1 frozen stopped/failed receipt、sorted unfinished refs/incomplete adapters、Host clock与exact errorCode；同deadline重放同receipt
- **稳定错误：** `SHUTDOWN_TIMEOUT`、`SHUTDOWN_INCOMPLETE`、`RUNTIME_NOT_READY`、`IDEMPOTENCY_CONFLICT`
- **Mock / 消费方：** controllable lifecycle Host；App/process
- **版本：** receipt schema 1；gate/order/partial-fact语义变化 breaking

### CTR-ITEM-02-007

- **Surface：** schema compatibility / migration
- **输入 / 输出：** namespace、current/target integer version、ordered exact step IDs、stable idempotency identity、current lease fence；返回每步 receipt 和 final version；同一path可由Host验证的更高fence接管，旧fence拒绝
- **稳定错误：** `SCHEMA_NEWER_THAN_RUNTIME`、`SCHEMA_PATH_UNAVAILABLE`、`MIGRATION_LEASE_LOST`、`MIGRATION_STEP_FAILED`、`STORAGE_CORRUPT`、`IDEMPOTENCY_CONFLICT`
- **Mock / 消费方：** scripted migration Host；startup/ITEM-30
- **版本：** migration protocol 1；steps/idempotency path immutable；fence是可替换授权epoch

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-02-012` Mock parity | MemoryHost 以closed seed/clock/capability config运行，FaultHost按closed one-shot plan包裹它，或测试尝试把Mock当Tauri/Keychain/AEAD/sandbox/跨进程/crash durability evidence | MemoryHost same seed/options/schedule/commands产生byte-equivalent receipt/state digest且只广告configured capability；FaultHost只显式typed拦截4个mutation的8个before/after point，observation不泄露outcome/receipt，fired后允许inspection且不auto replay；test surface始终`securityEvidence=none`，shared suite与独立negative mutations必须通过，不能替代real Host证据 |

**允许修改**

- `packages/sdk/src/testing/item-02-contract-suite.ts` (create_or_modify)
- `packages/sdk/src/testing/memory-host.ts` (create_or_modify)
- `packages/sdk/test/item-02/memory-host.contract.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- No kind=tauri, real authentication, Keychain, AEAD, OS sandbox, cross-process or crash-durability claim; simulated platform is data only
- No caller-provided manifest, random/Date/performance/process/environment/path identity, locale sorting, generic Record store, last-write-wins or second public error policy
- No model fetch/fault-injection hook, readable secret store, candidate-owned test as sole contract test or modification of accepted predecessor kernels

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Options have an extra key, bad seed, duplicate/unsorted/unknown capability or secure-mode mismatch | RUNTIME_OPTIONS_INVALID and no host state |
| `CASE-02` | A business Port is called before handshake | RUNTIME_NOT_READY with zero mutation |
| `CASE-03` | Same host receives the same handshake twice | Exact deterministic replay without another ClockPort sample |
| `CASE-04` | Same host receives a changed handshake after ready | IDEMPOTENCY_CONFLICT and prior identity remains authoritative |
| `CASE-05` | A Port capability was omitted | Frozen unavailable code before state lookup or mutation |
| `CASE-06` | Two atomic commits use the same expected revision | First wins, second receives REVISION_CONFLICT; replay of first remains byte-equivalent |
| `CASE-07` | Caller mutates the Uint8Array after journal append | Read returns the original copied bytes |
| `CASE-08` | Second lease holder acquires before then at exact injected expiry | LEASE_HELD before expiry; takeover with higher fence at expiry; stale holder loses |
| `CASE-09` | secure-content capability is absent or mode is disabled | SECURE_CONTENT_UNAVAILABLE before reading secret input |
| `CASE-10` | Opaque test vault writes, authorizes, destroys and authorizes again | Opaque refs/tokens, revision advances, destroy succeeds, later authorize is KEY_NOT_FOUND and no plaintext remains |
| `CASE-11` | Schema path is valid, repeated or unavailable | Verified ordered receipt, deterministic idempotent replay or SCHEMA_PATH_UNAVAILABLE without callback execution |
| `CASE-12` | Two factory instances use same or different seed under the same schedule | Same seed produces equivalent safe facts; different seed changes test identity; neither uses system entropy |
| `CASE-13` | Shared suite omits/reorders an assertion or returns a mutable/extra-key receipt | MEMORY_SHARED_SUITE_INVALID |

### Definition of Done

- [ ] **DOD-01** The public testing surface and closed factory options exactly match the frozen contract and no legacy/default/caller-truth input remains.
- [ ] **DOD-02** Handshake, identity, manifest, replay and capability denial are deterministic, honest and mutation-free on failure.
- [ ] **DOD-03** Atomic, journal, lease and schema behavior composes accepted kernels with copied state, exact CAS/offset/fence/path semantics and controlled time.
- [ ] **DOD-04** Opaque fake secure-content preserves use/destroy/idempotency semantics, zeroizes its transport copy and retains no readable secret or encryption claim.
- [ ] **DOD-05** The shared suite returns exactly 13 passed assertions; VAL-017 and VAL-025 pass; all six negative mutations are detected; changed files equal the three-path allowlist and unresolved is empty.

### 必跑命令

- **VAL-ITEM-02-017** `corepack pnpm exec vitest run packages/sdk/test/item-02/memory-host.contract.test.ts` (cwd `.`, timeout 240s, exit 0)

## 8. 失败与恢复

- 开始前：确认前置任务、输入文件和允许修改范围；不满足时停止，不产生产品改动。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 崩溃或外部副作用结果不确定：按本任务的 Behavior/Contract 检查持久状态；无法证明结果时进入 `reconciliation_required`，不得自动重放。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。
## 9. 开工顺序

1. 先确认本页顶部 `设计状态=ready`、`执行状态=ready`；否则零写入并报告 blocker。
2. 确认前置 Work Order 和本任务声明的输入已完成。
3. 只修改“允许修改”清单，按第 3–6 节实现。
4. 运行第 7 节全部命令；失败时按第 8 节处理，不改需求或验收来制造通过。
5. 输出改动摘要、命令结果和未决项；通过代码审查后更新任务状态。
