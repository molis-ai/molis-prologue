# WO-ITEM-02-007 Runtime lifecycle 与 composition

> 本文件是本任务的唯一技术需求书。七项 source Contract 设计已由各自唯一 owner 闭合，但对应 source Work Order 尚未全部验收；因此本页已经可评审，尚不是产品代码开工许可。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-007` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 冻结设计基线 | ITEM-01 plan `1.0.0-rc.15`、contract `1.0.0-rc.16`；ITEM-02 plan `1.0.0-rc.15`、contract `1.0.0-rc.17`、behavior `1.0.0-rc.12`；ITEM-04 plan/contract/behavior `1.0.0-rc.2` |
| 已完成直接前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-002-A`、`WO-ITEM-02-003`、`WO-ITEM-02-004`、`WO-ITEM-02-005` |
| 未完成 source 前置 | `WO-ITEM-01-011`、`WO-ITEM-02-002-B`、`WO-ITEM-02-002-C`、`WO-ITEM-02-006`、`WO-ITEM-02-006-A`、`WO-ITEM-04-003-A` |
| execution 解锁条件 | 上述六份 source 前置全部 accepted/done，且第 2.2 节 path/symbol/signature 与实际 source exact 一致 |

## 0. Source Contract 设计闭合结论

### 0.1 已冻结的 lifecycle 不变项

- Runtime 只有一条启动链：`closed preflight → handshake → identity → current-registry truth → migration lease/fence → ordered attach → ready`。
- capability truth 必须在 lease、migration 与 attach 前完成；`ready=false` 时后三者调用数均为零。
- owner 只来自 current verified Host identity；public input 没有 owner/principal/subject/instance/proof/registry/capability-array/protocol override。
- Runtime 只有一张 operation gate、一张 attachment stack、一个 dynamic state 和一条 shutdown chain。
- scheduler 只决定 JS 停止等待的时刻，不取消或授权 Host mutation；Host Clock 只产生可验证 receipt time，不是 budget scheduler。
- lifecycle 不按 MemoryHost/Tauri/custom Host 分支，不将 Mock 测试升级为 authentication、Keychain、SQLite、sandbox、crash 或 multi-process 证据。

### 0.2 七项 blocker 的唯一权威解答

| 原 blocker | 唯一 source owner / action | Exact accepted Contract | 当前 execution fact |
|---|---|---|---|
| Runtime public/source types | `packages/sdk/src/composition/runtime-contract.ts` / `ACT-ITEM-02-006-A` | 恰好 source-export `RuntimeState`、`Runtime`、`RuntimeAdapter`、`RuntimeOperationGate`、`RuntimeAdapterAttachment`、`ShutdownReceipt`；`create-runtime.ts` 只 source-export `createRuntime` + internal factory，`lifecycle.ts` 只 source-export internal controller | 设计已闭合；等 `WO-ITEM-02-006-A` 验收 |
| Handshake request / protocol / migration bytes | `packages/sdk/src/host/manifest.ts` / `ACT-ITEM-02-002-B` | `createRuntimeHostHandshakeRequest({app,requiredCapabilities,optionalCapabilities})`；current range exact `[1.0,1.0]`；migration preimage为 domain UTF-8 bytes + **single byte `0x00`** + fixed-order canonical JSON UTF-8 bytes | 设计已闭合；等 `WO-ITEM-02-002-B` 验收 |
| Current-registry preflight | `capability-presets.ts` + `capability-truth.ts` / `ACT-ITEM-01-011` | `getCurrentRuntimeModuleRegistrySnapshot()` 是 current 15-row registry 唯一 getter；`createCurrentRuntimeCapabilityTruth({compositionPlan,hostManifest})` 只内部调用该 getter；factory 注入这两个 seam，App 不注入第二 registry | 设计已闭合；等 `WO-ITEM-01-011` 验收 |
| Startup signal / total budget | `packages/sdk/src/kernel/lifecycle-scheduler.ts` / `ACT-ITEM-02-006-A` | `race({phase,deadlineMs,signal?,operation})` 返回 closed `completed/failed/deadline/cancelled`；每条 startup 和 shutdown 各调用 exact 一次；already-aborted startup 在 thunk 前 `cancelled` | 设计已闭合；等 `WO-ITEM-02-006-A` 验收 |
| Clock validation / continuity | `packages/sdk/src/kernel/clock.ts` / `ACT-ITEM-02-002-C` | `validateClockReading(input)` 与 `assertClockContinuity({previous,current})` 唯一 internal source owner；handshake/lifecycle 只调用它们；ACT-012 以后只 additive 增加 projection/VirtualClock/parity | 设计已闭合；等 `WO-ITEM-02-002-C` 验收 |
| Operation ref validation | `packages/sdk/src/session/domain/operation-ref.ts` / `ACT-ITEM-04-003-A` | non-throwing `validateOperationRef(input)` 返回 frozen `valid(ref)/invalid`；ID regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`、UTF-8 1..256 bytes、revision `1..2147483647`且拒绝 `-0` | 设计已闭合；等 `WO-ITEM-04-003-A` 验收 |
| Late settlement / shutdown partial receipt | ITEM-02 `contract.md` + `behavior.md` / `ACT-ITEM-02-007` | adapter ownership transfer、startup late-stage cleanup、one-total-budget shutdown、clock fallback、receipt discriminated union 与 partial-fact/error-priority matrix均已在 authority docs 固定 | 设计已闭合；无额外 source owner |

上表是正式设计结论，不是候选签名。执行者不得在本 WO 中替换 owner、改 signature、复制 validator/type/scheduler 或用测试 helper 充当 accepted source。

### 0.3 Exact factory/controller dependencies

`createRuntimeFactory` 是 `create-runtime.ts` 的 internal test seam，package 不导出；dependency keys exact 为：

```ts
createRuntimeFactory({
  validateAppIdentity,
  createRuntimeHostHandshakeRequest,
  validateHostHandshakeReceipt,
  finalizeRuntimeIdentity,
  getCurrentRuntimeModuleRegistrySnapshot,
  createCurrentRuntimeCapabilityTruth,
  createSchemaMigrationCoordinator,
  createRuntimeLifecycleController,
  validateClockReading,
  assertClockContinuity,
  validateOperationRef,
  migrationCatalog,
  lifecycleScheduler,
})
```

factory 不接受 registry/capability arrays/protocol range/第二 clock/ref grammar。controller exact shape 为：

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
```

`createRuntimeFactory` exact接收上述13个dependency keys，function type exact等于各authority source export，`migrationCatalog` exact等于ACT-006 coordinator `catalog` input，`lifecycleScheduler` exact实现`RuntimeLifecycleScheduler`；返回`typeof createRuntime`。controller factory只接收上述exact six-key input，复制/capture preflight已验证的adapter order并保留唯一Host/scheduler/validator authority；不发现global/package fallback。

`ShutdownReceipt` 必须使用 `runtime-contract.ts` 的 discriminated union：`state="stopped"` 禁止 `errorCode`；`state="failed"` 必须有 `SHUTDOWN_TIMEOUT | SHUTDOWN_INCOMPLETE`。

## 1. 功能与目标

App 只能在 identity、current module-registry truth、schema compatibility 和每个 required adapter 都完整 ready 后取得一个 frozen Runtime。启动失败、超时或取消不发布半 Runtime；shutdown 在总预算内返回真实 partial facts，不把未完成工作或清理伪装成成功。

本任务只交付：

```text
packages/sdk/src/composition/create-runtime.ts
packages/sdk/src/kernel/lifecycle.ts
packages/sdk/test/item-02/runtime-lifecycle.test.ts
```

`create-runtime.ts` 只编排 accepted predecessors；`lifecycle.ts` 是 state、operation gate、attachment stack、shutdown promise 与 partial receipt 的唯一 owner。

## 2. 必要背景与系统边界

### 2.1 当前 execution 状态

- 七项设计 blocker 全部已在权威 Item Contract/Plan/Behavior 闭合，本 WO 不再有签名或矩阵选择题。
- 页首六份 source 前置尚未全部验收，所以 execution 继续 `blocked`，三条产品/测试 allowlist path 目前仍是零写入。
- 所有前置 accepted 后，维护者只需核对下表 source cut；不再修改 lifecycle Contract 才能解锁。

### 2.2 Execution 解锁时的唯一 accepted source cut

| Owner / action | Accepted path | Exact read-only symbols / facts |
|---|---|---|
| ACT-ITEM-02-001 | `packages/sdk/src/kernel/identity.ts` | `validateAppIdentity`、`finalizeRuntimeIdentity`、identity types |
| ACT-ITEM-02-001 | `packages/sdk/src/kernel/sha256.ts` | `sha256Digest`；stable migration id 的唯一 sync browser-safe SHA source |
| ACT-ITEM-02-002/002-A | `packages/sdk/src/host/contract.ts` | Host/lease/clock/ref types；不重声明 |
| ACT-ITEM-02-002/002-A | `packages/sdk/src/host/errors.ts` | `createRuntimeHostError` 唯一 stable policy/factory |
| ACT-ITEM-02-002-B | `packages/sdk/src/host/manifest.ts` | `createRuntimeHostHandshakeRequest`、`validateHostHandshakeReceipt` |
| ACT-ITEM-02-002-C | `packages/sdk/src/kernel/clock.ts` | `validateClockReading`、`assertClockContinuity` |
| ACT-ITEM-01-011 | `packages/sdk/src/composition/capability-presets.ts` | `getCurrentRuntimeModuleRegistrySnapshot`、registry/plan types |
| ACT-ITEM-01-011 | `packages/sdk/src/composition/capability-truth.ts` | `createCurrentRuntimeCapabilityTruth`、truth receipt type |
| ACT-ITEM-01-011 | `packages/sdk/test/fixtures/item-01/capability-preset-matrix-v1.json` | 15-row current registry/plan/truth literal oracle |
| ACT-ITEM-02-006 | `packages/sdk/src/storage/schema-migration.ts` | `createSchemaMigrationCoordinator` |
| ACT-ITEM-02-006 | `packages/sdk/test/fixtures/item-02/migration-matrix-v1.json` | namespace/path/resume literal oracle |
| ACT-ITEM-02-006-A | `packages/sdk/src/composition/runtime-contract.ts` | 六个 exact Runtime source types |
| ACT-ITEM-02-006-A | `packages/sdk/src/kernel/lifecycle-scheduler.ts` | exact scheduler outcome/interface/factory |
| ACT-ITEM-04-003-A | `packages/sdk/src/session/domain/operation-ref.ts` | `validateOperationRef` + `OperationRefValidationResult` |

`atomic-store.ts`、`journal-store.ts`、`lease-store.ts` 和 `secure-content.ts` 是传递前置；本任务不 deep-import 这些 kernel。所有 lease/migration 访问只通过 injected `PrologueHost` 和 accepted coordinator。

### 2.3 明确非目标

- 不修改 package entrypoint/manifest/API Report、predecessor source、fixture 或 docs。
- 不实现 Host/adapter/Clock/registry/schema/ref validator，不新建兼容层。
- 不实现 Provider/Tool/network probe、storage flush Port、background retry、reopen/restart 或 test-only production hook。
- 不生成 artifact/evidence/result/manifest/scratch/generated 目录。

## 3. 架构位置与调用链

```text
public createRuntime(closed input)
→ current-registry/App/adapter preflight
→ create exact HostHandshakeRequest
→ Host.handshake exactly once + validate receipt
→ finalize RuntimeIdentity
→ current-registry capability truth exactly once
→ acquire owner/runtime-schema/runtimeInstanceId lease
→ inspectAndMigrate once under current fence
→ release exact lease before attach
→ attach exact adapters sequentially in plan order
→ validate Host ready clock against handshake baseline
→ publish one frozen ready Runtime

runtime.shutdown(first accepted deadline)
→ ready→stopping + close gate
→ synchronously sample shutdown-start clock
→ one scheduler race over drain→sequential reverse detach→final clock
→ publish one frozen stopped/failed receipt + terminal state
```

| 阶段 | 唯一 owner | 可发生副作用 | 禁止 |
|---|---|---|---|
| closed preflight | create-runtime orchestration | none | Host/clock/adapter call、registry scan |
| handshake/identity | Host + accepted validators | one handshake | JS mint identity、second nonce/history reuse |
| truth | ITEM-01 current evaluator | none | App registry、fallback preset |
| schema fence | Host LeaseStore + schema coordinator | acquire/migrate/release | JS step callback、same-call replay |
| attach | lifecycle controller + adapter owner | sequential attach/detach | parallel attach、partial Runtime、private gate |
| ready/shutdown | lifecycle controller | operation register/detach/Host clock reads | flush command、second state machine |

## 4. 技术逻辑

### 4.1 Closed preflight

在第一次 Host call之前同步完成：

1. outer input exact `app,host,compositionPlan,adapters,startup`；missing/extra/symbol/accessor/inherited/class/array/Proxy exception fail closed。
2. `validateAppIdentity` exact一次；public input 禁止 owner/subject/instance/proof/nonce。
3. `getCurrentRuntimeModuleRegistrySnapshot()` exact一次；plan schema/digest 必须绑定该 15-row snapshot，requested descriptor 必须 implemented。
4. startup exact `{deadlineMs}` 或 `{deadlineMs,signal}`；deadline integer `1..300000`，signal 是真实 `AbortSignal` 或缺省，already-aborted 允许通过 preflight。
5. adapter array dense/closed，module order/length exact等于 plan；module/adapterId unique，version canonical SemVer，fingerprint 与 requiredCapabilities byte-equivalent 等于 current descriptor，attach 是 captured own callable。
6. Host 只按 accepted `PrologueHost` Contract 验证/capture本链所需 `handshake`、`leaseStore.acquire/release`、`schema`、`clock.now`；允许 MemoryHost/Tauri/custom Host 的合法 subtype metadata，不用“exact Host outer object”拒绝它们。
7. 任何 mismatch 统一 `RUNTIME_OPTIONS_INVALID`，scheduler/handshake/clock/lease/migration/attach 均为 0。

### 4.2 One total-budget startup

preflight 完成后对整条 startup async chain 调用 `lifecycleScheduler.race` exact一次：

1. 用 plan 两组 capability arrays 调用唯一 request builder，然后 handshake exact一次。
2. 验证 receipt 后才 finalize identity；再调用 `createCurrentRuntimeCapabilityTruth({compositionPlan,hostManifest})` exact一次。
3. truth必须 ready、digest 绑定完整且 requested adapter/fingerprint exact；否则 `RUNTIME_CAPABILITY_UNAVAILABLE`，lease/migration/attach=0。
4. owner exact `{appId,ownerSubjectId}`，lease key exact `runtime-schema`，holder exact `runtimeInstanceId`，TTL exact startup deadline。
5. migration target exact `dataCompatibilityVersion`，stable id bytes为 `UTF8("prologue-runtime-schema-migration-v1") + byte 0x00 + UTF8(canonical JSON)`；JSON key order exact `namespace,targetVersion`、无空白。
6. migration成功后验证并 release same owner/key/holder/fence；release accepted 后才 attach。
7. adapter 按 plan 次序串行 attach；每个 resolved attachment 必须 metadata exact 等于 adapter后才记入 stack。
8. 最后取一次 `host.clock.now()`，依次 `validateClockReading`、`assertClockContinuity({previous:clockBaseline,current:readyAt})`，再 publish ready。

scheduler `cancelled/deadline` 分别映射 `RUNTIME_CANCELLED/RUNTIME_STARTUP_TIMEOUT`；`failed` 依 stage 和 central policy 安全映射。lifecycle 不读 exception name/message/stack。任何 failure 使 controller 永久 `failed`、gate closed、publication token invalid。

### 4.3 Adapter ownership transfer 与 startup late settlement

transfer Contract exact 为：attach resolve一个 valid attachment 时，detach ownership 才从 adapter 转给 lifecycle；reject 保证 adapter 自己已维持/恢复 unattached；pending 时 ownership 仍属于 adapter。malformed resolved value 不调用其不可信 callable。

startup public Promise 因 cancel/deadline 结束后，underlying Promise 可以 late settle，但只允许下列处理：

| budget 结束时 pending stage | late fulfilled | late rejected / malformed | 后续阶段 |
|---|---|---|---|
| handshake | validate只用于安全分类后丢弃；Host无 cleanup Port | 丢弃，保持 primary cancel/timeout | identity/truth/lease=0 |
| lease acquire | 只对valid且exact绑定owner/key/holder的snapshot调用same-fence release一次 | malformed不猜fence、不release；reject丢弃 | migration/attach=0 |
| inspect/migrate | settle后调用已持有same lease release一次 | 同样release；cleanup failure不改primary | attach=0，不same-call replay |
| lease release | late success只标记internal cleanup完成 | 不发第二release | attach=0 |
| adapter attach | late valid exact attachment立即detach一次，永不入stack | malformed不调callable；reject按transfer Contract无lifecycle detach | 后续adapter/clock/publish=0 |

`failStartup()` 同步关 gate/publication token，并对已确认 stack 按反序调用每个 detach exact一次；每个 Promise 独立best-effort，一个pending/reject不阻止更早attachment开始cleanup。late current attachment是独立cleanup，不加入stack。primary startup error 一旦确定，cleanup error 永不覆盖它。

### 4.4 Runtime operation gate

- `begin` 只在 dynamic state=`ready` 调用 ITEM-04 `validateOperationRef`；`invalid` 映射 `RUNTIME_OPTIONS_INVALID`且 active set零变化。
- valid ref 以 exact tuple `(kind,id,revision)` 存储，不用 delimiter string；duplicate active tuple=`IDEMPOTENCY_CONFLICT`。
- frozen permit 的 `complete()` exact-once；第二次=`RUNTIME_FAILED`，不得删除同 ID 其他 revision。
- `starting/stopping/stopped/failed` 的 `begin` 均=`RUNTIME_NOT_READY`。shutdown关 gate 后，已接受 permit 仍可 complete 并唤醒 drain。

### 4.5 One total-budget shutdown

1. input exact `{deadlineMs}`，integer `1..300000`，无 signal；invalid 在状态变化前 `RUNTIME_OPTIONS_INVALID`。
2. 第一个 accepted call 原子 `ready→stopping` 并关 gate，保存 deadline 和唯一 Promise。同 deadline 并发/重放共享该 Promise/receipt identity；不同 deadline=`IDEMPOTENCY_CONFLICT`且不创建第二chain。
3. 同步取 shutdown-start clock；再对整个 `drain→sequential reverse detach→final clock` 调用 scheduler `race` exact一次。
4. detach 严格逐个反序；只有fulfilled value exact `undefined`算成功，reject或其他fulfilled value都记录 ID 并继续；pending 在总 deadline cut 终止等待，未开始的更早attachment不再启动。late detach settlement 不修改 receipt。
5. `storageFlushed=true` 当且仅当 gate drain 已确认且cut时无active/unconfirmed operation。Host storage是receipt-before-success，无JS flush buffer/额外flush command。
6. refs 按 `kind,id,revision` 排序，string用 UTF-16 code-unit `<`/`>`、revision numeric；IDs 同样 code-unit sort。所有数组/对象/clock fresh copied/deep-frozen。

partial receipt 唯一矩阵：

| Cut / final facts | state / errorCode | unfinished refs | incomplete adapter IDs | storageFlushed | completedAt |
|---|---|---|---|---|---|
| drain完成；全detach成功；start/final clock连续 | `stopped` / omitted | `[]` | `[]` | `true` | final accepted |
| deadline during drain | `failed / SHUTDOWN_TIMEOUT` | cut时active exact snapshot | 全部尚未确认detach成功的stack | `false` | last accepted |
| drain后ddeadline during one detach | `failed / SHUTDOWN_INCOMPLETE` | `[]` | earlier rejects + current pending + unstarted remaining | `true` | last accepted |
| one/more detach reject/malformed fulfillment，chain在deadline前结束 | `failed / SHUTDOWN_INCOMPLETE` | `[]` | exact rejected/malformed IDs | `true` | final accepted（若合法） |
| shutdown-start clock invalid | `failed / SHUTDOWN_INCOMPLETE` | 按drain事实 | 按detach事实 | 按drain事实 | final若相对ready连续则final，否则ready |
| final clock invalid/regress/fingerprint drift | `failed / SHUTDOWN_INCOMPLETE` | 按drain事实 | 按detach事实 | 按drain事实 | start若accepted则start，否则ready |

多重 failure 时 error 优先级 exact：`deadline during drain → SHUTDOWN_TIMEOUT`；其他 deadline、任一 clock incomplete 或任一 detach incomplete 均 `SHUTDOWN_INCOMPLETE`。优先级不会清空其他真实 partial facts。

### 4.6 Stable error/redaction

| 来源 | Exact mapping |
|---|---|
| public/preflight input | `RUNTIME_OPTIONS_INVALID` |
| accepted identity/manifest validator | 保持 exact accepted code |
| truth not ready/mismatch | `RUNTIME_CAPABILITY_UNAVAILABLE` |
| startup scheduler cancel/deadline | `RUNTIME_CANCELLED` / `RUNTIME_STARTUP_TIMEOUT` |
| known lease/migration Host error | 保持 central policy |
| raw handshake/Host rejection | `HOST_TRANSPORT_UNAVAILABLE` |
| malformed fulfilled Host response | `HOST_RESPONSE_INVALID` |
| raw adapter/lifecycle startup failure | `RUNTIME_FAILED` |
| shutdown drain deadline | receipt `SHUTDOWN_TIMEOUT` |
| detach/deadline-after-drain/clock incomplete | receipt `SHUTDOWN_INCOMPLETE` |

public error/receipt 不包含 App raw input、owner proof/attestation、Host raw manifest、adapter object、absolute path、secret/body/command payload、debug cause、exception text 或 scheduler internal object。

## 5. Contract

### CTR-ITEM-02-001

- **Surface：** public `createRuntime` / `Runtime`；internal `createRuntimeFactory` / lifecycle controller
- **输入 / 输出：** closed AppIdentity、Host、current-registry composition plan、owner-authored adapters、startup deadline/signal → one frozen ready Runtime + bound truth；owner/instance/registry/capability arrays/protocol 无第二输入
- **稳定错误：** `RUNTIME_OPTIONS_INVALID`、`RUNTIME_IDENTITY_REJECTED`、`RUNTIME_CANCELLED`、`RUNTIME_STARTUP_TIMEOUT`、`RUNTIME_FAILED`、`RUNTIME_CAPABILITY_UNAVAILABLE` 及 accepted Host/migration codes
- **Mock / 消费方：** typed synthetic scheduler/Host/adapters + accepted MemoryHost/Tauri-shaped Host；App composition、ITEM-27/30 consumers
- **版本：** SDK SemVer；input/startup order/identity authority/registry authority/namespace bytes/runtime type surface 变更均 breaking

### CTR-ITEM-02-006

- **Surface：** `Runtime.shutdown`、`RuntimeOperationGate`、`ShutdownReceipt`、internal controller
- **输入 / 输出：** closed deadline `1..300000` → single gate drain + one total budget + sequential reverse detach + schema-1 frozen stopped/failed discriminated receipt
- **稳定错误：** receipt `SHUTDOWN_TIMEOUT` / `SHUTDOWN_INCOMPLETE`；gate/call errors `RUNTIME_NOT_READY`、`IDEMPOTENCY_CONFLICT`、`RUNTIME_OPTIONS_INVALID`
- **Mock / 消费方：** virtual scheduler + synthetic attachments/Clock；Runtime App adapters and all operation-producing modules
- **版本：** receipt schema `1`；gate/deadline cut/partial fields/clock fallback/replay semantics 变更均 breaking

### CTR-ITEM-02-007

- **Surface：** lifecycle 对 accepted `createSchemaMigrationCoordinator` 的唯一 orchestration call
- **输入 / 输出：** identity-derived owner/namespace、target version、stable idempotency key、current lease fence → accepted no-op/migration receipt before lease release/attach
- **稳定错误：** accepted schema/lease errors exact保留；unknown transport safe-normalized；unknown outcome不在same call replay
- **Mock / 消费方：** accepted migration fixture/coordinator + typed Host double；Runtime startup、Tauri/MemoryHost conformance
- **版本：** migration schema `1`；preimage bytes、fence/takeover/replay/ordering semantics 变更需 Contract review

Host 拥有 prepared/applied/verified、current-fence takeover 与 durable idempotency；lifecycle 不执行 step 或同调用 replay。

### Behavior mapping

| ID | 本任务保持的可观察行为 |
|---|---|
| `BEH-ITEM-01-013` | current registry完整分区15 modules；required unavailable时Runtime后续side effect=0；optional missing只报告 |
| `BEH-ITEM-02-001` | exact startup chain；只发布完整ready Runtime |
| `BEH-ITEM-02-004` | already/later abort、one-total-budget deadline、late cleanup、shutdown partial matrix |
| `BEH-ITEM-02-011` | lifecycle/adapter/Host/scheduler raw cause 不进public error/receipt |
| `BEH-ITEM-02-016` | ready/shutdown reading只用唯一 Clock validation/continuity owner，无system fallback |

## 6. 行为与边界

### 6.1 Execution 解锁后唯一允许修改

```text
packages/sdk/src/composition/create-runtime.ts
packages/sdk/src/kernel/lifecycle.ts
packages/sdk/test/item-02/runtime-lifecycle.test.ts
```

只允许上述 exact 3 paths。当前 execution=`blocked`，三者都不得因本 WO 创建或修改。

### 6.2 禁止修改 / 越界

- `docs/**`、predecessor source/test/fixture、package entrypoint/manifest/lockfile/tsconfig/API Report/build/release script。
- MemoryHost/FaultHost/Tauri/Rust/consumer/domain source。
- 第四个 lifecycle fixture；expected 只来自 accepted ITEM-01/02 fixtures 或 focused test 中的手写 literal table。
- artifact/evidence/result/scratch/generated、dependency/vendor-in。
- Provider/Tool/network/filesystem/raw invoke/system clock/random/environment discovery、flush Port、second gate/registry/clock/scheduler 或 parallel attach。

## 7. 验收蓝图

### 7.1 Oracle ownership

- current-registry expected 只读 accepted `FX-ITEM-01-009`，migration expected 只读 accepted `FX-ITEM-02-005`。candidate 不生成 expected digest/truth/receipt。
- runtime test 可定义 typed synthetic Host/adapter/scheduler，但 call order、error code、refs、deadline cuts、IDs 必须是手写 literal oracle。
- handshake receipt必须用 accepted Host test helper/builder；不复制 manifest/digest algorithm。

### 7.2 Focused cases

| Case | Trigger | Exact assertions |
|---|---|---|
| `CASE-01` | outer/plan/startup/adapter closed-shape/order/fingerprint/capability mismatch | `RUNTIME_OPTIONS_INVALID`；scheduler/Host/clock/lease/migration/attach=0 |
| `CASE-02` | valid preflight + request builder | range/arrays exact accepted oracle；handshake exact 1 |
| `CASE-03` | handshake malformed/raw/identity binding failure | exact safe code；truth/lease/attach=0；no raw cause |
| `CASE-04` | current truth unavailable/mismatch | `RUNTIME_CAPABILITY_UNAVAILABLE`；lease/migration/attach=0 |
| `CASE-05` | schema already target | acquire→inspect/no-apply→release→attach；stable key匹配independent NUL oracle |
| `CASE-06` | forward migration | one coordinator call；owner/namespace/target/holder/TTL/fence/key exact |
| `CASE-07` | response loss/stale fence/step/release failure | 不发布；same-call无reacquire/replay/attach |
| `CASE-08` | later adapter rejects after earlier accepted | confirmed stack反序detach exact一次；primary safe error |
| `CASE-09` | timeout/cancel during each async startup stage then late settle | public finite settle；ready=0；late release/detach按matrix exact-once |
| `CASE-10` | happy path | exact call log/sequential attach/clock continuity/frozen Runtime/dynamic ready |
| `CASE-11` | invalid/duplicate refs、same ID two revisions、double complete | invalid零mutation；tuple独立；exact stable errors |
| `CASE-12` | shutdown starts then active work completes | gate first closes；drain后reverse detach；stopped frozen receipt |
| `CASE-13` | drain deadline with active refs | `SHUTDOWN_TIMEOUT`；exact sorted snapshot；storage false；其他partial facts不丢 |
| `CASE-14` | detach reject / non-`undefined` fulfillment / never settle | `SHUTDOWN_INCOMPLETE`；exact reverse attempts/incomplete IDs；finite settle |
| `CASE-15` | shutdown-start/final clock invalid/regress/drift | exact fallback matrix；completedAt=last continuous accepted reading |
| `CASE-16` | concurrent same deadline then different deadline | same Promise/receipt identity；different conflict；one chain |
| `CASE-17` | owner A/B same local IDs | owner/namespace isolation；no override/cross-owner state |
| `CASE-18` | honest MemoryHost and Tauri-shaped Host double | only PrologueHost/manifest/truth calls；no Host-kind branch/security overclaim |
| `CASE-19` | caller mutates inputs/results | commands/Runtime/truth/refs/receipt no alias |
| `CASE-20` | static source/export/diff scan | no duplicate owner/system clock/parallel attach/flush/allowlist-extra |

### 7.3 Definition of Done

- [x] 七项 source Contract 均已在唯一 authority docs 闭合，本页不含建议签名或待选矩阵。
- [ ] 页首六份 source 前置全部 accepted/done，第 2.2 节已核对 actual source。
- [ ] 三文件 allowlist 完成唯一 startup chain、single gate、reverse cleanup、late settlement guard 和 immutable Runtime/receipt。
- [ ] `CASE-01`～`CASE-20` 逐项有 independent assertion，accepted fixtures 只读，expected 不由 candidate 生成。
- [ ] focused Vitest、ES2024 strict TypeScript 与 scoped whitespace 全部 exit 0；无第四文件/package/docs/artifact 改动。

### 7.4 必跑命令

- **VAL-ITEM-02-015** `corepack pnpm exec vitest run packages/sdk/test/item-02/runtime-lifecycle.test.ts` (cwd `.`, timeout 180s, exit 0)
- **Scoped ES2024 strict TypeScript** `corepack pnpm exec tsc --noEmit --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/composition/create-runtime.ts packages/sdk/src/kernel/lifecycle.ts packages/sdk/test/item-02/runtime-lifecycle.test.ts` (cwd `.`, timeout 120s, exit 0)
- **Scoped whitespace** `git diff --check -- packages/sdk/src/composition/create-runtime.ts packages/sdk/src/kernel/lifecycle.ts packages/sdk/test/item-02/runtime-lifecycle.test.ts` (cwd `.`, timeout 30s, exit 0)

## 8. 失败与恢复

- execution 不是 `ready` 或第 2.2 节 accepted source 不完整：零产品/测试写入，报告 exact source predecessor。
- source path/symbol/signature 漂移：零产品写入，报告 `contract_review_required`；不在 allowlist 加 cast/duplicate validator/type/error/compatibility layer。
- preflight failure：Host/clock/lease/migration/adapter=0，无恢复状态。
- migration apply outcome unknown：当前 startup 失败且不 replay；新 Runtime 重新 handshake、取 current fence，以 same stable key 交 coordinator inspect/resume。
- attach/lease/migration late settle：只按第 4.3 节 cleanup，永不继续 stage 或 publish partial Runtime。
- shutdown timeout/detach/clock incomplete：返回 immutable partial receipt，terminal instance 不可 reopen/restart。
- cleanup failure 不改 primary error、durable receipt 或 partial facts；不后台 retry、换 idempotency key 或复用 failed instance。

## 9. 开工顺序

1. 等待页首六份 source 前置全部 accepted/done；未满足时保持零产品写入。
2. 维护者按第 2.2 节核对 actual source path/symbol/signature，只有 exact 一致时把 execution 改为 `ready`。
3. 执行者只读第 2.2 节 accepted source，先实现 closed preflight + one-total-budget startup，再实现 migration/attach/late cleanup，最后实现 gate/shutdown。
4. 在单个 focused test 中完成 `CASE-01`～`CASE-20`，不新建 fixture/helper product file。
5. 运行第 7.4 节全部命令，确认 actual patch 只有第 6.1 节三条 path。
6. 交付只报告改动文件、命令结果与未解 Contract 冲突；不生成额外结果目录。
