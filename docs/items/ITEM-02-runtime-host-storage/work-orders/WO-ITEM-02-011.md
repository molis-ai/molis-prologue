# WO-ITEM-02-011 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-011` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |

## 1. 功能与目标

R-09 requires proof that two real application processes sharing the same durable store cannot both own one lease, that takeover always advances the fence and that an old process cannot write after losing authority. A same-process fake can never close that claim.

**本次交付：** 交付R-09的真实多进程conformance：一个只编排不碰数据库的parent，以current test executable启动两个PID不同、各自独立connection/service的child process；两者在同一OS-temp SQLite上执行exact 10-case winner-relative lease/late fenced atomic/clock-unsafe schedule，并以Rust process proof、TypeScript fixture regression和独立contract test三门证明唯一holder、严格递增fence、旧fence零mutation与clock fail-closed。

## 2. 必要背景与系统边界

The single-process LeaseStore contract and real SQLite/Tauri storage implementation are frozen. The old task still left process startup, shared database isolation, schedule coordination, winner selection and evidence redaction to the executor, so a weaker runtime could legitimately produce two objects or two threads and call it multi-process. This task closes those choices before P1 execution.

**系统位置：** The Rust integration-test parent creates scratch and schedules commands but never opens the database. It starts exactly two child instances of the current test executable. Each child owns an independent process-local connection/service and calls the accepted prologue-storage lease and fenced atomic seams against the same SQLite file. Fixture, TypeScript and contract test verify the model; Cargo alone proves real process execution.

**上游已冻结事实**

- WO-ITEM-02-004 owns the typed LeaseStore contract, virtual single-process race matrix, exact expiry, monotonically increasing fence and late-holder denial.
- WO-ITEM-02-008 owns the real prologue-storage SQLite transaction layer used by Tauri Host, including BEGIN IMMEDIATE fence/clock recheck and typed atomic mutation.
- The Tauri plugin consumer export remains only prologue_host_tauri::init(); this task may consume internal-crate typed APIs but cannot add a public test seam.
- Tauri 2.11.5 test MockRuntime is an official unit-test helper, not proof that two operating-system processes coordinated through a durable database.

**下游消费者**

- P1 multi-window and background consumers may cite the accepted R-09 receipt when they need real cross-process fencing, but cannot reuse the test control protocol in production.
- ITEM-25 Headless and later worker implementations consume the lease guarantee through the canonical Host/Port, never by spawning this test worker.
- ITEM-10 and mutation owners rely on LEASE_LOST for a stale process and must not add their own last-writer-wins recovery.
- ITEM-30 consumer migration may cite the conformance result but cannot claim Tauri ACL, Keychain or process-crash recovery from this storage-only proof.

**不做**

- Do not modify production Rust/TypeScript, Cargo workspace/lock, public exports, Host commands, DB path resolution or clock implementation.
- Do not substitute threads, tasks, connections, objects, WebViews, MockRuntime, MemoryHost, FaultHost or in-memory SQLite for two OS child processes.
- Do not let the parent read/write SQLite, issue raw SQL, predetermine the race winner, sleep for ordering or automatically retry an unknown mutation.
- Do not expose raw path, PID, nonce, owner, SQL, clock absolute values or raw errors in fixture, stdout or evidence.
- Do not make this P1/V1.x evidence a P0/M2/Core prerequisite or a full Tauri/App/crash-security claim.

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 2 | Parent scratch owner<br>Rust parent test | Fresh OS temp directory and canonical SQLite target → Private bootstrap path and cleanup guard | Path never enters fixture/stdout/evidence and parent never opens the database |
| 3 | Real child launcher<br>Rust parent test | current_exe, exact child test args, client-a/client-b and piped stdin/stdout → Two ready child processes with different nonzero Child IDs | No thread/task/mock/object substitute; child identity is hashed before evidence |
| 4 | Closed NDJSON bootstrap<br>Rust parent/child protocol | schema-1 client ID, shared DB path and process nonce → Exact ready frame | Unknown/extra/missing/duplicate/EOF fails the run; no raw bootstrap values are logged |
| 5 | Barrier race<br>Rust parent scheduler | Both ready children and case 01 acquire commands → One initial-holder, one initial-contender and fence 1 | Commands release from one explicit barrier; no sleep or fixed winner |
| 6 | Typed lease transaction<br>Accepted prologue-storage child seam | Owner/key/holder/current reading/TTL/expected fence → OK, LEASE_HELD, LEASE_LOST or CLOCK_UNSAFE safe receipt | Each child owns its connection; SQLite transaction rechecks authority; parent cannot decide success |
| 7 | Winner-relative takeover schedule<br>Rust parent plus FX-ITEM-02-009 | Cases 02 through 05 with exact readings and role mapping → renew, pre-expiry deny, exact-expiry fence 2 takeover and old-holder loss | No wall timer, scheduler order, fence reuse or role remapping |
| 8 | Fenced atomic proof<br>Accepted prologue-storage atomic seam | Old fence 1 then current fence 2 against one target → Old LEASE_LOST with unchanged revision; current success with revision +1 | Fence and mutation recheck occur in one transaction; no raw SQL or retry |
| 9 | Clock unsafe proof<br>Accepted prologue-storage lease seam | Separate baseline plus fingerprint drift and monotonic regression readings → CLOCK_UNSAFE with unchanged holder/fence/state | No Date/SystemTime/Instant fallback or clamp |
| 10 | Receipt and cleanup<br>Rust parent test | Ten child responses and process proof facts → Bounded canonical receipt then complete child/DB cleanup | Cleanup failure fails validation; receipt excludes raw process/path/state |

## 4. 技术逻辑

### 模块职责

- **RESP-01** The Rust test owns parent scheduling, two child lifecycles, closed control protocol, receipt aggregation and cleanup only.
- **RESP-02** Each child owns one independent process-local typed storage connection/service and executes only parent-authorized fixture commands.
- **RESP-03** The JSON fixture owns the canonical winner-relative ten-case schedule without process implementation or secret facts.
- **RESP-04** The independent contract test owns independent static boundaries, exact fixture bytes and negative mutation checks.

### 必须实现的机制

- **MECH-01** Spawn exactly client-a and client-b from current_exe with exact child test args and piped stdin/stdout.
- **MECH-02** Assert distinct nonzero Child IDs and hash sorted IDs plus child nonce digests into one bounded process proof.
- **MECH-03** Give both children one canonical OS-temp SQLite path; each independently opens the typed prologue-storage service and parent never opens it.
- **MECH-04** Use exact closed schema-1 NDJSON commands/responses with strict per-child command ordering and correlation.
- **MECH-05** Release both initial acquire commands from one barrier and map the observed success to role initial-holder.
- **MECH-06** Execute exact renew, pre-expiry deny and exact-expiry takeover readings with fence advancing from one to two.
- **MECH-07** Drive old-fence and current-fence atomic mutations through the same typed transaction seam and compare revision/state digests.
- **MECH-08** Drive fingerprint drift and monotonic regression through the typed lease seam and prove holder/fence/state stay unchanged.
- **MECH-09** Emit only the exact bounded aggregate/case receipt and fully clean children plus DB/WAL/SHM/temp directory on every path.
- **MECH-10** Require Cargo, Vitest and immutable contract test validations on exact final bytes before completion.

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| preparing | scratch and two children created | children_ready | two distinct child IDs<br>one shared DB path<br>parent DB unopened |
| children_ready | race barrier released | racing | both commands released<br>winner not predetermined |
| racing | one OK and one LEASE_HELD | verifying | one initial holder<br>fence one<br>role mapping frozen |
| verifying | cases 02 through 10 pass | cleanup | fence two takeover<br>late mutation denied<br>clock unsafe unchanged |
| any_parent_state | child/protocol/storage assertion fails | cleanup | no replay<br>failure retained<br>all children accounted for |
| cleanup | children stopped and scratch absent | passed | bounded receipt complete<br>no raw identities<br>no process or DB residue |
| cleanup | child or scratch cleanup cannot be proven | failed | no pass receipt<br>diagnostic is safe and bounded |

### 禁止替代实现

- **NO-01** Do not substitute thread, task, two objects/connections/WebViews, MockRuntime, MemoryHost or FaultHost for child processes.
- **NO-02** Do not use SQLite in-memory mode, separate DB files or parent-owned database access.
- **NO-03** Do not sleep, poll wall time, use scheduler order or fix client-a as winner.
- **NO-04** Do not issue raw SQL or reproduce lease/fence/clock logic in the test.
- **NO-05** Do not reuse fence one after takeover or let stale renew/atomic mutation succeed/no-op.
- **NO-06** Do not clamp or replace an unsafe clock, assign a new fence or continue mutation after CLOCK_UNSAFE.
- **NO-07** Do not automatically restart/retry/replay a child mutation after EOF, crash, timeout or unknown response.
- **NO-08** Do not add a product/public test support export, feature, DB path option, Host command or worker entrypoint.
- **NO-09** Do not emit raw path, PID, nonce, owner, SQL, clock absolute value, child stderr or raw error.
- **NO-10** Do not treat fixture, TypeScript or static contract test success as real-process proof.

## 5. Contract

### CTR-ITEM-02-004

- **Surface：** physical `JournalStorePort` / `LeaseStorePort`
- **输入 / 输出：** exact physical offset 或 lease fence；返回 append/lease receipt
- **稳定错误：** `SEQUENCE_CONFLICT`、`LEASE_HELD`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_CORRUPT`
- **Mock / 消费方：** deterministic stores；ITEM-04/10/23
- **版本：** capabilities `storage.journal@1`,`storage.lease@1`

### CTR-ITEM-02-008

- **Surface：** 多窗口/多进程 lease conformance（P1）
- **输入 / 输出：** parent编排两个`current_exe` child process；两者独立连接同一OS-temp SQLite并通过typed storage seam执行winner-relative exact 10-case acquire/renew/takeover/late fenced atomic/clock-unsafe schedule；返回bounded redacted process proof与case receipts
- **稳定错误：** `LEASE_HELD`、`LEASE_LOST`、`CLOCK_UNSAFE`、`STORAGE_UNAVAILABLE`
- **Mock / 消费方：** real two-process deterministic harness + fixture/TS/independent static-model 验收测试；Headless/worker/mutation owner
- **版本：** `storage.lease@1` conformance；P1；只有real child-process Cargo evidence可关闭R-09，primitive/mock/fixture availability不能

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-02-009` Lease fencing | 新 holder 接管后旧 holder 迟到 | 所有带旧 fence 的 append/commit 被 `LEASE_LOST` 拒绝 |
| `BEH-ITEM-02-015` Multi-process lease（P1） | 两个真实独立进程/窗口同时 acquire，holder 超时后 takeover，旧 holder 迟到 renew/commit | 任一时刻只有一个 current fence；旧 fence 的所有 mutation 为 `LEASE_LOST`；clock 不可信时双方均不得获权；单进程 primitive 测试不能代替该证据 |

**允许修改**

- `crates/prologue-host-tauri/tests/item_02_multi_process_lease.rs` (create_or_modify)
- `packages/sdk/test/fixtures/item-02/multi-process-lease-v1.json` (create_or_modify)
- `packages/sdk/test/item-02/multi-process-lease.conformance.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- 不修改prologue-storage、Tauri plugin、Cargo workspace/lock、RuntimeHost、LeaseStore public Contract或任何production source；不新增test_support/public feature/env-selected production path。
- 不把thread、tokio task、两个object/connection/WebView/MockRuntime、MemoryHost/FaultHost或SQLite :memory:当process evidence。
- 不让parent读写数据库，不sleep赌时序、不固定client-a winner、不自动retry/replay/换fence、不泄露scratch path/PID；不引入后台worker owner。
- 本P1任务不成为P0/M2/Core前置，也不扩大为Tauri ACL、Keychain、App-window或OS process-crash evidence。

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `CASE-01` | Only one process starts, child IDs collide or one child never reaches ready | Validation fails before race and cleanup reaps every child/scratch artifact |
| `CASE-02` | Child frame has an extra/missing/duplicate/out-of-order field or EOF | Protocol failure, no replay and full cleanup |
| `CASE-03` | Both children acquire at one barrier | Exactly one OK/fence1 and one LEASE_HELD; either client may be holder |
| `CASE-04` | Current holder renews and contender acquires before expiry | Renew keeps fence1; contender gets LEASE_HELD and state is unchanged |
| `CASE-05` | Contender acquires at exact monotonic expiry | Takeover succeeds with fence2 and historical fence1 remains stale |
| `CASE-06` | Old holder renews with fence1 after takeover | LEASE_LOST and holder/fence/expiry digest unchanged |
| `CASE-07` | Old holder commits atomically with fence1 | LEASE_LOST with atomic revision zero and unchanged state digest |
| `CASE-08` | Current holder commits same target with fence2 | Success with revision one and fence2 receipt |
| `CASE-09` | Challenger presents a different clock fingerprint | CLOCK_UNSAFE with holder/fence/state unchanged and no new authority |
| `CASE-10` | Current holder presents monotonic time below its accepted baseline | CLOCK_UNSAFE with expiry/fence/state unchanged |
| `CASE-11` | A child crashes after command send but before a valid response | Entire test fails; parent does not infer or replay the mutation |
| `CASE-12` | Any process, DB/WAL/SHM or temp directory remains after success/failure | Cleanup failure and no accepted receipt |

### Definition of Done

- [ ] **DOD-01** The Rust harness proves two distinct current_exe child processes, independent connections and one shared OS-temp SQLite while the parent never touches storage.
- [ ] **DOD-02** The closed protocol and barrier race produce one winner/fence1 and one LEASE_HELD without fixed client or timing shortcuts.
- [ ] **DOD-03** Renew, expiry takeover, late renew and old/current fenced atomic cases prove irreversible fence1 to fence2 authority and stale-write zero mutation.
- [ ] **DOD-04** Fingerprint drift and monotonic regression return CLOCK_UNSAFE with unchanged authority, and every path cleans processes and scratch without leaking identity.
- [ ] **DOD-05** VAL-006, VAL-030 and VAL-027 pass on exactly three outputs; contract test reports 12 assertions and detects all eight mutations; only Cargo is recorded as real-process proof.

### 必跑命令

- **VAL-ITEM-02-006** `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_02_multi_process_lease -- --test-threads=1` (cwd `.`, timeout 600s, exit 0)
- **VAL-ITEM-02-030** `corepack pnpm exec vitest run packages/sdk/test/item-02/multi-process-lease.conformance.test.ts` (cwd `.`, timeout 180s, exit 0)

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
