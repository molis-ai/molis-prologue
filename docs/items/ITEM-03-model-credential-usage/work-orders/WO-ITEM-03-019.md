# WO-ITEM-03-019 技术任务书

> 本页已完成逐任务技术审计，但 P0 Model facade 的 production acquisition、P0/P1 declaration split、provider binding producer、Usage/Availability/Budget source types、TestKit composition 与 ITEM-01 package activation 尚未形成 accepted fixed point。第 4～8 节是供唯一 source owner 上收的完整目标设计，不授权执行者先写 barrel、TestKit、example、fixture 或空 package entrypoint。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-019` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / public surface target `1` / testing surface target `1` / export fixture target `1` |

## leftover（019 剩余 unique：type-only ModelRuntimeP0PartialV1）

**2026-08-23 leftover 核对（catalog/call/resolution/credential P0 types 已 done；冻三键 partial runtime type）：** wrapping 五键 `ModelRuntimeApi` 值 `unknown` **过薄**。availability / budget producer **诚实 out of scope**。**剩余 unique 现可独立观察：** 已验收 `CredentialP0ApiV1` / `ModelCatalogP0ApiV1` / `ModelCallP0ApiV1` 可组成三键只读 type，不含 `modelAvailability` / `modelUsageBudgets`。禁止 `019-A`。不得 `runtime.models`。不得 factory。

```text
packages/sdk/src/model/public/model-runtime-p0-partial.ts
→ type exports exact: ModelRuntimeP0PartialV1, CredentialP0ApiV1, ModelCatalogP0ApiV1, ModelCallP0ApiV1
→ value=[]
→ keys exact: credentials, models, modelCalls
→ 三 producer 对象 assignable → ModelRuntimeP0PartialV1
→ modelAvailability / modelUsageBudgets / ModelRuntimeApi / createRuntime exact-absent
```

**CTR-ITEM-03-077。** fixture `FX-ITEM-03-069`。不得占用 `FX-ITEM-03-022` / `065`～`068`。

允许修改：

```text
packages/sdk/src/model/public/model-runtime-p0-partial.ts
packages/sdk/test/item-03/model-runtime-p0-partial.test.ts
packages/sdk/test/fixtures/item-03/model-runtime-p0-partial-v1.json
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-019.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
```

禁止 Runtime 实例、package/API Report、Host。整页 019 仍 `incomplete/blocked`。

### leftover 验收

focused 7/7；isolated tsc 0；`ARCHITECTURE_VALID`。leftover 执行状态 `done`。整页仍 `incomplete/blocked`。

---

## leftover（019 剩余 unique：type-only ModelResolutionP0ApiV1）

**2026-08-23 leftover 核对（catalog/call P0 types 已 done；冻 resolve 去掉 prepareUse）：** wrapping catalog 八方法当 `ModelApi` **过薄**。`prepareUse` 仍是 resolution application 内部 lease。**剩余 unique 现可独立观察：** accepted `ModelResolutionService` 有 `resolve` + `prepareUse`；P0 `ModelApi.resolve` 只要 `resolve`。本 leftover 领取 type-only `ModelResolutionP0ApiV1`。禁止 `019-A`。

```text
packages/sdk/src/model/public/model-resolution-p0-api.ts
→ type exports exact: ModelResolutionP0ApiV1, ResolveModelInput, ModelResolutionReceipt
→ value=[]
→ methods exact: resolve
→ ModelResolutionService assignable → ModelResolutionP0ApiV1
→ prepareUse / ModelResolvedUseV1 / ModelResolutionService export exact-absent
```

**CTR-ITEM-03-076。** fixture `FX-ITEM-03-068`。不得占用 `FX-ITEM-03-022` / `065`～`067`。不得改 `public/resolution.ts`。

允许修改：

```text
packages/sdk/src/model/public/model-resolution-p0-api.ts
packages/sdk/test/item-03/model-resolution-p0-api.test.ts
packages/sdk/test/fixtures/item-03/model-resolution-p0-api-v1.json
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-019.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
```

禁止 Runtime / package / Host / catalog / call leftover 产品。整页 019 仍 `incomplete/blocked`。

### leftover 验收

focused 7/7；isolated tsc 0；`ARCHITECTURE_VALID`。leftover 执行状态 `done`。整页仍 `incomplete/blocked`。

---

## leftover（019 剩余 unique：type-only ModelCatalogP0ApiV1 + ModelCallP0ApiV1）

**2026-08-23 leftover 核对（CredentialP0ApiV1 已 done；冻 catalog / call producer types）：** wrapping `projectModule` / 五键 `ModelRuntimeApi` 值 `unknown` **过薄**。`@prologue/sdk/model` / `runtime.models` / typed `T` / availability / budget **诚实 out of scope**。**剩余 unique 现可独立观察：**

1. accepted `ModelAdminService` 已有 catalog+purpose 八方法，无 `resolve`。public type 缺。本 leftover 领取 type-only `ModelCatalogP0ApiV1`（八方法；`resolve` / `prepareUse` exact-absent）。
2. accepted `ModelCallV1.start(unknown)` 已交付。Contract `ModelCallApi.start<T>` / `OperationHandle` **诚实 out of scope**。本 leftover 领取 type-only `ModelCallP0ApiV1`（`start` 对齐 shipped unknown；generic `T` / `ModelCallStartInput` / `failoverPolicyRef` exact-absent）。

禁止 `019-A`。不得 wrapping leftover-pin finalize。不得发明 factory / WeakMap。

```text
packages/sdk/src/model/public/model-catalog-p0-api.ts
→ type exports exact 12 名；value=[]
→ methods exact: create, update, delete, get, list, getPurposeBinding, bindPurpose, clearPurposeBinding
→ ModelAdminService assignable → ModelCatalogP0ApiV1
→ resolve / prepareUse / ModelAdminService / ModelApi / StablePage exact-absent

packages/sdk/src/model/public/model-call-p0-api.ts
→ type exports exact: ModelCallP0ApiV1, ModelCallStartResultV1；value=[]
→ methods exact: start
→ ModelCallV1 assignable → ModelCallP0ApiV1
→ OperationHandle / ModelCallStartInput / failoverPolicyRef / createModelCallV1 / ModelCallV1 export exact-absent
```

**CTR-ITEM-03-074** catalog / **CTR-ITEM-03-075** call。fixture `FX-ITEM-03-066` / `FX-ITEM-03-067`。不得占用 `FX-ITEM-03-022` / `065`。

允许修改：

```text
packages/sdk/src/model/public/model-catalog-p0-api.ts
packages/sdk/src/model/public/model-call-p0-api.ts
packages/sdk/test/item-03/model-catalog-p0-api.test.ts
packages/sdk/test/item-03/model-call-p0-api.test.ts
packages/sdk/test/fixtures/item-03/model-catalog-p0-api-v1.json
packages/sdk/test/fixtures/item-03/model-call-p0-api-v1.json
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-019.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
```

禁止改 Runtime、package/API Report、Host、`credential-p0-api.ts`、`resolution.ts`、call-model 产品。不得新建 `019-A`。整页 019 仍 `incomplete/blocked`。

### leftover 验收

focused 14/14；isolated tsc 0；`ARCHITECTURE_VALID`。leftover 执行状态 `done`。整页仍 `incomplete/blocked`。

---

## leftover（019 剩余 unique：type-only CredentialP0ApiV1）

**2026-08-23 leftover 核对（02-007 leftover `projectModule` 已 done；冻 Credential P0 type）：** wrapping `projectModule` / 五键 `ModelRuntimeApi` 值 `unknown` **过薄**。`ModelApi` / `ModelCallApi` / availability / budget **诚实 out of scope**。**剩余 unique 现可独立观察：** accepted `CredentialAdminService` 已有 create/replace/inspect/delete；public type 缺且含 `authorizeUse`。本 leftover 领取 type-only `CredentialP0ApiV1`。禁止 `019-A`。

```text
packages/sdk/src/model/public/credential-p0-api.ts
→ type exports exact: CredentialP0ApiV1, CredentialCreateInput, CredentialReplaceInput,
   CredentialDeleteInput, CredentialMutationReceipt, CredentialSnapshot
→ value exports []
→ methods exact: create, replace, inspect, delete
→ CredentialAdminService assignable → CredentialP0ApiV1
→ authorizeUse / CredentialUseReceipt / ExactRef / CredentialAdminService exact-absent
```

**CTR-ITEM-03-073。** fixture `FX-ITEM-03-065`。不得占用 `FX-ITEM-03-022`。
验收：focused 7/7；isolated tsc 0；`ARCHITECTURE_VALID`。leftover 执行状态 `done`。整页仍 `incomplete/blocked`。

允许修改：

```text
packages/sdk/src/model/public/credential-p0-api.ts
packages/sdk/test/item-03/credential-p0-api.test.ts
packages/sdk/test/fixtures/item-03/credential-p0-api-v1.json
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-019.md
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
```

禁止改 Runtime、package/API Report、Host、`model/public/resolution.ts`。不得新建 `019-A`。整页 019 仍 `incomplete/blocked`。

### leftover 验收

focused `credential-p0-api.test.ts`；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`。

---

## 0. 当前裁决与 exact blockers

### 2026-08-23 leftover 核对（02-007 leftover projectModule 之后；不冻 ModelRuntimeApi）

02-007 leftover remaining unique 领取 ready `Runtime.projectModule({schemaVersion:1,module})` → `{status:"unavailable",reasonCode}` | `{status:"disabled"}` | `{status:"ready",facadeBound:false}`。它不返回 `ModelRuntimeApi`。`Runtime` 仍无 `runtime.models`。本轮再核 type-only / Application-layer `ModelRuntimeApi`：

- wrapping `projectModule` / `facadeBound:false` 当 `@prologue/sdk/model` **过薄**。acquisition 仍 ITEM-02；domain facade binding 仍本页。禁止发明 public factory / global registry / WeakMap。
- wrapping leftover-pin `structuredOutput.finalize` / 既有 `model/public/resolution.ts` re-export 当 public barrel **过薄**。
- wrapping 闭集五键 `ModelRuntimeApi` 且值类型 `unknown` **过薄**。不得发明 stub API。
- `packages/sdk/src` 缺五服务 public producer types：`CredentialApi`、`ModelApi`、`ModelCallApi`、`ModelAvailabilityApi`、`UsageBudgetApi`/`UsageBudgetApiV1`。近邻都不是 accepted P0 public API：`CredentialAdminService`（internal，含 `authorizeUse`）、`ModelAdminService`（无 `resolve`）、`ModelResolutionService`（另含 `prepareUse`）、`ModelCallV1.start(unknown)`、Domain `ModelAvailabilityClassificationV1`、Domain usage-budget codec。
- Runtime.models / ITEM-01 `@prologue/sdk/model` / typed `T` / availability/budget producers **诚实 out of scope**。`failoverPolicyRef` 不在 `packages/sdk/src`，不得当 leftover remaining unique。
- **KEEP_BLOCKED。** 页首保持 `incomplete / blocked`。禁止 `019-A`。本 leftover 没有产品 allowlist、没有新 CTR/FX。不得占用 `FX-ITEM-03-022`。不得把 03-010 / 03-011 / 03-013 / 03-014 / 03-017 整页标 ready。

### 2026-08-23 leftover 核对（08-008 leftover tools.dispatch 产品之后；不冻）

08-008 leftover tools.dispatch 已关。03-010 leftover 领取 adapter.finalize，不是 public barrel。本轮再核：

- wrapping ModelCall settle / `adapter.finalize` 当 `@prologue/sdk/model` **过薄**。Runtime publication、P1 field leak、ITEM-01 unavailable cut 仍开。
- **KEEP_BLOCKED。** 不得把本页标 ready。不得占用 `FX-ITEM-03-022`。

### 2026-08-23 leftover 核对（03-012 leftover Channel 译帧之后；不冻）

03-012 leftover JS Channel 译帧已关。本轮再核 public facade：

- wrapping Channel / finalize 当 `@prologue/sdk/model` **过薄**。Runtime publication、P1 field leak、ITEM-01 unavailable cut 仍开。
- **KEEP_BLOCKED。** 不得把本页标 ready。不得占用 `FX-ITEM-03-022`。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）

03-010 leftover remaining unique 已关：dispatched create 后 duck-type `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}`。本轮再核 public facade：

- wrapping leftover-pin finalize 当 `@prologue/sdk/model` **过薄**。Runtime publication、P1 field leak、ITEM-01 unavailable cut 仍开。
- wrapping leftover-pin finalize 当 typed `T` **过薄**。03-011 leftover remaining unique 仍不 iterate。
- wrapping leftover-pin Channel / finalize 当 public barrel **过薄**。
- **KEEP_BLOCKED。** 不得把本页标 ready。不得占用 `FX-ITEM-03-022`。不得把 03-010 / 03-011 / 03-013 整页标 ready。

**不可开始开发。** Public facade 不是把当前 `contract.md` 中所有 `export` 语句复制进一个 barrel。它必须只重导出已 accepted 的 P0 source types，给 App 一条真实取得同一组 application services 的路径，并把 P1、internal Port/adapter/Host、secret-bearing record、raw Provider wire、repository writer与产品/UI DTO精确挡在边界外。Testing facade必须复用同一生产 reducer/service/state machine，只增加显式、capability-honest 的 test control；Mock不能成为第二模型运行时。

当前 source 同时存在三类不可实现矛盾：

1. `Runtime` 只有 identity/state/Host truth/shutdown，`RuntimeAdapterAttachment` 只有 detach，没有 module facade publish/read mechanism；但 ITEM-03 用 `runtime.credentials/models/modelCalls/...` 描述 public surface。
2. P0 `ModelCallStartInput` 已含 P1 `failoverPolicyRef`，单一 `ModelDomainError` 又含 diagnostic/fallback/failover/endpoint/query P1 codes；照当前类型重导出会违反 ACT-019 的 P1 exact-absent 门。
3. ACT-019 四文件候选没有 authoritative contract test；`@prologue/sdk/model`与`@prologue/sdk/testing`当前 ITEM-01 cut仍为`unavailable`，本 Item又无权修改entrypoint plan/API Report/package manifest。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-019-01` | 直接前置 ACT-005/007/008/010/013/014/017未全部accepted；其中008/010/013/014/017仍为`incomplete / blocked` | 各Action及真实上游owner | 先按对应WO关闭全部source gap并验收真实exports；ACT-019只能re-export/compose accepted source，不能用local declaration、stub或test double补生产前置 |
| `BLOCK-03-019-02` | `Runtime`与`RuntimeAdapterAttachment`没有Model facade publication/acquisition Contract；App无法从`createRuntime`结果取得`credentials/models/modelCalls/modelAvailability/modelUsageBudgets` | ITEM-02 Runtime type/lifecycle owner + ITEM-01 composition owner；ITEM-03只定义Model facade shape | 唯一owner冻结一种exact mechanism并验收：把accepted `ModelRuntimeApi`绑定到ready Runtime/module attachment，shutdown/detach/unavailable语义闭合；不得由`public.ts`建global registry、WeakMap、第二Runtime或owner输入 |
| `BLOCK-03-019-03` | current public section只是散装interface，没有`ModelRuntimeApi` exact property set、source type owner、facade identity或capability unavailable行为 | ITEM-03 Contract/ACT-019 | 接受第5.1节五属性只读facade；每个value必须`Object.is` accepted application service，public layer不wrap/copy状态机 |
| `BLOCK-03-019-04` | current P0 `ModelCallStartInput<T>`含P1 `failoverPolicyRef`；任何直接重导出都会泄漏failover exact ref与mixed-priority input | ITEM-03 ACT-010/018/020 Contract owner | P0 source type移除该字段；ACT-020以独立`ModelCallStartInputP1<T>`或byte-equivalent additive extension拥有P1字段。P1不得回写P0 declaration/digest |
| `BLOCK-03-019-05` | monolithic `ModelDomainError.code`包含P1 diagnostic/fallback/failover/endpoint/query codes及internal Provider codes，无法产生P0 exact union | ITEM-03 Contract/error owner | 接受第5.3节`ModelP0ErrorCode/ModelPublicError`或byte-equivalent split；P0 methods只抛P0 safe shape，ACT-020另加P1 error type，不从P0 barrel导出internal classifier |
| `BLOCK-03-019-06` | 全局要求缺module/Host capability统一`CAPABILITY_UNAVAILABLE`，但current Model error union无此code，且未说明缺Model module时如何取得/拒绝facade | ITEM-01/02 composition + ITEM-03 public error mapping | source owner冻结ready/unavailable acquisition与`CAPABILITY_UNAVAILABLE=(never,contract_review或明确reconfigure recovery)`的exact safe policy；外部effect/write=0 |
| `BLOCK-03-019-07` | `ModelDefinition.provider`要求`ProviderAdapterBindingV1`，但provider descriptor/binding factory/registry均internal且ACT-019禁止导出；App没有合法取得binding的public producer | ITEM-03 CTR-001/003/ACT-001/007/019 | 冻结唯一safe binding producer或调整public create input而不改变catalog stored truth；不得让App手写fingerprint、导出callback/registry/raw adapter，或按provider name猜binding |
| `BLOCK-03-019-08` | WO013目标`UsageReceiptV1`与current `UsageReceipt`在schema/digest/time/provenance/pricing/codec上漂移；ACT-019又要求exact usage receipt type | ITEM-03 ACT-013/CTR-005 | 先accepted唯一public receipt source/name；ACT-019只type-re-export immutable receipt，不导出commit/repository/get/list/query API |
| `BLOCK-03-019-09` | WO014目标`ModelAvailabilitySnapshotV1/reason`与current open `reasonCode:string`、cursor/source语义不一致 | ITEM-03 ACT-014/CTR-007 | 先上收并accepted closed availability API/source；public facade不得先导出open string或用diagnostic history伪造P0 readiness |
| `BLOCK-03-019-10` | WO017已证明current `UsageBudgetApi.evaluate(caller refs/maximum)`不能授权dispatch；目标变为configure/get/preview + internal reserve/settle，类型/错误均漂移 | ITEM-03 ACT-017/CTR-009 | 先accepted WO017目标public types与internal split；ACT-019不得导出unsafe evaluate、ledger/reservation writer或Agent Run control |
| `BLOCK-03-019-11` | `SecretIngress`、`ExactRef`、`OperationHandle`、`StablePage`、`JsonSchema`分别归ITEM-02/04/06/05；public.ts若复制或随意重导出会建立第二owner/循环 | 各shared type owner + ITEM-03 facade | 第5.2节冻结type-only import/re-export policy：Model subpath只导出Model-owned symbols；foreign types只出现在declaration import，不shadow、不再导出，consumer从其正式entrypoint取得 |
| `BLOCK-03-019-12` | current Plan没有exact P0 named value/type export set、source path、type-only/value classification、P1/internal deny set或API digest preimage | ITEM-03 ACT-019 Plan/Contract | 接受第5.2/5.5节closed export manifest与canonical digest；fixture用literal sets，test以TypeScript compiler AST/declaration graph独立枚举 |
| `BLOCK-03-019-13` | `packages/sdk/src/testing/model.ts`没有任何TestKit API、capability declaration、failure injection、restart或security claim Contract | ITEM-03 ACT-019 + CTR-ITEM-01-005 | 接受第5.4节exact `createModelTestKit` surface；testing只增加test controls，返回同`ModelRuntimeApi`，缺注入能力明确unavailable，securityEvidence固定none |
| `BLOCK-03-019-14` | ModelCall TestKit需要Session/Operation/Event/Resource与Host/Policy seams；ACT-019 prerequisites没有accepted ITEM-04 TestKit/public facade、ITEM-12 policy fake或shared composition source | ITEM-04 ACT-010/014-A、ITEM-02 testing、ITEM-12 testing；ITEM-03只组合 | 增加最小accepted producer leaves并冻结exact test composition input；不得接受任意sessionRef、伪造terminal、绕过Operation owner或把scripted Provider称为network/Host evidence |
| `BLOCK-03-019-15` | Plan四文件没有`public-p0-contract.test.ts`；fixture/example自身不能证明named export、type relations、runtime/testing parity与deny scan | ITEM-03 ACT-019 Plan | 增加第五文件`packages/sdk/test/item-03/public-p0-contract.test.ts`并接受第7节76-case fixture/16 assertions/四条direct gates |
| `BLOCK-03-019-16` | `examples/minimal-model/src/main.ts`没有同目录package/tsconfig owner；repo package exports指向不存在的dist，当前source-binding cut又把model/testing标为unavailable，无法直接public-import compile | ITEM-01 package/source-binding/clean consumer/starter owner；ITEM-03只拥有example fragment | 本WO仅写public-import consumer fragment与static deny；真正package resolution/declaration compile必须由accepted ITEM-01 activation cut+external clean tarball gate完成。不得用relative source/deep import或tsconfig paths伪造 |
| `BLOCK-03-019-17` | ACT-019不能修改ITEM-01 export manifest/entrypoint plan/API Report/package manifest；source文件存在不等于`@prologue/sdk/model` implemented | ITEM-01 explicit source-binding release-cut owner | 在五文件验收后由ITEM-01独立revision绑定accepted public/testing fragment digest，生成API Report并跑tarball/clean consumer；本WO不得写dist、package.json或把import-resolvable空entry记为能力 |
| `BLOCK-03-019-18` | `@prologue/sdk/testing`是跨Item单一entrypoint；无aggregator明确如何合并`testing/model.ts`且保持ITEM-02等既有exact exports不变 | ITEM-01 testing source-binding/API Report owner | 接受additive testing aggregation cut，逐owner fragment exact digest合并；ACT-019只交付Model fragment，不能覆盖、复制或删除其他Item testing exports |
| `BLOCK-03-019-19` | `FX-ITEM-03-022`仅一句目标，没有closed schema、export/type relation、consumer、P1/internal deny、Mock capability、restart或independent oracle | ITEM-03 ACT-019 Plan | 接受第7.1节exact 76-case fixture与literal digest；禁止production barrel生成expected或snapshot update覆盖fixture |
| `BLOCK-03-019-20` | Plan一面声明P0覆盖`M-10b`，一面ACT-019明确P0不export failover；requirements把`M-10b`标P1 | ITEM-03 Plan + requirements mapping owner | 把ACT-019/P0 coverage修正为`M-01～M-08`及其P0 supporting IDs；`M-10b`只由ACT-018/020 P1闭合，不用空ref/type claim P0完成 |
| `BLOCK-03-019-21` | ACT-020要求“P0 facade digest不变”，但ACT-019没有定义public/testing/export-set/facade-shape基线digest | ITEM-03 ACT-019/020 + ITEM-01 API owner | 接受第5.5节四个baseline digest；ACT-020只能新增P1 files/exports，不修改本WO五文件或P0 digests |
| `BLOCK-03-019-22` | 四消费者/Function/Agent/ITEM-11/24/27/30需要同一facade，但没有consumer compile/parity set与Adeptify/Nexus/UI canary | ITEM-03 ACT-019 fixture/test；真实迁移仍归consumer/ITEM-30 | 接受第6/7节consumer矩阵；只证明public boundary，不复制产品DTO或把consumer repo作为runtime dependency |

解锁顺序：`01/07～10/14`先关闭真实producer；`02/03/06`冻结唯一production facade acquisition；`04/05/11/12`冻结P0 declaration与export set；`13/15/16/18/19`冻结Testing/consumer oracle；最后由ITEM-01关闭`17`并签发API/tarball cut，`20/21/22`复核priority与downstream。二十二项全部accepted前，设计状态不能改为`ready`。

## 1. 功能与目标

### 1.1 用户结果

本任务目标交付 P0 **Model public facade、capability-honest TestKit fragment与最小public consumer**：

- App只从`@prologue/sdk/model`获得Credential、Model catalog/resolution、ModelCall、immutable Usage receipt、Availability与Runtime/Session UsageBudget的P0 public Contract；不deep import。
- production composition交付一个只读`ModelRuntimeApi`，五个属性直接指向accepted application services；facade本身无repository、network、idempotency map或状态机。
- `@prologue/sdk/testing` additive暴露`createModelTestKit`；它返回同一个`ModelRuntimeApi`形状、确定性fixtures/failure schedules和诚实capability declaration。
- TestKit未注入真实Host/network/secure content/cross-process durability时固定声明`securityEvidence="none"`，不能因happy-path成功冒充生产安全。
- minimal consumer只使用公开package specifier，完成exact resolution→ModelCall→OperationHandle/result的typed链；无Adeptify/Nexus/raw Provider/UI DTO。
- P1 diagnostics、fallback、failover、endpoint、usage query及全部internal symbols在runtime/type/declaration/API Report中exact absent；ACT-020后续additive扩展而不改P0 digest。

覆盖：`M-01～M-08`、`ADM-07`、`SEC-01`、`SEC-04`、`KIT-03`的Model slice、`BEH-ITEM-03-013`、`BEH-ITEM-03-014`；`M-10/M-10b/U-01/M-09`不由本P0 Action声称完成。

### 1.2 明确非目标

- 不实现或导出Provider adapter registry/callback、Provider wire request/frame/state/failure、network Host Port、credential Host Port、AtomicStore/Admin/Operation repository或Policy enforcement Port。
- 不导出secret read/export、secure-content ref/use token、AAD、credential internal phase/record、private fingerprint或Host raw error。
- 不导出P1 diagnostic/fallback/failover/endpoint/usage query types、methods、errors、fixtures或placeholder property。
- 不创建新的Runtime/Operation/Attempt/Event/Usage/Resource/Model/Credential state owner，不wrap mutation改变CAS/idempotency/error语义。
- 不写root package entrypoint、package.json/export manifest/API Report/dist/tarball/lock/generated file；这些归ITEM-01。
- 不实现UI picker/dialog/status bar、route/store/view-model、产品Model preference、Journey/Exhibition/Project/Document或Adeptify compat别名。
- 不让example用relative SDK source、workspace/path/git依赖、tsconfig paths、deep import或真实Provider key/network。
- 不写Rust/Cargo/Tauri/ACL/Keychain/SQLite；TestKit不证明这些能力。

## 2. 必要背景与系统边界

### 2.1 Public facade为什么不是barrel

一个类型能从源文件`export`，不代表它适合SDK消费者。Domain/Port/Application源码中会同时存在public DTO、internal state、factory、repository、Host token和test seam。ACT-019必须按source owner逐项重导出允许的public symbols，并用独立declaration oracle证明禁止项不存在；禁止用`export *`依赖未来目录内容。

Facade只有路由能力：它把调用交给既有application service，返回原Promise/AsyncIterable/value/error。它不能验证第二遍并改变错误优先级、缓存latest snapshot、把unknown转成功、自动retry或读取repository。

### 2.2 P0/P1 split

| Slice | P0 ACT-019 | P1 ACT-020 |
|---|---|---|
| Credential/Model CRUD + resolution | export | 复用，不修改 |
| ModelCall base input/options/structured | export；无failover field | additive P1 call input/ref |
| immutable Usage receipt | type-only export | query API/list/summary |
| Availability | inspect/list | diagnostics/history additive |
| UsageBudget | configure/get/preview；dispatch reserve internal | 可复用，不接管Agent Run |
| fallback/failover/endpoint | exact absent | 独立public-p1/testing-p1文件 |
| P0 digest | 建立baseline | 必须byte-identical |

### 2.3 唯一owner矩阵

| 事实/能力 | 唯一owner | ACT-019权限 |
|---|---|---|
| Credential/Model/Resolution/Call/Usage/Availability/Budget types | 各前置Action source文件 | explicit type/value re-export；不复制interface |
| Model application service state/side effects | ACT-005/007/008/010/013/014/017 | 保存引用并转交；不wrap状态机 |
| Runtime identity/lifecycle/attachment | ITEM-02 | 消费accepted facade binding；不建第二Runtime |
| Operation/Event/ResultResource | ITEM-04 | public type引用/调用既有handle；不写repository/journal |
| Provider/Host/Policy enforcement | ITEM-03 internal + ITEM-02/12 | 不public；TestKit只scripted capability |
| package entrypoint/API Report/tarball/clean consumer | ITEM-01 | 提交source fragment/digest供后置cut |
| P1 public surface | ACT-020 | exact deny，保存P0 baseline |
| App UI/product metadata | ITEM-27/App | 只消费safe snapshots；不进入facade |

### 2.4 source pins

执行前必须逐项accepted且path/export/version/digest闭合：

| Source | ACT-019消费事实 |
|---|---|
| WO-ITEM-03-005/006 | safe Credential public types/service；SecretIngress唯一source；无Host/secure ref export |
| WO-ITEM-03-007/008 | Model public types/service、safe binding producer、exact resolution receipt |
| WO-ITEM-03-009/010/011/012 | P0 call input/output、single orchestrator、structured/resource/network enforcement；internal wire exact absent |
| WO-ITEM-03-013 | immutable terminal-bound public Usage receipt source |
| WO-ITEM-03-014 | closed P0 Availability source |
| WO-ITEM-03-017 | safe public UsageBudget configure/get/preview；internal reserve/ledger exact absent |
| accepted ITEM-04 P0 public/TestKit producers | OperationHandle/public refs与Model TestKit真实Operation/Event/Resource composition |
| accepted ITEM-02/06/12 testing producers | capability-honest Host/Admin/Policy fake；不声明production security |
| ITEM-01 CTR-001/005 +后置source-binding cut | package/testing policy、API Report、clean tarball activation |

任一source缺失、未accepted、symbol path/name/shape漂移或P1混入，执行在首个产品写入前返回`precondition_failed`。不得用barrel alias、ambient declaration、`any`、type assertion、local mock或example反向补source。

## 3. 架构位置与调用链

### 3.1 production调用链目标

```text
App
→ ITEM-01/02 accepted Runtime composition obtains ModelRuntimeApi
→ ModelRuntimeApi.credentials | models | modelCalls | modelAvailability | modelUsageBudgets
→ exact accepted ITEM-03 application service
→ Domain → narrow Port → Host/Provider/ITEM-04/06/12
→ immutable snapshot/receipt/OperationHandle/event/error
```

`public.ts`只定义/重导出P0 declaration与facade shape。production facade publish/read机制属于`BLOCK-03-019-02`唯一owner；本WO不能用module-global singleton或传owner/services的public factory替代。

### 3.2 TestKit调用链目标

```text
Test App → @prologue/sdk/testing createModelTestKit(options)
→ closed options + explicit capability declaration
→ accepted ITEM-02/04/06/12 test seams
→ same ITEM-03 application factories + production reducers/codecs/errors
→ ModelRuntimeApi (same property/method/type shape)
→ scripted Provider outcome / deterministic fake receipts
→ inspect only bounded call counts/state refs; securityEvidence="none"
```

Test control不能从`ModelRuntimeApi`取得；它只存在于returned kit的`control/inspect/restart`窄面。production facade与testing facade在相同input/schedule下的public result/state/error必须byte-equivalent，只有capability/security declaration不同。

### 3.3 minimal consumer目标

```text
public imports only:
  @prologue/sdk/model
  @prologue/sdk/session（仅exact Session public type/API）
  @prologue/sdk/testing（测试运行）
→ obtain ModelRuntimeApi from accepted TestKit or production composition
→ models.resolve(exact/purpose)
→ modelCalls.start(closed P0 input; no failover)
→ OperationHandle.events/result
→ typed terminal result + immutable usage ref/type
```

example不得直接register raw adapter、读secret、构造Host use token、访问Operation repository或声称TestKit为真实Tauri/network。

### 3.4 模块职责与目标范围

Plan关闭`BLOCK-03-019-15`后，本WO目标allowlist恰好五个文件：

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `packages/sdk/src/model/public.ts` | explicit P0 named re-exports、`ModelRuntimeApi` facade shape与P0 baseline constants/value | business validation/state/I/O、export-star、P1/internal symbol |
| `packages/sdk/src/testing/model.ts` | `createModelTestKit`、closed test options/capability/control/observation；组合production services | 第二domain/service、fake production security、raw Host/Provider escape |
| `examples/minimal-model/src/main.ts` | public-import-only minimal typed consumer fragment | package config、real key/network、relative/deep import、product DTO |
| `packages/sdk/test/fixtures/item-03/model-public-p0-v1.json` | literal export/type/facade/testing/consumer/deny oracle | production-generated expected、secret/body/path/UI payload |
| `packages/sdk/test/item-03/public-p0-contract.test.ts` | TypeScript AST/type relation、runtime/testing parity、static consumer/deny tests | candidate self-approval、package activation、Host security claim |

本WO不写Rust。若发现需要Host/native/package source，返回对应owner gap，不扩大allowlist。

## 4. 技术逻辑

### 4.1 explicit named export算法

1. 从accepted source pin table读取exact named exports；source path/name/digest不符立即precondition failure，零写入。
2. 按第5.2节manifest逐项写显式`export type { ... } from "...js"`或`export { ... } from "...js"`；禁止`export *`、namespace export、default export和runtime directory discovery。
3. Shared foreign types只用`import type`支撑declaration，不从Model subpath重导出；防止`ExactRef`/Operation/Schema出现第二owner。
4. `ModelRuntimeApi`只组合五个accepted API references，属性顺序和exact set固定；construction/binding时递归freeze outer object但不clone/wrap service。
5. public module import必须side-effect free：不读env/clock/path/network、不创建Store/Runtime/registry、不attach adapter、不注册Provider。
6. P1/internal deny AST scan在type/value/declaration三层执行；字符串未命中不足以证明，因为alias/namespace/export-star同样禁止。

### 4.2 facade binding、lifecycle与capability truth

- facade publish/read由`BLOCK-03-019-02`的accepted Runtime owner实现；ACT-019只接受一个已验证ready binding，不接收public owner/Host/repository/service override。
- Runtime非ready、module disabled/unavailable、attachment drift或detach后调用取得facade必须稳定`CAPABILITY_UNAVAILABLE`且application/Provider/Store调用0；已经取得的stale facade不能跨Runtime instance继续授权。
- Runtime ready期间outer facade与五个service引用identity稳定；不根据method call重新lookup latest module，也不mutate capability truth。
- shutdown先由Runtime operation gate/adapter owner阻止新调用；in-flight Operation按ITEM-04 truth完成或reconcile。facade不abort/retry/settle第二次。
- capability truth、module fingerprint与facade shape digest必须绑定同一个accepted source cut；空barrel、类型可解析或测试成功不能把unavailable变ready。

### 4.3 P0/P1 declaration partition

- P0 `ModelCallStartInput<T>` own keys不含`failoverPolicyRef`；P1只能在`public-p1.ts`声明独立extension type，不module-augment、不declaration-merge P0 interface。
- P0 `ModelPublicError.code`只含P0 codes；P1 error codes只由ACT-020类型导出。internal provider/host/admin codes必须在application边界映射后才能到public。
- P0不保留`diagnostics?:never`、`failover?:never`等placeholder；exact absence才能让API Report区分priority。
- ACT-020只新增P1 files与testing fragment；不得修改本WO五文件。任何需要改P0 source即breaking/contract review，不可称additive。

### 4.4 TestKit construction与parity

1. options是closed copied graph；先验证schema/seed/capabilities/provider program，再创建任何fake/store/service。invalid时side effect0。
2. capability IDs按fixed rank排序唯一；未请求/未由accepted fake提供的capability为unavailable，factory不能自动补齐。
3. TestKit组合accepted production Domain/Application factories与accepted test Ports；不得复制validator/preimage/error/state reducer。
4. scripted Provider program只描述safe canonical terminal schedule，不暴露raw HTTP/SSE/header/endpoint/credential。每step消费exact一次，replay由Operation idempotency返回old truth而不消费next step。
5. `inspect()`只返回bounded counters/exact refs/digests与capability truth；不返回prompt/response/secret/provider body/repository row/path。
6. `restart()`仅模拟新的Runtime object复用显式test durable fake；声明`durabilityEvidence="simulated"`、`securityEvidence="none"`。它证明recovery reducer/call count，不证明process kill/SQLite/Keychain。
7. fault/response-loss只有closed one-shot points；fired后不可rearm，new schedule必须new kit。unknown不能自动dispatch。
8. same seed/options创建两个独立kit可产生deterministic observable IDs，但不共享mutable state；same kit CAS/idempotency/concurrency仍走production semantics。

### 4.5 example约束

- source只允许static imports from `@prologue/sdk/model`、`@prologue/sdk/session`、`@prologue/sdk/testing`；production-only fragment可type-importroot-owned shared types。
- example导出一个bounded async function，不在module import时运行，不读env/argv/file/network，不内嵌API key。
- input包含already-authorized `ModelRuntimeApi`、exact Session ref、exact/purpose selection、bounded text和idempotency key；不接受owner、Provider URL/header、raw adapter或failover。
- function先resolve，再start P0 call，返回`OperationHandle`或awaited terminal result（由accepted Contract二选一并冻结）；不捕获后换model，不调用internal testing control。
- TestKit demonstration必须明确`securityEvidence="none"`；真实Tauri swap只由ITEM-01 starter/Host evidence验证。

### 4.6 幂等/CAS/并发/crash invariant

Public layer没有自己的command identity、CAS、queue、clock或recovery state：

- same key/same fingerprint、different fingerprint、revision race全部原样委托对应application service；facade不memoize Promise或改key。
- 两个consumer并发调用同service共享accepted repository linearization；facade不serialise、不last-write-wins。
- ModelCall crash/response loss沿ITEM-04 Operation/Attempt fence；Usage/Availability/Budget沿各owner恢复。public/testing wrapper不能自动retry。
- Runtime restart必须从accepted composition重新取得新facade；旧facade不跨instance。TestKit restart只使用显式simulated capability。
- facade构造/consumer response loss无独立durable window，因为它不写；任何部分业务commit都由source owner inspect/replay。

## 5. Contract

### 5.1 production facade target

```ts
export interface ModelRuntimeApi {
  readonly credentials: CredentialApi;
  readonly models: ModelApi;
  readonly modelCalls: ModelCallApi;
  readonly modelAvailability: ModelAvailabilityApi;
  readonly modelUsageBudgets: UsageBudgetApiV1;
}
```

五属性exact own enumerable只读data properties，按上面顺序创建，值分别为accepted service object且`Object.is`相等；outer object frozen。无`providers`、`usage` query、diagnostics/fallback/failover/endpoints、testing/control/host/repository。如何从production Runtime取得该object仍由`BLOCK-03-019-02`上游冻结，不能在本WO猜factory或global lookup。

### 5.2 P0 named export target

`public.ts`无default/namespace/export-star。目标value export exact为：

```text
modelCallOutputType
```

目标type export分组如下；每个symbol只能从其accepted唯一source重导出，最终exact spelling须在`BLOCK-03-019-08～12`关闭后写入fixture：

```text
Credential:
  CredentialApi, CredentialCreateInput, CredentialDeleteInput,
  CredentialMutationReceipt, CredentialReplaceInput, CredentialSnapshot,
  CredentialState

Model catalog/resolution:
  BindModelPurposeInput, ClearModelPurposeBindingInput, ModelApi,
  ModelCapabilities, ModelCreateInput, ModelDefinition, ModelDeleteInput,
  ModelDeleteReceipt, ModelListInput, ModelMutationReceipt,
  ModelOptionCapabilities, ModelPurposeBindingReceipt,
  ModelPurposeBindingSnapshot, ModelResolutionReceipt, ModelSnapshot,
  ModelUpdateInput, ResolveModelInput

Model call:
  CanonicalModelMessage, CanonicalModelPart, ModelCallApi,
  ModelCallOptions, ModelCallStartInput, ModelOptionResolutionReceipt,
  ModelToolChoice, ModelToolDefinition, StructuredMode

Usage/availability/budget:
  UsageReceiptV1,
  ModelAvailabilityApi, ModelAvailabilityReasonCode,
  ModelAvailabilitySnapshotV1, ModelAvailabilityState,
  UsageBudgetApiV1, UsageBudgetConfigureInputV1, UsageBudgetLimitsV1,
  UsageBudgetPreviewInputV1, UsageBudgetPreviewReceiptV1,
  UsageBudgetScopeV1, UsageBudgetSnapshotV1

Facade/error:
  ModelP0ErrorCode, ModelPublicError, ModelRuntimeApi
```

若accepted上游选择无`V1` public alias或不同source name，必须先更新Item Contract与本清单/fixture，不能由executor自行alias。`ProviderAdapterBindingV1`的public处置取决于`BLOCK-03-019-07`：在safe producer accepted前不能加入或从`ModelDefinition`中暗漏；这是本页保持incomplete的精确原因之一。

Exact P1/internal deny至少包括：`UsageApi/UsageQuery/UsageSummary*`、`ModelDiagnostic*`、`ModelFallback*`、`Failover*`、`ModelEndpoint*`、all provider adapter/descriptor/attachment/wire/stream/failure symbols、CredentialHost/record/patch/use token、ModelCatalogAdmin/registration/error factory、Usage repository/commit/budget ledger/reservation、ModelNetworkHostPort、owner/store/clock/policy/Operation command ports、Adeptify/Nexus/UI types。

### 5.3 P0 error target

```ts
export type ModelP0ErrorCode =
  | "CAPABILITY_UNAVAILABLE"
  | CredentialErrorCode
  | ModelAdminErrorCode
  | "MODEL_RESOLUTION_AMBIGUOUS"
  | "MODEL_CAPABILITY_MISMATCH"
  | "MODEL_REF_STALE"
  | "MODEL_INPUT_INVALID"
  | "MODEL_OPTION_UNSUPPORTED"
  | "MODEL_TOOL_DEFINITION_STALE"
  | "MODEL_TOOL_CHOICE_UNAVAILABLE"
  | "NETWORK_DENIED"
  | "NETWORK_ENFORCEMENT_UNAVAILABLE"
  | "MODEL_TIMEOUT"
  | "MODEL_CANCELLED"
  | "PROVIDER_ERROR"
  | "OUTPUT_VALIDATION_FAILED"
  | "MODEL_AVAILABILITY_UNAVAILABLE"
  | UsageBudgetErrorCodeV1
  | "USAGE_UNAVAILABLE"
  | "CURSOR_INVALID"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED";

export interface ModelPublicError extends Error {
  readonly code: ModelP0ErrorCode;
  readonly retry: "never" | "same_operation" | "new_operation" | "after_reauth" | "after_policy_change";
  readonly recovery: "fix_input" | "refresh_ref" | "reauthenticate" | "retry_as_new" | "reconcile" | "contract_review";
  readonly providerId?: string;
  readonly modelRef?: ExactRef<"model">;
  readonly operationRef?: ExactRef<"operation">;
  readonly causeRef?: string;
}
```

This union只能组合accepted P0 source codes；重复literal在canonical export matrix去重。error由source service创建，public.ts不提供factory/class/wrapper。own enumerable safe context及message/name/stack/freeze继续服从各source唯一policy；P1/internal code不得通过unknown string逃逸。

### 5.4 Testing target

```ts
export type ModelTestCapabilityIdV1 =
  | "credential_fake"
  | "model_catalog"
  | "model_resolution"
  | "model_call_scripted"
  | "usage_receipt"
  | "model_availability"
  | "usage_budget";

export interface ModelTestCapabilityDeclarationV1 {
  readonly schemaVersion: 1;
  readonly capabilities: readonly Readonly<{
    id: ModelTestCapabilityIdV1;
    state: "available" | "unavailable";
    reasonCode?: string;
  }>[];
  readonly securityEvidence: "none";
  readonly networkEvidence: "scripted" | "none";
  readonly durabilityEvidence: "simulated" | "none";
  readonly declarationDigest: `sha256:${string}`;
}

export type ModelTestProviderOutcomeV1 =
  | Readonly<{
      kind: "completed";
      text: string;
      inputTokens: number;
      outputTokens: number;
      costMicros: bigint | null;
    }>
  | Readonly<{
      kind: "failed";
      code: "AUTH" | "RATE_LIMIT" | "INVALID_REQUEST" | "CONTENT_FILTER" | "UNAVAILABLE" | "TIMEOUT" | "PROTOCOL";
      dispatch: "known_not_dispatched" | "dispatched_terminal";
    }>
  | Readonly<{ kind: "unknown_after_dispatch" }>;

export interface CreateModelTestKitOptionsV1 {
  readonly schemaVersion: 1;
  readonly seed: `sha256:${string}`;
  readonly capabilities: readonly ModelTestCapabilityIdV1[];
  readonly providerProgram: readonly Readonly<{
    stepId: string;
    expectedRequestFingerprint: `sha256:${string}`;
    outcome: ModelTestProviderOutcomeV1;
  }>[];
  readonly faultPlan?: Readonly<{
    faultId: string;
    point: "before_dispatch" | "after_dispatch_before_terminal" | "after_terminal_before_response";
    occurrence: number;
  }>;
}

export interface ModelTestObservationV1 {
  readonly schemaVersion: 1;
  readonly consumedProviderSteps: number;
  readonly providerDispatchCount: number;
  readonly operationCount: number;
  readonly attemptCount: number;
  readonly usageReceiptCount: number;
  readonly reconciliationRequiredCount: number;
  readonly observationDigest: `sha256:${string}`;
}

export interface ModelTestKitV1 {
  readonly model: ModelRuntimeApi;
  readonly capabilityDeclaration: ModelTestCapabilityDeclarationV1;
  inspect(): ModelTestObservationV1;
  restart(): Promise<ModelTestKitV1>;
}

export declare function createModelTestKit(
  input: CreateModelTestKitOptionsV1,
): Promise<ModelTestKitV1>;
```

Bounds：capabilities按上述rank严格升序/unique；provider steps `0..64`，stepId `1..64` safe ASCII且unique；text `0..65536` UTF-8 bytes；tokens `0..2147483647`；known cost `0..9223372036854775807`，fixture decimal string；fault occurrence `1..32`。options/result detached/deep-frozen，无caller alias。provider program只测试canonical ModelCall behavior，不导出raw frames/headers/body。`restart`可用性的exact dependency仍受`BLOCK-03-019-14`约束。

Testing named value export exact只新增`createModelTestKit`；type exports exact为上面六个interface/type。它们由ITEM-01 additive汇总到`@prologue/sdk/testing`，不从`@prologue/sdk/model`或root重导出。

### 5.5 canonical preimages/digests

使用accepted SHA-256与`FRAME(x)=u32be(length)||bytes`；UTF-8 string、source ref/path/digest与sorted symbol arrays逐项frame，禁止JSON key iteration/locale sort/clock/path/random。

```text
public-export-set-v1 =
  "prologue-model-public-export-set-v1\0"
  || FRAME("@prologue/sdk/model")
  || FRAME(value-count || sorted value names)
  || FRAME(type-count || sorted type names)
  || FRAME(deny-count || sorted deny names)
  || FRAME(source-pin-count || each source path + source digest)

testing-export-set-v1 =
  "prologue-model-testing-export-set-v1\0"
  || FRAME("@prologue/sdk/testing:model-fragment")
  || FRAME(value-count || sorted value names)
  || FRAME(type-count || sorted type names)
  || FRAME(source-pin-count || each source path + source digest)

facade-shape-v1 =
  "prologue-model-facade-shape-v1\0"
  || FRAME("credentials") || FRAME("models") || FRAME("modelCalls")
  || FRAME("modelAvailability") || FRAME("modelUsageBudgets")
  || FRAME(each accepted API source digest)

consumer-import-set-v1 =
  "prologue-model-consumer-import-set-v1\0"
  || FRAME(sorted public specifiers)
  || FRAME(example source digest)
```

四个baseline digest分别是public export、testing fragment、facade shape、consumer import set。ACT-020和ITEM-01 source-binding必须引用同一literal digest；fixture expected由test-only Node crypto独立计算，不调用production constant生成。

### 5.6 Contract六要素

| Surface | Input | Output | Stable errors | Mock/test double | Consumer/version |
|---|---|---|---|---|---|
| `ModelRuntimeApi` acquisition | accepted ready Runtime/module binding；无owner/service public injection | frozen five-service facade | capability unavailable + Runtime safe errors | TestKit returns same shape | App/Function/Agent/ITEM-27/30；facade1 |
| Credential/Model/Call/Availability/Budget | existing public inputs | exact existing snapshots/receipts/handles | accepted P0 union | same production services over test Ports | four consumers；follow source major |
| immutable Usage receipt type | no public commit/get input | type projection only | none at barrel | fixture/parity reads Operation output | budget/consumer；receipt schema1 |
| `createModelTestKit` | closed seed/capabilities/program/fault | kit + same facade + honest declaration | three ITEM-01 Mock codes + P0 source errors | itself testing surface | tests/starter/clean consumer；testing1 |
| minimal consumer fragment | ModelRuntimeApi + Session ref + bounded input/key | typed Operation/result | underlying P0 errors only | TestKit/real composition parity later | starter guidance；not package API |

Breaking：remove/rename/export-kind change、P0 property/input/error/state change、foreign type owner change、testing capability/security claim change、baseline preimage或production acquisition语义。Additive：accepted new P0 type/method under SemVer review；P1仍必须走ACT-020 split。Mock不能添加production-only安全承诺。

## 6. 行为与边界

### 6.1 positive/boundary matrix

| Case | Input/schedule | Exact result |
|---|---|---|
| module import | import `@prologue/sdk/model` | exact one value + frozen type export set；side effects0 |
| ready facade | accepted five services | outer frozen；properties exact；`Object.is` service identity |
| credential/model delegation | valid create/update/CAS | original receipt/error/revision；facade state0 |
| exact resolution/call | purpose/exact → start | same accepted OperationHandle/events/result |
| usage receipt | terminal handle exposes accepted receipt type/ref | no public commit/get/query API |
| availability | inspect/list | closed P0 state/reason only；diagnostic absent |
| usage budget | configure/get/preview | no caller authorization token；reserve/ledger absent |
| TestKit minimal | explicit capabilities + one completion | same public result；dispatch count1；security none |
| same-key replay | same call twice | underlying provider count unchanged；program step not consumed twice |
| exact boundary | 64 program steps/65536-byte text/32nd fault | accepted；+1 rejected before state |

### 6.2 negative/security matrix

| Case | Exact result/call counts |
|---|---|
| module unavailable/detached | `CAPABILITY_UNAVAILABLE`；all business calls0 |
| P1 symbol/field/error in P0 declaration | contract test fail；source not accepted |
| export-star/default/namespace/deep source alias | static fail |
| raw Provider/Host/Store/Operation writer export | static/API fail |
| credential internal ref/token/phase/secret fingerprint export | static/type fail；secret scan0 |
| forged Provider binding | until safe producer accepted, public Model create unavailable/blocked；no registry guess |
| TestKit missing requested capability | `MOCK_CAPABILITY_NOT_CONFIGURED`；no fallback fake |
| TestKit claims Tauri/Keychain/network/cross-process | `MOCK_SECURITY_CLAIM_FORBIDDEN` |
| production/testing type/state/error drift | `MOCK_CONTRACT_MISMATCH` |
| example relative/deep/Adeptify/Nexus/UI import | static fail |
| example env/key/fetch/path | static fail；real network0 |
| foreign owner/ref | source service safe not-found/mismatch；facade不泄漏 |

### 6.3 recovery/concurrency matrix

| Case | Exact oracle |
|---|---|
| two facade reads same Runtime | same accepted facade identity或source-defined byte-equivalent binding；无duplicate attach |
| shutdown vs new call | Runtime gate winner；new call unavailable，in-flight沿Operation truth |
| model update/delete race | source CAS one winner；facade无retry |
| call replay concurrency | oneOperation/Attempt path；provider step once |
| provider response loss | TestKit/production均Operation unknown/reconcile；no next program auto consume |
| terminal response loss | replay same terminal；provider count不增 |
| TestKit restart before dispatch | state/prog按accepted fake truth；no provider effect |
| TestKit restart after dispatch unknown | reconciliation；security/durability claim仍simulated/none |
| two independent kits same seed | deterministic outputs、mutable states隔离 |
| ACT-020 install after P0 | P0 four baseline digestsbyte-equal；P1 only additive |

### 6.4 exact allowlist/denylist

执行只允许修改第3.4节五文件，且必须先由Plan接受同一清单：

```text
packages/sdk/src/model/public.ts
packages/sdk/src/testing/model.ts
examples/minimal-model/src/main.ts
packages/sdk/test/fixtures/item-03/model-public-p0-v1.json
packages/sdk/test/item-03/public-p0-contract.test.ts
```

Exact deny：其他ITEM-03 source/test/fixture、`public-p1.ts`/`testing/model-p1.ts`、ITEM-01/02/04/05/06/12 source/docs、root/index/composition/runtime/package entrypoints、package/export manifest/API Report/dist/build/tarball、package/lock/tsconfig、Rust/Cargo/Tauri/ACL、Adeptify/CodePilot/Nexus path、artifact/evidence目录。

Static/import deny：`export *`、default/namespace export、dynamic import/require、relative SDK source in example、consumer deep import、`@adeptify/*`、Nexus/UI DTO、ProviderAdapter/Registry/Wire/Stream/Failure/NetworkHost、CredentialHost/Record/Patch/UseToken、AtomicStore/Admin/OperationCommand/repository/ledger/reservation、SecureContent ref、raw owner/secret/header/body/path、`fetch`/env/process/clock/random/timer、durable Map/WeakMap/Set、`Record<string, unknown>`、`any`/double-cast、P1 names/codes/fields。

发现必须改Plan/Contract/Behavior、Runtime binding、ITEM-01 activation、source producer或package files时立即停止并返回`contract_review_required`；不能扩大allowlist。

## 7. 验收

### 7.1 `FX-ITEM-03-022` exact closed fixture

路径固定`packages/sdk/test/fixtures/item-03/model-public-p0-v1.json`；root keys exact：

```text
schemaVersion=1
preimageVectors
publicExportCases
testingExportCases
typeRelationCases
facadeCases
testingCases
consumerCases
denyCases
```

恰好76 cases：

- 8 `preimageVectors`：minimal/full public export、testing export、facade shape、consumer imports、P0 error set、capability declaration、P0 baseline bundle；literal canonical hex + SHA-256。
- 12 `publicExportCases`：value/type exact sets、source owner、foreign type import、P1 absence、internal absence、no star/default/namespace、side-effect-free import、error union、P0 call input、usage type-only、facade export。
- 10 `testingExportCases`：additive value/types、no production re-export、capability order、security/durability/network declarations、closed program/fault、Mock errors、other Item exports retained。
- 10 `typeRelationCases`：five facade properties、Credential secret owner、Model binding source gate、OperationHandle/StablePage/JsonSchema foreign owners、P0 call no failover、Usage/Availability/Budget source aliases、error narrowing。
- 10 `facadeCases`：ready, unavailable, detached, service identity, frozen outer, mutation delegation, CAS race, call replay, shutdown race, safe error identity。
- 10 `testingCases`：success/failure/unknown, same-key replay, capability missing, security-claim deny, contract mismatch, restart before/after dispatch, two-kit isolation。
- 8 `consumerCases`：exact imports、exact/purpose resolution、call/events/result、usage typing、TestKit declaration、P1 absent、Host swap claim absent、clean package handoff。
- 8 `denyCases`：deep/Adeptify/Nexus/UI、raw Provider、Host/secret、Store/repository、P1 symbols、dynamic/default/star export、env/network/path、unsafe cast/global registry。

每non-preimage case fields exact：`caseId,category,sourcePins,input,schedule,expectedExports,expectedTypes,expectedResult,expectedCalls,expectedFindings`。`expectedCalls` fields exact为`credential,model,resolve,modelCall,availability,usageBudget,providerDispatch,operationWrite,usageWrite,testControl`。fixture只含synthetic refs/digests/text；无真实secret/provider body/header/endpoint/path/owner/product content。

Independent oracle：test用TypeScript compiler AST/TypeChecker枚举candidate named exports、export kind、source module与structural assignability；用test-only framing/Node crypto复算literal digests；runtime parity直接比较public values/errors/call counts。禁止production barrel/constants生成expected、snapshot update、dynamic filter、`expect.anything()`或仅字符串grep代替AST/type oracle。

### 7.2 assertion groups

- `ASSERT-01` exact named value/type/source-owner exports；no star/default/namespace。
- `ASSERT-02` P0/P1 declaration/error/field exact split。
- `ASSERT-03` foreign shared type owner/type-only dependency无shadow/re-export。
- `ASSERT-04` Model binding safe producer gate；无App forged descriptor/fingerprint。
- `ASSERT-05` ModelRuntimeApi five properties/identity/freeze/capability unavailable。
- `ASSERT-06` facade zero state/I/O/wrapper；delegation与source error identity。
- `ASSERT-07` Credential no secret read/ref/token/internal phase leakage。
- `ASSERT-08` immutable Usage type-only、Availability closed、Budget safe public split。
- `ASSERT-09` TestKit exact exports/options/capability declaration/security none。
- `ASSERT-10` Runtime/TestKit public method/state/error/call-count parity。
- `ASSERT-11` TestKit idempotency/CAS/concurrency/program exact-once。
- `ASSERT-12` crash/response-loss/restart unknown/reconcile且无auto dispatch。
- `ASSERT-13` example public imports/type chain/P1/real-security claim absence。
- `ASSERT-14` internal/P1/Adeptify/Nexus/UI/deep/raw symbol deny。
- `ASSERT-15` public/testing/facade/consumer baseline digest independent parity。
- `ASSERT-16` exact file scope/direct argv/API activation handoff zero drift。

### 7.3 direct validation argv

全部`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`；不得使用shell glob、package script alias、aggregate test或snapshot update替代。

#### `VAL-WO-03-019-001` fixture count + independent digest（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';import crypto from 'node:crypto';const p='packages/sdk/test/fixtures/item-03/model-public-p0-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const ks=['schemaVersion','preimageVectors','publicExportCases','testingExportCases','typeRelationCases','facadeCases','testingCases','consumerCases','denyCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(ks)||x.schemaVersion!==1)throw new Error('root');const gs=[['preimageVectors',8],['publicExportCases',12],['testingExportCases',10],['typeRelationCases',10],['facadeCases',10],['testingCases',10],['consumerCases',8],['denyCases',8]];let n=0;for(const [k,c] of gs){if(!Array.isArray(x[k])||x[k].length!==c)throw new Error(k);n+=c;}if(n!==76)throw new Error('count');for(const v of x.preimageVectors){if(typeof v.canonicalHex!=='string'||!/^([0-9a-f]{2})+$/.test(v.canonicalHex))throw new Error(v.caseId);const d='sha256:'+crypto.createHash('sha256').update(Buffer.from(v.canonicalHex,'hex')).digest('hex');if(d!==v.expectedDigest)throw new Error(v.caseId);}"]
```

#### `VAL-WO-03-019-002` focused Vitest（timeout 240s）

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/public-p0-contract.test.ts"]
```

#### `VAL-WO-03-019-003` ES2024 / NodeNext strict source surface（timeout 180s）

```json
["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/public.ts","packages/sdk/src/testing/model.ts","packages/sdk/test/item-03/public-p0-contract.test.ts"]
```

Example deliberately不进入本地source TSC argv：它只能通过public package specifiers解析，而当前ITEM-01 cut把model/testing标为unavailable且repo不保留generated dist。把relative source、`paths`或fake declarations加入本命令会伪造package proof。accepted ITEM-01 source-binding/tarball clean-consumer compile是`BLOCK-03-019-16/17`的hard gate。

#### `VAL-WO-03-019-004` exact source/example export/import deny（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const pub=fs.readFileSync('packages/sdk/src/model/public.ts','utf8');const tst=fs.readFileSync('packages/sdk/src/testing/model.ts','utf8');const ex=fs.readFileSync('examples/minimal-model/src/main.ts','utf8');for(const q of ['export *','export default','@adeptify/','Nexus','ProviderWire','ProviderAdapterRegistry','CredentialHostPort','AtomicStorePort','ModelNetworkHostPort','UsageApi','ModelDiagnostic','ModelFallback','Failover','ModelEndpoint'])if(pub.includes(q))throw new Error('public:'+q);for(const q of ['@adeptify/','Nexus','securityEvidence: \\'real\\'','kind: \\'tauri\\'','fetch(','process.env','node:fs'])if(tst.includes(q))throw new Error('testing:'+q);const imports=[...ex.matchAll(/(?:import|export)[^'\"]*['\"][^'\"]+['\"]/g)].map(m=>{const r=m[0];const sq=String.fromCharCode(39);const q=r.includes(sq)?sq:String.fromCharCode(34);return r.slice(r.indexOf(q)+1,r.lastIndexOf(q));});const allow=['@prologue/sdk/model','@prologue/sdk/session','@prologue/sdk/testing'];if(imports.length===0||imports.some(x=>!allow.includes(x)))throw new Error('example imports');for(const q of ['@adeptify/','../packages/','/src/','fetch(','process.env','Deno.env','Bun.env','API_KEY','Failover'])if(ex.includes(q))throw new Error('example:'+q);"]
```

当前没有限定五文件的direct lint；本WO不加依赖。ITEM-01后置必须另跑API Report、package integrity、external tarball clean consumer与source-binding cut，不得用本地TSC/Vitest代替。Rust gate不适用；需要Rust即owner gap。

### 7.4 Definition of Done / handoff

- [ ] `DOD-01` 二十二项blocker全部由唯一owner accepted，source path/version/digest无漂移。
- [ ] `DOD-02` Plan/Contract/Behavior上收五文件scope、P0/P1 split、facade acquisition、error/export/TestKit/preimage；无第二owner。
- [ ] `DOD-03` 五个且仅五个allowlist文件修改；无upstream/package/P1/Rust/artifact/evidence变更。
- [ ] `DOD-04` `public.ts` exact named P0 exports/source owners，P1/internal/foreign duplicate exact absent且import side-effect0。
- [ ] `DOD-05` production accepted path能取得frozen five-service `ModelRuntimeApi`；unavailable/detach fail closed、business calls0。
- [ ] `DOD-06` Credential/Model/Call/Usage/Availability/Budget source types均accepted；Model safe provider binding producer真实可用。
- [ ] `DOD-07` TestKit返回同facade/state/error，capability declaration诚实，security none，no raw Host/Provider escape。
- [ ] `DOD-08` idempotency/CAS/concurrency/crash/restart parity通过；unknown不自动dispatch，Mock不声称Host durability。
- [ ] `DOD-09` 76-case fixture、8 literal digests、16 assertions与independent AST/TypeChecker/runtime oracle全部通过。
- [ ] `DOD-10` example只public imports、typed chain正确、无P1/deep/key/network/security false claim。
- [ ] `DOD-11` 四条direct argv exit0；无snapshot update、dynamic expected、cast、empty barrel或stub制造通过。
- [ ] `DOD-12` ITEM-01后置cut绑定exact source/baseline digests，`@prologue/sdk/model/testing` implemented、API Report/tarball/clean consumer通过；本WO不越权修改其文件。
- [ ] `DOD-13` handoff只含source pin表、五文件diff、76-case/16 assertion coverage、four baseline digests、direct results、ITEM-01 activation receipt refs与unresolved=`[]`；不创建证据目录。

任一项失败，execution保持blocked；不能以direct source test通过关闭“public facade/package consumer”任务。

## 8. 失败与恢复

### 8.1 implementation failure

- source/type/export/acquisition/TestKit/package Contract漂移：停止，产品写入0，返回exact owner+minimal amendment；不写alias、ambient type、shim、empty export或local registry。
- 五文件任一实现/fixture/test失败：作为单一交付边界回退本任务patch；不删case、放宽deny、移除consumer或把P1混入P0求通过。
- ITEM-01 activation失败不修改本五文件的accepted业务truth；修复归其source-binding/API/package owner。若失败揭示P0 source digest漂移，回到contract review，不重签旧digest。

### 8.2 runtime recovery invariant

1. facade无durable state；所有replay/reconcile由source application/Operation owner完成。
2. Runtime非ready/detached/stopped时新调用effect0；旧facade不能跨Runtime identity继续授权。
3. public wrapper不catch unknown后retry、换Model、重建Credential、释放budget或改terminal。
4. TestKit response loss/restart必须产生与production同public state/error/call count；security/durability declaration始终不升级。
5. package/API activation只接受同一source/export/facade/testing baseline digest；partial/dist/import success不改变capability truth。

### 8.3 handoff到后续Action/consumer

- ACT-020消费并锁定本WO四baseline digests，只新增P1 public/testing files；不得修改P0 input/error/barrel/example/fixture/test。
- ITEM-01 source-binding cut负责把accepted fragments聚合到`@prologue/sdk/model`与`@prologue/sdk/testing`、生成API Report/tarball并clean compile。
- Function/Agent/ITEM-11/24只经`ModelRuntimeApi`/public types消费，不deep import或持有raw Provider/Operation writer。
- ITEM-27/App组合picker/status/UI；不能把route/view-model写回Model facade。
- ITEM-30 compat只在独立package映射Adeptify surface；canonical SDK不重导出旧名或依赖Adeptify路径。

## 9. 开工顺序

1. **保持blocked并关闭producer：** accepted ACT-005/007/008/010/013/014/017与ITEM-04/02/06/12 testing leaves；产品文件写入0。
2. **冻结production acquisition：** ITEM-02/01/03 owner接受唯一ModelRuntimeApi publish/read、capability unavailable、detach/restart语义；不建global registry。
3. **上收P0 Contract：** Sol XHigh同步P0/P1 call/error split、safe binding producer、Usage/Availability/Budget source aliases、exact export/TestKit/preimage与五文件scope。
4. **复核fixed point：** 二十二项设计gap全关后可改`ready / blocked`；全部真实producer accepted后才可`ready / ready`。
5. **Luna Max执行：** 严格顺序`public explicit exports/facade → testing composition → fixture → contract test → example`；不得先用barrel/example倒推Contract。
6. **direct验收：** 运行`VAL-WO-03-019-001～004`；任一失败不扩大scope或改priority。
7. **ITEM-01后置验收：** 独立source-binding/API/tarball/clean consumer cut通过后回填handoff，不由ACT-019修改其files。
8. **Sol复审：** 检查source owner、P0/P1 isolation、facade identity、TestKit capability/security、AST/type/runtime oracle、consumer/package边界和baseline digests，再交主Session关闭Action。
