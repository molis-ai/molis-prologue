# WO-ITEM-02-012 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-012` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 直接前置 | `WO-ITEM-02-002-C` 验收完成；再按 Item README 等待 `WO-ITEM-02-008`、`WO-ITEM-02-009` |

## 1. 功能与目标

Every Prologue feature that reasons about expiry, timeout, lease, grant, heartbeat or retry windows must observe one Host-derived ClockPort contract. Test hosts must be deterministic, while the Tauri projection must fail closed instead of silently repairing an unsafe timeline.

**本次交付：** Extend the accepted ACT-ITEM-02-002-C Clock kernel with checked projection, then deliver the exact @prologue/sdk/testing VirtualClock, a frozen 17-case schedule and conformance across the accepted injected Tauri adapter, MemoryHost and real Rust plugin clock command without creating a second public ClockPort or durable-time owner.

## 2. 必要背景与系统边界

The public Host contract, Clock reading validator/continuity seam, Tauri adapter and MemoryHost are frozen, but the old Action left VirtualClock controls, restart fingerprints, projection arithmetic, terminal quarantine and the distinction between injected/mock evidence and the real Rust clock command to the executor. That ambiguity would let a weaker runtime create a second ClockPort, read Date.now, clamp regressions or call a fixture a real Host proof.

**系统位置：** ACT-002 remains the only public ClockReading/ClockPort type and stable error owner. ACT-002-C first creates the internal pure validation/continuity kernel and makes Host handshake consume it. ACT-012 may only add checked projection to that accepted kernel plus one testing-only VirtualClock, then drive the accepted ACT-008 injected Tauri adapter and ACT-009 MemoryHost with the same 17-case fixture. A focused Rust integration test calls the actual plugin handshake and clock command; it does not add a clock backdoor.

**上游已冻结事实**

- WO-ITEM-02-002 uniquely owns public ClockReading/ClockPort, Host handshake clockBaseline validation and stable HOST_RESPONSE_INVALID/CLOCK_UNSAFE errors.
- WO-ITEM-02-002-C uniquely owns `validateClockReading` and `assertClockContinuity` in `packages/sdk/src/kernel/clock.ts`; their accepted signatures, closed-shape rules and error semantics are read-only here.
- WO-ITEM-02-008 owns createTauriHostFactory, the real Rust clock command, accepted Host baseline, performance-based projection and terminal adapter quarantine; all of those source files are read-only here.
- WO-ITEM-02-009 owns createMemoryHost and requires an injected synchronous ClockPort; it has no clock-control API and cannot read system time.
- CTR-ITEM-02-009 fixes wall versus monotonic roles, restart fingerprint invalidation and Rust Host recheck for durable authority.

**下游消费者**

- WO-ITEM-01-008 consumes accepted Tauri-native clock output and conformance when composing the Tauri-capable RC package.
- ITEM-03/04/10/11/12/15/25 consume ClockPort readings through public Host/Runtime seams and must not create their own system-time truth.
- Testing consumers import VirtualClock only from @prologue/sdk/testing and cannot treat it as real Host, WebView lifecycle or OS restart evidence.
- Durable lease/grant/deadline owners continue to ask Rust Host/storage to recheck the current reading and fence; JS projection never authorizes a write.

**不做**

- Do not redeclare or extend public ClockReading/ClockPort, add a root/Host/Tauri time export or create another stable error owner.
- Do not edit Tauri adapter/bridge/Rust production, MemoryHost, Host contract/errors, package maps, Cargo workspace/lock or any domain consumer.
- Do not implement Cron, timers, lease, Pending, Heartbeat, retry policy or durable deadline ownership.
- Do not read Date.now, new Date, timezone, performance.timeOrigin, timer, random, environment, process or path as time/fingerprint truth.
- Do not claim that VirtualClock, MemoryHost, fixture, static contract test or Tauri MockRuntime proves a real WebView navigation or OS restart.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | Accepted Clock kernel plus projection extension<br>packages/sdk/src/kernel/clock.ts | Accepted validated baseline plus elapsed → copied frozen projected reading or stable CLOCK_UNSAFE | ACT-002-C validators are read-only; ACT-012 adds only `projectClockReading`; pure and reads no clock |
| 3 | VirtualClock testing source<br>packages/sdk/src/testing/virtual-clock.ts | Closed seed/initial values, explicit advance or restart → Deterministic epoch reading or no-mutation CLOCK_UNSAFE | Private in-memory state only; no system source, timer or durable mutation |
| 4 | Accepted injected Tauri adapter<br>WO-ITEM-02-008 read-only predecessor | Accepted Host baseline and explicit monotonicNow fixture sequence → Baseline/floor projection or terminal quarantine | Candidate may call createTauriHostFactory but cannot edit adapter/bridge or bypass lifecycle |
| 5 | Accepted MemoryHost<br>WO-ITEM-02-009 read-only predecessor | The same VirtualClock through CreateMemoryHostOptions → Byte-equivalent host.clock reading and old-epoch lease denial | Memory-only test state; no second clock or real Host claim |
| 6 | Real Rust plugin clock command<br>ACT-008 plugin plus ACT-012 integration test | Normal Tauri test app, init(), ACL, handshake_v1 and two clock_sample_v1 calls → Two closed readings with stable fingerprint and nondecreasing counters | Calls normal command path only; no private clock test seam or hard-coded reading |
| 7 | Frozen schedule<br>FX-ITEM-02-010 | Fixed seed/initial reading and 17 sorted case rows → One canonical expected result per target/operation | Public synthetic facts only; NaN represented by closed enum/null rather than invalid JSON |
| 9 | Independent Clock contract test<br>independent contract validation | Current Work Order, five outputs and read-only Tauri adapter → Twelve assertions, fixture digest and eight mutation kills | This task must not modify contract test; static/model proof cannot replace Rust command execution |

## 4. 技术逻辑

### 模块职责

- **RESP-01** clock.ts retains the accepted ACT-002-C closed reading validation and same-epoch continuity unchanged; this task adds only checked arithmetic projection while importing the existing public type/error owner.
- **RESP-02** virtual-clock.ts owns deterministic test control and exactly one testing-subpath export family.
- **RESP-03** The JSON fixture owns the exact 17-case cross-target schedule but no implementation or real Host claim.
- **RESP-04** The Rust test owns only normal plugin command conformance through init, ACL, handshake and two clock samples.
- **RESP-05** The independent contract test owns the independent fixture bytes, static boundaries and negative mutation checks.

### 必须实现的机制

- **MECH-01** Reuse the accepted `validateClockReading` for every raw reading; do not redeclare, wrap with weaker rules or fork its implementation.
- **MECH-02** Reuse the accepted `assertClockContinuity` for same-epoch continuity; do not alter its fingerprint or nondecreasing-field semantics.
- **MECH-03** Add `projectClockReading(input: Readonly<{ baseline: ClockReading; elapsedMs: number }>): ClockReading` beside those accepted functions. It first validates the exact outer input and `baseline`, requires a nonnegative safe-integer `elapsedMs`, performs checked addition for both fields, returns a copied frozen reading and otherwise throws `CLOCK_UNSAFE` without fallback.
- **MECH-04** Create VirtualClock from closed seed/wall/monotonic options with exact epoch-zero fingerprint.
- **MECH-05** Advance both fields by the exact same checked delta and preserve state on invalid input or overflow.
- **MECH-06** Restart only through a closed input, increment private epoch and generate a new deterministic fingerprint.
- **MECH-07** Drive accepted Tauri factory with a finite explicit sample sequence and prove origin, floor projection and terminal quarantine.
- **MECH-08** Inject the same VirtualClock into accepted MemoryHost and prove byte-equivalent reading plus old-epoch lease no-mutation denial.
- **MECH-09** Install the real plugin in a Tauri test app and call handshake_v1 then clock_sample_v1 twice through normal ACL.
- **MECH-10** Require candidate Vitest, focused Rust command and immutable contract test on exact final bytes before handoff.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| virtual_epoch_n | advance by safe delta | virtual_epoch_n | same fingerprint<br>both fields add exact delta<br>copied frozen reading |
| virtual_epoch_n | restart with closed safe values | virtual_epoch_n_plus_1 | epoch increments once<br>new fingerprint<br>old authority invalid |
| virtual_epoch_n | invalid delta or overflow | virtual_epoch_n | CLOCK_UNSAFE<br>state unchanged<br>no fallback |
| tauri_baseline_accepted | first finite local sample | tauri_projecting | origin captured once<br>elapsed zero<br>reading equals baseline |
| tauri_projecting | later safe sample | tauri_projecting | floor elapsed<br>same fingerprint<br>no IPC |
| tauri_projecting | regression, nonfinite input or overflow | tauri_quarantined | CLOCK_UNSAFE<br>terminal adapter state<br>future IPC zero |
| tauri_quarantined | any later clock or Host call | tauri_quarantined | no retry<br>no origin reset<br>no fallback clock |

### 禁止替代实现

- **NO-01** Do not redeclare ClockReading/ClockPort, rewrite the accepted ACT-002-C validators or add a second public/testing/Host error authority.
- **NO-02** Do not read Date, performance.timeOrigin, timer, timezone, random, environment, process or path as clock truth.
- **NO-03** Do not clamp, take max, saturate, wrap, coerce or replace an unsafe reading.
- **NO-04** Do not let caller set a fingerprint, epoch, hidden time value, rewind or auto-advance timer.
- **NO-05** Do not recover a quarantined Tauri adapter by resetting origin, returning last-good time or using a fallback clock.
- **NO-06** Do not edit or copy the accepted Tauri/Memory implementations into candidate-owned source.
- **NO-07** Do not let JS projection or VirtualClock authorize, extend or replay a durable mutation.
- **NO-08** Do not add a private/public Rust clock test support seam or hard-code fixture readings in the Rust test.
- **NO-09** Do not emit seed, absolute path, raw wall/monotonic values, wire payload, environment identity or raw error in evidence.
- **NO-10** Do not treat VirtualClock, MemoryHost, fixture, contract test or MockRuntime as proof of real WebView navigation or OS restart.

## 5. Contract

### CTR-ITEM-02-001

- **Surface：** `createRuntime` / identity / internal identity seam
- **输入 / 输出：** public input 只含 closed AppIdentity、Host、required current-registry composition plan、exact owner-authored adapters 与 startup deadline/signal；capability arrays/registry无第二输入；按 preflight→handshake→identity→truth→migration lease→ordered attach→ready 生成 frozen Runtime；成功只返回 `state=ready` Runtime + capability truth；public input 无 owner/principal/subject/instance/proof override
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RUNTIME_IDENTITY_REJECTED`、`RUNTIME_CANCELLED`、`RUNTIME_STARTUP_TIMEOUT`、`STORAGE_OPEN_FAILED`、`RUNTIME_FAILED`、`RUNTIME_CAPABILITY_UNAVAILABLE` 及 exact Host/migration code
- **Mock / 消费方：** synthetic verified lifecycle + MemoryHost；App composition、ITEM-27/30
- **版本：** SDK SemVer；input、startup order、attestation/registry authority、namespace bytes 或 identity field semantics 变化均 breaking

### CTR-ITEM-02-002

- **Surface：** `createTauriHost` / `Host.handshake` / closed IPC+ACL bridge
- **输入 / 输出：** factory无参数且public runtime export只有`createTauriHost`；每adapter内部生成32-byte nonce，handshake只接收ACT-002-B builder生成的exact client range`[1.0,1.0]`、app、required/optional requests，按canonical bytes、fixed command map与`prologue-host:default`最小ACL返回Host-attested owner/runtime/host identity+manifest+Host clock baseline；same adapter/input幂等，新adapter nonce/runtime identity不同；ACT-002只验证shape/digest/binding，真实Keychain/HMAC authentication与quarantine归ACT-008；非handshake Port只在ready可调用
- **稳定错误：** `HOST_PROTOCOL_INCOMPATIBLE`、`HOST_MANIFEST_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`RUNTIME_IDENTITY_REJECTED`、`HOST_TRANSPORT_UNAVAILABLE`、`HOST_RESPONSE_INVALID`、`RUNTIME_NOT_READY`、`IDEMPOTENCY_CONFLICT`
- **Mock / 消费方：** independent typed transport+ACL 验收测试、Rust mock IPC与real macOS Keychain smoke；Runtime、MemoryHost、Tauri thin consumer
- **版本：** protocol major；manifest/wire schema 1；nonce/proof/canonical digest、command/permission map、trust boundary或public export变化为contract review

### CTR-ITEM-02-009

- **Surface：** `ClockPort` / deterministic time
- **输入 / 输出：** public type只由Host contract声明；Host/Runtime注入同步`now()`；internal kernel负责closed reading validation、same-epoch continuity与checked projection；testing subpath只增加closed VirtualClock。Tauri从handshake确认的Host baseline与同adapter monotonic elapsed投影；TTL/lease/timeout/Heartbeat/retry-window只消费monotonic，持久deadline保存wall与原receipt并在restart重新分类
- **稳定错误：** `CLOCK_UNSAFE`、`HOST_CAPABILITY_MISSING`、`HOST_RESPONSE_INVALID`、`RUNTIME_NOT_READY`
- **Mock / 消费方：** deterministic VirtualClock + injected Host clock；Runtime、lease、timeout、Heartbeat与retry consumers
- **版本：** capability `clock.monotonic@1`；reading/wire/fixture schema 1；public type、projection、epoch/restart、testing export或error解释变化均breaking

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-02-016` Clock determinism / restart | Pending/lease/timeout/Heartbeat共用virtual schedule；Tauri handshake后以Host baseline+同adapter lifetime `performance.now()` elapsed投影；wall clock回拨、monotonic regression、non-finite/negative/overflow、navigation/restart产生新fingerprint | 同epoch的deadline verdict完全一致；projection不读`Date.now()`或`performance.timeOrigin`；异常clock fail closed并quarantine；旧lease/grant不续期；所有durable mutation仍由Rust Host clock/fence复验；Runtime/Mock的reading/verdict/error相同且没有domain clock旁路 |

**允许修改**

- `packages/sdk/src/kernel/clock.ts` (create_or_modify)
- `packages/sdk/src/testing/virtual-clock.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-02/clock-port-v1.json` (create_or_modify)
- `packages/sdk/test/item-02/clock-port.contract.test.ts` (create_or_modify)
- `crates/prologue-host-tauri/tests/item_02_clock.rs` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- Any second public ClockReading/ClockPort, root or Tauri export, Host error owner or predecessor source modification
- Domain Date.now(), new Date(), timezone, performance.timeOrigin, timer truth, random/env/process/path-derived time or fingerprint
- Cron, lease, Pending, Heartbeat or durable mutation ownership; JS projection remains advisory and Rust Host rechecks authority
- Clamp, saturate, wrap, auto-retry, hidden restart or fallback clock after rollback, epoch drift, nonfinite sample or overflow
- A claim that VirtualClock, MemoryHost, fixture, contract test or Tauri MockRuntime proves real WebView navigation or OS restart
- Files outside the exact allowlist

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Reading has extra, inherited, accessor or symbol keys | HOST_RESPONSE_INVALID and no partial reading |
| `CASE-02` | Reading time is negative, fractional, nonfinite or unsafe integer | HOST_RESPONSE_INVALID without coercion or echo |
| `CASE-03` | Current wall rolls back with same fingerprint | CLOCK_UNSAFE and no clamp or alternate sample |
| `CASE-04` | Current monotonic regresses with same fingerprint | CLOCK_UNSAFE and old authority unchanged |
| `CASE-05` | Current fingerprint differs from previous | Old continuity, lease and grant reject CLOCK_UNSAFE |
| `CASE-06` | Virtual advance delta is zero | Same epoch and values with frozen copied reading |
| `CASE-07` | Virtual advance would overflow either safe integer | CLOCK_UNSAFE and exact state unchanged |
| `CASE-08` | Virtual restart values are lower than prior epoch | Restart succeeds with epoch plus one and new fingerprint |
| `CASE-09` | Tauri first local sample is finite and nonnegative | First projected reading exactly equals Host baseline |
| `CASE-10` | Tauri sample regresses, is NaN or causes projection overflow | CLOCK_UNSAFE, terminal quarantine and future IPC zero |
| `CASE-11` | MemoryHost observes VirtualClock restart while an old lease exists | New reading has new fingerprint and old lease mutation is CLOCK_UNSAFE with no state change |
| `CASE-12` | Rust test compiles but does not invoke normal clock command twice | Contract test rejects evidence and VAL-031 cannot close |

### Definition of Done

- [ ] **DOD-01** The public Clock type and stable errors remain uniquely owned by ACT-002; ACT-002-C validation/continuity source and semantics remain byte-for-byte unchanged except for imports/exports mechanically required to add the exact checked projection.
- [ ] **DOD-02** VirtualClock has the exact closed testing surface, deterministic epoch fingerprint, checked same-delta advance, explicit restart and no hidden/system source.
- [ ] **DOD-03** The exact 17-case fixture drives the accepted Tauri adapter and MemoryHost, proving baseline/floor projection, terminal quarantine, reading parity and old-epoch no mutation.
- [ ] **DOD-04** The focused Rust test calls normal plugin handshake and clock commands twice, with no clock backdoor, hard-coded reading or expanded real-WebView claim.
- [ ] **DOD-05** VAL-007, VAL-028 and VAL-031 pass on exactly five outputs; contract test reports 12 assertions, kills eight mutations and bounded evidence leaks no raw temporal or environment data.

### 必跑命令

- **VAL-ITEM-02-007** `corepack pnpm exec vitest run packages/sdk/test/item-02/clock-port.contract.test.ts` (cwd `.`, timeout 180s, exit 0)
- **VAL-ITEM-02-031** `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_clock -- --test-threads=1` (cwd `.`, timeout 300s, exit 0)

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
