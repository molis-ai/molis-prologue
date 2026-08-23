# WO-ITEM-02-007 Runtime lifecycle 与 composition

> 本页是 ACT-ITEM-02-007 **父页**剩余 **ready Runtime `projectModule` 获取缝** 的唯一开工入口。**不得**新建 `007-A`。字母/revision 5 lifecycle 保持 accepted。实现者只读本页 leftover remaining unique、CTR-ITEM-02-021、已验收 `capabilityTruth.effectiveModules`。不得发明 `runtime.models` 属性、domain facade、`getCurrentStrategyRegistrySnapshot`、factory injection 或 `@prologue/sdk` 子路径。不得把 03-019 / 04-014 / 05-012 / 07-009 / 01-015 / 27-009 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-007` leftover `projectModule` |
| 设计修订 | `5` + leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover projectModule：model_only ready facadeBound=false；agent disabled；extra origin / unknown module RUNTIME_OPTIONS_INVALID Host+0；shutdown 后 RUNTIME_NOT_READY；focused 30/30；isolated tsc 0；ARCHITECTURE_VALID；无 `007-A`；未占用 `FX-ITEM-02-017`～`021` |
| 优先级 / Milestone | `P0` / `M2` |
| 迁移分类 | `全新实现`；不复制 Adeptify 源码；vendor copy=`0` |

## leftover（007 剩余 unique：ready Runtime `projectModule`）

**2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；冻 projectModule）：** wrapping leftover-pin finalize / `capabilityTruth.effectiveModules` 当 `@prologue/sdk/model` **过薄**。Architecture §12 `runtime.models` 属性与 ITEM-03 `ModelRuntimeApi` **诚实 out of scope**。**剩余 unique 现可独立观察：** ready Runtime 没有模块获取缝；`BLOCK-03-019-02` / `BLOCK-04-014-A-02` 要 ITEM-02 冻结一种 exact acquisition，且未装配模块必须 `CAPABILITY_UNAVAILABLE` 零效果。本 leftover 领取闭集 `projectModule`。禁止 `007-A`。

**本轮领取：**

```text
ready Runtime.projectModule({ schemaVersion:1, module })
→ 查 capabilityTruth.effectiveModules 该行
→ unavailable → { schemaVersion:1, module, status:"unavailable", reasonCode }
→ disabled → { schemaVersion:1, module, status:"disabled" }
→ ready → { schemaVersion:1, module, status:"ready", facadeBound:false }
→ extra origin/path/fetch/Date / 未知 module / schemaVersion≠1
   → RUNTIME_OPTIONS_INVALID；Host call 增量=0
→ state≠ready（含 shutdown 后）→ RUNTIME_NOT_READY
```

- factory / Runtime 既有五键保持：`identity` / `state` / `hostCapabilities` / `capabilityTruth` / `shutdown`。本 leftover 只 **追加** `projectModule`。
- `module` 必须是 `RuntimeModuleId` 十五字面之一。
- `reasonCode` 原样上收 `MODULE_IMPLEMENTATION_UNAVAILABLE` | `HOST_CAPABILITY_MISSING`。不发明第四 reason。
- `status:"ready"` **不得**返回 domain facade。`facadeBound` leftover-pin `false`。绑定 `ModelRuntimeApi` / `runtime.models` 归 03-019 / 04-014 / ITEM-01。
- 禁止 `Date` / `fetch` / `origin` / `path`。禁止改 Host command / ACL。禁止 `007-A`。
- current 15-row all-unavailable getter 仍使 `createRuntime` 在 truth 阶段 `RUNTIME_CAPABILITY_UNAVAILABLE`（01-011）；本 leftover 不改该门。可观察路径是已 ready Runtime（synthetic implemented registry 或未来 ITEM-01 implemented cut）。

**CTR-ITEM-02-021。** fixture `FX-ITEM-02-022`。不得占用 `FX-ITEM-02-017`～`021`。

允许修改：

```text
packages/sdk/src/composition/runtime-contract.ts
packages/sdk/src/kernel/lifecycle.ts
packages/sdk/test/item-02/runtime-lifecycle.test.ts
packages/sdk/test/item-02/runtime-source-contract.test.ts
packages/sdk/test/fixtures/item-02/runtime-module-projection.v1.json
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-007.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/README.md
```

禁止改 create-runtime 启动链、capability-presets current getter、package/API Report、Host crate。不得新建 `007-A`。数字字面不得下划线。

### leftover 验收

`runtime-module-projection.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-02-022",contractVersion:1,cases:[...]}`。至少：

1. synthetic `model_only` ready：`module:"model"` → `status:"ready"`, `facadeBound:false`；Host call 增量=0
2. 同 Runtime `module:"agent"` → `status:"disabled"`
3. extra `origin` → `RUNTIME_OPTIONS_INVALID`
4. `module:"not-a-module"` → `RUNTIME_OPTIONS_INVALID`
5. shutdown 后再调 → `RUNTIME_NOT_READY`

`runtime-source-contract.test.ts` CASE-01 增加 exported type `RuntimeModuleProjectionV1`。CASE-20 仍只有 `createRuntime` / `createRuntimeFactory` / `createRuntimeLifecycleController`。

VAL：focused `runtime-lifecycle.test.ts` + `runtime-source-contract.test.ts`；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`。

---

> revision 5已完成实现、验收与fresh scoped review；accepted结果保持plan/catalog/real-Host migration authority、adapter snapshot与injected-seam accounting不变。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-007` |
| 设计修订 | `5` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 迁移分类 | `借鉴 + 全新实现`；不复制 Adeptify 源码 |
| 冻结设计基线 | `WO-ITEM-01-011` revision `3` + `WO-ITEM-01-011-A` revision `1`（均accepted）；ITEM-02 plan `1.0.0-rc.28`、contract `1.0.0-rc.30`、behavior `1.0.0-rc.26`；ITEM-04 plan `1.0.0-rc.13`、contract `1.0.0-rc.13`、behavior `1.0.0-rc.14`；`WO-ITEM-02-006-A` revision `2`、`WO-ITEM-02-006-B/006-C` revision `1` |
| 已验收 source 前置 | `WO-ITEM-01-011/011-A`、`WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-002-A/B/C`、`WO-ITEM-02-003/004/005/006/006-A/006-B/006-C`、`WO-ITEM-04-003-A` |
| execution 前置 | 全部已满足；`WO-ITEM-02-006-C done / accepted`，fresh correction review Blocker/P1/P2=`0/0/0` |
| 主链路 ready depth | 本页已`done / accepted`，不再计入ready buffer |

## 0. Fresh readiness audit 与最小纠偏

### 0.1 已冻结的 lifecycle 不变项

- Runtime 只有一条启动链：`closed preflight → handshake → identity → current-registry truth → migration lease/fence → ordered attach → ready`。
- capability truth 必须在 lease、migration 与 attach 前完成；`ready=false` 时后三者调用数均为零。
- owner 只来自 current verified Host identity；public input 没有 owner/principal/subject/instance/proof/registry/capability-array/protocol override。
- Runtime 只有一张 operation gate、一张 attachment stack、一个 dynamic state 和一条 shutdown chain。
- scheduler 只决定 JS 停止等待的时刻，不取消或授权 Host mutation；Host Clock 只产生可验证 receipt time，不是 budget scheduler。
- lifecycle 不按 MemoryHost/Tauri/custom Host 分支，不将 Mock 测试升级为 authentication、Keychain、SQLite、sandbox、crash 或 multi-process 证据。

### 0.2 Accepted source audit

| 输入 | 唯一 source owner / action | Exact accepted Contract | 当前 fact |
|---|---|---|---|
| Runtime public/source types | `packages/sdk/src/composition/runtime-contract.ts` / `ACT-ITEM-02-006-A` | 恰好 source-export `RuntimeState`、`Runtime`、`RuntimeAdapter`、`RuntimeOperationGate`、`RuntimeAdapterAttachment`、`ShutdownReceipt`；`create-runtime.ts` 只 source-export `createRuntime` + internal factory，`lifecycle.ts` 只 source-export internal controller | accepted at `70aa7c1` |
| Handshake request / protocol / migration bytes | `packages/sdk/src/host/manifest.ts` / `ACT-ITEM-02-002-B` | `createRuntimeHostHandshakeRequest({app,requiredCapabilities,optionalCapabilities})`；current range exact `[1.0,1.0]`；migration preimage为 domain UTF-8 bytes + **single byte `0x00`** + fixed-order canonical JSON UTF-8 bytes | accepted；request/receipt/digest helper source存在 |
| Current-registry getter/truth | `capability-presets.ts` + `capability-truth.ts` / accepted `ACT-ITEM-01-011` | getter返回15-row current registry；truth wrapper在accepted Host manifest后重验plan并投影truth | accepted；current descriptors仍全unavailable |
| pre-Host plan authority | `capability-truth.ts` / accepted `ACT-ITEM-01-011-A` | package-internal `validateRuntimeCompositionPlan({compositionPlan,moduleRegistry})`复用唯一private `cloneRegistryCandidate/parsePlan`，返回copied/deep-frozen plan，不进package/public/API Report | `done/accepted`；actual symbol/signature/public boundary已fresh核对 |
| default production migration catalog | `schema-migration.ts` / accepted `ACT-ITEM-02-006-B` | package-internal `getCurrentRuntimeMigrationCatalog()`返回fresh/frozen exact one row `runtime-schema.compat-epoch:0-1 (0→1)`，fixture/`[]`/目录发现不是producer | `done/accepted`；actual getter/row/public boundary已fresh核对 |
| real Host migration alignment | Rust storage/Tauri/adapter exact six files / accepted `ACT-ITEM-02-006-C` | target receipt、exact `runtime-schema` lease、fence-independent fingerprint、conflict→current-fence→relation replay order | `done/accepted`；fresh correction review Blocker/P1/P2=`0/0/0` |
| Startup signal / total budget | `packages/sdk/src/kernel/lifecycle-scheduler.ts` / `ACT-ITEM-02-006-A` | `race({phase,deadlineMs,signal?,operation})` 返回 closed `completed/failed/deadline/cancelled`；每条 startup 和 shutdown 各调用 exact 一次；already-aborted startup 在 thunk 前 `cancelled` | accepted at `70aa7c1` |
| Clock validation / continuity | `packages/sdk/src/kernel/clock.ts` / `ACT-ITEM-02-002-C` | `validateClockReading(input)` 与 `assertClockContinuity({previous,current})` 唯一 internal source owner | accepted |
| Operation ref validation | `packages/sdk/src/session/domain/operation-ref.ts` / `ACT-ITEM-04-003-A` | non-throwing `validateOperationRef(input)` 返回 frozen `valid(ref)/invalid`；ID regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`、UTF-8 1..256 bytes、revision `1..2147483647`且拒绝 `-0` | accepted |
| Late settlement / shutdown partial receipt | ITEM-02 `contract.md` + `behavior.md` / `ACT-ITEM-02-007` | adapter ownership transfer、startup late-stage cleanup、one-total-budget shutdown、clock fallback、receipt discriminated union 与 partial-fact/error-priority matrix均已在 authority docs 固定 | 设计已闭合；无额外 source owner |

`WO-ITEM-01-011-A`、`WO-ITEM-02-006-B/006-C`均已`done/accepted`，本revision没有未满足的execution前置。执行者仍不得在本WO中替换owner、复制validator/type/scheduler/catalog，或用测试helper/fixture充当accepted source。

### 0.3 Exact factory/controller dependencies

`createRuntimeFactory` 是 `create-runtime.ts` 的 internal test seam，package 不导出；dependency keys exact 为：

```ts
createRuntimeFactory({
  validateAppIdentity,
  createRuntimeHostHandshakeRequest,
  validateHostHandshakeReceipt,
  finalizeRuntimeIdentity,
  getCurrentRuntimeModuleRegistrySnapshot,
  validateRuntimeCompositionPlan,
  createCurrentRuntimeCapabilityTruth,
  createSchemaMigrationCoordinator,
  createRuntimeLifecycleController,
  validateClockReading,
  assertClockContinuity,
  validateOperationRef,
  getCurrentRuntimeMigrationCatalog,
  lifecycleScheduler,
})
```

`validateRuntimeCompositionPlan` exact shape为：

```ts
declare function validateRuntimeCompositionPlan(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
}>): Readonly<RuntimeCompositionPlan>;
```

它由`capability-truth.ts`唯一source-export且package不导出：closed outer→同一registry validator→private `parsePlan`，完整验证registry/plan digest、15-row partition、dependency closure及merged requirements并返回copied/deep-frozen plan。`getCurrentRuntimeMigrationCatalog` exact shape为：

```ts
declare function getCurrentRuntimeMigrationCatalog(): readonly Readonly<{
  stepId: string;
  fromVersion: number;
  toVersion: number;
}>[];
```

它由`schema-migration.ts`唯一source-export且package不导出，返回source-owned copied/deep-frozen exact one row `runtime-schema.compat-epoch:0-1 (0→1)`；不得读取fixture/filesystem/environment或返回`[]`规避empty namespace `0→target>=1`。

factory 不接受 registry/capability arrays/protocol range/第二 clock/ref grammar或raw catalog value。controller exact shape 为：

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

上述14个dependency keys均已有accepted authority source；`createRuntimeFactory`对每个function使用该source export的exact `typeof`，`lifecycleScheduler` exact实现`RuntimeLifecycleScheduler`，返回`typeof createRuntime`。controller factory只接收上述exact six-key input，复制/capture preflight已验证的adapter order并保留唯一Host/scheduler/validator authority；不发现global/package fallback。

exact-once/zero-call验收只统计本WO两个产品文件对这14个factory-injected references的direct call，并按stage reached断言：authority wrapper内部复用的validator/getter不计为lifecycle第二次调用；coordinator/controller factory与其returned methods分开计数；`scheduler.race`在startup/shutdown链各自到达时一次；clock/ref validator按ready/shutdown/gate实际直接调用计数。测试必须wrap injected references，不patch authority modules，不得简化为“每个key对每次createRuntime均exact一次”。

`ShutdownReceipt` 必须使用 `runtime-contract.ts` 的 discriminated union：`state="stopped"` 禁止 `errorCode`；`state="failed"` 必须有 `SHUTDOWN_TIMEOUT | SHUTDOWN_INCOMPLETE`。

### 0.4 Current 与 synthetic claim 边界

- accepted current registry 15行全部`availability="unavailable"`、无fingerprint/dependency/Host requirements；default `createRuntime`目前不存在production happy path或可匹配的implemented adapter set，因而在Host前稳定`RUNTIME_OPTIONS_INVALID`且后续调用=0；不能用fixture-module fingerprint或Host extra capability升级availability。
- `CASE-10`完整happy lifecycle只允许通过internal `createRuntimeFactory`显式注入synthetic implemented registry getter、与其绑定的plan validator/truth evaluator及synthetic catalog getter；该case只证明编排/状态机，不证明current production module或migration availability。
- default factory只验收honest fail-closed与Host/lease/migration/attach side-effect边界；MemoryHost/Tauri-shaped double不改变registry/catalog authority。

### 0.5 Adeptify 迁移边界

- 只借鉴 Host handshake required/optional fail-closed、持久操作不确定时不自动重发、以及 ready 前不暴露可消费能力的局部不变量。
- one-total-budget scheduler、startup late-settlement 矩阵、adapter ownership transfer、单一 operation gate、shutdown partial receipt 与 migration higher-fence takeover 均为全新实现。
- 不得迁入 Adeptify 的分阶段 model-call timeout/retry、timeout 后 abort Host work、可重入 handshake、void shutdown 或多个 `writeTail/startTail` 当作本 Contract 的 scheduler/gate。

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

- plan validator与production catalog两项旧authority blocker已由`WO-ITEM-01-011-A`与`WO-ITEM-02-006-B` `done/accepted`；actual source symbol/signature/row/public boundary已fresh核对。
- revision 5已冻结adapter exact metadata/callable snapshot与14个injected seam的lifecycle direct-call计数语义，因此design=`ready`。
- `WO-ITEM-02-006-C`已`done/accepted`，fresh correction review Blocker/P1/P2=`0/0/0`；因此execution=`ready`，本WO是ready buffer队首，可由fresh writer只在三条产品/测试allowlist path内开工。

### 2.2 唯一 accepted source cut

| Owner / action | Accepted path | Exact read-only symbols / facts |
|---|---|---|
| ACT-ITEM-02-001/002-D | `packages/sdk/src/kernel/identity.ts` | `validateAppIdentity`、`finalizeRuntimeIdentity`、`ExactRef`、`OwnerScope` 与 identity types |
| ACT-ITEM-02-001 | `packages/sdk/src/kernel/sha256.ts` | `sha256Digest`；stable migration id 的唯一 sync browser-safe SHA source |
| ACT-ITEM-02-002/002-A/002-D | `packages/sdk/src/host/contract.ts` | Host/handshake/lease/clock/schema types；`ExactRef` / `OwnerScope` 只保留 type-only compatibility re-export，不是 declaration owner |
| ACT-ITEM-02-002-E | `packages/sdk/src/kernel/runtime-error.ts` | `RuntimeHostError` types 与 `createRuntimeHostError` 的唯一 implementation/policy owner；`host/errors.ts` 只是 compatibility re-export |
| ACT-ITEM-02-002-B | `packages/sdk/src/host/manifest.ts` | product消费`createRuntimeHostHandshakeRequest`、`validateHostHandshakeReceipt`；test oracle可只读internal `deriveHostManifestDigest`、`deriveHostNegotiatedDigest`，四者都不在package public surface |
| ACT-ITEM-02-002-C | `packages/sdk/src/kernel/clock.ts` | `validateClockReading`、`assertClockContinuity` |
| ACT-ITEM-01-011 | `packages/sdk/src/composition/capability-presets.ts` | `getCurrentRuntimeModuleRegistrySnapshot`、registry/plan types |
| accepted ACT-ITEM-01-011/011-A | `packages/sdk/src/composition/capability-truth.ts` | `createCurrentRuntimeCapabilityTruth`、truth receipt type与exact `validateRuntimeCompositionPlan`；后者复用该文件private `cloneRegistryCandidate/parsePlan`，不进package public surface |
| ACT-ITEM-01-011 | `packages/sdk/test/fixtures/item-01/capability-preset-matrix-v1.json` | 15-row current registry/plan/truth literal oracle |
| accepted ACT-ITEM-02-006/006-B | `packages/sdk/src/storage/schema-migration.ts` | `createSchemaMigrationCoordinator`与exact `getCurrentRuntimeMigrationCatalog`；production catalog只含`runtime-schema.compat-epoch:0-1 (0→1)` fresh/frozen row，不得用fixture/`[]` |
| ACT-ITEM-02-006 | `packages/sdk/test/fixtures/item-02/migration-matrix-v1.json` | namespace/path/resume literal oracle |
| accepted ACT-ITEM-02-006-C | Rust storage/Tauri/adapter exact six-file source cut | real Host schema apply target receipt、canonical `runtime-schema` lease、fence-independent operation fingerprint、current-fence replay authorization与retained relation验证；legacy fence-bound row只fail closed、不adopt |
| ACT-ITEM-02-006-A | `packages/sdk/src/composition/runtime-contract.ts` | 六个 exact Runtime source types |
| ACT-ITEM-02-006-A | `packages/sdk/src/kernel/lifecycle-scheduler.ts` | exact scheduler outcome/interface/factory |
| ACT-ITEM-04-003-A | `packages/sdk/src/session/domain/operation-ref.ts` | `validateOperationRef` + `OperationRefValidationResult` |

`atomic-store.ts`、`journal-store.ts`、`lease-store.ts` 和 `secure-content.ts` 是传递前置；本任务不 deep-import 这些 kernel。所有 lease/migration 访问只通过 injected `PrologueHost` 和 accepted coordinator。

Runtime error mapping 必须直接 value-import `kernel/runtime-error.ts` 的唯一 factory；`host/errors.ts` 不是 lifecycle authority，也不为 `createRuntimeFactory` 增加额外 dependency key。exact 14-key factory以plan validator与catalog getter取代旧raw catalog value（`13 + validator - migrationCatalog + catalogGetter = 14`），不建立第二error/registry/clock owner。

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
3. `getCurrentRuntimeModuleRegistrySnapshot()` exact一次；随后`validateRuntimeCompositionPlan({compositionPlan,moduleRegistry:snapshot})` exact一次，完整验证plan closed shape、registry/plan digest、15-row partition、dependency closure与merged Host requirements，并只保留其copied/frozen返回值。只比`moduleRegistryDigest`不合格；ITEM-02不得复制private `parsePlan`或digest算法。
4. startup exact `{deadlineMs}` 或 `{deadlineMs,signal}`；deadline integer `1..300000`，signal 是真实 `AbortSignal` 或缺省，already-aborted 允许通过 preflight。
5. adapter array dense/closed，module order/length exact等于validated plan；每项必须是plain closed object，own enumerable data keys恰好`module,adapterId,version,fingerprint,requiredCapabilities,attach`且无symbol/accessor/inherited/extra/missing key。`adapterId`必须是UTF-8 `1..256` bytes并匹配`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`version`复用App version的UTF-8 `1..64` bytes canonical SemVer 2.0.0语义，但在本文件局部验证且不新增dependency key/private helper import。requested descriptor必须implemented，module/adapterId unique，fingerprint与requiredCapabilities byte-equivalent等于current descriptor。preflight复制并deep-freeze metadata/capability snapshots，并安全capture+bind own `attach`到原adapter receiver；此后caller mutation不得改变order、callable identity或调用receiver。current production registry 15行全unavailable，因此default path不得伪造happy adapter set；synthetic happy只走internal factory injection。
6. Host 只按 accepted `PrologueHost` Contract 验证/capture本链所需 `handshake`、`leaseStore.acquire/release`、`schema`、`clock.now`；允许 MemoryHost/Tauri/custom Host 的合法 subtype metadata，不用“exact Host outer object”拒绝它们。
7. 任何 mismatch 统一 `RUNTIME_OPTIONS_INVALID`，scheduler/handshake/clock/lease/migration/attach 均为 0。

### 4.2 One total-budget startup

preflight 完成后对整条 startup async chain 调用 `lifecycleScheduler.race` exact一次：

1. 用preflight validator返回plan的两组 capability arrays 调用唯一 request builder，然后 handshake exact一次。
2. 验证 receipt 后才 finalize identity；再调用 `createCurrentRuntimeCapabilityTruth({compositionPlan,hostManifest})` exact一次。
3. truth必须 ready、digest 绑定完整且 requested adapter/fingerprint exact；否则 `RUNTIME_CAPABILITY_UNAVAILABLE`，lease/migration/attach=0。
4. owner exact `{appId,ownerSubjectId}`，lease key exact `runtime-schema`，holder exact `runtimeInstanceId`，TTL exact startup deadline。
5. migration target exact `dataCompatibilityVersion`；factory只调用injected `getCurrentRuntimeMigrationCatalog()`取得source-owned catalog并交给coordinator，default getter不得读取fixture/环境/filesystem或返回`[]`。stable id bytes为 `UTF8("prologue-runtime-schema-migration-v1") + byte 0x00 + UTF8(canonical JSON)`；JSON key order exact `namespace,targetVersion`、无空白。
6. migration成功后验证并 release same owner/key/holder/fence；release accepted 后才 attach。
7. adapter按plan次序调用preflight已capture/bind的`attach`并串行等待。resolved attachment必须是plain closed object，own enumerable data keys恰好`module,adapterId,fingerprint,detach`；只对重叠metadata `module/adapterId/fingerprint`与preflight snapshot做exact比较。合法后立即capture+bind own `detach`到原attachment receiver，再把copied/frozen metadata与bound cleanup target记入stack；caller后续mutation不得改变cleanup target。
8. 最后取一次 `host.clock.now()`，依次 `validateClockReading`、`assertClockContinuity({previous:clockBaseline,current:readyAt})`，再 publish ready。

scheduler `cancelled/deadline` 分别映射 `RUNTIME_CANCELLED/RUNTIME_STARTUP_TIMEOUT`；`failed` 依 stage 和 central policy 安全映射。lifecycle 不读 exception name/message/stack。任何 failure 使 controller 永久 `failed`、gate closed、publication token invalid。

### 4.3 Adapter ownership transfer 与 startup late settlement

transfer Contract exact 为：preflight安全capture+bind own `attach`，attach resolve一个exact valid attachment并安全capture+bind own `detach`时，detach ownership才从adapter转给lifecycle；reject保证adapter自己已维持/恢复unattached；pending时ownership仍属于adapter。malformed resolved value不调用其不可信callable；合法attachment只比较重叠metadata `module/adapterId/fingerprint`，不要求它重复adapter-only `version/requiredCapabilities/attach`字段。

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

### 6.1 唯一允许修改

```text
packages/sdk/src/composition/create-runtime.ts
packages/sdk/src/kernel/lifecycle.ts
packages/sdk/test/item-02/runtime-lifecycle.test.ts
```

只允许上述exact 3 paths；execution=`ready`不扩大allowlist，也不授权修改任何owner source、fixture或docs。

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
- handshake receipt必须只读accepted internal `host/manifest.ts#deriveHostManifestDigest`与`deriveHostNegotiatedDigest`构造，不复制manifest/negotiation digest算法；这两个helper仅是test oracle dependency，不进入product import或public package surface。
- default/current cases只断言15-row all-unavailable下的honest deny与side-effect=0；`CASE-10`及forward migration/attach happy使用internal factory显式注入synthetic implemented registry getter、对应plan validator/truth evaluator与synthetic catalog getter，且必须在case名称/claim中标注`synthetic`。

### 7.2 Focused cases

| Case | Trigger | Exact assertions |
|---|---|---|
| `CASE-01` | outer/plan/startup/adapter closed-shape/order/fingerprint/capability mismatch；adapterId UTF-8/regex、version canonical SemVer、own callable或extra/accessor错误；plan registry digest相同但partition/requirements/planDigest drift | unique ITEM-01 plan validator或本WO adapter boundary拒绝并归一`RUNTIME_OPTIONS_INVALID`；scheduler/Host/clock/lease/migration/attach=0；无lifecycle-local plan parser |
| `CASE-02` | valid preflight + request builder | range/arrays exact accepted oracle；handshake exact 1 |
| `CASE-03` | handshake malformed/raw/identity binding failure | exact safe code；truth/lease/attach=0；no raw cause |
| `CASE-04` | synthetic implemented registry或future current implemented descriptor通过preflight，Host gap使truth unavailable/mismatch | `RUNTIME_CAPABILITY_UNAVAILABLE`；lease/migration/attach=0；现有all-unavailable current cut另在CASE-01证明pre-Host `RUNTIME_OPTIONS_INVALID`/Host=0 |
| `CASE-05` | synthetic catalog + schema already target | acquire→inspect/no-apply→release→attach；stable key匹配independent NUL oracle |
| `CASE-06` | synthetic catalog + forward migration | one coordinator call；owner/namespace/target/holder/TTL/fence/key exact；default getter另有source/row oracle且不读fixture |
| `CASE-07` | response loss/stale fence/step/release failure | 不发布；same-call无reacquire/replay/attach |
| `CASE-08` | later adapter rejects after earlier accepted | confirmed stack反序detach exact一次；primary safe error |
| `CASE-09` | timeout/cancel during each async startup stage then late settle | public finite settle；ready=0；late release/detach按matrix exact-once |
| `CASE-10` | internal factory注入synthetic implemented registry/validator/truth/catalog的happy path | exact 14-key injected-reference direct-call log、sequential attach/clock continuity/frozen Runtime/dynamic ready；wrapper内部验证不重复计数，factory call与returned method call分开；明确不声称default/current production happy |
| `CASE-11` | invalid/duplicate refs、same ID two revisions、double complete | invalid零mutation；tuple独立；exact stable errors |
| `CASE-12` | shutdown starts then active work completes | gate first closes；drain后reverse detach；stopped frozen receipt |
| `CASE-13` | drain deadline with active refs | `SHUTDOWN_TIMEOUT`；exact sorted snapshot；storage false；其他partial facts不丢 |
| `CASE-14` | detach reject / non-`undefined` fulfillment / never settle | `SHUTDOWN_INCOMPLETE`；exact reverse attempts/incomplete IDs；finite settle |
| `CASE-15` | shutdown-start/final clock invalid/regress/drift | exact fallback matrix；completedAt=last continuous accepted reading |
| `CASE-16` | concurrent same deadline then different deadline | same Promise/receipt identity；different conflict；one chain |
| `CASE-17` | owner A/B same local IDs | owner/namespace isolation；no override/cross-owner state |
| `CASE-18` | honest MemoryHost and Tauri-shaped Host double；current default与synthetic factory分开 | only PrologueHost/manifest/truth calls；no Host-kind branch/security overclaim；Host shape不升级current registry/catalog authority |
| `CASE-19` | preflight/attach后caller mutation adapter metadata/capabilities/attach receiver或attachment metadata/detach receiver，以及其他inputs/results | copied/deep-frozen snapshots、captured/bound callable identity与cleanup target均不变；commands/Runtime/truth/refs/receipt no alias |
| `CASE-20` | static source/export/diff scan | no duplicate owner/system clock/parallel attach/flush/allowlist-extra |

### 7.3 Definition of Done

- [x] ITEM-01 `validateRuntimeCompositionPlan` amendment已accepted；actual symbol/shape复用private parser且无public export。
- [x] ITEM-02 `getCurrentRuntimeMigrationCatalog` amendment已accepted；exact production row/Host语义冻结且empty namespace `0→1`可解释；无fixture/`[]`替代。
- [x] ITEM-02 `WO-ITEM-02-006-C`已`done/accepted`；real Host migration alignment与fresh correction review `0/0/0`已核对。
- [x] 第2.2节source cut已与actual source exact核对，design/execution=`ready/ready`。
- [x] 三文件 allowlist 完成唯一 startup chain、single gate、reverse cleanup、late settlement guard 和 immutable Runtime/receipt。
- [x] `CASE-01`～`CASE-20` 逐项有 independent assertion，accepted fixtures 只读，expected 不由 candidate 生成。
- [x] focused Vitest、ES2024 strict TypeScript 与 scoped whitespace 全部 exit 0；无第四文件/package/docs/artifact 改动。

### 7.4 必跑命令

- **VAL-ITEM-02-015** `corepack pnpm exec vitest run packages/sdk/test/item-02/runtime-lifecycle.test.ts` (cwd `.`, timeout 180s, exit 0)
- **Scoped ES2024 strict TypeScript** `corepack pnpm exec tsc --noEmit --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/composition/create-runtime.ts packages/sdk/src/kernel/lifecycle.ts packages/sdk/test/item-02/runtime-lifecycle.test.ts` (cwd `.`, timeout 120s, exit 0)
- **Scoped whitespace** `git diff --check -- packages/sdk/src/composition/create-runtime.ts packages/sdk/src/kernel/lifecycle.ts packages/sdk/test/item-02/runtime-lifecycle.test.ts` (cwd `.`, timeout 30s, exit 0)

## 8. 失败与恢复

- 页首不是`ready/ready`或第2.2节accepted source发生漂移：零产品/测试写入并精确报告缺失/漂移项。
- source path/symbol/signature 漂移：零产品写入，报告 `contract_review_required`；不在 allowlist 加 cast/duplicate validator/type/error/compatibility layer。
- migration catalog或real Host migration authority回退/缺失：不读取`migration-matrix-v1.json`作为production input，不用`[]`、硬编码test rows或Host `current==target`假设跳过；停止并报告`contract_review_required`。
- preflight failure：Host/clock/lease/migration/adapter=0，无恢复状态。
- migration apply outcome unknown：当前 startup 失败且不 replay；新 Runtime 重新 handshake、取 current fence，以 same stable key 交 coordinator inspect/resume。
- attach/lease/migration late settle：只按第 4.3 节 cleanup，永不继续 stage 或 publish partial Runtime。
- shutdown timeout/detach/clock incomplete：返回 immutable partial receipt，terminal instance 不可 reopen/restart。
- cleanup failure 不改 primary error、durable receipt 或 partial facts；不后台 retry、换 idempotency key 或复用 failed instance。

## 9. 开工顺序

1. fresh writer先确认页首`ready/ready`，并只读第2.2节核对`WO-ITEM-01-011-A`、`WO-ITEM-02-006-B/006-C` accepted source cut仍exact一致；若漂移则零写入报告`contract_review_required`。
2. 先实现closed preflight + one-total-budget startup，再实现migration/attach/late cleanup，最后实现gate/shutdown；全程只修改第6.1节三条path。
3. 在单个focused test中完成`CASE-01`～`CASE-20`，不新建fixture/helper product file；CASE-10显式synthetic。
4. 运行第7.4节全部命令，确认actual patch只有第6.1节三条path。
5. 交付只报告改动文件、命令结果与未解Contract冲突；不生成额外结果目录。
