# WO-ITEM-02-008 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-008` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 1. 功能与目标

Desktop App can create one real Prologue Host from the published Tauri adapter, complete an authenticated and capability-bound handshake, then use atomic storage, journals, leases, schema migration, secure content and Host-derived time without exposing raw commands, paths, keys or plaintext to Runtime JavaScript.

**本次交付：** 交付可由Tauri v2 App显式授权的真实macOS Host：exact Rust workspace/lock、closed protocol、SQLite durable backend、Keychain+AEAD secure-content、15-command generated ACL、typed WebView bridge、Host-derived clock与permanent quarantine；public JS只暴露无参数createTauriHost()，Rust library只暴露prologue_host_tauri::init()。

## 2. 必要背景与系统边界

This is the first production Host implementation and the security root for every later Runtime service. The previous Work Order named broad files and tests but left the Rust workspace, Tauri v2 ACL, handshake replay identity, Keychain ownership, SQLite transaction boundary and real-host cleanup open to executor inference; that ambiguity is unsafe for weaker models and blocks an honest package cut.

**系统位置：** The TypeScript adapter is the sole public-to-internal Host composition edge; the closed typed bridge crosses Tauri IPC; the plugin owns command admission and Host state; prologue-storage owns durable SQLite transactions; macOS Keychain owns non-exportable identity and wrapping keys. Domain services consume PrologueHost ports and never import these implementation modules directly.

**上游已冻结事实**

- WO-ITEM-02-002 owns the canonical Host handshake contract, manifest validation, safe Host errors and retry/recovery policy.
- WO-ITEM-02-003 owns AtomicStorePort CAS semantics and the atomic-cas fixture; this task implements the durable backend without changing the port.
- WO-ITEM-02-004 owns JournalStorePort and LeaseStorePort fencing semantics and race fixture; this task maps them to one SQLite transaction owner.
- WO-ITEM-02-005 owns opaque SecureContentPort contracts, authorization and destroy semantics; JavaScript must never receive readable secret bytes.
- WO-ITEM-02-006 owns declarative schema inspection/migration, stable path idempotency and current-fence recovery.
- CTR-ITEM-02-002/003/004/005/006/007/009 and BEH-ITEM-02-001 through 011 plus 016 freeze the protocol, state, recovery and security behavior consumed here.

**下游消费者**

- WO-ITEM-01-008 packages the exact reviewed production Rust bytes and verifies a six-file public-package-only Tauri thin shell with prologue-host:default ACL.
- WO-ITEM-01-012 uses this task's exact Host evidence in release capability coverage; it cannot infer real Host availability from package shape.
- WO-ITEM-02-011 layers public Clock and secure-content ergonomics over this exact adapter without gaining a second Host state or clock authority.
- WO-ITEM-02-012 binds MemoryHost/Clock parity to this real Host identity so tests cannot overclaim Keychain, durability or sandbox properties.

**不做**

- Do not implement Provider, Tool, filesystem, command execution, network, Agent, UI, product routing or Headless Host.
- Do not add a generic invoke/dispatch API, raw Tauri frames, arbitrary command names, arbitrary paths or readable secret return values.
- Do not change public Host ports, command count, protocol version, error policy, schema state machine or file ownership from inside the implementation.
- Do not treat fixture, Rust compile, MemoryHost, mock or static permission text as real Keychain or production Host evidence.
- Do not persist worktree scratch, use wall-clock time for monotonic decisions, or silently retry a mutation with unknown outcome.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | Rust workspace and protocol crate<br>crates/Cargo.toml and prologue-host-contract | Frozen TypeScript Host contracts and protocol-v1 fixture → Resolver-3 locked workspace plus closed Rust wire types and codec tests | No OS or Tauri effect; protocol crate owns serialization shape only |
| 3 | Plugin state and identity bootstrap<br>tauri-plugin-prologue-host | App identity, database root and macOS Keychain service namespace → One managed Host state with SQLite pool, Keychain identity key and command handlers | Plugin initialization is the sole creator of production Host state; failure installs no partial command surface |
| 4 | Nonce-bound Host handshake<br>adapter.ts plus handshake.rs | Canonical public request and internal per-adapter 32-byte WebCrypto nonce → Validated manifest, identity proof, negotiated digest and clock baseline | Nonce is internal and non-injectable; Keychain signs/binds proof, JavaScript receives only opaque proof refs |
| 5 | Host-derived Clock projection<br>clock.rs plus adapter.ts | Accepted Host wall/monotonic baseline and adapter-local performance.now origin → Monotonic non-regressing ClockReading | No Date.now or performance.timeOrigin; regression/overflow quarantines the adapter |
| 6 | Closed Tauri v2 bridge and ACL<br>bridge.ts, build.rs, permissions/default.toml and plugin lib.rs | One of 15 typed Host method calls → One exact plugin:prologue-host command response or stable error | App must grant prologue-host:default; ACL admission is necessary but never replaces owner, Policy, fence or input checks |
| 7 | SQLite durable transaction owner<br>prologue-storage sqlite/atomic/journal/lease/schema modules | Validated owner-scoped command, expected revision/fence and idempotency identity → Committed atomic/journal/lease/schema receipt | One immediate SQLite transaction owns compare, mutation and receipt facts; unknown outcome is never auto-replayed |
| 8 | Secure-content envelope and authorization<br>prologue-storage secure_content plus plugin secure_content | Owner, AAD, plaintext-at-Host-boundary and idempotency identity → Opaque ref/use token/destroy receipt | AEAD encrypts under per-record DEK wrapped by Keychain key; plaintext and unwrap key never cross into Runtime JavaScript |
| 9 | Quarantine and recovery<br>adapter.ts | Malformed response, bridge failure, clock regression or changed replay request → Stable safe error and quarantined or conflict state | Quarantine blocks all later IPC; recovery requires a newly constructed adapter and a new handshake nonce |

## 4. 技术逻辑

### 模块职责

- **RESP-01** prologue-host-contract owns only the closed Rust wire DTOs, canonical serialization helpers and protocol fixture parity.
- **RESP-02** prologue-storage owns SQLite connection, transaction, schema, atomic, journal, lease and encrypted-record durability but no Tauri command admission.
- **RESP-03** tauri-plugin-prologue-host owns plugin state, Keychain identity, exact command handlers, ACL metadata and stable Host error conversion.
- **RESP-04** bridge.ts owns the exact typed 15-method IPC map and adapter.ts owns handshake-first lifecycle, local Clock projection and quarantine.

### 必须实现的机制

- **MECH-01** Create a resolver-3 Cargo workspace with exactly three members, edition 2024, rust-version 1.96 and a current Cargo.lock used by all Rust validations with --locked.
- **MECH-02** Use Tauri plugin build generation and default.toml to grant exactly the 15 allow-command permissions; require the App capability prologue-host:default separately.
- **MECH-03** Generate one non-injectable 32-byte WebCrypto nonce per adapter, encode it as 43-character base64url, and bind it into Host identity proof and negotiated digest.
- **MECH-04** Make handshake the only pre-ready IPC: same adapter plus byte-equivalent request returns the same receipt; changed request conflicts; new adapter obtains new nonce and runtimeInstanceId.
- **MECH-05** Store Host identity and HMAC/wrapping keys as macOS Keychain entries under owner-scoped service/account names; expose only proof or key references.
- **MECH-06** Run CAS, journal append, lease mutation and schema mutation as compare-plus-write-plus-receipt facts inside one SQLite immediate transaction.
- **MECH-07** Encrypt secure content with AEAD under a random per-record DEK, wrap the DEK with a Keychain-backed key, bind owner/ref/revision as AAD and zeroize transient plaintext/key buffers.
- **MECH-08** Destroy secure content key-first: remove or invalidate the wrapped key before best-effort ciphertext cleanup and make replay return the same destroyed fact.
- **MECH-09** Project Clock only from the accepted Host baseline plus floor(performance.now minus adapter origin), rejecting regression, overflow or non-finite readings.
- **MECH-10** On any malformed native response, transport failure or unsafe Clock, atomically quarantine the adapter and reject every later call before IPC.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| adapter_created | valid handshake begins with fresh internal nonce | handshaking | no business IPC has occurred<br>nonce is exact 32-byte base64url and caller cannot set it |
| handshaking | proof, manifest, negotiated digest and clock baseline validate | ready | receipt binds the exact nonce and request<br>performance.now origin captured after validation |
| ready | same byte-equivalent handshake repeats | ready | same immutable receipt<br>zero additional IPC |
| ready | different handshake request repeats | ready | IDEMPOTENCY_CONFLICT<br>original identity and receipt remain unchanged |
| ready | one typed business command commits | ready | one exact command ID<br>native transaction receipt validates before success |
| created_or_handshaking_or_ready | malformed response, transport failure or unsafe clock | quarantined | stable redacted error<br>all future operations fail before IPC |
| secure_content_live | destroy removes key authority | secure_content_destroyed | keyDestroyed true is authoritative<br>ciphertext cleanup may be retried but content cannot become readable |

### 禁止替代实现

- **NO-01** Do not export or accept generic invoke, dispatch, command, raw frame, arbitrary path or untyped Record payload seams.
- **NO-02** Do not use Date.now, performance.timeOrigin, Math.random, process identity or localeCompare for identity, time, ordering or receipt facts.
- **NO-03** Do not put identity keys, wrapping keys, plaintext, decrypted content or authorization bearer material in JavaScript, SQLite, logs, errors or evidence.
- **NO-04** Do not implement CAS or lease fencing as read-then-write across transactions, last-write-wins, process-local mutex only or wall-clock expiry only.
- **NO-05** Do not treat Tauri ACL as owner authorization, Policy approval, lease fencing or input validation.
- **NO-06** Do not automatically retry mutations after transport loss or synthesize success when the native commit outcome is unknown.
- **NO-07** Do not use Mock, fixture, compile, static shape or candidate-authored tests as proof of real Keychain, SQLite crash safety or Tauri security.
- **NO-08** Do not add a fourth workspace member, extra command, wildcard permission, App-owned handler or a second native persistence owner.

## 5. Contract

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

### CTR-ITEM-02-009

- **Surface：** `ClockPort` / deterministic time
- **输入 / 输出：** public type只由Host contract声明；Host/Runtime注入同步`now()`；internal kernel负责closed reading validation、same-epoch continuity与checked projection；testing subpath只增加closed VirtualClock。Tauri从handshake确认的Host baseline与同adapter monotonic elapsed投影；TTL/lease/timeout/Heartbeat/retry-window只消费monotonic，持久deadline保存wall与原receipt并在restart重新分类
- **稳定错误：** `CLOCK_UNSAFE`、`HOST_CAPABILITY_MISSING`、`HOST_RESPONSE_INVALID`、`RUNTIME_NOT_READY`
- **Mock / 消费方：** deterministic VirtualClock + injected Host clock；Runtime、lease、timeout、Heartbeat与retry consumers
- **版本：** capability `clock.monotonic@1`；reading/wire/fixture schema 1；public type、projection、epoch/restart、testing export或error解释变化均breaking

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-02-001` Happy path | valid App/current-registry plan/exact adapter set、compatible Host、空或可迁 namespace 创建 Runtime | preflight→handshake→identity→truth→schema lease/migration/release→module-order attach→ready；truth 在任何 mutation/attach 前 ready；startup 零 Provider/Tool/network calls；只向 caller 发布 frozen ready Runtime |
| `BEH-ITEM-02-002` Validation / deny | AppIdentity或verified Host identity有missing/extra/ambiguous/coerced/超界字段，caller注入任一owner/instance/proof/nonce override，Web Crypto nonce非法，principal attestation/binding invalid，canonical manifest/negotiated digest不同，Tauri capability未授予`prologue-host:default`，protocol/capability/15-command permission set不足，或wire有missing/extra/duplicate/unknown key/discriminant | App错误为`RUNTIME_OPTIONS_INVALID`；Host handshake按CTR-ITEM-02-002 exact error table分类，identity/attestation binding错误为`RUNTIME_IDENTITY_REJECTED`；ACL deny/transport unavailable不走fallback；均在verified identity与领域service可观察前fail closed且错误不回显输入。ACT-002只产生pure validation/error result；ACT-008真实Tauri adapter在任一nonce/manifest/wire/clock typed envelope错误后永久quarantined，非handshake Port在ready前及quarantine后IPC=0；无raw/generic invoke；failed Runtime/adapter不可复用 |
| `BEH-ITEM-02-003` Isolation / stability | 同 appId+owner 在不同 appVersion、dataCompatibilityVersion、runtimeInstanceId、hostInstanceId 下创建 Runtime；或改变 appId/owner；caller 在返回后修改原 input/返回对象；两个 app/owner 使用相同业务 ID | 同 appId+owner 的 exact namespace digest 恒定；改变 appId 或 owner 必须改变 digest；version/migration/restart 不换 namespace；RuntimeIdentity nested/outer 深不可变且不 alias input；namespace、AAD、cursor、lease、secure ref 均不可交叉读取/消费；跨 owner 与不存在同形 |
| `BEH-ITEM-02-004` Cancel / timeout | startup signal abort/deadline，或 shutdown operation drain deadline | startup 分别稳定 `RUNTIME_CANCELLED`/`RUNTIME_STARTUP_TIMEOUT`，不发布半 Runtime；已提交 Host mutation不伪造回滚，已 attach 反序 best-effort detach。shutdown 先关单一 gate，超时返回 frozen failed receipt + sorted真实 unfinished refs + `SHUTDOWN_TIMEOUT`，不把 running 伪报 completed |
| `BEH-ITEM-02-005` Idempotency | 相同 key+fingerprint 重放 commit/secret write/destroy | 返回原 receipt；同 key 异 fingerprint 为 `IDEMPOTENCY_CONFLICT` |
| `BEH-ITEM-02-006` Crash / recovery | CAS commit、physical journal append、schema migration或secure destroy在call boundary失联/真实Host内部crash | caller不能从exception猜commit；必须按atomic revision+digest、journal exact offset+bytes digest、schema version+verified path、secure key authority+destroy revision检查，只在完整事实可证时判old/new；其他进入`reconciliation_required`或stable corrupt/uncertain error且不自动重放。FaultHost只模拟before/after receipt-loss boundary；真实transaction内部old/new仍由Rust证据证明 |
| `BEH-ITEM-02-007` Key-first purge | key 销毁后、cipher cleanup 前崩溃 | ref 永久不可解密；重启只继续 cleanup，不重建 key；receipt 为 pending/complete |
| `BEH-ITEM-02-008` Concurrency | 两 writer 同 expectedRevision | 仅一个成功；失败方仅得安全 current revision，需新 command/key 显式重试 |
| `BEH-ITEM-02-009` Lease fencing | 新 holder 接管后旧 holder 迟到 | 所有带旧 fence 的 append/commit 被 `LEASE_LOST` 拒绝 |
| `BEH-ITEM-02-010` Corruption/migration | envelope/journal/migration receipt 损坏或 schema 较新 | namespace/object unavailable + safe causeRef；不猜测修复/降级 |
| `BEH-ITEM-02-011` Redaction | Host/Keychain/storage/Tauri transport/adapter/lifecycle cause 含路径、secret、App input、attestation、raw args 或 debug text | public error 只有 code、retry/recovery、relative/safe ref；raw cause 留 Host 受控 evidence；transport reject归一 `HOST_TRANSPORT_UNAVAILABLE`，malformed response=`HOST_RESPONSE_INVALID`，unknown adapter/lifecycle=`RUNTIME_FAILED`/`SHUTDOWN_INCOMPLETE`；shutdown partial facts只含safe refs/adapter IDs/clock |
| `BEH-ITEM-02-016` Clock determinism / restart | Pending/lease/timeout/Heartbeat共用virtual schedule；Tauri handshake后以Host baseline+同adapter lifetime `performance.now()` elapsed投影；wall clock回拨、monotonic regression、non-finite/negative/overflow、navigation/restart产生新fingerprint | 同epoch的deadline verdict完全一致；projection不读`Date.now()`或`performance.timeOrigin`；异常clock fail closed并quarantine；旧lease/grant不续期；所有durable mutation仍由Rust Host clock/fence复验；Runtime/Mock的reading/verdict/error相同且没有domain clock旁路 |

**允许修改**

- `crates/Cargo.lock` (create_or_modify)
- `crates/Cargo.toml` (create_or_modify)
- `crates/prologue-host-contract/Cargo.toml` (create_or_modify)
- `crates/prologue-host-contract/src/lib.rs` (create_or_modify)
- `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json` (create_or_modify)
- `crates/prologue-host-contract/tests/protocol_v1.rs` (create_or_modify)
- `crates/prologue-host-tauri/Cargo.toml` (create_or_modify)
- `crates/prologue-host-tauri/build.rs` (create_or_modify)
- `crates/prologue-host-tauri/permissions/default.toml` (create_or_modify)
- `crates/prologue-host-tauri/src/clock.rs` (create_or_modify)
- `crates/prologue-host-tauri/src/handshake.rs` (create_or_modify)
- `crates/prologue-host-tauri/src/lib.rs` (create_or_modify)
- `crates/prologue-host-tauri/src/secure_content.rs` (create_or_modify)
- `crates/prologue-host-tauri/src/storage.rs` (create_or_modify)
- `crates/prologue-host-tauri/tests/item_02_macos_keychain.rs` (create_or_modify)
- `crates/prologue-host-tauri/tests/plugin_contract.rs` (create_or_modify)
- `crates/prologue-storage/Cargo.toml` (create_or_modify)
- `crates/prologue-storage/src/atomic.rs` (create_or_modify)
- `crates/prologue-storage/src/journal.rs` (create_or_modify)
- `crates/prologue-storage/src/lease.rs` (create_or_modify)
- `crates/prologue-storage/src/lib.rs` (create_or_modify)
- `crates/prologue-storage/src/schema.rs` (create_or_modify)
- `crates/prologue-storage/src/secure_content.rs` (create_or_modify)
- `crates/prologue-storage/src/sqlite.rs` (create_or_modify)
- `crates/prologue-storage/tests/storage_conformance.rs` (create_or_modify)
- `packages/sdk/src/host/tauri/adapter.ts` (create_or_modify)
- `packages/sdk/src/host/tauri/bridge.ts` (create_or_modify)
- `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- No network, file, command, shell, process or sandbox capability; no generic invoke/dispatch public method; no exported transport/decoder/command ID; no JS Date.now/performance.timeOrigin/Math.random; no App-owned handler; no wildcard/core/fs/shell/network Tauri permission
- No compile, Mock, fixture or candidate-owned test may be reported as real Tauri/Keychain/ACL security evidence; no production Keychain service may be used by validation

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Any business Port is called before a successful handshake | RUNTIME_NOT_READY and zero IPC |
| `CASE-02` | The adapter nonce is wrong length, padded, non-base64url or caller supplied | HOST_TRANSPORT_UNAVAILABLE and no ready state |
| `CASE-03` | The same adapter repeats the same handshake request | The exact frozen receipt is returned with no second handshake or clock call |
| `CASE-04` | The same adapter repeats a changed handshake request | IDEMPOTENCY_CONFLICT without identity replacement |
| `CASE-05` | A new adapter uses the same public request | A new nonce and runtimeInstanceId are required |
| `CASE-06` | A typed method maps to another command or a generic dispatch appears | Contract test rejects the candidate |
| `CASE-07` | The App omits prologue-host:default or the plugin permission set drifts | Tauri denies the command or the static contract test fails; no wildcard fallback |
| `CASE-08` | A Host response has an extra, missing or malformed field | HOST_RESPONSE_INVALID, quarantine and no later IPC |
| `CASE-09` | performance.now regresses, is non-finite or projects outside safe integer range | CLOCK_UNSAFE followed by quarantine |
| `CASE-10` | Two writers commit the same expected revision or a stale lease fence mutates | Exactly one transaction wins and the other receives the frozen conflict code |
| `CASE-11` | Transport is lost after a mutation may have committed | No automatic replay; return stable reconciliation-required facts |
| `CASE-12` | Process crashes after wrapped-key deletion but before ciphertext cleanup | The content remains cryptographically destroyed and cleanup is resumable |
| `CASE-13` | Real macOS Keychain smoke fails or panics after creating records | finally removes isolated Keychain/database records and absence is verified before failure returns |

### Definition of Done

- [ ] **DOD-01** The exact three-member locked Rust workspace, protocol crate and 15-command Tauri plugin/permission surface compile and pass all workspace tests.
- [ ] **DOD-02** The TypeScript adapter implements handshake-first replay/new-instance identity, Host-derived Clock and all public Ports through only the exact typed bridge.
- [ ] **DOD-03** SQLite CAS, journal, lease and schema operations are one-transaction, fenced, idempotent and fail closed on unknown outcomes or stale owners.
- [ ] **DOD-04** Keychain identity, encrypted secure content, opaque authorization and key-first crash-safe destruction pass native tests and leave no readable secret in JS, storage or evidence.
- [ ] **DOD-05** All four frozen validations pass, the contract test suite reports 13 assertions and three mutation detections, real macOS smoke proves cleanup, exact output scope is unchanged and unresolved issues are empty.

### 必跑命令

- **VAL-ITEM-02-003** `cargo test --locked --manifest-path crates/Cargo.toml --workspace --all-targets -- --test-threads=1` (cwd `.`, timeout 900s, exit 0)
- **VAL-ITEM-02-008** `corepack pnpm exec vitest run packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts` (cwd `.`, timeout 180s, exit 0)
- **VAL-ITEM-02-029** `env PROLOGUE_RUN_REAL_HOST_SMOKE=1 cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_macos_keychain -- --ignored --exact item_02_macos_keychain_roundtrip --test-threads=1` (cwd `.`, timeout 300s, exit 0)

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
