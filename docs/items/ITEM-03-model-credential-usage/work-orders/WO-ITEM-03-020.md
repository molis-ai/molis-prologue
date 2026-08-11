# WO-ITEM-03-020 技术任务书

> 本页已完成逐任务技术审计，但 P0 baseline、Runtime module acquisition、五个 P1 producer 与 Testing composition 尚未形成 accepted fixed point。第 4～8 节是供唯一 source owner 上收的完整目标设计；不授权执行者先写 P1 barrel、testing facade、fixture、package aggregation或空 entrypoint。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-020` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / `V1.x` |
| 当前基线 | ITEM-03 Contract `1.0.0-rc.10` / P1 public fragment target `1` / P1 testing fragment target `1` / FX-ITEM-03-023 target `1` |

## 0. 当前裁决与 exact blockers

**不可开始开发。** ACT-020 不是把 Item Contract 中所有带 `P1` 注释的声明做一次 `export *`。它只能显式重导出已 accepted 的 diagnostics、explicit fallback、automatic failover、endpoint 与 usage-query source types，并给 Runtime 一个不修改 P0 五属性 facade 的只读 P1 projection。P1 TestKit只能复用同一 P0 composition、Operation、Provider、Usage、Policy与Host test seams，不能成为第二 Model runtime或伪造真实网络/loopback/credential安全。

当前存在三组无法由本WO实现消除的矛盾：

1. ACT-019尚未签发 P0 public/testing/facade/consumer四个baseline digest，也没有accepted Runtime facade acquisition；ACT-020无法证明“additive且P0 byte-identical”。
2. ACT-015/016/018的逐任务目标类型已明显收窄current Contract，而ACT-021/022仍是占位稿；因此current `ModelDiagnostic* / ModelFallback* / Failover* / ModelEndpoint* / Usage*`不是可直接重导出的fixed point。
3. `@prologue/sdk/model`与`@prologue/sdk/testing`的current ITEM-01 source-binding仍unavailable；本Item无权改package plan/API Report，而Plan又没有独立P1 consumer文件。

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-020-01` | 直接前置 ACT-015/016/018/019/021/022均未accepted，且六份WO当前全部`incomplete / blocked` | 各source Action与真实上游owner | 先逐份关闭其source gap并验收真实exports；ACT-020只能re-export/compose accepted source，不能用local interface、alias、ambient declaration或TestKit fake补生产前置 |
| `BLOCK-03-020-02` | ACT-019四个P0 baseline digest及P0 exact named export set尚未accepted | ITEM-03 ACT-019 + ITEM-01 API owner | 接受WO019第5.5节或byte-equivalent baseline；本WOfixture必须literal pin四项，P1实现后逐项byte-equal |
| `BLOCK-03-020-03` | ITEM-02 Runtime/attachment仍无Model facade publish/read机制；P1也没有capability-scoped projection acquisition | ITEM-02 Runtime lifecycle owner + ITEM-01 composition owner | 接受第3.1/5.2节single module bundle：P0与P1是同一Model module的两个只读projection；P1 unavailable不改变P0 object或capability truth |
| `BLOCK-03-020-04` | WO019目标P0 `ModelRuntimeApi`外层exact五属性且frozen；直接把P1 properties加进去会破坏P0 shape/digest | ITEM-03 ACT-019/020 Contract owner | 接受独立`ModelP1RuntimeApiV1`六属性projection，并由同一Runtime module reader取得；不得module-augment、prototype patch或重新构造P0 service owner |
| `BLOCK-03-020-05` | current P0 `ModelCallStartInput<T>`含P1 `failoverPolicyRef`，而WO019要求移除；若仅导出extension但没有P1 call API，consumer仍无合法调用路径 | ITEM-03 ACT-010/018/019/020 | 接受第5.1节`ModelCallStartInputP1<T>`与`ModelCallP1ApiV1`；同一ACT-010 service实现P0/P1 validators，P1 facade的`modelCalls`与P0 service必须`Object.is` |
| `BLOCK-03-020-06` | WO015目标`*V1` diagnostic union/typed Operation handle与current flat receipt/open providerCode/API命名漂移，且其13个source blocker未关闭 | ITEM-03 ACT-015 + ITEM-04/10/12/14/17 owners | 先accepted WO015 closed source；public-p1只重导出其byte-identical public declarations，不导出execution driver、Operation projection或Host seam |
| `BLOCK-03-020-07` | WO016目标read-only one-page advice/selected-only confirmation与current caller failure/resolution/idempotencyReplay API漂移，且其13个source blocker未关闭 | ITEM-03 ACT-016 + ITEM-04/12 owners | 先accepted WO016 closed source；public-p1不重建candidate evaluator/source evidence/retry override writer |
| `BLOCK-03-020-08` | WO018目标immutable unique-provider policy、same-Operation next Attempt与current enabled/open policy漂移，且其20个source blocker未关闭 | ITEM-03 ACT-018 + ITEM-04/08/10/13/17 owners | 先accepted WO018 closed source；public-p1只暴露freeze/get与P1 call input，不导出repository/decision/progress/advance Port |
| `BLOCK-03-020-09` | WO021仍为60行占位，current Usage query没有snapshot page digest、cursor window/restart/owner binding或accepted public source path | ITEM-03 ACT-021 / CTR-012 | WO021接受第5.1节usage-query consumer shape或byte-equivalent closed source、独立fixture与read-only owner；ACT-020不得自行实现query或从usage Store读 |
| `BLOCK-03-020-10` | WO022仍为60行占位，current Endpoint locator/admin没有Host-issued locator proof、DNS/redirect/rebind receipt、codec/preimage或accepted public source path | ITEM-03 ACT-022 + ITEM-12/02/06 owners | WO022接受第5.1节endpoint consumer shape或byte-equivalent closed source并完成真实Host source；ACT-020不解析URL、签opaque ref或写Model |
| `BLOCK-03-020-11` | Plan没有P1 exact named value/type export set、export kind、source path、foreign-owner policy或P1 surface digest | ITEM-03 ACT-020 Plan/Contract | 接受第5.3/5.6节closed manifest和preimages；禁止`export *`、default、namespace与runtime discovery |
| `BLOCK-03-020-12` | monolithic `ModelDomainError`把P0、P1和internal Provider/Host codes混在一起；WO019 P0 split尚未accepted | ITEM-03 public error owner | 接受第5.4节P1-only additive union，复用accepted`ModelP0ErrorCode`但不修改P0 error；source-specific error codes必须closed且安全 |
| `BLOCK-03-020-13` | `ExactRef`、`OperationHandle`、`StablePage`、P0 `UsageReceiptV1/ModelRuntimeApi`分别归ITEM-02/04/06/03-P0；P1 barrel复制或重导出会产生第二owner | 各shared/public source owner | 仅type-import foreign declarations；`@prologue/sdk/model`的P1 fragment只导出ITEM-03 P1-owned symbols，shared symbols从其正式entrypoint取得 |
| `BLOCK-03-020-14` | P1 Runtime facade的service identity、ready/unavailable、shutdown/detach/restart语义及module fingerprint未冻结 | ITEM-01/02 composition + ITEM-03 projection | 接受第4.2/5.2节：outer frozen、六属性exact、P0 modelCalls identity共享、P1 missing统一capability unavailable、stale projection不跨Runtime |
| `BLOCK-03-020-15` | `packages/sdk/src/testing/model-p1.ts`没有任何API；source WOs也没有统一P1 test capability、fixture program、restart或security declaration | ITEM-03 ACT-020 + CTR-ITEM-01-005 | 接受第5.5节`createModelP1TestKit` surface；只组合production services与accepted test Ports，securityEvidence固定none |
| `BLOCK-03-020-16` | P1 TestKit若先创建P0 kit再外挂P1 services会产生第二composition或无法取得private seams；ACT-019也没有single internal composer | ITEM-03 ACT-019/020 testing composition owner | 冻结一个internal single-pass Model test composer，P1 factory一次产生`model + modelP1`并共享Operation/Provider/Usage state；不修改P0 public TestKit declaration |
| `BLOCK-03-020-17` | endpoint/diagnostic需要network/loopback/Policy/credential truth，Mock无法证明DNS、redirect、socket、Keychain或native at-most-once | ITEM-02/12 test/Host owners + ITEM-03 TestKit | TestKit只接受closed scripted outcome并声明`networkEvidence=scripted, securityEvidence=none, durabilityEvidence=simulated|none`；真实Rust gates仍归WO015/022 |
| `BLOCK-03-020-18` | FX-ITEM-03-023只有一句目标，没有P0 baseline、P1 export/type relation、facade、testing、consumer、deny或independent oracle | ITEM-03 ACT-020 Plan | 接受第7.1节exact 88-case fixture、literal digests和TypeScript AST/TypeChecker oracle |
| `BLOCK-03-020-19` | four-file candidate虽含contract test，但没有package consumer/API Report/tarball source-binding gate；source test通过不等于public specifier可用 | ITEM-01 source-binding/API/package owner | 本WO只交付两个source fragments+fixture/test；随后ITEM-01 additive cut绑定P0/P1 digests并运行API Report/tarball/clean consumer |
| `BLOCK-03-020-20` | `@prologue/sdk/testing`是跨Item单一entrypoint；没有Model P1 fragment与既有P0/其他Item testing exports的merge rule | ITEM-01 testing aggregator owner | accepted source-binding按owner fragment digest additive合并；本WO不能覆盖testing root或删除其他exports |
| `BLOCK-03-020-21` | Plan首页仍把P0覆盖写成`M-10b`，但requirements与ACT-018/020都把failover归P1；P1不能倒灌M2/M8完成门 | ITEM-03 Plan/requirements mapping owner | P0只覆盖M-01～M-08；ACT-020覆盖M-09/M-10/M-10b/U-01及diagnostic/fallback supporting behavior，明确不成为P0 prerequisite |
| `BLOCK-03-020-22` | current没有规则阻止ACT-020修改WO019五文件或重签P0 baseline以让测试通过 | ITEM-03 ACT-019/020 + ITEM-01 API owner | 接受第6.4节互斥allowlist与baseline compare；任一P0文件/digest变化立即breaking/contract review，不能称P1 additive |

解锁顺序：先关闭`01/06～10`的真实P1 producers；再由ACT-019/ITEM-01/02关闭`02～05/13/14`的P0 baseline与single Runtime acquisition；然后上收`11/12/15～18/20～22`的export、testing、fixture与priority fixed point；最后由ITEM-01关闭`19`。二十二项全部accepted前，设计状态不能改为`ready`。

## 1. 功能与目标

### 1.1 用户结果

本任务目标交付 **additive P1 Model public/testing fragments**：

- P1-enabled App从同一`@prologue/sdk/model`正式entrypoint取得diagnostic、explicit fallback、automatic failover、local/custom endpoint与usage detail/query的closed public types；不deep import。
- Runtime通过同一Model module attachment取得独立只读`ModelP1RuntimeApiV1`；P0 `ModelRuntimeApi`的五属性、object identity与四个baseline digest完全不变。
- P1 ModelCall使用独立`ModelCallStartInputP1<T>`显式绑定failover policy；没有该input/API时仍严格执行P0单Attempt行为。
- diagnostic只显式发fixed probe；fallback只给advice/confirmation；failover仅在call前显式绑定policy后推进；endpoint不可用不回退provider default；usage query只读immutable terminal-bound receipts。
- `@prologue/sdk/testing` additive提供single-composition `createModelP1TestKit`，返回同一P0 facade与P1 projection，且对network/security/durability能力诚实。
- P1 package aggregation、API Report和clean consumer由ITEM-01后置完成；本WO不修改package entrypoint truth。

覆盖：`M-09`、`M-10`、`M-10b`、`U-01`、`BEH-ITEM-03-016/017/019/020`及P1 Model consumer slice。它不关闭任何M2/M8 P0 gate。

### 1.2 明确非目标

- 不实现diagnostic/fallback/failover/endpoint/query业务逻辑、repository、Host、Policy、Operation、Usage或Model mutation；只显式重导出accepted source并组成只读facade。
- 不修改`public.ts`、`testing/model.ts`、minimal-model example、FX-022或P0 contract test，不module-augment P0 interface/error/input。
- 不导出source-internal execution driver、candidate evaluator、failure evidence reader、failover decision/progress/advance/repository、endpoint Host Port、usage repository/query cursor signer。
- 不导出Provider adapter/registry/wire/frame/failure、Credential Host/ref/token、AtomicStore/Admin/Operation writer、Policy evaluator、raw URL/header/body/path/secret/owner。
- 不做UI route/dialog/banner/picker/status bar、产品默认Model/failover chain、analytics dashboard或Adeptify/Nexus compat别名。
- 不创建second Runtime/module registry、global singleton、WeakMap/Map cache、idempotency ledger、retry loop、timer/worker或background recovery。
- 不写Rust/Cargo/Tauri/ACL/manifest；真实diagnostic/endpoint Host验收分别留在其source WO。

## 2. 必要背景与系统边界

### 2.1 P1 fragment与P0 facade的关系

P1是package/API的additive release，不是对P0 object做原地扩展。`public-p1.ts`只定义P1 projection与显式type re-exports；Runtime composition把它和P0 projection绑定到同一个Model module instance。P1不可用时，P0仍按原capability truth工作；P1 read稳定失败且业务调用为0。

`ModelP1RuntimeApiV1.modelCalls`必须引用同一个ACT-010 service object，只是以P1 input type观察其additive method contract；diagnostics/fallback/failover/endpoint/usage各引用其唯一application service。facade无I/O、state、validation wrapper或retry。

### 2.2 source与唯一owner矩阵

| 能力/事实 | 唯一owner | ACT-020权限 |
|---|---|---|
| P0 Model facade/baselines | ACT-019 | 只读pin/compare；不修改或重签 |
| P1 ModelCall + automatic failover | ACT-010/018 | type-only projection；同service identity，不实现loop |
| diagnostic | ACT-015 + ITEM-04/12 | explicit public type/API re-export；不实现driver/history |
| fallback advice/confirmation | ACT-016 | explicit public type/API re-export；不实现evaluator/retry |
| endpoint | ACT-022 + ITEM-12/02/06 | explicit public type/API re-export；不解析/签发locator |
| usage detail/query | ACT-021 over ACT-013 | explicit public type/API re-export；不读Store/改receipt |
| Runtime lifecycle/module bundle | ITEM-02/01 | 消费single acquisition；不建registry |
| package/testing aggregation/API Report | ITEM-01 | 提交fragment digest；不改manifest/entrypoint |
| P1 UI/product choices | App/ITEM-27/consumer | 只消费safe refs/snapshots；不进入SDK schema |

### 2.3 source pins

执行前必须逐项accepted且path/export/version/digest闭合：

| Source | 必须提供的accepted fact |
|---|---|
| WO-ITEM-03-019 | exact P0 exports、five-service facade、P0 TestKit与四baseline digests |
| WO-ITEM-03-015 | closed diagnostic input/receipt/handle/API/error types；normal Operation semantics |
| WO-ITEM-03-016 | closed fallback advice/candidate/confirmation/API/error types；dispatch=0 |
| WO-ITEM-03-018 | closed immutable failover policy/API/error与P1 ModelCall source input |
| WO-ITEM-03-021 | closed snapshot-bound usage query/page/summary/API/error types；read-only |
| WO-ITEM-03-022 | closed endpoint locator/snapshot/mutation/API/error types；Host-issued truth |
| ITEM-01/02 accepted release cut | single Model module P0/P1 acquisition、testing merge、API/tarball/clean consumer |
| ITEM-04/12/02 accepted testing leaves | shared Operation/network/Policy/Host scripted seams与honest capability truth |

任一source未accepted、name/path/export kind/schema/digest漂移或P1 declaration混入P0，执行在首个产品写入前返回`precondition_failed`。相似接口、fixture type、聊天说明、deep import或ambient declaration不构成source。

## 3. 架构位置与调用链

### 3.1 production acquisition与调用链目标

```text
App
→ ITEM-01/02 accepted Runtime module reader
→ one Model module facade bundle
   ├─ p0: exact accepted ModelRuntimeApi（unchanged）
   └─ p1: exact ModelP1RuntimeApiV1（only when P1 capability ready）
→ P1 property references exact accepted application service
→ Domain → narrow source Port → Host/Provider/ITEM-04/12/02
→ safe immutable snapshot/receipt/OperationHandle/error
```

Module bundle target只需表达以下single-owner关系；exact实现名由ITEM-01/02上收，但语义不得弱化：同一`runtimeInstanceId/moduleFingerprint`、P0/P1各自shape digest、P1 absent显式unavailable、detach/shutdown同时失效。bundle不从public package导出，也不允许App注入services/owner。

### 3.2 P1 facade调用链

```text
modelP1.modelCalls.start(P1 input)
→ same ACT-010 service → optional ACT-018 policy → same Operation

modelP1.modelDiagnostics.* → ACT-015 → ITEM-04 normal Operation projection
modelP1.modelFallback.* → ACT-016 read/confirm → dispatch 0
modelP1.modelFailoverPolicies.* → ACT-018 immutable repository
modelP1.modelEndpoints.* → ACT-022 → Policy/Host-issued endpoint truth
modelP1.modelUsage.* → ACT-021 → ACT-013 immutable receipt projection
```

Public facade不catch/remap后retry、不缓存history/latest、不生成cursor/ref/digest、不写任何source repository。

### 3.3 TestKit调用链

```text
Test App → @prologue/sdk/testing createModelP1TestKit(options)
→ internal single-pass Model test composer
→ accepted P0 production factories + P1 production factories
→ shared scripted Operation/Provider/Usage/Policy/endpoint Host seams
→ {model: ModelRuntimeApi, modelP1: ModelP1RuntimeApiV1}
→ bounded inspect/restart controls outside both facades
```

same public command/schedule在production-compatible scripted seam与P1 TestKit产生byte-equivalent state/result/error/call count；差异只允许capability/security declaration。Mock不证明real DNS/redirect/socket/Keychain/Tauri/cross-process durability。

### 3.4 模块职责与目标范围

Plan维持并冻结恰好四个文件：

| 文件 | 唯一职责 | 禁止承担 |
|---|---|---|
| `packages/sdk/src/model/public-p1.ts` | explicit P1 type re-exports、`ModelCallP1ApiV1`与six-service P1 projection、P1 baseline types | source business logic、state/I/O、P0 mutation、export-star |
| `packages/sdk/src/testing/model-p1.ts` | single-composition P1 TestKit factory、closed options/capability/observation | 第二runtime/reducer、raw Host/Provider escape、real security claim |
| `packages/sdk/test/fixtures/item-03/model-public-p1-v1.json` | literal P0 pins、P1 export/type/facade/testing/consumer/deny oracle | production-generated expected、secret/body/path/UI content |
| `packages/sdk/test/item-03/public-p1-contract.test.ts` | AST/TypeChecker、digest、Runtime/TestKit parity、P0 isolation、static deny | package activation、source self-approval、Host security proof |

本WO不写Rust。source Host需要Rust时只运行WO015/022 gates；ACT-020不得扩大到Cargo/ACL/manifest。

## 4. 技术逻辑

### 4.1 explicit additive export算法

1. 先复验WO019四个P0 baseline literal digest及P0 source files；任一缺失或漂移，P1文件写入0。
2. 逐个读取六份accepted P1 source manifest；path/name/export kind/digest必须与第5.3节一致，禁止目录扫描或按注释筛选。
3. `public-p1.ts`只写显式`export type { ... } from "...js"`与本地type-only facade declarations；value export exact为空，禁止`export *`、default、namespace、dynamic import。
4. foreign shared types仅`import type`，不从P1 fragment重导出；source API method保留原Promise/OperationHandle/page/error类型。
5. P1 outer facade按第5.2节六属性顺序创建并freeze；properties直接引用accepted services，不clone/wrap/bind method或创建proxy。
6. ITEM-01后置merge把P0与P1 fragments聚合到正式model/testing entrypoint；aggregation不得修改两个fragment源码或让P1成为P0 activation前置。

### 4.2 lifecycle、state与capability truth

- P1 facade无durable state、cursor、revision、clock、cache或idempotency identity；全部状态归source service。
- Runtime/P1 capability非ready、disabled、detached、stopped或bundle digest漂移时，acquisition/新调用统一stable capability unavailable且source calls=0。
- P1 unavailable不能让P0 service unavailable；P0与P1 capability truth分别验证但绑定同一Model module identity。
- 已取得的P1 projection不能跨Runtime instance/restart继续授权。restart后必须经accepted module reader取得新projection。
- shutdown race由Runtime gate裁决；已进入source application的in-flight调用按其Operation/repository truth完成或reconcile，facade不abort/retry/rollback。

### 4.3 P0/P1 ModelCall isolation

- P0 `ModelCallStartInput<T>` exact own keys不含failover；P1 type以结构extension增加required `failoverPolicyRef`，不declaration-merge P0。
- P1 facade的`modelCalls.start`调用同一个ACT-010 object；source validator按entry method contract接受P1 key并把policyref纳入Operation input fingerprint。
- missing P1 ref不能调用P1 overload后暗启默认policy；consumer应使用P0 API。P0调用永远policy repository=0。
- policy absent/present、same-key换policy、initial target mismatch、unknown/published-output/budget stop都完全沿ACT-018 source；barrel不检查或改优先级。

### 4.4 TestKit construction与parity

1. validate/copy base options、P1 capability set、endpoint program与fault plan；invalid时composer/Store/Provider calls=0。
2. internal composer一次构造P0/P1 services，共享一个runtime identity、Operation/Usage stores、Provider program与virtual test clock；不得调用public `createModelTestKit`后反射/patch。
3. P1 capability未请求或producer test seam unavailable时声明unavailable；factory不自动补fake或降低source guards。
4. diagnostic/failover复用base scripted Provider program；fallback复用public Model catalog和terminal failure truth；usage query只读同kit产生并terminal-bound的usage receipts。
5. endpoint program只给Host/Policy的closed outcome，不返回raw URL/socket/DNS/header/credential。每step exact-once；unknown进入source reconciliation，不自动consume next。
6. `inspect`只返回bounded counts/digests/capability truth；无prompt/response/Tool args/endpoint locator/credential/owner/path。
7. `restart`仅模拟新Runtime复用显式durable fake；security固定none，durability最多simulated。旧facades失效，新kit从source truth恢复。

### 4.5 幂等/CAS/并发/crash invariant

- public/testing fragments不拥有key、CAS、lease、queue或retry；same/different key行为逐字委托source。
- diagnostic same-key join/replay、fallback pure advice/selected resolution、failover advance CAS、endpoint mutation CAS、usage cursor snapshot均使用各自唯一owner。
- 两个P1 facade reader或两个TestKit callers不能创建duplicate service/attachment；同Runtime service identity稳定。
- response loss只inspect/replay原source truth；unknown diagnostic/network/failover/endpoint不自动dispatch或换target。
- ACT-020写文件过程中崩溃没有runtime durable语义；四文件作为一个review/merge边界，partial source不能进入ITEM-01 activation cut。

## 5. Contract

### 5.1 required public source shapes

下列是ACT-020需要各唯一owner接受的public consumer fixed point。本WO不实现这些source；已完成逐任务WO的更严格类型优先，名称/shape必须上收到Item Contract后才能执行。

```ts
export interface ModelCallStartInputP1<T> extends ModelCallStartInput<T> {
  readonly failoverPolicyRef: ExactRef<"failover-policy">;
}

export interface ModelCallP1ApiV1 {
  start<T>(input: ModelCallStartInputP1<T>): Promise<OperationHandle<T>>;
}

export type ModelEndpointClassV1 =
  | "public-https" | "loopback-http" | "loopback-https";

export interface ModelEndpointLocatorV1 {
  readonly scheme: "https" | "http";
  readonly host: string;
  readonly port: number;
  readonly pathPrefix: string;
}

export interface ModelEndpointRegisterInputV1 {
  readonly endpointId: string;
  readonly locator: ModelEndpointLocatorV1;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly idempotencyKey: string;
}

export interface ModelEndpointUpdateInputV1 {
  readonly ref: ExactRef<"model-endpoint">;
  readonly expectedRevision: number;
  readonly replacement: Readonly<{
    locator: ModelEndpointLocatorV1;
    adapterRef: ExactRef<"provider-adapter">;
  }>;
  readonly idempotencyKey: string;
}

export interface ModelEndpointDeleteInputV1 {
  readonly ref: ExactRef<"model-endpoint">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ModelEndpointBindingInputV1 {
  readonly modelRef: ExactRef<"model">;
  readonly expectedModelRevision: number;
  readonly endpointRef: ExactRef<"model-endpoint">;
  readonly idempotencyKey: string;
}

export interface ModelEndpointListInputV1 {
  readonly states?: readonly ModelEndpointSnapshotV1["state"][];
  readonly limit: number;
  readonly cursor?: string;
}

export interface ModelEndpointSnapshotV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"model-endpoint">;
  readonly adapterRef: ExactRef<"provider-adapter">;
  readonly opaqueEndpointRef: ExactRef<"network-endpoint">;
  readonly class: ModelEndpointClassV1;
  readonly safeOrigin: string;
  readonly locatorFingerprint: `sha256:${string}`;
  readonly policyFingerprint: `sha256:${string}`;
  readonly state: "ready" | "denied" | "unavailable" | "reauth-required";
  readonly snapshotDigest: `sha256:${string}`;
}

export interface ModelEndpointMutationReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"model-endpoint">;
  readonly inputFingerprint: `sha256:${string}`;
  readonly policyFingerprint: `sha256:${string}`;
  readonly state: ModelEndpointSnapshotV1["state"];
  readonly receiptDigest: `sha256:${string}`;
}

export interface ModelEndpointApiV1 {
  register(input: ModelEndpointRegisterInputV1): Promise<ModelEndpointMutationReceiptV1>;
  update(input: ModelEndpointUpdateInputV1): Promise<ModelEndpointMutationReceiptV1>;
  delete(input: ModelEndpointDeleteInputV1): Promise<ModelEndpointMutationReceiptV1>;
  get(ref: ExactRef<"model-endpoint">): Promise<ModelEndpointSnapshotV1>;
  list(input: ModelEndpointListInputV1): Promise<StablePage<ModelEndpointSnapshotV1>>;
  bindModel(input: ModelEndpointBindingInputV1): Promise<ModelMutationReceipt>;
}

export interface UsageQueryV1 {
  readonly fromMs: number;
  readonly toMs: number;
  readonly modelRef?: ExactRef<"model">;
  readonly providerId?: string;
  readonly limit: number;
  readonly cursor?: string;
}

export interface UsageSummaryQueryV1 {
  readonly fromMs: number;
  readonly toMs: number;
  readonly modelRef?: ExactRef<"model">;
  readonly providerId?: string;
}

export interface UsageQueryPageV1 {
  readonly schemaVersion: 1;
  readonly items: readonly UsageReceiptV1[];
  readonly nextCursor?: string;
  readonly snapshotDigest: `sha256:${string}`;
}

export interface UsageSummaryV1 {
  readonly schemaVersion: 1;
  readonly receiptCount: number;
  readonly reportedCostMicros: bigint;
  readonly estimatedCostMicros: bigint;
  readonly unknownCostCount: number;
  readonly snapshotDigest: `sha256:${string}`;
}

export interface UsageQueryApiV1 {
  list(input: UsageQueryV1): Promise<UsageQueryPageV1>;
  summarize(input: UsageSummaryQueryV1): Promise<UsageSummaryV1>;
}
```

Endpoint locator与Usage query的bounds、cursor/preimage、Host/repository行为必须由WO022/021完整冻结；上述shape只规定ACT-020 consumer需要的closed public projection。若source owner选择byte-equivalent不同命名，必须先同步Item Contract、本页export manifest与fixture，executor不能自行alias。

### 5.2 P1 Runtime facade target

```ts
export interface ModelP1RuntimeApiV1 {
  readonly modelCalls: ModelCallP1ApiV1;
  readonly modelDiagnostics: ModelDiagnosticApiV1;
  readonly modelFallback: ModelFallbackApiV1;
  readonly modelFailoverPolicies: FailoverPolicyApiV1;
  readonly modelEndpoints: ModelEndpointApiV1;
  readonly modelUsage: UsageQueryApiV1;
}
```

own enumerable readonly data properties exact为上面六项及顺序，outer frozen。`modelCalls`必须与P0 facade相同service object；其余分别与accepted source application service `Object.is`相等。无P0 credentials/models/availability/budget复制，无testing/control/host/repository/owner。production acquisition仍受`BLOCK-03-020-03/14`约束，不能在本WO猜global function。

### 5.3 exact P1 named export target

`public-p1.ts` runtime value export exact为空；无default/namespace/export-star。目标type export exact为：

```text
P1 ModelCall:
  ModelCallStartInputP1, ModelCallP1ApiV1

Diagnostic source WO015:
  ModelDiagnosticStartInputV1, ModelDiagnosticProviderCodeV1,
  ModelDiagnosticReceiptV1, ModelDiagnosticListInputV1,
  ModelDiagnosticOperationHandleV1, ModelDiagnosticErrorCodeV1,
  ModelDiagnosticApiV1

Fallback source WO016:
  ModelFallbackAdviceInputV1, ModelFallbackCandidateV1,
  ModelFallbackAdviceV1, ModelFallbackConfirmInputV1,
  ModelFallbackConfirmationReceiptV1, ModelFallbackEligibleFailureCodeV1,
  ModelFallbackErrorCodeV1, ModelFallbackApiV1

Failover source WO018:
  FailoverEligibleFailureCodeV1, FailoverPolicyTargetV1,
  FailoverChainBudgetV1, FailoverPolicyFreezeInputV1,
  FailoverPolicySnapshotV1, FailoverPolicyErrorCodeV1,
  FailoverPolicyApiV1

Endpoint source WO022:
  ModelEndpointClassV1, ModelEndpointLocatorV1,
  ModelEndpointRegisterInputV1, ModelEndpointUpdateInputV1,
  ModelEndpointDeleteInputV1, ModelEndpointBindingInputV1,
  ModelEndpointListInputV1, ModelEndpointSnapshotV1,
  ModelEndpointMutationReceiptV1, ModelEndpointErrorCodeV1,
  ModelEndpointApiV1

Usage query source WO021:
  UsageQueryV1, UsageSummaryQueryV1, UsageQueryPageV1,
  UsageSummaryV1, UsageQueryErrorCodeV1, UsageQueryApiV1

Facade/error:
  ModelP1RuntimeApiV1, ModelP1ErrorCodeV1, ModelP1PublicErrorV1
```

Source paths必须分别固定为accepted domain/application文件；barrel不得从test/fixture/WO文档重声明。Exact deny至少包括diagnostic execution/Operation projection、fallback source reader/evaluator、failover repository/failure/progress/decision/advance、endpoint Host/codec/locator proof、usage repository/cursor signer、Provider/Host/Policy/Admin/Store/Operation writers及全部P0 declarations的duplicate alias。

### 5.4 P1 error target

```ts
export type ModelEndpointErrorCodeV1 =
  | "MODEL_ENDPOINT_INVALID" | "MODEL_ENDPOINT_DENIED"
  | "MODEL_ENDPOINT_NOT_FOUND" | "MODEL_ENDPOINT_REVISION_CONFLICT"
  | "MODEL_ENDPOINT_BINDING_STALE" | "MODEL_ENDPOINT_UNAVAILABLE"
  | "IDEMPOTENCY_CONFLICT" | "RECONCILIATION_REQUIRED";

export type UsageQueryErrorCodeV1 =
  | "USAGE_QUERY_INVALID" | "CURSOR_INVALID" | "USAGE_UNAVAILABLE";

export type ModelP1ErrorCodeV1 =
  | ModelP0ErrorCode
  | ModelDiagnosticErrorCodeV1
  | ModelFallbackErrorCodeV1
  | FailoverPolicyErrorCodeV1
  | ModelEndpointErrorCodeV1
  | UsageQueryErrorCodeV1;

export interface ModelP1PublicErrorV1 extends Error {
  readonly code: ModelP1ErrorCodeV1;
  readonly retry: "never" | "same_operation" | "new_operation" | "after_reauth" | "after_policy_change";
  readonly recovery: "fix_input" | "refresh_ref" | "reauthenticate" | "retry_as_new" | "reconcile" | "contract_review";
  readonly modelRef?: ExactRef<"model">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly diagnosticRef?: ExactRef<"model-diagnostic">;
  readonly endpointRef?: ExactRef<"model-endpoint">;
  readonly policyRef?: ExactRef<"failover-policy">;
  readonly causeRef?: string;
}
```

P1 barrel不创建error factory、不catch source error重建。source owner必须保证own enumerable safe context、message/name/stack/freeze与code/retry/recovery唯一；P1 union只type-compose accepted codes。禁止raw provider code/header/body/endpoint locator/credential/owner/path/idempotency key/full candidate/target list。

### 5.5 Testing target

```ts
export type ModelP1TestCapabilityIdV1 =
  | "model_diagnostic" | "model_endpoint" | "model_failover"
  | "model_fallback" | "model_usage_query";

export interface ModelP1TestCapabilityDeclarationV1 {
  readonly schemaVersion: 1;
  readonly capabilities: readonly Readonly<{
    id: ModelP1TestCapabilityIdV1;
    state: "available" | "unavailable";
    reasonCode?: string;
  }>[];
  readonly securityEvidence: "none";
  readonly networkEvidence: "scripted" | "none";
  readonly durabilityEvidence: "simulated" | "none";
  readonly p0BaselineDigest: `sha256:${string}`;
  readonly declarationDigest: `sha256:${string}`;
}

export type ModelP1TestEndpointOutcomeV1 =
  | Readonly<{ kind: "allow_public_https" }>
  | Readonly<{ kind: "allow_loopback_http" }>
  | Readonly<{ kind: "allow_loopback_https" }>
  | Readonly<{ kind: "deny"; reasonCode: "private_target" | "userinfo" | "header" | "dns_rebind" | "redirect_rebind" }>
  | Readonly<{ kind: "unavailable" }>
  | Readonly<{ kind: "unknown_after_prepare" }>;

export interface CreateModelP1TestKitOptionsV1 {
  readonly schemaVersion: 1;
  readonly base: CreateModelTestKitOptionsV1;
  readonly capabilities: readonly ModelP1TestCapabilityIdV1[];
  readonly endpointProgram: readonly Readonly<{
    stepId: string;
    expectedLocatorFingerprint: `sha256:${string}`;
    outcome: ModelP1TestEndpointOutcomeV1;
  }>[];
  readonly faultPlan?: Readonly<{
    faultId: string;
    point:
      | "diagnostic_after_dispatch" | "fallback_before_confirm"
      | "failover_after_advance" | "endpoint_after_prepare"
      | "usage_query_after_snapshot";
    occurrence: number;
  }>;
}

export interface ModelP1TestObservationV1 {
  readonly schemaVersion: 1;
  readonly diagnosticCount: number;
  readonly fallbackAdviceCount: number;
  readonly fallbackConfirmationCount: number;
  readonly failoverAdvanceCount: number;
  readonly endpointPrepareCount: number;
  readonly usageQueryCount: number;
  readonly providerDispatchCount: number;
  readonly operationWriteCount: number;
  readonly usageWriteCount: number;
  readonly reconciliationRequiredCount: number;
  readonly observationDigest: `sha256:${string}`;
}

export interface ModelP1TestKitV1 {
  readonly model: ModelRuntimeApi;
  readonly modelP1: ModelP1RuntimeApiV1;
  readonly capabilityDeclaration: ModelP1TestCapabilityDeclarationV1;
  inspect(): ModelP1TestObservationV1;
  restart(): Promise<ModelP1TestKitV1>;
}

export declare function createModelP1TestKit(
  input: CreateModelP1TestKitOptionsV1,
): Promise<ModelP1TestKitV1>;
```

capabilities按上面code-unit rank严格升序且unique；endpoint steps `0..64`，stepId safe ASCII `1..64`且unique；fault occurrence `1..32`。base沿ACT-019 exact bounds。options/results detached/deep-frozen，无caller alias。testing value export exact只新增`createModelP1TestKit`；type exports exact为本节六个types。P0 testing fragment与其他Item exports不在本文件复制。

### 5.6 canonical preimages与baseline binding

使用accepted SHA-256与`FRAME(x)=u32be(length)||bytes`；UTF-8、ExactRef/source path/source digest和sorted symbol arrays逐项frame。禁止JSON insertion order、locale、Clock、random或production barrel生成expected。

```text
p1-public-export-set-v1 =
  "prologue-model-p1-public-export-set-v1\0"
  || FRAME("@prologue/sdk/model:p1-fragment")
  || FRAME(value-count=0)
  || FRAME(type-count || sorted type names)
  || FRAME(deny-count || sorted deny names)
  || FRAME(source-pin-count || each source path + digest)

p1-testing-export-set-v1 =
  "prologue-model-p1-testing-export-set-v1\0"
  || FRAME("@prologue/sdk/testing:model-p1-fragment")
  || FRAME("createModelP1TestKit")
  || FRAME(sorted testing type names)
  || FRAME(source-pin-count || each source path + digest)

p1-facade-shape-v1 =
  "prologue-model-p1-facade-shape-v1\0"
  || FRAME("modelCalls") || FRAME("modelDiagnostics")
  || FRAME("modelFallback") || FRAME("modelFailoverPolicies")
  || FRAME("modelEndpoints") || FRAME("modelUsage")
  || FRAME(each accepted API source digest)

p1-additive-bundle-v1 =
  "prologue-model-p1-additive-bundle-v1\0"
  || FRAME(WO019 public-export-set digest)
  || FRAME(WO019 testing-export-set digest)
  || FRAME(WO019 facade-shape digest)
  || FRAME(WO019 consumer-import-set digest)
  || FRAME(p1 public digest) || FRAME(p1 testing digest)
  || FRAME(p1 facade digest)
```

P1 fixture保存全部literal canonical hex/digest。ITEM-01 merge/API Report/tarball必须绑定same bundle digest；P0四项任一变化即breaking，不允许现场重签expected。

### 5.7 Contract六要素

| Surface | Input | Output | Stable errors | Mock/test double | Consumer/version |
|---|---|---|---|---|---|
| P1 acquisition | ready same-module Runtime binding | frozen six-service projection | capability unavailable + Runtime safe errors | P1 TestKit same shape | App/Function/Agent/ITEM-24/27/30；projection1 |
| P1 ModelCall | P0 input + required exact policy ref | same OperationHandle | P0 + accepted failover errors | shared provider/Operation/usage seams | direct/Function/Agent；call-p1 schema1 |
| diagnostic/fallback/failover | exact accepted source inputs | source receipts/snapshots/handles | source-specific closed codes | same production reducers over scripted Ports | App/Function/Agent；source schema1 |
| endpoint | closed locator/CAS/key | Host-issued safe snapshot/receipt | endpoint closed codes | scripted outcome，security none | local/custom provider App；schema1 |
| usage query | owner-bound time/model/provider query | snapshot-bound page/summary | query/cursor/unavailable | immutable receipt projection | App analytics/diagnostic；schema1 |
| `createModelP1TestKit` | base P0 options + P1 capabilities/endpoint/fault program | one P0+P1 composition + honest declaration | ITEM-01 Mock codes + source errors | itself testing surface | tests/clean consumer；testing1 |

Breaking：P0 baseline变化、P1 property/export remove/rename/kind change、P1 call/facade/error/preimage变化、source owner迁移、testing capability/security升级或same-module identity变化。Additive：新P1 source type/service需新minor与fixture/API review，且不得修改既有P0/P1 digests。Mock不添加production-only guarantee。

## 6. 行为与边界

### 6.1 positive/boundary matrix

| Case | Input/schedule | Exact result |
|---|---|---|
| P1 module import | official model entrypoint after ITEM-01 merge | exact P0 exports unchanged + exact P1 types；side effects0 |
| ready projection | six accepted services | outer frozen、keys exact、service identity exact |
| P0 call after P1 install | P0 input | policy calls0；P0 result/digest byte-identical |
| P1 failover call | exact enabled policy ref | same ACT-010/Operation chain；no barrel state |
| diagnostic | fixed source input | source OperationHandle/receipt unchanged |
| fallback | failed evidence then confirm | advice/confirmation source exact；dispatch0 |
| endpoint | accepted public/loopback locator | source Host-issued snapshot；barrel network0 |
| usage query | first page/summary | source snapshot-bound result；write0 |
| P1 TestKit | all requested scripted capabilities | same P0/P1 state/errors；security none |
| bounds | 64 endpoint steps、32nd fault | accepted；+1 rejected before composition |

### 6.2 negative/security matrix

| Case | Exact result/call counts |
|---|---|
| P1 capability unavailable/detached | stable unavailable；all P1 source calls0；P0仍按自身truth |
| P0 file/digest/export changed | contract fail；ITEM-01 activation0 |
| P1 symbol declaration merged into P0 | AST/API fail |
| internal Port/repository/evidence reader export | static/API fail |
| forged failover retryEligible/candidate/endpoint proof/usage receipt | source validator fail；effect0 |
| endpoint raw URL/header/credential/Host token leakage | redaction/static fail |
| TestKit claims real DNS/Tauri/Keychain/durability | `MOCK_SECURITY_CLAIM_FORBIDDEN` |
| source/TestKit type/state/error drift | `MOCK_CONTRACT_MISMATCH` |
| export-star/default/namespace/deep/Adeptify/Nexus/UI | static fail |
| foreign owner type duplicate | TypeChecker/source-owner fail |

### 6.3 recovery/concurrency matrix

| Case | Exact oracle |
|---|---|
| two P1 reads same Runtime | same projection identity or accepted byte-equivalent reader truth；no duplicate attach |
| P0/P1 modelCalls concurrent | oneACT-010/Operation owner；each intent own key/fingerprint |
| diagnostic response loss/restart | source join/replay/interrupted；no second dispatch |
| fallback advice/confirm race | source exact stale/confirmation truth；no retry |
| failover advance response loss | ITEM-04 same next Attempt receipt；no duplicate Provider |
| endpoint prepare unknown | reconciliation；no provider-default fallback |
| usage append concurrent query | source snapshot remains stable；new receipt outside old window |
| P1 TestKit restart | new facades、shared simulated durable truth、old facades invalid |
| two independent P1 kits | deterministic values but isolated mutable state |
| ITEM-01 merge retry | same additive bundle no-op；different P0/P1 digest conflict |

### 6.4 exact allowlist/denylist

执行只允许修改：

```text
packages/sdk/src/model/public-p1.ts
packages/sdk/src/testing/model-p1.ts
packages/sdk/test/fixtures/item-03/model-public-p1-v1.json
packages/sdk/test/item-03/public-p1-contract.test.ts
```

Exact deny：WO019五文件、其他ITEM-03 source/test/fixture、ACT-015/016/018/021/022 sources、ITEM-01/02/04/06/12 source/docs、root/model/testing entrypoint aggregator、package/export manifest/API Report/dist/build/tarball、package/lock/tsconfig、Rust/Cargo/Tauri/ACL/manifest、Adeptify/CodePilot/Nexus runtime path、artifact/evidence目录。

Static/import deny：`export *`、default/namespace/dynamic export/import、consumer deep import、`@adeptify/*`、Nexus/UI DTO、Provider/Host/Policy/Admin/Store/Operation writer、diagnostic driver/projection、fallback evidence/evaluator、failover repository/decision/progress/advance、endpoint Host/proof/codec、usage repository/cursor signer、secret/header/body/path/owner/idempotency key、`fetch`/env/process/clock/random/timer、durable Map/WeakMap/Set、`Record<string, unknown>`、`any`/double-cast、module augmentation/prototype patch/global registry。

发现需要修改source producer、P0 facade/TestKit、Runtime binding、ITEM-01 aggregation或package files时立即停止并返回`contract_review_required`，不能扩大allowlist。

## 7. 验收

### 7.1 `FX-ITEM-03-023` exact closed fixture

路径固定`packages/sdk/test/fixtures/item-03/model-public-p1-v1.json`；root keys exact：

```text
schemaVersion=1
p0BaselineVectors
p1PreimageVectors
publicExportCases
testingExportCases
typeRelationCases
facadeCases
behaviorCases
recoveryCases
consumerCases
denyCases
```

恰好88 cases：

- 4 `p0BaselineVectors`：WO019 public/testing/facade/consumer literal baseline与source pin。
- 8 `p1PreimageVectors`：minimal/full public、testing、facade、additive bundle、error set、capability declaration、source bundle；literal canonical hex + SHA-256。
- 14 `publicExportCases`：value-empty、exact types/source owners、P1 call、五capabilities、error union、foreign imports、no star/default/namespace、side-effect-free、internal/P0 duplicate absence。
- 10 `testingExportCases`：factory/types、single composition、capability order、endpoint program、fault plan、security/network/durability、P0 shared identity、other testing exports retained。
- 10 `typeRelationCases`：P1 extends P0 call、six facade properties、diagnostic handle、fallback no-dispatch、failover exact ref、endpoint safe snapshot、usage immutable receipt、foreign ExactRef/Operation/Page owners、error narrowing。
- 8 `facadeCases`：ready、P1 unavailable/P0 ready、detached、freeze/identity、P0 modelCalls shared、shutdown race、stale Runtime、source error identity。
- 12 `behaviorCases`：P0 no-policy、P1 failover、diagnostic、fallback advise/confirm、endpoint public/loopback/deny/unknown、usage list/summary、Mock capability missing。
- 8 `recoveryCases`：diagnostic response loss、fallback race、failover advance crash、endpoint unknown、usage append/query race、TestKit restart、two-kit isolation、ITEM-01 merge conflict。
- 7 `consumerCases`：App diagnostic、Function fallback、Agent failover、local endpoint、usage analytics、ITEM-24/27 safe composition、ITEM-30 no canonical alias。
- 7 `denyCases`：P0 mutation、deep/Adeptify/Nexus/UI、internal Port/writer、secret/network raw、unsafe cast/global patch、Mock security claim、package-owner violation。

每non-preimage case fields exact：`caseId,category,sourcePins,input,schedule,expectedExports,expectedTypes,expectedResult,expectedCalls,expectedFindings`。`expectedCalls` fields exact为`runtimeRead,modelCall,diagnostic,fallbackRead,fallbackConfirm,failoverPolicy,failoverAdvance,endpointHost,usageQuery,providerDispatch,operationWrite,usageWrite,testControl`。fixture只含synthetic refs/digests/safe origins；无真实secret/header/body/path/owner/provider output/product content。

Independent oracle：test用TypeScript compiler AST/TypeChecker枚举named exports、export kind、source module、P0/P1 structural relations与forbidden transitive declarations；test-only framing/Node crypto复算literal digests；runtime parity直接比较service identity、public state/error/call counts。禁止candidate barrel/constants生成expected、snapshot update、dynamic filter、`expect.anything()`或只字符串grep代替AST/type oracle。

### 7.2 assertion groups

- `ASSERT-01` P0四baseline exact byte-equal且WO019五文件无diff。
- `ASSERT-02` P1 public exact named type/value/source-owner exports；no star/default/namespace。
- `ASSERT-03` P0/P1 ModelCall declaration隔离与same service identity。
- `ASSERT-04` diagnostic exact source exports；internal driver/projection absent。
- `ASSERT-05` fallback exact source exports；reader/evaluator/retry writer absent。
- `ASSERT-06` failover exact source exports；repository/decision/progress/advance absent。
- `ASSERT-07` endpoint exact safe exports；Host/locator proof/raw URL absent。
- `ASSERT-08` usage query exact read-only exports；repository/cursor signer/receipt writer absent。
- `ASSERT-09` P1 facade six properties/freeze/identity/capability truth。
- `ASSERT-10` foreign shared types保留唯一owner，无shadow/re-export。
- `ASSERT-11` P1 TestKit exact exports/single composition/capability declaration。
- `ASSERT-12` production/TestKit public method/state/error/call-count parity。
- `ASSERT-13` idempotency/CAS/concurrency/crash/restart沿source且unknown不重发。
- `ASSERT-14` P1 error safe union/context；raw secret/header/body/path/owner absent。
- `ASSERT-15` public/testing/facade/additive bundle preimage independent parity。
- `ASSERT-16` exact four-file scope/direct argv/ITEM-01 activation handoff zero drift。

### 7.3 direct validation argv

全部`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`；不得用shell glob、package script alias、aggregate test或snapshot update替代。

#### `VAL-WO-03-020-001` fixture count + independent digest（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';import crypto from 'node:crypto';const p='packages/sdk/test/fixtures/item-03/model-public-p1-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const ks=['schemaVersion','p0BaselineVectors','p1PreimageVectors','publicExportCases','testingExportCases','typeRelationCases','facadeCases','behaviorCases','recoveryCases','consumerCases','denyCases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(ks)||x.schemaVersion!==1)throw new Error('root');const gs=[['p0BaselineVectors',4],['p1PreimageVectors',8],['publicExportCases',14],['testingExportCases',10],['typeRelationCases',10],['facadeCases',8],['behaviorCases',12],['recoveryCases',8],['consumerCases',7],['denyCases',7]];let n=0;for(const [k,c] of gs){if(!Array.isArray(x[k])||x[k].length!==c)throw new Error(k);n+=c;}if(n!==88)throw new Error('count');for(const v of [...x.p0BaselineVectors,...x.p1PreimageVectors]){if(typeof v.canonicalHex!=='string'||!/^([0-9a-f]{2})+$/.test(v.canonicalHex))throw new Error(v.caseId);const d='sha256:'+crypto.createHash('sha256').update(Buffer.from(v.canonicalHex,'hex')).digest('hex');if(d!==v.expectedDigest)throw new Error(v.caseId);}"]
```

#### `VAL-WO-03-020-002` focused Vitest（timeout 240s）

```json
["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-03/public-p1-contract.test.ts"]
```

#### `VAL-WO-03-020-003` ES2024 / NodeNext strict source surface（timeout 180s）

```json
["corepack","pnpm","exec","tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/public-p1.ts","packages/sdk/src/testing/model-p1.ts","packages/sdk/test/item-03/public-p1-contract.test.ts"]
```

#### `VAL-WO-03-020-004` exact P1 static deny（timeout 120s）

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const pub=fs.readFileSync('packages/sdk/src/model/public-p1.ts','utf8');const tst=fs.readFileSync('packages/sdk/src/testing/model-p1.ts','utf8');for(const q of ['export *','export default','declare module','prototype','globalThis','@adeptify/','Nexus','ProviderWire','CredentialHost','AtomicStore','OperationCommand','FailoverPolicyRepository','FailoverDecision','ModelFallbackSourceEvidence','ModelDiagnosticExecutionDriver','ModelEndpointHost','UsageRepository'])if(pub.includes(q))throw new Error('public:'+q);for(const q of ['export *','export default','declare module','prototype','globalThis','@adeptify/','Nexus','securityEvidence: real','networkEvidence: real','kind: tauri','fetch(','process.env','node:fs'])if(tst.includes(q))throw new Error('testing:'+q);"]
```

#### `VAL-WO-03-020-005` exact four-file whitespace（timeout 60s）

```json
["git","diff","--check","--","packages/sdk/src/model/public-p1.ts","packages/sdk/src/testing/model-p1.ts","packages/sdk/test/fixtures/item-03/model-public-p1-v1.json","packages/sdk/test/item-03/public-p1-contract.test.ts"]
```

当前没有限定四文件的direct lint，本WO不加依赖。ITEM-01后置必须另跑API Report、package integrity、tarball与external clean consumer；source WOs另跑真实Rust/Host gates。ACT-020 Rust gate不适用，需要Rust即owner gap。

### 7.4 Definition of Done / handoff

- [ ] `DOD-01` 二十二项blocker全部由唯一owner accepted，真实source path/version/SHA pins无漂移。
- [ ] `DOD-02` ACT-019 P0四baseline已签发且P1后byte-identical；WO019五文件无修改。
- [ ] `DOD-03` ACT-015/016/018/021/022 public source declarations与本页manifest byte-consistent并真实accepted。
- [ ] `DOD-04` 四个且仅四个allowlist文件修改；无source/P0/package/Rust/artifact/evidence变更。
- [ ] `DOD-05` `public-p1.ts` exact type-only exports，internal/foreign duplicate/P0 duplicate exact absent且import side-effect0。
- [ ] `DOD-06` same Model module可取得frozen six-service P1 projection；P0 modelCalls identity共享，P1 unavailable不影响P0。
- [ ] `DOD-07` P0/P1 call input/error/facade declaration隔离；P0调用policy calls0。
- [ ] `DOD-08` P1 TestKit single composition、capability declaration诚实、security none、no raw Host/Provider escape。
- [ ] `DOD-09` diagnostic/fallback/failover/endpoint/usage query正常/失败/边界均沿source，不在barrel重写行为。
- [ ] `DOD-10` idempotency/CAS/concurrency/crash/restart parity通过；unknown不自动dispatch、retry、fallback或provider-default回退。
- [ ] `DOD-11` 88-case fixture、12 literal digest vectors、16 assertions与independent AST/TypeChecker/runtime oracle全部通过。
- [ ] `DOD-12` 五条direct argv exit0；无snapshot update、dynamic expected、alias/ambient type或empty entrypoint制造通过。
- [ ] `DOD-13` ITEM-01 additive merge绑定P0/P1 bundle digest，API Report/tarball/clean consumer通过且P1不成为P0 activation prerequisite。
- [ ] `DOD-14` handoff只含source pin表、四文件diff、88-case/16 assertion coverage、baseline/bundle digests、direct results、ITEM-01 activation refs与unresolved=`[]`；不创建证据目录。

任一项失败，execution保持blocked；不能以source TypeScript test通过关闭public package/runtime acquisition任务。

## 8. 失败与恢复

### 8.1 implementation failure

- source/export/acquisition/testing/package Contract漂移：停止，产品写入0，返回exact owner+minimal amendment；不写alias、ambient type、shim、global registry或empty export。
- 四文件任一实现/fixture/test失败：作为单一交付边界回退本任务patch；不修改P0、删case、放宽deny或把internal type公开求通过。
- ITEM-01 activation失败不修改accepted P1业务truth；由source-binding/API/package owner修复。若揭示source/P0 digest漂移，回到contract review，不现场重签。

### 8.2 runtime recovery invariant

1. P1 facade无durable state；所有replay/reconcile由diagnostic/fallback/failover/endpoint/usage/Operation唯一owner完成。
2. P1 unavailable/detached/stopped时新P1调用effect0；P0继续按独立capability truth，旧P1 facade不跨Runtime。
3. public/testing wrapper不catch unknown后retry、换Provider、选candidate、回退default endpoint、重开cursor或补写usage。
4. TestKit restart产生新facades并保留accepted simulated truth；security/network/durability declaration不升级。
5. package/API merge只接受同一P0/P1 bundle digest；partial import、空module或local source compile不改变capability truth。

### 8.3 handoff到consumer

- ITEM-01把accepted P0/P1 fragments additive聚合到正式model/testing entrypoint，生成API Report/tarball并clean compile；ACT-020不修改其files。
- Function/Agent只经P1 facade消费fallback/failover/diagnostic，不能deep import source evidence、Operation writer或raw Provider failure。
- ITEM-24/27/App组合diagnostic history、availability、endpoint与UI；route/view-model/default selection不写回Model domain。
- ITEM-30仅在compat package映射Adeptify/Nexus surface；canonical P1 fragment不导出旧名或依赖旧仓库。

## 9. 开工顺序

1. **保持blocked并关闭producer：** 按顺序完成ACT-015/016/018/021/022及其真实上游；产品文件写入0。
2. **关闭P0 fixed point：** ACT-019签发P0 public/testing/facade/consumer baselines与single Runtime Model acquisition。
3. **冻结P1 Runtime/testing composition：** ITEM-01/02/03接受same-module P0/P1 bundle、six-service projection和single-pass TestKit composer。
4. **上收P1 Contract：** 同步exact source names、P1 call/error/export manifest、preimages、88-case fixture与priority mapping。
5. **复核fixed point：** 二十二项全部关闭后可改`ready / blocked`；所有真实producer accepted且ITEM-01执行前置满足后才可`ready / ready`。
6. **Luna Max执行：** 严格顺序`public-p1 explicit types → testing-p1 composition → fixture → contract test`；不得先用barrel倒推source。
7. **direct验收：** 运行`VAL-WO-03-020-001～005`；任一失败不扩大scope或修改P0。
8. **ITEM-01后置验收：** additive merge/API/tarball/clean consumer通过后回填handoff，不由ACT-020修改package owner files。
9. **Sol复审：** 核对source pins、P0 isolation、same-module identity、P1 error/export、TestKit capability/security、AST/type/runtime oracle与package handoff，再交主Session关闭Action。
