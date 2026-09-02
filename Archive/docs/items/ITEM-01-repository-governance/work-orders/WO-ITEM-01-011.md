# WO-ITEM-01-011 技术任务书

> 这是本 Work Order 的唯一开工入口。实现者只需阅读本文件以及下文明确列出的代码/前置产物；不得自行拼接其他治理文档来猜需求。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-011` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 迁移分类 | `借鉴`（Adeptify Host handshake fail-closed）+ `全新实现`（preset/registry/truth）；不复制源码 |

**实现验收：** exact 四文件已完成；`VAL-ITEM-01-014A` 34/34、`VAL-ITEM-01-014B`、source/public boundary 与 scoped diff 均通过。fresh scoped review 为 Blocker/P1=`0/0`；唯一非阻塞 P2 是 truth 通过 source-internal resolver 复用 registry validation 的未来维护耦合，留作 later，不改变本 revision Contract。

## 1. 功能与目标

App 只需选择一个有名字的 capability preset 并声明少量 override，就能得到可解释、可复现且诚实反映 Host 支持情况的 composition plan 与 capability truth。

**本次交付：** 交付 deterministic capability preset composition plan 与 accepted Host manifest 上的 pure truth receipt；descriptor或required Host capability缺失时 evaluator仍返回完整`ready=false` receipt。真实Runtime拒绝、`RUNTIME_CAPABILITY_UNAVAILABLE`与adapter/effect零调用由后继ITEM-02 lifecycle交付，不在本四文件切片内提前证明。

## 2. 必要背景与系统边界

package 入口已冻结，但 starter、App adapter、strategy registry 和真实消费者都需要先共享同一套 preset 解析与 Host truth，避免各自创建第二套 Runtime 组装逻辑。

**系统位置：** 本任务位于公开 RuntimePresetRequest 与 ITEM-02 Runtime/Host composition 之间；它把 public preset/override 与 internal owner-authored module registry 解析为 plan，再把 accepted Host manifest 投影为 truth；它不执行 Provider、Host、Policy、存储或领域逻辑。

**上游已冻结事实**

- WO-ITEM-01-002 已接受 package specifier 与 package identity，是 composition 文件可被公开入口消费的基础。
- CTR-ITEM-02-001/002 定义 Runtime composition 与 Host capability handshake 的唯一边界；Host 是 environment capability truth authority，module registry 则只来自 source-binding 与各 module owner accepted descriptor。
- BEH-ITEM-01-013 要求 preset expansion 与 Host truth byte-stable，并明确 required unavailable 时 ready=0。
- current accepted release cut 只有 root `@prologue/sdk` implemented；本任务对应的 15 个领域 subpath 均未绑定 accepted owner facade，因此 current registry 必须逐行显式 unavailable，不能把未来模块或 synthetic fixture 提前标为 implemented。

**实现期只读输入**

- `docs/items/ITEM-01-repository-governance/contract.md` version `1.0.0-rc.29` 的 `CTR-ITEM-01-006` 与 `behavior.md` version `1.0.0-rc.23` 的 `BEH-ITEM-01-013` 是本切片的Item Contract implementation input；所需稳定内容已逐字冻结到本页第4～7节，implementer不得再拼接其他Item文档补洞。version/ID不符即`precondition_failed`零产品写入。
- tracked `packages/sdk/src/host/contract.ts`、`packages/sdk/src/host/manifest.ts`：分别唯一拥有`HostCapabilityRequest/HostCapabilityManifest`和`validateHostManifest`/current known command map；不得修改或复制第二套Host validator。
- tracked `packages/sdk/src/kernel/sha256.ts`：两个composition文件必须source-import`sha256Digest`并对`TextEncoder`bytes计算三类semantic digest；不得依赖当前untracked `packages/sdk/src/kernel/canonical-json.ts`，不得增加Node/Web Crypto或第二SHA实现。
- `packages/sdk/test/fixtures/item-02/host-handshake-v1.json`、`packages/sdk/test/item-02/handshake.test.ts`：构造 accepted Host profile 与 independent digest oracle；不得把 fixture receipt 当生产安全证明。
- `packages/sdk/src/package-info.ts`、`packages/sdk/test/fixtures/item-01/export-manifest.v2.json`：只核对 current package/root-only cut；不得运行目录发现或把 export resolution 升级为 module availability。

**Adeptify 两轮窄查结论**

- 可借鉴的只有 Host handshake/manifest 的 closed validation、required fail-closed 与 optional 不升级语义；相关行为位于 `adeptify-next/client-core/ts/sdk/host/tauri/index.ts`、`host-protocol.ts`、`host-internals.ts` 及对应 tests。
- Adeptify 没有本 Contract 的三个 named preset、15-row module registry、dependency/Host requirement merge 或统一 truth receipt；这些机制为全新实现。Tool/Skill/MCP fingerprint 不能移植成 Runtime module fingerprint，profile/route/catalog 也不进入本 WO。

**下游消费者**

- WO-ITEM-01-012 用它驱动六个 starter 与 Host swap matrix。
- WO-ITEM-01-015 在其上叠加 strategy slot registry，不能重新定义 capability truth。
- WO-ITEM-02-007 在 Host handshake 后调用 source-bound current-registry evaluator，并在任何 lease、migration 或 adapter attach 前要求 truth.ready=true。
- WO-ITEM-27-011 和 WO-ITEM-30-014 用 exact preset/truth contract 做真实 adapter/consumer conformance。

**不做**

- 不创建 Runtime、Policy、Provider、Host 或领域 capability 的实现。
- 不从已安装模块、文件存在性或环境变量猜测 capability。
- 不把 optional unavailable 投影为 effective，也不让 override 绕过 Host truth。

## 3. 架构位置与调用链

| # | 组件 / owner | 输入 → 输出 | 副作用边界 |
|---:|---|---|---|
| 1 | `resolveRuntimePreset`<br>ITEM-01 composition | closed preset name plus explicit module overrides and an internal registry → canonical requested module plan | pure resolution; no Host or Provider I/O |
| 2 | Host capability handshake<br>ITEM-02 port/runtime | requested plan and exact Host manifest → supported and unsupported capability facts | Host is the only authority for environment capability |
| 3 | `createRuntimeCapabilityTruth`<br>ITEM-01 composition | requested plan, same registry and accepted Host manifest → 15-row truth, readiness and digest | projection only; it cannot enable a capability absent from Host |
| 4 | starter/runtime consumer<br>downstream Item | frozen plan and truth receipt → start or stable not-ready result | runtime effects begin only after required capabilities are effective |

## 4. 技术逻辑

### 模块职责

- **RESP-01** Define the exact three preset names and expand each to a canonical closed module request without filesystem discovery.
- **RESP-02** Produce the exact 15-row ready/unavailable/disabled partition, required/optional Host gaps, readiness and canonical truth digest.
- **RESP-03** Validate and bind an internal 15-module registry snapshot, expose a frozen current snapshot and bound truth evaluator only to SDK-internal lifecycle, and never accept a second App/Runtime registry.
- **RESP-04** Keep the honest current all-unavailable registry separate from a synthetic implemented registry used only to test the generic resolver/truth algorithm.

### 必须实现的机制

- **MECH-01** Expand the exact baselines model_only=[model,session], finite_ai_workflow=[app-data,function,model,session], local_agent=[agent,model,permissions,session,tool]; apply explicit enable/disable, then dependency closure; reject unknown, duplicate, overlap, disabled dependency, self-edge, cycle or loss of model/session.
- **MECH-02** Merge requested descriptors' Host requirements by exact capability ID, strongest major/minor and required-wins; intersect only with the accepted Host manifest and retain every missing required capability in unavailable.
- **MECH-03** Return the exact `CapabilityCompositionError` for invalid request/registry/plan/Host/truth only. Descriptor unavailable and required Host missing are expected truth outcomes and return a bounded `ready=false` receipt; this evaluator never throws `RUNTIME_CAPABILITY_UNAVAILABLE`.
- **MECH-04** Verify registry, plan and truth SHA-256 bytes with the exact versioned prefixes and fixed-key direct serializers below, importing tracked `kernel/sha256.ts`; deep-copy and deep-freeze outputs without depending on untracked generic canonical JSON.
- **MECH-05** `packages/sdk/src/composition/capability-presets.ts` uniquely source-exports `getCurrentRuntimeModuleRegistrySnapshot(): Readonly<RuntimeModuleRegistrySnapshot>` and returns the exact source-bound 15-row snapshot. `packages/sdk/src/composition/capability-truth.ts` uniquely source-exports `createCurrentRuntimeCapabilityTruth({compositionPlan,hostManifest}): Readonly<RuntimeCapabilityTruthReceipt>`, obtains that snapshot internally and delegates to the same evaluator. Neither seam is package-public or accepts a second registry.
- **MECH-06** Current descriptor values are literal Contract data, not discovery: all 15 use `availability=unavailable`、`unavailableReasonCode=ENTRYPOINT_SOURCE_UNAVAILABLE`、empty dependencies/Host requests and no fingerprint. `snapshotDigest` is derived from canonical rows at runtime; no ordinary source/test/WO hash is pinned.
- **MECH-07** `FX-ITEM-01-009` has independent `currentRegistryOracle` and `syntheticImplementedRegistry` sections. Only the synthetic section may contain `fixture-module:<module>:v1` fingerprints, dependencies or Host requests, and no current getter/lifecycle path may consume it.

### 4.1 Exact type owner、closed DTO 与四个 source seam

以下是本WO的完整implementation input，不是示意代码。所有字段都是own enumerable data property；runtime validator拒绝missing/extra/symbol/inherited/accessor key、object位置的array/class、coercion、`undefined`或variant不允许的`null`。caller introspection上的任何Proxy/revoked trap必须捕获并归一为下文stable error，不能逃逸raw error；optional production字段只能缺省，不能显式写`undefined|null`。

`packages/sdk/src/composition/capability-presets.ts`唯一声明并source-export：

```ts
import type { HostCapabilityRequest } from "../host/contract.js";

export type CapabilityPresetId =
  | "model_only" | "finite_ai_workflow" | "local_agent";

export type RuntimeModuleId =
  | "model" | "session" | "function" | "app-data" | "tool" | "skill"
  | "agent" | "character" | "memory" | "artifact" | "mcp"
  | "plugin" | "hooks" | "permissions" | "ui-control";

export interface RuntimePresetRequest {
  readonly preset: CapabilityPresetId;
  readonly enable?: readonly RuntimeModuleId[];
  readonly disable?: readonly RuntimeModuleId[];
}

export type RuntimeModuleDescriptor =
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      availability: "implemented";
      implementationFingerprint: string;
      unavailableReasonCode?: never;
      dependencies: readonly RuntimeModuleId[];
      requiredHostCapabilities: readonly HostCapabilityRequest[];
      optionalHostCapabilities: readonly HostCapabilityRequest[];
    }>
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      availability: "unavailable";
      implementationFingerprint?: never;
      unavailableReasonCode: string;
      dependencies: readonly RuntimeModuleId[];
      requiredHostCapabilities: readonly HostCapabilityRequest[];
      optionalHostCapabilities: readonly HostCapabilityRequest[];
    }>;

export interface RuntimeModuleRegistrySnapshot {
  readonly schemaVersion: 1;
  readonly descriptors: readonly RuntimeModuleDescriptor[];
  readonly snapshotDigest: `sha256:${string}`;
}

export interface RuntimeCompositionPlan {
  readonly schemaVersion: 1;
  readonly preset: CapabilityPresetId;
  readonly moduleRegistryDigest: `sha256:${string}`;
  readonly requestedModules: readonly RuntimeModuleId[];
  readonly disabledModules: readonly RuntimeModuleId[];
  readonly requiredHostCapabilities: readonly HostCapabilityRequest[];
  readonly optionalHostCapabilities: readonly HostCapabilityRequest[];
  readonly planDigest: `sha256:${string}`;
}

export type CapabilityCompositionErrorCode =
  | "CAPABILITY_PRESET_UNKNOWN"
  | "CAPABILITY_MODULE_UNKNOWN"
  | "CAPABILITY_OVERRIDE_CONFLICT"
  | "CAPABILITY_REGISTRY_INVALID"
  | "CAPABILITY_PLAN_INVALID"
  | "CAPABILITY_TRUTH_INVALID";

export type CapabilityCompositionCauseRef =
  | "request" | "module-registry" | "composition-plan"
  | "host-manifest" | "truth";

export declare class CapabilityCompositionError extends Error {
  readonly code: CapabilityCompositionErrorCode;
  readonly retryable: false;
  readonly causeRef: CapabilityCompositionCauseRef;
  constructor(
    code: CapabilityCompositionErrorCode,
    causeRef: CapabilityCompositionCauseRef,
  );
}

export function resolveRuntimePreset(input: Readonly<{
  readonly request: RuntimePresetRequest;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
}>): Readonly<RuntimeCompositionPlan>;

export function getCurrentRuntimeModuleRegistrySnapshot():
  Readonly<RuntimeModuleRegistrySnapshot>;
```

`packages/sdk/src/composition/capability-truth.ts`从前一文件type-import module/plan/error，从`../host/contract.js` type-import `HostCapabilityManifest`，并唯一声明/source-export：

```ts
export type RuntimeCapabilityModuleTruth =
  | Readonly<{ module: RuntimeModuleId; state: "disabled" }>
  | Readonly<{
      module: RuntimeModuleId;
      state: "ready";
      implementationFingerprint: string;
    }>
  | Readonly<{
      module: RuntimeModuleId;
      state: "unavailable";
      reasonCode: "MODULE_IMPLEMENTATION_UNAVAILABLE";
    }>
  | Readonly<{
      module: RuntimeModuleId;
      state: "unavailable";
      reasonCode: "HOST_CAPABILITY_MISSING";
      missingCapabilityIds: readonly string[];
    }>;

export interface RuntimeCapabilityTruthReceipt {
  readonly schemaVersion: 1;
  readonly compositionPlanDigest: `sha256:${string}`;
  readonly moduleRegistryDigest: `sha256:${string}`;
  readonly hostManifestDigest: `sha256:${string}`;
  readonly ready: boolean;
  readonly effectiveModules: readonly RuntimeCapabilityModuleTruth[];
  readonly missingRequiredHostCapabilityIds: readonly string[];
  readonly missingOptionalHostCapabilityIds: readonly string[];
  readonly receiptDigest: `sha256:${string}`;
}

export function createRuntimeCapabilityTruth(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
  readonly hostManifest: HostCapabilityManifest;
}>): Readonly<RuntimeCapabilityTruthReceipt>;

export function createCurrentRuntimeCapabilityTruth(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly hostManifest: HostCapabilityManifest;
}>): Readonly<RuntimeCapabilityTruthReceipt>;
```

`HostCapabilityRequest`与`HostCapabilityManifest`只从tracked`packages/sdk/src/host/contract.ts`消费；`validateHostManifest`只从tracked`packages/sdk/src/host/manifest.ts`消费。四个函数都是同步pure seam，source import允许，但不得由root/public subpath re-export。`createCurrentRuntimeCapabilityTruth`无registry参数：它必须调用current getter，并把取得的snapshot交给同一个`createRuntimeCapabilityTruth`；synthetic plan的registry digest传入current wrapper时稳定`CAPABILITY_PLAN_INVALID`。

production DTO exact key variants为：

| DTO / variant | exact keys in serializer order |
|---|---|
| resolver outer input | `request,moduleRegistry` |
| truth outer input | `compositionPlan,moduleRegistry,hostManifest` |
| current truth outer input | `compositionPlan,hostManifest` |
| request | `preset`，其后可选`enable`、可选`disable`；缺省字段不序列化 |
| Host request | `id,minMajor,minMinor,required` |
| implemented descriptor | `schemaVersion,module,availability,implementationFingerprint,dependencies,requiredHostCapabilities,optionalHostCapabilities` |
| unavailable descriptor | `schemaVersion,module,availability,unavailableReasonCode,dependencies,requiredHostCapabilities,optionalHostCapabilities` |
| registry | `schemaVersion,descriptors,snapshotDigest` |
| plan | `schemaVersion,preset,moduleRegistryDigest,requestedModules,disabledModules,requiredHostCapabilities,optionalHostCapabilities,planDigest` |
| disabled truth row | `module,state` |
| ready truth row | `module,state,implementationFingerprint` |
| descriptor-unavailable truth row | `module,state,reasonCode` |
| Host-unavailable truth row | `module,state,reasonCode,missingCapabilityIds` |
| truth receipt | `schemaVersion,compositionPlanDigest,moduleRegistryDigest,hostManifestDigest,ready,effectiveModules,missingRequiredHostCapabilityIds,missingOptionalHostCapabilityIds,receiptDigest` |

### 4.2 唯一 control order、算法与错误归属

所有入口先安全读取outer own-data shape并立即复制；任何Proxy/revoked trap必须在owner边界捕获，不能逃逸raw `TypeError/Error`。resolver顺序唯一为：

1. 校验outer/request closed shape；unknown preset=`CAPABILITY_PRESET_UNKNOWN/request`，override unknown module=`CAPABILITY_MODULE_UNKNOWN/request`，单array duplicate或enable/disable交集=`CAPABILITY_OVERRIDE_CONFLICT/request`。
2. 校验registry exact 15-row closed set、variant、safe fingerprint/reason、Host request、dependencies、self-edge/cycle与snapshot digest；任一失败=`CAPABILITY_REGISTRY_INVALID/module-registry`。implemented fingerprint为1～256 UTF-8 byte safe ASCII；unavailable reason为1～128 byte stable uppercase safe code。Host capability ID沿用ITEM-02 regex，major/minor为`0..65535`integer；required array row必须`required=true`，optional array row必须`false`。
3. preset baseline exact为`model_only=[model,session]`、`finite_ai_workflow=[app-data,function,model,session]`、`local_agent=[agent,model,permissions,session,tool]`。seed=`(baseline ∪ enable) − disable`，再按15项closed order做dependency closure。explicit disabled dependency或最终缺`model|session`=`CAPABILITY_OVERRIDE_CONFLICT/request`，无partial plan。
4. requested为closure closed-order；disabled为15项strict complement。对requested descriptors的Host request按id merge：版本取`(minMajor,minMinor)`numeric lexicographic max，任一required使最终row required；required/optional arrays互斥并按id code-unit排序。
5. 构造、digest、递归freeze plan；不保留request/registry alias。

truth evaluator顺序唯一为：

1. 校验outer并复制；重新执行registry closed validation与digest。
2. 校验plan closed shape、digest、requested/disabled strict partition、merged Host requests和`plan.moduleRegistryDigest===registry.snapshotDigest`；任一失败=`CAPABILITY_PLAN_INVALID/composition-plan`。
3. 调用tracked `validateHostManifest`取得copied/frozen accepted manifest；它的任何reject在本pure seam归一为`CAPABILITY_TRUTH_INVALID/host-manifest`且丢弃raw cause。production Host handshake仍在调用本seam前保留ITEM-02原始Host error，不被此归一规则改写。
4. 对15项逐行：not requested→disabled；descriptor unavailable→`MODULE_IMPLEMENTATION_UNAVAILABLE`；required request版本不满足→`HOST_CAPABILITY_MISSING`+missing IDs；否则ready+exact fingerprint。optional missing只进receipt global list；Host extra不激活module。
5. `ready=true`当且仅当所有requested row ready且global required-missing为空。required missing是成功返回的`ready=false` receipt；不得throw`RUNTIME_CAPABILITY_UNAVAILABLE`。
6. 构造、digest、递归freeze receipt；variant/digest内部不一致=`CAPABILITY_TRUTH_INVALID/truth`。四seam没有Host/adapter/effect Port且零I/O。

`CapabilityCompositionError`的唯一class/constructor owner是`capability-presets.ts`；`capability-truth.ts`必须import同一class identity。runtime exact为`name="CapabilityCompositionError"`、`message=code`、`retryable=false`；own enumerable fields恰为`code,retryable,causeRef`。`name/message/stack`不进入enumerable evidence；无`ruleId`、path、input值、Host attestation、raw cause或secret。`RUNTIME_CAPABILITY_UNAVAILABLE`不是该class的code；它与migration/adapter attach前拒绝、attach/effect=0唯一归后继`WO-ITEM-02-007`。

### 4.3 三类 semantic digest

两个composition文件都必须使用tracked`../kernel/sha256.js#sha256Digest(new TextEncoder().encode(prefix + json))`。只允许为本页closed DTO手写fixed-key serializer；对已验证string可使用`JSON.stringify(string)`，禁止`JSON.stringify(arbitraryObject)`、locale sort、insertion-order依赖、Node/Web Crypto、时间、路径、随机数，以及当前untracked`../kernel/canonical-json.js`。

| Digest | exact prefix | JSON without digest / fixed key order |
|---|---|---|
| registry `snapshotDigest` | `prologue-runtime-module-registry-v1\0` | registry=`schemaVersion,descriptors`；descriptor按上表variant；Host request=`id,minMajor,minMinor,required` |
| plan `planDigest` | `prologue-runtime-composition-plan-v1\0` | `schemaVersion,preset,moduleRegistryDigest,requestedModules,disabledModules,requiredHostCapabilities,optionalHostCapabilities` |
| truth `receiptDigest` | `prologue-runtime-capability-truth-v1\0` | `schemaVersion,compositionPlanDigest,moduleRegistryDigest,hostManifestDigest,ready,effectiveModules,missingRequiredHostCapabilityIds,missingOptionalHostCapabilityIds`；module row按上表variant |

descriptor/module arrays使用15项closed order；dependency、missing ID与merged Host arrays按code-unit order，数字为finite safe integer。`HostCapabilityManifest.manifestDigest`由trackedITEM-02 validator验证后原样绑定truth，不用ITEM-01 serializer重签。下文literal registry/plan/truth/Host digests是这些产品Contract value的oracle，不是普通source/test/WO hash。

### 状态转换

| From | 事件 | To | 必须保持 |
|---|---|---|---|
| unresolved | valid preset and overrides | planned | requested set is closed, unique and canonical |
| planned | Host manifest received | truth_frozen | effective and unavailable partition requested<br>required unavailable implies ready=false |
| unresolved | unknown preset or override conflict | rejected | no partial plan or truth receipt is emitted |

### 禁止替代实现

- **NO-01** Do not probe installed packages, process environment, source files or globals to infer capability availability.
- **NO-02** Do not silently drop required modules or auto-select a smaller preset when Host support is missing.
- **NO-03** Do not claim TestKit, memory fake or Node support as Tauri Host security capability.
- **NO-04** Do not accept App, Plugin, environment or Host input as the authority for module availability, dependency or implementation fingerprint.

## 5. Contract

### CTR-ITEM-01-006

- **Surface：** capability preset / module-registry-bound truth receipt
- **输入 / 输出：** closed preset + exact override + internal owner-authored module registry → deterministic dependency-closed composition plan；accepted Host handshake 后返回 full requested/effective/unavailable/disabled truth、readiness 与 exact digests
- **稳定错误：** 本 pure composition owner 只有 `CAPABILITY_PRESET_UNKNOWN`、`CAPABILITY_MODULE_UNKNOWN`、`CAPABILITY_OVERRIDE_CONFLICT`、`CAPABILITY_REGISTRY_INVALID`、`CAPABILITY_PLAN_INVALID`、`CAPABILITY_TRUTH_INVALID`；`RUNTIME_CAPABILITY_UNAVAILABLE` 由后继 `WO-ITEM-02-007#createRuntime` 拥有，不属于四个 seam 或 `CapabilityCompositionError`
- **Mock / 消费方：** contract-frozen resolver/registry/Host matrix + mutation 验收测试；ITEM-02/27/30、所有 starter
- **版本：** preset/registry/plan/truth schema 1；baseline、module set/dependency、digest 或 availability 语义变化需 API/behavior/security review

### Current registry exact input

closed order 固定为 `agent,app-data,artifact,character,function,hooks,mcp,memory,model,permissions,plugin,session,skill,tool,ui-control`。下表每行的 descriptor 都必须是 exact closed object：

```text
schemaVersion=1
availability=unavailable
unavailableReasonCode=ENTRYPOINT_SOURCE_UNAVAILABLE
implementationFingerprint=<field absent>
dependencies=[]
requiredHostCapabilities=[]
optionalHostCapabilities=[]
```

| Module | Future source-binding authority | Public specifier |
|---|---|---|
| `agent` | `ITEM-08` | `@prologue/sdk/agent` |
| `app-data` | `ITEM-27` | `@prologue/sdk/app-data` |
| `artifact` | `ITEM-23` | `@prologue/sdk/artifact` |
| `character` | `ITEM-18` | `@prologue/sdk/character` |
| `function` | `ITEM-05` | `@prologue/sdk/function` |
| `hooks` | `ITEM-15` | `@prologue/sdk/hooks` |
| `mcp` | `ITEM-21` | `@prologue/sdk/mcp` |
| `memory` | `ITEM-19` | `@prologue/sdk/memory` |
| `model` | `ITEM-03` | `@prologue/sdk/model` |
| `permissions` | `ITEM-12` | `@prologue/sdk/permissions` |
| `plugin` | `ITEM-22` | `@prologue/sdk/plugin` |
| `session` | `ITEM-04` | `@prologue/sdk/session` |
| `skill` | `ITEM-20` | `@prologue/sdk/skill` |
| `tool` | `ITEM-14` | `@prologue/sdk/tool` |
| `ui-control` | `ITEM-31` | `@prologue/sdk/ui-control` |

owner/specifier 不进入 descriptor 或 snapshot digest。`agent` 的 Runtime facade authority 是 ITEM-08；ITEM-07 的 start-input types 是它的上游输入，不是第二 descriptor owner。current getter 只能从这些 literal rows 构造 snapshot，并按 CTR canonical bytes 计算 exact `snapshotDigest=sha256:f04adc0c1fdc13f35ba01565414a68d528ed4241d9e0c29703877f0cc084b2fa`。任一未来 activation 都需要 owner facade WO `done/accepted`、其必跑命令通过和 ITEM-01 reviewed source-binding revision；不能在本 WO 内预填 dependency、Host requirement 或 fingerprint。truth receipt 对 descriptor unavailable 统一使用 `MODULE_IMPLEMENTATION_UNAVAILABLE`，不把 descriptor 的 source-binding reason 原样冒充 Runtime reason。

`FX-ITEM-01-009.syntheticImplementedRegistry` 与 current getter 无关。它恰好包含同一 15-module closed set，全部 `implemented`，fingerprint 按 `fixture-module:<module>:v1` 生成，未列 override 的 dependency/Host arrays 为空；exact overrides 是：`skill.dependencies=["tool"]`，`model.requiredHostCapabilities=[{id:"clock.monotonic@1",minMajor:1,minMinor:0,required:true}]`，`session.requiredHostCapabilities=[{id:"storage.atomic@1",minMajor:1,minMinor:4,required:true}]`，`session.optionalHostCapabilities=[{id:"secure-content@1",minMajor:1,minMinor:0,required:false}]`。其 exact `snapshotDigest=sha256:2d8901053186ad5b51c01a09acedfb900af61602904c5535716689dc1f8ed8ef`。fixture 不保存 current snapshot 的普通 source hash，也不被 production seam import。

### FX-ITEM-01-009 exact fixture schema

fixture top-level own enumerable keys 和 JSON key order 必须恰为：

```text
schemaVersion,fixtureId,moduleOrder,presetProfiles,currentRegistryOracle,
syntheticImplementedRegistry,hostProfiles,cases,mutants
```

`schemaVersion=1`、`fixtureId="FX-ITEM-01-009"`；`moduleOrder` 是上节 15 项 closed order。`presetProfiles` 按 code-unit 固定为 `finite_ai_workflow,local_agent,model_only`，每行 exact keys=`preset,baselineModules`，对应 baseline 依次为 `[app-data,function,model,session]`、`[agent,model,permissions,session,tool]`、`[model,session]`。`currentRegistryOracle` 和 `syntheticImplementedRegistry` 每个都使用 fixture-only exact keys=`schemaVersion,descriptors,expectedSnapshotDigest`；descriptors 映射为第 4.1 节 product registry时，把`expectedSnapshotDigest`作为`RuntimeModuleRegistrySnapshot.snapshotDigest`。前者仅用于比较 current getter，绝不作为它的输入。fixture 所有 object/array 必须 literal inline，不使用引用、spread 或运行时目录发现。

`hostProfiles` 按 code-unit 固定为 `complete,optional-missing,required-missing,unrelated-extra`，每行 exact keys=`profileId,manifest`。每个 manifest own key order 恰为 `schemaVersion,protocol,hostInstanceId,platform,capabilities,attestationRef,manifestDigest`，公共 literal 为 `schemaVersion=1`、`protocol={major:1,minor:0}`、`hostInstanceId="host:fx-item-01-009"`、`platform="macos"`、`attestationRef="attest:fx-item-01-009"`。下列 capability row own key order 恰为 `id,major,minor,commandIds`；表中的符号只为缩短本页，JSON 必须 inline 完整 row 和 command array：

| Row | Exact literal |
|---|---|
| `C` | `{id:"clock.monotonic@1",major:1,minor:0,commandIds:["plugin:prologue-host\|clock_sample_v1"]}` |
| `S` | `{id:"secure-content@1",major:1,minor:0,commandIds:["plugin:prologue-host\|secure_authorize_use_v1","plugin:prologue-host\|secure_destroy_v1","plugin:prologue-host\|secure_provision_key_scope_v1","plugin:prologue-host\|secure_write_v1"]}` |
| `A` | `{id:"storage.atomic@1",major:1,minor:4,commandIds:["plugin:prologue-host\|atomic_commit_v1","plugin:prologue-host\|atomic_get_v1","plugin:prologue-host\|atomic_list_v1"]}` |
| `J` | `{id:"storage.journal@1",major:1,minor:0,commandIds:["plugin:prologue-host\|journal_append_v1","plugin:prologue-host\|journal_read_v1"]}` |

| `profileId` | Exact `capabilities` array | Exact `manifestDigest` |
|---|---|---|
| `complete` | `[C,S,A]` | `sha256:b77191d8a0c1ec13fe809988c905e653d0d9e1e68c4149f22c9f8daf29bb006d` |
| `optional-missing` | `[C,A]`；只缺 `secure-content@1` | `sha256:3c09e3cebdd2cd9170cc2e2c95fbd9702c5816743df550203f82950a7679d234` |
| `required-missing` | `[C,S]`；只缺 `storage.atomic@1` | `sha256:8c2f36a979bdf3e38dd4fad537d4b630d4ebfec1af36941ff13af51e4c012d5a` |
| `unrelated-extra` | `[C,S,A,J]`；extra 固定为 current known map 中的 `storage.journal@1` | `sha256:a88b8e1a03c761c1e7368b27979fc495512c4868a4646628b6a1b69486f86999` |

四个 manifest 都必须先独立通过 tracked `validateHostManifest`；测试不得自己放宽 Host schema、伪造 unknown capability 或省略 command。`cases` 每行 exact keys=`caseId,registry,request,hostProfileId,mutantId,expected`：

- `registry` 只能是 `current` 或 `synthetic`：current 行调用current getter/wrapper，synthetic 行调用显式generic pure seam；切换到current wrapper的隔离负例只由 `MUT-013` 明确驱动。
- `request` 永远 inline exact fixture keys=`preset,enable,disable`；这是 raw test row，故负例可含 unknown string，但调用 production 前不得依据 expected 修正它。
- `hostProfileId` 是上表 ID；`mutantId` 是 `null` 或下表 ID。fixture 中的 `null` 只是不适用 sentinel，不得进入 production DTO。
- `expected` exact keys/order=`phase,errorCode,causeRef,requestedModules,disabledModules,readyModules,unavailableModules,missingRequiredHostCapabilityIds,missingOptionalHostCapabilityIds,ready,planDigest,receiptDigest`。`unavailableModules` 每行 exact keys=`module,reasonCode,missingCapabilityIds`。error row 的六个 module/Host arrays 均 `[]`，`ready/planDigest/receiptDigest=null`；receipt row 的 `errorCode/causeRef=null`。

为缩短下表，`E(phase,code,cause)` 精确展开为上述 error row；`R(requested,disabled,readyModules,unavailable,missingRequired,missingOptional,ready,planDigest,receiptDigest)` 精确展开为 `phase="receipt"` 的上述 receipt row。`U(module,reason,ids)` 精确展开为一个 `unavailableModules` row。JSON fixture 必须 inline 展开值，不能存这些记号。

| `caseId` | Derived seam / registry / request / Host / mutant | Exact expected oracle |
|---|---|---|
| `FX009-001-current-model` | `current/current/{model_only,[],[]}/complete/null` | `R([model,session],[agent,app-data,artifact,character,function,hooks,mcp,memory,permissions,plugin,skill,tool,ui-control],[],[U(model,MODULE_IMPLEMENTATION_UNAVAILABLE,[]),U(session,MODULE_IMPLEMENTATION_UNAVAILABLE,[])],[],[],false,sha256:f1cd72ae1d5ef4298bd9dcff446e47b864d7f3decdea464af00a4b1e59468f7b,sha256:57f83059e880b94056a324356975818422d15fe81ad203961816decc7b90509e)` |
| `FX009-002-current-finite` | `current/current/{finite_ai_workflow,[],[]}/complete/null` | `R([app-data,function,model,session],[agent,artifact,character,hooks,mcp,memory,permissions,plugin,skill,tool,ui-control],[],[U(app-data,MODULE_IMPLEMENTATION_UNAVAILABLE,[]),U(function,MODULE_IMPLEMENTATION_UNAVAILABLE,[]),U(model,MODULE_IMPLEMENTATION_UNAVAILABLE,[]),U(session,MODULE_IMPLEMENTATION_UNAVAILABLE,[])],[],[],false,sha256:8ef4c1e188e650ea21e000f194ff828f8f030492b93cc8981ce42e21cbcc9991,sha256:304be9dfed36ed439f61000c7452a22a890d52844027671ee83707f302e5975f)` |
| `FX009-003-current-local` | `current/current/{local_agent,[],[]}/complete/null` | `R([agent,model,permissions,session,tool],[app-data,artifact,character,function,hooks,mcp,memory,plugin,skill,ui-control],[],[U(agent,MODULE_IMPLEMENTATION_UNAVAILABLE,[]),U(model,MODULE_IMPLEMENTATION_UNAVAILABLE,[]),U(permissions,MODULE_IMPLEMENTATION_UNAVAILABLE,[]),U(session,MODULE_IMPLEMENTATION_UNAVAILABLE,[]),U(tool,MODULE_IMPLEMENTATION_UNAVAILABLE,[])],[],[],false,sha256:77df2b64fce1d7c19a1d6816a4ca86f46889e59d9bb73cd3d22e1775025bbb17,sha256:c75bd4faf11344df44eef703e4c77b88e16cab752c5708649370b3f03bff0db7)` |
| `FX009-004-synthetic-model` | `generic/synthetic/{model_only,[],[]}/complete/null` | `R([model,session],[agent,app-data,artifact,character,function,hooks,mcp,memory,permissions,plugin,skill,tool,ui-control],[model,session],[],[],[],true,sha256:d397080e0ff81086431b68a9ee4168e7e734b5453eb6ac194b94c5cbb0aad9c1,sha256:c6cd1625904d47cd4aa6b49ee03d18c5cfca7ee1006f5f309685493b2b56851c)` |
| `FX009-005-synthetic-finite` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/null` | `R([app-data,function,model,session],[agent,artifact,character,hooks,mcp,memory,permissions,plugin,skill,tool,ui-control],[app-data,function,model,session],[],[],[],true,sha256:fa575c6f03c90767759a3096f0ef046f42ed1a0eec5c1773e5aba15d5ae31288,sha256:d358de92b417f407184b1305c1fecb8f5b8d1170d1ca77dfc7529ef989ddff2c)` |
| `FX009-006-synthetic-local` | `generic/synthetic/{local_agent,[],[]}/complete/null` | `R([agent,model,permissions,session,tool],[app-data,artifact,character,function,hooks,mcp,memory,plugin,skill,ui-control],[agent,model,permissions,session,tool],[],[],[],true,sha256:4fce9c30509d26f9e7aca0692161da7efb914294221e58bd3f03167863a07bf2,sha256:f993e9f324e341c704af6d72b04789d7d5d18fd4f1c6098513810683ad0ed9ce)` |
| `FX009-007-skill-closure` | `generic/synthetic/{model_only,[skill],[]}/complete/null` | `R([model,session,skill,tool],[agent,app-data,artifact,character,function,hooks,mcp,memory,permissions,plugin,ui-control],[model,session,skill,tool],[],[],[],true,sha256:bde3387e157ff374ea4e855bfb5a3fddd87bdc7d7d2e5aa97bfe4eb980300f8b,sha256:98f340556d37fe62e9eb128e1c022fc4026b0e955b30742a45ac8e8cb6b0d902)` |
| `FX009-008-required-missing` | `generic/synthetic/{finite_ai_workflow,[],[]}/required-missing/null` | `R([app-data,function,model,session],[agent,artifact,character,hooks,mcp,memory,permissions,plugin,skill,tool,ui-control],[app-data,function,model],[U(session,HOST_CAPABILITY_MISSING,[storage.atomic@1])],[storage.atomic@1],[],false,sha256:fa575c6f03c90767759a3096f0ef046f42ed1a0eec5c1773e5aba15d5ae31288,sha256:ef060cad55b301a6fee44afdf73ffe5b99b8ab57413b345235432f82c769a8e3)` |
| `FX009-009-optional-missing` | `generic/synthetic/{finite_ai_workflow,[],[]}/optional-missing/null` | `R([app-data,function,model,session],[agent,artifact,character,hooks,mcp,memory,permissions,plugin,skill,tool,ui-control],[app-data,function,model,session],[],[],[secure-content@1],true,sha256:fa575c6f03c90767759a3096f0ef046f42ed1a0eec5c1773e5aba15d5ae31288,sha256:3bdef862697a5dcb8fcb0cd9c33b4e0b9c932632040c5a01025820619fc9aceb)` |
| `FX009-010-unrelated-extra` | `generic/synthetic/{finite_ai_workflow,[],[]}/unrelated-extra/null` | `R([app-data,function,model,session],[agent,artifact,character,hooks,mcp,memory,permissions,plugin,skill,tool,ui-control],[app-data,function,model,session],[],[],[],true,sha256:fa575c6f03c90767759a3096f0ef046f42ed1a0eec5c1773e5aba15d5ae31288,sha256:f0e36ace9b5abb26a1e03defdfcfda57f19f4a57396565689686c1232079faaf)` |
| `FX009-011-disable-function` | `generic/synthetic/{finite_ai_workflow,[],[function]}/complete/null` | `R([app-data,model,session],[agent,artifact,character,function,hooks,mcp,memory,permissions,plugin,skill,tool,ui-control],[app-data,model,session],[],[],[],true,sha256:068a1f5886797733cae06cf43d6ee75189f266bf983e6c8b46575efdbd310fc4,sha256:80c1b1a207f905860a1be038fe04dd2433d9bba56a2296182ba111a5730ecd37)` |
| `FX009-012-unknown-preset` | `generic/synthetic/{unknown,[],[]}/complete/null` | `E(resolver-error,CAPABILITY_PRESET_UNKNOWN,request)` |
| `FX009-013-unknown-module` | `generic/synthetic/{model_only,[unknown],[]}/complete/null` | `E(resolver-error,CAPABILITY_MODULE_UNKNOWN,request)` |
| `FX009-014-overlap` | `generic/synthetic/{model_only,[tool],[tool]}/complete/null` | `E(resolver-error,CAPABILITY_OVERRIDE_CONFLICT,request)` |
| `FX009-015-disabled-dependency` | `generic/synthetic/{model_only,[skill],[tool]}/complete/null` | `E(resolver-error,CAPABILITY_OVERRIDE_CONFLICT,request)` |
| `FX009-016-core-disabled` | `generic/synthetic/{model_only,[],[model]}/complete/null` | `E(resolver-error,CAPABILITY_OVERRIDE_CONFLICT,request)` |
| `FX009-017-duplicate-override` | `generic/synthetic/{model_only,[tool,tool],[]}/complete/null` | `E(resolver-error,CAPABILITY_OVERRIDE_CONFLICT,request)` |
| `FX009-018-duplicate-descriptor` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-001` | `E(resolver-error,CAPABILITY_REGISTRY_INVALID,module-registry)` |
| `FX009-019-missing-descriptor` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-002` | `E(resolver-error,CAPABILITY_REGISTRY_INVALID,module-registry)` |
| `FX009-020-registry-digest` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-003` | `E(resolver-error,CAPABILITY_REGISTRY_INVALID,module-registry)` |
| `FX009-021-cycle` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-004` | `E(resolver-error,CAPABILITY_REGISTRY_INVALID,module-registry)` |
| `FX009-022-missing-fingerprint` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-005` | `E(resolver-error,CAPABILITY_REGISTRY_INVALID,module-registry)` |
| `FX009-023-illegal-fingerprint` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-006` | `E(resolver-error,CAPABILITY_REGISTRY_INVALID,module-registry)` |
| `FX009-024-plan-registry-mismatch` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-007` | `E(truth-error,CAPABILITY_PLAN_INVALID,composition-plan)` |
| `FX009-025-plan-digest` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-008` | `E(truth-error,CAPABILITY_PLAN_INVALID,composition-plan)` |
| `FX009-026-host-digest` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-009` | `E(truth-error,CAPABILITY_TRUTH_INVALID,host-manifest)` |
| `FX009-027-descriptor-unavailable` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-010` | `R([app-data,function,model,session],[agent,artifact,character,hooks,mcp,memory,permissions,plugin,skill,tool,ui-control],[app-data,model,session],[U(function,MODULE_IMPLEMENTATION_UNAVAILABLE,[])],[],[],false,sha256:7b75132167486cd415eacdbafcd79eca3b656f2849e25c09bb9b282338c84be6,sha256:806c653c63af23bff92ee08ea5b372c463d9a020f96c89bbd268a59827cfd6c7)`；mutated registry digest=`sha256:d2dca92d14524198d56ac6ae449ba1f2d1c4d34e01aa20b683a76544db43b5c3` |
| `FX009-028-permutation` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-011` | 与 `FX009-005` 逐字段、plan digest、receipt digest 完全相同 |
| `FX009-029-alias-freeze` | `generic/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-012` | 与 `FX009-005` 逐字段、plan digest、receipt digest 完全相同，且 returned graph 递归 frozen |
| `FX009-030-current-wrapper-isolation` | `synthetic-plan-current-wrapper/synthetic/{finite_ai_workflow,[],[]}/complete/MUT-013` | `E(truth-error,CAPABILITY_PLAN_INVALID,composition-plan)` |

`mutants` 固定按 ID 排列，每行 exact keys=`mutantId,target,operation,expectedPhase,expectedCode`：

| `mutantId` | `target` / exact `operation` | Expected |
|---|---|---|
| `MUT-001` | `registry` / append exact copy of synthetic `model` descriptor | `resolver-error/CAPABILITY_REGISTRY_INVALID` |
| `MUT-002` | `registry` / delete synthetic `model` descriptor | `resolver-error/CAPABILITY_REGISTRY_INVALID` |
| `MUT-003` | `registry` / replace only last hex of `snapshotDigest` with the other value (`0↔1`) | `resolver-error/CAPABILITY_REGISTRY_INVALID` |
| `MUT-004` | `registry` / set only `tool.dependencies=["skill"]`, retaining `skill→tool` | `resolver-error/CAPABILITY_REGISTRY_INVALID` |
| `MUT-005` | `registry` / delete only implemented `model.implementationFingerprint` | `resolver-error/CAPABILITY_REGISTRY_INVALID` |
| `MUT-006` | `registry` / on `function` set `availability="unavailable"` and add `unavailableReasonCode="FIXTURE_MODULE_UNAVAILABLE"` while illegally retaining fingerprint | `resolver-error/CAPABILITY_REGISTRY_INVALID` |
| `MUT-007` | `plan` / replace only `moduleRegistryDigest` with current digest, then recompute `planDigest` | `truth-error/CAPABILITY_PLAN_INVALID` |
| `MUT-008` | `plan` / replace only last hex of `planDigest` with the other value (`0↔1`) | `truth-error/CAPABILITY_PLAN_INVALID` |
| `MUT-009` | `host-manifest` / replace only last hex of `manifestDigest` with the other value (`0↔1`) | `truth-error/CAPABILITY_TRUTH_INVALID` |
| `MUT-010` | `registry` / replace `function` by exact unavailable variant: delete fingerprint, reason=`FIXTURE_MODULE_UNAVAILABLE`, all three arrays empty, then recompute registry/plan digests | `receipt/null` |
| `MUT-011` | `permutation` / reverse descriptor array, every dependency/Host-request array, manifest capabilities and every command array without changing members/digest literals | `receipt/null` |
| `MUT-012` | `aliases` / after each call mutate original request/registry/manifest nested arrays, then attempt mutation of every returned nested object/array | `receipt/null` |
| `MUT-013` | `seam` / resolve with synthetic registry, then pass that plan and the complete Host manifest to `createCurrentRuntimeCapabilityTruth` | `truth-error/CAPABILITY_PLAN_INVALID` |

fixture runner 只按 `registry`、`request`、`hostProfileId`、`mutant.operation` 构造 production input；normal current/synthetic seam由`registry`字段决定，唯一seam切换由`MUT-013`决定。`caseId` 只用于 reporting，`expected` 只在调用完成后比较。严禁把 `caseId` 或 expected code/receipt 传给 fake、由 expected 反向生成 candidate、为每 case 写隐藏 switch，或让 candidate 计算自己的 oracle。独立 oracle 必须用第 4.3 节 fixed serializer 重新计算三类 digest，并在调用前先用 tracked validator 验证四个 Host manifest。

## 6. 行为与边界

| Behavior | 场景 | 可观察结果 |
|---|---|---|
| `BEH-ITEM-01-013` Preset / registry / Host truth | 三个 preset 在 current 15-row all-unavailable registry 与隔离的 synthetic implemented/dependency/Host matrix解析 | current getter逐行固定source-binding unavailable事实，任一preset canonical plan后requested rows仍为`MODULE_IMPLEMENTATION_UNAVAILABLE`且ready=0；synthetic required missing返回`ready=false` receipt而不抛Runtime error，optional missing仍ready，`storage.journal@1` extra不激活任何module；truth恰好分区15 modules；permutation digest不变；invalid registry/cycle/conflict/plan mismatch在partial output前失败；preset不扩大Policy、module owner或Host truth。真实Runtime拒绝和attach/effect计数只由`WO-ITEM-02-007`验证 |

**允许修改**

- `packages/sdk/src/composition/capability-presets.ts` (create_or_modify)
- `packages/sdk/src/composition/capability-truth.ts` (create_or_modify)
- `packages/sdk/test/fixtures/item-01/capability-preset-matrix-v1.json` (create_or_modify)
- `packages/sdk/test/governance/capability-presets.test.ts` (create_or_modify)

**禁止修改 / 越界**

- `docs/product/requirements.md`：Requirements are design-frozen design truth and immutable during execution
- `docs/product/architecture.md`：Architecture is design-frozen design truth and immutable during execution
- `docs/items/ITEM-01-repository-governance/roadmap.md`：实现代码不顺带修改项目状态
- `docs/items/`：发现设计冲突时停止实现，先修订本 Item 设计
- `packages/sdk/src/kernel/canonical-json.ts`：当前 untracked，禁止import、修改、暂存或把它变成本WO依赖
- `vendor-unregistered/**`：禁止未登记 vendor-in 和外部运行时依赖
- 不创建第二 Runtime/Policy owner；preset 不 silent fallback；缺 required 不 ready

## 7. 验收

### 验收案例

| Case | 触发 | 期望 |
|---|---|---|
| `FX009-001..003` | current getter/current truth，三个preset | 逐项匹配第5节current registry、plan/receipt literal oracle；全部requested row implementation-unavailable、`ready=false` |
| `FX009-004..011` | isolated synthetic happy/closure/disable与四Host profiles | exact plan/truth/digest；required missing只返回receipt；optional missing和unrelated-extra保持ready |
| `FX009-012..017` | unknown/overlap/disabled dependency/core loss/duplicate override | exact `CapabilityCompositionError` class identity、code/causeRef和零partial output |
| `FX009-018..027` | registry/plan/Host mutants与descriptor unavailable | 按fixture exact phase/code或ready=false receipt；candidate不读取expected生成结果 |
| `FX009-028..029` | permutation与alias/freeze | 与`FX009-005`逐字段、三digest相同；无caller alias且returned graph递归frozen |
| `FX009-030` | synthetic plan调用current wrapper | `CAPABILITY_PLAN_INVALID/composition-plan`；证明synthetic永不进入current lifecycle |

### Definition of Done

- [x] **DOD-01** All three exact preset baselines, override/dependency-closure cases and registry authority checks produce the canonical plan or stable pre-output rejection.
- [x] **DOD-02** Complete, required-missing, optional-missing, descriptor-unavailable and disabled matrices produce an exact 15-row truth partition, readiness and byte-stable digests.
- [x] **DOD-03** Current getter returns only the frozen 15-row all-unavailable snapshot；四个pure seam均不暴露Runtime/adapter/effect Port，required missing只返回`ready=false` receipt。真实`RUNTIME_CAPABILITY_UNAVAILABLE`与attach/effect=0验收明确留给`WO-ITEM-02-007`。No ordinary source hash or unaccepted implemented descriptor exists.
- [x] **DOD-04** Synthetic implemented rows exercise the generic ready/dependency/Host paths only through explicit pure-seam input; neither internal current seam nor a package-public export exposes them.
- [x] **DOD-05** Exact current source-export boundary, deep-copy/deep-freeze, stable error redaction and input-order permutation cases pass.

### 必跑命令

- **VAL-ITEM-01-014A** `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/capability-presets.test.ts` (cwd `.`, timeout 240s, exit 0)
- **VAL-ITEM-01-014B** `node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/kernel/sha256.ts packages/sdk/src/host/contract.ts packages/sdk/src/host/manifest.ts packages/sdk/src/composition/capability-presets.ts packages/sdk/src/composition/capability-truth.ts packages/sdk/test/governance/capability-presets.test.ts` (cwd `.`, timeout 240s, exit 0)

两条命令都直接使用已安装binary，不运行`corepack`、install或package script；type closure显式包含tracked SHA与Host input，并且不包含untracked canonical-json。

## 8. 失败与恢复

- 开始前：确认前置任务、输入文件和允许修改范围；不满足时停止，不产生产品改动。
- 部分实现或测试失败：只保留便于检查的代码改动，不伪造通过，不通过修改需求或删除断言来解决。
- 本切片只有pure同步计算和fixture/test，无持久状态、外部副作用或自动重放；进程中断只留下可见代码diff，重新运行两条定向门即可，不产生`reconciliation_required`状态。
- 若实现必须改变公共 API、Port Contract、状态机、安全、恢复语义或文件 owner：停止实现，先修订 Item 设计和本 WO。

当前 ITEM-01 的 `README.md`、`plan.md`、`contract.md`、`behavior.md` 与本WO都处于mixed dirty共享工作树。accepted checkpoint时只允许主Session按hunk精确暂存本次WO011设计纠偏和review后的四个产品输出；不得whole-file stage这五份文档，不得`git add .`/`git add -A`，不得修改roadmap或任何状态源，来源不明/未accepted hunk继续保持unstaged。

## 9. 开工顺序

1. 先确认本页顶部 `设计状态=ready`、`执行状态=ready`；否则零写入并报告 blocker。
2. 确认前置 Work Order 和本任务声明的输入已完成。
3. 只修改“允许修改”清单，按第 3–6 节实现。
4. 运行第 7 节全部命令；失败时按第 8 节处理，不改需求或验收来制造通过。
5. 输出改动摘要、命令结果和未决项；通过代码审查后更新任务状态。
