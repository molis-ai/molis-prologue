# WO-ITEM-02-010 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-010` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 1. 功能与目标

SDK tests need a deterministic way to reproduce the only crash window that cannot be inferred from a returned error: a Host mutation may already be durable while its success receipt is lost. FaultHost makes that boundary explicit without pretending that a JavaScript mock proves real disk, Keychain or process-crash durability.

**本次交付：** 在不修改任何 production Host 或 storage 分支的前提下，实现一个 test-only、typed、one-shot FaultHost：它只能在 atomic commit、journal append、schema apply、secure destroy 的八个冻结调用边界丢失回执，并用 12 行冻结 crash matrix + 独立 contract test 证明 before/after 边界、occurrence、delegate error、pass-through、durable inspection、禁止自动重放和 MemoryHost/Host parity。

**当前设计与执行 blocker：**

| Blocker | 解锁条件 | 当前事实 |
|---|---|---|
| `BLOCK-ITEM-02-010-01` | `WO-ITEM-02-009-A` 完成 accepted local checkpoint | implementation 与 review 已完成；WO-010 下次设计纠偏必须从 Git 重新确认checkpoint commit并关闭本行，不能只依赖当前工作树状态；即使本行关闭，02～04仍阻止ready |
| `BLOCK-ITEM-02-010-02` | ITEM-02 testing owner 冻结真实 `ORACLE-02` / `VAL-ITEM-02-026` 的独立 test owner、path、direct argv、12 assertions 与 7 mutants | 当前只有叙述和编号，VAL table 没有可运行的 `VAL-026`；writer 会被迫自建 oracle 或让 candidate 自证 |
| `BLOCK-ITEM-02-010-03` | Fault schedule owner 统一 `first-fire` 与 `reached` 的计数/匹配语义 | current Contract 写每次到达 boundary 都推进 reached，本页另写只在成功匹配时推进；同一 schedule 会产生不同触发点 |
| `BLOCK-ITEM-02-010-04` | 本页补齐 current pass-through 与迁移分类 | pass-through 必须明确包含 `authorizedRoot`、`policyReceipt`、`journalStore.inspectAppend`、`secureContent.provisionKeyScope`；并冻结 Adeptify 分类/vendor-in 结论 |

以上四项由下一次 ITEM-02 design correction 串行关闭；在此之前本页为 `incomplete / blocked`，不计 ready buffer，也不得创建 FaultHost source/test。

## 2. 必要背景与系统边界

AtomicStore, JournalStore, migration, secure-content and MemoryHost contracts are already frozen. If later Runtime and reconciliation tests invent their own failure hooks, they will disagree about whether the delegate ran, when occurrence advances and whether an uncertain operation may be replayed. This task establishes one closed fault harness before those consumers depend on accidental test behavior.

**系统位置：** A test passes an accepted public `PrologueHost` delegate to createFaultHost. The implementation uses WO-009-A's source-internal helper to runtime-narrow the own symbol companion before it creates state; caller/public DTO never names the internal type. The wrapper invokes ordinary `PrologueHost` Ports, loses one receipt at a frozen boundary, then source-internal test code consumes the forwarded same companion to choose old, new or `reconciliation_required`. FaultHost never owns a durable ledger, production state or recovery policy.

**上游已冻结事实**

- WO-ITEM-02-004 owns physical journal offsets, copied bytes, dual-clock lease and monotonically increasing fence behavior; FaultHost may only wrap its typed calls.
- WO-ITEM-02-006 owns the closed migration catalog, Host-owned apply/resume and verified ordered receipt; FaultHost cannot create callback migration or a second recovery algorithm.
- WO-ITEM-02-009 owns the deterministic capability-honest MemoryHost and shared ITEM-02 contract suite; FaultHost is a one-shot wrapper around that normal baseline, not another Host implementation.
- WO-ITEM-02-009-A owns the source-internal `MutationRecoveryInspectionPort` / `RecoveryCapableHost`, exact Atomic/Journal/Schema/Secure unions and the only same-ledger inspection implementation. This WO may consume and forward it only after acceptance.
- CTR-ITEM-02-003 through 007 and BEH-ITEM-02-004 through 012 already define CAS, journal, lease, secure-content, migration, lifecycle, crash and mock parity semantics.

**下游消费者**

- Later Runtime effect/reconciliation tests use the frozen point IDs and verdict vocabulary rather than inspecting exception text or hidden mock state.
- ITEM-10 uses the same rule that unknown post-execution outcome enters reconciliation_required and is never automatically replayed.
- Real Tauri Host crash evidence may reuse the fixture semantics, but must supply native durable facts and cannot cite FaultHost success as production durability evidence.
- Clean consumer and SDK testing imports consume only the exact test-only exports; no production facade or App adapter receives fault controls.

**不做**

- Do not edit RuntimeHost, storage kernels, Tauri/Rust, MemoryHost, package exports, Item design, Work Orders, Contexts or the contract test suite during execution.
- Do not add Proxy, Reflect, generic method interception, arbitrary point strings, reset/rearm, mutable schedules, automatic retry/replay or exception-based outcome inference.
- Do not simulate process death, filesystem torn writes, SQLite WAL, Keychain, AEAD or OS crash durability and do not emit a real-security evidence claim.
- Do not intercept read methods, handshake, clock, lease, secure write/authorizeUse, the recovery companion, or any mutation outside the exact four typed methods.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | Closed FaultPlan validator<br>fault-host.ts | Exact CreateFaultHostOptions with schemaVersion 1, delegate and exact plan → Frozen point/occurrence configuration | Extra/missing key, unknown point, invalid faultId or occurrence outside 1..32 yields RUNTIME_OPTIONS_INVALID with zero delegate call |
| 3 | Typed RuntimeHost wrapper<br>FaultHost factory | Validated public `PrologueHost` delegate + source-internal symbol narrow + plan → Frozen public `PrologueHost` plus harness inspect function | Source-private builder may retain the intersection; emitted public declarations erase it. Explicit members only; same companion identity is forwarded; no Proxy, Reflect, mutation or shadow ledger |
| 4 | Pass-through admission<br>FaultHost typed member wrappers | Any non-target call or target call after fired → Exact delegate value or exact delegate error | Fault counter/state remains unchanged for non-target members |
| 5 | Before-call gate<br>FaultHost point gate | Matching mutation call before delegate invocation → HOST_TRANSPORT_UNAVAILABLE at selected occurrence | Selected call reaches zero delegate invocations; state becomes fired only at the exact occurrence |
| 6 | After-commit-before-receipt gate<br>FaultHost point gate | Matching mutation and successful delegate receipt → Receipt discarded and HOST_TRANSPORT_UNAVAILABLE | Delegate runs exactly once; no retry, compensation or outcome classification occurs |
| 7 | Delegate error preservation<br>FaultHost point gate | Delegate rejection before a successful after-boundary → Original stable error unchanged | Fault remains armed and reached does not advance |
| 8 | Read-only harness inspection<br>FaultHost | Caller invokes inspect → Frozen schemaVersion/faultId/pointId/state/reached only | No durable state access, outcome field, reset, rearm or schedule mutation |
| 9 | Operation-specific durable reconciliation<br>`MutationRecoveryInspectionPort` | Atomic `absent(current)|committed|conflict`; Journal accepted union; Schema `absent(state)|committed|conflict`; Secure `not_committed|committed|conflict|unknown` → caller old/new/reconciliation_required | FaultHost does not read ledgers or compute the union; no verdict from thrown error, plan, observation or generic existence check; uncertain result is never replayed |

## 4. 技术逻辑

### 模块职责

- **RESP-01** fault-host.ts owns closed plan validation, explicit `PrologueHost` wrapping, source-internal runtime narrow, one-shot point state and bounded harness observation only; it forwards but does not implement durable inspection.
- **RESP-02** crash-fences-v1.json owns the exact 12-case human-readable matrix and no executable recovery policy.
- **RESP-03** runtime-host-parity.test.ts owns focused regression examples across the accepted delegate and fixture.
- **RESP-04** The design-frozen contract test owns independent option, point, fixture, mutation and forbidden-substitute checks.

### 必须实现的机制

- **MECH-01** Export exactly FaultHostPointId, FaultPlan, FaultObservation, CreateFaultHostOptions, FaultHost and createFaultHost from the source file as the future testing surface; this WO does not activate or edit a package entrypoint, and publication remains ITEM-01-owned.
- **MECH-02** Validate exact option/plan keys, schemaVersion 1, bounded faultId, one of eight point IDs and integer occurrence 1 through 32 before constructing state.
- **MECH-03** Keep `CreateFaultHostOptions.delegate` and `FaultHost.host` typed as `PrologueHost`; call `getMutationRecoveryInspection(delegate)` before state construction, reject `undefined` with RUNTIME_OPTIONS_INVALID and zero delegate call, then use a source-private intersection builder to forward every unaffected member plus the exact same companion. The six public emitted declarations must contain none of `RecoveryCapableHost|MutationRecoveryInspectionPort|RECOVERY_INSPECTION`.
- **MECH-04** Before-call points advance reached and throw only at the selected occurrence without invoking the delegate on the firing call.
- **MECH-05** After-commit-before-receipt points await exactly one successful delegate call, discard its receipt, mark fired and throw HOST_TRANSPORT_UNAVAILABLE.
- **MECH-06** A delegate rejection propagates unchanged, leaves state armed and does not advance reached; only a successful matching boundary counts.
- **MECH-07** After firing, every call is pass-through and inspect returns the same frozen five-field observation without state mutation.
- **MECH-08** Generate schemaVersion 1 with exactly 12 code-unit-sorted fixture rows and the exact ten keys/values frozen by ORACLE-02.
- **MECH-09** Classify atomic, journal, schema and secure outcomes only from the accepted companion closed union; FaultHost owns no Map/cache/ledger and never calls ordinary get/inspect/authorizeUse to infer an outcome.
- **MECH-10** Run VAL-016 and immutable VAL-026 on exact final bytes and preserve both test results.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| absent | valid exact plan | armed | reached is zero<br>delegate unchanged<br>host and harness are frozen |
| armed | non-target call or matching call before occurrence | armed | delegate result/error preserved<br>only successful matching boundary advances reached |
| armed | selected before-call occurrence | fired | zero delegate calls for firing call<br>HOST_TRANSPORT_UNAVAILABLE |
| armed | selected after-commit occurrence succeeds in delegate | fired | exactly one delegate call<br>receipt discarded<br>HOST_TRANSPORT_UNAVAILABLE |
| armed | delegate rejects at after boundary | armed | original error preserved<br>reached unchanged |
| fired | any later call or inspect | fired | calls pass through<br>observation stable<br>no reset or replay |

### 禁止替代实现

- **NO-01** Do not use Proxy, Reflect, generic property enumeration or arbitrary method-name dispatch.
- **NO-02** Do not add point IDs, glob matching, callbacks, reset, rearm or mutable multi-fault schedules.
- **NO-03** Do not return an after-boundary receipt, throw before delegate success or call the delegate more than once.
- **NO-04** Do not count or replace a delegate business/storage error as the planned transport-loss fault.
- **NO-05** Do not expose durable outcome, delegate state, receipt, value, bytes, key facts or error text through FaultObservation.
- **NO-06** Do not automatically retry, replay or compensate any matching or uncertain mutation.
- **NO-07** Do not infer old/new from the thrown error, FaultPlan, observation, call count or generic resource existence.
- **NO-08** Do not intercept handshake, clock, reads, lease, secure write, secure authorizeUse or `RECOVERY_INSPECTION`; forward the companion identity unchanged.
- **NO-09** Do not use Date, random, process/environment/path identity, localeCompare or object insertion order.
- **NO-10** Do not edit the contract test, design, Work Order, predecessors or production Host/storage files to make validation pass.

## 5. Contract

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
| `BEH-ITEM-02-004` Cancel / timeout | startup signal abort/deadline，或 shutdown operation drain deadline | startup 分别稳定 `RUNTIME_CANCELLED`/`RUNTIME_STARTUP_TIMEOUT`，不发布半 Runtime；已提交 Host mutation不伪造回滚，已 attach 反序 best-effort detach。shutdown 先关单一 gate，超时返回 frozen failed receipt + sorted真实 unfinished refs + `SHUTDOWN_TIMEOUT`，不把 running 伪报 completed |
| `BEH-ITEM-02-005` Idempotency | 相同 key+fingerprint 重放 commit/secret write/destroy | 返回原 receipt；同 key 异 fingerprint 为 `IDEMPOTENCY_CONFLICT` |
| `BEH-ITEM-02-006` Crash / recovery | CAS commit、physical journal append、schema migration或secure destroy在call boundary失联/真实Host内部crash | caller不能从exception猜commit；只消费accepted companion的Atomic `absent(current)|committed|conflict`、Journal accepted union、Schema `absent(state)|committed|conflict`、Secure `not_committed|committed|conflict|unknown`。只在原old fact或matching committed receipt完整可证时判old/new；其他进入`reconciliation_required`且不自动重放。FaultHost只模拟before/after receipt-loss boundary；真实transaction/reopen old-new仍由Rust证据证明 |
| `BEH-ITEM-02-007` Key-first purge | key 销毁后、cipher cleanup 前崩溃 | ref 永久不可解密；重启只继续 cleanup，不重建 key；receipt 为 pending/complete |
| `BEH-ITEM-02-008` Concurrency | 两 writer 同 expectedRevision | 仅一个成功；失败方仅得安全 current revision，需新 command/key 显式重试 |
| `BEH-ITEM-02-009` Lease fencing | 新 holder 接管后旧 holder 迟到 | 所有带旧 fence 的 append/commit 被 `LEASE_LOST` 拒绝 |
| `BEH-ITEM-02-010` Corruption/migration | envelope/journal/migration receipt 损坏或 schema 较新 | namespace/object unavailable + safe causeRef；不猜测修复/降级 |
| `BEH-ITEM-02-011` Redaction | Host/Keychain/storage/Tauri transport/adapter/lifecycle cause 含路径、secret、App input、attestation、raw args 或 debug text | public error 只有 code、retry/recovery、relative/safe ref；raw cause 留 Host 受控 evidence；transport reject归一 `HOST_TRANSPORT_UNAVAILABLE`，malformed response=`HOST_RESPONSE_INVALID`，unknown adapter/lifecycle=`RUNTIME_FAILED`/`SHUTDOWN_INCOMPLETE`；shutdown partial facts只含safe refs/adapter IDs/clock |
| `BEH-ITEM-02-012` Mock parity | MemoryHost 以closed seed/clock/capability config运行，FaultHost按closed one-shot plan包裹它，或测试尝试把Mock当Tauri/Keychain/AEAD/sandbox/跨进程/crash durability evidence | MemoryHost same seed/options/schedule/commands产生byte-equivalent receipt/state digest且只广告configured capability；FaultHost只显式typed拦截4个mutation的8个before/after point，原样传递same-ledger companion且不建shadow Map，observation不泄露outcome/receipt；fired后允许inspection且不auto replay；test surface始终`securityEvidence=none`，shared suite与独立negative mutations必须通过，不能替代real Host证据 |

**允许修改**

- `packages/sdk/src/testing/fault-host.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-02/crash-fences-v1.json` (create_or_modify)
- `packages/sdk/test/item-02/runtime-host-parity.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- 不修改 RuntimeHost、storage adapter、Tauri/Rust Host、MemoryHost、package export、Item 设计文档、Work Order 或 evidence compiler。
- 不增加任意 fault point、通配 path、Proxy/Reflect、generic dispatch、时间/随机/环境依赖、reset/rearm、自动 retry/replay 或异常文本 outcome 推断。
- FaultHost 与 MemoryHost 只证明共享 Contract/Behavior 和可重复故障注入；其通过不能宣称真实磁盘原子性、Keychain 销毁、OS crash durability 或 Rust/Tauri conformance。

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Options or plan have missing/extra keys, bad faultId, unknown point, occurrence outside 1..32, or the public `PrologueHost` delegate cannot be runtime-narrowed to an own exact companion | RUNTIME_OPTIONS_INVALID before delegate call/state construction; public DTO and emitted declaration contain no internal recovery type/symbol |
| `CASE-02` | atomic.commit.before-call reaches selected occurrence | Transport error, zero commit call; companion returns `absent.current` matching original old fact |
| `CASE-03` | atomic.commit.after-commit-before-receipt reaches selected occurrence | One commit and lost receipt; only matching `committed.receipt` proves new, while conflict/error reconciles |
| `CASE-04` | journal.append.before-call reaches selected occurrence | Transport error, zero append and accepted companion returns `absent` |
| `CASE-05` | journal.append.after-commit-before-receipt reaches selected occurrence | One copied append, lost receipt and matching accepted `committed.receipt` proves new without replay |
| `CASE-06` | schema.apply before or after boundary fires | Old only from `absent.state` matching original; new only from matching `committed` ordered verified receipt; conflict/advanced/corrupt reconciles |
| `CASE-07` | secure.destroy before or after boundary fires | Old only from exact `not_committed(activeRevision)`; new only from matching `committed.receipt`; conflict/unknown/PURGE_UNCERTAIN reconciles |
| `CASE-08` | occurrence is two | First successful matching call passes and increments reached; second fires exactly once |
| `CASE-09` | Delegate rejects before a successful after-boundary | Exact delegate error, armed state and unchanged reached; next successful matching call may fire |
| `CASE-10` | A non-target read, lease, handshake, clock, secure use or recovery companion call occurs | Exact pass-through with armed state and reached unchanged; companion object identity is the delegate's and owns no FaultHost state |
| `CASE-11` | Any target call occurs after the one-shot fault fired | Exact pass-through and stable frozen observation; no second fault |
| `CASE-12` | Durable inspection is missing, corrupt, conflicting or cannot match operation identity | reconciliation_required and autoReplayAllowed=false |

### Definition of Done

- [ ] **DOD-01** The six testing exports, exact options with public `PrologueHost` delegate/host and eight point IDs match the frozen contract; source-internal runtime narrow rejects missing/malformed companion before state/delegate call, and emitted public declarations do not mention internal recovery types/symbols.
- [ ] **DOD-02** Before and after points implement exact delegate-call, receipt-loss, occurrence, delegate-error and one-shot semantics while all unaffected members pass through.
- [ ] **DOD-03** The canonical fixture has exactly 12 rows and every atomic, journal, schema and secure verdict comes only from the accepted companion closed union; FaultHost creates no durable Map/cache/ledger.
- [ ] **DOD-04** Every ambiguous or corrupt inspection returns reconciliation_required or PURGE_UNCERTAIN and no matching or uncertain mutation is retried, replayed or compensated.
- [ ] **DOD-05** VAL-016 and VAL-026 pass on the exact three outputs, ORACLE-02 reports 12 assertions, all seven mutations are detected, no forbidden substitute exists and unresolved is empty.

### 必跑命令

- **VAL-ITEM-02-016** `corepack pnpm exec vitest run packages/sdk/test/item-02/runtime-host-parity.test.ts` (cwd `.`, timeout 240s, exit 0)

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
