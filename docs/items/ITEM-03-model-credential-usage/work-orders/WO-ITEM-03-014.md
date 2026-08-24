# WO-ITEM-03-014 技术任务书

> 这是本 Work Order 的唯一设计入口。逐任务审计已经完成，但上游没有提供无副作用的 exact readiness probe，ITEM-03 的 public shape、五态映射与 focused gate 也尚未上收；第 4～8 节是候选 fixed point，不授权实现者先写产品代码。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-014` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / availability schema `1` / Model catalog schema `1` |

## 0. 当前裁决与 exact blockers

**不可开始开发。** ACT-007 已冻结 Model catalog，ACT-005 已冻结 Credential inspect，ITEM-06 已设计唯一 process-local attachment registry；但 availability 不能用 ACT-008 的有状态 resolution、attachment use lease或网络 diagnostic 冒充只读状态。下列缺口必须由唯一 source owner 关闭：

独立切片 [`WO-ITEM-03-014-A`](./WO-ITEM-03-014-A.md) 只做五态 Domain 映射。**本页仍 `incomplete/blocked`，不得标 ready。**

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）

03-010 leftover remaining unique 已关：dispatched create 后 duck-type `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}`。本轮再核 availability probe：

- wrapping leftover-pin finalize 当 014 availability probe **过薄**。shipped `createModelCallV1` factory 闭集 `{ operations, modelNetwork, resources, adapter, usage, structuredOutput }`，无 `availability` / `readiness` / `probe`；start 无 probe 调用点。不存在独立可观察 03-owned duck-type seam（callCount=0）。
- wrapping leftover-pin finalize 当 Clock / public list **过薄**。008 read-only probe / 006 inspect / Clock 仍开。
- **KEEP_BLOCKED。** 不得把本页标 ready。不得占用 `FX-ITEM-03-010` / `FX-ITEM-03-022` / `FX-ITEM-03-007`。不得把 03-010 / 03-008 / 03-019 整页标 ready。

### leftover remaining unique（2026-08-24；014-A accepted；KEEP_BLOCKED）

014-A 已关五态 Domain `classifyModelAvailabilityV1`。本 leftover remaining unique **不是**再包 classify。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping leftover-pin finalize 当 availability probe | **过薄** | `createModelCallV1` 闭集无 `availability` / `readiness` / `probe`；start 无 probe 调用点。callCount 不可独立观察为 0 |
| wrapping 014-A classify 当 type-only `ModelAvailabilityP0ApiV1` | **过薄 / 第二事实源** | 03-019 leftover 已 KEEP_BLOCKED availability producer。Domain 分类不是 public probe |
| catalog get + Credential inspect + classify，把 008/006/Clock 标 out of scope | **不能冻** | 会发明第二套 readiness source，与 resolution 校验不同步。`BLOCK-03-014-01` 要只读 `ModelReadinessProbeSourceV1` 且与 resolution 共用 validation。本切片不得发明该 seam |
| Clock / public `list.states` | **不能冻** | `BLOCK-03-014-05/06`：Clock 要 Host `ClockPort`；P0 须删 `states`。不得 `Date.now()` |

**leftover remaining unique exact：** ACT-008 只读、无 session/bundle/lease 的 `ModelReadinessProbeSourceV1`；ITEM-06 零 mutation attachment inspect；Host `ClockPort` 一次采样；CTR-007 closed 五态 schema / reason / digest。008 当前 `resolve` 仍强制 session/operation/capabilities/idempotency，availability 不能合法构造这些输入。

**KEEP_BLOCKED。** 不得把本页标 ready。不得占用 `FX-ITEM-03-010` / `FX-ITEM-03-022` / `FX-ITEM-03-007`。本 leftover 没有产品 allowlist、没有新 CTR/FX。不得把 03-008 / 03-010 / 03-019 整页标 ready。迁移分类=`全新实现`（本 leftover 不冻；不得用 resolution/lease/network diagnostic 冒充只读 readiness）。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-014-01` | ACT-008 当前候选 `resolve` 强制 `sessionRef/operationRef/requiredCapabilities/idempotencyKey`，会创建 durable bundle/use decision；availability 只有 exact Model/page，不能合法构造这些输入，也不得刷新时写 resolution truth | ITEM-03 / WO-ITEM-03-008 | 接受第4.2节 `ModelReadinessProbeSourceV1`：与resolution共用同一validation，但只读、无session/policy/bundle/receipt/lease/callback；export/path/signature须byte-equivalent |
| `BLOCK-03-014-02` | CTR-ITEM-06-006只有`resolveUseLease`，没有线性化、无callback输出、零mutation的full-descriptor attachment inspect；用lease探活会改变sequence并把callback带入availability层 | ITEM-06 / CTR-ITEM-06-006 | 在唯一registry增加第4.3节read-only `inspect`，复用slot/descriptor/error owner；不得新增Map、health cache或第二attachment owner |
| `BLOCK-03-014-03` | 当前`ModelAvailabilitySnapshot`的`reasonCode?: string`、`modelFingerprint:string`和optional P1 `diagnosticRef`不是closed P0 schema；没有schema/source/digest/Clock绑定 | ITEM-03 / CTR-ITEM-03-007 | 接受第4.1节tagged closed schema；P0移除`diagnosticRef`，SHA字段收窄，加入source/availability digest和Clock fingerprint |
| `BLOCK-03-014-04` | `ready/missing/disabled/error/unknown`没有充分必要条件、reason code union或错误优先级；Credential四态、catalog drift、attachment restart/mismatch可被任意映射 | ITEM-03 / CTR-ITEM-03-007 + BEH-ITEM-03-015 | 接受第4.4和5.2节唯一分类表；明确`ready`只是本地configuration readiness，不承诺Policy授权、Host网络、Provider可达或live diagnostic |
| `BLOCK-03-014-05` | public `list.states`不在底层Model query/cursor binding内；复用同一opaque cursor时可替换filter，除非新增第二cursor owner或内存状态 | ITEM-03 / CTR-ITEM-03-007 | P0按第4.1节删除`states`，只接受`limit/cursor`并原样保留catalog `snapshotDigest/nextCursor`；未来server-side availability filter须另行Contract review |
| `BLOCK-03-014-06` | `checkedAtMs`没有Clock依赖、调用点或failure语义；`Date.now()`会绕过Host Clock且无法形成确定oracle | ITEM-03 Plan + CTR-ITEM-02-009 | ACT-014增加CTR-ITEM-02-009依赖，factory注入`ClockPort`；非空结果在全部probe settle后exact调用一次，接受第4.5节preimage |
| `BLOCK-03-014-07` | 当前三文件scope没有pure schema/validator/error owner；把public types、closed validation、error policy和orchestration塞进一个application文件违反单职责，修改ACT-007的`domain/model.ts`又会跨Action | ITEM-03 Plan | allowlist增加新的`domain/availability.ts`，它只拥有availability schema/validator/preimage/error；不创建repository/entity或第二Model owner |
| `BLOCK-03-014-08` | CTR-007只列`MODEL_NOT_FOUND/MODEL_AVAILABILITY_UNAVAILABLE`，没有malformed input、cursor、source contract violation的稳定投影与safe error shape | ITEM-03 / CTR-ITEM-03-007 | 接受第5.3节closed error union/priority；逐项source failure投影成该项状态，只有request/page/Clock级失败reject整个调用 |
| `BLOCK-03-014-09` | FX-ITEM-03-010只有一句目标，没有closed schema、literal oracle、exact case IDs/call counts；VAL-006没有ACT-014 direct Node与ES2024 TypeScript gate | ITEM-03 Plan | 接受第7节exact 42-case FX-010、四文件allowlist和四个direct argv；不得用production helper生成expected |

解锁顺序固定为：先关闭 `01/02` 的source seam，再关闭 `03～09` 的ITEM-03 Contract/Behavior/Plan投影。九项全部accepted后才可把设计状态改为`ready`；执行状态还必须等待 `WO-ITEM-03-005/007/008`、CTR-ITEM-02-009和CTR-ITEM-06-006对应真实实现accepted。任何source signature或error/preimage漂移都回到设计审查，不能写shim。

## 1. 功能与目标

本任务为每个 exact Model 生成一个**瞬时、只读、可解释**的五态快照，供P0 public facade、native App的Model picker和ITEM-24读取。它回答“当前Runtime能否按这条exact配置进入ModelCall preflight”，不执行调用，也不声称网络可达。

用户结果：

- exact Model revision、Credential状态/provider绑定和当前Runtime full-descriptor attachment逐项验证；restart丢失attachment时明确`missing`，exact reattach后可恢复`ready`。
- 多Model list中每项独立probe；一个source失败只把相关项标为`unknown|error`，其他成功项和catalog cursor不丢失。
- `ready`只表示本地configuration readiness：Model当前revision存在且enabled、binding有效、Credential ready/provider一致、exact adapter callback已附着。
- `ready`不代表ITEM-12 Policy已授权、不代表Credential secret已authorize、不代表Host network capability、DNS/TLS/Provider connectivity、quota或live diagnostic成功。
- 每项都有closed reason、source digest、Host Clock和availability digest；unknown永不当ready，App不能从reason猜secret/owner/endpoint。

明确非目标：

- 不拥有Model/Credential CRUD、purpose、resolution bundle、attachment slot、Policy、Operation、network diagnostic、fallback、usage或UI route/state。
- 不联网、不执行Provider callback、不authorize Credential、不freeze、不创建resolution receipt/use lease/Task/Event/Resource。
- 不持久化availability row、cache、last-known-good、health score、background refresh、timer或cursor；不创建第二Model/credential/attachment owner。
- 不按provider/model name找latest，不自动重试/降级，不把历史`diagnosticRef`混入P0 readiness。

需求与行为：`M-02`、`M-08`、`SEC-01`、`SEC-04`、`SEC-14`；`BEH-ITEM-03-002/009/015`。

## 2. 必要背景与系统边界

### 2.1 accepted前置

| source | 本任务只消费 |
|---|---|
| WO-ITEM-03-007 / CTR-ITEM-03-003 | owner-bound `ModelAdminService.get/list`、exact `ModelSnapshot`、单raw-page sparse cursor语义 |
| WO-ITEM-03-005 / CTR-ITEM-03-002 | `CredentialAdminService.inspect`四态与safe stable error；只由readiness source间接消费 |
| WO-ITEM-03-008 / CTR-ITEM-03-004 | 与resolution共享Model/binding/Credential校验，但必须新增本页无副作用readiness source |
| CTR-ITEM-06-006 | Runtime唯一attachment slot及本页候选read-only full-descriptor inspect |
| CTR-ITEM-02-002/009 | `ExactRef`、`StablePage`、SHA helper、Host `ClockPort/ClockReading` |

`WO-ITEM-03-008`尚为`incomplete`，所以不是可执行source。ACT-014不得直接import ITEM-06 registry、Credential repository、Store或Host；composition只能注入typed source。

### 2.2 文件与单一职责

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `domain/availability.ts` | closed types/validators、reason/error policy、canonical bytes与digest | I/O、Clock、Map/cache、source probing、UI DTO |
| `application/model-availability.ts` | get/list、bounded parallel probe、逐项投影、single Clock sample、page passthrough | raw Store、Credential/registry direct import、resolution/diagnostic/network、retry |
| `model-availability-v1.json` | hand-authored literal source/result/call-count oracle | production helper生成expected、真实secret/callback/owner/path/endpoint |
| `model-availability.test.ts` | focused Contract/Behavior、ordering/call-count/mutation-kill/static scan | 第二probe实现、第二cursor/cache、真实Host/Provider安全声明 |

ITEM-03 availability domain拥有五态投影和public safe error；ACT-008拥有共享readiness source composition；ITEM-06仍唯一拥有attachment slot；Host仍唯一拥有Clock/cursor。任何实现不得反向改变这些owner。

## 3. 架构位置与调用链

```text
future runtime.models.availability (ACT-019 thin facade; no owner input)
→ ModelAvailabilityService.inspect/list
→ closed input/ref/limit/cursor validation
→ ACT-007 ModelAdminService.get OR one raw-page list
→ for each returned exact ModelSnapshot, exactly one ModelReadinessProbeSourceV1.inspect
   → current exact Model guard + enabled/binding validation
   → ACT-005 CredentialAdminService.inspect
   → CTR-ITEM-06-006 unique registry.inspect(full descriptor; no callback/lease)
   → closed readiness outcome + sourceDigest
→ Promise.allSettled index-preserving projection
→ one injected ClockPort.now for a non-empty result set
→ immutable ModelAvailabilitySnapshotV1 per item
→ preserve catalog nextCursor/snapshotDigest verbatim
→ ACT-019 public facade → App / ITEM-24
```

调用链在availability返回处结束。`diagnosticRef`、ITEM-04 Operation、ITEM-12 Policy、Credential authorize、Host network与Provider callback在本Action的call count恒为0。

## 4. 技术逻辑

### 4.1 Public/domain schema v1

```ts
export type ModelAvailabilityState =
  | "ready" | "missing" | "disabled" | "error" | "unknown";

export type ModelAvailabilityReasonCode =
  | "configuration_ready"
  | "model_revision_missing"
  | "credential_missing"
  | "adapter_not_attached"
  | "model_disabled"
  | "provider_binding_invalid"
  | "credential_reauth_required"
  | "credential_unavailable"
  | "credential_provider_mismatch"
  | "adapter_descriptor_mismatch"
  | "model_source_unavailable"
  | "credential_source_unavailable"
  | "attachment_source_unavailable"
  | "source_contract_violation";

interface ModelAvailabilityCommonV1 {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly sourceDigest: `sha256:${string}`;
  readonly checkedAtMs: number;
  readonly clockFingerprint: `sha256:${string}`;
  readonly availabilityDigest: `sha256:${string}`;
}

export type ModelAvailabilitySnapshotV1 =
  | Readonly<ModelAvailabilityCommonV1 & {
      state: "ready"; reasonCode: "configuration_ready";
    }>
  | Readonly<ModelAvailabilityCommonV1 & {
      state: "missing";
      reasonCode: "model_revision_missing" | "credential_missing" | "adapter_not_attached";
    }>
  | Readonly<ModelAvailabilityCommonV1 & {
      state: "disabled"; reasonCode: "model_disabled";
    }>
  | Readonly<ModelAvailabilityCommonV1 & {
      state: "error";
      reasonCode:
        | "provider_binding_invalid" | "credential_reauth_required"
        | "credential_unavailable" | "credential_provider_mismatch"
        | "adapter_descriptor_mismatch" | "source_contract_violation";
    }>
  | Readonly<ModelAvailabilityCommonV1 & {
      state: "unknown";
      reasonCode:
        | "model_source_unavailable" | "credential_source_unavailable"
        | "attachment_source_unavailable";
    }>;

export interface ModelAvailabilityApi {
  inspect(ref: ExactRef<"model">): Promise<ModelAvailabilitySnapshotV1>;
  list(input: Readonly<{
    limit: number;
    cursor?: string;
  }>): Promise<StablePage<ModelAvailabilitySnapshotV1>>;
}
```

所有input/source result/output须为plain closed own-data graph；拒绝missing/extra/symbol/inherited/accessor/class/proxy/coercion/显式`undefined`/cycle/nonfinite/unsafe integer/mutable alias。SHA exact为lowercase `sha256:<64 hex>`；time为safe integer `0..Number.MAX_SAFE_INTEGER`。输出detached/deep-frozen。

P0没有`states`、`diagnosticRef`、owner/session/operation、providerId、credentialRef、adapterRef、health score、body或raw error字段。public facade仍由ACT-019导出；本Action不改package entrypoint。

### 4.2 无副作用readiness source

本接口是ACT-008 application-internal read seam，不是public API、Port registry或durable entity：

```ts
export type ModelReadinessOutcomeV1 =
  | "eligible"
  | "model_revision_missing" | "model_disabled"
  | "provider_binding_invalid"
  | "credential_missing" | "credential_reauth_required" | "credential_unavailable"
  | "credential_provider_mismatch"
  | "adapter_not_attached" | "adapter_descriptor_mismatch"
  | "model_source_unavailable" | "credential_source_unavailable"
  | "attachment_source_unavailable" | "source_contract_violation";

export interface ModelReadinessProbeResultV1 {
  readonly schemaVersion: 1;
  readonly modelRef: ExactRef<"model">;
  readonly expectedModelFingerprint: `sha256:${string}`;
  readonly outcome: ModelReadinessOutcomeV1;
  readonly sourceDigest: `sha256:${string}`;
}

export interface ModelReadinessProbeSourceV1 {
  inspect(input: Readonly<{
    schemaVersion: 1;
    modelRef: ExactRef<"model">;
    expectedModelFingerprint: `sha256:${string}`;
  }>): Promise<ModelReadinessProbeResultV1>;
}

export declare function createModelAvailabilityService(input: Readonly<{
  models: Pick<ModelAdminService, "get" | "list">;
  readiness: ModelReadinessProbeSourceV1;
  clock: ClockPort;
}>): ModelAvailabilityApi;
```

source重新读取current exact Model guard，避免list snapshot与probe形成混合epoch；fingerprint或revision drift投影`model_revision_missing`，不切latest。它只返回closed safe outcome/digest，不返回Model definition、Credential snapshot/ref、descriptor、attachment receipt、callback、lease或raw cause。

`sourceDigest`由ACT-008唯一计算，候选preimage为：

```text
readinessSourceDigest = SHA256(
  UTF8("prologue-model-readiness-source-v1\0")
  || FRAME(canonicalExactRefBytes(modelRef, "model"))
  || FRAME(UTF8(expectedModelFingerprint))
  || FRAME(UTF8(outcome))
  || FRAME(modelGuardDigest or EMPTY)
  || FRAME(credentialObservationDigest or EMPTY)
  || FRAME(attachmentObservationDigest or EMPTY)
)
```

三个observation digest必须来自其既有唯一source；availability不得重算内部Credential/attachment bytes，也不得接受caller-provided digest。缺失分支用`EMPTY`，不使用字符串`"null"`、object insertion order或callback identity。

### 4.3 ITEM-06 read-only attachment inspect source requirement

CTR-ITEM-06-006最小additive seam：

```ts
export type ExecutableAttachmentInspection =
  | Readonly<{
      state: "attached";
      descriptorDigest: `sha256:${string}`;
      observationDigest: `sha256:${string}`;
    }>
  | Readonly<{
      state: "missing" | "mismatch";
      observationDigest: `sha256:${string}`;
    }>;

// Existing unique ExecutableAttachmentRegistry; no new registry.
inspect(descriptor: ExecutableAttachmentDescriptor): ExecutableAttachmentInspection;
```

`inspect`与attach/detach在同一slot linearization point排序；零callback invocation/output、零generation/lease sequence mutation、零receipt issuance、零I/O。attached只在full descriptor exact；same slot的version/fingerprint/key drift为mismatch；无slot/restart为missing。unknown/malformed内部状态只抛accepted safe Admin error，由ACT-008投影，不能fallback missing。

### 4.4 五态唯一映射与precedence

每个Model只消费一次readiness outcome；映射是total function：

| source outcome | state | reasonCode |
|---|---|---|
| `eligible` | `ready` | `configuration_ready` |
| `model_revision_missing` | `missing` | `model_revision_missing` |
| `credential_missing` | `missing` | `credential_missing` |
| `adapter_not_attached` | `missing` | `adapter_not_attached` |
| `model_disabled` | `disabled` | `model_disabled` |
| `provider_binding_invalid` | `error` | same |
| `credential_reauth_required` | `error` | same |
| `credential_unavailable` | `error` | same |
| `credential_provider_mismatch` | `error` | same |
| `adapter_descriptor_mismatch` | `error` | same |
| `source_contract_violation` | `error` | same |
| `model_source_unavailable` | `unknown` | same |
| `credential_source_unavailable` | `unknown` | same |
| `attachment_source_unavailable` | `unknown` | same |

ACT-008 source内部检查顺序exact为：input → current exact Model/fingerprint → enabled → binding canonical/digest → Credential inspect → Credential provider equality → attachment inspect。第一项不满足即terminal；后续source调用0。已证明absent才是`missing`；已证明存在但配置不可用是`error`；无法取得可信观察才是`unknown`。disabled优先于Credential/attachment，避免为不应使用的Model探测更多信息。

### 4.5 Availability preimage

```text
availabilityDigest = SHA256(
  UTF8("prologue-model-availability-v1\0")
  || FRAME(canonicalExactRefBytes(modelRef, "model"))
  || FRAME(UTF8(modelFingerprint))
  || FRAME(UTF8(state))
  || FRAME(UTF8(reasonCode))
  || FRAME(UTF8(sourceDigest))
  || FRAME(ASCII_DECIMAL(checkedAtMs))
  || FRAME(UTF8(clockFingerprint))
)
```

只调用CTR-ITEM-02唯一SHA helper；`ASCII_DECIMAL`无sign/leading zero。不得加入locale/timezone、monotonic time、catalog cursor/snapshot digest、owner、Provider/Credential正文、diagnostic ref或random。list中每个item有自己的availability digest；page `snapshotDigest`仍只表示底层Model raw window，不声称所有readiness observation是单一atomic epoch。

## 5. Contract

### 5.1 `inspect`

1. closed validate exact `model:` ref；失败时get/probe/Clock均0。
2. `models.get(ref)`一次，取得exact snapshot/fingerprint；absent/foreign/stale同形`MODEL_NOT_FOUND`。page/source不可用在此处是request级错误。
3. `readiness.inspect({schemaVersion:1,modelRef:ref,expectedModelFingerprint:snapshot.fingerprint})`恰好一次；不重读、不retry。
4. validate closed result/ref/fingerprint exact；malformed/foreign result投影`source_contract_violation`，不得采用其任意字段。
5. `clock.now()`恰好一次，且在probe settle后；构造detached/deep-frozen snapshot与digest。

若步骤3 safe source error明确为availability-source unavailable，使用初始Model fingerprint投影对应`unknown`；malformed/foreign/unknown error投影`source_contract_violation`。只有步骤2或Clock无法建立输出必要事实时reject整个调用。

### 5.2 `list`

1. closed validate`limit∈[1,200]`与optional opaque cursor；不接受states/provider/model/latest filter。
2. `models.list({limit,cursor?})`恰好一次；保留返回item顺序、`snapshotDigest`和optional `nextCursor`。不follow cursor、不overscan、不填满。
3. 对本raw page每个item按index启动恰好一个probe，最多200个；使用`Promise.allSettled`，无共享mutable accumulator或fail-fast清空。
4. 每项closed validate/mapping；单项throw只影响该项。所有settle后，若items非空，`clock.now()`一次；所有item共享本次`checkedAtMs/clockFingerprint`。empty/sparse page时Clock 0。
5. 按原index构造items并返回原page metadata。probe完成顺序不得改变排序；不缓存结果或另发cursor。

catalog list/input/cursor/Clock失败是request级reject，items不返回；某个readiness source失败是item级`unknown|error`，其他item保留。没有“部分成功但throw whole page”的第三语义。

### 5.3 Stable error policy

```ts
export type ModelAvailabilityErrorCode =
  | "MODEL_INPUT_INVALID"
  | "MODEL_NOT_FOUND"
  | "CURSOR_INVALID"
  | "MODEL_AVAILABILITY_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";
```

request级error priority：

| 顺序 | condition | public code | 后续调用 |
|---:|---|---|---|
| 1 | malformed ref/list/limit/cursor shape | `MODEL_INPUT_INVALID` | 全部0 |
| 2 | inspect exact Model absent/foreign/tombstone/stale | `MODEL_NOT_FOUND` | probe/Clock 0 |
| 3 | list cursor tamper/reuse/query mismatch | `CURSOR_INVALID` | probe/Clock 0 |
| 4 | Model page/get or Clock definite unavailable | `MODEL_AVAILABILITY_UNAVAILABLE` | 未开始的后续0 |
| 5 | page/get/Clock malformed、corrupt、foreign/unknown error | `RECONCILIATION_REQUIRED` | 未开始的后续0 |

error own enumerable keys exact为`name,code,retry,recovery`，`name="ModelDomainError"`、`message===code`、`stack=undefined`并frozen。policy：input/not-found/cursor=`(never, fix_input|refresh_ref)`；unavailable=`(same_operation,reconcile)`；reconciliation=`(never,reconcile)`。必须由`domain/availability.ts`唯一factory创建，不按message/stack/string猜source code。

逐项readiness failure不抛上述public error：recognized unavailable→相应`unknown`；recognized absence/disabled/config error→分类表；malformed/foreign source result或unknown throw→`error/source_contract_violation`。error/log/event不得含owner、cursor、Model definition、credential ref/label/secret/token、providerId/descriptor/fingerprint、attachment receipt/callback、endpoint/header/body/path或raw cause。

### 5.4 Idempotency、CAS与concurrency

- 这是纯read API，无idempotency key、durable receipt、CAS mutation、lease或write。重复请求每次重新读当前source与Clock；不得承诺byte-equivalent replay。
- 每个probe以`modelRef + expectedModelFingerprint`为preimage，ACT-008 current guard是唯一linearization seam。Model update/delete先赢→`model_revision_missing`；probe guard先赢→本次可按old exact观察完成，但不授权后续dispatch。
- Credential replace/delete与source inspect按Credential owner线性化；返回其winner对应状态。不得用JS mutex、last-result cache或第二Credential read“确认”。
- attachment attach/detach与read-only inspect按唯一registry slot线性化：inspect先赢可返回attached；detach先赢返回missing。无“任选其一”；focused fixture固定两个winner schedule。
- list不是跨Model atomic readiness snapshot。它只保证catalog raw window stable、每项guard exact、结果排序固定；并发变化可让同页不同项反映不同probe时刻，这不允许把unknown补成last-known-ready。
- `Promise.allSettled`只隔离任务，不创建状态owner；implementation不得把in-flight promises放入module/global Map或跨调用dedupe。

### 5.5 Crash、response loss、restart与取消

- validation/get/list/probe/Clock任一点crash均无durable effect；没有rollback、reconciliation row或background continuation。
- response loss后caller可显式重调；新调用观察新source/Clock，可能得到不同状态。这不是幂等replay，不能返回进程缓存旧snapshot。
- restart保留durable Model/Credential，但ITEM-06 registry为空；exact adapter reattach前必须`missing/adapter_not_attached`。reattach后新inspect可ready，旧snapshot不被改写。
- probe后Clock前crash不会留下半快照；Clock失败reject整个request，不能用`Date.now()`或0补时间。
- 本API无`AbortSignal`、deadline、timer或cancel方法。调用者丢弃Promise不撤销已经开始的read，但全部source仍须settle；不得把取消映射ready或触发retry/network。
- no dispatch意味着没有Provider unknown-outcome窗口；任何实现若需要调用Provider/Host network或创建Operation，立即`contract_review_required`。

### 5.6 Denylist

产品与test均禁止：

- direct `AtomicStorePort`/repository/ITEM-06 slot Map、Credential Host/authorize、`resolve`/freeze/use lease、Provider callback invocation。
- `fetch`、Tauri invoke、network diagnostic、Policy decision、fallback、latest/name scan、registry iteration、sleep/timer/retry。
- availability persistence/cache/health score/last-known-good/module singleton/JS mutex/second cursor wrapper。
- `Date.now`、`Math.random`、environment/path、raw error message/stack、secret/token/endpoint/header/body、UI route/state。
- `Record<string, unknown>`、`any`、`as unknown as`、open reason string、production helper生成fixture expected。

## 6. 行为与边界

| 场景 | 精确结果 |
|---|---|
| exact ready | current fingerprint、enabled、binding、Credential ready/provider exact、attachment exact → ready/configuration_ready；Clock一次 |
| exact missing | inspect的initial get absent→`MODEL_NOT_FOUND`；list或get后race导致probe missing→item missing/model_revision_missing |
| Credential缺失/删除 | missing/credential_missing；attachment inspect 0 |
| Model disabled | disabled/model_disabled；Credential与attachment调用0 |
| reauth/unavailable/mismatch | error与对应closed reason；attachment调用0 |
| attachment restart/missing | missing/adapter_not_attached；无resolve lease/callback；exact reattach后新调用ready |
| attachment descriptor drift | error/adapter_descriptor_mismatch，不按provider/name找替代 |
| source unavailable | 只相关item unknown；其余items、order、cursor、snapshotDigest保留 |
| source malformed | 只相关item error/source_contract_violation；不透传raw value/cause |
| sparse/empty raw page | 允许0 items + nextCursor；不补页；probe/Clock 0 |
| concurrent probe order | output按catalog index，不按Promise settle order |
| unknown consumer | unknown不当ready，不自动诊断、retry、fallback或dispatch |

Mock只实现typed ordered scripts并复用production validators/mapping；它不声称真实Host cursor authenticity、Clock安全、Credential secrecy、attachment authenticity、process restart或OS sandbox。upstream producer各自在自己的Contract test证明这些能力。

## 7. 验收

### 7.1 FX-ITEM-03-010 closed schema（待Plan接受）

JSON root、nested objects与unions全部`additionalProperties:false`；optional production字段在fixture用`null`表达“property absent”，JSON中不得出现`undefined`。case顺序与ID严格固定。

```ts
interface FxModelAvailabilityV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-03-010";
  readonly modelSeeds: readonly FxAvailabilityModelSeed[]; // exactly 6
  readonly cases: readonly FxAvailabilityCase[];          // exactly 42
}

interface FxAvailabilityModelSeed {
  readonly seedId:
    | "model-ready" | "model-disabled" | "model-credential-missing"
    | "model-reauth" | "model-attachment-missing" | "model-mismatch";
  readonly snapshot: ModelSnapshot;
}

type FxProbeScriptResult =
  | Readonly<{ kind: "result"; value: ModelReadinessProbeResultV1 }>
  | Readonly<{
      kind: "safe_error";
      source: "model" | "credential" | "attachment" | "contract";
    }>;

interface FxAvailabilityCase {
  readonly caseId: FxAvailabilityCaseId;
  readonly category: "positive" | "negative" | "recovery" | "concurrency";
  readonly request:
    | Readonly<{ kind: "inspect"; ref: ExactRef<"model"> }>
    | Readonly<{ kind: "list"; limit: number; cursor: string | null }>;
  readonly modelSource:
    | Readonly<{ kind: "get"; result: "snapshot" | "not_found" | "unavailable" | "malformed"; seedId: FxAvailabilityModelSeed["seedId"] | null }>
    | Readonly<{
        kind: "page";
        seedIds: readonly FxAvailabilityModelSeed["seedId"][];
        nextCursor: string | null;
        snapshotDigest: `sha256:${string}`;
      }>;
  readonly probeScripts: readonly Readonly<{
    seedId: FxAvailabilityModelSeed["seedId"];
    schedule: "before_mutation" | "after_mutation" | "ordinary";
    result: FxProbeScriptResult;
  }>[];
  readonly clock:
    | Readonly<{ kind: "reading"; wallTimeMs: number; monotonicMs: number; clockFingerprint: `sha256:${string}` }>
    | Readonly<{ kind: "unavailable" }>;
  readonly expected:
    | Readonly<{
        outcome: "success";
        items: readonly ModelAvailabilitySnapshotV1[];
        nextCursor: string | null;
        snapshotDigest: `sha256:${string}` | null;
      }>
    | Readonly<{
        outcome: "error";
        errorCode: ModelAvailabilityErrorCode;
        items: readonly [];
        nextCursor: null;
        snapshotDigest: null;
      }>;
  readonly calls: Readonly<{
    modelGet: 0 | 1;
    modelList: 0 | 1;
    readinessProbe: number;
    clockNow: 0 | 1;
    credentialAuthorize: 0;
    attachmentResolveLease: 0;
    freeze: 0;
    diagnostic: 0;
    network: 0;
    write: 0;
  }>;
}
```

`modelSource.kind`必须与request kind一致；inspect恰好一个seed或null，list seedIds按model page顺序且无重复。`probeScripts`与实际成功取得的Model项一一对应、同序；source-before-probe request error时必须empty。success inspect items exact一项且page fields null；success list保留page metadata。所有expected snapshot/digest为literal，test不得从production helper构造。

### 7.2 Exact 38 case IDs

| IDs | 类别 | Oracle |
|---|---|---|
| `AV-01-inspect-ready` | positive | exact get→eligible→one Clock→closed ready digest |
| `AV-02-list-five-state` | positive | 单页同时覆盖ready/missing/disabled/error/unknown且顺序保留 |
| `AV-03-list-sparse-empty` | positive | 0 items+cursor原样返回，probe/Clock 0、不overscan |
| `AV-04-digest-literal` | positive | source/Clock变化各自改变availability digest；literal Node oracle exact |
| `AV-05-unknown-not-ready` | positive | unknown closed reason，不触发diagnostic/fallback/dispatch |
| `AV-06-settle-order` | positive | reverse settle仍按catalog index输出且共享一次Clock |
| `AV-07-invalid-ref`、`AV-08-invalid-list` | negative | malformed/extra/undefined/proxy/limit边界pre-I/O input error |
| `AV-09-inspect-not-found`、`AV-10-get-unavailable` | negative | initial absent not-found；initial unavailable request级unavailable |
| `AV-11-page-cursor-invalid`、`AV-12-page-malformed` | negative | cursor/reconciliation error；probe/Clock 0 |
| `AV-13-model-race-missing`、`AV-14-model-disabled` | negative | per-item missing/disabled；disabled后续source 0 |
| `AV-15-binding-invalid`、`AV-16-credential-missing` | negative | error/missing exact且attachment 0 |
| `AV-17-credential-deleted`、`AV-18-credential-reauth` | negative | deleted→missing；reauth→error |
| `AV-19-credential-unavailable`、`AV-20-provider-mismatch` | negative | known nonready/mismatch→error，attachment 0 |
| `AV-21-attachment-missing`、`AV-22-attachment-mismatch` | negative | missing/error，不resolve lease/callback |
| `AV-23-model-source-unknown`、`AV-24-credential-source-unknown` | negative | 只相关项unknown，其他项保留 |
| `AV-25-attachment-source-unknown`、`AV-26-source-malformed` | negative | unknown/error closed，不泄露raw cause |
| `AV-27-crash-before-probe`、`AV-28-crash-after-probe` | recovery | 零write/cache；新调用重新观察，不恢复半快照 |
| `AV-29-response-loss`、`AV-30-clock-failure` | recovery | 重调可变化；Clock失败whole request且不用Date |
| `AV-31-restart-attachment-empty`、`AV-32-reattach-recovery` | recovery | restart missing；exact reattach后新调用ready，旧snapshot immutable |
| `AV-33-model-update-left`、`AV-34-model-update-right` | concurrency | update/probe两个winner分别missing或old exact observation |
| `AV-35-model-delete-left`、`AV-36-model-delete-right` | concurrency | delete/probe两个winner，绝不latest/自动retry |
| `AV-37-credential-replace-left`、`AV-38-credential-replace-right` | concurrency | Credential winner决定ready/error；每项一次probe |
| `AV-39-credential-delete-left`、`AV-40-credential-delete-right` | concurrency | delete winner missing；inspect winner使用当次closed observation |
| `AV-41-attachment-detach-left`、`AV-42-attachment-detach-right` | concurrency | unique slot linearization决定missing/attached，无第二Map |

FX-010固定42个ID：6 positive、20 negative、6 recovery、10 concurrency；五类race各有两个winner。Plan owner只能把这一组exact schema/数量上收，不能删case凑数或增加不受Contract约束的自由case。

### 7.3 Exact allowlist / denylist

九项blocker关闭后，产品执行唯一allowlist：

- `packages/sdk/src/model/domain/availability.ts` (`create_only`)
- `packages/sdk/src/model/application/model-availability.ts` (`create_only`)
- `packages/sdk/test/fixtures/item-03/model-availability-v1.json` (`create_only`)
- `packages/sdk/test/item-03/model-availability.test.ts` (`create_only`)

不允许顺带修改`domain/model.ts`、`resolve-model.ts`、Credential/Provider/Host/Admin/attachment、package public/testing entrypoint、examples、UI、Cargo/Rust、其他fixture或upstream WO。BLOCK-01/02必须先由各自owner独立修订source；本WO实现者不得在allowlist内伪造它们。

### 7.4 Direct zero-drift argv

以下argv从repo root `/Users/yijunwang/code/prologue`直接运行；timeout均120s（Vitest 240s）：

```text
["node","--input-type=module","-e","import fs from 'node:fs'; const p=process.argv[1]; const x=JSON.parse(fs.readFileSync(p,'utf8')); if(x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-03-010'||x.modelSeeds.length!==6||x.cases.length!==42||new Set(x.cases.map(c=>c.caseId)).size!==42) process.exit(1);","packages/sdk/test/fixtures/item-03/model-availability-v1.json"]

["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/model-availability.test.ts"]

["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/availability.ts","packages/sdk/src/model/application/model-availability.ts","packages/sdk/test/item-03/model-availability.test.ts"]

["node","--input-type=module","-e","import fs from 'node:fs'; const ps=process.argv.slice(1); const s=ps.map(p=>fs.readFileSync(p,'utf8')).join('\\n'); const bad=[/\\bDate\\.now\\b/,/\\bMath\\.random\\b/,/\\bfetch\\s*\\(/,/\\binvoke\\s*\\(/,/\\bnew\\s+Map\\b/,/\\bas unknown as\\b/,/authorizeUse\\s*\\(/,/resolveUseLease\\s*\\(/]; if(bad.some(r=>r.test(s))) process.exit(1);","packages/sdk/src/model/domain/availability.ts","packages/sdk/src/model/application/model-availability.ts","packages/sdk/test/item-03/model-availability.test.ts"]
```

Item级回归仍运行Plan的VAL-ITEM-03-001/002/006；direct gate不替代package tarball/public consumer/API report门。没有Rust/Tauri改动，所以本Action无cargo argv。

## 8. 失败与恢复

第5.5节是本任务唯一crash/response-loss/restart/cancel语义；fixture的`AV-27～32`必须逐项验证，不能用普通happy-path重跑代替。任何需要durable恢复、自动补偿或Provider unknown-outcome处理的实现都说明越过了纯read边界，必须停止。

### 8.1 Definition of Done与handoff

设计解锁门：

- [ ] `DOD-D01` BLOCK-01～09全部由唯一owner上收，Contract/Behavior/Plan与本页byte-consistent；FX固定42项。
- [ ] `DOD-D02` WO-008 readiness source和ITEM-06 registry inspect均是accepted read-only seam，无bundle/lease/callback/第二owner。
- [ ] `DOD-D03` public schema、五态/reason/error/preimage、states/diagnostic删除与P0边界完成API review。

执行完成门：

- [ ] `DOD-01` 四个allowlist文件之外零修改，source exports exact，无shim/deep import。
- [ ] `DOD-02` inspect/list positive、negative、recovery、concurrency全部按literal oracle通过；42个case逐一执行。
- [ ] `DOD-03` 单raw-page、bounded parallel、index-preserving、single Clock与per-item isolation call counts exact。
- [ ] `DOD-04` 五态total mapping、unknown-not-ready、restart missing/reattach、所有race winner exact。
- [ ] `DOD-05` output/error detached/deep-frozen/redacted；无secret/owner/descriptor/callback/path/raw cause。
- [ ] `DOD-06` direct Node/Vitest/ES2024/static gate及Item回归通过；public/API report由ACT-019关闭。
- [ ] `DOD-07` mutation-kill删除fingerprint guard、single-probe、allSettled isolation、Clock injection、cursor passthrough、unknown-not-ready或full-descriptor check时suite失败。

handoff必须只报告：changed allowlist、source Contract exact revision/digest、case/gate结果、任何未关闭blocker。不得把mock通过描述为Host/Keychain/network/sandbox/attachment authenticity证明，也不得在handoff修改SSOT状态。

## 9. 开工顺序

1. Sol先由source owners关闭BLOCK-01/02，再把第4～8节上收至ITEM-03 Contract/Behavior/Plan并关闭FX数量冲突。
2. 主Session核对`WO-ITEM-03-005/007/008`、CTR-ITEM-02-009、CTR-ITEM-06-006真实accepted和四文件write scope。
3. 只有本页成为`ready / ready`才可交给Luna Max执行。
4. 实现中若需要新增public字段/state/reason、states filter/cursor wrapper、repository/cache、network/diagnostic、resolution bundle/lease、Clock fallback、修改upstream或第五个文件，立即停止并标记`contract_review_required`。
